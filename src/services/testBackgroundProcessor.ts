// ─────────────────────────────────────────────────────────────────────────────
// testBackgroundProcessor.ts  —  SpendLens
//
// Simulates an "Unsolved Queue" of 5 unclassified SMS messages and runs them
// through processQueue() with a mocked battery that changes between messages.
//
// Run with:
//   npx tsx src/services/testBackgroundProcessor.ts
//
// Battery scenario (designed to trip every branch of checkAiPermission):
//   Msg 1  →  75 %, not charging  →  High Power          → ALLOW
//   Msg 2  →  35 %, charging      →  Charging Mid-Power  → ALLOW
//   Msg 3  →  60 %, not charging  →  High Power          → ALLOW
//   Msg 4  →  18 %, not charging  →  Survival Mode       → DENY  ← queue stops here
//   Msg 5  →  never reached
// ─────────────────────────────────────────────────────────────────────────────

import {
  processQueue,
  _setPowerStateOverride,
  QueuedSms,
  PowerState,
} from './BackgroundProcessor';
import { ParseResult } from '../parser/MobileParser';

// ─── Unsolved Queue ───────────────────────────────────────────────────────────
// These bodies come from banks / formats not covered by any rule-based template,
// so MobileParser will return status='unclassified' and hand them to AI inference.

const UNSOLVED_QUEUE: QueuedSms[] = [
  {
    rowId: 101,
    address: 'AD-HDFCBK-S',
    body: 'Your HDFC Bank Credit Card XX4821 has been debited for INR 1,240.00 at SWIGGY INSTAMART on 05-Apr-2026. Available limit: INR 87,500.00.',
  },
  {
    rowId: 102,
    address: 'BZ-PAYTMB-S',
    body: 'INR 599.00 paid from Paytm Wallet to Netflix India on 05/04/2026. Txn ID: PTM2026040512345. Wallet balance: INR 840.50.',
  },
  {
    rowId: 103,
    address: 'JK-SBIINB-S',
    body: 'Dear Customer, INR 3,500.00 has been debited from your SBI account XX6712 to VPA zomato.fd@icici on 05-04-26. UPI Ref No: 512938476201.',
  },
  {
    rowId: 104,
    address: 'AD-AMZNPB-S',
    body: 'Amazon Pay: INR 2,199.00 charged to your Amazon Pay Later account for order #408-9123456-7890123. Due date: 15-May-2026.',
  },
  {
    rowId: 105,
    address: 'VK-PHONEPE-S',
    body: 'PhonePe: You have paid INR 450.00 to Ola Cabs via UPI on 05 Apr 2026. UTR: 512345678901. Your available UPI limit: INR 99,550.00.',
  },
];

// ─── Per-message mock battery schedule ───────────────────────────────────────
// Index corresponds to position in UNSOLVED_QUEUE.

const BATTERY_SCHEDULE: PowerState[] = [
  { batteryLevel: 0.75, batteryPercent: 75, isCharging: false }, // Msg 1 → High Power    → ALLOW
  { batteryLevel: 0.35, batteryPercent: 35, isCharging: true  }, // Msg 2 → Mid + Charging → ALLOW
  { batteryLevel: 0.60, batteryPercent: 60, isCharging: false }, // Msg 3 → High Power    → ALLOW
  { batteryLevel: 0.18, batteryPercent: 18, isCharging: false }, // Msg 4 → Survival Mode → DENY
  { batteryLevel: 0.22, batteryPercent: 22, isCharging: false }, // Msg 5 → never reached
];

// ─── Collected results ────────────────────────────────────────────────────────

const collectedResults: ParseResult[] = [];

function onResult(result: ParseResult): void {
  collectedResults.push(result);
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log('═'.repeat(70));
  console.log('  SpendLens — BackgroundProcessor Survival Mode Test');
  console.log('═'.repeat(70));
  console.log();
  console.log('Queue size   :', UNSOLVED_QUEUE.length, 'messages');
  console.log('Battery plan :');
  BATTERY_SCHEDULE.forEach((b, i) => {
    const label = i < UNSOLVED_QUEUE.length
      ? `Msg ${UNSOLVED_QUEUE[i].rowId}`
      : '(unreachable)';
    console.log(
      `  ${label}  →  ${b.batteryPercent}% ${b.isCharging ? '⚡ charging' : '         '}`,
    );
  });
  console.log();

  // Wrap processQueue so we can inject the right battery state before each
  // message's power check.  We do this by replacing the override before each
  // iteration — processQueue calls checkAiPermission() synchronously at the
  // top of every loop, so setting it just before the await resolves is enough.
  //
  // Strategy: pre-load msg[0]'s battery, then intercept via a Proxy-style
  // schedule by updating the override inside the onResult callback (which fires
  // after each successful parse) and also before the queue starts.

  let messageIndex = 0;

  function advanceBattery(): void {
    if (messageIndex < BATTERY_SCHEDULE.length) {
      _setPowerStateOverride(BATTERY_SCHEDULE[messageIndex]);
      messageIndex++;
    }
  }

  // Wrap onResult to advance the battery schedule after each processed message
  const wrappedOnResult = (result: ParseResult): void => {
    onResult(result);
    advanceBattery(); // next message gets the next battery level
  };

  // Prime the first message's battery before processQueue begins
  advanceBattery();

  console.log('─'.repeat(70));
  const remaining = await processQueue(UNSOLVED_QUEUE, wrappedOnResult);
  console.log('─'.repeat(70));

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log();
  console.log('SUMMARY');
  console.log('─'.repeat(70));
  console.log(`Processed : ${collectedResults.length} / ${UNSOLVED_QUEUE.length} message(s)`);
  console.log(`Remaining : ${remaining.length} message(s) left in queue`);

  if (remaining.length > 0) {
    console.log('Unprocessed rows:', remaining.map((s) => s.rowId).join(', '));
  }

  console.log();
  console.log('Results per processed message:');
  for (const r of collectedResults) {
    const tx = r.transaction;
    if (tx) {
      console.log(
        `  Row ${r.smsRowId}: [${r.status}] ${tx.templateMatched} | ` +
          `${tx.currency} ${tx.amount ?? '-'} | merchant=${tx.merchant || '-'}`,
      );
    } else {
      console.log(`  Row ${r.smsRowId}: [${r.status}] reason=${r.reason ?? '-'}`);
    }
  }

  // Restore battery to real hardware when done
  _setPowerStateOverride(null);

  console.log();
  console.log('Test complete ✓');
}

main().catch((err) => {
  console.error('[Test] Fatal error:', err);
  process.exit(1);
});
