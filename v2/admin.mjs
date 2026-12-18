import { connect,tx,writeLock } from './db.mjs';
import { PgLedger } from './ledger.mjs';
const [verb,value,extra]=process.argv.slice(2);
const pool=connect();
try {
  if(verb==='issue-enrollment'&&value&&!extra){
    if(!process.stdout.isTTY)throw Error('TTY_REQUIRED');
    const info=await new PgLedger({pool}).issue(value);
    console.log('One-time enrollment code, private, expires at '+info.expiresAt+': '+info.code);
  }else if(verb==='add-source'&&value?.trim()&&!extra&&value.trim().length<=100){
    await tx(pool,async db=>{
      await writeLock(db);
      await db.query('INSERT INTO sources(name,display_order) SELECT $1, COALESCE(max(display_order),0)+1 FROM sources ON CONFLICT(name) DO NOTHING',[value.trim()]);
    });
    console.log('Source available to users.');
  }else{throw Error('USE_ISSUE_ENROLLMENT_OR_ADD_SOURCE');}
}catch(e){console.error(e.code||e.message);process.exitCode=1;}
finally{await pool.end();}
