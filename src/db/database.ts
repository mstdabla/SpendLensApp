import { openDatabaseSync, SQLiteDatabase } from 'expo-sqlite';

// ─── Open database ────────────────────────────────────────────────────────────

const db: SQLiteDatabase = openDatabaseSync('spendlens.db');

// ─── Schema & migration ───────────────────────────────────────────────────────
//
// Strategy:
//   • CREATE TABLE IF NOT EXISTS with the full schema (handles fresh installs)
//   • ALTER TABLE ADD COLUMN for each new field (handles existing installs;
//     SQLite throws if the column already exists — we catch and ignore those)
//   • CREATE UNIQUE INDEX IF NOT EXISTS on smsId (deduplication)
//
// To extend the schema in future: add a new ALTER TABLE entry to `migrations`
// and bump nothing else — it is safe to re-run on every launch.

db.execSync(`
  CREATE TABLE IF NOT EXISTS expenses (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    smsId         TEXT,
    rawText       TEXT    NOT NULL,
    bank          TEXT,
    type          TEXT,
    channel       TEXT,
    amount        TEXT,
    currency      TEXT    DEFAULT 'INR',
    merchant      TEXT,
    date          TEXT,
    savedAt       TEXT,
    spendCategory TEXT    DEFAULT 'unknown',
    scarcityNudge TEXT,
    confidence    REAL    DEFAULT 1.0,
    source        TEXT    DEFAULT 'rule_based',
    status        TEXT    NOT NULL DEFAULT 'unprocessed'
  );
`);

// Add columns that may be missing on existing installs
const migrations = [
  `ALTER TABLE expenses ADD COLUMN smsId         TEXT;`,
  `ALTER TABLE expenses ADD COLUMN bank          TEXT;`,
  `ALTER TABLE expenses ADD COLUMN type          TEXT;`,
  `ALTER TABLE expenses ADD COLUMN channel       TEXT;`,
  `ALTER TABLE expenses ADD COLUMN currency      TEXT DEFAULT 'INR';`,
  `ALTER TABLE expenses ADD COLUMN savedAt       TEXT;`,
  `ALTER TABLE expenses ADD COLUMN spendCategory TEXT DEFAULT 'unknown';`,
  `ALTER TABLE expenses ADD COLUMN scarcityNudge TEXT;`,
  `ALTER TABLE expenses ADD COLUMN confidence    REAL DEFAULT 1.0;`,
  `ALTER TABLE expenses ADD COLUMN source        TEXT DEFAULT 'rule_based';`,
  `ALTER TABLE expenses ADD COLUMN instrument    TEXT;`,
];

for (const sql of migrations) {
  try {
    db.execSync(sql);
  } catch {
    // Column already exists — safe to ignore
  }
}

// Unique index on smsId prevents duplicate SMS rows on re-scan
db.execSync(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_expenses_smsId ON expenses(smsId)
  WHERE smsId IS NOT NULL;
`);

// Per-instrument settings (card / account): the user's last bill date
db.execSync(`
  CREATE TABLE IF NOT EXISTS instruments (
    id           TEXT PRIMARY KEY,
    lastBillDate TEXT
  );
`);

// Simple key/value settings (OpenRouter key, model)
db.execSync(`
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );
`);

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ExpenseRow {
  id:            number;
  smsId:         string | null;
  rawText:       string;
  bank:          string | null;
  type:          string | null;   // 'debit' | 'credit' | 'refund' | 'transfer'
  channel:       string | null;
  amount:        string | null;
  currency:      string;
  merchant:      string | null;
  date:          string | null;
  savedAt:       string | null;
  spendCategory: string;
  scarcityNudge: string | null;
  confidence:    number;
  source:        string;
  status:        string;
  instrument?:   string | null;  // e.g. 'ICICI|card|1234' — see instrumentKey()
}

export interface InstrumentSetting {
  id:           string;
  lastBillDate: string | null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Insert a fully-formed expense row.
 * Uses INSERT OR IGNORE so duplicate smsIds are silently skipped.
 * Returns the inserted row ID, or 0 if the row was ignored (duplicate).
 */
export function saveExpense(row: Omit<ExpenseRow, 'id'>): number {
  const result = db.runSync(
    `INSERT OR IGNORE INTO expenses
       (smsId, rawText, bank, type, channel, amount, currency,
        merchant, date, savedAt, spendCategory, scarcityNudge,
        confidence, source, status, instrument)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    row.smsId,
    row.rawText,
    row.bank,
    row.type,
    row.channel,
    row.amount,
    row.currency,
    row.merchant,
    row.date,
    row.savedAt,
    row.spendCategory,
    row.scarcityNudge,
    row.confidence,
    row.source,
    row.status,
    row.instrument ?? null,
  );
  return result.lastInsertRowId;
}

/**
 * Update an existing row after AI extraction.
 * Also updates spendCategory and scarcityNudge if the model returned them.
 */
export function updateExpenseAI(
  id:            number,
  merchant:      string,
  amount:        string,
  spendCategory: string,
  scarcityNudge: string | null,
): void {
  db.runSync(
    `UPDATE expenses
     SET merchant = ?, amount = ?, spendCategory = ?,
         scarcityNudge = ?, source = 'ai_inference', status = 'processed'
     WHERE id = ?;`,
    merchant,
    amount,
    spendCategory,
    scarcityNudge,
    id,
  );
}

/**
 * Delete a single row by id — lets users remove false positives or duplicates.
 */
export function deleteExpense(id: number): void {
  db.runSync('DELETE FROM expenses WHERE id = ?;', id);
}

/**
 * Manually correct the type of a transaction (e.g. flip debit → credit when
 * someone paid you money that the parser misclassified).
 */
export function updateExpenseType(id: number, type: string): void {
  db.runSync('UPDATE expenses SET type = ? WHERE id = ?;', type, id);
}

/**
 * Save manual tag from TagSheet — updates both category and type in one shot.
 */
export function updateExpenseTag(id: number, spendCategory: string, type: string | null): void {
  db.runSync(
    `UPDATE expenses SET spendCategory = ?, type = ?, status = 'processed', source = 'manual' WHERE id = ?;`,
    spendCategory,
    type,
    id,
  );
}

/**
 * Wipe all rows — used from the debug panel to force a clean rescan.
 */
export function clearAllExpenses(): void {
  db.execSync('DELETE FROM expenses;');
}

/**
 * Fetch all expense rows, newest first.
 */
export function getAllExpenses(): ExpenseRow[] {
  return db.getAllSync(
    'SELECT * FROM expenses ORDER BY COALESCE(date, savedAt) DESC, id DESC;'
  ) as ExpenseRow[];
}

// ─── Instruments (cards / accounts) ──────────────────────────────────────────

/**
 * Build a stable key for the card/account a transaction used.
 * 'ICICI|card|1234', 'Kotak|account|5678', or 'Paytm|other|' when no last-4.
 */
export function instrumentKey(
  bank: string | null,
  cardLast4: string | null,
  accountLast4: string | null,
): string | null {
  if (!bank) return null;
  if (cardLast4)    return `${bank}|card|${cardLast4}`;
  if (accountLast4) return `${bank}|account|${accountLast4}`;
  return `${bank}|other|`;
}

/** Rows saved before instruments existed — re-parsed once to fill the column. */
export function getRowsMissingInstrument(): { id: number; bank: string; rawText: string }[] {
  return db.getAllSync(
    `SELECT id, bank, rawText FROM expenses
     WHERE instrument IS NULL AND bank IS NOT NULL AND rawText IS NOT NULL;`
  ) as { id: number; bank: string; rawText: string }[];
}

export function setExpenseInstrument(id: number, instrument: string): void {
  db.runSync('UPDATE expenses SET instrument = ? WHERE id = ?;', instrument, id);
}

export function getInstrumentSettings(): InstrumentSetting[] {
  return db.getAllSync('SELECT id, lastBillDate FROM instruments;') as InstrumentSetting[];
}

/** Save the user's last bill / payment date (ISO yyyy-mm-dd) for a card or account. */
export function setInstrumentBillDate(id: string, lastBillDate: string): void {
  db.runSync(
    `INSERT INTO instruments (id, lastBillDate) VALUES (?, ?)
     ON CONFLICT(id) DO UPDATE SET lastBillDate = excluded.lastBillDate;`,
    id,
    lastBillDate,
  );
}

// ─── Settings ────────────────────────────────────────────────────────────────

export function getSetting(key: string): string | null {
  const r = db.getFirstSync('SELECT value FROM settings WHERE key = ?;', key) as { value: string | null } | null;
  return r?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.runSync(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value;`,
    key,
    value,
  );
}

export function deleteSetting(key: string): void {
  db.runSync('DELETE FROM settings WHERE key = ?;', key);
}

// ─── Full manual edit ────────────────────────────────────────────────────────

export interface ManualFields {
  type:          string;
  amount:        string;
  currency:      string;
  merchant:      string | null;
  bank:          string | null;
  channel:       string | null;
  date:          string;          // ISO
  spendCategory: string;
  instrument:    string | null;
  source:        'manual' | 'ai_inference';
}

/** Overwrite every user-editable field of an existing row. */
export function updateExpenseFull(id: number, f: ManualFields): void {
  db.runSync(
    `UPDATE expenses
     SET type = ?, amount = ?, currency = ?, merchant = ?, bank = ?, channel = ?,
         date = ?, spendCategory = ?, instrument = ?, source = ?,
         confidence = 1.0, status = 'processed'
     WHERE id = ?;`,
    f.type, f.amount, f.currency, f.merchant, f.bank, f.channel,
    f.date, f.spendCategory, f.instrument, f.source, id,
  );
}

/** Insert a transaction typed in by hand (no SMS). */
export function addManualExpense(f: ManualFields, rawText: string): number {
  const now = new Date().toISOString();
  return saveExpense({
    smsId:         `manual-${Date.now()}`,
    rawText,
    bank:          f.bank,
    type:          f.type,
    channel:       f.channel,
    amount:        f.amount,
    currency:      f.currency,
    merchant:      f.merchant,
    date:          f.date,
    savedAt:       now,
    spendCategory: f.spendCategory,
    scarcityNudge: null,
    confidence:    1.0,
    source:        f.source,
    status:        'processed',
    instrument:    f.instrument,
  });
}
