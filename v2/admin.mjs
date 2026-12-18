import { connect,tx,writeLock } from './db.mjs';
import { PgLedger } from './ledger.mjs';
import { normalizeUsername } from './password.mjs';

function hidden(prompt) {
  const input=process.stdin, output=process.stderr;
  if(!input.isTTY||!output.isTTY)throw Error('Use a private interactive terminal. Do not pass passwords in command arguments.');
  return new Promise((resolve,reject)=>{
    let text='';input.setRawMode(true);input.resume();output.write(prompt);input.setEncoding('utf8');
    function done(error) {
      input.removeListener('data',onInput);input.setRawMode(false);input.pause();output.write('\n');
      if(error)reject(error);else resolve(text);
    }
    function onInput(chunk) {
      for(const c of chunk){
        if(c==='\x03'||c==='\x04'||c==='\x1b'){done(Error('Cancelled'));return;}
        if(c==='\r'||c==='\n'){done();return;}
        if(c==='\x7f'||c==='\b'){text=[...text].slice(0,-1).join('');continue;}
        if(text.length<260)text+=c;
      }
    }
    input.on('data',onInput);
  });
}
const [verb,operator,label,extra]=process.argv.slice(2);
const pool=connect();
try {
  if(verb==='bootstrap-owner'&&operator&&label&&!extra) {
    const password=await hidden('Owner password (hidden): ');
    if(password!==await hidden('Repeat owner password (hidden): '))throw Error('Passwords do not match.');
    const u=await new PgLedger({pool}).bootstrap({username:operator,name:label,password});
    console.log(`Owner account created: ${u.username}`);
  } else if(verb==='add-source'&&normalizeUsername(operator)&&label?.trim()&&!extra&&label.trim().length<=100) {
    await tx(pool,async db=>{
      await writeLock(db);
      const actor=(await db.query("SELECT id FROM users WHERE active AND role='owner' AND username=$1",[normalizeUsername(operator)])).rows[0];
      if(!actor)throw Error('Active owner username required');
      const result=await db.query('INSERT INTO sources(name,display_order) SELECT $1, COALESCE(max(display_order),0)+1 FROM sources ON CONFLICT(name) DO NOTHING',[label.trim()]);
      if(result.rowCount)await db.query('INSERT INTO source_admin_events(source_name,actor_id,happened_at) VALUES($1,$2,now())',[label.trim(),actor.id]);
    });
    console.log('Source available to users.');
  }else{
    throw Error('Usage: admin.mjs bootstrap-owner <username> <display name> | add-source <owner username> <source name>');
  }
}catch(e){console.error(e.code==='PASSWORD_POLICY'?'Use a strong passphrase of 12 to 128 characters; avoid obvious or repeated passwords.':e.code||e.message);process.exitCode=1;}
finally{await pool.end();}
