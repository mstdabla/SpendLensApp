// ─────────────────────────────────────────────────────────────────────────────
// AnalyticsPanel.js  —  SpendLens
// Swipe-left panel: period tabs, headline numbers, bar chart, run rate,
// trend vs previous period, top merchants.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useMemo } from 'react';
import {
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { getPeriodBounds, startOfDay, DAY_MS } from '../utils/dateRange';
import { DateRangeBar } from '../components/DateRange';

const { width: W } = Dimensions.get('window');
const MAX_BAR_H    = 80;

const PERIODS = [
  { key: 'weekly',   label: 'Week'  },
  { key: 'monthly',  label: 'Month' },
  { key: '3months',  label: '3M'    },
  { key: 'ytd',      label: 'YTD'   },
  { key: 'custom',   label: 'Custom' },
];

const FOREX_RATES = { INR:1, USD:85, EUR:91, GBP:107, AED:23, SGD:63, AUD:54, CAD:62, JPY:0.56 };
const toINR = (amount, currency) => (parseFloat(amount) || 0) * (FOREX_RATES[(currency ?? 'INR').toUpperCase()] ?? 1);

function buildChartData(period, debits, now, start, end) {
  const dateOf = e => (e.date ?? e.savedAt ?? '').slice(0, 10);
  const amtOf  = list => list.reduce((s, e) => s + toINR(e.amount, e.currency), 0);
  const dOf    = e => new Date(e.date ?? e.savedAt ?? 0);

  if (period === 'custom') {
    const days = Math.round((startOfDay(end) - startOfDay(start)) / DAY_MS) + 1;
    if (days <= 62) {
      // One bar per day
      return Array.from({ length: days }, (_, i) => {
        const dStart = new Date(startOfDay(start).getTime() + i * DAY_MS);
        const dEnd   = new Date(dStart.getTime() + DAY_MS);
        return {
          label:   String(dStart.getDate()),
          amount:  amtOf(debits.filter(e => { const d = dOf(e); return d >= dStart && d < dEnd; })),
          isToday: +dStart === +startOfDay(now),
        };
      });
    }
    // Longer ranges: one bar per month
    const bars = [];
    for (let m = new Date(start.getFullYear(), start.getMonth(), 1); m <= end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const mEnd = new Date(m.getFullYear(), m.getMonth() + 1, 1);
      bars.push({
        label:   m.toLocaleDateString('en-IN', { month: 'short' }),
        amount:  amtOf(debits.filter(e => { const d = dOf(e); return d >= m && d < mEnd; })),
        isToday: false,
      });
    }
    return bars;
  }

  if (period === 'weekly') {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() - (6 - i));
      const ds = d.toISOString().slice(0, 10);
      return {
        label:  d.toLocaleDateString('en-IN', { weekday: 'short' }),
        amount: amtOf(debits.filter(e => dateOf(e) === ds)),
        isToday: ds === now.toISOString().slice(0, 10),
      };
    });
  }

  if (period === 'monthly') {
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return Array.from({ length: dim }, (_, i) => {
      const day = i + 1;
      const ds  = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      return {
        label:  String(day),
        amount: amtOf(debits.filter(e => dateOf(e) === ds)),
        isToday: ds === now.toISOString().slice(0, 10),
      };
    });
  }

  if (period === '3months') {
    return Array.from({ length: 13 }, (_, i) => {
      const wEnd   = new Date(now); wEnd.setDate(now.getDate() - (12 - i) * 7);
      const wStart = new Date(wEnd); wStart.setDate(wEnd.getDate() - 6);
      return {
        label:  wStart.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        amount: amtOf(debits.filter(e => { const d = new Date(e.date ?? e.savedAt ?? 0); return d >= wStart && d <= wEnd; })),
        isToday: false,
      };
    });
  }

  // ytd — by month
  return Array.from({ length: now.getMonth() + 1 }, (_, m) => {
    const mStart = new Date(now.getFullYear(), m, 1);
    const mEnd   = new Date(now.getFullYear(), m + 1, 0);
    return {
      label:  mStart.toLocaleDateString('en-IN', { month: 'short' }),
      amount: amtOf(debits.filter(e => { const d = new Date(e.date ?? e.savedAt ?? 0); return d >= mStart && d <= mEnd; })),
      isToday: m === now.getMonth(),
    };
  });
}

export default function AnalyticsPanel({ expenses, period, setPeriod, customRange, onEditCustom }) {
  const stats = useMemo(() => {
    const { now, start, end, totalDays } = getPeriodBounds(period, customRange);

    const inPeriod = expenses.filter(e => {
      const d = new Date(e.date ?? e.savedAt ?? 0);
      return d >= start && d <= end;
    });

    const debits  = inPeriod.filter(e => e.type === 'debit');
    const credits = inPeriod.filter(e => e.type === 'credit' || e.type === 'refund');

    const totalSpent    = debits.reduce((s, e)  => s + toINR(e.amount, e.currency), 0);
    const totalRefunded = credits.reduce((s, e) => s + toINR(e.amount, e.currency), 0);
    const netSpend      = totalSpent - totalRefunded;

    const daysElapsed   = Math.max(1, Math.min(totalDays, Math.ceil((Math.min(now, end) - start) / 86400000)));
    const runRate       = (totalSpent / daysElapsed) * totalDays;
    const daysProgress  = Math.min(daysElapsed / totalDays, 1);
    const spendProgress = runRate > 0 ? Math.min(totalSpent / runRate, 1) : 0;

    // Previous period comparison
    const duration    = end - start;
    const prevStart   = new Date(start.getTime() - duration);
    const prevDebits  = expenses.filter(e => {
      const d = new Date(e.date ?? e.savedAt ?? 0);
      return d >= prevStart && d < start && e.type === 'debit';
    });
    const prevSpent   = prevDebits.reduce((s, e) => s + toINR(e.amount, e.currency), 0);
    const trend       = prevSpent > 0 ? ((totalSpent - prevSpent) / prevSpent) * 100 : null;

    // Top merchants
    const mMap = {};
    debits.forEach(e => {
      const m = e.merchant ?? 'Unknown';
      mMap[m] = (mMap[m] ?? 0) + toINR(e.amount, e.currency);
    });
    const topMerchants = Object.entries(mMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, amt]) => ({ name, amt }));

    const chartData = buildChartData(period, debits, now, start, end);

    return { start, end: end > now ? now : end, totalSpent, totalRefunded, netSpend, runRate, daysProgress, spendProgress, trend, topMerchants, chartData, daysElapsed, totalDays };
  }, [expenses, period, customRange]);

  const maxBar = Math.max(...stats.chartData.map(d => d.amount), 1);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Period tabs ─────────────────────────────────────────────────────── */}
      <View style={styles.periodRow}>
        {PERIODS.map(p => (
          <TouchableOpacity
            key={p.key}
            style={[styles.periodTab, period === p.key && styles.periodTabActive]}
            onPress={() => (p.key === 'custom' ? onEditCustom() : setPeriod(p.key))}
            activeOpacity={0.7}
          >
            <Text style={[styles.periodTabText, period === p.key && styles.periodTabTextActive]}>
              {p.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ── Exact dates of the selected period ──────────────────────────────── */}
      <DateRangeBar
        start={stats.start}
        end={stats.end}
        onPress={period === 'custom' ? onEditCustom : undefined}
      />

      {/* ── Headline ────────────────────────────────────────────────────────── */}
      <View style={styles.headline}>
        <Text style={styles.headlineLabel}>NET SPEND</Text>
        <Text style={[styles.headlineAmt, { color: stats.netSpend > 0 ? '#FF4444' : '#00CC55' }]}>
          ₹{Math.abs(stats.netSpend).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
        </Text>
        {stats.trend !== null && (
          <View style={styles.trendRow}>
            <Text style={[styles.trendText, { color: stats.trend > 0 ? '#FF4444' : '#00CC55' }]}>
              {stats.trend > 0 ? '▲' : '▼'} {Math.abs(stats.trend).toFixed(1)}% vs previous period
            </Text>
          </View>
        )}
      </View>

      {/* ── Spent / Refunded split ───────────────────────────────────────────── */}
      <View style={styles.splitRow}>
        <View style={styles.splitCard}>
          <Text style={styles.splitLabel}>SPENT</Text>
          <Text style={[styles.splitValue, { color: '#FF4444' }]}>
            ₹{stats.totalSpent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </Text>
        </View>
        <View style={styles.splitDivider} />
        <View style={styles.splitCard}>
          <Text style={styles.splitLabel}>REFUNDED</Text>
          <Text style={[styles.splitValue, { color: '#00CC55' }]}>
            ₹{stats.totalRefunded.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </Text>
        </View>
      </View>

      {/* ── Run rate ────────────────────────────────────────────────────────── */}
      <View style={styles.section}>
        <View style={styles.runRateHeader}>
          <Text style={styles.sectionTitle}>RUN RATE</Text>
          <Text style={styles.runRateValue}>
            ₹{stats.runRate.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </Text>
        </View>

        {/* Time elapsed bar */}
        <Text style={styles.progressBarLabel}>Time elapsed</Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${stats.daysProgress * 100}%`, backgroundColor: '#444' }]} />
        </View>

        {/* Spend progress bar */}
        <Text style={styles.progressBarLabel}>
          Spend pace  {stats.spendProgress > stats.daysProgress ? '⚠ Ahead' : '✓ On track'}
        </Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, {
            width: `${stats.spendProgress * 100}%`,
            backgroundColor: stats.spendProgress > stats.daysProgress ? '#FF4444' : '#00CC55',
          }]} />
        </View>

        <View style={styles.progressFooter}>
          <Text style={styles.progressMeta}>{stats.daysElapsed} of {stats.totalDays} days</Text>
          <Text style={styles.progressMeta}>
            {Math.round(stats.spendProgress * 100)}% of projected
          </Text>
        </View>
      </View>

      {/* ── Spend bar chart ──────────────────────────────────────────────────── */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>SPEND OVER TIME</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chartContent}>
          {stats.chartData.map((d, i) => (
            <View key={i} style={styles.barCol}>
              <View style={styles.barTrack}>
                <View style={[
                  styles.bar,
                  { height: Math.max(2, (d.amount / maxBar) * MAX_BAR_H) },
                  d.isToday && styles.barToday,
                  d.amount === 0 && styles.barEmpty,
                ]} />
              </View>
              <Text style={[styles.barLabel, d.isToday && { color: '#00FF66' }]}>
                {d.label}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>

      {/* ── Top merchants ────────────────────────────────────────────────────── */}
      {stats.topMerchants.length > 0 && (
        <View style={[styles.section, { marginBottom: 32 }]}>
          <Text style={styles.sectionTitle}>TOP MERCHANTS</Text>
          {stats.topMerchants.map((m, i) => {
            const pct = stats.totalSpent > 0 ? (m.amt / stats.totalSpent) * 100 : 0;
            return (
              <View key={i} style={styles.merchantRow}>
                <Text style={styles.merchantRank}>#{i + 1}</Text>
                <View style={styles.merchantInfo}>
                  <View style={styles.merchantLabelRow}>
                    <Text style={styles.merchantName} numberOfLines={1}>{m.name}</Text>
                    <Text style={styles.merchantPct}>{pct.toFixed(1)}%</Text>
                  </View>
                  <View style={styles.merchantTrack}>
                    <View style={[styles.merchantBar, { width: `${pct}%` }]} />
                  </View>
                </View>
                <Text style={styles.merchantAmt}>
                  ₹{m.amt.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container:        { flex: 1, backgroundColor: '#121212' },
  content:          { paddingBottom: 120 },

  // Period tabs
  periodRow:        { flexDirection: 'row', margin: 16, backgroundColor: '#1A1A1A', borderRadius: 10, padding: 3 },
  periodTab:        { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  periodTabActive:  { backgroundColor: '#2A2A2A' },
  periodTabText:    { fontSize: 13, color: '#555', fontWeight: '600' },
  periodTabTextActive: { color: '#00FF66' },

  // Headline
  headline:         { alignItems: 'center', paddingVertical: 20 },
  headlineLabel:    { fontSize: 11, color: '#555', fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  headlineAmt:      { fontSize: 42, fontWeight: '800', marginTop: 4, letterSpacing: -1 },
  trendRow:         { marginTop: 6 },
  trendText:        { fontSize: 13, fontWeight: '600' },

  // Split
  splitRow:         { flexDirection: 'row', marginHorizontal: 16, backgroundColor: '#1E1E1E', borderRadius: 12, marginBottom: 8 },
  splitCard:        { flex: 1, alignItems: 'center', paddingVertical: 14 },
  splitDivider:     { width: 1, backgroundColor: '#2A2A2A', marginVertical: 10 },
  splitLabel:       { fontSize: 9, color: '#555', fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 },
  splitValue:       { fontSize: 18, fontWeight: '700' },

  // Section
  section:          { marginHorizontal: 16, marginTop: 16, backgroundColor: '#1E1E1E', borderRadius: 12, padding: 14 },
  sectionTitle:     { fontSize: 10, color: '#555', fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 10 },

  // Run rate
  runRateHeader:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  runRateValue:     { fontSize: 18, fontWeight: '700', color: '#FFA500' },
  progressBarLabel: { fontSize: 11, color: '#666', marginBottom: 4, marginTop: 8 },
  progressTrack:    { height: 6, backgroundColor: '#2A2A2A', borderRadius: 3, overflow: 'hidden' },
  progressFill:     { height: 6, borderRadius: 3 },
  progressFooter:   { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  progressMeta:     { fontSize: 11, color: '#555' },

  // Chart
  chartContent:     { paddingVertical: 8, gap: 4, alignItems: 'flex-end' },
  barCol:           { alignItems: 'center', width: 28 },
  barTrack:         { height: MAX_BAR_H, justifyContent: 'flex-end' },
  bar:              { width: 16, backgroundColor: '#00CC55', borderRadius: 3 },
  barToday:         { backgroundColor: '#00FF66' },
  barEmpty:         { backgroundColor: '#2A2A2A', height: 3 },
  barLabel:         { fontSize: 8, color: '#444', marginTop: 4, textAlign: 'center' },

  // Merchants
  merchantRow:      { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  merchantRank:     { fontSize: 12, color: '#444', width: 24 },
  merchantInfo:     { flex: 1, marginRight: 8 },
  merchantLabelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  merchantName:     { fontSize: 13, color: '#DDD', fontWeight: '600', flex: 1 },
  merchantPct:      { fontSize: 11, color: '#555', marginLeft: 8 },
  merchantTrack:    { height: 3, backgroundColor: '#2A2A2A', borderRadius: 2, marginTop: 4, overflow: 'hidden' },
  merchantBar:      { height: 3, backgroundColor: '#FF4444', borderRadius: 2 },
  merchantAmt:      { fontSize: 13, color: '#FF4444', fontWeight: '700', minWidth: 60, textAlign: 'right' },
});
