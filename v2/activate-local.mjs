// Local fallback for the original APK: work over the service container's loopback only.
import { userId, pinPolicy } from './format.mjs';
function hidden(prompt) {
  const input=process.stdin, output=process.stderr;
  if(!input.isTTY||!output.isTTY)throw Error('Interactive terminal required. Do not pass secrets in command arguments.');
  return new Promise((resolve,reject)=>{
    let text='';output.write(prompt);input.setRawMode(true);input.resume();
    function done(error) {
      input.removeListener('data',onInput);input.setRawMode(false);input.pause();output.write('\n');
      if(error)reject(error);else resolve(text);
    }
    function onInput(chunk) {
      for(const c of chunk.toString('utf8')){
        if(c==='\x03'||c==='\x04'){done(Error('Cancelled'));return;}
        if(c==='\r'||c==='\n'){done();return;}
        if(c==='\x7f'||c==='\b'){text=text.slice(0,-1);continue;}
        if(/[a-z0-9]/i.test(c)&&text.length<64)text+=c;
      }
    }
    input.on('data',onInput);
  });
}
try {
  const [account,extra]=process.argv.slice(2);
  if(!userId(account)||extra)throw Error('Pass only the account ID (omar, ahmed, or member3).');
  const code=await hidden('One-time enrollment code (hidden): ');
  const pin=await hidden('New PIN, 8–12 digits (hidden): '), repeat=await hidden('Repeat new PIN (hidden): ');
  if(pin!==repeat||!pinPolicy(pin))throw Error('PINs must match and meet the policy: 8–12 digits, not repetitive or sequential.');
  if(!/^[a-f0-9]{32}$/i.test(code))throw Error('Invalid code format.');
  const base='http://127.0.0.1:'+Number(process.env.PORT||6100);
  const result=await fetch(base+'/v1/auth/activate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({account,pin,code}),signal:AbortSignal.timeout(18_000)});
  const json=await result.json();
  if(!result.ok||!json.token)throw Error(json.code||'ACTIVATION_FAILED');
  await fetch(base+'/v1/auth/logout',{method:'POST',headers:{authorization:'Bearer '+json.token},signal:AbortSignal.timeout(10_000)}).catch(()=>{});
  console.log('Enrollment finished. Sign in from the mobile app with the new PIN.');
}catch(e){console.error(e.message);process.exitCode=1;}
