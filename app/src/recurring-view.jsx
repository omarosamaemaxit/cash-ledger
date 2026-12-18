import React, { useState } from 'react';
import { Modal, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { cairoDate, latin, parseCents } from './contract.mjs';
import { nextPosting, validRule } from './recurring.mjs';
import { useTheme } from './theme';
import { Button, Field, Heading, Notice, Picks, T } from './ui';

// A date as a person reads it, in the app's language, rather than the ISO form the server sends.
function niceDate(day, lang) {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${day}T00:00:00Z`));
  } catch { return day; }
}

// A route the server does not know answers 404, which on an older deployment means the feature is
// not there yet. Say that plainly instead of showing "not found".
const readable = code => (code === 'NOT_FOUND' ? 'recurring.serverOld' : code);

// The rules that post themselves. The server posts them on their day, so this screen only writes
// the rule, shows when it will next land, and lets the owner pause or delete it.
export default function Recurring({ rules, accounts, sources, outSources, api, token, run, onChanged, role, onBack }) {
  const { s, t, msg, money, count, lang } = useTheme();
  const today = cairoDate();
  const owner = role === 'owner';
  const usable = (accounts || []).filter(a => a.name);
  const [kind, setKind] = useState('out'), [account, setAccount] = useState(''), [source, setSource] = useState('');
  const [amount, setAmount] = useState(''), [day, setDay] = useState('1'), [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('');
  const [choice, setChoice] = useState(null), [removing, setRemoving] = useState(false), [modalError, setModalError] = useState('');
  const [working, setWorking] = useState('');

  async function add() {
    if (busy) return;
    const cents = parseCents(amount);
    const dayNumber = Number(latin(day).trim());
    const chosen = account || (usable[0] ? usable[0].name : '');
    if (cents === null || !Number.isInteger(dayNumber) || !validRule({ cents, day: dayNumber, kind, account: chosen, source, note })) {
      setError('recurring.invalid');
      return;
    }
    setBusy(true); setError(''); setDone('');
    try {
      await run(() => api.addRule(token, { id: randomUUID(), kind, cents, day: dayNumber, account: chosen, source, note }));
      const first = nextPosting({ day: dayNumber, createdOn: today, active: true, lastPosted: '' }, today);
      setDone(t('recurring.added', { date: niceDate(first || today, lang) }));
      setAmount(''); setNote(''); setSource('');
      onChanged();
    } catch (e) { setError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setBusy(false); }
  }

  async function toggle(rule) {
    if (working) return;
    setWorking(rule.id); setError(''); setDone('');
    try {
      await run(() => api.setRule(token, rule.id, !rule.active));
      setDone(t(rule.active ? 'recurring.pauseDone' : 'recurring.resumeDone'));
      onChanged();
    } catch (e) { setError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setWorking(''); }
  }

  async function remove() {
    if (!choice || removing) return;
    setRemoving(true); setModalError('');
    try {
      await run(() => api.removeRule(token, choice.id));
      setDone(t('recurring.removed'));
      setChoice(null);
      onChanged();
    } catch (e) { setModalError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setRemoving(false); }
  }

  const head = <>
    <View style={[s.horizontal, s.spread]}><Heading>{t('recurring.title')}</Heading>{onBack ? <Button title={t('common.back')} variant="secondary" onPress={onBack} /> : null}</View>
    <T style={s.muted}>{t('recurring.hint')}</T>
    {!owner ? <Notice warning text={t('recurring.ownerOnly')} /> : null}
    <Notice text={msg(error)} />
    {done ? <Notice warning text={done} /> : null}
  </>;

  if (!Array.isArray(rules)) return <>{head}<Notice warning text={t('recurring.serverOld')} /></>;
  if (!usable.length) return <>{head}<Notice warning text={t('recurring.noAccounts')} /></>;

  return <>
    {head}
    {rules.length === 0 ? <View style={s.card}><T style={s.muted}>{t('recurring.empty')}</T></View> : null}
    {rules.map(rule => <View key={rule.id} style={s.card}>
      <View style={[s.horizontal, s.spread]}>
        <T style={s.badge}>{rule.kind === 'in' ? t('row.in') : t('row.out')}</T>
        <T style={[s.label, rule.kind === 'in' ? s.in : s.out]}>{rule.kind === 'in' ? '+' : '−'} {money(rule.cents)}</T>
      </View>
      <T style={s.label}>{rule.account} · {t('recurring.dayOfMonth', { day: count(rule.day) })}</T>
      {rule.source || rule.note ? <T style={s.muted}>{[rule.source, rule.note].filter(Boolean).join(' · ')}</T> : null}
      <T style={rule.active ? s.small : s.warnText}>{rule.active ? t('recurring.next', { date: niceDate(nextPosting(rule, today), lang) }) : t('recurring.paused')}</T>
      {rule.pausedReason === 'account_deleted' ? <T style={s.alertText}>{t('recurring.accountGone')}</T>
        : !rule.active ? <T style={s.small}>{t('recurring.pausedByHand')}</T> : null}
      {rule.missed > 0 ? <T style={s.warnText}>{t('recurring.missed', { n: count(rule.missed) })}</T> : null}
      {owner ? <View style={[s.horizontal, s.wrap]}>
        <Button variant="secondary" title={rule.active ? t('recurring.pause') : t('recurring.resume')}
          disabled={working === rule.id || (!rule.active && rule.accountGone)} onPress={() => toggle(rule)} />
        <Button variant="danger" title={t('recurring.delete')} disabled={working === rule.id}
          onPress={() => { setModalError(''); setChoice(rule); }} />
      </View> : null}
    </View>)}
    {owner ? <View style={s.card}>
      <Heading>{t('recurring.add')}</Heading>
      <Picks title={t('recurring.kind')} value={kind} onSelect={k => { setKind(k); setSource(''); }}
        options={[{ id: 'out', name: t('row.out') }, { id: 'in', name: t('row.in') }]} />
      <Field label={t('recurring.amount', { unit: t('money.unit') })} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!busy} />
      <Field label={t('recurring.day')} value={day} onChangeText={v => setDay(latin(v))} keyboardType="number-pad" maxLength={2} editable={!busy} />
      <T style={s.small}>{t('recurring.dayHint')}</T>
      <Picks title={t('recurring.account')} value={account || usable[0].name} options={usable.map(a => ({ id: a.name, name: a.name }))} onSelect={setAccount} />
      {kind === 'in' ? <Picks title={t('recurring.source')} value={source} options={(sources || []).map(x => ({ id: x, name: x }))} onSelect={setSource} /> : null}
      {kind === 'out' && (outSources || []).length > 0 ? <>
        <Picks title={t('recurring.reason')} value={source} options={outSources.map(x => ({ id: x, name: x }))} onSelect={x => setSource(source === x ? '' : x)} />
        <T style={s.small}>{t('add.reasonHint')}</T>
      </> : null}
      <Field label={t('recurring.note')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!busy} />
      <Button title={busy ? t('recurring.saving') : t('recurring.save')} disabled={busy} onPress={add} />
    </View> : null}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={() => !removing && setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('recurring.delete')}</Heading>
      {choice ? <T style={s.label}>{choice.account} · {t('recurring.dayOfMonth', { day: count(choice.day) })} · {money(choice.cents)}</T> : null}
      <T>{t('recurring.deleteAsk')}</T>
      <Notice text={msg(modalError)} />
      <View style={s.horizontal}>
        <Button style={s.fill} variant="danger" title={removing ? t('recurring.deleting') : t('recurring.deleteConfirm')} disabled={removing} onPress={remove} />
        <Button style={s.fill} variant="secondary" title={t('common.cancel')} disabled={removing} onPress={() => setChoice(null)} />
      </View>
    </View></View></Modal>
  </>;
}
