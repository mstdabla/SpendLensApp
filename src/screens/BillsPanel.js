// ─────────────────────────────────────────────────────────────────────────────
// BillsPanel.js  —  SpendLens
// 4th swipe panel. For every card / account seen in the SMS:
//   • the user sets the last bill (or payment) date
//   • "Since last bill" = what the next bill will be so far
//   • next bill date estimate, this week's spend
//   • tap a card → day-on-day bars + the exact transactions
// ─────────────────────────────────────────────────────────────────────────────

import React, { useCallback, useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { getInstrumentSettings, setInstrumentBillDate } from '../db/database';
import { instrumentLabel } from '../utils/extractInstrument';
import { fmtDate, daysBetween } from '../utils/dateRange';

const FOREX_RATES = { INR:1, USD:85, EUR:91, GBP:107, AED:23, SGD:63, AUD:54, CAD:62, JPY:0.56 };
const toINR = (amount, currency) => (parseFloat(amount) || 0) * (FOREX_RATES[(currency ?? 'INR').toUpperCase()] ?? 1);
const rupees = n => '₹' + Math.round(n).toLocaleString('en-IN');

const DAY_MS     = 86400000;
const MAX_BAR_H  = 70;
const MONTHS     = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

// ─── Date helpers (all in local time) ─────────────────────────────────────────

const startOfDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const ymd        = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseYmd   = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDay     = d => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const txDate     = e => new Date(e.date ?? e.savedAt ?? 0);

function addMonths(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(d.getDate(), last));
  return x;
}

function startOfWeek(now) {               // Monday
  const d = startOfDay(now);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/** Spend counts debits; refunds reduce it. Bill payments / incoming credits don't count. */
function netOf(list) {
  return list.reduce((s, e) => {
    if (e.type === 'debit')  return s + toINR(e.amount, e.currency);
    if (e.type === 'refund') return s - toINR(e.amount, e.currency);
    return s;
  }, 0);
}

// ─── Panel ────────────────────────────────────────────────────────────────────

export default function BillsPanel({ expenses }) {
  const [settings, setSettings] = useState(() => loadSettings());
  const [expanded, setExpanded] = useState(null);
  const [picking,  setPicking]  = useState(null);   // instrument id being edited

  const reloadSettings = useCallback(() => setSettings(loadSettings()), []);

  const cards = useMemo(() => {
    const now       = new Date();
    const weekStart = startOfWeek(now);
    const groups    = {};
    expenses.forEach(e => {
      if (!e.instrument) return;
      (groups[e.instrument] = groups[e.instrument] ?? []).push(e);
    });

    return Object.entries(groups).map(([id, txns]) => {
      const lastBill  = settings[id] ? parseYmd(settings[id]) : null;
      // Transactions on the bill date belong to the old bill; count from the next day
      const since     = lastBill ? new Date(lastBill.getTime() + DAY_MS) : startOfDay(new Date(now.getTime() - 13 * DAY_MS));
      const inCycle   = txns
        .filter(e => { const d = txDate(e); return d >= since && d <= now; })
        .sort((a, b) => txDate(b) - txDate(a));
      const nextBill  = lastBill ? addMonths(lastBill, 1) : null;
      const daysLeft  = nextBill ? Math.ceil((startOfDay(nextBill) - startOfDay(now)) / DAY_MS) : null;
      const thisWeek  = netOf(txns.filter(e => { const d = txDate(e); return d >= weekStart && d <= now; }));

      return {
        id, label: instrumentLabel(id), kind: id.split('|')[1],
        lastBill, since, nextBill, daysLeft, thisWeek,
        cycleNet: netOf(inCycle), inCycle,
        daily: buildDaily(inCycle, since, now),
        lastUsed: Math.max(...txns.map(e => txDate(e).getTime())),
      };
    })
    // Cards first, then accounts, then everything else; most recently used first
    .sort((a, b) => kindRank(a.kind) - kindRank(b.kind) || b.lastUsed - a.lastUsed);
  }, [expenses, settings]);

  const totals = useMemo(() => ({
    upcoming: cards.filter(c => c.lastBill && c.kind === 'card').reduce((s, c) => s + c.cycleNet, 0),
    week:     cards.reduce((s, c) => s + c.thisWeek, 0),
  }), [cards]);

  if (cards.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>No cards or accounts found yet.</Text>
        <Text style={styles.emptySub}>Tap Refresh to scan your SMS.</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>

        {/* Totals */}
        <View style={styles.splitRow}>
          <View style={styles.splitCard}>
            <Text style={styles.splitLabel}>Upcoming card bills</Text>
            <Text style={[styles.splitValue, { color: '#FF3B3B' }]}>{rupees(totals.upcoming)}</Text>
          </View>
          <View style={styles.splitDivider} />
          <View style={styles.splitCard}>
            <Text style={styles.splitLabel}>This week · all</Text>
            <Text style={[styles.splitValue, { color: '#FFA500' }]}>{rupees(totals.week)}</Text>
          </View>
        </View>

        {cards.map(c => (
          <InstrumentCard
            key={c.id}
            card={c}
            open={expanded === c.id}
            onToggle={() => setExpanded(expanded === c.id ? null : c.id)}
            onPickDate={() => setPicking(c.id)}
          />
        ))}
      </ScrollView>

      <DatePickerModal
        visible={!!picking}
        title={picking ? `Last bill date · ${instrumentLabel(picking)}` : ''}
        initial={picking && settings[picking] ? parseYmd(settings[picking]) : new Date()}
        onCancel={() => setPicking(null)}
        onPick={d => {
          setInstrumentBillDate(picking, ymd(d));
          setPicking(null);
          reloadSettings();
        }}
      />
    </View>
  );
}

function loadSettings() {
  try {
    return Object.fromEntries(getInstrumentSettings().map(s => [s.id, s.lastBillDate]));
  } catch {
    return {};
  }
}

const kindRank = k => (k === 'card' ? 0 : k === 'account' ? 1 : 2);

function buildDaily(inCycle, since, now) {
  const days  = Math.min(45, Math.max(1, Math.ceil((startOfDay(now) - startOfDay(since)) / DAY_MS) + 1));
  const first = startOfDay(new Date(now.getTime() - (days - 1) * DAY_MS));
  const byDay = {};
  inCycle.forEach(e => { const k = ymd(txDate(e)); (byDay[k] = byDay[k] ?? []).push(e); });
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(first.getTime() + i * DAY_MS);
    return { date: d, amount: Math.max(0, netOf(byDay[ymd(d)] ?? [])) };
  });
}

// ─── One card / account ───────────────────────────────────────────────────────

function InstrumentCard({ card: c, open, onToggle, onPickDate }) {
  const dueColor = c.daysLeft == null ? '#666' : c.daysLeft < 0 ? '#FF3B3B' : c.daysLeft <= 5 ? '#FFA500' : '#00E87A';
  const dueText  = c.daysLeft == null ? '' : c.daysLeft < 0 ? `${-c.daysLeft}d overdue` : c.daysLeft === 0 ? 'today' : `in ${c.daysLeft}d`;

  return (
    <View style={styles.section}>
      <TouchableOpacity onPress={onToggle} activeOpacity={0.8}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle} numberOfLines={1}>{c.label}</Text>
          <Text style={styles.chevron}>{open ? '▲' : '▼'}</Text>
        </View>

        <View style={styles.rangeRow}>
          <Text style={styles.rangeText}>{fmtDate(c.since)}  →  {fmtDate(new Date())}</Text>
          <Text style={styles.rangeDays}>{daysBetween(c.since, new Date())} days</Text>
        </View>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>{c.lastBill ? 'Since last bill' : 'Last 14 days'}</Text>
            <Text style={[styles.statValue, { color: '#FF3B3B' }]}>{rupees(c.cycleNet)}</Text>
            <Text style={styles.statMeta}>{c.inCycle.length} txns</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>This week</Text>
            <Text style={[styles.statValue, { color: '#FFA500' }]}>{rupees(c.thisWeek)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Next bill</Text>
            <Text style={[styles.statValue, { color: dueColor }]}>{c.nextBill ? fmtDay(c.nextBill) : '—'}</Text>
            <Text style={[styles.statMeta, { color: dueColor }]}>{dueText}</Text>
          </View>
        </View>
      </TouchableOpacity>

      <TouchableOpacity style={styles.billBtn} onPress={onPickDate} activeOpacity={0.7}>
        <Text style={styles.billBtnText}>
          {c.lastBill ? `Last bill: ${fmtDay(c.lastBill)} ${c.lastBill.getFullYear()}  ·  change` : '+ Set last bill / payment date'}
        </Text>
      </TouchableOpacity>

      {open && <CardDetail card={c} />}
    </View>
  );
}

function CardDetail({ card: c }) {
  const max   = Math.max(1, ...c.daily.map(d => d.amount));
  const today = c.daily[c.daily.length - 1]?.amount ?? 0;
  const yday  = c.daily[c.daily.length - 2]?.amount ?? 0;
  const avg   = c.daily.reduce((s, d) => s + d.amount, 0) / c.daily.length;
  const diff  = today - yday;

  return (
    <View style={styles.detail}>
      <Text style={styles.sectionTitle}>Day on day</Text>
      <View style={styles.dodRow}>
        <Text style={styles.dodText}>Today {rupees(today)}</Text>
        <Text style={[styles.dodText, { color: diff > 0 ? '#FF3B3B' : '#00E87A' }]}>
          {diff === 0 ? 'same as yesterday' : `${diff > 0 ? '▲' : '▼'} ${rupees(Math.abs(diff))} vs yesterday`}
        </Text>
        <Text style={styles.dodText}>Avg {rupees(avg)}/day</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chartContent}>
        {c.daily.map((d, i) => (
          <View key={i} style={styles.barCol}>
            <View style={styles.barTrack}>
              <View style={[
                styles.bar,
                d.amount === 0 ? styles.barEmpty : { height: Math.max(3, (d.amount / max) * MAX_BAR_H) },
                i === c.daily.length - 1 && d.amount > 0 && styles.barToday,
              ]} />
            </View>
            <Text style={styles.barLabel}>{d.date.getDate()}</Text>
          </View>
        ))}
      </ScrollView>

      <Text style={[styles.sectionTitle, { marginTop: 14 }]}>Transactions</Text>
      {c.inCycle.length === 0 && <Text style={styles.statMeta}>No transactions in this period.</Text>}
      {c.inCycle.map(e => {
        const d = txDate(e);
        const isCredit = e.type === 'refund' || e.type === 'credit';
        const muted    = e.type === 'transfer' || e.type === 'credit';
        return (
          <View key={e.id} style={styles.txRow}>
            <Text style={styles.txDate}>{fmtDay(d)}</Text>
            <Text style={[styles.txMerchant, muted && { color: '#666' }]} numberOfLines={1}>
              {e.merchant || (e.type === 'transfer' ? 'Bill payment' : 'Unknown')}
            </Text>
            <Text style={[styles.txAmt, { color: muted ? '#666' : isCredit ? '#00E87A' : '#FF4444' }]}>
              {isCredit ? '+' : ''}{rupees(toINR(e.amount, e.currency))}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

// ─── Simple calendar date picker (no native dependency) ──────────────────────

function DatePickerModal({ visible, title, initial, onPick, onCancel }) {
  const [month, setMonth] = useState(() => new Date(initial.getFullYear(), initial.getMonth(), 1));
  const [lastInitial, setLastInitial] = useState(() => ymd(initial));

  // Reset to the instrument's saved month whenever the picker opens for a new one
  if (visible && ymd(initial) !== lastInitial) {
    setLastInitial(ymd(initial));
    setMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
  }

  const today    = startOfDay(new Date());
  const offset   = (month.getDay() + 6) % 7;                     // Monday-first grid
  const dim      = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells    = [...Array(offset).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)];
  const selected = ymd(initial);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.picker}>
          <Text style={styles.pickerTitle} numberOfLines={2}>{title}</Text>

          <View style={styles.monthRow}>
            <TouchableOpacity onPress={() => setMonth(addMonths(month, -1))} style={styles.navBtn}>
              <Text style={styles.navText}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthText}>{MONTHS[month.getMonth()]} {month.getFullYear()}</Text>
            <TouchableOpacity onPress={() => setMonth(addMonths(month, 1))} style={styles.navBtn}>
              <Text style={styles.navText}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.grid}>
            {['M','T','W','T','F','S','S'].map((w, i) => (
              <Text key={'w' + i} style={[styles.cell, styles.weekday]}>{w}</Text>
            ))}
            {cells.map((day, i) => {
              if (!day) return <View key={'e' + i} style={styles.cell} />;
              const d       = new Date(month.getFullYear(), month.getMonth(), day);
              const future  = d > today;
              const isSel   = ymd(d) === selected;
              return (
                <TouchableOpacity
                  key={i}
                  style={[styles.cell, isSel && styles.cellSel]}
                  disabled={future}
                  onPress={() => onPick(d)}
                >
                  <Text style={[styles.cellText, future && { color: '#333' }, isSel && { color: '#000' }]}>{day}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity onPress={onCancel} style={styles.cancelBtn}>
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Styles (match AnalyticsPanel) ───────────────────────────────────────────

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#121212' },
  content:      { paddingTop: 16, paddingBottom: 120 },
  empty:        { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#121212' },
  emptyText:    { color: '#AAA', fontSize: 15, fontWeight: '600' },
  emptySub:     { color: '#555', fontSize: 12, marginTop: 6 },

  splitRow:     { flexDirection: 'row', marginHorizontal: 16, backgroundColor: '#1E1E1E', borderRadius: 12 },
  splitCard:    { flex: 1, alignItems: 'center', paddingVertical: 14 },
  splitDivider: { width: 1, backgroundColor: '#2A2A2A', marginVertical: 10 },
  splitLabel:   { fontSize: 9, color: '#555', fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 },
  splitValue:   { fontSize: 20, fontWeight: '700' },

  section:      { marginHorizontal: 16, marginTop: 12, backgroundColor: '#1E1E1E', borderRadius: 12, padding: 14 },
  sectionTitle: { fontSize: 10, color: '#555', fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 8 },

  cardHeader:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  cardTitle:    { fontSize: 15, color: '#EEE', fontWeight: '700', flex: 1 },
  chevron:      { fontSize: 10, color: '#555', marginLeft: 8 },
  rangeRow:     { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#161A20',
                  borderRadius: 6, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 10 },
  rangeText:    { fontSize: 12, color: '#EEE', fontWeight: '700' },
  rangeDays:    { fontSize: 11, color: '#00FF66', fontWeight: '600' },

  statRow:      { flexDirection: 'row' },
  stat:         { flex: 1 },
  statLabel:    { fontSize: 9, color: '#555', fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  statValue:    { fontSize: 17, fontWeight: '700', marginTop: 3 },
  statMeta:     { fontSize: 11, color: '#666', marginTop: 2 },

  billBtn:      { marginTop: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#2A2A2A', alignItems: 'center' },
  billBtnText:  { fontSize: 12, color: '#00FF66', fontWeight: '600' },

  detail:       { marginTop: 14, borderTopWidth: 1, borderTopColor: '#2A2A2A', paddingTop: 12 },
  dodRow:       { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap' },
  dodText:      { fontSize: 11, color: '#AAA', fontWeight: '600' },

  chartContent: { paddingVertical: 8, gap: 4, alignItems: 'flex-end' },
  barCol:       { alignItems: 'center', width: 22 },
  barTrack:     { height: MAX_BAR_H, justifyContent: 'flex-end' },
  bar:          { width: 12, backgroundColor: '#00CC55', borderRadius: 3 },
  barToday:     { backgroundColor: '#00FF66' },
  barEmpty:     { backgroundColor: '#2A2A2A', height: 3 },
  barLabel:     { fontSize: 8, color: '#444', marginTop: 4 },

  txRow:        { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#252525' },
  txDate:       { fontSize: 11, color: '#666', width: 52 },
  txMerchant:   { flex: 1, fontSize: 13, color: '#DDD', marginRight: 8 },
  txAmt:        { fontSize: 13, fontWeight: '700' },

  backdrop:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  picker:       { backgroundColor: '#1E1E1E', borderRadius: 16, padding: 16 },
  pickerTitle:  { fontSize: 13, color: '#AAA', fontWeight: '600', marginBottom: 12 },
  monthRow:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  navBtn:       { paddingHorizontal: 16, paddingVertical: 6 },
  navText:      { fontSize: 22, color: '#00FF66' },
  monthText:    { fontSize: 15, color: '#EEE', fontWeight: '700' },
  grid:         { flexDirection: 'row', flexWrap: 'wrap' },
  cell:         { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  weekday:      { color: '#555', fontSize: 11, fontWeight: '700', textAlign: 'center', textAlignVertical: 'center' },
  cellSel:      { backgroundColor: '#00FF66' },
  cellText:     { color: '#DDD', fontSize: 14 },
  cancelBtn:    { marginTop: 10, alignItems: 'center', paddingVertical: 8 },
  cancelText:   { color: '#888', fontSize: 14 },
});
