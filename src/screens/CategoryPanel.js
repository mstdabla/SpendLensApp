// ─────────────────────────────────────────────────────────────────────────────
// CategoryPanel.js  —  SpendLens
// Swipe-right panel: category breakdown bars, top merchants per category,
// tap a category to filter the centre transaction list.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

const CATEGORY_META = {
  essential: { label: 'Essential', color: '#2E7D32', icon: '🏠', desc: 'Groceries, utilities, health' },
  impulse:   { label: 'Impulse',   color: '#B8860B', icon: '⚡', desc: 'Unplanned, quick purchases'  },
  luxury:    { label: 'Luxury',    color: '#C0622A', icon: '💎', desc: 'Premium, lifestyle spends'   },
  unknown:   { label: 'Other',     color: '#555555', icon: '?',  desc: 'Unclassified transactions'   },
};

const CAT_ORDER = ['essential', 'impulse', 'luxury', 'unknown'];

function getPeriodStart(period) {
  const now = new Date();
  if (period === 'weekly') {
    const s = new Date(now);
    s.setDate(now.getDate() - 6);
    s.setHours(0, 0, 0, 0);
    return s;
  }
  if (period === 'monthly')  return new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === '3months') {
    const s = new Date(now);
    s.setMonth(now.getMonth() - 3);
    s.setHours(0, 0, 0, 0);
    return s;
  }
  // ytd
  return new Date(now.getFullYear(), 0, 1);
}

export default function CategoryPanel({ expenses, period, selectedCategory, onSelectCategory }) {
  const [expandedCat, setExpandedCat] = useState(null);

  const stats = useMemo(() => {
    const now   = new Date();
    const start = getPeriodStart(period);

    const debits = expenses.filter(e => {
      if (e.type !== 'debit' && e.type !== null && e.type !== undefined) return false;
      if (!e.amount) return false;
      const d = new Date(e.date ?? e.savedAt ?? 0);
      return d >= start && d <= now;
    });

    const totalSpent = debits.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);

    // Build per-category totals + top merchants
    const catData = {};
    CAT_ORDER.forEach(k => { catData[k] = { total: 0, merchants: {} }; });

    debits.forEach(e => {
      const cat = CAT_ORDER.includes(e.spendCategory) ? e.spendCategory : 'unknown';
      const amt = parseFloat(e.amount) || 0;
      catData[cat].total += amt;
      const m = e.merchant ?? 'Unknown';
      catData[cat].merchants[m] = (catData[cat].merchants[m] ?? 0) + amt;
    });

    const categories = CAT_ORDER.map(key => {
      const { total, merchants } = catData[key];
      const pct = totalSpent > 0 ? (total / totalSpent) * 100 : 0;
      const topMerchants = Object.entries(merchants)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, amt]) => ({ name, amt }));
      return { key, total, pct, topMerchants, txCount: debits.filter(e => (CAT_ORDER.includes(e.spendCategory) ? e.spendCategory : 'unknown') === key).length };
    }).filter(c => c.total > 0 || c.txCount > 0);

    return { categories, totalSpent, totalDebits: debits.length };
  }, [expenses, period]);

  const PERIOD_LABELS = { weekly: 'This Week', monthly: 'This Month', '3months': 'Last 3 Months', ytd: 'Year to Date' };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* ── Hero summary ──────────────────────────────────────────────────────── */}
      <View style={styles.heroBox}>
        <Text style={styles.heroLabel}>{PERIOD_LABELS[period] ?? 'Period'}</Text>
        <Text style={styles.heroAmt}>
          ₹{stats.totalSpent.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
        </Text>
        <Text style={styles.heroSub}>{stats.totalDebits} transactions</Text>
      </View>

      {/* ── Active filter banner ──────────────────────────────────────────────── */}
      {selectedCategory && (
        <TouchableOpacity
          style={styles.filterBanner}
          onPress={() => onSelectCategory(null)}
          activeOpacity={0.7}
        >
          <Text style={styles.filterBannerText}>
            Filtering: {CATEGORY_META[selectedCategory]?.label ?? selectedCategory}
          </Text>
          <Text style={styles.filterBannerClear}>✕ Clear</Text>
        </TouchableOpacity>
      )}

      {/* ── Category cards ────────────────────────────────────────────────────── */}
      <Text style={styles.sectionTitle}>BREAKDOWN BY CATEGORY</Text>

      {stats.categories.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No categorised transactions yet.</Text>
          <Text style={styles.emptySubText}>Tap "Extract with AI" on any transaction to classify it.</Text>
        </View>
      ) : (
        stats.categories.map(cat => {
          const meta      = CATEGORY_META[cat.key] ?? CATEGORY_META.unknown;
          const isSelected = selectedCategory === cat.key;
          const isExpanded = expandedCat === cat.key;

          return (
            <View key={cat.key} style={[styles.catCard, isSelected && styles.catCardSelected, { borderColor: meta.color + '44' }]}>
              {/* Card header: tap to select/deselect for filter */}
              <TouchableOpacity
                style={styles.catCardHeader}
                onPress={() => onSelectCategory(isSelected ? null : cat.key)}
                activeOpacity={0.7}
              >
                <View style={styles.catCardLeft}>
                  <Text style={styles.catIcon}>{meta.icon}</Text>
                  <View style={styles.catCardInfo}>
                    <Text style={[styles.catLabel, { color: meta.color }]}>{meta.label}</Text>
                    <Text style={styles.catDesc}>{meta.desc}</Text>
                  </View>
                </View>
                <View style={styles.catCardRight}>
                  <Text style={[styles.catAmt, { color: meta.color }]}>
                    ₹{cat.total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </Text>
                  <Text style={styles.catPct}>{cat.pct.toFixed(1)}%</Text>
                </View>
              </TouchableOpacity>

              {/* Percentage bar */}
              <View style={styles.barTrack}>
                <View style={[styles.barFill, { width: `${Math.min(cat.pct, 100)}%`, backgroundColor: meta.color }]} />
              </View>

              {/* Tx count + expand toggle */}
              <View style={styles.catFooter}>
                <Text style={styles.catTxCount}>{cat.txCount} transaction{cat.txCount !== 1 ? 's' : ''}</Text>
                {cat.topMerchants.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setExpandedCat(isExpanded ? null : cat.key)}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.expandToggle, { color: meta.color }]}>
                      {isExpanded ? 'Hide merchants ▲' : 'Top merchants ▼'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Top merchants (expandable) */}
              {isExpanded && (
                <View style={styles.merchantList}>
                  {cat.topMerchants.map((m, i) => {
                    const mPct = cat.total > 0 ? (m.amt / cat.total) * 100 : 0;
                    return (
                      <View key={i} style={styles.merchantRow}>
                        <Text style={styles.merchantRank}>#{i + 1}</Text>
                        <View style={styles.merchantInfo}>
                          <View style={styles.merchantLabelRow}>
                            <Text style={styles.merchantName} numberOfLines={1}>{m.name}</Text>
                            <Text style={styles.merchantPct}>{mPct.toFixed(0)}%</Text>
                          </View>
                          <View style={styles.merchantTrack}>
                            <View style={[styles.merchantBar, { width: `${mPct}%`, backgroundColor: meta.color }]} />
                          </View>
                        </View>
                        <Text style={[styles.merchantAmt, { color: meta.color }]}>
                          ₹{m.amt.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })
      )}

      {/* ── Classification hint ───────────────────────────────────────────────── */}
      {stats.categories.some(c => c.key === 'unknown' && c.txCount > 0) && (
        <View style={styles.hintBox}>
          <Text style={styles.hintText}>
            💡  {stats.categories.find(c => c.key === 'unknown')?.txCount ?? 0} transactions are unclassified.
            Tap any transaction → Extract with AI to auto-categorise.
          </Text>
        </View>
      )}

      <View style={{ height: 120 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container:  { flex: 1, backgroundColor: '#121212' },
  content:    { paddingBottom: 40 },

  // Hero
  heroBox:    { alignItems: 'center', paddingVertical: 24, borderBottomWidth: 1, borderBottomColor: '#1E1E1E' },
  heroLabel:  { fontSize: 11, color: '#555', fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  heroAmt:    { fontSize: 40, fontWeight: '800', color: '#FF4444', marginTop: 4, letterSpacing: -1 },
  heroSub:    { fontSize: 13, color: '#555', marginTop: 4 },

  // Filter banner
  filterBanner: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginHorizontal: 16, marginTop: 12,
    backgroundColor: '#1E2A1E', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10,
    borderWidth: 1, borderColor: '#00CC5544',
  },
  filterBannerText:  { fontSize: 13, color: '#00CC55', fontWeight: '600' },
  filterBannerClear: { fontSize: 12, color: '#00CC55', opacity: 0.7 },

  // Section title
  sectionTitle: {
    fontSize: 10, color: '#555', fontWeight: '700', letterSpacing: 1.2,
    textTransform: 'uppercase', marginHorizontal: 16, marginTop: 20, marginBottom: 10,
  },

  // Category cards
  catCard: {
    marginHorizontal: 16, marginBottom: 12,
    backgroundColor: '#1A1A1A', borderRadius: 14,
    borderWidth: 1, overflow: 'hidden',
  },
  catCardSelected: { borderWidth: 2 },
  catCardHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10,
  },
  catCardLeft:  { flexDirection: 'row', alignItems: 'center', flex: 1 },
  catIcon:      { fontSize: 22, marginRight: 12 },
  catCardInfo:  { flex: 1 },
  catLabel:     { fontSize: 15, fontWeight: '700' },
  catDesc:      { fontSize: 11, color: '#555', marginTop: 2 },
  catCardRight: { alignItems: 'flex-end', marginLeft: 8 },
  catAmt:       { fontSize: 17, fontWeight: '700' },
  catPct:       { fontSize: 12, color: '#666', marginTop: 2 },

  // Bar
  barTrack:  { height: 4, backgroundColor: '#252525', marginHorizontal: 14 },
  barFill:   { height: 4, borderRadius: 2 },

  // Footer
  catFooter: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 10,
  },
  catTxCount:   { fontSize: 11, color: '#555' },
  expandToggle: { fontSize: 12, fontWeight: '600' },

  // Merchant list
  merchantList: {
    borderTopWidth: 1, borderTopColor: '#252525',
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 4,
  },
  merchantRow:     { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  merchantRank:    { fontSize: 12, color: '#444', width: 24 },
  merchantInfo:    { flex: 1, marginRight: 8 },
  merchantLabelRow:{ flexDirection: 'row', justifyContent: 'space-between' },
  merchantName:    { fontSize: 13, color: '#CCC', fontWeight: '600', flex: 1 },
  merchantPct:     { fontSize: 11, color: '#555', marginLeft: 8 },
  merchantTrack:   { height: 3, backgroundColor: '#2A2A2A', borderRadius: 2, marginTop: 4, overflow: 'hidden' },
  merchantBar:     { height: 3, borderRadius: 2 },
  merchantAmt:     { fontSize: 13, fontWeight: '700', minWidth: 56, textAlign: 'right' },

  // Hint
  hintBox: {
    marginHorizontal: 16, marginTop: 8,
    backgroundColor: '#1A1A00', borderRadius: 10,
    padding: 14, borderWidth: 1, borderColor: '#33330044',
  },
  hintText: { fontSize: 13, color: '#888', lineHeight: 18 },

  // Empty
  emptyBox:    { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 32 },
  emptyText:   { fontSize: 16, fontWeight: '600', color: '#DDD', marginBottom: 8, textAlign: 'center' },
  emptySubText:{ fontSize: 13, color: '#555', textAlign: 'center', lineHeight: 18 },
});
