import React, { useState } from 'react';
import { Modal, View } from 'react-native';
import { parseCents } from './contract.mjs';
import { useTheme } from './theme';
import { Button, Field, Heading, Notice, T } from './ui';

// The server answers 404 for a route it does not know, which on an older deployment means the
// feature is not there yet. Say that plainly instead of showing "not found".
const readable = code => (code === 'NOT_FOUND' ? 'lists.serverOld' : code);

// Accounts the ledger keeps. Adding one asks for its opening balance; deleting one is a real
// delete and the confirmation states how many entries go with it.
export function AccountsAdmin({ api, token, run, data, onChanged, onDeleted }) {
  const { s, t, msg, money, count } = useTheme();
  const accounts = (data && data.accounts) || [];
  const [name, setName] = useState(''), [opening, setOpening] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState('');
  const [choice, setChoice] = useState(null), [modalError, setModalError] = useState(''), [removing, setRemoving] = useState(false);
  const ready = name.trim().length > 0 && opening.trim().length > 0 && !busy;

  async function add() {
    if (!ready) return;
    const cents = parseCents(opening);
    if (cents === null) { setError('opening.badAmount'); return; }
    setBusy(true); setError(''); setDone('');
    try {
      await run(() => api.addAccount(token, { name: name.trim(), opening: cents / 100 }));
      setDone(t('accounts.added', { account: name.trim() }));
      setName(''); setOpening('');
      onChanged();
    } catch (e) { setError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!choice || removing) return;
    setRemoving(true); setModalError('');
    try {
      await run(() => api.removeAccount(token, choice.name));
      setDone(t('accounts.removed', { account: choice.name }));
      const gone = choice.name;
      setChoice(null);
      onDeleted(gone);
      onChanged();
    } catch (e) { setModalError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setRemoving(false); }
  }

  return <>
    <Heading>{t('settings.accounts')}</Heading>
    <T style={s.muted}>{t('settings.accountsHint')}</T>
    <Notice text={msg(error)} />
    {done ? <Notice warning text={done} /> : null}
    {accounts.length === 0 ? <View style={s.card}><T style={s.muted}>{t('accounts.empty')}</T></View> : null}
    {accounts.map(a => <View key={a.name} style={s.card}>
      <View style={[s.horizontal, s.spread]}>
        <T style={s.label}>{a.name}</T>
        <T style={[s.label, a.balance != null && a.balance < 0 ? s.out : s.in]}>{money(a.balance)}</T>
      </View>
      <T style={s.small}>{t('account.opening')}: {money(a.opening)} · {t('accounts.entries', { n: count(a.entries || 0) })}</T>
      <Button title={t('accounts.remove')} variant="danger" disabled={removing} onPress={() => { setModalError(''); setChoice(a); }} />
    </View>)}
    <View style={s.card}>
      <Heading>{t('accounts.add')}</Heading>
      <Field label={t('accounts.name')} value={name} onChangeText={setName} maxLength={80} editable={!busy} />
      <Field label={t('accounts.opening', { unit: t('money.unit') })} value={opening} onChangeText={setOpening} keyboardType="decimal-pad" placeholder="0.00" editable={!busy} />
      <Button title={busy ? t('accounts.adding') : t('accounts.add')} disabled={!ready} onPress={add} />
    </View>
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={() => !removing && setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('accounts.removeTitle')}</Heading>
      {choice ? <T>{choice.entries > 0
        ? t('accounts.removeAsk', { account: choice.name, n: count(choice.entries) })
        : t('accounts.removeAskEmpty', { account: choice.name })}</T> : null}
      {choice && choice.entries > 0 ? <T style={s.muted}>{t('accounts.removeHint')}</T> : null}
      <Notice text={msg(modalError)} />
      <View style={s.horizontal}>
        <Button style={s.fill} variant="danger" title={removing ? t('accounts.removing') : t('accounts.removeConfirm')} disabled={removing} onPress={remove} />
        <Button style={s.fill} variant="secondary" title={t('common.cancel')} disabled={removing} onPress={() => setChoice(null)} />
      </View>
    </View></View></Modal>
  </>;
}

// The two option lists under an entry: what money came in as, and what it went out for.
export function ListsAdmin({ api, token, run, data, onChanged }) {
  const { s, t, msg } = useTheme();
  const [draft, setDraft] = useState({ in: '', out: '' });
  const [busy, setBusy] = useState(''), [error, setError] = useState(''), [done, setDone] = useState('');
  const lists = [
    { kind: 'in', title: t('lists.in'), values: (data && data.sources) || [], empty: t('lists.emptyIn') },
    { kind: 'out', title: t('lists.out'), values: (data && data.outSources) || [], empty: t('lists.emptyOut') },
  ];

  async function add(kind) {
    const name = draft[kind].trim();
    if (!name || busy) return;
    setBusy(kind); setError(''); setDone('');
    try {
      await run(() => api.addCategory(token, kind, name));
      setDraft(d => ({ ...d, [kind]: '' }));
      setDone(t('lists.added', { name }));
      onChanged();
    } catch (e) { setError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setBusy(''); }
  }

  async function remove(kind, name) {
    if (busy) return;
    setBusy(kind); setError(''); setDone('');
    try {
      await run(() => api.removeCategory(token, kind, name));
      setDone(t('lists.removed', { name }));
      onChanged();
    } catch (e) { setError(readable(e.code || 'REQUEST_ERROR')); }
    finally { setBusy(''); }
  }

  return <>
    <Heading>{t('lists.title')}</Heading>
    <T style={s.muted}>{t('lists.hint')}</T>
    <Notice text={msg(error)} />
    {done ? <Notice warning text={done} /> : null}
    {lists.map(list => <View key={list.kind} style={s.card}>
      <Heading>{list.title}</Heading>
      {list.values.length === 0 ? <T style={s.muted}>{list.empty}</T> : null}
      {list.values.map(value => <View key={value} style={[s.horizontal, s.spread]}>
        <T style={s.label}>{value}</T>
        <Button title={t('lists.remove')} variant="secondary" disabled={Boolean(busy)} onPress={() => remove(list.kind, value)} />
      </View>)}
      <Field label={t('lists.addLabel')} value={draft[list.kind]} onChangeText={v => setDraft(d => ({ ...d, [list.kind]: v }))} maxLength={100} editable={!busy} onSubmitEditing={() => add(list.kind)} />
      <Button title={busy === list.kind ? t('accounts.adding') : t('lists.add')} disabled={Boolean(busy) || !draft[list.kind].trim()} onPress={() => add(list.kind)} />
    </View>)}
  </>;
}
