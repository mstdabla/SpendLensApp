// ─────────────────────────────────────────────────────────────────────────────
// TagSheet.js  —  SpendLens
// Bottom sheet for manually tagging a transaction:
//   • Full SMS text visible for context
//   • Merchant + amount prominently shown
//   • Category grid (3 columns)
//   • Type selector (Debit / Credit / Don't Count)
// ─────────────────────────────────────────────────────────────────────────────

import React, { useState, useEffect } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

export const CATEGORIES = [
  { key: 'rent',       label: 'Rent',       icon: '🏠' },
  { key: 'groceries',  label: 'Groceries',  icon: '🛒' },
  { key: 'food',       label: 'Food',       icon: '🍔' },
  { key: 'shopping',   label: 'Shopping',   icon: '🛍️' },
  { key: 'transport',  label: 'Transport',  icon: '🚗' },
  { key: 'health',     label: 'Health',     icon: '💊' },
  { key: 'entertain',  label: 'Fun',        icon: '🎬' },
  { key: 'bills',      label: 'Bills',      icon: '📱' },
  { key: 'transfer',   label: 'Transfer',   icon: '👥' },
  { key: 'business',   label: 'Business',   icon: '💼' },
  { key: 'order',      label: 'Order',      icon: '📦' },
  { key: 'investment', label: 'Invest',     icon: '📈' },
  { key: 'essential',  label: 'Essential',  icon: '✅' },
  { key: 'impulse',    label: 'Impulse',    icon: '⚡' },
  { key: 'luxury',     label: 'Luxury',     icon: '💎' },
  { key: 'unknown',    label: 'Other',      icon: '❓' },
];

const TYPES = [
  { key: 'debit',    label: '− Expense',     color: '#FF3B3B' },
  { key: 'credit',   label: '+ Received',    color: '#00E87A' },
  { key: 'transfer', label: '∅ Don\'t Count', color: '#4B5563' },
];

function amountDisplay(item) {
  if (!item?.amount) return null;
  const n = parseFloat(item.amount);
  if (isNaN(n)) return null;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function typeColor(type) {
  if (type === 'credit' || type === 'refund') return '#00E87A';
  if (type === 'transfer') return '#4B5563';
  if (!type) return '#4B5563';
  return '#FF3B3B';
}

export default function TagSheet({ visible, item, onSave, onClose }) {
  const [selectedCat,  setSelectedCat]  = useState(null);
  const [selectedType, setSelectedType] = useState(null);

  // Seed from existing item values whenever a new card is opened
  useEffect(() => {
    if (item) {
      setSelectedCat(item.spendCategory ?? null);
      // Map refund → credit for display
      const t = item.type === 'refund' ? 'credit' : (item.type ?? null);
      setSelectedType(t);
    }
  }, [item]);

  if (!item) return null;

  const amt      = amountDisplay(item);
  const amtColor = typeColor(item.type);
  const meta     = [item.bank, item.channel].filter(Boolean).join(' · ');

  function handleSave() {
    onSave({
      id:           item.id,
      spendCategory: selectedCat  ?? item.spendCategory ?? 'unknown',
      type:          selectedType ?? item.type ?? null,
    });
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />

      <View style={styles.sheet}>
        {/* Drag handle */}
        <View style={styles.handle} />

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* ── Merchant + Amount hero ────────────────────────────────────────── */}
          <View style={styles.hero}>
            <View style={styles.heroLeft}>
              <Text style={styles.heroMerchant} numberOfLines={1} ellipsizeMode="tail">
                {item.merchant ?? 'Unknown merchant'}
              </Text>
              {meta ? <Text style={styles.heroMeta}>{meta}</Text> : null}
              {item.date ? (
                <Text style={styles.heroDate}>
                  {new Date(item.date).toLocaleDateString('en-IN', {
                    day: '2-digit', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit',
                  })}
                </Text>
              ) : null}
            </View>
            {amt && (
              <Text style={[styles.heroAmount, { color: amtColor }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {amt}
              </Text>
            )}
          </View>

          {/* ── Full SMS text ────────────────────────────────────────────────── */}
          <View style={styles.smsBox}>
            <Text style={styles.smsLabel}>ORIGINAL SMS</Text>
            <Text style={styles.smsText} selectable>{item.rawText}</Text>
          </View>

          {/* ── Category grid ────────────────────────────────────────────────── */}
          <Text style={styles.sectionTitle}>CATEGORY</Text>
          <View style={styles.grid}>
            {CATEGORIES.map(cat => {
              const isActive = selectedCat === cat.key;
              return (
                <TouchableOpacity
                  key={cat.key}
                  style={[styles.catTile, isActive && styles.catTileActive]}
                  onPress={() => setSelectedCat(isActive ? null : cat.key)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.catTileIcon}>{cat.icon}</Text>
                  <Text style={[styles.catTileLabel, isActive && styles.catTileLabelActive]}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* ── Type selector ─────────────────────────────────────────────────── */}
          <Text style={styles.sectionTitle}>TRANSACTION TYPE</Text>
          <View style={styles.typeRow}>
            {TYPES.map(t => {
              const isActive = selectedType === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[
                    styles.typeBtn,
                    isActive && { borderColor: t.color, backgroundColor: t.color + '18' },
                  ]}
                  onPress={() => setSelectedType(isActive ? null : t.key)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.typeBtnText, isActive && { color: t.color, fontWeight: '800' }]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* ── Save ─────────────────────────────────────────────────────────── */}
          <TouchableOpacity style={styles.saveBtn} onPress={handleSave} activeOpacity={0.8}>
            <Text style={styles.saveBtnText}>Save</Text>
          </TouchableOpacity>

          <View style={{ height: Platform.OS === 'ios' ? 20 : 8 }} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },

  sheet: {
    backgroundColor: '#0D1117',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: '#161D27',
    maxHeight: '88%',
    paddingBottom: Platform.OS === 'ios' ? 34 : 16,
  },

  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#1E2633',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },

  content: {
    paddingHorizontal: 18,
    paddingTop: 8,
  },

  // ── Hero ──────────────────────────────────────────────────────────────────
  hero: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#131A24',
    marginBottom: 14,
    gap: 12,
  },
  heroLeft: {
    flex: 1,
    minWidth: 0,
  },
  heroMerchant: {
    fontSize: 20,
    fontWeight: '800',
    color: '#E8EDF5',
    letterSpacing: 0.1,
    marginBottom: 4,
  },
  heroMeta: {
    fontSize: 12,
    color: '#2E3D52',
    fontWeight: '500',
    marginBottom: 3,
  },
  heroDate: {
    fontSize: 11,
    color: '#1E2C3D',
    fontWeight: '500',
  },
  heroAmount: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
    flexShrink: 0,
    maxWidth: '42%',
    textAlign: 'right',
  },

  // ── SMS box ───────────────────────────────────────────────────────────────
  smsBox: {
    backgroundColor: '#080B10',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#131A24',
    padding: 12,
    marginBottom: 20,
  },
  smsLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: '#1E2C3D',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  smsText: {
    fontSize: 13,
    color: '#4B5C70',
    lineHeight: 20,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  // ── Section title ─────────────────────────────────────────────────────────
  sectionTitle: {
    fontSize: 9,
    fontWeight: '800',
    color: '#2E3D52',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
    marginBottom: 10,
  },

  // ── Category grid ─────────────────────────────────────────────────────────
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 22,
  },
  catTile: {
    width: '30%',
    flexGrow: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    backgroundColor: '#0A0E14',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#131A24',
  },
  catTileActive: {
    borderColor: '#00E87A55',
    backgroundColor: '#00E87A12',
  },
  catTileIcon: {
    fontSize: 22,
    marginBottom: 5,
  },
  catTileLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2E3D52',
    textAlign: 'center',
  },
  catTileLabelActive: {
    color: '#00E87A',
    fontWeight: '800',
  },

  // ── Type row ──────────────────────────────────────────────────────────────
  typeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 24,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#131A24',
    backgroundColor: '#0A0E14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#2E3D52',
    textAlign: 'center',
  },

  // ── Save button ───────────────────────────────────────────────────────────
  saveBtn: {
    backgroundColor: '#00E87A',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    shadowColor: '#00E87A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000',
    letterSpacing: 0.3,
  },
});
