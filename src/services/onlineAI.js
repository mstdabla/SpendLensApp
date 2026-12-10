// OpenRouter client. The key lives on the phone (SQLite settings table).
// Only the SMS text is sent, with long digit runs (account / phone numbers) masked.

import { getSetting } from '../db/database';

export const DEFAULT_MODEL = 'google/gemini-2.0-flash-001';
const URL = 'https://openrouter.ai/api/v1/chat/completions';

export function getAIConfig() {
  return {
    key:   (getSetting('openrouter_key') ?? '').trim(),
    model: (getSetting('openrouter_model') ?? '').trim() || DEFAULT_MODEL,
  };
}

export function hasAIKey() {
  return getAIConfig().key.length > 0;
}

function mask(text) {
  // keep last 4 of any 7+ digit run
  return text.replace(/\d{7,}/g, m => 'X'.repeat(m.length - 4) + m.slice(-4));
}

const SYSTEM = `You extract transaction details from ONE Indian bank/UPI/card SMS.
Reply with ONLY a JSON object, no other text:
{"type":"debit|credit|refund|transfer","amount":"1234.50","currency":"INR","merchant":"short clean name or null","bank":"bank name or null","channel":"UPI|Card|NetBanking|ATM|Wallet|Other","cardLast4":"4 digits or null","accountLast4":"4 digits or null","date":"YYYY-MM-DD or null","category":"rent|groceries|food|shopping|transport|health|entertain|bills|transfer|business|order|investment|essential|impulse|luxury|unknown"}
Rules: debit = money spent; credit = money received; refund = money returned; transfer = own-account move or credit card bill payment. Use null when unsure. Never invent values.`;

/**
 * @param {string} rawText SMS body
 * @returns {Promise<object>} normalized fields (see below); throws Error with a readable message
 */
export async function extractWithOpenRouter(rawText) {
  const { key, model } = getAIConfig();
  if (!key) throw new Error('No OpenRouter key. Add it in Settings.');

  const res = await fetch(URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'X-Title': 'SpendLens',
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 250,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: mask(rawText) },
      ],
    }),
  });

  const body = await res.text();
  if (!res.ok) {
    let msg = body;
    try { msg = JSON.parse(body)?.error?.message ?? body; } catch {}
    throw new Error(`OpenRouter ${res.status}: ${String(msg).slice(0, 160)}`);
  }

  let content = '';
  try { content = JSON.parse(body).choices[0].message.content ?? ''; } catch {
    throw new Error('Unexpected reply from OpenRouter.');
  }
  const m = content.replace(/```(?:json)?/gi, '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI did not return JSON.');
  let o;
  try { o = JSON.parse(m[0]); } catch { throw new Error('AI returned bad JSON.'); }

  const clean = v => (v == null || String(v).trim() === '' || String(v).toLowerCase() === 'null') ? null : String(v).trim();
  const type = ['debit', 'credit', 'refund', 'transfer'].includes(o.type) ? o.type : 'debit';
  const amount = clean(o.amount)?.replace(/[^0-9.]/g, '') ?? null;
  const d4 = v => { const s = clean(v)?.replace(/\D/g, ''); return s && s.length >= 4 ? s.slice(-4) : null; };
  return {
    type,
    amount,
    currency:     (clean(o.currency) ?? 'INR').toUpperCase(),
    merchant:     clean(o.merchant),
    bank:         clean(o.bank),
    channel:      clean(o.channel),
    cardLast4:    d4(o.cardLast4),
    accountLast4: d4(o.accountLast4),
    date:         /^\d{4}-\d{2}-\d{2}$/.test(o.date ?? '') ? o.date : null,
    category:     clean(o.category) ?? 'unknown',
  };
}
