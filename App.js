import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  Modal,
  PermissionsAndroid,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  unstable_batchedUpdates,
} from 'react-native';

import AnalyticsPanel from './src/screens/AnalyticsPanel';
import CategoryPanel  from './src/screens/CategoryPanel';
import BillsPanel     from './src/screens/BillsPanel';
import TagSheet       from './src/screens/TagSheet';
import SettingsSheet  from './src/screens/SettingsSheet';
import ManualEntrySheet from './src/screens/ManualEntrySheet';
import { processQueue, _setPowerStateOverride } from './src/services/BackgroundProcessor';

const SCREEN_WIDTH = Dimensions.get('window').width;
import SmsAndroid from 'react-native-get-sms-android';
import { saveExpense, getAllExpenses, updateExpenseAI, clearAllExpenses, deleteExpense, updateExpenseType, updateExpenseTag, updateExpenseFull, addManualExpense, instrumentKey, getRowsMissingInstrument, setExpenseInstrument } from './src/db/database';
import { extractLast4 } from './src/utils/extractInstrument';
import { DateRangeBar, DateRangePicker } from './src/components/DateRange';
import { startOfDay, endOfDay } from './src/utils/dateRange';
import { extractWithOpenRouter, hasAIKey } from './src/services/onlineAI';
import { MobileParser } from './src/parser/MobileParser';
import { isFinancialSMS } from './src/utils/smsGatekeeper';
import { normalizeMerchant } from './src/utils/normalizeMerchant';

// ─── Sample queue used by the Debug panel ─────────────────────────────────────
// A representative spread of Indian bank SMS bodies to exercise the full
// rule-based → AI-inference pipeline.

const DEBUG_QUEUE = [
  {
    rowId: 901,
    address: 'AD-ICICIB-S',
    body: 'ICICI Bank: INR 1,499.00 debited from a/c XX4321 on 05-Apr-2026 at NETFLIX INDIA. Avl Bal: INR 42,310.00.',
  },
  {
    rowId: 902,
    address: 'AD-HDFCBK-S',
    body: 'Your HDFC Bank Credit Card XX9812 has been debited for INR 2,350.00 at MYNTRA on 05-Apr-2026. Available limit: INR 64,500.00.',
  },
  {
    rowId: 903,
    address: 'BZ-PAYTMB-S',
    body: 'INR 199.00 paid from Paytm Wallet to Spotify India on 05/04/2026. Txn ID: PTM2026040567890. Wallet balance: INR 620.00.',
  },
  {
    rowId: 904,
    address: 'JK-SBIINB-S',
    body: 'Dear Customer, INR 750.00 has been debited from your SBI account XX3344 to VPA zomato@upi on 05-04-26. UPI Ref No: 512938001122.',
  },
  {
    rowId: 905,
    address: 'VK-PHONEPE-S',
    body: 'PhonePe: You have paid INR 299.00 to Amazon Prime via UPI on 05 Apr 2026. UTR: 512345100200. Your available UPI limit: INR 99,701.00.',
  },
];

// ─── Forex — fixed INR conversion rates ───────────────────────────────────────
// Update these once in a while; no live API needed for personal use.
const FOREX_RATES = {
  INR: 1,
  USD: 85,
  EUR: 91,
  GBP: 107,
  AED: 23,
  SGD: 63,
  AUD: 54,
  CAD: 62,
  JPY: 0.56,
  GBP: 107,
};

/** Convert any supported currency to INR. Falls back to 1:1 if unknown. */
function toINR(amount, currency) {
  const n = parseFloat(amount) || 0;
  const rate = FOREX_RATES[(currency ?? 'INR').toUpperCase()] ?? 1;
  return n * rate;
}

// ─── SMS scan config ──────────────────────────────────────────────────────────
// Adjust these two constants to control how far back the inbox scanner reaches.
// minDate: new Date('2026-01-01').getTime() = since start of 2026
// maxCount: hard cap regardless of date (whichever limit is hit first wins)

const SMS_SCAN_MAX_COUNT = 2000;
const SMS_SCAN_MIN_DATE  = new Date('2026-01-01').getTime(); // 1 Jan 2026

// ─── Debug battery presets ────────────────────────────────────────────────────

const BATTERY_PRESETS = [
  { label: 'High Power  (75%, unplugged)',   state: { batteryLevel: 0.75, batteryPercent: 75, isCharging: false } },
  { label: 'Mid + Charging (35%, charging)', state: { batteryLevel: 0.35, batteryPercent: 35, isCharging: true  } },
  { label: 'Conservative (40%, unplugged)',  state: { batteryLevel: 0.40, batteryPercent: 40, isCharging: false } },
  { label: 'Survival Mode (15%, unplugged)', state: { batteryLevel: 0.15, batteryPercent: 15, isCharging: false } },
  { label: 'Real hardware (no override)',    state: null },
];

// ─── App ──────────────────────────────────────────────────────────────────────

export default function App() {
  const [debugOpen,         setDebugOpen]         = useState(false);
  const [running,           setRunning]           = useState(false);
  const [logs,              setLogs]              = useState([]);
  const [batteryIdx,        setBatteryIdx]        = useState(0);
  const [expenses,          setExpenses]          = useState([]);
  const [period,            setPeriod]            = useState('monthly');   // analytics panel only
  const [timeFilter,        setTimeFilter]        = useState('3M');        // main list filter
  const [currentPanel,      setCurrentPanel]      = useState(1);           // 0=Categories 1=Main 2=Analytics 3=Bills
  const [selectedCategory,  setSelectedCategory]  = useState(null);
  const [tagSheetItem,      setTagSheetItem]      = useState(null);
  const [manualOpen,        setManualOpen]        = useState(false);       // ManualEntrySheet
  const [manualItem,        setManualItem]        = useState(null);        // null = add new
  const [settingsOpen,      setSettingsOpen]      = useState(false);
  const aiRunning = useRef(false);
  const [mainRange,         setMainRange]         = useState(null);        // { start, end } for CUSTOM
  const [periodRange,       setPeriodRange]       = useState(null);        // custom range for Analytics + Categories
  const [rangePicker,       setRangePicker]       = useState(null);        // 'main' | 'period' | null
  const pagerRef = useRef(null);

  // ── Time-filter start date ────────────────────────────────────────────────
  const TIME_FILTER_OPTIONS = ['1M', '3M', '6M', 'ALL', 'CUSTOM'];
  const TIME_FILTER_BUTTONS = { CUSTOM: 'Custom' };
  const TIME_FILTER_LABELS  = { '1M': 'Last 30 days', '3M': 'Last 3 months', '6M': 'Last 6 months', ALL: 'All time', CUSTOM: 'Custom range' };

  const getTimeFilterStart = useCallback((tf) => {
    if (tf === 'CUSTOM' && mainRange) return startOfDay(mainRange.start);
    if (tf === 'ALL' || tf === 'CUSTOM') return new Date(0);
    const now = new Date();
    const s = new Date(now);
    if (tf === '1M') s.setMonth(s.getMonth() - 1);
    if (tf === '3M') s.setMonth(s.getMonth() - 3);
    if (tf === '6M') s.setMonth(s.getMonth() - 6);
    s.setHours(0, 0, 0, 0);
    return s;
  }, [mainRange]);

  // ── Period start helper (Analytics panel) ────────────────────────────────
  const getPeriodStart = useCallback((p) => {
    const now = new Date();
    if (p === 'weekly') {
      const s = new Date(now); s.setDate(now.getDate() - 6); s.setHours(0, 0, 0, 0); return s;
    }
    if (p === 'monthly')  return new Date(now.getFullYear(), now.getMonth(), 1);
    if (p === '3months') { const s = new Date(now); s.setMonth(now.getMonth() - 3); s.setHours(0, 0, 0, 0); return s; }
    return new Date(now.getFullYear(), 0, 1); // ytd
  }, []);

  // ── Main panel filtering + stats (driven by timeFilter) ──────────────────
  const { filtered, totalSpent, totalRefunded, netSpend, runRate, periodLabel, categoryBreakdown, rangeStart, rangeEnd } = useMemo(() => {
    const now   = new Date();
    const start = getTimeFilterStart(timeFilter);
    const end   = timeFilter === 'CUSTOM' && mainRange ? endOfDay(mainRange.end) : now;

    const inPeriod = expenses.filter(e => {
      const d = new Date(e.date ?? e.savedAt ?? 0);
      return d >= start && d <= end;
    });

    // Dates shown under the filter: "All time" starts at the oldest transaction
    const last       = expenses[expenses.length - 1];
    const oldest     = last ? new Date(last.date ?? last.savedAt ?? now) : now;
    const rangeStart = start.getTime() === 0 ? oldest : start;
    const rangeEnd   = end;

    // Apply selectedCategory filter on top
    const filtered = selectedCategory
      ? inPeriod.filter(e => (e.spendCategory ?? 'unknown') === selectedCategory)
      : inPeriod;

    // Only count rows explicitly tagged as debit — never guess from null type
    const debits  = inPeriod.filter(e => e.type === 'debit');
    const credits = inPeriod.filter(e => e.type === 'credit' || e.type === 'refund');

    const totalSpent     = debits.reduce((s, e)  => s + toINR(e.amount, e.currency), 0);
    const totalRefunded  = credits.reduce((s, e) => s + toINR(e.amount, e.currency), 0);
    const netSpend       = totalSpent - totalRefunded;

    // Run rate — only meaningful for defined windows
    const daysElapsed = Math.max(1, Math.ceil((now - start) / 86400000));
    const totalDays   = timeFilter === '1M' ? 30 : timeFilter === '3M' ? 90 : timeFilter === '6M' ? 180 : daysElapsed;
    const runRate     = timeFilter === 'ALL' || timeFilter === 'CUSTOM' ? 0 : (totalSpent / daysElapsed) * totalDays;

    const periodLabel = TIME_FILTER_LABELS[timeFilter] ?? timeFilter;

    // Category breakdown for chips
    const catMap = {};
    debits.forEach(e => {
      const cat = e.spendCategory ?? 'unknown';
      catMap[cat] = (catMap[cat] ?? 0) + toINR(e.amount, e.currency);
    });
    const categoryBreakdown = Object.entries(catMap)
      .sort((a, b) => b[1] - a[1])
      .map(([cat, amt]) => ({ cat, amt }));

    return { filtered, totalSpent, totalRefunded, netSpend, runRate, periodLabel, categoryBreakdown, rangeStart, rangeEnd };
  }, [expenses, timeFilter, selectedCategory, getTimeFilterStart, mainRange]);

  // ── DB fetch ─────────────────────────────────────────────────────────────────
  const fetchExpenses = useCallback(() => {
    try {
      // One-time backfill: tag older rows with the card/account they used
      getRowsMissingInstrument().forEach(r => {
        const { cardLast4, accountLast4 } = extractLast4(r.rawText);
        const key = instrumentKey(r.bank, cardLast4, accountLast4);
        if (key) setExpenseInstrument(r.id, key);
      });
      const rows = getAllExpenses();
      setExpenses(rows);
    } catch (err) {
      console.warn('[App] fetchExpenses error:', err);
    }
  }, []);

  // Initial load
  useEffect(() => {
    fetchExpenses();
  }, [fetchExpenses]);

  // ── SMS inbox scanner ────────────────────────────────────────────────────────
  const scanInbox = useCallback(async () => {
    if (Platform.OS !== 'android') return;
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.READ_SMS,
      );

        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          console.warn('[App] READ_SMS permission denied — inbox scan skipped.');
          return;
        }

        SmsAndroid.list(
          JSON.stringify({
            box:      'inbox',
            maxCount: SMS_SCAN_MAX_COUNT,
            minDate:  SMS_SCAN_MIN_DATE,
          }),
          (error) => {
            console.warn('[App] SmsAndroid.list error:', error);
          },
          (count, smsList) => {
            const messages = JSON.parse(smsList);
            console.log(`[App] Total messages found: ${count} (returned: ${messages.length})`);
            if (messages.length === 0) return;

            const parser = new MobileParser();
            let ruleCount = 0;
            let unclassifiedCount = 0;
            let skippedCount = 0;

            messages.forEach((msg, i) => {
              if (!msg.body) return;

              // Gate 1: financial SMS check — drops OTPs, promos, alerts
              if (!isFinancialSMS(msg.body)) {
                skippedCount++;
                return;
              }

              const smsId  = String(msg._id ?? `${msg.date}-${i}`);
              const smsDate = msg.date
                ? new Date(parseInt(msg.date)).toISOString()
                : new Date().toISOString();
              const now = new Date().toISOString();

              // Gate 2: rule-based parser
              const parsed = parser.processSms(i + 1, msg.address ?? '', msg.body);

              if ((parsed.status === 'expense' || parsed.status === 'non_expense') && parsed.transaction) {
                const tx = parsed.transaction;

                // Map parser type to DB type
                const isTransfer = /credit card.*payment|cc\s*bill|bill\s*pay/i.test(msg.body);
                let dbType = tx.type ?? 'debit';
                if (isTransfer)                              dbType = 'transfer';
                else if (tx.type === 'credit_refund')        dbType = 'refund';
                else if (tx.type === 'credit_payment')       dbType = 'credit';
                else if (tx.type === 'debit')                dbType = 'debit';

                // Which card / account was used (template groups first, SMS text as fallback)
                const fallback = extractLast4(msg.body);
                const instrument = instrumentKey(
                  tx.bank,
                  tx.cardLast4 ?? fallback.cardLast4,
                  tx.accountLast4 ?? (tx.cardLast4 ? null : fallback.accountLast4),
                );

                saveExpense({
                  smsId,
                  rawText:       msg.body,
                  bank:          tx.bank,
                  type:          dbType,
                  channel:       tx.channel,
                  amount:        String(tx.amount ?? ''),
                  currency:      tx.currency ?? 'INR',
                  merchant:      normalizeMerchant(tx.merchant),
                  date:          smsDate,
                  savedAt:       now,
                  spendCategory: 'unknown',
                  scarcityNudge: null,
                  confidence:    1.0,
                  source:        'rule_based',
                  status:        'processed',
                  instrument,
                });
                ruleCount++;

              } else if (parsed.status === 'unclassified') {
                saveExpense({
                  smsId,
                  rawText:       msg.body,
                  bank:          null,
                  type:          null,
                  channel:       null,
                  amount:        null,
                  currency:      'INR',
                  merchant:      null,
                  date:          smsDate,
                  savedAt:       now,
                  spendCategory: 'unknown',
                  scarcityNudge: null,
                  confidence:    0,
                  source:        'rule_based',
                  status:        'unprocessed',
                });
                unclassifiedCount++;
              }
              // noise / not_expense: skip entirely
            });

            console.log(
              `[App] Scan complete — rule-based: ${ruleCount}, ` +
              `unclassified: ${unclassifiedCount}, skipped: ${skippedCount}`
            );

            unstable_batchedUpdates(() => fetchExpenses());
            autoAIUnparsed();
          },
        );
    } catch (err) {
      console.warn('[App] Inbox scan failed:', err);
    }
  }, [fetchExpenses]);

  // Run scan once on mount
  useEffect(() => {
    scanInbox();
  }, [scanInbox]);

  // Scroll pager to centre panel (index 1) after first render
  useEffect(() => {
    const t = setTimeout(() => {
      pagerRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false });
    }, 80);
    return () => clearTimeout(t);
  }, []);

  // Intercept console.log during a run so we can surface it in the debug panel
  function appendLog(msg) {
    setLogs((prev) => [...prev, { id: Date.now() + Math.random(), text: msg }]);
  }

  async function runDebugQueue() {
    if (running) return;
    setRunning(true);
    setLogs([]);

    const preset = BATTERY_PRESETS[batteryIdx];
    _setPowerStateOverride(preset.state);
    appendLog(`Battery override: ${preset.label}`);
    appendLog(`Queuing ${DEBUG_QUEUE.length} messages…`);

    // Capture processQueue's side-effect logs by temporarily replacing console.log
    const originalLog = console.log;
    console.log = (...args) => {
      originalLog(...args);
      appendLog(args.join(' '));
    };

    try {
      const remaining = await processQueue(DEBUG_QUEUE, (result) => {
        const tx = result.transaction;
        if (tx) {
          appendLog(
            `  ✓ Row ${result.smsRowId}: ${tx.currency} ${tx.amount ?? '-'} @ ${tx.merchant ?? '-'}`,
          );
        } else {
          appendLog(`  · Row ${result.smsRowId}: [${result.status}] ${result.reason ?? ''}`);
        }
      });

      appendLog(
        remaining.length === 0
          ? `Queue complete — all ${DEBUG_QUEUE.length} messages processed.`
          : `Halted — ${remaining.length} message(s) remain (power denied).`,
      );
    } catch (err) {
      appendLog(`ERROR: ${err?.message ?? String(err)}`);
    } finally {
      console.log = originalLog;
      _setPowerStateOverride(null); // restore real hardware
      setRunning(false);
    }
  }

  function cycleBattery(dir) {
    setBatteryIdx((i) => (i + dir + BATTERY_PRESETS.length) % BATTERY_PRESETS.length);
  }

  // Ask OpenRouter to read one SMS and save the result. Returns true on success.
  async function aiFillRow(item) {
    const r = await extractWithOpenRouter(item.rawText);
    if (!r.amount || !(parseFloat(r.amount) > 0)) throw new Error('AI could not find an amount.');
    const bank = r.bank ?? item.bank ?? null;
    updateExpenseFull(item.id, {
      type:          r.type,
      amount:        String(parseFloat(r.amount)),
      currency:      r.currency,
      merchant:      normalizeMerchant(r.merchant) ?? r.merchant ?? null,
      bank,
      channel:       r.channel,
      date:          r.date ? new Date(r.date + 'T12:00:00').toISOString() : (item.date ?? item.savedAt ?? new Date().toISOString()),
      spendCategory: r.category ?? 'unknown',
      instrument:    instrumentKey(bank, r.cardLast4, r.cardLast4 ? null : r.accountLast4),
      source:        'ai_inference',
    });
    return true;
  }

  // Manual button path: try AI, and if it fails open the manual form.
  async function extractDataWithAI(item) {
    if (!hasAIKey()) { setSettingsOpen(true); return; }
    try {
      await aiFillRow(item);
      fetchExpenses();
    } catch (err) {
      Alert.alert('AI could not read this', `${err.message}\n\nFill it in by hand?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Fill by hand', onPress: () => { setManualItem(item); setManualOpen(true); } },
      ]);
    }
  }

  // After a scan: let AI try rows the rules could not read (max 10 per refresh).
  async function autoAIUnparsed() {
    if (aiRunning.current || !hasAIKey()) return;
    aiRunning.current = true;
    try {
      const todo = getAllExpenses().filter(e => e.status === 'unprocessed').slice(0, 10);
      for (const row of todo) {
        try { await aiFillRow(row); }
        catch (err) {
          console.warn('[AI] auto-fill failed:', err.message);
          if (/OpenRouter (401|402|403|429)|No OpenRouter key|fetch|Network/i.test(err.message)) break; // key / quota / offline: stop
        }
      }
    } finally {
      aiRunning.current = false;
      fetchExpenses();
    }
  }

  function handleManualSave(fields, item) {
    if (item) updateExpenseFull(item.id, fields);
    else addManualExpense(fields, 'Added manually');
    setManualOpen(false);
    setManualItem(null);
    fetchExpenses();
  }

  // Tap → open TagSheet for tagging
  function handleCardPress(item) {
    // Rules + AI could not read it: open the full form. Otherwise quick tag sheet.
    if (item.status === 'unprocessed') { setManualItem(item); setManualOpen(true); }
    else setTagSheetItem(item);
  }

  // Long-press → destructive actions (delete / AI extract)
  function handleCardLongPress(item) {
    Alert.alert(
      item.merchant ?? 'Transaction',
      'What would you like to do?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: '✦ Read with AI',
          onPress: () => extractDataWithAI(item),
        },
        {
          text: '✎ Edit all details',
          onPress: () => { setManualItem(item); setManualOpen(true); },
        },
        {
          text: '🗑  Delete transaction',
          style: 'destructive',
          onPress: () => {
            Alert.alert(
              'Delete transaction?',
              'Removes it from SpendLens. Original SMS is untouched.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => { deleteExpense(item.id); fetchExpenses(); } },
              ],
            );
          },
        },
      ],
    );
  }

  function handleTagSave({ id, spendCategory, type }) {
    updateExpenseTag(id, spendCategory, type);
    fetchExpenses();
    setTagSheetItem(null);
  }

  function formatCardAmount(item) {
    if (!item.amount) return '—';
    let prefix = '-';
    if (item.type === 'credit' || item.type === 'refund') prefix = '+';
    else if (item.type === 'transfer') prefix = '';
    else if (!item.type) prefix = '';

    const currency = (item.currency ?? 'INR').toUpperCase();
    const inr      = toINR(item.amount, currency);
    const inrStr   = `${prefix}₹${inr.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    // For foreign currencies show original alongside INR equivalent
    if (currency !== 'INR') {
      const origStr = `${prefix}${currency} ${parseFloat(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      return `${origStr}\n${inrStr}`;
    }
    return inrStr;
  }

  function amountColor(type) {
    if (type === 'credit' || type === 'refund') return '#00E87A';
    if (type === 'transfer') return '#6B7280';
    if (!type) return '#4B5563';   // unclassified — neutral grey, not red
    return '#FF3B3B';
  }

  function formatCardDate(item) {
    const raw = item.date ?? item.savedAt;
    if (!raw) return '—';
    try {
      return new Date(raw).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch { return raw; }
  }

  const CATEGORY_COLORS = { luxury: '#E8A045', impulse: '#E8C842', essential: '#34C97A', unknown: '#4B5563' };
  const CATEGORY_LABELS = { luxury: 'Luxury', impulse: 'Impulse', essential: 'Essential', unknown: 'Other' };
  const TYPE_LABEL      = { debit: 'DEBIT', credit: 'CREDIT', refund: 'REFUND', transfer: 'TRANSFER' };

  function renderExpenseCard({ item }) {
    const isPending = item.status === 'unprocessed';
    const catColor  = CATEGORY_COLORS[item.spendCategory ?? 'unknown'] ?? '#4B5563';
    const color     = amountColor(item.type);
    const meta      = [item.bank, item.channel].filter(Boolean).join(' · ');
    const typeLabel = TYPE_LABEL[item.type] ?? 'DEBIT';

    return (
      <TouchableOpacity
        style={[
          styles.card,
          isPending      && styles.cardPending,
          !!item.scarcityNudge && styles.cardNudged,
        ]}
        onPress={() => handleCardPress(item)}
        onLongPress={() => handleCardLongPress(item)}
        delayLongPress={400}
        activeOpacity={0.8}
      >
        {/* Pending CTA strip */}
        {isPending && (
          <View style={styles.pendingStrip}>
            <Text style={styles.pendingStripText}>✦  TAP TO FILL DETAILS</Text>
          </View>
        )}

        <View style={styles.cardInner}>
          {/* Left: merchant + meta */}
          <View style={styles.cardLeft}>
            {/* Merchant name */}
            <Text
              style={[styles.cardMerchant, isPending && styles.cardMerchantPending]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {item.merchant ?? (isPending ? 'Unclassified' : 'Unknown')}
            </Text>

            {/* Bank · channel */}
            {meta ? (
              <Text style={styles.cardMeta} numberOfLines={1}>{meta}</Text>
            ) : null}

            {/* Date */}
            <Text style={styles.cardDate}>{formatCardDate(item)}</Text>
          </View>

          {/* Right: amount + badges */}
          <View style={styles.cardRight}>
            <Text
              style={[styles.cardAmount, { color }, !item.amount && styles.cardAmountEmpty]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
            >
              {item.amount ? formatCardAmount(item) : '—'}
            </Text>

            <View style={styles.badgeRow}>
              {/* Type pill */}
              {!isPending && item.type && (
                <View style={[styles.typeBadge, { borderColor: color + '55', backgroundColor: color + '15' }]}>
                  <Text style={[styles.typeBadgeText, { color }]}>{typeLabel}</Text>
                </View>
              )}
              {/* Category pill */}
              {!isPending && item.spendCategory && item.spendCategory !== 'unknown' && (
                <View style={[styles.categoryBadge, { backgroundColor: catColor + '20', borderColor: catColor + '66' }]}>
                  <Text style={[styles.categoryBadgeText, { color: catColor }]}>
                    {CATEGORY_LABELS[item.spendCategory] ?? item.spendCategory}
                  </Text>
                </View>
              )}
              {/* Source pill */}
              {!isPending && (
                <View style={styles.sourceBadge}>
                  <Text style={styles.sourceBadgeText}>
                    {item.source === 'ai_inference' ? '✦ AI' : 'Rule'}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Scarcity nudge */}
        {!!item.scarcityNudge && (
          <View style={styles.nudgeBox}>
            <Text style={styles.nudgeLabel}>⚠ SCARCITY ALERT</Text>
            <Text style={styles.nudgeText}>{item.scarcityNudge}</Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }

  const PANEL_TITLES = ['Categories', 'SpendLens', 'Analytics', 'Bills'];

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#121212" />

      {/* ── Header ───────────────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>{PANEL_TITLES[currentPanel]}</Text>
          <Text style={styles.headerSub}>{periodLabel}</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => { setManualItem(null); setManualOpen(true); }} activeOpacity={0.7}>
            <Text style={styles.refreshBtnText}>+ Add</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshBtn} onPress={() => setSettingsOpen(true)} activeOpacity={0.7}>
            <Text style={styles.refreshBtnText}>AI</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshBtn} onPress={scanInbox} activeOpacity={0.7}>
            <Text style={styles.refreshBtnText}>Refresh</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Panel dots indicator ─────────────────────────────────────────────── */}
      <View style={styles.dotsRow}>
        <Text style={styles.swipeHint}>←  swipe</Text>
        {[0, 1, 2, 3].map(i => (
          <View key={i} style={[styles.dot, currentPanel === i && styles.dotActive]} />
        ))}
        <Text style={styles.swipeHint}>swipe  →</Text>
      </View>

      {/* ── 3-panel pager ────────────────────────────────────────────────────── */}
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.pager}
        onMomentumScrollEnd={e => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
          setCurrentPanel(idx);
        }}
        scrollEventThrottle={16}
      >
        {/* ── Panel 0: Categories ─────────────────────────────────────────────── */}
        <View style={styles.panel}>
          <CategoryPanel
            expenses={expenses}
            period={period}
            customRange={periodRange}
            selectedCategory={selectedCategory}
            onSelectCategory={(cat) => {
              setSelectedCategory(cat);
              // Jump to centre panel to see filtered results
              pagerRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: true });
              setCurrentPanel(1);
            }}
          />
        </View>

        {/* ── Panel 1: Main transaction list ──────────────────────────────────── */}
        <View style={styles.panel}>

          {/* ── Time filter segmented control ─────────────────────────────────── */}
          <View style={styles.timeFilterBar}>
            {TIME_FILTER_OPTIONS.map(opt => {
              const isActive = timeFilter === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  style={[styles.timeFilterBtn, isActive && styles.timeFilterBtnActive]}
                  onPress={() => {
                    setTimeFilter(opt);
                    if (opt === 'CUSTOM') setRangePicker('main');
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[styles.timeFilterText, isActive && styles.timeFilterTextActive]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {TIME_FILTER_BUTTONS[opt] ?? opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Exact dates of the selected window */}
          <DateRangeBar
            start={rangeStart}
            end={rangeEnd}
            onPress={timeFilter === 'CUSTOM' ? () => setRangePicker('main') : undefined}
          />

          {/* Summary cards */}
          <View style={styles.summaryGrid}>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryCardLabel} numberOfLines={1}>SPENT</Text>
              <Text
                style={[styles.summaryCardValue, { color: '#FF3B3B' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                ₹{totalSpent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryCardLabel} numberOfLines={1}>REFUNDED</Text>
              <Text
                style={[styles.summaryCardValue, { color: '#00E87A' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                ₹{totalRefunded.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </Text>
            </View>
            <View style={styles.summaryCard}>
              <Text style={styles.summaryCardLabel} numberOfLines={1}>NET</Text>
              <Text
                style={[styles.summaryCardValue, { color: netSpend > 0 ? '#FF3B3B' : '#00E87A' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                ₹{Math.abs(netSpend).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </Text>
            </View>
            {timeFilter !== 'ALL' && timeFilter !== 'CUSTOM' && (
              <View style={[styles.summaryCard, styles.summaryCardAccent]}>
                <Text style={styles.summaryCardLabel} numberOfLines={1}>RUN RATE</Text>
                <Text
                  style={[styles.summaryCardValue, { color: '#FFA500' }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  ₹{runRate.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </Text>
              </View>
            )}
          </View>

          {/* Category filter chips */}
          {categoryBreakdown.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll} contentContainerStyle={styles.catScrollContent}>
              {/* "All" chip */}
              <TouchableOpacity
                style={[styles.catChip, !selectedCategory && styles.catChipActive]}
                onPress={() => setSelectedCategory(null)}
                activeOpacity={0.7}
              >
                <Text style={[styles.catChipLabel, !selectedCategory && { color: '#00FF66' }]}>All</Text>
              </TouchableOpacity>
              {categoryBreakdown.map(({ cat, amt }) => {
                const CATEGORY_COLORS = { luxury: '#C0622A', impulse: '#B8860B', essential: '#2E7D32', unknown: '#555' };
                const CATEGORY_LABELS = { luxury: 'Luxury', impulse: 'Impulse', essential: 'Essential', unknown: 'Other' };
                const c = CATEGORY_COLORS[cat] ?? '#444';
                const isActive = selectedCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.catChip, { borderColor: c, backgroundColor: isActive ? c + '44' : c + '22' }]}
                    onPress={() => setSelectedCategory(isActive ? null : cat)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.catChipLabel, { color: c }]} numberOfLines={1}>{CATEGORY_LABELS[cat] ?? cat}</Text>
                    <Text
                      style={[styles.catChipAmt, { color: c }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                    >
                      ₹{amt.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {/* Transaction FlatList */}
          {filtered.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>No transactions found.</Text>
              <Text style={styles.emptySubText}>
                {selectedCategory ? 'Try clearing the category filter.' : 'Try a different period in Analytics.'}
              </Text>
            </View>
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderExpenseCard}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
            />
          )}
        </View>

        {/* ── Panel 2: Analytics ──────────────────────────────────────────────── */}
        <View style={styles.panel}>
          <AnalyticsPanel
            expenses={expenses}
            period={period}
            setPeriod={setPeriod}
            customRange={periodRange}
            onEditCustom={() => setRangePicker('period')}
          />
        </View>

        {/* ── Panel 3: Bills — spend since last bill per card / account ───────── */}
        <View style={styles.panel}>
          <BillsPanel expenses={expenses} />
        </View>
      </ScrollView>

      {/* ── Custom date range picker (main list or Analytics/Categories) ────── */}
      <DateRangePicker
        visible={!!rangePicker}
        initialStart={(rangePicker === 'main' ? mainRange : periodRange)?.start}
        initialEnd={(rangePicker === 'main' ? mainRange : periodRange)?.end}
        onCancel={() => {
          // Leaving Custom with no range picked → fall back to a normal filter
          if (rangePicker === 'main' && !mainRange) setTimeFilter('1M');
          if (rangePicker === 'period' && !periodRange) setPeriod('monthly');
          setRangePicker(null);
        }}
        onApply={range => {
          if (rangePicker === 'main') setMainRange(range);
          else { setPeriodRange(range); setPeriod('custom'); }
          setRangePicker(null);
        }}
      />

      {/* ── Tag Sheet ────────────────────────────────────────────────────────── */}
      <TagSheet
        visible={!!tagSheetItem}
        item={tagSheetItem}
        onSave={handleTagSave}
        onClose={() => setTagSheetItem(null)}
      />

      <ManualEntrySheet
        visible={manualOpen}
        item={manualItem}
        onSave={handleManualSave}
        onClose={() => { setManualOpen(false); setManualItem(null); }}
      />
      <SettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onChanged={() => {}}
      />

      {/* ── Debug trigger (bottom-right FAB) ─────────────────────────────────── */}
      <TouchableOpacity
        style={styles.fab}
        onPress={() => setDebugOpen(true)}
        activeOpacity={0.8}
      >
        <Text style={styles.fabText}>⚙</Text>
      </TouchableOpacity>

      {/* ── Debug modal ──────────────────────────────────────────────────────── */}
      <Modal
        visible={debugOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setDebugOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {/* Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Debug Menu</Text>
              <TouchableOpacity onPress={() => setDebugOpen(false)}>
                <Text style={styles.modalClose}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Battery preset picker */}
            <Text style={styles.sectionLabel}>BATTERY PRESET</Text>
            <View style={styles.batteryRow}>
              <TouchableOpacity style={styles.arrowBtn} onPress={() => cycleBattery(-1)}>
                <Text style={styles.arrowText}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.batteryLabel} numberOfLines={1}>
                {BATTERY_PRESETS[batteryIdx].label}
              </Text>
              <TouchableOpacity style={styles.arrowBtn} onPress={() => cycleBattery(1)}>
                <Text style={styles.arrowText}>›</Text>
              </TouchableOpacity>
            </View>

            {/* Run button */}
            <TouchableOpacity
              style={[styles.runBtn, running && styles.runBtnDisabled]}
              onPress={runDebugQueue}
              disabled={running}
              activeOpacity={0.8}
            >
              <Text style={styles.runBtnText}>
                {running ? 'Processing…' : `Run processQueue  (${DEBUG_QUEUE.length} msgs)`}
              </Text>
            </TouchableOpacity>

            {/* Log output */}
            <Text style={styles.sectionLabel}>LOG OUTPUT</Text>
            <ScrollView
              style={styles.logBox}
              contentContainerStyle={styles.logContent}
              showsVerticalScrollIndicator={false}
            >
              {logs.length === 0 ? (
                <Text style={styles.logEmpty}>No output yet — tap Run to start.</Text>
              ) : (
                logs.map((l) => (
                  <Text key={l.id} style={styles.logLine}>{l.text}</Text>
                ))
              )}
            </ScrollView>

            {/* Clear DB + rescan */}
            <TouchableOpacity
              style={styles.clearDbBtn}
              onPress={() => {
                Alert.alert(
                  'Clear Database',
                  'Delete all saved transactions and rescan from scratch?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear & Rescan',
                      style: 'destructive',
                      onPress: () => {
                        clearAllExpenses();
                        fetchExpenses();
                        scanInbox();
                        setDebugOpen(false);
                      },
                    },
                  ],
                );
              }}
            >
              <Text style={styles.clearDbBtnText}>Clear DB & Rescan</Text>
            </TouchableOpacity>

            {/* Clear log */}
            {logs.length > 0 && (
              <TouchableOpacity style={styles.clearBtn} onPress={() => setLogs([])}>
                <Text style={styles.clearBtnText}>Clear log</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#080B10',
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight : 0,
  },

  // ── Header ─────────────────────────────────────────────────────────────────
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#141820',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#E8F5E9',
    letterSpacing: 0.3,
  },
  headerSub: {
    fontSize: 11,
    color: '#3D4A5C',
    marginTop: 3,
    fontWeight: '500',
    letterSpacing: 0.3,
  },
  refreshBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#00E87A33',
    backgroundColor: '#00E87A0F',
  },
  refreshBtnText: {
    fontSize: 12,
    color: '#00E87A',
    fontWeight: '700',
    letterSpacing: 0.5,
  },

  // ── Dots indicator ─────────────────────────────────────────────────────────
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 6,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#1E2633',
  },
  dotActive: {
    backgroundColor: '#00E87A',
    width: 20,
    height: 5,
    borderRadius: 3,
  },
  swipeHint: {
    fontSize: 10,
    color: '#1E2633',
    marginHorizontal: 6,
    fontWeight: '600',
    letterSpacing: 0.5,
  },

  // ── 3-panel pager ──────────────────────────────────────────────────────────
  pager: {
    flex: 1,
  },
  panel: {
    width: SCREEN_WIDTH,
    flex: 1,
  },

  // ── Time filter segmented control ─────────────────────────────────────────
  timeFilterBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    marginBottom: 2,
    backgroundColor: '#0A0E14',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#131A24',
    padding: 4,
    gap: 3,
  },
  timeFilterBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeFilterBtnActive: {
    backgroundColor: '#00E87A',
    shadowColor: '#00E87A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 4,
  },
  timeFilterText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2E3D52',
    letterSpacing: 0.4,
  },
  timeFilterTextActive: {
    color: '#000',
    fontWeight: '800',
  },

  // ── Summary grid ───────────────────────────────────────────────────────────
  summaryGrid: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 12,
    gap: 8,
  },
  summaryCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: '#0E1318',
    borderRadius: 14,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#161D27',
    overflow: 'hidden',
  },
  summaryCardAccent: {
    borderColor: '#FFA50022',
    backgroundColor: '#0E1008',
  },
  summaryCardLabel: {
    fontSize: 8,
    color: '#2E3D52',
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    marginBottom: 5,
  },
  summaryCardValue: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.3,
    width: '100%',
    textAlign: 'center',
  },
  summaryCardSub: {
    fontSize: 9,
    color: '#2E3D52',
    marginTop: 2,
    fontWeight: '600',
  },

  // ── Category chips ─────────────────────────────────────────────────────────
  catScroll: {
    marginTop: 12,
  },
  catScrollContent: {
    paddingHorizontal: 16,
    gap: 8,
    paddingVertical: 2,
  },
  catChip: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    backgroundColor: '#0E1318',
    borderColor: '#161D27',
    maxWidth: 110,
    minWidth: 52,
    overflow: 'hidden',
  },
  catChipActive: {
    borderColor: '#00E87A55',
    backgroundColor: '#00E87A12',
  },
  catChipLabel: {
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    color: '#3D4A5C',
  },
  catChipAmt: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
    width: '100%',
    textAlign: 'center',
    includeFontPadding: false,
  },

  // ── List ───────────────────────────────────────────────────────────────────
  listContent: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 120,
  },

  // ── Expense card ───────────────────────────────────────────────────────────
  card: {
    backgroundColor: '#0D1117',
    borderRadius: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#161D27',
    overflow: 'hidden',
    // Shadow for depth
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 4,
  },
  cardPending: {
    opacity: 0.65,
    borderStyle: 'dashed',
    borderColor: '#2E3D52',
    backgroundColor: '#090D12',
  },
  cardNudged: {
    borderColor: '#E8A04555',
    backgroundColor: '#0E0C08',
  },

  // Pending CTA strip at top
  pendingStrip: {
    backgroundColor: '#0E1929',
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1A2538',
    alignItems: 'center',
  },
  pendingStripText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#3D6B99',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },

  cardInner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 16,
  },
  cardLeft: {
    flex: 1,
    flexShrink: 1,
    marginRight: 12,
    justifyContent: 'center',
    minWidth: 0,
  },
  cardRight: {
    flexShrink: 0,
    alignItems: 'flex-end',
    gap: 8,
    maxWidth: '44%',
  },
  cardMerchant: {
    fontSize: 16,
    fontWeight: '700',
    color: '#E8EDF5',
    letterSpacing: 0.1,
    marginBottom: 4,
  },
  cardMerchantPending: {
    color: '#3D4A5C',
    fontStyle: 'italic',
    fontWeight: '500',
  },
  cardMeta: {
    fontSize: 11,
    color: '#2E3D52',
    fontWeight: '500',
    letterSpacing: 0.3,
    marginBottom: 6,
  },
  cardDate: {
    fontSize: 11,
    color: '#2A3548',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  cardAmount: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.5,
    textAlign: 'right',
  },
  cardAmountEmpty: {
    color: '#2E3D52',
    fontWeight: '400',
    fontSize: 16,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
  typeBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  typeBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  categoryBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  categoryBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  sourceBadge: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: '#0E1318',
    borderWidth: 1,
    borderColor: '#161D27',
  },
  sourceBadgeText: {
    fontSize: 9,
    color: '#2E3D52',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  nudgeBox: {
    marginHorizontal: 16,
    marginBottom: 14,
    backgroundColor: '#130E06',
    borderLeftWidth: 3,
    borderLeftColor: '#E8A045',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  nudgeLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#E8A045',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  nudgeText: {
    fontSize: 12,
    color: '#B8803A',
    lineHeight: 17,
  },

  // ── Empty state ────────────────────────────────────────────────────────────
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 17,
    fontWeight: '700',
    color: '#2E3D52',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubText: {
    fontSize: 13,
    color: '#1E2633',
    textAlign: 'center',
    lineHeight: 19,
  },

  // ── FAB ────────────────────────────────────────────────────────────────────
  fab: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 40 : 56,
    right: 20,
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#0D1117',
    borderWidth: 1,
    borderColor: '#1A2538',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  fabText: {
    fontSize: 20,
    color: '#2E3D52',
  },

  // ── Modal ──────────────────────────────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.75)',
  },
  modalSheet: {
    backgroundColor: '#0D1117',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#161D27',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#E8EDF5',
  },
  modalClose: {
    fontSize: 18,
    color: '#2E3D52',
    paddingHorizontal: 4,
  },

  // ── Battery picker ─────────────────────────────────────────────────────────
  sectionLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#2E3D52',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  batteryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0A0E14',
    borderRadius: 12,
    marginBottom: 16,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#161D27',
  },
  arrowBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  arrowText: {
    fontSize: 22,
    color: '#00E87A',
    fontWeight: '300',
  },
  batteryLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    color: '#6B7A8D',
    fontWeight: '500',
  },

  // ── Run button ─────────────────────────────────────────────────────────────
  runBtn: {
    backgroundColor: '#00E87A',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 20,
  },
  runBtnDisabled: {
    backgroundColor: '#0A2A18',
    borderWidth: 1,
    borderColor: '#0E3A22',
  },
  runBtnText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },

  // ── Log box ────────────────────────────────────────────────────────────────
  logBox: {
    backgroundColor: '#060A0E',
    borderRadius: 10,
    maxHeight: 220,
    borderWidth: 1,
    borderColor: '#0D1117',
  },
  logContent: {
    padding: 12,
    paddingBottom: 16,
  },
  logEmpty: {
    color: '#1E2633',
    fontSize: 12,
    fontStyle: 'italic',
  },
  logLine: {
    color: '#00E87A',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 17,
  },

  // ── Clear ──────────────────────────────────────────────────────────────────
  clearDbBtn: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FF3B3B44',
    backgroundColor: '#0E0808',
    alignItems: 'center',
  },
  clearDbBtnText: {
    fontSize: 13,
    color: '#FF3B3B',
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  clearBtn: {
    alignSelf: 'flex-end',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  clearBtnText: {
    fontSize: 12,
    color: '#2E3D52',
    fontWeight: '500',
  },
});
