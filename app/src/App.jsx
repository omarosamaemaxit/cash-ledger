import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import * as Picker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { APIError, apiFor, baseConfig, cairoDate, DEFAULT_BASE, errorText, latin, newest, parseCents } from './contract.mjs';
import { ThemeProvider, useTheme } from './theme';
import Users from './Users';
import { Button, cash, Field, Heading, Notice, Picks, Spinner, T } from './ui';

const key = 'cashLedger.biometricSession.v3', marker = 'cashLedger.biometricMarker.v3';
const webDemo = Platform.OS === 'web' && process.env.EXPO_PUBLIC_WEB_DEMO === 'true';
const native = Platform.OS !== 'web';
let cfg, api;
try { cfg = baseConfig(process.env.EXPO_PUBLIC_API_URL || DEFAULT_BASE, process.env.EXPO_PUBLIC_ALLOW_INSECURE_HTTP === 'true'); api = apiFor(cfg); } catch {}
const labels = { home:'الرئيسية', add:'حركة جديدة', transactions:'الحركات', opening:'الأرصدة الافتتاحية', users:'المستخدمون' };
const privateNotice = 'الاتصال بدون HTTPS. استخدمه على شبكتك الخاصة فقط.';
const kindLabel = kind => kind === 'in' ? 'وارد' : 'مصروف';
const secure = { requireAuthentication:true, authenticationPrompt:'استخدم بصمتك لفتح دفتر الخزنة.' };
const canUnlock = () => {try{return native && Store.canUseBiometricAuthentication();}catch{return false;}};
async function removeToken() {
  if(native){await Store.deleteItemAsync(marker);await Store.deleteItemAsync(key);}
}
async function storeToken(token) {
  await Store.setItemAsync(key,JSON.stringify({base:cfg.url,token}),secure);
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
  const {s,c,mode,toggle}=useTheme();
  const [who,setWho]=useState(null), [token,setToken]=useState(null), [page,setPage]=useState('home');
  const [boot,setBoot]=useState(native&&Boolean(cfg?.allowed)), [hint,setHint]=useState(''), [savedUnlock,setSavedUnlock]=useState(false);
  const [data,setData]=useState(null), [notice,setNotice]=useState(''), [busy,setBusy]=useState(false), [hasQueuedRefresh,setHasQueuedRefresh]=useState(0);
  const live = useRef(true), epoch = useRef(0);
  const logoutWhenExpired=useCallback(async()=>{
    epoch.current++;
    setToken(null);setWho(null);setData(null);setBusy(false);setNotice('');setPage('home');setSavedUnlock(false);setHint('الجلسة انتهت. سجّل الدخول من جديد.');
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
    try {saved=JSON.parse((await Store.getItemAsync(key,secure))||'null');}
    catch {throw new APIError('UNLOCK_FAILED');}
    if (!saved || saved.base!==cfg.url || !saved.token){await removeToken().catch(()=>{});setSavedUnlock(false);throw new APIError('UNLOCK_FAILED');}
    try {const u=await api.session(saved.token);epoch.current++;setWho(u);setToken(saved.token);setHint('');setPage('home');}
    catch(e){if(e.code==='AUTH_REQUIRED')await logoutWhenExpired();throw e;}
  }
  async function signedIn(info,save) {
    setHint('');setSavedUnlock(false);
    try {await removeToken();if(save&&canUnlock()){await storeToken(info.token);setSavedUnlock(true);}}
    catch {setHint('تم تسجيل الدخول. تعذّر تفعيل فتح التطبيق بالبصمة.');}
    epoch.current++;setWho(info);setToken(info.token);setPage('home');
  }
  async function leave() {
    const old=token;
    try { await removeToken(); }
    catch { setNotice('تعذّر مسح الجلسة من الجهاز. جرّب تسجيل الخروج تاني.'); return; }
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
    } catch(e) { if(epoch.current===draw) {if(e.code==='AUTH_REQUIRED') void logoutWhenExpired(); else setNotice(errorText(e));} }
    finally {if(epoch.current===draw)setBusy(false);}
  },[token,logoutWhenExpired]);
  useEffect(()=>{ if(token) void refresh(); },[token,refresh,hasQueuedRefresh]);
  useEffect(()=>{ const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(token && page!=='home'){setPage('home');return true;}return false;});return()=>sub.remove(); },[token,page]);
  const run = async (fn) => { try {return await fn();} catch(e) { if(e?.code==='AUTH_REQUIRED') void logoutWhenExpired(); throw e; } };
  const updated=()=>setHasQueuedRefresh(x=>x+1);
  if(boot) return <View style={s.frame}><ScrollView contentContainerStyle={s.scroll}><Brand/><Spinner color="#FFFFFF"/></ScrollView></View>;
  if(!token) return <Login hint={hint} onLogin={signedIn} onUnlock={savedUnlock?restore:undefined}/>;
  return <View style={s.frame}>
    <View style={s.header}><Brand who={who?.name}/><View style={s.horizontal}><Button style={s.compact} title={mode==='dark'?'نهاري':'ليلي'} variant="secondary" onPress={toggle}/><Button title="خروج" variant="secondary" onPress={leave}/></View></View>
    <ScrollView style={s.content} keyboardShouldPersistTaps="handled" key={page} contentContainerStyle={s.scroll} refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={c.mint} colors={[c.mint]}/> }>
      {cfg.http&&<Notice warning text={privateNotice}/>}
      <Notice text={notice} onRetry={refresh}/>
      {hint&&<Notice warning text={hint}/>}
      {page==='users'&&who?.role==='owner'&&<Users api={api} token={token} run={run} owner={who.username}/>}
      {!data && busy && <Spinner/>}
      {!data && !busy && !notice && <Button title="تحميل البيانات" onPress={refresh}/>}
      {data && <>
        {page==='home' && <Home data={data} setPage={setPage} role={who?.role}/>}
        {page==='transactions' && <Transactions rows={data.rows} skipped={data.skipped} token={token} run={run} updated={updated} role={who?.role}/>}
        {page==='opening' && <Opening accounts={data.accounts} token={token} run={run} updated={updated}/>}
        {page==='add' && <Add accounts={data.accounts} sources={data.sources} token={token} run={run} done={()=>{setPage('home');updated();}}/>}
      </>}
    </ScrollView>
    <View style={s.tabs} accessibilityRole="tablist">{Object.entries(labels).filter(([id])=> (id!=='users'||who?.role==='owner') && (who?.role!=='viewer'||(id!=='add'&&id!=='opening'))).map(([id,title])=><Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected:id===page }} onPress={()=>setPage(id)} style={[s.tab,id===page&&s.tabActive]}><T style={[s.tabText,id===page&&s.tabTextActive]}>{title}</T></Pressable>)}</View>
  </View>;
}

function Brand({who}) {
  const {s}=useTheme();
  return <View style={s.wordmark}><T style={s.over}>{who ? `مرحباً، ${who}`:'دفتر الخزنة'}</T><T accessibilityRole="header" style={s.title}>حركة أموال الشركة</T></View>;
}
function Login({hint,onLogin,onUnlock}) {
  const {s}=useTheme();
  const [username,setUsername]=useState(''), [password,setPassword]=useState(''), [error,setError]=useState(hint), [working,setWorking]=useState(false), [quick,setQuick]=useState(false);
  const supported=native||webDemo, biometric=canUnlock();
  useEffect(()=>{if(hint)setError(hint)},[hint]);
  async function submit(unlock) {
    if(working)return;
    if(!unlock&&(!username.trim()||!password)){setError('اكتب اسم المستخدم وكلمة السر.');return;}
    setWorking(true);setError('');
    try{if(unlock)await onUnlock();else{const info=await api.login(username.trim(),password);setPassword('');await onLogin(info,quick);}}
    catch(e){setError(e.code==='UNLOCK_FAILED'?'البصمة لم تفتح الجلسة. سجّل الدخول باسم المستخدم وكلمة السر.':errorText(e));}
    finally{setWorking(false);}
  }
  return <KeyboardAvoidingView style={s.frame} behavior={Platform.OS==='ios'?'padding':undefined}><ScrollView style={s.content} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>
    <View style={[s.hero,{minHeight:142,justifyContent:'center'}]}><Brand/><T style={s.heroMuted}>سجّل الدخول باسم المستخدم وكلمة السر لمتابعة الأرصدة والحركات.</T></View>
    {cfg?.http&&supported&&<Notice warning text={cfg.allowed?privateNotice:errorText(new APIError('INSECURE'))}/>}
    {!cfg&&<Notice text="عنوان السيرفر غير صحيح. راجع إعداد التطبيق."/>}
    {!supported&&<Notice text="افتح التطبيق على الهاتف لتسجيل الدخول. المتصفح مخصص للتجربة فقط."/>}
    <Notice text={error}/>
    {cfg&&supported&&<View style={s.card}><Heading>تسجيل الدخول</Heading>
      {onUnlock&&<Button title="فتح بالبصمة" variant="secondary" disabled={working} onPress={()=>submit(true)}/>}
      <Field label="اسم المستخدم" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} textContentType="username" maxLength={32} editable={!working}/>
      <Field label="كلمة السر" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="password" maxLength={256} onSubmitEditing={()=>submit(false)} editable={!working}/>
      {biometric&&<Button title={quick?'الفتح بالبصمة مفعّل على الجهاز':'فعّل الفتح بالبصمة على هذا الجهاز'} variant="secondary" selected={quick} disabled={working} onPress={()=>setQuick(!quick)}/>}
      <Button title={working?'جارٍ الدخول…':'دخول'} disabled={working||!username.trim()||!password||!cfg.allowed} onPress={()=>submit(false)}/>
    </View>}
    {cfg&&<T style={s.small}>عنوان السيرفر: {cfg.url}</T>}
  </ScrollView></KeyboardAvoidingView>;
}

function Row({row, onVoid, onReceipt}){
  const {s}=useTheme();
  return <View style={s.listRow}>
    <View style={[s.horizontal,s.spread]}><T style={s.badge}>{kindLabel(row.kind)}</T><T style={[s.amount,row.kind==='in'?s.in:s.out]}>{row.kind==='in'?'+':'−'} {cash(row.cents)}</T></View>
    <T style={s.label}>{row.account}</T>
    {Boolean(row.source||row.note)&&<T style={s.muted}>{[row.source,row.note].filter(Boolean).join(' · ')}</T>}
    <T style={s.small}>{row.date} {row.by ? ` · ${row.by}`:''} {row.receipts>0?` · إيصالات: ${row.receipts}`:''}</T>
    {onVoid&&<View style={[s.horizontal,s.wrap]}>{row.receipts>0&&<Button title="عرض الإيصالات" variant="secondary" onPress={()=>onReceipt(row)}/>}<Button title="إلغاء الحركة" variant="danger" onPress={()=>onVoid(row)}/></View>}
  </View>;
}

function Home({data,setPage,role}) {
  const {s}=useTheme();
  const canWrite=role!=='viewer';
  return <>
    <View style={s.hero}><T style={s.over}>إجمالي الأرصدة</T><T style={s.big}>{cash(data.total)}</T><T style={s.heroMuted}>{data.total===null?'يظهر الإجمالي بعد إدخال الأرصدة الافتتاحية الأربعة.':'الأرصدة الحالية لكل حساب'}</T></View>
    {canWrite&&<View style={s.horizontal}><Button style={s.fill} title="إضافة حركة" onPress={()=>setPage('add')}/><Button style={s.fill} title="الأرصدة الافتتاحية" variant="secondary" onPress={()=>setPage('opening')}/></View>}
    {!canWrite&&<Notice warning text="حسابك للقراءة فقط: تشوف الأرصدة والحركات من غير تعديل."/>}
    <Heading>الحسابات</Heading>
    <View style={s.grid}>{data.accounts.map((a,i)=><View key={a.name||i} style={[s.card,s.account]}><T style={s.muted}>{a.name}</T><T style={[s.label,a.balance!=null&&a.balance<0?s.out:s.in]}>{cash(a.balance)}</T></View>)}</View>
    <View style={[s.horizontal,s.spread]}><Heading>آخر الحركات</Heading><Button title="كل الحركات" variant="secondary" onPress={()=>setPage('transactions')}/></View>
    {data.rows.length ? data.rows.slice(0,4).map((row,i)=><Row key={row.id||i} row={row}/>) : <View style={s.card}><T style={s.muted}>لسه مفيش حركات مسجلة.</T></View>}
  </>;
}

function Transactions({rows,skipped,token,run,updated,role}) {
  const {s}=useTheme();
  const [choice,setChoice]=useState(null), [image,setImage]=useState(null), [ix,setIx]=useState(0), [error,setError]=useState(''), [busy,setBusy]=useState(false), [count,setCount]=useState(30), [imageError,setImageError]=useState(false);
  async function confirm(){
    if(!choice||busy)return;
    setBusy(true);setError('');
    try{await run(()=>api.void(token,choice.id));setChoice(null);updated();}
    catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  return <>
    <Heading>الحركات</Heading>
    {Boolean(skipped)&&<Notice warning text={`في ${skipped} حركات ببيانات غير مكتملة ومش ظاهرة هنا.`}/>}
    {!rows.length&&<View style={s.card}><T style={s.muted}>لسه مفيش حركات مسجلة.</T></View>}
    {rows.slice(0,count).map((r,i)=><Row key={r.id||i} row={r} onVoid={role==='owner'&&r.id ? x=>{setError('');setChoice(x);} : undefined} onReceipt={x=>{setIx(0);setImageError(false);setImage(x);}}/>)}
    {rows.length>count&&<Button title="عرض المزيد" variant="secondary" onPress={()=>setCount(count+30)}/>}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={()=>!busy&&setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>تأكيد إلغاء الحركة</Heading>
      {choice&&<T>إلغاء {kindLabel(choice.kind)} بمبلغ {cash(choice.cents)} على {choice.account} بتاريخ {choice.date}؟</T>}
      <T style={s.muted}>الحركة هتتنقل لسجل الحركات الملغاة، والرصيد هيتعدل.</T>
      <Notice text={error}/><View style={s.horizontal}><Button style={s.fill} variant="danger" title={busy?'جارٍ الإلغاء…':'تأكيد الإلغاء'} disabled={busy} onPress={confirm}/><Button style={s.fill} variant="secondary" title="رجوع" disabled={busy} onPress={()=>setChoice(null)}/></View>
    </View></View></Modal>
    <Modal transparent animationType="fade" visible={Boolean(image)} onRequestClose={()=>setImage(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>إيصال الحركة</Heading>
      {image&&<>{imageError ? <Notice text="تعذّر عرض الإيصال."/> : <Image accessibilityLabel="صورة الإيصال" style={s.receipt} resizeMode="contain" onError={()=>setImageError(true)} source={{uri:api.receiptURL(image.id,ix),headers:{Authorization:'Bearer '+token},cache:'reload'}}/>}
        <Picks title="الإيصالات" value={ix} options={Array.from({length:image.receipts},(_,i)=>({id:i,name:String(i+1)}))} onSelect={i=>{setImageError(false);setIx(i);}}/>
      </>}
      <Button title="إغلاق" variant="secondary" onPress={()=>setImage(null)}/>
    </View></View></Modal>
  </>;
}

function Opening({accounts,token,run,updated}) {
  const {s}=useTheme();
  const [values,setValues]=useState({}), [saved,setSaved]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState('');
  async function save(a) {
    const raw=values[a.name]??(a.opening==null?'':String(a.opening/100));
    const cents=parseCents(raw);
    if(cents===null){setSaved('');setError('اكتب مبلغ صحيح، أو ٠ للحساب اللي من غير رصيد افتتاحي.');return;}
    setSaved('');setError('');setBusy(a.name);
    try{await run(()=>api.opening(token,a.name,cents));setSaved(`تم حفظ الرصيد الافتتاحي: ${a.name}`);updated();}
    catch(e){setError(errorText(e));}
    finally{setBusy('');}
  }
  return <><Heading>الأرصدة الافتتاحية</Heading><T style={s.muted}>اكتب ٠ للحساب اللي من غير رصيد افتتاحي. احفظ كل حساب لوحده.</T><Notice text={error}/>{saved&&<Notice warning text={saved}/>}
    {accounts.filter(a=>a.name).map(a=><View key={a.name} style={s.card}><Field label={a.name} value={values[a.name]??(a.opening==null?'':String(a.opening/100))} keyboardType="decimal-pad" placeholder="0.00" onChangeText={v=>setValues(x=>({...x,[a.name]:v}))}/><Button title={busy===a.name?'جارٍ الحفظ…':'حفظ الرصيد'} disabled={Boolean(busy)} onPress={()=>save(a)}/></View>)}
  </>;
}

function Add({accounts,sources,token,run,done}) {
  const {s}=useTheme();
  const [kind,setKind]=useState('in'), [account,setAccount]=useState(''), [source,setSource]=useState(''), [amount,setAmount]=useState(''), [date,setDate]=useState(()=>cairoDate()), [note,setNote]=useState('');
  const [photos,setPhotos]=useState([]), [error,setError]=useState(''), [busy,setBusy]=useState(false), [addingPhoto,setAddingPhoto]=useState(false);
  const pending=useRef(null);
  const blocked=busy||addingPhoto;
  const pick=async camera=>{
    if(photos.length>=4 || blocked) return;
    setError('');setAddingPhoto(true);
    try {
      if(camera && !(await Picker.requestCameraPermissionsAsync()).granted){setError('اسمح للتطبيق باستخدام الكاميرا من الإعدادات.');return;}
      const options={mediaTypes:['images'],allowsEditing:false,quality:0.9};
      const result=camera?await Picker.launchCameraAsync(options):await Picker.launchImageLibraryAsync(options);
      if(result.canceled)return;
      const a=result.assets[0];
      const context=ImageManipulator.manipulate(a.uri);
      if(a.width>1600 || a.height>1600) context.resize(a.width>=a.height?{width:1600}:{height:1600});
      const rendered=await context.renderAsync();
      const out=await rendered.saveAsync({format:SaveFormat.JPEG,compress:0.76,base64:true});
      if (!out.base64 || out.base64.length>5592408){setError(errorText(new APIError('INVALID_IMAGE')));return;}
      setPhotos(xs=>[...xs,{id:randomUUID(),uri:out.uri,base64:out.base64}]);
    } catch(e){setError('تعذّر تجهيز الصورة. جرّب صورة تانية.');}
    finally{setAddingPhoto(false);}
  };
  async function submit(){
    if(blocked)return;
    const cents=parseCents(amount), day=latin(date).trim();
    if(!cents||!account||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>cairoDate()||(kind==='in'&&!source)||(kind==='out'&&!note.trim())){setError('راجع المبلغ والتاريخ والحساب. المصدر مطلوب للوارد، والملاحظة مطلوبة للمصروف.');return;}
    const fingerprint=JSON.stringify([kind,account,source,cents,day,note,photos.map(p=>p.id)]);
    if(pending.current && pending.current.fingerprint!==fingerprint && pending.current.uncertain){setError('مش واضح إن كانت الحركة السابقة اتسجلت. راجع الحركات قبل تغيير البيانات.');return;}
    if(pending.current?.fingerprint!==fingerprint){pending.current={fingerprint,id:randomUUID()};}
    setBusy(true);setError('');
    try{await run(()=>api.add(token,{id:pending.current.id,date:day,kind,cents,account,source:kind==='in'?source:'',note,images:kind==='out'?photos.map(p=>p.base64):[]}));pending.current=null;done();}
    catch(e){pending.current.uncertain=pending.current.uncertain||['OFFLINE','TIMEOUT','INTERNAL_ERROR'].includes(e.code);setError(errorText(e));}
    finally{setBusy(false);}
  }
  const changeKind = k=>{setKind(k);if(k==='in')setPhotos([]);};
  return <><Heading>تسجيل حركة</Heading><Notice text={error}/><View style={s.card}>
    <Picks title="نوع الحركة" options={[{id:'in',name:'تسجيل وارد'},{id:'out',name:'تسجيل مصروف'}]} value={kind} onSelect={k=>!blocked&&changeKind(k)}/>
    <Field label="المبلغ (ج.م)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" editable={!blocked}/>
    <Field label="التاريخ (YYYY-MM-DD)" value={date} onChangeText={v=>setDate(latin(v))} maxLength={10} autoCorrect={false} editable={!blocked}/>
    <Picks title={kind==='in'?'إلى حساب':'من حساب'} options={accounts.filter(a=>a.name).map(a=>({id:a.name,name:a.name}))} value={account} onSelect={x=>!blocked&&setAccount(x)}/>
    {kind==='in'&&<Picks title="مصدر الوارد" options={sources.map(x=>({id:x,name:x}))} value={source} onSelect={x=>!blocked&&setSource(x)}/>}
    <Field label={kind==='out'?'ملاحظة (مطلوبة)':'ملاحظة (اختيارية)'} style={s.note} value={note} onChangeText={setNote} multiline maxLength={500} editable={!blocked}/>
    {kind==='out'&&<><Heading>الإيصالات</Heading><T style={s.muted}>اختياري: حتى ٤ صور</T>
      <View style={[s.horizontal,s.wrap]}><Button title="تصوير إيصال" variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(true)}/><Button title="اختيار صورة" variant="secondary" disabled={blocked||photos.length>=4} onPress={()=>pick(false)}/></View>
      {photos.length>0&&<View style={[s.horizontal,s.wrap]}>{photos.map((p,i)=><View key={p.id} style={s.field}><Image accessibilityLabel={`إيصال ${i+1}`} source={{uri:p.uri}} style={s.preview}/><Button title="حذف" variant="secondary" disabled={blocked} onPress={()=>setPhotos(xs=>xs.filter(x=>x.id!==p.id))}/></View>)}</View>}
    </>}
    <Button title={busy?'جارٍ التسجيل…':'حفظ الحركة'} disabled={blocked} onPress={submit}/>
  </View></>;
}
