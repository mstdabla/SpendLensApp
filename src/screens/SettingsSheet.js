// SettingsSheet.js — OpenRouter API key + model. Stored on this phone only.
import React, { useState, useEffect } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, KeyboardAvoidingView, Platform } from 'react-native';
import { getSetting, setSetting, deleteSetting } from '../db/database';
import { DEFAULT_MODEL, extractWithOpenRouter } from '../services/onlineAI';

export default function SettingsSheet({ visible, onClose, onChanged }) {
  const [key, setKey]       = useState('');
  const [model, setModel]   = useState('');
  const [show, setShow]     = useState(false);
  const [status, setStatus] = useState(null); // { ok, text }
  const [busy, setBusy]     = useState(false);

  useEffect(() => {
    if (visible) {
      setKey(getSetting('openrouter_key') ?? '');
      setModel(getSetting('openrouter_model') ?? '');
      setStatus(null);
      setShow(false);
    }
  }, [visible]);

  function save() {
    const k = key.trim();
    if (k) setSetting('openrouter_key', k); else deleteSetting('openrouter_key');
    const m = model.trim();
    if (m) setSetting('openrouter_model', m); else deleteSetting('openrouter_model');
    onChanged?.();
    return true;
  }

  async function test() {
    save();
    setBusy(true);
    setStatus(null);
    try {
      const r = await extractWithOpenRouter('Rs.249.00 debited from A/c XX1234 on 01-12-25 to VPA swiggy@icici. UPI Ref 123456789012.');
      setStatus({ ok: true, text: `Works. Test read: ₹${r.amount} · ${r.merchant ?? '—'} · ${r.type}` });
    } catch (e) {
      setStatus({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={s.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={s.sheet}>
          <View style={s.handle} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20 }}>
            <Text style={s.title}>AI settings</Text>
            <Text style={s.hint}>Used when the rules can't read an SMS. Get a key at openrouter.ai → Keys. It is saved on this phone only.</Text>

            <Text style={s.label}>OPENROUTER API KEY</Text>
            <View style={s.row}>
              <TextInput
                style={[s.input, { flex: 1 }]}
                value={key}
                onChangeText={setKey}
                placeholder="sk-or-v1-…"
                placeholderTextColor="#4B5563"
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!show}
              />
              <TouchableOpacity style={s.eye} onPress={() => setShow(v => !v)}>
                <Text style={s.eyeText}>{show ? 'Hide' : 'Show'}</Text>
              </TouchableOpacity>
            </View>

            <Text style={s.label}>MODEL (optional)</Text>
            <TextInput
              style={s.input}
              value={model}
              onChangeText={setModel}
              placeholder={DEFAULT_MODEL}
              placeholderTextColor="#4B5563"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={s.hint}>Leave empty for the default. Any OpenRouter model id works, e.g. one ending in ":free".</Text>

            {status && (
              <Text style={[s.status, { color: status.ok ? '#00E87A' : '#FF6B6B' }]}>{status.text}</Text>
            )}

            <View style={s.row}>
              <TouchableOpacity style={[s.btn, s.btnGhost]} onPress={test} disabled={busy || !key.trim()}>
                <Text style={s.btnGhostText}>{busy ? 'Testing…' : 'Save & test'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.btn} onPress={() => { save(); onClose(); }}>
                <Text style={s.btnText}>Save</Text>
              </TouchableOpacity>
            </View>

            {!!key && (
              <TouchableOpacity onPress={() => { setKey(''); deleteSetting('openrouter_key'); onChanged?.(); setStatus({ ok: true, text: 'Key removed.' }); }}>
                <Text style={s.remove}>Remove key</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { backgroundColor: '#0D1117', borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#374151', marginTop: 10 },
  title: { color: '#fff', fontSize: 20, fontWeight: '800', marginBottom: 6 },
  hint: { color: '#6B7280', fontSize: 12, lineHeight: 17, marginTop: 4 },
  label: { color: '#6B7280', fontSize: 11, fontWeight: '700', letterSpacing: 1, marginTop: 18, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  input: { backgroundColor: '#161B22', borderWidth: 1, borderColor: '#30363D', borderRadius: 12, color: '#fff', paddingHorizontal: 14, paddingVertical: 12, fontSize: 14 },
  eye: { paddingHorizontal: 12, paddingVertical: 12 },
  eyeText: { color: '#00E87A', fontWeight: '700', fontSize: 12 },
  status: { marginTop: 14, fontSize: 13, lineHeight: 18 },
  btn: { flex: 1, backgroundColor: '#00E87A', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginTop: 20 },
  btnText: { color: '#06140C', fontWeight: '800', fontSize: 15 },
  btnGhost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#00E87A55' },
  btnGhostText: { color: '#00E87A', fontWeight: '800', fontSize: 15 },
  remove: { color: '#FF6B6B', textAlign: 'center', marginTop: 18, fontWeight: '700' },
});
