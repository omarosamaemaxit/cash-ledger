import http from 'node:http';
import https from 'node:https';
const tls = Boolean(process.env.TLS_CERT_FILE);
const client = tls ? https : http;
const host = process.env.BIND_HOST === '::' ? '::1' : process.env.BIND_HOST === '0.0.0.0' ? '127.0.0.1' : process.env.BIND_HOST;
const request = client.get({ hostname: host, port: Number(process.env.PORT), path: process.env.HEALTH_PATH || '/healthz', timeout: 2000,
  ...(tls ? { rejectUnauthorized: false } : {}), // In-container liveness only; mobile clients must validate TLS.
}, res => { res.resume(); process.exitCode = res.statusCode === 200 ? 0 : 1; });
request.on('timeout', () => request.destroy());
request.on('error', () => { process.exitCode = 1; });
