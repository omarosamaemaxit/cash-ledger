import React from 'react';
import { View } from 'react-native';
import { useTheme } from './theme';
import { Button, Heading, Notice, T } from './ui';

// When it happened, the way a person reads it: today's news carries the time, older news the day.
function when(iso, lang) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const today = new Date();
  const sameDay = at.getFullYear() === today.getFullYear() && at.getMonth() === today.getMonth() && at.getDate() === today.getDate();
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', sameDay ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }).format(at);
  } catch { return iso; }
}

// What other people recorded, as the owner reads it: who, what it was, how much, on which account,
// and when. Opening the list clears the badge; the rows keep saying which ones were new.
export default function Notifications({ notes, wide, onBack }) {
  const { s, t, money, lang } = useTheme();
  const items = notes?.items || [];
  const unsupported = Boolean(notes?.unsupported);
  return <>
    <View style={[s.horizontal, s.spread]}>
      <Heading>{t('notes.title')}</Heading>
      {onBack ? <Button title={t('common.back')} variant="secondary" onPress={onBack} /> : null}
    </View>
    <T style={s.muted}>{t('notes.hint')}</T>
    {unsupported ? <Notice warning text={t('notes.serverOld')} /> : null}
    {!unsupported && !items.length ? <View style={s.card}><T style={s.muted}>{t('notes.empty')}</T></View> : null}
    {items.map(item => (
      <View key={item.id} style={[s.listRow, wide && s.listRowWide, !item.seen && s.selected]}>
        <View style={s.rowFacts}>
          <View style={[s.horizontal, s.wrap]}>
            <T style={s.label}>{t(item.action === 'edit' ? 'notes.changed' : 'notes.recorded', { actor: item.actor })}</T>
            {!item.seen ? <T style={s.badge}>{t('notes.new')}</T> : null}
          </View>
          <T style={s.copy}>{t('notes.what', { kind: t(item.kind === 'in' ? 'row.in' : 'row.out'), amount: money(item.cents), account: item.account })}</T>
          {item.note ? <T style={s.muted}>{item.note}</T> : null}
          <T style={s.small}>{when(item.timestamp, lang)}</T>
        </View>
        <T style={[s.amount, item.kind === 'in' ? s.in : s.out]}>{money(item.cents)}</T>
      </View>
    ))}
  </>;
}
