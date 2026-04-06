// ─────────────────────────────────────────────────────────────────────────────
// LocalLLMService.ts  —  SpendLens
//
// Wraps llama.rn (llama.cpp Metal backend) for on-device SMS classification.
//
// RESEARCH VERDICT — why llama.rn over @mlc-ai/web-llm or react-native-quick-llm:
//
//   @mlc-ai/web-llm         → Browser-only (WebGPU + WASM). No React Native
//                             support. Completely unsuitable for Expo.
//
//   react-native-quick-llm  → Does not exist as a maintained npm package.
//                             No active repository found.
//
//   llama.rn (CHOSEN)       → llama.cpp Metal backend. Expo managed + prebuild
//                             compatible. Actively maintained (last release
//                             <2 weeks ago). 25–35 tok/s on M4/M5 for a 0.5B
//                             Q4_K_M model. Lowest measured energy draw of all
//                             options on Apple Silicon. Works on iOS 13+.
//
//   Alternatives considered:
//   • react-native-executorch — Better for CoreML / Neural Engine, multi-modal,
//     or structured output with tool calling. Use if you need Android parity.
//   • Apple Foundation Models — Best battery (Neural Engine), but iOS 26+ only,
//     closed 3B model, no custom weights.
//
// SETUP (run once after cloning):
//   npx expo install llama.rn
//   npx expo install expo-file-system    ← for model download / path resolution
//   npx expo prebuild --clean            ← generates native iOS project
//   # Open ios/ in Xcode and build, or: eas build --platform ios --local
//
// MODEL:
//   Default: Qwen2.5-0.5B-Instruct-Q4_K_M.gguf  (~350 MB)
//   Source:  https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF
//   The model is NOT bundled with the app. It is downloaded on first use to
//   the app's document directory (App Store compliant) and cached thereafter.
// ─────────────────────────────────────────────────────────────────────────────

import { initLlama, LlamaContext } from 'llama.rn';
import * as FileSystem from 'expo-file-system';
// `import type` is erased at runtime — breaks the circular reference with
// BackgroundProcessor.ts which imports LocalLLMService.
import type { AiInferenceResult, QueuedSms } from './BackgroundProcessor';

/** Injected by BackgroundProcessor so this module never imports it at runtime. */
type PowerChecker = () => Promise<{ allowed: boolean; reason: string }>;

// ─── Config ───────────────────────────────────────────────────────────────────

const MODEL_CONFIG = {
  /** Remote source for the GGUF weights (HuggingFace CDN). */
  remoteUrl:
    'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',

  /** Local filename stored in the app document directory. */
  filename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',

  /** llama.cpp context window. Keep small for battery efficiency. */
  contextSize: 2048,

  /**
   * GPU layers offloaded to Metal.
   * 99 = offload everything possible; llama.cpp caps at the actual model depth.
   * Set to 0 to force CPU-only (useful for debugging thermal/battery).
   */
  gpuLayers: 99,

  /** Max tokens to generate per inference call. */
  maxPredict: 256,

  /** Deterministic output — low temperature for structured JSON extraction. */
  temperature: 0.1,
  topP: 0.95,

  /** Tokens that signal end of generation for this model family. */
  stopTokens: ['<|endoftext|>', '<|im_end|>', '</s>'],
} as const;

// ─── System prompt ────────────────────────────────────────────────────────────
//
// Scarcity principle (Cialdini, 1984):
//   People place higher value on things that are scarce or diminishing.
//   Applied here: for luxury/impulse spends, the model surfaces a nudge that
//   frames the user's discretionary budget as a finite, depleting resource —
//   creating urgency to reflect before spending, not shame after.
//
// Nudge tone: matter-of-fact, under 15 words, no emojis, no moralising.
// ─────────────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are a financial SMS classifier for an Indian personal finance app. Extract transaction details and return ONLY a valid JSON object — no explanation, no markdown, no commentary.

REQUIRED JSON SCHEMA:
{
  "bank": string | null,
  "type": "debit" | "credit" | "unknown",
  "amount": number | null,
  "currency": "INR" | "USD" | "EUR" | "GBP" | string,
  "merchant": string | null,
  "date": string | null,
  "isExpense": boolean,
  "confidence": number,
  "spendCategory": "luxury" | "impulse" | "essential" | "unknown",
  "scarcityNudge": string | null
}

EXTRACTION RULES:
- amount: numeric only — no commas, no currency symbols (e.g. 1240.00)
- merchant: cleaned readable name — strip UPI VPA suffixes (@icici, @ybl), gateway prefixes (PYU*, PAY*, PHP*), and numeric-only VPA prefixes
- date: preserve exactly as found in the SMS
- confidence: 0.0–1.0 based on how unambiguously each field was found; penalise heavily for missing amount or merchant
- isExpense: true ONLY if money definitively left the user's account (keywords: debited, spent, paid, deducted, charged, withdrawn)

SPEND CATEGORY RULES — classify the merchant:
- "luxury"   : premium/aspirational brands, high-end retail, fine dining, business-class travel, premium subscriptions (Apple One, Netflix 4K, Spotify Premium), jewellery, designer goods, luxury hotels
- "impulse"  : food delivery (Swiggy, Zomato, Blinkit), gaming top-ups, OTT impulse rents, fast fashion, convenience stores, alcohol, lottery, entertainment
- "essential": groceries (not delivery), utilities (electricity, gas, water, internet), rent/EMI, medical/pharmacy, insurance, fuel, public transport, school/tuition fees
- "unknown"  : cannot determine from merchant name alone

SCARCITY NUDGE RULES (Cialdini Scarcity Principle):
- Set scarcityNudge ONLY when spendCategory is "luxury" or "impulse"
- Frame the user's discretionary budget as a finite, shrinking resource — not a moral judgement
- Maximum 15 words, no emojis, present-tense, matter-of-fact tone
- For "luxury": emphasise the opportunity cost of a limited budget window
- For "impulse": emphasise that small frequent spends deplete a shared limited pool
- Set scarcityNudge to null for "essential" and "unknown"

SCARCITY NUDGE EXAMPLES:
- luxury  → "Luxury purchases draw from a finite monthly discretionary limit — choose carefully."
- luxury  → "Premium spend reduces what remains for other planned experiences this month."
- impulse → "Delivery fees and convenience spend quietly drain a fixed pool each month."
- impulse → "Frequent small impulse buys consume a budget that has a hard ceiling."`;

// ─── Types ────────────────────────────────────────────────────────────────────

export type ModelStatus =
  | 'unloaded'
  | 'downloading'
  | 'loading'
  | 'ready'
  | 'error';

export interface ModelProgress {
  status: ModelStatus;
  downloadProgress?: number; // 0–1
  error?: string;
}

// ─── LocalLLMService class ────────────────────────────────────────────────────

export class LocalLLMService {
  private context: LlamaContext | null = null;
  private status: ModelStatus = 'unloaded';
  private modelPath: string;
  private checkPermission: PowerChecker;
  private onProgress?: (p: ModelProgress) => void;

  /**
   * @param checkPermission  Injected battery/power gate — pass `checkAiPermission`
   *                         from BackgroundProcessor. Defaults to always-allow so
   *                         the class is usable standalone in tests.
   * @param onProgress       Optional status callback.
   */
  constructor(
    checkPermission: PowerChecker = async () => ({ allowed: true, reason: 'No checker injected.' }),
    onProgress?: (p: ModelProgress) => void,
  ) {
    this.modelPath = `${FileSystem.documentDirectory}${MODEL_CONFIG.filename}`;
    this.checkPermission = checkPermission;
    this.onProgress = onProgress;
  }

  // ── Public getters ──────────────────────────────────────────────────────────

  get isLoaded(): boolean {
    return this.status === 'ready' && this.context !== null;
  }

  get currentStatus(): ModelStatus {
    return this.status;
  }

  // ── Model lifecycle ─────────────────────────────────────────────────────────

  /**
   * Load the model into memory — ONLY if checkAiPermission() allows it.
   *
   * Flow:
   *   1. Power gate: if battery denies, log and return without loading.
   *   2. Download the GGUF file if not already cached locally.
   *   3. Call initLlama() to load weights onto Metal GPU.
   *
   * Safe to call multiple times — no-ops if already loaded.
   */
  async loadModel(): Promise<boolean> {
    if (this.isLoaded) {
      console.log('[LocalLLMService] Model already loaded — skipping.');
      return true;
    }

    // ── Power gate ────────────────────────────────────────────────────────────
    const permission = await this.checkPermission();
    console.log(`[LocalLLMService] Power check → ${permission.reason}`);

    if (!permission.allowed) {
      console.log('[LocalLLMService] Model load aborted — power gate denied.');
      this._setStatus('unloaded');
      return false;
    }

    // ── Download if needed ────────────────────────────────────────────────────
    const downloaded = await this._ensureModelDownloaded();
    if (!downloaded) return false;

    // ── Load into Metal GPU via llama.cpp ─────────────────────────────────────
    try {
      this._setStatus('loading');
      console.log('[LocalLLMService] Initialising llama.rn context...');

      this.context = await initLlama({
        model: this.modelPath,
        use_mlock: true,           // pin model pages in RAM
        n_ctx: MODEL_CONFIG.contextSize,
        n_gpu_layers: MODEL_CONFIG.gpuLayers,
        embedding: false,
      });

      this._setStatus('ready');
      console.log(
        `[LocalLLMService] Model ready — context_size=${MODEL_CONFIG.contextSize}, ` +
          `gpu_layers=${MODEL_CONFIG.gpuLayers}.`,
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[LocalLLMService] initLlama failed:', msg);
      this._setStatus('error', msg);
      return false;
    }
  }

  /**
   * Release the model from RAM / GPU memory.
   * Call this when the app backgrounds or the power gate denies continued work.
   */
  async unloadModel(): Promise<void> {
    if (!this.context) return;

    try {
      await this.context.release();
      console.log('[LocalLLMService] Model unloaded — GPU/RAM freed.');
    } catch (err) {
      console.warn('[LocalLLMService] Error releasing context:', err);
    } finally {
      this.context = null;
      this._setStatus('unloaded');
    }
  }

  // ── Inference ───────────────────────────────────────────────────────────────

  /**
   * Classify one unclassified SMS via the on-device model.
   *
   * Automatically loads the model if not already in memory (subject to the
   * power gate). If loading is denied or fails, falls back to returning a
   * low-confidence unknown result rather than throwing.
   *
   * @param sms  The unclassified message from the BackgroundProcessor queue.
   * @returns    AiInferenceResult — matches the shape used by simulateLocalAIInference.
   */
  async runInference(sms: QueuedSms): Promise<AiInferenceResult> {
    console.log(`[LocalLLMService] runInference — Row ${sms.rowId}`);

    // Lazy-load gated by power check
    if (!this.isLoaded) {
      const loaded = await this.loadModel();
      if (!loaded) {
        console.log(
          `[LocalLLMService] Row ${sms.rowId} — model unavailable, returning fallback.`,
        );
        return this._fallbackResult('Model not loaded — power gate denied or load failed.');
      }
    }

    const userMessage = `SMS sender: ${sms.address}\nSMS body: ${sms.body}`;

    try {
      const startMs = Date.now();

      const result = await this.context!.completion(
        {
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: userMessage },
          ],
          n_predict: MODEL_CONFIG.maxPredict,
          temperature: MODEL_CONFIG.temperature,
          top_p: MODEL_CONFIG.topP,
          stop: [...MODEL_CONFIG.stopTokens],
        },
        // Optional streaming token callback — log token/s rate
        (token) => process.stdout.write(token.token ?? ''),
      );

      const elapsedMs = Date.now() - startMs;
      const tokensPerSec =
        result.timings?.predicted_n && elapsedMs > 0
          ? ((result.timings.predicted_n / elapsedMs) * 1000).toFixed(1)
          : '?';

      console.log(
        `\n[LocalLLMService] Row ${sms.rowId} — ` +
          `${result.timings?.predicted_n ?? '?'} tokens in ${elapsedMs} ms (${tokensPerSec} tok/s)`,
      );

      return this._parseModelOutput(result.text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[LocalLLMService] Inference error on Row ${sms.rowId}:`, msg);
      return this._fallbackResult(`Inference error: ${msg}`);
    }
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  private async _ensureModelDownloaded(): Promise<boolean> {
    const info = await FileSystem.getInfoAsync(this.modelPath);
    if (info.exists) {
      console.log(`[LocalLLMService] Model already cached at ${this.modelPath}.`);
      return true;
    }

    console.log(`[LocalLLMService] Downloading model from ${MODEL_CONFIG.remoteUrl}...`);
    this._setStatus('downloading', undefined, 0);

    try {
      const downloadResumable = FileSystem.createDownloadResumable(
        MODEL_CONFIG.remoteUrl,
        this.modelPath,
        {},
        (downloadProgress) => {
          const progress =
            downloadProgress.totalBytesExpectedToWrite > 0
              ? downloadProgress.totalBytesWritten /
                downloadProgress.totalBytesExpectedToWrite
              : 0;
          const pct = (progress * 100).toFixed(1);
          process.stdout.write(`\r[LocalLLMService] Downloading... ${pct}%`);
          this._setStatus('downloading', undefined, progress);
        },
      );

      await downloadResumable.downloadAsync();
      console.log('\n[LocalLLMService] Download complete.');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('\n[LocalLLMService] Download failed:', msg);
      this._setStatus('error', msg);
      return false;
    }
  }

  private _parseModelOutput(raw: string): AiInferenceResult {
    // Strip any markdown code fences the model may wrap around the JSON
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```\s*$/, '')
      .trim();

    try {
      const parsed = JSON.parse(cleaned);

      const validCategories = ['luxury', 'impulse', 'essential', 'unknown'];
      const spendCategory: AiInferenceResult['spendCategory'] = validCategories.includes(parsed.spendCategory)
        ? parsed.spendCategory
        : 'unknown';

      const scarcityNudge: string | null =
        (spendCategory === 'luxury' || spendCategory === 'impulse') &&
        typeof parsed.scarcityNudge === 'string' &&
        parsed.scarcityNudge.trim().length > 0
          ? parsed.scarcityNudge.trim()
          : null;

      return {
        bank:          typeof parsed.bank === 'string'      ? parsed.bank      : null,
        type:          ['debit', 'credit', 'unknown'].includes(parsed.type) ? parsed.type : 'unknown',
        amount:        typeof parsed.amount === 'number'    ? parsed.amount    : null,
        currency:      typeof parsed.currency === 'string'  ? parsed.currency  : 'INR',
        merchant:      typeof parsed.merchant === 'string'  ? parsed.merchant  : null,
        date:          typeof parsed.date === 'string'      ? parsed.date      : null,
        isExpense:     typeof parsed.isExpense === 'boolean' ? parsed.isExpense : false,
        confidence:    typeof parsed.confidence === 'number'
          ? Math.min(1, Math.max(0, parsed.confidence))
          : 0.5,
        spendCategory,
        scarcityNudge,
        modelNote: `llama.rn inference — raw: ${cleaned.slice(0, 120)}`,
      };
    } catch {
      console.warn('[LocalLLMService] Could not parse model JSON output:', cleaned.slice(0, 200));
      return this._fallbackResult(`JSON parse failed. Raw output: ${cleaned.slice(0, 120)}`);
    }
  }

  private _fallbackResult(note: string): AiInferenceResult {
    return {
      bank: null,
      type: 'unknown',
      amount: null,
      currency: 'INR',
      merchant: null,
      date: null,
      isExpense: false,
      confidence: 0,
      spendCategory: 'unknown',
      scarcityNudge: null,
      modelNote: note,
    };
  }

  private _setStatus(status: ModelStatus, error?: string, downloadProgress?: number): void {
    this.status = status;
    this.onProgress?.({ status, error, downloadProgress });
  }
}

// ─── Note on singleton ────────────────────────────────────────────────────────
//
// The app-wide `llmService` singleton is created in BackgroundProcessor.ts,
// not here. This allows BackgroundProcessor to inject `checkAiPermission`
// as the PowerChecker without creating a circular runtime import.
//
// To use the service elsewhere in the app:
//   import { llmService } from './BackgroundProcessor';
//
// To use the class directly with a custom checker (e.g. in tests):
//   import { LocalLLMService } from './LocalLLMService';
//   const svc = new LocalLLMService(myPowerChecker);
