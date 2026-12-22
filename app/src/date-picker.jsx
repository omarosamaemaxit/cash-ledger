import React, { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useTheme } from './theme';
import { Button, T } from './ui';
import { cairoDate } from './contract.mjs';
import { dayNumber, longDay, monthGrid, monthTitle, parseDay, shiftMonth, weekdayNames } from './date-picker.mjs';

// The first column of the calendar. Sunday, as the week is written in Egypt in both languages.
const FIRST_DAY = 0;

// A date the person picks instead of typing: the field shows the day it will record, and tapping
// it opens a month they can page through. A day that has not happened yet cannot be recorded, so
// the calendar refuses it the same way the server does. Nothing is typed, so nothing is mistyped.
export function DateField({ label, value, onChange, disabled, hint }) {
  const { s, c, t, lang, rtl } = useTheme();
  const today = cairoDate();
  const chosen = parseDay(value) || parseDay(today);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ year: chosen.year, month: chosen.month });

  const show = () => {
    if (disabled) return;
    setView({ year: chosen.year, month: chosen.month });
    setOpen(true);
  };
  const pick = iso => { setOpen(false); if (iso !== value) onChange(iso); };

  const cells = monthGrid(view.year, view.month, FIRST_DAY);
  const names = weekdayNames(lang, FIRST_DAY);
  // The calendar is drawn in a fixed left-to-right frame, because a modal in the browser sits
  // outside the app's direction. In Arabic the first column belongs on the right, so each week and
  // the weekday names are reversed to put it there.
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const grid = rtl ? weeks.map(week => [...week].reverse()) : weeks;
  const columns = rtl ? [...names].reverse() : names;
  const isFutureMonth = `${view.year}-${String(view.month + 1).padStart(2, '0')}` > today.slice(0, 7);

  return <>
    <View style={s.field}>
      <T style={s.label}>{label}</T>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${longDay(value, lang)}`}
        accessibilityHint={t('date.hint')} disabled={disabled} onPress={show}
        style={({ pressed }) => [s.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, disabled && s.disabled, pressed && s.pressed]}>
        <T style={{ color: c.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{value || ''}</T>
        <T style={{ color: c.muted, fontSize: 15 }}>▾</T>
      </Pressable>
      {hint ? <T style={s.small}>{hint}</T> : null}
    </View>
    <Modal transparent animationType="fade" visible={open} onRequestClose={() => setOpen(false)}>
      <View style={s.modal}>
        <View style={[s.modalCard, { maxWidth: 380 }]}>
          <T accessibilityRole="header" style={s.sectionTitle}>{t('date.title')}</T>
          <View style={{ direction: 'ltr', flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
            <Button variant="secondary" title={t('date.prev')} style={s.compact}
              onPress={() => setView(v => shiftMonth(v.year, v.month, -1))}/>
            <T style={[s.label, { flex: 1, textAlign: 'center' }]}>{monthTitle(view.year, view.month, lang)}</T>
            <Button variant="secondary" title={t('date.next')} style={s.compact} disabled={isFutureMonth}
              onPress={() => setView(v => shiftMonth(v.year, v.month, 1))}/>
          </View>
          <View style={{ direction: 'ltr', flexDirection: 'row', gap: 0 }}>
            {columns.map(name => <View key={name} style={{ width: `${100 / 7}%` }}><T style={[s.small, { textAlign: 'center' }]}>{name}</T></View>)}
          </View>
          <View style={{ direction: 'ltr', flexDirection: 'column', gap: 0 }}>
            {grid.map((week, row) => <View key={`week-${row}`} style={{ direction: 'ltr', flexDirection: 'row', gap: 0 }}>
              {week.map((cell, index) => {
                if (!cell) return <View key={`blank-${row}-${index}`} style={{ width: `${100 / 7}%`, height: 42 }}/>;
                const selected = cell.iso === value;
                const isToday = cell.iso === today;
                const future = cell.iso > today;
                return <View key={cell.iso} style={{ width: `${100 / 7}%`, height: 42, padding: 2 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel={longDay(cell.iso, lang)}
                    accessibilityState={{ selected, disabled: future }} disabled={future}
                    onPress={() => pick(cell.iso)}
                    style={({ pressed }) => [{
                      flex: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
                      backgroundColor: selected ? c.mint : 'transparent',
                      borderWidth: isToday && !selected ? 1 : 0, borderColor: c.mint,
                    }, pressed && s.pressed, future && s.disabled]}>
                    <T style={{ fontSize: 15, fontWeight: selected ? '800' : '600', color: selected ? c.dark : c.text, textAlign: 'center', fontVariant: ['tabular-nums'] }}>
                      {dayNumber(cell.day, lang)}
                    </T>
                  </Pressable>
                </View>;
              })}
            </View>)}
          </View>
          <View style={[s.horizontal, s.spread]}>
            <Button variant="secondary" title={t('common.cancel')} onPress={() => setOpen(false)}/>
            <Button title={t('date.today')} onPress={() => pick(today)}/>
          </View>
        </View>
      </View>
    </Modal>
  </>;
}

export default DateField;
