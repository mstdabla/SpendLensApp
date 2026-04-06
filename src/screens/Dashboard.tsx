// ─────────────────────────────────────────────────────────────────────────────
// Dashboard.tsx  —  SpendLens
// Reads directly from SQLite via getAllExpenses().
// Color coding: debit=red, credit/refund=green, transfer=grey, unknown=red
// ─────────────────────────────────────────────────────────────────────────────

import React, { useEffect, useState } from 'react';
import {
  FlatList,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ListRenderItemInfo,
} from 'react-native';

import { getAllExpenses, ExpenseRow } from '../db/database';

// ─── Theme ────────────────────────────────────────────────────────────────────

const COLORS = {
  bg:           '#121212',
  card:         '#1E1E1E',
  accent:       '#00FF66',
  accentDim:    '#00CC55',
  text:         '#FFFFFF',
  textMuted:    '#888888',
  divider:      '#2A2A2A',
  amountDebit:  '#FF4444',   // red  — money out
  amountCredit: '#00CC55',   // green — money in / refund
  amountTransfer: '#888888', // grey — CC bill payment / transfer
  nudgeBg:      '#2E1A0E',
  nudgeBorder:  '#C0622A',
  nudgeText:    '#E8824A',
  nudgeLabel:   '#D4512A',
};

const CATEGORY_COLORS: Record<string, string> = {
  luxury:    '#C0622A',
  impulse:   '#B8860B',
  essential: '#2E7D32',
  unknown:   '#444444',
};

const CATEGORY_LABELS: Record<string, string> = {
  luxury:    'Luxury',
  impulse:   'Impulse',
  essential: 'Essential',
  unknown:   'Other',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function amountColor(type: string | null): string {
  if (type === 'credit' || type === 'refund') return COLORS.amountCredit;
  if (type === 'transfer')                    return COLORS.amountTransfer;
  return COLORS.amountDebit;
}

function amountPrefix(type: string | null): string {
  if (type === 'credit' || type === 'refund') return '+';
  if (type === 'transfer')                    return '';
  return '-';
}

function formatAmount(row: ExpenseRow): string {
  if (!row.amount) return '—';
  const currency = row.currency ?? 'INR';
  const symbol   = currency === 'INR' ? '₹' : currency;
  const num      = parseFloat(row.amount);
  const formatted = isNaN(num)
    ? row.amount
    : num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${amountPrefix(row.type)}${symbol}${formatted}`;
}

function formatDate(row: ExpenseRow): string {
  const raw = row.date ?? row.savedAt;
  if (!raw) return '—';
  try {
    return new Date(raw).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
    });
  } catch {
    return raw;
  }
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ScarcityAlert({ nudge }: { nudge: string }): React.ReactElement {
  return (
    <View style={styles.nudgeBox}>
      <Text style={styles.nudgeLabel}>SCARCITY ALERT</Text>
      <Text style={styles.nudgeText}>{nudge}</Text>
    </View>
  );
}

function TransactionCard({ row }: { row: ExpenseRow }): React.ReactElement {
  const hasNudge  = !!row.scarcityNudge;
  const catColor  = CATEGORY_COLORS[row.spendCategory ?? 'unknown'] ?? CATEGORY_COLORS.unknown;
  const color     = amountColor(row.type);
  const isPending = row.status === 'unprocessed';

  return (
    <View style={[styles.card, hasNudge && styles.cardNudged, isPending && styles.cardPending]}>
      {/* Row 1: Merchant + Amount */}
      <View style={styles.rowBetween}>
        <View style={styles.merchantWrapper}>
          <Text style={[styles.merchantText, isPending && styles.textDim]} numberOfLines={1}>
            {row.merchant ?? (isPending ? 'Tap to extract with AI' : 'Unknown')}
          </Text>
          <Text style={styles.metaText} numberOfLines={1}>
            {[row.bank, row.channel].filter(Boolean).join(' · ') || formatDate(row)}
          </Text>
        </View>
        <Text style={[styles.amountText, { color }]}>
          {formatAmount(row)}
        </Text>
      </View>

      {/* Row 2: Date + Category + Source */}
      <View style={[styles.rowBetween, { marginTop: 8 }]}>
        <Text style={styles.dateText}>{formatDate(row)}</Text>

        <View style={styles.badgeRow}>
          {!isPending && (
            <View style={[styles.categoryBadge, { backgroundColor: catColor + '33', borderColor: catColor }]}>
              <Text style={[styles.categoryBadgeText, { color: catColor }]}>
                {CATEGORY_LABELS[row.spendCategory ?? 'unknown'] ?? 'Other'}
              </Text>
            </View>
          )}
          <View style={[styles.sourceBadge, isPending && styles.sourceBadgePending]}>
            <Text style={[styles.sourceBadgeText, isPending && { color: '#888' }]}>
              {isPending ? 'Pending' : row.source === 'ai_inference' ? 'AI' : 'Rule'}
            </Text>
          </View>
        </View>
      </View>

      {/* Scarcity nudge */}
      {hasNudge && <ScarcityAlert nudge={row.scarcityNudge!} />}
    </View>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function Dashboard(): React.ReactElement {
  const [rows, setRows] = useState<ExpenseRow[]>([]);

  function load(): void {
    try {
      setRows(getAllExpenses());
    } catch (err) {
      console.warn('[Dashboard] load error:', err);
    }
  }

  useEffect(() => { load(); }, []);

  // Totals — only count debits toward "spent", credits are savings/refunds
  const totalSpent    = rows
    .filter(r => r.type === 'debit' || (!r.type && r.amount))
    .reduce((s, r) => s + (parseFloat(r.amount ?? '0') || 0), 0);
  const totalReceived = rows
    .filter(r => r.type === 'credit' || r.type === 'refund')
    .reduce((s, r) => s + (parseFloat(r.amount ?? '0') || 0), 0);
  const nudgeCount    = rows.filter(r => r.scarcityNudge).length;

  function renderItem({ item }: ListRenderItemInfo<ExpenseRow>): React.ReactElement {
    return <TransactionCard row={item} />;
  }

  return (
    <SafeAreaView style={styles.safe}>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>SpendLens</Text>
          <Text style={styles.headerSub}>{rows.length} transactions</Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={load} activeOpacity={0.7}>
          <Text style={styles.refreshBtnText}>Refresh</Text>
        </TouchableOpacity>
      </View>

      {/* Summary bar */}
      {rows.length > 0 && (
        <View style={styles.summaryBar}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: COLORS.amountDebit }]}>
              ₹{totalSpent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </Text>
            <Text style={styles.summaryLabel}>Spent</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, { color: COLORS.amountCredit }]}>
              ₹{totalReceived.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </Text>
            <Text style={styles.summaryLabel}>Received</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryValue, nudgeCount > 0 && { color: COLORS.nudgeText }]}>
              {nudgeCount}
            </Text>
            <Text style={styles.summaryLabel}>Alerts</Text>
          </View>
        </View>
      )}

      {/* List */}
      {rows.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyIcon}>📭</Text>
          <Text style={styles.emptyTitle}>No transactions yet</Text>
          <Text style={styles.emptySubtitle}>
            Processed SMS transactions will appear here.
          </Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={item => String(item.id)}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe:            { flex: 1, backgroundColor: COLORS.bg },

  header:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
                     paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12,
                     borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  headerTitle:     { fontSize: 22, fontWeight: '700', color: COLORS.accent, letterSpacing: 0.5 },
  headerSub:       { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  refreshBtn:      { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 8,
                     borderWidth: 1, borderColor: COLORS.accentDim },
  refreshBtnText:  { fontSize: 13, color: COLORS.accent, fontWeight: '600' },

  summaryBar:      { flexDirection: 'row', backgroundColor: COLORS.card,
                     marginHorizontal: 16, marginTop: 14, borderRadius: 12,
                     paddingVertical: 14, paddingHorizontal: 8 },
  summaryItem:     { flex: 1, alignItems: 'center' },
  summaryValue:    { fontSize: 18, fontWeight: '700', color: COLORS.text },
  summaryLabel:    { fontSize: 11, color: COLORS.textMuted, marginTop: 3 },
  summaryDivider:  { width: 1, backgroundColor: COLORS.divider, marginVertical: 4 },

  listContent:     { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 32 },
  separator:       { height: 10 },

  card:            { backgroundColor: COLORS.card, borderRadius: 12, padding: 14,
                     borderWidth: 1, borderColor: COLORS.divider },
  cardNudged:      { borderColor: COLORS.nudgeBorder },
  cardPending:     { borderColor: '#333', opacity: 0.75 },
  rowBetween:      { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  merchantWrapper: { flex: 1, marginRight: 12 },
  merchantText:    { fontSize: 15, fontWeight: '600', color: COLORS.text },
  textDim:         { color: COLORS.textMuted, fontStyle: 'italic' },
  metaText:        { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  amountText:      { fontSize: 16, fontWeight: '700' },
  dateText:        { fontSize: 12, color: COLORS.textMuted },

  badgeRow:        { flexDirection: 'row', gap: 6, alignItems: 'center' },
  categoryBadge:   { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1 },
  categoryBadgeText: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  sourceBadge:     { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6, backgroundColor: '#252525' },
  sourceBadgePending: { backgroundColor: '#1A1A1A' },
  sourceBadgeText: { fontSize: 10, color: COLORS.textMuted, fontWeight: '500' },

  nudgeBox:        { marginTop: 10, backgroundColor: COLORS.nudgeBg, borderLeftWidth: 3,
                     borderLeftColor: COLORS.nudgeBorder, borderRadius: 6,
                     paddingHorizontal: 10, paddingVertical: 8 },
  nudgeLabel:      { fontSize: 9, fontWeight: '700', color: COLORS.nudgeLabel,
                     letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 3 },
  nudgeText:       { fontSize: 13, color: COLORS.nudgeText, lineHeight: 18 },

  emptyState:      { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  emptyIcon:       { fontSize: 48, marginBottom: 16 },
  emptyTitle:      { fontSize: 18, fontWeight: '600', color: COLORS.text, marginBottom: 8 },
  emptySubtitle:   { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', lineHeight: 20 },
});
