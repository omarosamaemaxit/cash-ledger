import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, BackHandler, Easing, Image, Linking, Modal, Platform, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { APIError, apiFor, cairoDate, emptyServer, latin, newest, parseAddress, parseCents, probeServer, sourceLabel } from './contract.mjs';
import { cacheRecord, failureKind, mergeRows, newEntry, payloadOf, queueSummary, validEntry } from './offline.mjs';
import { clearScope, dropQueued, listQueue, putQueued, readCache, writeCache } from './offline-store';
import { pickReceipt } from './receipt';
import { pickDocument } from './document';
import { KeyboardForm } from './keyboard';
import { ThemeProvider, useTheme } from './theme';
import { publishWidget } from './widget-publish';
import { clearServer, readServer, writeServer } from './server';
import Users from './Users';
import { AccountsAdmin, ListsAdmin } from './Manage';
import Recurring from './recurring-view';
import Notifications from './notifications-view';
import { freshSince, newestId } from './notify.mjs';
import { MonthlyChart } from './chart-view';
import { shareStatementPdf } from './pdf';
import { statementFilename, statementHtml } from './statement-html.mjs';
import { ledgerWorkbook, todayStamp } from './export-ledger.js';
import { emptyFilters, filterRows, filterTotals, hasFilters, monthStart, previousMonth, statementFor, yearStart } from './report.mjs';
import { saveWorkbook } from './save-file.js';
import { Button, Field, Heading, Notice, Palette, Picks, Spinner, T } from './ui';

const key = 'cashLedger.biometricSession.v3', marker = 'cashLedger.biometricMarker.v3';
const native = Platform.OS !== 'web';
// In a browser the session is a cookie the page cannot read, so this stands in for the token the
// phone holds. It is never sent as one.
const webSession = 'web';
// No base URL is compiled in. cfg and api are built from the address the person entered and accepted.
let cfg = null, api = null;
function useServer(parsed) { cfg = parsed; api = apiFor(parsed, fetch, { web: !native }); return parsed; }
// In a browser there is nothing to ask for: the app was served by the server it belongs to, so the
// origin of the page is the API. Set before the first render, so the address screen never flashes.
if (!native && typeof location !== 'undefined' && location.origin) {
  try { cfg = parseAddress(location.origin); api = apiFor(cfg, fetch, { web: true }); } catch {}
}
const canUnlock = () => {try{return native && Store.canUseBiometricAuthentication();}catch{return false;}};
const secureOptions = t => ({ requireAuthentication:true, authenticationPrompt:t('login.biometricEnable') });
async function removeToken() {
  if(native){await Store.deleteItemAsync(marker);await Store.deleteItemAsync(key);}
}
// The saved session also remembers who it belongs to, so a cold start with no network can
// open the cached ledger without asking the server first.
async function storeToken(token, who, t) {
  await Store.setItemAsync(key,JSON.stringify({base:cfg.url,token,who:{name:who?.name,username:who?.username,role:who?.role}}),secureOptions(t));
  await Store.setItemAsync(marker,cfg.url);
}
// A short, cheap question to the server: is it there at all? Used before a batch of uploads so
// a phone with no signal does not sit through a long request timeout.
async function reachable() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6_000);
  try {
    const res = await fetch(cfg.url + '/healthz', { signal: ctl.signal, redirect: 'error', headers: { accept: 'application/json' } });
    const body = await res.json().catch(() => null);
    return Boolean(res.ok && body && body.ok === true);
  } catch { return false; }
  finally { clearTimeout(timer); }
}
// A picture is fetched with the bearer token on the phone. In a browser the cookie travels with the
// request by itself, and sending a header there would be asking the server to trust a token the
// page must not hold.
const imageHeaders = t => (native && t ? { Authorization: 'Bearer ' + t } : undefined);
function stamp(iso, lang) {
  try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)); }
  catch { return iso; }
}

export default function App() {
  return <ThemeProvider><Shell/></ThemeProvider>;
}

function Shell() {
  const {s,c}=useTheme();
  return <SafeAreaProvider><SafeAreaView style={s.shell} edges={['top','bottom','left','right']}><StatusBar style={c.status} backgroundColor={c.header}/><LedgerApp/></SafeAreaView></SafeAreaProvider>;
}

function LedgerApp() {
  const {s,c,t,msg,money,count,lang,accent,rtl}=useTheme();
  const {width} = useWindowDimensions();
  const wide = width >= 700;
  const [who,setWho]=useState(null), [token,setToken]=useState(null), [page,setPage]=useState('home');
  const [account,setAccount]=useState(null), [direction,setDirection]=useState('forward');
  const [exportBusy,setExportBusy]=useState(''), [exportNote,setExportNote]=useState('');
  const [boot,setBoot]=useState(true), [hint,setHint]=useState(''), [savedUnlock,setSavedUnlock]=useState(false);
  // An empty server has nobody to sign in as, so the app asks first and shows the create-owner
  // screen instead of the sign-in form. null means the answer is not in yet: showing either form
  // before it arrives would flash the wrong one on the screen the person is about to use.
  const [needsOwner,setNeedsOwner]=useState(null);
  const [server,setServer]=useState(cfg?.url||'');
  const [data,setData]=useState(null), [notice,setNotice]=useState(''), [busy,setBusy]=useState(false), [hasQueuedRefresh,setHasQueuedRefresh]=useState(0);
  // Offline state: what is waiting on the phone, when the last sync landed, and whether the
  // last attempt to reach the server worked at all.
  const [queue,setQueue]=useState([]), [lastSync,setLastSync]=useState(''), [online,setOnline]=useState(true);
  const [syncing,setSyncing]=useState(false), [flash,setFlash]=useState(''), [editing,setEditing]=useState(null);
  // What other people recorded, told to the owner: the list, the newest id already known so a
  // check can tell what is new, and the one that landed while he was looking at the app.
  const [notes,setNotes]=useState(null), [noteFresh,setNoteFresh]=useState(null);
  const noteTop=useRef(0);
  // The recorded entry open for changes, and the screen it was opened from, so saving returns there.
  const [editingSaved,setEditingSaved]=useState(null);
  // The entry whose PDF is open, read page by page from the server.
  const [docRow,setDocRow]=useState(null);
  const live = useRef(true), epoch = useRef(0), flushing = useRef(false), waiting = useRef([]);
  useEffect(()=>{waiting.current=queue;},[queue]);
  // The queue is read back by the uploader the moment it changes, so the ref and the state
  // are always written together rather than one render apart.
  const setQueueNow = useCallback(update=>{
    const next=typeof update==='function'?update(waiting.current):update;
    waiting.current=next;
    setQueue(next);
  },[]);
  useEffect(()=>{ if(!flash)return; const id=setTimeout(()=>setFlash(''),7000); return()=>clearTimeout(id); },[flash]);
  const scopeName = () => `${cfg?.url||''}|${who?.username||''}`;
  const logoutWhenExpired=useCallback(async()=>{
    epoch.current++;
    setToken(null);setWho(null);setData(null);setBusy(false);setNotice('');setPage('home');setSavedUnlock(false);setHint('notice.sessionExpired');
    setQueueNow([]);setLastSync('');setEditing(null);
    await removeToken().catch(()=>{});
  },[]);
  useEffect(()=>{
    live.current=true;
    void (async()=>{
      if(native){
        const stored=await readServer();
        if(stored){
          try{const parsed=useServer(parseAddress(stored));setServer(parsed.url);}
          catch{await clearServer();}
        }
      }
      if(native&&cfg?.allowed){
        try{setSavedUnlock(canUnlock()&&(await Store.getItemAsync(marker))===cfg.url);}catch{}
      }
      if(live.current)setBoot(false);
    })();
    return()=>{live.current=false;};
  },[]);
  async function restore() {
    let saved;
    try {saved=JSON.parse((await Store.getItemAsync(key,secureOptions(t)))||'null');}
    catch {throw new APIError('UNLOCK_FAILED');}
    if (!saved || saved.base!==cfg.url || !saved.token){await removeToken().catch(()=>{});setSavedUnlock(false);throw new APIError('UNLOCK_FAILED');}
    try {const u=await api.session(saved.token);epoch.current++;setWho(u);setToken(saved.token);setHint('');setPage('home');}
    catch(e){
      if(e.code==='AUTH_REQUIRED'){await logoutWhenExpired();throw e;}
      // No network: open the copy already on the phone rather than leaving the person locked out.
      if(failureKind(e.code)==='network' && saved.who?.username){
        epoch.current++;setOnline(false);setWho(saved.who);setToken(saved.token);setHint('');setPage('home');return;
      }
      throw e;
    }
  }
  async function signedIn(info,save) {
    setHint('');setSavedUnlock(false);
    // The browser is already signed in: the server set its cookie with the reply.
    if(!native){epoch.current++;setWho(info);setToken(webSession);setPage('home');return;}
    try {await removeToken();if(save&&canUnlock()){await storeToken(info.token,info,t);setSavedUnlock(true);}}
    catch {setHint('login.biometricSaveFailed');}
    epoch.current++;setWho(info);setToken(info.token);setPage('home');
  }
  async function leave() {
    const old=token, left=who;
    try { await removeToken(); }
    catch { setNotice('notice.logoutFailed'); return; }
    epoch.current++;setToken(null);setWho(null);setData(null);setBusy(false);setPage('home');
    setNotice('');setHint('');setSavedUnlock(false);setQueueNow([]);setLastSync('');setEditing(null);setEditingSaved(null);setFlash('');
    await api.logout(old).catch(()=>{});
    // Signing out of a browser also takes the copy of the ledger it kept for offline reading.
    if(!native) await clearScope(cfg.url, left?.username).catch(()=>{});
  }
  // Ask an accepted address whether it has an owner yet. Runs on the saved address at start too,
  // so a fresh install that already knows its server still lands on the right screen.
  useEffect(()=>{
    if(!cfg||token)return;
    let alive=true;
    setNeedsOwner(null);
    void emptyServer(api).then(empty=>{if(alive)setNeedsOwner(empty);});
    return()=>{alive=false;};
  },[server,token]);
  // A browser keeps its session in a cookie, so a reload lands back in the ledger instead of asking
  // for the password again. The page can ask whether it is signed in; it cannot read the cookie.
  useEffect(()=>{
    if(native||!cfg||token)return;
    let alive=true;
    void api.session().then(u=>{if(alive){epoch.current++;setWho(u);setToken(webSession);setPage('home');setHint('');}}).catch(()=>{});
    return()=>{alive=false;};
  },[server,token]);
  async function acceptServer(parsed) {
    epoch.current++;
    useServer(parsed);
    setServer(parsed.url);
    setToken(null);setWho(null);setData(null);setBusy(false);setNotice('');setPage('home');setHint('');setSavedUnlock(false);
    setQueueNow([]);setLastSync('');setEditing(null);setFlash('');
    await removeToken().catch(()=>{});
  }
  async function changeServer() {
    epoch.current++;
    await removeToken().catch(()=>{});
    await clearServer();
    cfg=null; api=null;
    setServer('');setToken(null);setWho(null);setData(null);setBusy(false);setNotice('');setPage('home');setHint('');setSavedUnlock(false);
    setQueueNow([]);setLastSync('');setEditing(null);setFlash('');
  }
  // The owner's notes. A server older than this release answers 404 here, which means "this
  // server cannot tell you yet" rather than a failed sync: the screen says so, and the ledger
  // itself keeps working exactly as it did.
  const loadNotes = useCallback(async()=>{
    if(!token||who?.role!=='owner')return;
    try{
      const res=await api.notifications(token);
      const fresh=freshSince(noteTop.current,res.items);
      noteTop.current=newestId(res.items);
      setNotes(res);
      if(fresh)setNoteFresh(fresh);
    }catch(e){
      if(e.code==='NOT_FOUND')setNotes({items:[],unread:0,unsupported:true});
    }
  },[token,who]);
  // The phone asks once a minute while the app is in front, so a member's entry shows up without
  // him pulling the list. Nothing runs while the app is closed: this is not a push notification.
  useEffect(()=>{
    noteTop.current=0;setNotes(null);setNoteFresh(null);
    if(!token||who?.role!=='owner')return undefined;
    void loadNotes();
    const id=setInterval(()=>{ if(AppState.currentState==='active') void loadNotes(); },60_000);
    return()=>clearInterval(id);
  },[token,who,loadNotes]);
  // Opening the list is what marks it read: the badge goes as he looks at it.
  async function openNotes(){
    setNoteFresh(null);
    go('notes');
    if(who?.role!=='owner'||!token)return;
    setNotes(n=>n?{...n,unread:0}:n);
    try{await api.readNotifications(token,[]);}catch{}
  }
  const refresh = useCallback(async()=>{
    if(!token)return;
    const draw=++epoch.current;
    setBusy(true);setNotice('');
    try {
      const [accounts, transactions, rules]=await Promise.all([
        api.accounts(token),
        api.transactions(token),
        // A server older than this release answers 404 here. That means "no recurring rules yet",
        // not a failed sync, so the rest of the ledger still loads.
        api.rules(token).then(r=>r.rules).catch(e=>{if(e.code==='NOT_FOUND')return null;throw e;}),
      ]);
      if(epoch.current===draw){
        const fresh={...accounts,rows:newest(transactions.rows),skipped:transactions.skipped,rules};
        const at=new Date().toISOString();
        setData(fresh);setLastSync(at);setOnline(true);
        // The cache is what lets the list and the balances open with no network next time.
        void writeCache(cacheRecord({url:cfg.url,who,data:fresh,savedAt:at}));
      }
    } catch(e) {
      if(epoch.current===draw){
        if(e.code==='AUTH_REQUIRED') void logoutWhenExpired();
        // Losing the network is not an error the person has to clear: the cached copy stays up
        // and the banner says how old it is.
        else if(failureKind(e.code)==='network') setOnline(false);
        else setNotice(e.code||'REQUEST_ERROR');
      }
    }
    finally {if(epoch.current===draw)setBusy(false);}
  },[token,who,logoutWhenExpired]);
  // Keeps one entry on the phone, with the id it will keep on the server.
  const enqueue = useCallback(async entry=>{
    const stored={...newEntry(entry),scope:`${cfg?.url||''}|${who?.username||''}`};
    if(!(await putQueued(stored))) throw new APIError('OFFLINE_SAVE');
    setQueueNow(q=>[...q.filter(x=>x.id!==stored.id),stored]);
    return stored;
  },[who]);
  const markRejected = useCallback(async(entry,code)=>{
    const next={...entry,state:'rejected',error:code||'REQUEST_ERROR'};
    await putQueued(next);
    setQueueNow(q=>q.map(x=>x.id===entry.id?next:x));
  },[]);
  // Uploads waiting entries oldest first, each with its receipt photos. A refusal keeps the
  // entry on the phone with the reason; a network failure stops the run and waits.
  const flushQueue = useCallback(async()=>{
    if(!token||!who||flushing.current)return;
    if(!waiting.current.some(e=>e.state!=='rejected'))return;
    flushing.current=true;setSyncing(true);
    try{
      if(!(await reachable())){setOnline(false);return;}
      setOnline(true);
      const pending=waiting.current.filter(e=>e.state!=='rejected')
        .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))||String(a.id).localeCompare(String(b.id)));
      for(const entry of pending){
        if(!validEntry(entry)){await markRejected(entry,'INVALID_TRANSACTION');continue;}
        try{
          await api.add(token,payloadOf(entry));
          await dropQueued(entry.id);
          setQueueNow(q=>q.filter(x=>x.id!==entry.id));
        }catch(e){
          const kind=failureKind(e.code);
          if(kind==='network'){setOnline(false);return;}
          if(kind==='auth'){void logoutWhenExpired();return;}
          if(kind==='transient'){return;}
          await markRejected(entry,e.code||'REQUEST_ERROR');
        }
      }
      await refresh();
    } finally {flushing.current=false;setSyncing(false);}
  },[token,who,refresh,markRejected,logoutWhenExpired]);
  // Open on the copy saved on the phone first, then let the sync replace it.
  useEffect(()=>{
    if(!token||!who)return;
    let alive=true;
    void (async()=>{
      const [cached,stored]=await Promise.all([readCache(cfg.url,who.username),listQueue(cfg.url,who.username)]);
      if(!alive)return;
      setQueueNow(stored);
      if(cached){setData(prev=>prev||cached.data);setLastSync(cached.savedAt||'');}
      void flushQueue();
    })();
    return()=>{alive=false;};
  },[token,who,flushQueue]);
  useEffect(()=>{ if(token) void refresh(); },[token,refresh,hasQueuedRefresh]);
  // While anything waits, keep trying: on a timer, and whenever the app comes back to the front.
  useEffect(()=>{
    if(!token)return;
    const tick=()=>{ if(AppState.currentState==='active') void flushQueue(); };
    const id=setInterval(tick,25_000);
    const sub=AppState.addEventListener('change',state=>{ if(state==='active') void flushQueue(); });
    return()=>{clearInterval(id);sub.remove();};
  },[token,flushQueue]);
  // The home-screen widget shows today's totals. Keep the copy on the phone current whenever
  // the ledger moves, and again when the language or the app colour changes.
  useEffect(()=>{ void publishWidget({rows: data ? mergeRows(data.rows, queue) : [], lang, accent}); },[data, queue, lang, accent]);
  // The widget arrives as a deep link: its body opens the app, its + asks for the entry screen.
  // The screen is opened once the ledger is in hand, so it has accounts to pick from.
  const [wantAdd,setWantAdd]=useState(false);
  useEffect(()=>{
    // The widget's deep link is an Android surface; a browser has no such link to follow.
    if(!native)return undefined;
    const open=url=>{ if(String(url||'').toLowerCase().startsWith('cashledger://')) setWantAdd(true); };
    const sub=Linking.addEventListener('url',e=>open(e.url));
    void Linking.getInitialURL().then(open).catch(()=>{});
    return()=>sub.remove();
  },[]);
  useEffect(()=>{ if(wantAdd&&token&&data){setWantAdd(false);go('add');} },[wantAdd,token,data]);
  // The phone's hardware back button has no browser equivalent; the browser's own back is the page's.
  useEffect(()=>{ if(!native)return undefined; const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(token && page!=='home'){go('home');return true;}return false;});return()=>sub.remove(); },[token,page]);
  const go = (next, options={}) => {
    setDirection(options.back ? 'back' : 'forward');
    if(next==='account'||next==='statement'||next==='reconcile') setAccount(options.account ?? null);
    setPage(next);
  };
  const back = () => go('home',{back:true});
  // One export path for every place that writes a file: the whole ledger, one account, the
  // statement's period, and the filtered entries list. Each writes exactly what is on screen.
  async function exportLedger(options={}) {
    if(exportBusy)return;
    const {account:scope=null,from='',to='',kind='',min='',max='',words='',statement=false}=options;
    setExportBusy('export');setExportNote('');
    try {
      // A plain ledger export still carries the voided entries, marked. A filtered list or a
      // statement is about the entries that count, so voided ones stay out of those.
      const narrowed=hasFilters({from,to,kind,min,max,words,account:''});
      const [accounts, transactions] = await Promise.all([api.accounts(token), api.transactions(token, !statement&&!narrowed)]);
      const filters={from,to,kind,min,max,words,account:scope||''};
      const chosen=scope?accounts.accounts.find(a=>a.name===scope):null;
      const period=statement&&chosen?statementFor({opening:chosen.opening,rows:transactions.rows,account:scope,from,to}):null;
      const wb = ledgerWorkbook({ lang, accounts: accounts.accounts, rows: transactions.rows, account: scope||null, today: todayStamp(), filters, period });
      const result = await saveWorkbook(wb);
      setExportNote(result.delivered ? 'export.done' : 'export.unavailable');
    } catch(e) { setExportNote('export.failed'); }
    finally { setExportBusy(''); }
  }
  const run = async (fn) => { try {return await fn();} catch(e) { if(e?.code==='AUTH_REQUIRED') void logoutWhenExpired(); throw e; } };
  // An owner who changes their own role is somebody else from the next request on: the session is
  // asked again so the owner-only blocks and the tabs follow what the server now says.
  const refreshWho=()=>{void api.session(token).then(u=>setWho(u)).catch(()=>{});};
  const updated=()=>setHasQueuedRefresh(x=>x+1);
  // A delete already succeeded on the server: take it off the screen and out of the copy saved on
  // the phone straight away, so a refresh that fails cannot leave it looking like it still exists.
  const forget = useCallback(remove=>{
    setData(prev=>{
      if(!prev)return prev;
      const next=remove(prev);
      void writeCache(cacheRecord({url:cfg.url,who,data:next,savedAt:lastSync||new Date().toISOString()}));
      return next;
    });
  },[who,lastSync]);
  const openPending = row => { const entry=queue.find(e=>e.id===row.id); if(entry){setEditing(entry);go('pending');} };
  const openEdit = row => { if(!row||!row.id)return; setEditingSaved({row,from:page,account}); go('edit'); };
  const openDocument = row => { if(!row||!row.id||!row.document)return; setDocRow(row); go('document'); };
  async function savePending(patch) {
    if(!editing)return;
    const next={...editing,...patch,state:'queued',error:''};
    if(!(await putQueued(next))){setFlash('offline.saveFailed');return;}
    setQueueNow(q=>q.map(x=>x.id===next.id?next:x));
    setEditing(null);setFlash('offline.savedChanges');go('home',{back:true});
    void flushQueue();
  }
  async function discardPending() {
    if(!editing)return;
    await dropQueued(editing.id);
    setQueueNow(q=>q.filter(x=>x.id!==editing.id));
    setEditing(null);go('home',{back:true});
  }
  if(boot) return <View style={s.frame}><ScrollView contentContainerStyle={s.scroll}><Brand/><Spinner color="#FFFFFF"/></ScrollView></View>;
  if(!cfg) return <AddressScreen onReady={acceptServer}/>;
  if(!token&&needsOwner===null) return <View style={s.frame}><ScrollView contentContainerStyle={s.scroll}><Brand/><Spinner color="#FFFFFF"/></ScrollView></View>;
  if(!token&&needsOwner) return <FirstOwner onCreated={info=>{setNeedsOwner(false);void signedIn(info,false);}} onChangeServer={native?changeServer:undefined}/>;
  if(!token) return <Login hint={hint} onLogin={signedIn} onUnlock={savedUnlock?restore:undefined} onChangeServer={native?changeServer:undefined}/>;

  const tabs = [
    { id:'home', label:t('tab.home') },
    { id:'add', label:t('tab.add'), hidden: who?.role==='viewer' },
    { id:'transactions', label:t('tab.transactions') },
    { id:'opening', label:t('tab.opening'), hidden: who?.role==='viewer' },
    { id:'settings', label:t('tab.settings') },
  ].filter(x=>!x.hidden);
  // Entries waiting on the phone sit beside the synced ones. The server's own numbers are
  // never rewritten here: the banner and the pending lines say what is still on its way.
  const view = data ? {...data, rows: mergeRows(data.rows, queue)} : null;
  const summary = queueSummary(queue);

  const tabButton = x => <Pressable key={x.id} accessibilityRole={wide?'link':'tab'} accessibilityState={{ selected:x.id===page }} onPress={()=>go(x.id)} style={wide?[s.navItem,x.id===page&&s.navItemActive]:[s.tab,x.id===page&&s.tabActive]}><T style={wide?[s.navText,x.id===page&&s.navTextActive]:[s.tabText,x.id===page&&s.tabTextActive]}>{x.label}</T></Pressable>;
  // On a wide screen the brand lives in the navigation column, so the top bar carries the page's
  // own name instead of repeating it.
  const panel = <>
    <View style={s.header}>{wide?<T style={s.title}>{tabs.find(x=>x.id===page)?.label||(page==='notes'?t('notes.title'):t('app.title'))}</T>:<Brand who={who?.name}/>}
      {who?.role==='owner'&&<Pressable accessibilityRole="button" accessibilityLabel={t('notes.bell')} onPress={()=>void openNotes()} style={({pressed})=>[s.bell,notes?.unread>0&&s.bellOn,pressed&&s.pressed]}>
        <T style={[s.bellText,notes?.unread>0&&s.bellTextOn]}>{notes?.unread?t('notes.bell')+' '+count(notes.unread):t('notes.bell')}</T>
      </Pressable>}
    </View>
    <PageTransition routeKey={page + ':' + (account || '') + ':' + (editing?.id || '')} direction={direction}>
    <KeyboardForm style={s.content} contentContainerStyle={[s.scroll, wide&&s.wideScroll]} refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.mint} colors={[c.mint]}/> }>
      {cfg.http&&<Notice warning text={t('app.privateNotice')}/>}
      {(!online||summary.pending>0||summary.rejected>0) && <OfflineBanner lastSync={lastSync} online={online} summary={summary} syncing={syncing} busy={busy} onRetry={()=>void flushQueue()}/>}
      {flash?<Notice warning text={t(flash)}/>:null}
      {noteFresh&&page!=='notes'&&<Pressable accessibilityRole="button" onPress={()=>void openNotes()} style={({pressed})=>[s.warning,pressed&&s.pressed]}>
        <T style={s.warnText}>{t('notes.banner',{actor:noteFresh.actor,kind:t(noteFresh.kind==='in'?'row.in':'row.out'),amount:money(noteFresh.cents),account:noteFresh.account})}</T>
        <T style={s.small}>{t('notes.open')}</T>
      </Pressable>}
      <Notice text={msg(notice)} onRetry={notice?refresh:undefined} onAddress={(notice==='OFFLINE'||notice==='TIMEOUT')?changeServer:undefined}/>
      {hint?<Notice warning text={msg(hint)}/>:null}
      {page==='pending'&&editing
        ? <PendingEdit entry={editing} accounts={view?view.accounts:[]} sources={view?view.sources:[]} outSources={view?view.outSources:[]} wide={wide} busy={syncing} onSave={savePending} onDiscard={discardPending} onBack={back}/>
        : <>
      {page==='settings' && <Settings who={who} onLogout={leave} wide={wide} api={api} token={token} run={run} onRoleChanged={refreshWho} onExport={()=>exportLedger({})} exportBusy={exportBusy} exportNote={exportNote} server={server} onChangeServer={native?changeServer:undefined} data={view} onChanged={updated} onAccountDeleted={name=>forget(prev=>{
        const accounts=prev.accounts.filter(a=>a.name!==name);
        const total=accounts.length>0&&accounts.every(a=>a.balance!==null)?accounts.reduce((n,a)=>n+a.balance,0):null;
        return {...prev,accounts,total,rows:prev.rows.filter(r=>r.account!==name)};
      })}/>}
      {page==='notes' && <Notifications notes={notes} wide={wide} onBack={back}/>}
      {page!=='settings' && page!=='notes' && <>
        {!view && busy && <Spinner/>}
        {!view && !busy && !notice && <Button title={t('common.loadData')} onPress={refresh}/>}
        {view && <>
          {page==='home' && <Home data={view} role={who?.role} wide={wide} onOpen={name=>go('account',{account:name})} onAdd={()=>go('add')} onOpening={()=>go('opening')} onAll={()=>go('transactions')} onStatement={()=>go('statement')} onRecurring={()=>go('recurring')} onEdit={openPending} onEditSaved={openEdit} onDocument={openDocument}/>}
          {page==='account' && <AccountScreen name={account} data={view} role={who?.role} wide={wide} onBack={back} onAdd={()=>go('add')} onReconcile={()=>go('reconcile',{account})} onStatement={()=>go('statement',{account})} onExport={()=>exportLedger({account})} exportBusy={exportBusy} exportNote={exportNote} onEdit={openPending} onEditSaved={openEdit} onDocument={openDocument}/>}
          {page==='reconcile' && <Reconcile name={account} data={view} token={token} api={api} run={run} onBack={()=>go('account',{account,back:true})} onSaved={updated}/>}
          {page==='statement' && <Statement name={account} data={view} wide={wide} onBack={back} onExport={exportLedger} exportBusy={exportBusy} exportNote={exportNote}/>}
          {page==='recurring' && <Recurring rules={view.rules} accounts={view.accounts} sources={view.sources} outSources={view.outSources||[]} api={api} token={token} run={run} role={who?.role} onChanged={updated} onBack={back}/>}
          {page==='transactions' && <Transactions rows={view.rows} skipped={view.skipped} accounts={view.accounts} token={token} run={run} updated={updated} role={who?.role} wide={wide} onEdit={openPending} onEditSaved={openEdit} onDocument={openDocument} onExport={exportLedger} exportBusy={exportBusy} exportNote={exportNote} onDeleted={id=>forget(prev=>({...prev,rows:prev.rows.filter(r=>r.id!==id)}))}/>}
          {page==='opening' && <Opening accounts={view.accounts} token={token} run={run} updated={updated} wide={wide}/>}
          {page==='document' && docRow && <DocumentViewer row={docRow} api={api} token={token} onBack={back}/>}
          {page==='edit' && editingSaved && <EditEntry row={editingSaved.row} accounts={view.accounts} sources={view.sources} outSources={view.outSources||[]} token={token} api={api} run={run} online={online} wide={wide} onBack={back} onSaved={()=>{const target=editingSaved;setEditingSaved(null);setFlash('edit.saved');updated();go(target.from||'home',{back:true,account:target.account});}}/>}
          {page==='add' && <Add accounts={view.accounts} sources={view.sources} outSources={view.outSources||[]} token={token} run={run} online={online} enqueue={enqueue} done={queued=>{updated();if(queued)setFlash('offline.saved');go('home',{back:true});}} wide={wide} initialAccount={account}/>}
        </>}
      </>}
      </>}
    </KeyboardForm>
    </PageTransition>
  </>;
  // A phone keeps its bottom bar and its single column exactly as it is.
  if(!wide) return <View style={s.frame}>{panel}
    <View style={s.tabs} accessibilityRole="tablist"><View style={s.tabsInner}>{tabs.map(tabButton)}</View></View>
  </View>;
  // A wide window gets the desktop shape: navigation down the leading edge, the ledger beside it.
  const nav = <View style={s.sideNav} accessibilityRole="navigation">
    <View style={s.sideBrand}><T style={s.label}>{t('app.title')}</T><T style={s.small}>{t('app.greeting',{name:who?.name||''})}</T></View>
    {tabs.map(tabButton)}
    <View style={s.sideFoot}><T style={s.label}>{who?.name||''}</T><T style={s.small}>{who?.username||''}</T></View>
  </View>;
  const main = <View style={s.workspace}>{panel}</View>;
  // Navigation first, always: the shell's direction decides which edge that is.
  return <View style={s.desktop}>{nav}{main}</View>;
}

// Says plainly that what is on screen came from the phone, and when it was last true.
function OfflineBanner({lastSync,online,summary,syncing,busy,onRetry}) {
  const {s,t,count,lang}=useTheme();
  return <View accessibilityLiveRegion="polite" style={s.warning}>
    {!online&&<T style={s.warnText}>{lastSync?t('offline.banner',{time:stamp(lastSync,lang)}):t('offline.bannerNever')}</T>}
    {!online&&<T style={s.warnText}>{t('offline.cachedNote')}</T>}
    {summary.pending>0&&<T style={s.warnText}>{syncing?t('offline.syncing'):t('offline.pending',{n:count(summary.pending)})}</T>}
    {summary.rejected>0&&<T style={s.warnText}>{t('offline.rejected',{n:count(summary.rejected)})}</T>}
    <Button variant="secondary" title={t('offline.retry')} onPress={onRetry} disabled={Boolean(busy||syncing)}/>
  </View>;
}

function PageTransition({ routeKey, direction, children }) {
  const {rtl}=useTheme();
  const [reduce,setReduce]=useState(false);
  useEffect(()=>{
    let live=true;
    AccessibilityInfo.isReduceMotionEnabled?.().then(v=>{if(live)setReduce(Boolean(v));}).catch(()=>{});
    const sub=AccessibilityInfo.addEventListener?.('reduceMotionChanged',v=>setReduce(Boolean(v)));
    return ()=>{live=false;sub?.remove?.();};
  },[]);
  const anim=useRef(new Animated.Value(1)).current;
  useEffect(()=>{
    anim.setValue(0);
    Animated.timing(anim,{toValue:1,duration:reduce?0:190,easing:Easing.out(Easing.cubic),useNativeDriver:true}).start();
  },[routeKey,reduce,anim]);
  const offset=direction==='back' ? (rtl?18:-18) : (rtl?-18:18);
  return <Animated.View style={{flex:1,opacity:anim,transform:[{translateX:anim.interpolate({inputRange:[0,1],outputRange:[offset,0]})}]}}>{children}</Animated.View>;
}

function Brand({who}) {
  const {s,t}=useTheme();
  return <View style={s.wordmark}><T style={s.over}>{who ? t('app.greeting',{name:who}) : t('app.tag')}</T><T accessibilityRole="header" style={s.title}>{t('app.title')}</T></View>;
}

function LanguageSwitch() {
  const {s,t,lang,setLang}=useTheme();
  return <View style={[s.horizontal,s.wrap]}>
    <Button title={t('settings.arabic')} variant="secondary" selected={lang==='ar'} onPress={()=>setLang('ar')}/>
    <Button title={t('settings.english')} variant="secondary" selected={lang==='en'} onPress={()=>setLang('en')}/>
  </View>;
}

function AddressScreen({onReady}) {
  const {s,t,msg}=useTheme();
  const [value,setValue]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  async function submit() {
    if(busy)return;
    setBusy(true);setError('');
    try {
      const parsed=parseAddress(value);
      await probeServer(parsed);
      await writeServer(parsed.url);
      await onReady(parsed);
    } catch(e) { setError(e?.code||'REQUEST_ERROR'); }
    finally { setBusy(false); }
  }
  return <KeyboardForm style={s.frame} contentContainerStyle={s.scroll}>
    <View style={[s.hero,{minHeight:142,justifyContent:'center'}]}><Brand/><T style={s.heroMuted}>{t('address.subtitle')}</T></View>
    <View style={s.card}>
      <Heading>{t('address.title')}</Heading>
      <T style={s.muted}>{t('address.hint')}</T>
      <Field label={t('address.label')} value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="example.com" maxLength={200} editable={!busy} onSubmitEditing={submit}/>
      <Notice text={msg(error)}/>
      <Button title={busy?t('address.checking'):t('address.check')} disabled={busy||!value.trim()} onPress={submit}/>
    </View>
    <LanguageSwitch/>
  </KeyboardForm>;
}

// The first run against an empty server: there is nobody to sign in as yet, so the person who
// installs it creates the owner account. The server refuses this the moment an owner exists.
function FirstOwner({onCreated,onChangeServer}) {
  const {s,t,msg}=useTheme();
  const [username,setUsername]=useState(''), [name,setName]=useState('');
  const [password,setPassword]=useState(''), [repeat,setRepeat]=useState('');
  const [error,setError]=useState(''), [working,setWorking]=useState(false);
  const ready=username.trim().length>=3&&name.trim().length>0&&password.length>0&&repeat.length>0&&!working;
  async function submit() {
    if(!ready)return;
    if(password!==repeat){setError('first.mismatch');return;}
    setWorking(true);setError('');
    try {
      const info=await api.firstOwner({username:username.trim(),name:name.trim(),password});
      setPassword('');setRepeat('');
      await onCreated(info);
    } catch(e) { setError(e.code||'REQUEST_ERROR'); }
    finally { setWorking(false); }
  }
  return <KeyboardForm style={s.frame} contentContainerStyle={s.scroll}>
    <View style={[s.hero,{minHeight:142,justifyContent:'center'}]}><Brand/><T style={s.heroMuted}>{t('first.subtitle')}</T></View>
    {cfg?.http&&<Notice warning text={cfg.allowed?t('app.privateNotice'):t('err.INSECURE')}/>}
    <Notice text={msg(error)}/>
    <View style={s.card}>
      <Heading>{t('first.title')}</Heading>
      <T style={s.muted}>{t('first.hint')}</T>
      <Field label={t('first.name')} value={name} onChangeText={setName} maxLength={80} editable={!working}/>
      <Field label={t('first.username')} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={32} editable={!working}/>
      <Field label={t('first.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" maxLength={128} editable={!working}/>
      <Field label={t('first.repeat')} value={repeat} onChangeText={setRepeat} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" maxLength={128} onSubmitEditing={submit} editable={!working}/>
      <Button title={working?t('first.creating'):t('first.create')} disabled={!ready} onPress={submit}/>
    </View>
    <LanguageSwitch/>
    {cfg&&<T style={s.small}>{t('login.serverAddress',{url:cfg.url})}</T>}
    <Button variant="secondary" title={t('app.changeServer')} onPress={onChangeServer}/>
  </KeyboardForm>;
}

function Login({hint,onLogin,onUnlock,onChangeServer}) {
  const {s,t,msg}=useTheme();
  const [username,setUsername]=useState(''), [password,setPassword]=useState(''), [error,setError]=useState(hint), [working,setWorking]=useState(false), [quick,setQuick]=useState(false);
  // Both builds sign in with a username and a password; only the phone adds biometrics.
  const supported=true, biometric=canUnlock();
  useEffect(()=>{if(hint)setError(hint)},[hint]);
  async function submit(unlock) {
    if(working)return;
    if(!unlock&&(!username.trim()||!password)){setError('login.emptyFields');return;}
    setWorking(true);setError('');
    try{if(unlock)await onUnlock();else{const info=await api.login(username.trim(),password);setPassword('');await onLogin(info,quick);}}
    catch(e){setError(e.code==='UNLOCK_FAILED'?'login.biometricFailed':(e.code||'REQUEST_ERROR'));}
    finally{setWorking(false);}
  }
  return <KeyboardForm style={s.frame} contentContainerStyle={s.scroll}>
    <View style={[s.hero,{minHeight:142,justifyContent:'center'}]}><Brand/><T style={s.heroMuted}>{t('login.subtitle')}</T></View>
    {cfg?.http&&supported&&<Notice warning text={cfg.allowed?t('app.privateNotice'):t('err.INSECURE')}/>}
    {!cfg&&<Notice text={t('login.badServer')}/>}
    {!supported&&<Notice text={t('login.phoneOnly')}/>}
    <Notice text={msg(error)}/>
    {cfg&&supported&&<View style={s.card}><Heading>{t('login.title')}</Heading>
      {onUnlock&&<Button title={t('login.biometricOpen')} variant="secondary" disabled={working} onPress={()=>submit(true)}/>}
      <Field label={t('login.username')} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} textContentType="username" maxLength={32} editable={!working}/>
      <Field label={t('login.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" maxLength={256} onSubmitEditing={()=>submit(false)} editable={!working}/>
      {biometric&&<Button title={quick?t('login.biometricOn'):t('login.biometricEnable')} variant="secondary" selected={quick} disabled={working} onPress={()=>setQuick(!quick)}/>}
      <Button title={working?t('login.entering'):t('login.enter')} disabled={working||!username.trim()||!password||!cfg.allowed} onPress={()=>submit(false)}/>
    </View>}
    <LanguageSwitch/>
    {cfg&&<T style={s.small}>{t('login.serverAddress',{url:cfg.url})}</T>}
    {onChangeServer&&<Button variant="secondary" title={t('app.changeServer')} onPress={onChangeServer}/>}
  </KeyboardForm>;
}

function Row({row, wide, onVoid, onReceipt, onEdit, onEditSaved, onDelete, onDocument}){
  const {s,t,money,count,msg}=useTheme();
  const pending=Boolean(row.pending);
  const actions=Boolean((pending&&onEdit)||(!pending&&onEditSaved)||(!pending&&onVoid)||(!pending&&row.receipts>0&&onReceipt)||(!pending&&row.document&&onDocument)||(!pending&&onDelete));
  return <View style={[s.listRow,wide&&s.listRowWide]}>
    <View style={wide?s.rowHead:[s.horizontal,s.spread]}><T style={s.badge}>{row.kind==='in'?t('row.in'):t('row.out')}</T><T style={[s.amount,row.kind==='in'?s.in:s.out]}>{row.kind==='in'?'+':'−'} {money(row.cents)}</T></View>
    <View style={wide?s.rowFacts:s.rowFactsStack}>
    {pending&&<T style={[s.badge,{alignSelf:'flex-start'}]}>{row.rejected?t('offline.rejectedBadge'):t('offline.badge')}</T>}
    {row.recurring&&!pending?<T style={[s.badge,{alignSelf:'flex-start'}]}>{t('row.recurring')}</T>:null}
    <T style={s.label}>{row.account}</T>
    {Boolean(row.source||row.note)&&<T style={s.muted}>{[sourceLabel(row.source,t),row.note].filter(Boolean).join(' · ')}</T>}
    <T style={s.small}>{row.date}{row.by?` · ${row.by}`:''}{row.receipts>0?` · ${t('row.receipts',{n:count(row.receipts)})}`:''}</T>
    {!pending&&row.editedBy?<T style={s.small}>{t('row.edited',{name:row.editedBy})}</T>:null}
    {!pending&&row.document?<T style={s.small}>{t('doc.attached')} · {row.document.name} · {t('doc.pages',{n:count(row.document.pages)})}</T>:null}
    {row.rejected?<T style={s.alertText}>{t('offline.rejectedWhy',{reason:msg(row.rejected)})}</T>:null}
    </View>
    {actions&&<View style={[s.horizontal,s.wrap,wide&&s.rowActions]}>
      {pending&&onEdit&&<Button title={t('offline.edit')} variant="secondary" onPress={()=>onEdit(row)}/>}
      {!pending&&onEditSaved&&<Button title={t('row.edit')} variant="secondary" onPress={()=>onEditSaved(row)}/>}
      {!pending&&row.receipts>0&&onReceipt&&<Button title={t('row.showReceipts')} variant="secondary" onPress={()=>onReceipt(row)}/>}
      {!pending&&row.document&&onDocument&&<Button title={t('doc.open')} variant="secondary" onPress={()=>onDocument(row)}/>}
      {!pending&&onVoid&&<Button title={t('row.void')} variant="danger" onPress={()=>onVoid(row)}/>}
      {!pending&&onDelete&&<Button title={t('row.delete')} variant="danger" onPress={()=>onDelete(row)}/>}
    </View>}
  </View>;
}

function Home({data,role,wide,onOpen,onAdd,onOpening,onAll,onStatement,onRecurring,onEdit,onEditSaved,onDocument}) {
  const {s,t,money,count}=useTheme();
  const canWrite=role!=='viewer';
  const waiting=data.rows.filter(r=>r.pending&&!r.rejected);
  const net=waiting.reduce((n,r)=>n+(r.kind==='in'?r.cents:-r.cents),0);
  // Rules the server does not know yet come back as null; the button says so plainly.
  const rules=data.rules;
  const running=Array.isArray(rules)?rules.filter(r=>r.active).length:0;
  const main = <>
    <View style={s.hero}><T style={s.over}>{t('home.total')}</T><T style={s.big}>{money(data.total)}</T><T style={s.heroMuted}>{data.total===null?t('home.totalPending'):t('home.totalHint')}</T>
      {waiting.length>0&&<T style={s.heroMuted}>{t('offline.pending',{n:count(waiting.length)})}</T>}
      {waiting.length>0&&data.total!==null&&<T style={s.heroMuted}>{t('offline.totalWithPending',{amount:money(data.total+net)})}</T>}
    </View>
    {canWrite&&<View style={s.horizontal}><Button style={s.fill} title={t('home.addEntry')} onPress={onAdd}/><Button style={s.fill} title={t('home.opening')} variant="secondary" onPress={onOpening}/></View>}
    {!canWrite&&<Notice warning text={t('home.readOnly')}/>}
    {data.accounts.length>0&&<View style={[s.horizontal,s.wrap]}>
      <Button title={t('home.statement')} variant="secondary" onPress={onStatement}/>
      <Button title={Array.isArray(rules)&&running?t('home.recurringCount',{n:count(running)}):t('home.recurring')} variant="secondary" onPress={onRecurring}/>
    </View>}
    {data.accounts.length===0&&<Notice warning text={t('accounts.empty')}/>}
    <Heading>{t('home.accounts')}</Heading>
    <View style={s.grid}>{data.accounts.map((a,i)=><Pressable key={a.name||i} accessibilityRole="button" accessibilityLabel={a.name} onPress={()=>a.name&&onOpen(a.name)} style={({pressed})=>[s.card,s.account,wide&&s.accountWide,pressed&&s.pressed]}>
      <T style={s.muted}>{a.name}</T>
      <T style={[s.label,a.balance!=null&&a.balance<0?s.out:s.in]}>{money(a.balance)}</T>
      <T style={s.small}>{t('account.open')}</T>
    </Pressable>)}</View>
    <MonthlyChart rows={data.rows}/>
  </>;
  // What moved sits beside the numbers on a wide screen, and under them on a phone.
  const side = <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('home.latest')}</Heading><Button title={t('home.all')} variant="secondary" onPress={onAll}/></View>
    {data.rows.length ? data.rows.slice(0,wide?12:4).map((row,i)=><Row key={row.id||i} row={row} wide={wide} onEdit={onEdit} onEditSaved={canWrite?onEditSaved:undefined} onDocument={onDocument}/>) : <View style={s.card}><T style={s.muted}>{t('home.empty')}</T></View>}
  </>;
  if(!wide) return <>{main}{side}</>;
  return <View style={s.homeGrid}><View style={s.homeMain}>{main}</View><View style={s.homeSide}>{side}</View></View>;
}

function AccountScreen({name,data,role,wide,onBack,onAdd,onReconcile,onStatement,onExport,exportBusy,exportNote,onEdit,onEditSaved,onDocument}) {
  const {s,t,money,count}=useTheme();
  const account=data.accounts.find(a=>a.name===name);
  const all=data.rows.filter(r=>r.account===name);
  // The totals and the balance stay the server's numbers; entries still on the phone are listed
  // beside them and their effect is stated separately.
  const rows=all.filter(r=>!r.pending);
  const waiting=all.filter(r=>r.pending&&!r.rejected);
  const net=waiting.reduce((n,r)=>n+(r.kind==='in'?r.cents:-r.cents),0);
  const incoming=rows.filter(r=>r.kind==='in').reduce((n,r)=>n+r.cents,0);
  const outgoing=rows.filter(r=>r.kind==='out').reduce((n,r)=>n+r.cents,0);
  const canWrite=role!=='viewer';
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('account.title')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <View style={s.hero}><T style={s.over}>{name}</T><T style={s.big}>{money(account?account.balance:null)}</T><T style={s.heroMuted}>{t('account.current')}</T>
      {waiting.length>0&&<T style={s.heroMuted}>{t('offline.pendingNet',{amount:money(net)})}</T>}
    </View>
    <View style={s.grid}>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('account.opening')}</T><T style={s.label}>{money(account?account.opening:null)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('account.in')}</T><T style={[s.label,s.in]}>{money(incoming)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('account.out')}</T><T style={[s.label,s.out]}>{money(outgoing)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('account.count')}</T><T style={s.label}>{count(rows.length)}</T></View>
    </View>
    <View style={[s.horizontal,s.wrap]}>
      {canWrite&&<Button title={t('account.add')} onPress={onAdd}/>}
      {canWrite&&<Button title={t('reconcile.action')} variant="secondary" onPress={onReconcile}/>}
      <Button title={t('statement.open')} variant="secondary" onPress={onStatement}/>
      <Button title={exportBusy?t('export.busy'):t('export.button')} variant="secondary" disabled={Boolean(exportBusy)} onPress={onExport}/>
    </View>
    {exportNote?<Notice warning text={t(exportNote)}/>:null}
    <Heading>{t('account.entries')}</Heading>
    {all.length ? all.map((r,i)=><Row key={r.id||i} row={r} wide={wide} onEdit={onEdit} onEditSaved={canWrite?onEditSaved:undefined} onDocument={onDocument}/>) : <View style={s.card}><T style={s.muted}>{t('account.empty')}</T></View>}
  </>;
}

// Reconciling an account to the balance the person can see. The screen asks the server for the
// account's balance when it opens, so the gap it shows is the gap that will be recorded, and what
// it writes is an ordinary entry in the account's own list rather than a quiet change to a number.
function Reconcile({name,data,token,api,run,onBack,onSaved}) {
  const {s,t,msg,money}=useTheme();
  const known=data.accounts.find(a=>a.name===name)||null;
  const [balance,setBalance]=useState(known?known.balance:null), [loading,setLoading]=useState(true);
  const [amount,setAmount]=useState(''), [note,setNote]=useState('');
  const [error,setError]=useState(''), [busy,setBusy]=useState(false), [done,setDone]=useState(null);
  useEffect(()=>{
    let live=true;
    void (async()=>{
      try{
        const fresh=await run(()=>api.accounts(token));
        if(!live)return;
        const found=fresh.accounts.find(a=>a.name===name);
        setBalance(found?found.balance:null);
      }catch(e){ if(live)setError(e?.code||'REQUEST_ERROR'); }
      finally{ if(live)setLoading(false); }
    })();
    return()=>{live=false;};
  },[]);
  const target=parseCents(amount);
  const difference=target===null||balance===null?null:target-balance;
  async function save(){
    if(busy||done||target===null||balance===null)return;
    setBusy(true);setError('');
    try{
      // The id is made here so a second tap on a slow network cannot record the same gap twice.
      const out=await run(()=>api.reconcile(token,name,{amount:target/100,note:note.trim(),id:randomUUID()}));
      setBalance(out.balance);
      setDone(out);
      onSaved();
    }catch(e){ setError(e?.code||'REQUEST_ERROR'); }
    finally{ setBusy(false); }
  }
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('reconcile.title')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <T style={s.muted}>{t('reconcile.hint')}</T>
    <View style={s.hero}><T style={s.over}>{name}</T><T style={s.big}>{money(balance)}</T><T style={s.heroMuted}>{t('reconcile.ledgerBalance')}</T></View>
    <Notice text={msg(error)}/>
    {!loading&&balance===null?<Notice warning text={t('reconcile.noOpening')}/>:null}
    {done?<>
      <Notice text={done.changed?t('reconcile.done',{amount:money(Math.abs(done.difference)),balance:money(done.balance)}):t('reconcile.doneMatch')}/>
      <Button title={t('common.back')} onPress={onBack}/>
    </>:<View style={s.card}>
      <Field label={t('reconcile.real',{unit:t('money.unit')})} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!busy&&!loading&&balance!==null}/>
      <T style={s.label}>{t('reconcile.difference')}: {difference===null?'—':money(difference)}</T>
      {difference===0?<T style={s.small}>{t('reconcile.match')}</T>:null}
      {difference!==null&&difference>0?<T style={[s.small,s.in]}>{t('reconcile.gain',{amount:money(difference)})}</T>:null}
      {difference!==null&&difference<0?<T style={[s.small,s.out]}>{t('reconcile.loss',{amount:money(-difference)})}</T>:null}
      <Field label={t('reconcile.note')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!busy}/>
      <Button title={busy?t('reconcile.saving'):t('reconcile.save')} disabled={busy||loading||balance===null||target===null} onPress={save}/>
      {loading?<T style={s.small}>{t('common.loading')}</T>:null}
    </View>}
  </>;
}

function Transactions({rows,skipped,accounts,token,run,updated,role,wide,onEdit,onEditSaved,onDeleted,onExport,exportBusy,exportNote,onDocument}) {
  const {s,t,msg,money,count:num}=useTheme();
  const [choice,setChoice]=useState(null), [image,setImage]=useState(null), [ix,setIx]=useState(0), [error,setError]=useState(''), [busy,setBusy]=useState(false), [count,setCount]=useState(30), [imageError,setImageError]=useState(false);
  const [removing,setRemoving]=useState(null), [removeError,setRemoveError]=useState(''), [removeBusy,setRemoveBusy]=useState(false);
  // What he narrowed the list to. The same filters decide what the export writes, so the file
  // always matches the rows on screen.
  const [filters,setFilters]=useState(emptyFilters()), [showFilters,setShowFilters]=useState(false);
  const shown=filterRows(rows,filters);
  const totals=filterTotals(shown);
  const active=hasFilters(filters);
  const edit=(field,value)=>setFilters(f=>({...f,[field]:value}));
  async function confirm(){
    if(!choice||busy)return;
    setBusy(true);setError('');
    try{await run(()=>api.void(token,choice.id));setChoice(null);updated();}
    catch(e){setError(e.code||'REQUEST_ERROR');}
    finally{setBusy(false);}
  }
  // A real delete, not a void: the entry and its receipts leave the ledger for good.
  async function confirmRemove(){
    if(!removing||removeBusy)return;
    setRemoveBusy(true);setRemoveError('');
    try{await run(()=>api.remove(token,removing.id));setRemoving(null);onDeleted(removing.id);updated();}
    catch(e){setRemoveError(e.code||'REQUEST_ERROR');}
    finally{setRemoveBusy(false);}
  }
  return <>
    <Heading>{t('tx.title')}</Heading>
    {Boolean(skipped)&&<Notice warning text={t('tx.skipped',{n:skipped})}/>}
    <View style={s.card}>
      <Field label={t('filters.words')} value={filters.words} onChangeText={v=>edit('words',v)} placeholder={t('filters.wordsHint')} autoCapitalize="none" autoCorrect={false} maxLength={100}/>
      <View style={[s.horizontal,s.wrap]}>
        <Button variant="secondary" selected={showFilters||active} title={showFilters?t('filters.hide'):t('filters.show')} onPress={()=>setShowFilters(!showFilters)}/>
        {active?<Button variant="secondary" title={t('filters.clear')} onPress={()=>setFilters(emptyFilters())}/>:null}
      </View>
      {showFilters?<>
        <View style={[s.horizontal,s.wrap]}>
          <View style={s.column}><Field label={t('filters.from')} value={filters.from} onChangeText={v=>edit('from',latin(v))} maxLength={10} autoCorrect={false} placeholder="2026-12-01"/></View>
          <View style={s.column}><Field label={t('filters.to')} value={filters.to} onChangeText={v=>edit('to',latin(v))} maxLength={10} autoCorrect={false} placeholder="2026-12-31"/></View>
        </View>
        <Picks title={t('filters.account')} value={filters.account} options={[{id:'',name:t('filters.all')},...(accounts||[]).filter(a=>a.name).map(a=>({id:a.name,name:a.name}))]} onSelect={x=>edit('account',x)}/>
        <Picks title={t('filters.kind')} value={filters.kind} options={[{id:'',name:t('filters.all')},{id:'in',name:t('row.in')},{id:'out',name:t('row.out')}]} onSelect={x=>edit('kind',x)}/>
        <View style={[s.horizontal,s.wrap]}>
          <View style={s.column}><Field label={t('filters.min',{unit:t('money.unit')})} value={filters.min} onChangeText={v=>edit('min',v)} keyboardType="decimal-pad" placeholder="0.00"/></View>
          <View style={s.column}><Field label={t('filters.max',{unit:t('money.unit')})} value={filters.max} onChangeText={v=>edit('max',v)} keyboardType="decimal-pad" placeholder="0.00"/></View>
        </View>
      </>:null}
      {active?<T style={s.muted}>{t('filters.summary',{n:num(totals.count),inC:money(totals.inCents),outC:money(totals.outCents)})}</T>:null}
      <Button title={exportBusy?t('export.busy'):t('export.filtered')} variant="secondary" disabled={Boolean(exportBusy)||!shown.length} onPress={()=>onExport(filters)}/>
      {exportNote?<Notice warning text={t(exportNote)}/>:null}
    </View>
    {!rows.length&&!active?<View style={s.card}><T style={s.muted}>{t('home.empty')}</T></View>:null}
    {active&&!shown.length?<View style={s.card}><T style={s.muted}>{t('filters.none')}</T></View>:null}
    {shown.slice(0,count).map((r,i)=><Row key={r.id||i} row={r} wide={wide} onEdit={onEdit} onEditSaved={role!=='viewer'?onEditSaved:undefined} onDocument={onDocument} onVoid={role==='owner'&&r.id&&!r.pending ? x=>{setError('');setChoice(x);} : undefined} onDelete={role==='owner'&&r.id&&!r.pending ? x=>{setRemoveError('');setRemoving(x);} : undefined} onReceipt={r.pending?undefined:x=>{setIx(0);setImageError(false);setImage(x);}}/>)}
    {shown.length>count&&<Button title={t('tx.more')} variant="secondary" onPress={()=>setCount(count+30)}/>}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={()=>!busy&&setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('tx.voidTitle')}</Heading>
      {choice&&<T>{t('tx.voidAsk',{kind:choice.kind==='in'?t('row.in'):t('row.out'),amount:money(choice.cents),account:choice.account,date:choice.date})}</T>}
      <T style={s.muted}>{t('tx.voidHint')}</T>
      <Notice text={msg(error)}/><View style={s.horizontal}><Button style={s.fill} variant="danger" title={busy?t('tx.voiding'):t('tx.confirmVoid')} disabled={busy} onPress={confirm}/><Button style={s.fill} variant="secondary" title={t('common.back')} disabled={busy} onPress={()=>setChoice(null)}/></View>
    </View></View></Modal>
    <Modal transparent animationType="fade" visible={Boolean(removing)} onRequestClose={()=>!removeBusy&&setRemoving(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('row.delete')}</Heading>
      {removing&&<T>{t('row.deleteAsk',{kind:removing.kind==='in'?t('row.in'):t('row.out'),amount:money(removing.cents),account:removing.account,date:removing.date})}</T>}
      <T style={s.muted}>{t('row.deleteHint')}</T>
      <Notice text={msg(removeError)}/><View style={s.horizontal}><Button style={s.fill} variant="danger" title={removeBusy?t('row.deleting'):t('row.deleteConfirm')} disabled={removeBusy} onPress={confirmRemove}/><Button style={s.fill} variant="secondary" title={t('common.back')} disabled={removeBusy} onPress={()=>setRemoving(null)}/></View>
    </View></View></Modal>
    <Modal transparent animationType="fade" visible={Boolean(image)} onRequestClose={()=>setImage(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('tx.receiptTitle')}</Heading>
      {image&&<>{imageError ? <Notice text={t('tx.receiptFailed')}/> : <Image accessibilityLabel={t('tx.receiptImage')} style={s.receipt} resizeMode="contain" onError={()=>setImageError(true)} source={{uri:api.receiptURL(image.id,ix),headers:imageHeaders(token),cache:'reload'}}/>}
        <Picks title={t('tx.receiptsLabel')} value={ix} options={Array.from({length:image.receipts},(_,i)=>({id:i,name:String(i+1)}))} onSelect={i=>{setImageError(false);setIx(i);}}/>
      </>}
      <Button title={t('common.close')} variant="secondary" onPress={()=>setImage(null)}/>
    </View></View></Modal>
  </>;
}

// A statement for one account and one period: the balance it started with, the entries inside it
// oldest first with the balance after each one, and the balance it ended with. It reads the same
// accounts and entries as the rest of the app, which is why it opens with no network too.
function Statement({name,data,wide,onBack,onExport,exportBusy,exportNote}) {
  const {s,t,money,count,lang}=useTheme();
  const today=cairoDate();
  const accounts=data.accounts.filter(a=>a.name);
  const [account,setAccount]=useState(name||(accounts[0]?accounts[0].name:''));
  const [from,setFrom]=useState(()=>monthStart(today)), [to,setTo]=useState(today);
  const chosen=accounts.find(a=>a.name===account);
  const result=statementFor({opening:chosen?chosen.opening:null,rows:data.rows,account,from,to});
  const badRange=Boolean(from&&to&&from>to);
  const waiting=data.rows.filter(r=>r.pending&&!r.rejected&&r.account===account&&(!from||r.date>=from)&&(!to||r.date<=to)).length;
  // The period in words, so the line reads the same way in Arabic and English.
  const span=from&&to?t('statement.span',{from,to}):from?t('statement.fromOnly',{from}):to?t('statement.toOnly',{to}):'';
  const subtitle=span?t('statement.closingLabel')+' · '+span:t('statement.closingLabel');
  const pick=range=>{setFrom(range.from);setTo(range.to);};
  // The same statement as a PDF, printed on the phone and handed to the share sheet, which is how
  // it reaches WhatsApp. It needs no network: the page is built from what is already on screen.
  const [pdfBusy,setPdfBusy]=useState(''), [pdfNote,setPdfNote]=useState('');
  async function sharePdf(){
    if(pdfBusy||!account||badRange)return;
    setPdfBusy('pdf');setPdfNote('');
    try{
      const html=statementHtml({lang,account,from,to,result,pending:waiting,today:todayStamp()});
      const out=await shareStatementPdf({html,filename:statementFilename({account,from,to,today:todayStamp(),lang})});
      setPdfNote(out.delivered?'pdf.done':'pdf.unavailable');
    }catch(e){setPdfNote('pdf.failed');}
    finally{setPdfBusy('');}
  }
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('statement.title')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <T style={s.muted}>{t('statement.hint')}</T>
    {!accounts.length?<Notice warning text={t('accounts.empty')}/>:null}
    {accounts.length?<View style={s.card}>
      <Picks title={t('statement.account')} value={account} options={accounts.map(a=>({id:a.name,name:a.name}))} onSelect={setAccount}/>
      <View style={[s.horizontal,s.wrap]}>
        <View style={s.column}><Field label={t('statement.from')} value={from} onChangeText={v=>setFrom(latin(v))} maxLength={10} autoCorrect={false} placeholder="2026-12-01"/></View>
        <View style={s.column}><Field label={t('statement.to')} value={to} onChangeText={v=>setTo(latin(v))} maxLength={10} autoCorrect={false} placeholder="2026-12-31"/></View>
      </View>
      <T style={s.small}>{t('statement.dateFormat')}</T>
      <View style={[s.horizontal,s.wrap]}>
        <Button variant="secondary" title={t('statement.thisMonth')} onPress={()=>pick({from:monthStart(today),to:today})}/>
        <Button variant="secondary" title={t('statement.lastMonth')} onPress={()=>pick(previousMonth(today))}/>
        <Button variant="secondary" title={t('statement.thisYear')} onPress={()=>pick({from:yearStart(today),to:today})}/>
        <Button variant="secondary" title={t('statement.everything')} onPress={()=>pick({from:'',to:''})}/>
      </View>
    </View>:null}
    {badRange?<Notice text={t('statement.badRange')}/>:null}
    {chosen&&chosen.opening==null?<Notice warning text={t('statement.openingMissing')}/>:null}
    {waiting>0?<Notice warning text={t('statement.pending',{n:count(waiting)})}/>:null}
    <View style={s.hero}><T style={s.over}>{account||'—'}</T><T style={s.big}>{money(result.closing)}</T><T style={s.heroMuted}>{subtitle}</T></View>
    <View style={s.grid}>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('statement.openingLabel')}</T><T style={s.label}>{money(result.opening)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('statement.in')}</T><T style={[s.label,s.in]}>{money(result.inCents)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('statement.out')}</T><T style={[s.label,s.out]}>{money(result.outCents)}</T></View>
      <View style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{t('statement.count')}</T><T style={s.label}>{count(result.count)}</T></View>
    </View>
    <View style={[s.horizontal,s.wrap]}>
      <Button title={exportBusy?t('export.busy'):t('statement.export')} variant="secondary" disabled={Boolean(exportBusy)||!account||badRange} onPress={()=>onExport({account,from,to,statement:true})}/>
      <Button title={pdfBusy?t('pdf.busy'):t('statement.pdf')} variant="secondary" disabled={Boolean(pdfBusy)||!account||badRange} onPress={sharePdf}/>
    </View>
    {exportNote?<Notice warning text={t(exportNote)}/>:null}
    {pdfNote?<Notice warning text={t(pdfNote)}/>:null}
    <Heading>{t('statement.movements')}</Heading>
    {result.beforeCount>0?<T style={s.small}>{t('statement.before',{n:count(result.beforeCount)})}</T>:null}
    {result.movements.length?result.movements.map((row,i)=><StatementRow key={row.id||i} row={row} money={money}/>):<View style={s.card}><T style={s.muted}>{t('statement.empty')}</T></View>}
  </>;
}

// One line of the statement: the entry, and the balance the account stood at after it.
function StatementRow({row,money}) {
  const {s,t}=useTheme();
  return <View style={s.listRow}>
    <View style={[s.horizontal,s.spread]}><T style={s.badge}>{row.kind==='in'?t('row.in'):t('row.out')}</T><T style={[s.amount,row.kind==='in'?s.in:s.out]}>{row.kind==='in'?'+':'−'} {money(row.cents)}</T></View>
    {Boolean(row.source||row.note)&&<T style={s.muted}>{[sourceLabel(row.source,t),row.note].filter(Boolean).join(' · ')}</T>}
    <View style={[s.horizontal,s.spread]}><T style={s.small}>{row.date}{row.by?` · ${row.by}`:''}{row.recurring?` · ${t('row.recurring')}`:''}</T><T style={s.small}>{t('statement.running')}: {money(row.running)}</T></View>
  </View>;
}

function Opening({accounts,token,run,updated,wide}) {
  const {s,t,msg}=useTheme();
  const [values,setValues]=useState({}), [saved,setSaved]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState('');
  async function save(a) {
    const raw=values[a.name]??(a.opening==null?'':String(a.opening/100));
    const cents=parseCents(raw);
    if(cents===null){setSaved('');setError('opening.badAmount');return;}
    setSaved('');setError('');setBusy(a.name);
    try{await run(()=>api.opening(token,a.name,cents));setSaved(a.name);updated();}
    catch(e){setError(e.code||'REQUEST_ERROR');}
    finally{setBusy('');}
  }
  return <><Heading>{t('opening.title')}</Heading><T style={s.muted}>{t('opening.hint')}</T><Notice text={msg(error)}/>{saved?<Notice warning text={t('opening.saved',{account:saved})}/>:null}
    <View style={wide?s.grid:undefined}>
    {accounts.filter(a=>a.name).map(a=><View key={a.name} style={[s.card,wide&&s.account]}><Field label={a.name} value={values[a.name]??(a.opening==null?'':String(a.opening/100))} keyboardType="decimal-pad" placeholder="0.00" onChangeText={v=>setValues(x=>({...x,[a.name]:v}))}/><Button title={busy===a.name?t('opening.saving'):t('opening.save')} disabled={Boolean(busy)} onPress={()=>save(a)}/></View>)}
    </View>
  </>;
}

function Add({accounts,sources,outSources,token,run,done,wide,initialAccount,online,enqueue}) {
  const {s,t,msg}=useTheme();
  const [kind,setKind]=useState('in'), [account,setAccount]=useState(initialAccount||''), [source,setSource]=useState(''), [amount,setAmount]=useState(''), [date,setDate]=useState(()=>cairoDate()), [note,setNote]=useState('');
  const [photos,setPhotos]=useState([]), [error,setError]=useState(''), [busy,setBusy]=useState(false), [addingPhoto,setAddingPhoto]=useState(false);
  // A PDF travels with the entry only while the server is reachable: the queue on the phone holds
  // photos, and a ten megabyte file does not belong in it.
  const [doc,setDoc]=useState(null), [addingDoc,setAddingDoc]=useState(false);
  const pending=useRef(null);
  const blocked=busy||addingPhoto||addingDoc;
  const chooseDoc=async()=>{
    if(blocked||doc)return;
    if(!online){setError('doc.offline');return;}
    setError('');setAddingDoc(true);
    try{
      const out=await pickDocument();
      if(out.error){setError(out.error);return;}
      if(out.document)setDoc(out.document);
    }catch{setError('doc.pickFailed');}
    finally{setAddingDoc(false);}
  };
  const pick=async camera=>{
    if(photos.length>=4 || blocked) return;
    setError('');setAddingPhoto(true);
    try {
      const out=await pickReceipt(camera);
      if(out.error){setError(out.error);return;}
      if(out.photo)setPhotos(xs=>[...xs,out.photo]);
    } catch(e){setError('add.photoFailed');}
    finally{setAddingPhoto(false);}
  };
  async function submit(){
    if(blocked)return;
    const cents=parseCents(amount), day=latin(date).trim();
    if(!cents||!account||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>cairoDate()||(kind==='in'&&!source)||(kind==='out'&&!note.trim()&&!source)){setError('add.invalid');return;}
    const fingerprint=JSON.stringify([kind,account,source,cents,day,note,photos.map(p=>p.id)]);
    if(pending.current && pending.current.fingerprint!==fingerprint && pending.current.uncertain){setError('add.uncertain');return;}
    if(pending.current?.fingerprint!==fingerprint){pending.current={fingerprint,id:randomUUID()};}
    // The id is made here and never changes: a retry, or an upload after the network returns,
    // carries the same one, so the server can tell a repeat from a second entry.
    const entry={id:pending.current.id,date:day,kind,cents,account,source,note,images:kind==='out'?photos.map(p=>p.base64):[]};
    const keep=async()=>{
      try{await enqueue(entry);pending.current=null;done(true);}
      catch{setError('offline.saveFailed');}
    };
    setBusy(true);setError('');
    try{
      if(!online){await keep();return;}
      await run(()=>api.add(token,entry));
      // The entry exists now; the file is attached to it. A file that fails leaves the entry
      // recorded and says so, instead of losing the numbers that were already typed.
      if(doc){
        try{await run(()=>api.attachDocument(token,entry.id,{name:doc.name,data:doc.base64}));}
        catch(attachError){pending.current=null;setError('doc.attachFailed');done(false);return;}
      }
      pending.current=null;done(false);
    }catch(e){
      if(failureKind(e.code)==='network'){await keep();return;}
      pending.current.uncertain=pending.current.uncertain||e.code==='INTERNAL_ERROR';
      setError(e.code||'REQUEST_ERROR');
    }finally{setBusy(false);}
  }
  const changeKind = k=>{if(k===kind)return;setKind(k);setSource('');if(k==='in')setPhotos([]);};
  return <><Heading>{t('add.title')}</Heading><Notice text={msg(error)}/><View style={s.card}>
    <Picks title={t('add.kind')} options={[{id:'in',name:t('add.inKind')},{id:'out',name:t('add.outKind')}]} value={kind} onSelect={k=>!blocked&&changeKind(k)}/>
    <Field label={t('add.amount',{unit:t('money.unit')})} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!blocked}/>
    <Field label={t('add.date')} value={date} onChangeText={v=>setDate(latin(v))} maxLength={10} autoCorrect={false} editable={!blocked}/>
    <Picks title={kind==='in'?t('add.accountTo'):t('add.accountFrom')} options={accounts.filter(a=>a.name).map(a=>({id:a.name,name:a.name}))} value={account} onSelect={x=>!blocked&&setAccount(x)}/>
    {kind==='in'&&<Picks title={t('add.source')} options={sources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(x)}/>}
    {kind==='out'&&outSources.length>0&&<><Picks title={t('add.reason')} options={outSources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(source===x?'':x)}/><T style={s.small}>{t('add.reasonHint')}</T></>}
    <Field label={kind==='out'&&!source?t('add.noteRequired'):t('add.noteOptional')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!blocked}/>
    {kind==='out'&&<><Heading>{t('add.receipts')}</Heading><T style={s.muted}>{t('add.receiptsHint')}</T>
      <View style={[s.horizontal,s.wrap]}><Button title={t('add.camera')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(true)}/><Button title={t('add.library')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(false)}/></View>
      {photos.length>0&&<View style={[s.horizontal,s.wrap]}>{photos.map((p,i)=><View key={p.id} style={s.field}><Image accessibilityLabel={t('add.receiptAlt',{n:i+1})} source={{uri:p.uri}} style={s.preview}/><Button title={t('add.delete')} variant="secondary" disabled={blocked} onPress={()=>setPhotos(xs=>xs.filter(x=>x.id!==p.id))}/></View>)}</View>}
    </>}
    {kind==='out'&&<><Heading>{t('doc.attach')}</Heading><T style={s.muted}>{t('doc.hint')}</T>
      <View style={[s.horizontal,s.wrap]}>
        <Button title={doc?t('doc.replace'):t('doc.attach')} variant="secondary" disabled={blocked} onPress={()=>{setDoc(null);void chooseDoc();}}/>
        {doc?<Button title={t('doc.remove')} variant="secondary" disabled={blocked} onPress={()=>setDoc(null)}/>:null}
      </View>
      {doc?<T style={s.small}>{t('doc.chosen',{name:doc.name})}</T>:null}
    </>}
    <Button title={busy?t('add.saving'):(online?t('add.save'):t('offline.saveLocal'))} disabled={blocked} onPress={submit}/>
    {!online&&<T style={s.small}>{t('offline.addHint')}</T>}
  </View></>;
}

// One entry that is still on the phone: shown with the reason the server gave, kept editable
// and uploadable again, or removable if it was a mistake.
function PendingEdit({entry,accounts,sources,outSources,wide,busy,onSave,onDiscard,onBack}) {
  const {s,t,msg,lang}=useTheme();
  const [kind,setKind]=useState(entry.kind), [account,setAccount]=useState(entry.account), [source,setSource]=useState(entry.source||'');
  const [amount,setAmount]=useState(String(entry.cents/100)), [date,setDate]=useState(entry.date), [note,setNote]=useState(entry.note||'');
  const [photos,setPhotos]=useState((entry.images||[]).map((b,i)=>({id:'kept'+i,base64:b})));
  const [error,setError]=useState(''), [asking,setAsking]=useState(false), [addingPhoto,setAddingPhoto]=useState(false);
  const blocked=busy||addingPhoto;
  const pick=async camera=>{
    if(photos.length>=4||blocked)return;
    setError('');setAddingPhoto(true);
    try{
      const out=await pickReceipt(camera);
      if(out.error){setError(out.error);return;}
      if(out.photo)setPhotos(xs=>[...xs,out.photo]);
    }catch(e){setError('add.photoFailed');}
    finally{setAddingPhoto(false);}
  };
  function save(){
    const cents=parseCents(amount), day=latin(date).trim();
    if(!cents||!account||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>cairoDate()||(kind==='in'&&!source)||(kind==='out'&&!note.trim()&&!source)){setError('add.invalid');return;}
    onSave({kind,account,source,cents,date:day,note,images:kind==='out'?photos.map(p=>p.base64):[]});
  }
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('offline.editTitle')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <Notice warning text={t('offline.editHint')}/>
    {entry.state==='rejected'&&entry.error?<Notice text={t('offline.rejectedWhy',{reason:msg(entry.error)})}/>:null}
    <Notice text={msg(error)}/>
    <View style={s.card}>
      <Picks title={t('add.kind')} options={[{id:'in',name:t('add.inKind')},{id:'out',name:t('add.outKind')}]} value={kind} onSelect={k=>{if(blocked||k===kind)return;setKind(k);setSource('');}}/>
      <Field label={t('add.amount',{unit:t('money.unit')})} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!blocked}/>
      <Field label={t('add.date')} value={date} onChangeText={v=>setDate(latin(v))} maxLength={10} autoCorrect={false} editable={!blocked}/>
      <Picks title={kind==='in'?t('add.accountTo'):t('add.accountFrom')} options={accounts.filter(a=>a.name).map(a=>({id:a.name,name:a.name}))} value={account} onSelect={x=>!blocked&&setAccount(x)}/>
      {kind==='in'&&<Picks title={t('add.source')} options={sources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(x)}/>}
      {kind==='out'&&outSources.length>0&&<><Picks title={t('add.reason')} options={outSources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(source===x?'':x)}/><T style={s.small}>{t('add.reasonHint')}</T></>}
      <Field label={kind==='out'&&!source?t('add.noteRequired'):t('add.noteOptional')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!blocked}/>
      {kind==='out'&&<><Heading>{t('add.receipts')}</Heading><T style={s.muted}>{t('offline.receiptsLocal')}</T>
        <View style={[s.horizontal,s.wrap]}><Button title={t('add.camera')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(true)}/><Button title={t('add.library')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(false)}/></View>
        {photos.length>0&&<View style={[s.horizontal,s.wrap]}>{photos.map((p,i)=><View key={p.id} style={s.field}><Image accessibilityLabel={t('add.receiptAlt',{n:i+1})} source={{uri:p.uri||('data:image/jpeg;base64,'+p.base64)}} style={s.preview}/><Button title={t('add.delete')} variant="secondary" disabled={blocked} onPress={()=>setPhotos(xs=>xs.filter(x=>x.id!==p.id))}/></View>)}</View>}
      </>}
      <T style={s.small}>{t('offline.queuedOn',{time:stamp(entry.createdAt,lang)})}</T>
      <Button title={busy?t('offline.syncing'):t('offline.saveChanges')} disabled={blocked} onPress={save}/>
      <Button title={t('offline.discard')} variant="danger" disabled={blocked} onPress={()=>setAsking(true)}/>
    </View>
    <Modal transparent animationType="fade" visible={asking} onRequestClose={()=>setAsking(false)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('offline.discard')}</Heading><T>{t('offline.discardAsk')}</T>
      <View style={s.horizontal}><Button style={s.fill} variant="danger" title={t('offline.discardConfirm')} onPress={()=>{setAsking(false);onDiscard();}}/><Button style={s.fill} variant="secondary" title={t('common.cancel')} onPress={()=>setAsking(false)}/></View>
    </View></View></Modal>
  </>;
}

// A recorded entry, open for changes: the amount, the date, the account, the reason and the note,
// and its documents, which can be added or taken off long after it was saved. The server keeps
// every change with who made it and when, which is why the numbers stay worth trusting.
function EditEntry({row,accounts,sources,outSources,token,api,run,online,onSaved,onBack}) {
  const {s,t,msg}=useTheme();
  const [kind,setKind]=useState(row.kind), [account,setAccount]=useState(row.account), [source,setSource]=useState(row.source||'');
  const [amount,setAmount]=useState(String(row.cents/100)), [date,setDate]=useState(row.date), [note,setNote]=useState(row.note||'');
  // Photos already on the server keep their place. The removed ones are remembered by that place,
  // because that is how the server is asked to take one off; new ones wait on the phone.
  const [kept,setKept]=useState(()=>Array.from({length:Math.min(row.receipts||0,4)},(_,i)=>i));
  const [removed,setRemoved]=useState([]), [added,setAdded]=useState([]);
  // The PDF already on the entry, one chosen in this screen, and whether the old one should go.
  const [doc,setDoc]=useState(row.document||null), [docPick,setDocPick]=useState(null), [docRemoved,setDocRemoved]=useState(false);
  const [error,setError]=useState(''), [busy,setBusy]=useState(false), [addingPhoto,setAddingPhoto]=useState(false), [addingDoc,setAddingDoc]=useState(false);
  const blocked=busy||addingPhoto||addingDoc, total=kept.length+added.length;
  const pick=async camera=>{
    if(total>=4||blocked)return;
    setError('');setAddingPhoto(true);
    try{
      const out=await pickReceipt(camera);
      if(out.error){setError(out.error);return;}
      if(out.photo)setAdded(xs=>[...xs,out.photo]);
    }catch{setError('add.photoFailed');}
    finally{setAddingPhoto(false);}
  };
  const dropKept=index=>{setRemoved(xs=>[...xs,index]);setKept(xs=>xs.filter(x=>x!==index));};
  const chooseDoc=async()=>{
    if(blocked)return;
    if(!online){setError('doc.offline');return;}
    setError('');setAddingDoc(true);
    try{
      const out=await pickDocument();
      if(out.error){setError(out.error);return;}
      if(out.document){setDocPick(out.document);setDocRemoved(false);}
    }catch{setError('doc.pickFailed');}
    finally{setAddingDoc(false);}
  };
  async function save(){
    if(blocked)return;
    const cents=parseCents(amount), day=latin(date).trim();
    if(!cents||!account||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>cairoDate()||(kind==='in'&&!source)||(kind==='out'&&!note.trim()&&!source)){setError('add.invalid');return;}
    if(kind==='in'&&(total>0||docPick||(doc&&!docRemoved))){setError('edit.kindPhoto');return;}
    if(!online){setError('edit.offline');return;}
    setBusy(true);setError('');
    // Taking a photo off closes the gap on the server, so the places are removed from the highest
    // down and each one still means what it did when it was picked.
    const positions=[...removed].sort((a,b)=>b-a);
    const fields={kind,cents,date:day,account,source,note};
    let cleared=false;
    try{
      try{await run(()=>api.edit(token,row.id,fields));}
      catch(e){
        // Money in carries no document: take them off first, then make the change again.
        if(e.code!=='ENTRY_HAS_RECEIPTS'||!positions.length)throw e;
        for(const position of positions)await run(()=>api.removeReceipt(token,row.id,position));
        cleared=true;
        await run(()=>api.edit(token,row.id,fields));
      }
      if(!cleared)for(const position of positions)await run(()=>api.removeReceipt(token,row.id,position));
      if(added.length)await run(()=>api.addReceipt(token,row.id,added.map(p=>p.base64)));
      // The document goes last: a new file replaces whatever was there, and removing is only for
      // when nothing new was chosen.
      if(docPick)await run(()=>api.attachDocument(token,row.id,{name:docPick.name,data:docPick.base64}));
      else if(docRemoved&&doc)await run(()=>api.removeDocument(token,row.id));
      onSaved();
    }catch(e){setError(e.code||'REQUEST_ERROR');}
    finally{setBusy(false);}
  }
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{t('edit.title')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <Notice text={msg(error)}/>
    <View style={s.card}>
      <T style={s.small}>{t('edit.recordedBy',{name:row.by||'—'})}</T>
      {row.editedBy?<T style={s.small}>{t('row.edited',{name:row.editedBy})}</T>:null}
      <T style={s.muted}>{t('edit.hint')}</T>
      <Picks title={t('add.kind')} options={[{id:'in',name:t('add.inKind')},{id:'out',name:t('add.outKind')}]} value={kind} onSelect={k=>{if(blocked||k===kind)return;setKind(k);setSource('');}}/>
      <Field label={t('add.amount',{unit:t('money.unit')})} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!blocked}/>
      <Field label={t('add.date')} value={date} onChangeText={v=>setDate(latin(v))} maxLength={10} autoCorrect={false} editable={!blocked}/>
      <Picks title={kind==='in'?t('add.accountTo'):t('add.accountFrom')} options={accounts.filter(a=>a.name).map(a=>({id:a.name,name:a.name}))} value={account} onSelect={x=>!blocked&&setAccount(x)}/>
      {kind==='in'&&<Picks title={t('add.source')} options={sources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(x)}/>}
      {kind==='out'&&outSources.length>0&&<><Picks title={t('add.reason')} options={outSources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(source===x?'':x)}/><T style={s.small}>{t('add.reasonHint')}</T></>}
      <Field label={kind==='out'&&!source?t('add.noteRequired'):t('add.noteOptional')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!blocked}/>
      <Heading>{t('edit.receipts')}</Heading>
      <T style={s.muted}>{t('edit.receiptsHint')}</T>
      {kept.length>0&&<><T style={s.small}>{t('edit.receiptsKept')}</T>
        <View style={[s.horizontal,s.wrap]}>{kept.map(index=><View key={'kept'+index} style={s.field}>
          <Image accessibilityLabel={t('add.receiptAlt',{n:index+1})} source={{uri:api.receiptURL(row.id,index),headers:imageHeaders(token)}} style={s.preview}/>
          <Button title={t('edit.removeReceipt')} variant="secondary" disabled={blocked} onPress={()=>dropKept(index)}/>
        </View>)}</View>
      </>}
      <View style={[s.horizontal,s.wrap]}><Button title={t('add.camera')} variant="secondary" disabled={blocked||total>=4} onPress={()=>pick(true)}/><Button title={t('add.library')} variant="secondary" disabled={blocked||total>=4} onPress={()=>pick(false)}/></View>
      {added.length>0&&<View style={[s.horizontal,s.wrap]}>{added.map((p,i)=><View key={p.id} style={s.field}><Image accessibilityLabel={t('add.receiptAlt',{n:kept.length+i+1})} source={{uri:p.uri}} style={s.preview}/><Button title={t('add.delete')} variant="secondary" disabled={blocked} onPress={()=>setAdded(xs=>xs.filter(x=>x.id!==p.id))}/></View>)}</View>}
      <Heading>{t('doc.attach')}</Heading>
      <T style={s.muted}>{t('doc.hint')}</T>
      {doc&&!docRemoved&&!docPick?<>
        <T style={s.small}>{t('doc.chosen',{name:doc.name})} · {t('doc.pages',{n:doc.pages})}</T>
        <View style={[s.horizontal,s.wrap]}>
          <Button title={t('doc.replace')} variant="secondary" disabled={blocked} onPress={()=>void chooseDoc()}/>
          <Button title={t('doc.remove')} variant="secondary" disabled={blocked} onPress={()=>{setDocRemoved(true);setDocPick(null);}}/>
        </View>
      </>:<>
        <View style={[s.horizontal,s.wrap]}>
          <Button title={docPick?t('doc.replace'):t('doc.attach')} variant="secondary" disabled={blocked} onPress={()=>void chooseDoc()}/>
          {docRemoved?<Button title={t('common.cancel')} variant="secondary" disabled={blocked} onPress={()=>setDocRemoved(false)}/>:null}
        </View>
        {docPick?<T style={s.small}>{t('doc.chosen',{name:docPick.name})}</T>:null}
        {docRemoved?<T style={s.small}>{t('doc.remove')}</T>:null}
      </>}
      <Button title={busy?t('edit.saving'):t('edit.save')} disabled={blocked} onPress={save}/>
      {!online&&<T style={s.small}>{t('edit.offline')}</T>}
    </View>
  </>;
}

// The PDF on an entry, read inside the app: the server renders its pages to images, so this is the
// same viewer the receipt photos already use, with a page at a time and the whole file kept on the
// server for printing or sharing.
function DocumentViewer({row,api,token,onBack}) {
  const {s,t,count}=useTheme();
  const doc=row.document||{};
  const pages=Math.max(1,doc.rendered||0);
  // The page is drawn at the card's width in its own proportions, so a wide screen shows a page
  // and not a stamp in the middle of an empty box. A4 portrait until the image reports itself.
  const [page,setPage]=useState(1), [failed,setFailed]=useState(false), [ratio,setRatio]=useState(0);
  const change=next=>{const value=Math.min(Math.max(1,next),pages);if(value!==page){setFailed(false);setPage(value);}};
  return <>
    <View style={[s.horizontal,s.spread]}><Heading>{doc.name||t('doc.attached')}</Heading><Button title={t('common.back')} variant="secondary" onPress={onBack}/></View>
    <View style={s.card}>
      <T style={s.small}>{t('doc.page',{n:count(page),total:count(doc.pages||0)})}</T>
      {failed?<Notice text={t('doc.pageFailed')}/>:
        <Image accessibilityLabel={doc.name||t('doc.attached')} style={[s.docPage,{aspectRatio:ratio||0.7071}]} resizeMode="contain"
          onLoad={e=>{const src=e?.nativeEvent?.source;if(src?.width&&src?.height)setRatio(src.width/src.height);}}
          onError={()=>setFailed(true)}
          source={{uri:api.documentPageURL(row.id,page),headers:imageHeaders(token),cache:'reload'}}/>}
      <View style={[s.horizontal,s.wrap]}>
        <Button title={t('doc.previous')} variant="secondary" disabled={page<=1} onPress={()=>change(page-1)}/>
        <Button title={t('doc.next')} variant="secondary" disabled={page>=pages} onPress={()=>change(page+1)}/>
      </View>
      {(doc.pages||0)>(doc.rendered||0)?<T style={s.small}>{t('doc.more',{n:count(doc.rendered||0)})}</T>:null}
    </View>
  </>;
}

function Settings({who,onLogout,wide,api,token,run,onRoleChanged,onExport,exportBusy,exportNote,server,onChangeServer,data,onChanged,onAccountDeleted}) {
  const {s,t,mode,setMode,lang,setLang,accent,setAccent}=useTheme();
  const [confirmServer,setConfirmServer]=useState(false);
  const roleLabel = who?.role==='owner'?t('users.owner'):who?.role==='member'?t('users.member'):t('users.viewer');
  const accountCard = <View style={s.card}>
    <Heading>{t('settings.account')}</Heading>
    <T style={s.label}>{who?.name||''}</T>
    <T style={s.muted}>{t('settings.signedInAs',{name:who?.username||''})}</T>
    <T style={s.muted}>{t('settings.role',{role:roleLabel})}</T>
    <Button title={t('settings.logout')} variant="secondary" onPress={onLogout}/>
  </View>;
  const appearanceCard = <View style={s.card}>
    <Heading>{t('settings.appearance')}</Heading>
    <Picks title={t('settings.theme')} value={mode} onSelect={setMode} options={[{id:'light',name:t('settings.light')},{id:'dark',name:t('settings.dark')},{id:'system',name:t('settings.system')}]}/>
    <Palette title={t('settings.palette')} hint={t('settings.paletteHint')} value={accent} onSelect={setAccent}/>
    <Picks title={t('settings.language')} value={lang} onSelect={setLang} options={[{id:'ar',name:t('settings.arabic')},{id:'en',name:t('settings.english')}]}/>
  </View>;
  const exportCard = <View style={s.card}>
    <Heading>{t('export.title')}</Heading>
    <T style={s.muted}>{t('export.hint')}</T>
    <Button title={exportBusy?t('export.busy'):t('export.button')} onPress={()=>onExport(null)} disabled={Boolean(exportBusy)}/>
    {exportNote?<Notice warning text={t(exportNote)}/>:null}
  </View>;
  const serverCard = <View style={s.card}>
    <Heading>{t('settings.server')}</Heading>
    <T style={s.label}>{server}</T>
    <T style={s.muted}>{t('settings.serverHint')}</T>
    <Button title={t('settings.serverChange')} variant="secondary" onPress={()=>setConfirmServer(true)}/>
  </View>;
  const usersBlock = who?.role==='owner' ? <Users api={api} token={token} run={run} owner={who.username} onRoleChanged={onRoleChanged}/> : null;
  // Accounts and the two entry lists belong to the owner, like the user list does.
  const manageBlock = who?.role==='owner' ? <><AccountsAdmin api={api} token={token} run={run} data={data} onChanged={onChanged} onDeleted={onAccountDeleted}/><ListsAdmin api={api} token={token} run={run} data={data} onChanged={onChanged}/></> : null;
  const confirm = <Modal transparent animationType="fade" visible={confirmServer} onRequestClose={()=>setConfirmServer(false)}><View style={s.modal}><View style={s.modalCard}>
    <Heading>{t('settings.serverChange')}</Heading>
    <T>{t('settings.serverWarn')}</T>
    <T style={s.muted}>{server}</T>
    <View style={s.horizontal}><Button style={s.fill} variant="danger" title={t('settings.serverConfirm')} onPress={()=>{setConfirmServer(false);onChangeServer();}}/><Button style={s.fill} variant="secondary" title={t('common.back')} onPress={()=>setConfirmServer(false)}/></View>
  </View></View></Modal>;
  // The browser build is served by the server it uses, so there is no address to change there.
  const addressCard = onChangeServer ? serverCard : null;
  if (wide) return <><View style={s.columns}>
    <View style={s.column}>{accountCard}{appearanceCard}{exportCard}</View>
    <View style={s.column}>{addressCard}{usersBlock}</View>
  </View>{manageBlock}{confirm}</>;
  return <>{accountCard}{appearanceCard}{exportCard}{addressCard}{manageBlock}{usersBlock}{confirm}</>;
}
