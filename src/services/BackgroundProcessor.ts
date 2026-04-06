// ─────────────────────────────────────────────────────────────────────────────
// BackgroundProcessor.ts  —  SpendLens
// Processes queued SMS messages through MobileParser with a Dynamic Power
// Strategy: battery level + charging state gate every single message.
// Unclassified messages are escalated to llmService.runInference() (llama.rn).
// Successful transactions are persisted to ProcessedTransactions.
// ─────────────────────────────────────────────────────────────────────────────

import * as Battery from 'expo-battery';
import { MobileParser, ParseResult } from '../parser/MobileParser';
import { LocalLLMService } from './LocalLLMService';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface QueuedSms {
  rowId: number;
  address: string;
  body: string;
}

export interface PowerState {
  batteryLevel: number;    // 0.0 – 1.0
  batteryPercent: number;  // 0 – 100, rounded
  isCharging: boolean;
}

export interface AiInferenceResult {
  bank: string | null;
  type: 'debit' | 'credit' | 'unknown';
  amount: number | null;
  currency: string;
  merchant: string | null;
  date: string | null;
  isExpense: boolean;
  confidence: number;       // 0.0 – 1.0
  modelNote: string;
  spendCategory: 'luxury' | 'impulse' | 'essential' | 'unknown';
  scarcityNudge: string | null; // Cialdini Scarcity message for luxury/impulse spends
}

export type PowerDecision =
  | { allowed: true;  reason: string }
  | { allowed: false; reason: string };

// ─── Module-level singletons ──────────────────────────────────────────────────

const parser = new MobileParser();

// llmService is created here (not in LocalLLMService) so we can inject
// checkAiPermission without creating a circular runtime import.
// LocalLLMService only uses `import type` from this file — no runtime cycle.
export const llmService = new LocalLLMService(
  () => checkAiPermission(),
  (progress) => {
    console.log(
      `[LocalLLMService] status=${progress.status}` +
        (progress.downloadProgress !== undefined
          ? ` download=${(progress.downloadProgress * 100).toFixed(1)}%`
          : '') +
        (progress.error ? ` error=${progress.error}` : ''),
    );
  },
);

// ─── ProcessedTransactions ────────────────────────────────────────────────────

/**
 * Normalised record written to the store after every confirmed transaction —
 * whether extracted by the rule-based parser or the on-device LLM.
 */
export interface ProcessedTransaction {
  id: string;                                      // crypto.randomUUID() or Date.now() fallback
  savedAt: string;                                 // ISO-8601 timestamp
  source: 'rule_based' | 'ai_inference';
  smsRowId: number;
  bank: string | null;
  type: string;
  channel: string | null;
  amount: number | null;
  currency: string;
  merchant: string | null;
  date: string | null;
  isExpense: boolean;
  confidence: number;                              // 1.0 for rule-based; model score for AI
  spendCategory: 'luxury' | 'impulse' | 'essential' | 'unknown';
  scarcityNudge: string | null;
  templateMatched: string | null;
  aiModelNote: string | null;
}

/**
 * In-memory store — placeholder until real persistence is wired up.
 *
 * TODO: Replace with one of:
 *   • expo-sqlite  (offline-first, recommended)
 *   • @react-native-async-storage/async-storage  (simple key-value)
 *   • Supabase / Firebase  (cloud sync)
 */
const _transactionStore: ProcessedTransaction[] = [];

/** Persist a confirmed transaction. Logs to console; swaps in real DB call later. */
async function saveTransaction(tx: ProcessedTransaction): Promise<void> {
  // ── Placeholder DB write ───────────────────────────────────────────────────
  _transactionStore.push(tx);

  const nudgeLabel = tx.scarcityNudge ? ` ⚠️  ${tx.scarcityNudge}` : '';
  console.log(
    `[ProcessedTransactions] ✓ Saved Row ${tx.smsRowId}` +
      ` | source=${tx.source}` +
      ` | ${tx.currency} ${tx.amount ?? '-'}` +
      ` | merchant=${tx.merchant ?? 'unknown'}` +
      ` | category=${tx.spendCategory}` +
      ` | confidence=${tx.confidence}` +
      nudgeLabel,
  );
}

/** Read the in-memory store — useful for testing and the UI layer. */
export function getProcessedTransactions(): ProcessedTransaction[] {
  return [..._transactionStore];
}

// ─── Power state override (test hook) ────────────────────────────────────────

/**
 * Set a mock PowerState to bypass real expo-battery reads.
 * Pass null to restore real hardware readings.
 *
 * Only intended for use in test scripts — the leading underscore signals this.
 */
let _mockPowerState: PowerState | null = null;

export function _setPowerStateOverride(state: PowerState | null): void {
  _mockPowerState = state;
}

// ─── Power helpers ────────────────────────────────────────────────────────────

/**
 * Read the current battery level and charging state.
 * Returns the mock state when _setPowerStateOverride has been called,
 * otherwise reads from expo-battery hardware.
 */
async function getPowerState(): Promise<PowerState> {
  if (_mockPowerState !== null) return _mockPowerState;

  const [level, state] = await Promise.all([
    Battery.getBatteryLevelAsync(),
    Battery.getBatteryStateAsync(),
  ]);

  const isCharging =
    state === Battery.BatteryState.CHARGING ||
    state === Battery.BatteryState.FULL;

  const batteryPercent = Math.round(level * 100);

  return { batteryLevel: level, batteryPercent, isCharging };
}

/**
 * Dynamic Power Strategy gate.
 *
 * Rules (evaluated top-to-bottom, first match wins):
 *   battery > 50 %                  → ALLOW  (High Power)
 *   battery > 20 % AND charging     → ALLOW  (Charging Mid-Power)
 *   battery < 20 %                  → DENY   (Critical Low — Survival Mode)
 *   anything else (20–50%, not charging) → DENY (Conservative Hold)
 */
export async function checkAiPermission(): Promise<PowerDecision> {
  const { batteryPercent, isCharging } = await getPowerState();

  if (batteryPercent > 50) {
    return {
      allowed: true,
      reason: `Battery at ${batteryPercent}%, High Power — processing enabled.`,
    };
  }

  if (batteryPercent > 20 && isCharging) {
    return {
      allowed: true,
      reason: `Battery at ${batteryPercent}% and charging, Mid-Power — processing enabled.`,
    };
  }

  if (batteryPercent < 20) {
    return {
      allowed: false,
      reason: `Battery at ${batteryPercent}%, entering Survival Mode — processing suspended.`,
    };
  }

  // 20–50 %, not charging
  return {
    allowed: false,
    reason: `Battery at ${batteryPercent}% (not charging), Conservative Hold — processing paused.`,
  };
}

// ─── Queue processor ──────────────────────────────────────────────────────────

/**
 * Process messages from the queue one at a time.
 *
 * Before every single message:
 *   1. checkAiPermission() is called.
 *   2. If denied, processing stops immediately (remaining items stay queued).
 *   3. If allowed, the message is parsed and the result passed to onResult.
 *
 * @param queue     Array of SMS messages to process (consumed in order).
 * @param onResult  Callback invoked for each successfully parsed message.
 * @returns         The slice of the queue that was NOT processed (empty = all done).
 */
export async function processQueue(
  queue: QueuedSms[],
  onResult: (result: ParseResult) => void,
): Promise<QueuedSms[]> {
  if (queue.length === 0) {
    console.log('[BackgroundProcessor] Queue is empty, nothing to do.');
    return [];
  }

  console.log(`[BackgroundProcessor] Starting queue — ${queue.length} message(s) pending.`);

  for (let i = 0; i < queue.length; i++) {
    const sms = queue[i];

    // ── Power check before every message ──────────────────────────────────
    const decision = await checkAiPermission();
    console.log(`[BackgroundProcessor] [Row ${sms.rowId}] Power check → ${decision.reason}`);

    if (!decision.allowed) {
      const remaining = queue.slice(i);
      console.log(
        `[BackgroundProcessor] Processing halted. ${remaining.length} message(s) remain in queue.`,
      );
      return remaining;
    }

    // ── Parse (rule-based) ────────────────────────────────────────────────
    const result = parser.processSms(sms.rowId, sms.address, sms.body);
    console.log(
      `[BackgroundProcessor] [Row ${sms.rowId}] status=${result.status}` +
        (result.transaction
          ? ` | ${result.transaction.templateMatched} | ${result.transaction.currency} ${result.transaction.amount} | ${result.transaction.merchant}`
          : result.reason
            ? ` | reason=${result.reason}`
            : ''),
    );

    // ── Save rule-based expense results ───────────────────────────────────
    if (result.status === 'expense' && result.transaction) {
      const tx = result.transaction;
      await saveTransaction({
        id: `${Date.now()}-${sms.rowId}`,
        savedAt: new Date().toISOString(),
        source: 'rule_based',
        smsRowId: sms.rowId,
        bank: tx.bank,
        type: tx.type,
        channel: tx.channel,
        amount: tx.amount,
        currency: tx.currency,
        merchant: tx.merchant,
        date: tx.date,
        isExpense: tx.isExpense,
        confidence: 1.0,
        spendCategory: 'unknown',
        scarcityNudge: null,
        templateMatched: tx.templateMatched,
        aiModelNote: null,
      });
    }

    // ── Escalate unclassified to on-device AI inference ───────────────────
    if (result.status === 'unclassified') {
      console.log(
        `[BackgroundProcessor] [Row ${sms.rowId}] Unclassified — escalating to llmService.runInference().`,
      );

      // Power is re-checked inside llmService.loadModel() via the injected checker.
      // Log it here for transparency before handing off.
      const aiDecision = await checkAiPermission();
      console.log(
        `[BackgroundProcessor] [Row ${sms.rowId}] Pre-AI power check → ${aiDecision.reason}`,
      );

      if (aiDecision.allowed) {
        const aiResult = await llmService.runInference(sms);
        console.log(
          `[BackgroundProcessor] [Row ${sms.rowId}] AI result →` +
            ` isExpense=${aiResult.isExpense}` +
            ` | ${aiResult.currency} ${aiResult.amount ?? '-'}` +
            ` | merchant=${aiResult.merchant ?? 'unknown'}` +
            ` | category=${aiResult.spendCategory}` +
            ` | confidence=${aiResult.confidence}` +
            (aiResult.scarcityNudge ? ` | nudge="${aiResult.scarcityNudge}"` : ''),
        );

        // Save AI result if it is a confident expense (threshold: 0.6)
        if (aiResult.isExpense && aiResult.confidence >= 0.6) {
          await saveTransaction({
            id: `${Date.now()}-${sms.rowId}`,
            savedAt: new Date().toISOString(),
            source: 'ai_inference',
            smsRowId: sms.rowId,
            bank: aiResult.bank,
            type: aiResult.type,
            channel: null,
            amount: aiResult.amount,
            currency: aiResult.currency,
            merchant: aiResult.merchant,
            date: aiResult.date,
            isExpense: aiResult.isExpense,
            confidence: aiResult.confidence,
            spendCategory: aiResult.spendCategory,
            scarcityNudge: aiResult.scarcityNudge,
            templateMatched: null,
            aiModelNote: aiResult.modelNote,
          });
        } else if (!aiResult.isExpense || aiResult.confidence < 0.6) {
          console.log(
            `[BackgroundProcessor] [Row ${sms.rowId}] AI result below save threshold` +
              ` (isExpense=${aiResult.isExpense}, confidence=${aiResult.confidence}) — not saved.`,
          );
        }
      } else {
        console.log(
          `[BackgroundProcessor] [Row ${sms.rowId}] AI inference skipped — power denied.`,
        );
      }
    }

    onResult(result);
  }

  console.log(`[BackgroundProcessor] Queue complete — all ${queue.length} message(s) processed.`);
  return [];
}
