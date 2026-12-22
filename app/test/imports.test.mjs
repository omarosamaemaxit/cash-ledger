import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The phone and the browser resolve an extensionless import differently: Metro tries its own list
// of extensions and esbuild tries another. When two files share a base name, each bundler can pick
// a different one - 2.10.0 shipped a screen that imported './date-picker' and got the .mjs maths
// module on the phone, so the component it drew did not exist and the app closed on that screen.
// One name per file, in the whole app, is what keeps the two bundlers honest.

const here = dirname(fileURLToPath(import.meta.url));
const roots = [resolve(here, '../src'), resolve(here, '..')];
const extensions = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json'];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist' || entry === 'android' || entry === 'ios') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (extensions.includes(entry.slice(entry.lastIndexOf('.')))) out.push(full);
  }
  return out;
}

const files = walk(resolve(here, '../src')).concat(walk(resolve(here, '../web')));
const byBase = new Map();
for (const file of files) {
  const base = file.slice(0, file.lastIndexOf('.'));
  if (!byBase.has(base)) byBase.set(base, []);
  byBase.get(base).push(file);
}
const clashes = [...byBase.values()].filter(group => group.length > 1).map(group => group.map(f => relative(here, f)));

test('no two source files share a base name, so both bundlers resolve the same module', () => {
  assert.deepEqual(clashes, []);
});

test('every relative import in the app points at a file that exists', () => {
  const importers = files.filter(file => /\.(jsx?|mjs)$/.test(file));
  const missing = [];
  for (const file of importers) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/from\s+'(\.{1,2}\/[^']+)'/g)) {
      const spec = match[1];
      const target = resolve(dirname(file), spec);
      const candidates = [target, ...extensions.map(ext => target + ext)];
      if (!candidates.some(candidate => { try { return statSync(candidate).isFile(); } catch { return false; } })) {
        missing.push(`${relative(here, file)} -> ${spec}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
