// ─────────────────────────────────────────────────────────────────────────────
// DateRange.js  —  SpendLens
//   <DateRangeBar>    "1 Nov 2026  →  6 Dec 2026 · 36 days" under every filter
//   <DateRangePicker> calendar modal: tap start day, then end day, then Apply
// No native dependency — pure React Native.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { daysBetween, fmtDate, monthName, startOfDay } from '../utils/dateRange';

export function DateRangeBar({ start, end, onPress }) {
  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper style={styles.bar} onPress={onPress} activeOpacity={0.7}>
      <Text style={styles.barDates}>
        {fmtDate(start)}  →  {fmtDate(end)}
      </Text>
      <Text style={styles.barDays}>
        {daysBetween(start, end)} days{onPress ? '  ·  edit' : ''}
      </Text>
    </Wrapper>
  );
}

export function DateRangePicker({ visible, initialStart, initialEnd, onApply, onCancel }) {
  const [start, setStart]   = useState(null);
  const [end, setEnd]       = useState(null);
  const [month, setMonth]   = useState(() => firstOfMonth(new Date()));
  const [wasVisible, setWasVisible] = useState(false);

  // Each time the picker opens, start from the current range
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setStart(initialStart ? startOfDay(initialStart) : null);
      setEnd(initialEnd ? startOfDay(initialEnd) : null);
      setMonth(firstOfMonth(initialEnd ?? new Date()));
    }
  }

  const today  = startOfDay(new Date());
  const offset = (month.getDay() + 6) % 7;                         // Monday-first grid
  const dim    = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells  = [...Array(offset).fill(null), ...Array.from({ length: dim }, (_, i) => i + 1)];

  const tap = d => {
    if (!start || end) { setStart(d); setEnd(null); return; }   // begin a new range
    if (d < start)     { setEnd(start); setStart(d); return; }  // tapped before start → swap
    setEnd(d);
  };

  const shiftMonth = n => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const hint = !start ? 'Tap the start date' : !end ? 'Now tap the end date' : `${fmtDate(start)}  →  ${fmtDate(end)}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.picker}>
          <Text style={styles.title}>Custom date range</Text>
          <Text style={styles.hint}>{hint}</Text>

          <View style={styles.monthRow}>
            <TouchableOpacity onPress={() => shiftMonth(-1)} style={styles.navBtn}>
              <Text style={styles.navText}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthText}>{monthName(month.getMonth())} {month.getFullYear()}</Text>
            <TouchableOpacity onPress={() => shiftMonth(1)} style={styles.navBtn}>
              <Text style={styles.navText}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.grid}>
            {['M','T','W','T','F','S','S'].map((w, i) => (
              <View key={'w' + i} style={styles.cell}><Text style={styles.weekday}>{w}</Text></View>
            ))}
            {cells.map((day, i) => {
              if (!day) return <View key={'e' + i} style={styles.cell} />;
              const d       = new Date(month.getFullYear(), month.getMonth(), day);
              const future  = d > today;
              const isEdge  = (start && +d === +start) || (end && +d === +end);
              const inRange = start && end && d > start && d < end;
              return (
                <TouchableOpacity
                  key={i}
                  style={[styles.cell, inRange && styles.cellIn, isEdge && styles.cellEdge]}
                  disabled={future}
                  onPress={() => tap(d)}
                >
                  <Text style={[styles.cellText, future && styles.cellFuture, isEdge && styles.cellEdgeText]}>
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.actions}>
            <TouchableOpacity onPress={onCancel} style={styles.actionBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onApply({ start, end: end ?? start })}
              style={[styles.actionBtn, styles.applyBtn, !start && { opacity: 0.4 }]}
              disabled={!start}
            >
              <Text style={styles.applyText}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const firstOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);

const styles = StyleSheet.create({
  bar:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
                  marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8,
                  backgroundColor: '#161A20', borderRadius: 8, borderWidth: 1, borderColor: '#232A33' },
  barDates:     { fontSize: 13, color: '#EEE', fontWeight: '700' },
  barDays:      { fontSize: 11, color: '#00FF66', fontWeight: '600' },

  backdrop:     { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  picker:       { backgroundColor: '#1E1E1E', borderRadius: 16, padding: 16 },
  title:        { fontSize: 15, color: '#EEE', fontWeight: '700' },
  hint:         { fontSize: 12, color: '#00FF66', marginTop: 4, marginBottom: 10 },
  monthRow:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  navBtn:       { paddingHorizontal: 16, paddingVertical: 6 },
  navText:      { fontSize: 22, color: '#00FF66' },
  monthText:    { fontSize: 15, color: '#EEE', fontWeight: '700' },
  grid:         { flexDirection: 'row', flexWrap: 'wrap' },
  cell:         { width: `${100 / 7}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  weekday:      { color: '#555', fontSize: 11, fontWeight: '700' },
  cellIn:       { backgroundColor: '#00FF6622' },
  cellEdge:     { backgroundColor: '#00FF66', borderRadius: 20 },
  cellText:     { color: '#DDD', fontSize: 14 },
  cellFuture:   { color: '#333' },
  cellEdgeText: { color: '#000', fontWeight: '700' },
  actions:      { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 12, gap: 8 },
  actionBtn:    { paddingVertical: 8, paddingHorizontal: 18, borderRadius: 8 },
  applyBtn:     { backgroundColor: '#00FF66' },
  cancelText:   { color: '#888', fontSize: 14 },
  applyText:    { color: '#000', fontSize: 14, fontWeight: '700' },
});
