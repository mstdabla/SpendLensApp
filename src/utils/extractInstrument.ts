// ─────────────────────────────────────────────────────────────────────────────
// extractInstrument.ts  —  SpendLens
// Finds the card / account last-4 digits in a bank SMS body.
// Used as a fallback when the parser template has no card_last4 /
// account_last4 group, and to backfill rows saved before instruments existed.
// ─────────────────────────────────────────────────────────────────────────────

const CARD_RE    = /card\s*(?:no\.?\s*)?(?:ending\s*(?:with\s*)?)?[xX*]*\s*(\d{4})\b/i;
const ACCOUNT_RE = /(?:a\/c|\bac\b|acct|account)\s*(?:no\.?\s*)?[xX*]+\s*(\d{4})\b/i;

export function extractLast4(body: string): { cardLast4: string | null; accountLast4: string | null } {
  const card = body.match(CARD_RE);
  if (card) return { cardLast4: card[1], accountLast4: null };
  const acct = body.match(ACCOUNT_RE);
  if (acct) return { cardLast4: null, accountLast4: acct[1] };
  return { cardLast4: null, accountLast4: null };
}

/** 'ICICI|card|1234' → 'ICICI Card ••1234' */
export function instrumentLabel(key: string): string {
  const [bank, kind, last4] = key.split('|');
  if (kind === 'card')    return `${bank} Card ••${last4}`;
  if (kind === 'account') return `${bank} A/c ••${last4}`;
  return bank;
}
