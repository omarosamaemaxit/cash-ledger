import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { APIError, apiFor, baseConfig, cairoDate, DEFAULT_BASE, latin, newest, parseCents } from './contract.mjs';
import { ThemeProvider, useTheme } from './theme';
import Users from './Users';
import { Button, Field, Heading, Notice, Picks, Spinner, T } from './ui';

const key = 'cashLedger.biometricSession.v3', marker = 'cashLedger.biometricMarker.v3';
const webDemo = Platform.OS === 'web' && process.env.EXPO_PUBLIC_WEB_DEMO === 'true';
const native = Platform.OS !== 'web';
let cfg, api;
try { cfg = baseConfig(process.env.EXPO_PUBLIC_API_URL || DEFAULT_BASE, process.env.EXPO_PUBLIC_ALLOW_INSECURE_HTTP === 'true'); api = apiFor(cfg); } catch {}
const canUnlock = () => {try{return native && Store.canUseBiometricAuthentication();}catch{return false;}};
const secureOptions = t => ({ requireAuthentication:true, authenticationPrompt:t('login.biometricEnable') });
async function removeToken() {
  if(native){await Store.deleteItemAsync(marker);await Store.deleteItemAsync(key);}
}
async function storeToken(token, t) {
  await Store.setItemAsync(key,JSON.stringify({base:cfg.url,token}),secureOptions(t));
  await Store.setItemAsync(marker,cfg.url);
}

export default function App() {
  return <ThemeProvider><Shell/></ThemeProvider>;
}

function Shell() {
  const {s,c}=useTheme();
  return <SafeAreaProvider><SafeAreaView style={s.shell} edges={['top','bottom','left','right']}><StatusBar style={c.status}/><LedgerApp/></SafeAreaView></SafeAreaProvider>;
}

function LedgerApp() {
  const {s,c,t,msg}=useTheme();
  const {width} = useWindowDimensions();
  const wide = width >= 700;
  const [who,setWho]=useState(null), [token,setToken]=useState(null), [page,setPage]=useState('home');
  const [boot,setBoot]=useState(native&&Boolean(cfg?.allowed)), [hint,setHint]=useState(''), [savedUnlock,setSavedUnlock]=useState(false);
  const [data,setData]=useState(null), [notice,setNotice]=useState(''), [busy,setBusy]=useState(false), [hasQueuedRefresh,setHasQueuedRefresh]=useState(0);
  const live = useRef(true), epoch = useRef(0);
  const logoutWhenExpired=useCallback(async()=>{
    epoch.current++;
    setToken(null);setWho(null);setData(null);setBusy(false);setNotice('');setPage('home');setSavedUnlock(false);setHint('notice.sessionExpired');
    await removeToken().catch(()=>{});
  },[]);
  useEffect(()=>{
    live.current=true;
    if(native&&cfg?.allowed){void (async()=>{
      try{setSavedUnlock(canUnlock()&&(await Store.getItemAsync(marker))===cfg.url);}catch{}
      finally{if(live.current)setBoot(false);}
    })();}
    return()=>{live.current=false;};
  },[]);
  async function restore() {
    let saved;
    try {saved=JSON.parse((await Store.getItemAsync(key,secureOptions(t)))||'null');}
    catch {throw new APIError('UNLOCK_FAILED');}
    if (!saved || saved.base!==cfg.url || !saved.token){await removeToken().catch(()=>{});setSavedUnlock(false);throw new APIError('UNLOCK_FAILED');}
    try {const u=await api.session(saved.token);epoch.current++;setWho(u);setToken(saved.token);setHint('');setPage('home');}
    catch(e){if(e.code==='AUTH_REQUIRED')await logoutWhenExpired();throw e;}
  }
  async function signedIn(info,save) {
    setHint('');setSavedUnlock(false);
    try {await removeToken();if(save&&canUnlock()){await storeToken(info.token,t);setSavedUnlock(true);}}
    catch {setHint('login.biometricSaveFailed');}
    epoch.current++;setWho(info);setToken(info.token);setPage('home');
  }
  async function leave() {
    const old=token;
    try { await removeToken(); }
    catch { setNotice('notice.logoutFailed'); return; }
    epoch.current++;setToken(null);setWho(null);setData(null);setBusy(false);setPage('home');
    setNotice('');setHint('');setSavedUnlock(false);
    await api.logout(old).catch(()=>{});
  }
  const refresh = useCallback(async()=>{
    if(!token)return;
    const draw=++epoch.current;
    setBusy(true);setNotice('');
    try {
      const [accounts, transactions]=await Promise.all([api.accounts(token),api.transactions(token)]);
      if(epoch.current===draw)setData({...accounts,rows:newest(transactions.rows),skipped:transactions.skipped});
    } catch(e) { if(epoch.current===draw) {if(e.code==='AUTH_REQUIRED') void logoutWhenExpired(); else setNotice(e.code||'REQUEST_ERROR');} }
    finally {if(epoch.current===draw)setBusy(false);}
  },[token,logoutWhenExpired]);
  useEffect(()=>{ if(token) void refresh(); },[token,refresh,hasQueuedRefresh]);
  useEffect(()=>{ const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(token && page!=='home'){setPage('home');return true;}return false;});return()=>sub.remove(); },[token,page]);
  const run = async (fn) => { try {return await fn();} catch(e) { if(e?.code==='AUTH_REQUIRED') void logoutWhenExpired(); throw e; } };
  const updated=()=>setHasQueuedRefresh(x=>x+1);
  if(boot) return <View style={s.frame}><ScrollView contentContainerStyle={s.scroll}><Brand/><Spinner color="#FFFFFF"/></ScrollView></View>;
  if(!token) return <Login hint={hint} onLogin={signedIn} onUnlock={savedUnlock?restore:undefined}/>;

  const tabs = [
    { id:'home', label:t('tab.home') },
    { id:'add', label:t('tab.add'), hidden: who?.role==='viewer' },
    { id:'transactions', label:t('tab.transactions') },
    { id:'opening', label:t('tab.opening'), hidden: who?.role==='viewer' },
    { id:'settings', label:t('tab.settings') },
  ].filter(x=>!x.hidden);

  return <View style={[s.frame, wide&&s.wideFrame]}>
    <View style={s.header}><Brand who={who?.name}/></View>
    <ScrollView style={s.content} keyboardShouldPersistTaps="handled" key={page} contentContainerStyle={[s.scroll, wide&&s.wideScroll]} refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.mint} colors={[c.mint]}/> }>
      {cfg.http&&<Notice warning text={t('app.privateNotice')}/>}
      <Notice text={msg(notice)} onRetry={notice?refresh:undefined}/>
      {hint?<Notice warning text={msg(hint)}/>:null}
      {page==='settings' && <Settings who={who} onLogout={leave} wide={wide} api={api} token={token} run={run}/>}
      {page!=='settings' && <>
        {!data && busy && <Spinner/>}
        {!data && !busy && !notice && <Button title={t('common.loadData')} onPress={refresh}/>}
        {data && <>
          {page==='home' && <Home data={data} setPage={setPage} role={who?.role} wide={wide}/>}
          {page==='transactions' && <Transactions rows={data.rows} skipped={data.skipped} token={token} run={run} updated={updated} role={who?.role}/>}
          {page==='opening' && <Opening accounts={data.accounts} token={token} run={run} updated={updated} wide={wide}/>}
          {page==='add' && <Add accounts={data.accounts} sources={data.sources} token={token} run={run} done={()=>{setPage('home');updated();}} wide={wide}/>}
        </>}
      </>}
    </ScrollView>
    <View style={s.tabs} accessibilityRole="tablist"><View style={s.tabsInner}>{tabs.map(x=><Pressable key={x.id} accessibilityRole="tab" accessibilityState={{ selected:x.id===page }} onPress={()=>setPage(x.id)} style={[s.tab,x.id===page&&s.tabActive]}><T style={[s.tabText,x.id===page&&s.tabTextActive]}>{x.label}</T></Pressable>)}</View></View>
  </View>;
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

function Login({hint,onLogin,onUnlock}) {
  const {s,t,msg}=useTheme();
  const [username,setUsername]=useState(''), [password,setPassword]=useState(''), [error,setError]=useState(hint), [working,setWorking]=useState(false), [quick,setQuick]=useState(false);
  const supported=native||webDemo, biometric=canUnlock();
  useEffect(()=>{if(hint)setError(hint)},[hint]);
  async function submit(unlock) {
    if(working)return;
    if(!unlock&&(!username.trim()||!password)){setError('login.emptyFields');return;}
    setWorking(true);setError('');
    try{if(unlock)await onUnlock();else{const info=await api.login(username.trim(),password);setPassword('');await onLogin(info,quick);}}
    catch(e){setError(e.code==='UNLOCK_FAILED'?'login.biometricFailed':(e.code||'REQUEST_ERROR'));}
    finally{setWorking(false);}
  }
  return <KeyboardAvoidingView style={s.frame} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView style={s.content} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>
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
  </ScrollView></KeyboardAvoidingView>;
}

function Row({row, onVoid, onReceipt}){
  const {s,t,money}=useTheme();
  return <View style={s.listRow}>
    <View style={[s.horizontal,s.spread]}><T style={s.badge}>{row.kind==='in'?t('row.in'):t('row.out')}</T><T style={[s.amount,row.kind==='in'?s.in:s.out]}>{row.kind==='in'?'+':'−'} {money(row.cents)}</T></View>
    <T style={s.label}>{row.account}</T>
    {Boolean(row.source||row.note)&&<T style={s.muted}>{[row.source,row.note].filter(Boolean).join(' · ')}</T>}
    <T style={s.small}>{row.date}{row.by?` · ${row.by}`:''}{row.receipts>0?` · ${t('row.receipts',{n:row.receipts})}`:''}</T>
    {onVoid&&<View style={[s.horizontal,s.wrap]}>{row.receipts>0&&<Button title={t('row.showReceipts')} variant="secondary" onPress={()=>onReceipt(row)}/>}<Button title={t('row.void')} variant="danger" onPress={()=>onVoid(row)}/></View>}
  </View>;
}

function Home({data,setPage,role,wide}) {
  const {s,t,money}=useTheme();
  const canWrite=role!=='viewer';
  return <>
    <View style={s.hero}><T style={s.over}>{t('home.total')}</T><T style={s.big}>{money(data.total)}</T><T style={s.heroMuted}>{data.total===null?t('home.totalPending'):t('home.totalHint')}</T></View>
    {canWrite&&<View style={s.horizontal}><Button style={s.fill} title={t('home.addEntry')} onPress={()=>setPage('add')}/><Button style={s.fill} title={t('home.opening')} variant="secondary" onPress={()=>setPage('opening')}/></View>}
    {!canWrite&&<Notice warning text={t('home.readOnly')}/>}
    <Heading>{t('home.accounts')}</Heading>
    <View style={s.grid}>{data.accounts.map((a,i)=><View key={a.name||i} style={[s.card,s.account,wide&&s.accountWide]}><T style={s.muted}>{a.name}</T><T style={[s.label,a.balance!=null&&a.balance<0?s.out:s.in]}>{money(a.balance)}</T></View>)}</View>
    <View style={[s.horizontal,s.spread]}><Heading>{t('home.latest')}</Heading><Button title={t('home.all')} variant="secondary" onPress={()=>setPage('transactions')}/></View>
    {data.rows.length ? data.rows.slice(0,4).map((row,i)=><Row key={row.id||i} row={row}/>) : <View style={s.card}><T style={s.muted}>{t('home.empty')}</T></View>}
  </>;
}

function Transactions({rows,skipped,token,run,updated,role}) {
  const {s,t,msg,money}=useTheme();
  const [choice,setChoice]=useState(null), [image,setImage]=useState(null), [ix,setIx]=useState(0), [error,setError]=useState(''), [busy,setBusy]=useState(false), [count,setCount]=useState(30), [imageError,setImageError]=useState(false);
  async function confirm(){
    if(!choice||busy)return;
    setBusy(true);setError('');
    try{await run(()=>api.void(token,choice.id));setChoice(null);updated();}
    catch(e){setError(e.code||'REQUEST_ERROR');}
    finally{setBusy(false);}
  }
  return <>
    <Heading>{t('tx.title')}</Heading>
    {Boolean(skipped)&&<Notice warning text={t('tx.skipped',{n:skipped})}/>}
    {!rows.length&&<View style={s.card}><T style={s.muted}>{t('home.empty')}</T></View>}
    {rows.slice(0,count).map((r,i)=><Row key={r.id||i} row={r} onVoid={role==='owner'&&r.id ? x=>{setError('');setChoice(x);} : undefined} onReceipt={x=>{setIx(0);setImageError(false);setImage(x);}}/>)}
    {rows.length>count&&<Button title={t('tx.more')} variant="secondary" onPress={()=>setCount(count+30)}/>}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={()=>!busy&&setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('tx.voidTitle')}</Heading>
      {choice&&<T>{t('tx.voidAsk',{kind:choice.kind==='in'?t('row.in'):t('row.out'),amount:money(choice.cents),account:choice.account,date:choice.date})}</T>}
      <T style={s.muted}>{t('tx.voidHint')}</T>
      <Notice text={msg(error)}/><View style={s.horizontal}><Button style={s.fill} variant="danger" title={busy?t('tx.voiding'):t('tx.confirmVoid')} disabled={busy} onPress={confirm}/><Button style={s.fill} variant="secondary" title={t('common.back')} disabled={busy} onPress={()=>setChoice(null)}/></View>
    </View></View></Modal>
    <Modal transparent animationType="fade" visible={Boolean(image)} onRequestClose={()=>setImage(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{t('tx.receiptTitle')}</Heading>
      {image&&<>{imageError ? <Notice text={t('tx.receiptFailed')}/> : <Image accessibilityLabel={t('tx.receiptImage')} style={s.receipt} resizeMode="contain" onError={()=>setImageError(true)} source={{uri:api.receiptURL(image.id,ix),headers:{Authorization:'Bearer '+token},cache:'reload'}}/>}
        <Picks title={t('tx.receiptsLabel')} value={ix} options={Array.from({length:image.receipts},(_,i)=>({id:i,name:String(i+1)}))} onSelect={i=>{setImageError(false);setIx(i);}}/>
      </>}
      <Button title={t('common.close')} variant="secondary" onPress={()=>setImage(null)}/>
    </View></View></Modal>
  </>;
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

function Add({accounts,sources,token,run,done,wide}) {
  const {s,t,msg}=useTheme();
  const [kind,setKind]=useState('in'), [account,setAccount]=useState(''), [source,setSource]=useState(''), [amount,setAmount]=useState(''), [date,setDate]=useState(()=>cairoDate()), [note,setNote]=useState('');
  const [photos,setPhotos]=useState([]), [error,setError]=useState(''), [busy,setBusy]=useState(false), [addingPhoto,setAddingPhoto]=useState(false);
  const pending=useRef(null);
  const blocked=busy||addingPhoto;
  const pick=async camera=>{
    if(photos.length>=4 || blocked) return;
    setError('');setAddingPhoto(true);
    try {
      if(camera && !(await Picker.requestCameraPermissionsAsync()).granted){setError('add.cameraPermission');return;}
      const options={mediaTypes:['images'],allowsEditing:false,quality:0.9};
      const result=camera?await Picker.launchCameraAsync(options):await Picker.launchImageLibraryAsync(options);
      if(result.canceled)return;
      const a=result.assets[0];
      const context=ImageManipulator.manipulate(a.uri);
      if(a.width>1600 || a.height>1600) context.resize(a.width>=a.height?{width:1600}:{height:1600});
      const rendered=await context.renderAsync();
      const out=await rendered.saveAsync({format:SaveFormat.JPEG,compress:0.76,base64:true});
      if (!out.base64 || out.base64.length>5592408){setError('INVALID_IMAGE');return;}
      setPhotos(xs=>[...xs,{id:randomUUID(),uri:out.uri,base64:out.base64}]);
    } catch(e){setError('add.photoFailed');}
    finally{setAddingPhoto(false);}
  };
  async function submit(){
    if(blocked)return;
    const cents=parseCents(amount), day=latin(date).trim();
    if(!cents||!account||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>cairoDate()||(kind==='in'&&!source)||(kind==='out'&&!note.trim())){setError('add.invalid');return;}
    const fingerprint=JSON.stringify([kind,account,source,cents,day,note,photos.map(p=>p.id)]);
    if(pending.current && pending.current.fingerprint!==fingerprint && pending.current.uncertain){setError('add.uncertain');return;}
    if(pending.current?.fingerprint!==fingerprint){pending.current={fingerprint,id:randomUUID()};}
    setBusy(true);setError('');
    try{await run(()=>api.add(token,{id:pending.current.id,date:day,kind,cents,account,source:kind==='in'?source:'',note,images:kind==='out'?photos.map(p=>p.base64):[]}));pending.current=null;done();}
    catch(e){pending.current.uncertain=pending.current.uncertain||['OFFLINE','TIMEOUT','INTERNAL_ERROR'].includes(e.code);setError(e.code||'REQUEST_ERROR');}
    finally{setBusy(false);}
  }
  const changeKind = k=>{setKind(k);if(k==='in')setPhotos([]);};
  return <><Heading>{t('add.title')}</Heading><Notice text={msg(error)}/><View style={s.card}>
    <Picks title={t('add.kind')} options={[{id:'in',name:t('add.inKind')},{id:'out',name:t('add.outKind')}]} value={kind} onSelect={k=>!blocked&&changeKind(k)}/>
    <Field label={t('add.amount',{unit:t('money.unit')})} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!blocked}/>
    <Field label={t('add.date')} value={date} onChangeText={v=>setDate(latin(v))} maxLength={10} autoCorrect={false} editable={!blocked}/>
    <Picks title={kind==='in'?t('add.accountTo'):t('add.accountFrom')} options={accounts.filter(a=>a.name).map(a=>({id:a.name,name:a.name}))} value={account} onSelect={x=>!blocked&&setAccount(x)}/>
    {kind==='in'&&<Picks title={t('add.source')} options={sources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(x)}/>}
    <Field label={kind==='out'?t('add.noteRequired'):t('add.noteOptional')} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!blocked}/>
    {kind==='out'&&<><Heading>{t('add.receipts')}</Heading><T style={s.muted}>{t('add.receiptsHint')}</T>
      <View style={[s.horizontal,s.wrap]}><Button title={t('add.camera')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(true)}/><Button title={t('add.library')} variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(false)}/></View>
      {photos.length>0&&<View style={[s.horizontal,s.wrap]}>{photos.map((p,i)=><View key={p.id} style={s.field}><Image accessibilityLabel={t('add.receiptAlt',{n:i+1})} source={{uri:p.uri}} style={s.preview}/><Button title={t('add.delete')} variant="secondary" disabled={blocked} onPress={()=>setPhotos(xs=>xs.filter(x=>x.id!==p.id))}/></View>)}</View>}
    </>}
    <Button title={busy?t('add.saving'):t('add.save')} disabled={blocked} onPress={submit}/>
  </View></>;
}

function Settings({who,onLogout,wide,api,token,run}) {
  const {s,t,mode,setMode,lang,setLang}=useTheme();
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
    <Picks title={t('settings.language')} value={lang} onSelect={setLang} options={[{id:'ar',name:t('settings.arabic')},{id:'en',name:t('settings.english')}]}/>
  </View>;
  const usersBlock = who?.role==='owner' ? <Users api={api} token={token} run={run} owner={who.username}/> : null;
  if (wide) return <View style={s.columns}>
    <View style={s.column}>{accountCard}{appearanceCard}</View>
    <View style={s.column}>{usersBlock}</View>
  </View>;
  return <>{accountCard}{appearanceCard}{usersBlock}</>;
}
