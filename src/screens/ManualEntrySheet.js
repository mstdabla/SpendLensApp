// ManualEntrySheet.js — fill / fix every field of a transaction by hand.
// Used when rules can't read an SMS (or the AI is off), to edit any row, or to add one from scratch.
import React, { useState, useEffect } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, KeyboardAvoidingView, Platform } from 'react-native';
import { CATEGORIES } from './TagSheet';
import { extractLast4 } from '../utils/extractInstrument';
import { instrumentKey } from '../db/database';
import { extractWithOpenRouter, hasAIKey } from '../services/onlineAI';

const TYPES = [
  { key: 'debit',    label: '− Expense',   color: '#FF3B3B' },
  { key: 'credit',   label: '+ Received',  color: '#00E87A' },
  { key: 'refund',   label: '↺ Refund',    color: '#00E87A' },
  { key: 'transfer', label: "∅ Don't count", color: '#6B7280' },
];
const CHANNELS = ['UPI', 'Card', 'NetBanking', 'ATM', 'Wallet', 'Cash', 'Other'];

const pad = n => String(n).padStart(2, '0');
const toDMY = iso => {
  const d = iso ? new Date(iso) : new Date();
  if (isNaN(d)) return toDMY(null);
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
};
function parseDMY(str, baseIso) {
  const m = str.trim().match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if (!m) return null;
  const [d, mo, y] = [+m[1], +m[2], +m[3]];
  const base = baseIso ? new Date(baseIso) : null;
  const hh = base && !isNaN(base) ? base.getHours() : 12;
  const mm = base && !isNaN(base) ? base.getMinutes() : 0;
  const out = new Date(y, mo - 1, d, hh, mm);
  if (out.getMonth() !== mo - 1 || out.getDate() !== d) return null;
  return out.toISOString();
}
function readInstrument(item) {
  // 'ICICI|card|1234' → { kind:'card', last4:'1234' }
  const parts = (item?.instrument ?? '').split('|');
  if (parts[1] === 'card' || parts[1] === 'account') return { kind: parts[1], last4: parts[2] ?? '' };
  const f = extractLast4(item?.rawText ?? '');
  if (f.cardLast4)    return { kind: 'card',    last4: f.cardLast4 };
  if (f.accountLast4) return { kind: 'account', last4: f.accountLast4 };
  return { kind: 'none', last4: '' };
}

export default function ManualEntrySheet({ visible, item, onSave, onClose }) {
  const [type, setType]         = useState('debit');
  const [amount, setAmount]     = useState('');
  const [currency, setCurrency] = useState('INR');
  const [merchant, setMerchant] = useState('');
  const [bank, setBank]         = useState('');
  const [channel, setChannel]   = useState('UPI');
  const [kind, setKind]         = useState('none');
  const [last4, setLast4]       = useState('');
  const [dateStr, setDateStr]   = useState('');
  const [cat, setCat]           = useState('unknown');
  const [aiBusy, setAiBusy]     = useState(false);
  const [msg, setMsg]           = useState(null);
  const [aiOn, setAiOn]         = useState(false);

  useEffect(() => {
    if (!visible) return;
    const ins = readInstrument(item);
    setType(item?.type ?? 'debit');
    setAmount(item?.amount ?? '');
    setCurrency(item?.currency ?? 'INR');
    setMerchant(item?.merchant ?? '');
    setBank(item?.bank ?? '');
    setChannel(item?.channel ?? 'UPI');
    setKind(ins.kind);
    setLast4(ins.last4);
    setDateStr(toDMY(item?.date ?? item?.savedAt));
    setCat(item?.spendCategory ?? 'unknown');
    setMsg(null);
    setAiOn(hasAIKey());
  }, [visible, item]);

  async function fillWithAI() {
    setAiBusy(true);
    setMsg(null);
    try {
      const r = await extractWithOpenRouter(item.rawText);
      if (r.type)      setType(r.type);
      if (r.amount)    setAmount(r.amount);
      if (r.currency)  setCurrency(r.currency);
      if (r.merchant)  setMerchant(r.merchant);
      if (r.bank)      setBank(r.bank);
      if (r.channel)   setChannel(r.channel);
      if (r.cardLast4)         { setKind('card');    setLast4(r.cardLast4); }
      else if (r.accountLast4) { setKind('account'); setLast4(r.accountLast4); }
      if (r.date)      setDateStr(toDMY(r.date + 'T12:00:00'));
      if (r.category)  setCat(r.category);
      setMsg({ ok: true, text: 'AI filled the form. Check it, then Save.' });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setAiBusy(false);
    }
  }

  function save() {
    const amt = amount.replace(/,/g, '').trim();
    if (!amt || isNaN(parseFloat(amt)) || parseFloat(amt) <= 0) return setMsg({ ok: false, text: 'Enter a valid amount.' });
    const iso = parseDMY(dateStr, item?.date);
    if (!iso) return setMsg({ ok: false, text: 'Date must be DD-MM-YYYY.' });
    const l4 = last4.replace(/\D/g, '').slice(-4);
    if (kind !== 'none' && l4.length !== 4) return setMsg({ ok: false, text: 'Card / account needs 4 digits.' });
    const b = bank.trim() || null;
    onSave(
      {
        type,
        amount: String(parseFloat(amt)),
        currency: currency.trim().toUpperCase() || 'INR',
        merchant: merchant.trim() || null,
        bank: b,
        channel,
        date: iso,
        spendCategory: cat,
        instrument: instrumentKey(b, kind === 'card' ? l4 : null, kind === 'account' ? l4 : null),
        source: 'manual',
      },
      item,
    );
  }

  const isNew = !item;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={s.sheet}>
          <View style={s.handle} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
            <Text style={s.title}>{isNew ? 'Add transaction' : 'Edit all details'}</Text>

            {!isNew && (
              <View style={s.smsBox}>
                <Text style={s.label0}>ORIGINAL SMS</Text>
                <Text style={s.sms} selectable>{item.rawText}</Text>
              </View>
            )}

            {!isNew && (
              aiOn ? (
                <TouchableOpacity style={s.aiBtn} onPress={fillWithAI} disabled={aiBusy}>
                  <Text style={s.aiBtnText}>{aiBusy ? 'Reading SMS…' : '✦ Fill with AI'}</Text>
                </TouchableOpacity>
              ) : (
                <Text style={s.hint}>AI is off. Add an OpenRouter key in Settings (⚙), or fill the form by hand.</Text>
              )
            )}

            {msg && <Text style={[s.msg, { color: msg.ok ? '#00E87A' : '#FF6B6B' }]}>{msg.text}</Text>}

            <Text style={s.label}>TYPE</Text>
            <View style={s.wrap}>
              {TYPES.map(t => {
                const on = type === t.key;
                return (
                  <TouchableOpacity key={t.key} style={[s.chip, on && { borderColor: t.color, backgroundColor: t.color + '22' }]} onPress={() => setType(t.key)}>
                    <Text style={[s.chipText, on && { color: t.color, fontWeight: '800' }]}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={s.label}>AMOUNT</Text>
            <View style={s.row}>
              <TextInput style={[s.input, { flex: 1 }]} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor="#4B5563" />
              <TextInput style={[s.input, { width: 80, textAlign: 'center' }]} value={currency} onChangeText={setCurrency} autoCapitalize="characters" maxLength={3} />
            </View>

            <Text style={s.label}>MERCHANT / PAID TO</Text>
            <TextInput style={s.input} value={merchant} onChangeText={setMerchant} placeholder="e.g. Swiggy" placeholderTextColor="#4B5563" />

            <Text style={s.label}>DATE (DD-MM-YYYY)</Text>
            <TextInput style={s.input} value={dateStr} onChangeText={setDateStr} keyboardType="numbers-and-punctuation" placeholder="DD-MM-YYYY" placeholderTextColor="#4B5563" />

            <Text style={s.label}>BANK</Text>
            <TextInput style={s.input} value={bank} onChangeText={setBank} placeholder="e.g. ICICI" placeholderTextColor="#4B5563" />

            <Text style={s.label}>PAID USING</Text>
            <View style={s.wrap}>
              {[['card', 'Card'], ['account', 'Account'], ['none', 'Not known']].map(([k, l]) => (
                <TouchableOpacity key={k} style={[s.chip, kind === k && s.chipOn]} onPress={() => setKind(k)}>
                  <Text style={[s.chipText, kind === k && s.chipTextOn]}>{l}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {kind !== 'none' && (
              <TextInput style={[s.input, { marginTop: 10 }]} value={last4} onChangeText={setLast4} keyboardType="number-pad" maxLength={4} placeholder={`Last 4 digits of ${kind}`} placeholderTextColor="#4B5563" />
            )}

            <Text style={s.label}>CHANNEL</Text>
            <View style={s.wrap}>
              {CHANNELS.map(c => (
                <TouchableOpacity key={c} style={[s.chip, channel === c && s.chipOn]} onPress={() => setChannel(c)}>
                  <Text style={[s.chipText, channel === c && s.chipTextOn]}>{c}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.label}>CATEGORY</Text>
            <View style={s.wrap}>
              {CATEGORIES.map(c => (
                <TouchableOpacity key={c.key} style={[s.chip, cat === c.key && s.chipOn]} onPress={() => setCat(c.key)}>
                  <Text style={[s.chipText, cat === c.key && s.chipTextOn]}>{c.icon} {c.label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={s.save} onPress={save}>
              <Text style={s.saveText}>Save</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: '#0D1117', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '92%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#374151', marginTop: 10 },
  title: { color: '#fff', fontSize: 20, fontWeight: '800' },
  smsBox: { backgroundColor: '#161B22', borderRadius: 12, padding: 12, marginTop: 14 },
  label0: { color: '#6B7280', fontSize: 10, fontWeight: '700', letterSpacing: 1, marginBottom: 6 },
  sms: { color: '#C9D1D9', fontSize: 12, lineHeight: 17 },
  aiBtn: { marginTop: 14, borderWidth: 1, borderColor: '#00E87A66', backgroundColor: '#00E87A14', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  aiBtnText: { color: '#00E87A', fontWeight: '800', fontSize: 14 },
  hint: { color: '#6B7280', fontSize: 12, marginTop: 12 },
  msg: { marginTop: 10, fontSize: 13 },
  label: { color: '#6B7280', fontSize: 11, fontWeight: '700', letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  row: { flexDirection: 'row', gap: 10 },
  input: { backgroundColor: '#161B22', borderWidth: 1, borderColor: '#30363D', borderRadius: 12, color: '#fff', paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: '#30363D', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { borderColor: '#00E87A', backgroundColor: '#00E87A18' },
  chipText: { color: '#9CA3AF', fontSize: 13 },
  chipTextOn: { color: '#00E87A', fontWeight: '800' },
  save: { backgroundColor: '#00E87A', borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 26 },
  saveText: { color: '#06140C', fontWeight: '800', fontSize: 16 },
});
