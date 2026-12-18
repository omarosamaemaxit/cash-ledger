import React,{useCallback,useEffect,useState} from 'react';
import { Modal,View } from 'react-native';
import { useTheme } from './theme';
import { Button,Field,Heading,Notice,Picks,Spinner,T } from './ui';
import { errorText, ROLE_LABELS } from './contract.mjs';

const TITLES = { password:'تغيير كلمة السر', deactivate:'إيقاف الحساب', reactivate:'إعادة تفعيل الحساب', delete:'حذف الحساب' };
const DONE = { password:'تم تغيير كلمة السر وإلغاء الجلسة السابقة.', deactivate:'تم إيقاف الحساب.', reactivate:'تمت إعادة تفعيل الحساب.', delete:'تم حذف الحساب.' };

export default function Users({api,token,run,owner}) {
  const {s}=useTheme();
  const [rows,setRows]=useState(null), [error,setError]=useState(''), [busy,setBusy]=useState(false), [choice,setChoice]=useState(null);
  const [name,setName]=useState(''), [username,setUsername]=useState(''), [role,setRole]=useState('member'), [password,setPassword]=useState('');
  const [newPassword,setNewPassword]=useState(''), [modalError,setModalError]=useState(''), [done,setDone]=useState('');
  const load=useCallback(async()=>{
    try{setRows((await run(()=>api.users(token))).users);setError('');}
    catch(e){setError(errorText(e));}
  },[api,token]);
  useEffect(()=>{void load();},[load]);
  async function create(){
    if(busy)return;
    setBusy(true);setError('');setDone('');
    try{await run(()=>api.createUser(token,{name,username,role,password}));setName('');setUsername('');setPassword('');setRole('member');setDone('تم إنشاء الحساب.');await load();}
    catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  async function confirm(){
    if(busy||!choice)return;
    setBusy(true);setModalError('');setDone('');
    const id=choice.user.id, kind=choice.kind;
    try{
      if(kind==='deactivate')await run(()=>api.deactivateUser(token,id));
      else if(kind==='reactivate')await run(()=>api.reactivateUser(token,id));
      else if(kind==='delete')await run(()=>api.deleteUser(token,id));
      else await run(()=>api.resetUser(token,id,newPassword));
      setDone(DONE[kind]);
      setChoice(null);setNewPassword('');await load();
    }catch(e){setModalError(errorText(e));}
    finally{setBusy(false);}
  }
  const pick=(kind,user)=>{setModalError('');setNewPassword('');setChoice({kind,user});};
  return <><Heading>إدارة المستخدمين</Heading><Notice text={error} onRetry={rows?undefined:load}/>{done&&<Notice warning text={done}/>}
    <View style={s.card}>
      <Heading>حساب جديد</Heading>
      <Field label="الاسم الظاهر" value={name} onChangeText={setName} maxLength={80}/>
      <Field label="اسم المستخدم الجديد" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={32}/>
      <Field label="كلمة سر الحساب الجديد" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256}/>
      <Picks title="الصلاحية" value={role} onSelect={setRole} options={[{id:'owner',name:ROLE_LABELS.owner},{id:'member',name:ROLE_LABELS.member},{id:'viewer',name:ROLE_LABELS.viewer}]}/>
      <T style={s.small}>المالك: كل حاجة. العضو: يسجّل الحركات والأرصدة الافتتاحية، من غير إلغاء. القارئ: قراءة فقط.</T>
      <Button title="إنشاء حساب" onPress={create} disabled={busy||!name.trim()||!username.trim()||!password}/>
    </View>
    {!rows&&!error&&<Spinner/>}
    {rows?.map(user=><View key={user.id} style={s.card}>
      <T style={s.label}>{user.name}</T>
      <T style={s.muted}>{user.username} · {ROLE_LABELS[user.role]||user.role} · {user.active?'نشط':'موقوف'}</T>
      {user.username!==owner&&<View style={[s.horizontal,s.wrap]}>
        {user.active&&<Button title="تغيير كلمة السر" variant="secondary" onPress={()=>pick('password',user)}/>}
        {user.active
          ? <Button title="إيقاف الحساب" variant="danger" onPress={()=>pick('deactivate',user)}/>
          : <Button title="إعادة التفعيل" variant="secondary" onPress={()=>pick('reactivate',user)}/>}
        <Button title="حذف الحساب" variant="danger" onPress={()=>pick('delete',user)}/>
      </View>}
    </View>)}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={()=>!busy&&setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{TITLES[choice?.kind]||''}</Heading>
      {choice&&<T>{choice.user.name} · {choice.user.username}</T>}
      {choice?.kind==='password'&&<Field label="كلمة السر الجديدة" value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256}/>}
      {choice?.kind==='deactivate'&&<T>هيتم تسجيل خروج المستخدم ومنعه من تسجيل الدخول.</T>}
      {choice?.kind==='reactivate'&&<T>هيتمكن المستخدم من تسجيل الدخول تاني بنفس كلمة السر.</T>}
      {choice?.kind==='delete'&&<T>هيتحذف الحساب نهائياً. مسموح فقط لو الحساب مالوش حركات ولا أرصدة افتتاحية ولا مصادر؛ لو له بيانات السيرفر هيرفض ويطلب منك الإيقاف بدل الحذف.</T>}
      <Notice text={modalError}/><View style={s.horizontal}>
        <Button title="تأكيد" style={s.fill} variant={choice?.kind==='reactivate'||choice?.kind==='password'?'primary':'danger'} disabled={busy||(choice?.kind==='password'&&!newPassword)} onPress={confirm}/>
        <Button title="رجوع" style={s.fill} variant="secondary" disabled={busy} onPress={()=>{setChoice(null);setNewPassword('');}}/>
      </View>
    </View></View></Modal>
  </>;
}
