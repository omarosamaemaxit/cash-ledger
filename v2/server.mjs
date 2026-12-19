import { once } from 'node:events';
import { isAbsolute } from 'node:path';
import { connect, migrate } from './db.mjs';
import { PgLedger } from './ledger.mjs';
import { startRecurringPoster } from './recurring.mjs';
import { DiskReceipts } from '../src/state.mjs';
import { httpServer } from '../src/http.mjs';
import { trustedPeers } from '../src/login-guard.mjs';
import { loadWebApp } from '../src/webapp.mjs';

const pool=connect();
let service;
try {
  const e=process.env, port=Number(e.PORT), host=e.BIND_HOST;
  if(!port||!Number.isInteger(port)||port>65535||port<1||!host||!isAbsolute(e.DATA_DIR||'')||!['true','false'].includes(e.ENABLE_WRITES))throw Error('CONFIG_INVALID');
  const receipts=new DiskReceipts(e.DATA_DIR);await receipts.init();
  const proxies=trustedPeers(e.TRUSTED_PROXY_IPS);
  // The browser build of the same app, served on this port beside the API. A release whose image
  // carries no build simply has no /app: the API, /privacy and the phone are unaffected.
  // WEB_DIR wins when set. Otherwise the image's layout (/app/web/dist) and the checkout's
  // (app/web/dist) are both tried, so a local run serves the app without any extra setting.
  const web=[e.WEB_DIR||new URL('../web/dist/',import.meta.url).pathname,
    e.WEB_DIR||new URL('../app/web/dist/',import.meta.url).pathname].map(loadWebApp).find(Boolean)||null;
  await migrate(pool);
  const ledger=new PgLedger({pool,receipts,writes:e.ENABLE_WRITES==='true'});
  // Recurring rules post from here, on the server, so they happen whether his phone is on or not.
  const stopPoster=startRecurringPoster({pool,writes:ledger.writes,log:console});
  service=httpServer(ledger,console,undefined,undefined,proxies,web);
  const listening=once(service,'listening');service.listen(port,host);await listening;
  console.log(`Cash Ledger v2 on Postgres at ${host}:${port}; writes ${ledger.writes?'enabled':'disabled'}; web app ${web?'at /app':'not built'}`);
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{stopPoster();service.close(()=>pool.end());});
} catch(error) {
  console.error(JSON.stringify({error:error.message==='CONFIG_INVALID'?'CONFIG_INVALID':'STARTUP_FAILED',dbCode:error.code}));
  await pool.end();process.exitCode=1;
}
