import React,{useCallback,useEffect,useState} from 'react';
import { Modal,View } from 'react-native';
import { useTheme } from './theme';
import { Button,Field,Heading,Notice,Picks,Spinner,T } from './ui';

const TITLE = { password:'users.changePassword', deactivate:'users.deactivate', reactivate:'users.reactivate', delete:'users.delete', role:'users.changeRole' };
const DONE = { password:'users.passwordChanged', deactivate:'users.deactivated', reactivate:'users.reactivated', delete:'users.deleted', role:'users.roleChanged' };

export default function Users({api,token,run,owner,onRoleChanged}) {
  const {s,t,msg}=useTheme();
  const [rows,setRows]=useState(null), [error,setError]=useState(''), [busy,setBusy]=useState(false), [choice,setChoice]=useState(null);
  const [name,setName]=useState(''), [username,setUsername]=useState(''), [role,setRole]=useState('member'), [password,setPassword]=useState('');
  const [newPassword,setNewPassword]=useState(''), [modalError,setModalError]=useState(''), [done,setDone]=useState(''), [nextRole,setNextRole]=useState('member');
  const roleLabel = r => r==='owner'?t('users.owner'):r==='viewer'?t('users.viewer'):t('users.member');
  const load=useCallback(async()=>{
    try{setRows((await run(()=>api.users(token))).users);setError('');}
    catch(e){setError(e.code||'REQUEST_ERROR');}
  },[api,token]);
  useEffect(()=>{void load();},[load]);
  async function create(){
    if(busy)return;
    setBusy(true);setError('');setDone('');
    try{await run(()=>api.createUser(token,{name,username,role,password}));setName('');setUsername('');setPassword('');setRole('member');setDone('users.created');await load();}
    catch(e){setError(e.code||'REQUEST_ERROR');}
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
      else if(kind==='role')await run(()=>api.changeUserRole(token,id,nextRole));
      else await run(()=>api.resetUser(token,id,newPassword));
      setDone(DONE[kind]);
      setChoice(null);setNewPassword('');
      // Changing the role of the account that is signed in here: the screens that depend on it
      // (this owner-only list, the add tab) have to hear what the server now says, and this list
      // is no longer theirs to read.
      if(kind==='role'&&choice.user.username===owner)onRoleChanged?.();
      else await load();
    }catch(e){setModalError(e.code||'REQUEST_ERROR');}
    finally{setBusy(false);}
  }
  const pick=(kind,user)=>{setModalError('');setNewPassword('');setNextRole(user.role);setChoice({kind,user});};
  // The list knows every account, so the one case the server would refuse is visible before it is
  // tried: the last owner cannot be demoted, and the screen says why instead of failing quietly.
  const ownerCount=(rows||[]).filter(u=>u.active&&u.role==='owner').length;
  const lastOwner=choice?.kind==='role'&&choice.user.active&&choice.user.role==='owner'&&ownerCount<=1&&nextRole!=='owner';
  return <><Heading>{t('users.title')}</Heading><Notice text={msg(error)} onRetry={rows?undefined:load}/>{done?<Notice warning text={t(done)}/>:null}
    <View style={s.card}>
      <Heading>{t('users.new')}</Heading>
      <Field label={t('users.displayName')} value={name} onChangeText={setName} maxLength={80}/>
      <Field label={t('users.username')} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={32}/>
      <Field label={t('users.password')} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256}/>
      <Picks title={t('users.role')} value={role} onSelect={setRole} options={[{id:'owner',name:t('users.owner')},{id:'member',name:t('users.member')},{id:'viewer',name:t('users.viewer')}]}/>
      <T style={s.small}>{t('users.roleHint')}</T>
      <Button title={t('users.create')} onPress={create} disabled={busy||!name.trim()||!username.trim()||!password}/>
    </View>
    {!rows&&!error&&<Spinner/>}
    {rows?.map(user=><View key={user.id} style={s.card}>
      <T style={s.label}>{user.name}</T>
      <T style={s.muted}>{user.username} · {roleLabel(user.role)} · {user.active?t('users.active'):t('users.inactive')}</T>
      <View style={[s.horizontal,s.wrap]}>
        <Button title={t('users.changeRole')} variant="secondary" disabled={busy} onPress={()=>pick('role',user)}/>
        {user.username!==owner&&<>
          {user.active&&<Button title={t('users.changePassword')} variant="secondary" onPress={()=>pick('password',user)}/>}
          {user.active
            ? <Button title={t('users.deactivate')} variant="danger" onPress={()=>pick('deactivate',user)}/>
            : <Button title={t('users.reactivate')} variant="secondary" onPress={()=>pick('reactivate',user)}/>}
          <Button title={t('users.delete')} variant="danger" onPress={()=>pick('delete',user)}/>
        </>}
      </View>
    </View>)}
    <Modal transparent animationType="fade" visible={Boolean(choice)} onRequestClose={()=>!busy&&setChoice(null)}><View style={s.modal}><View style={s.modalCard}>
      <Heading>{choice?t(TITLE[choice.kind]):''}</Heading>
      {choice&&<T>{choice.user.name} · {choice.user.username}</T>}
      {choice?.kind==='role'&&<>
        <T style={s.muted}>{t('users.roleNow',{role:roleLabel(choice.user.role)})}</T>
        <Picks title={t('users.role')} value={nextRole} onSelect={setNextRole} options={[{id:'owner',name:t('users.owner')},{id:'member',name:t('users.member')},{id:'viewer',name:t('users.viewer')}]}/>
        <T style={s.small}>{t('users.roleAsk')}</T>
        {lastOwner?<Notice warning text={t('users.lastOwner')}/>:null}
      </>}
      {choice?.kind==='password'&&<Field label={t('users.newPassword')} value={newPassword} onChangeText={setNewPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={256}/>}
      {choice?.kind==='deactivate'&&<T>{t('users.deactivateHint')}</T>}
      {choice?.kind==='reactivate'&&<T>{t('users.reactivateHint')}</T>}
      {choice?.kind==='delete'&&<T>{t('users.deleteHint')}</T>}
      <Notice text={msg(modalError)}/><View style={s.horizontal}>
        <Button title={t('users.confirm')} style={s.fill} variant={choice?.kind==='reactivate'||choice?.kind==='password'||choice?.kind==='role'?'primary':'danger'} disabled={busy||(choice?.kind==='password'&&!newPassword)||lastOwner||(choice?.kind==='role'&&nextRole===choice.user.role)} onPress={confirm}/>
        <Button title={t('common.back')} style={s.fill} variant="secondary" disabled={busy} onPress={()=>{setChoice(null);setNewPassword('');}}/>
      </View>
    </View></View></Modal>
  </>;
}
