#!/usr/bin/env node
// Rewrites the download block in README.md from the public release index that
// the Instinct release job keeps on Google Drive. No credentials needed: the
// index file is shared "anyone with the link".
//
// Environment:
//   RELEASE_INDEX_URL   public download URL of cash-ledger-releases.json
//   RELEASE_INDEX_FILE  local path instead of a URL (for testing)
//   README_PATH         defaults to README.md

import { readFileSync, writeFileSync } from 'node:fs';

const START = '<!-- releases:start -->';
const END = '<!-- releases:end -->';
const MAX = 5;
const README = process.env.README_PATH || 'README.md';

async function loadIndex() {
  const local = process.env.RELEASE_INDEX_FILE;
  if (local) return JSON.parse(readFileSync(local, 'utf8'));

  const url = process.env.RELEASE_INDEX_URL;
  if (!url) throw new Error('set RELEASE_INDEX_URL (or RELEASE_INDEX_FILE for a local run)');

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`index fetch failed: HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('index is not JSON (a Drive confirmation page was served instead)');
  }
}

function humanSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').trim();
}

function renderBlock(releases) {
  const rows = releases.map((r) => {
    const label = `${cell(r.version)} (${cell(r.versionCode)})`;
    const date = cell(r.builtAt).slice(0, 10);
    const size = humanSize(r.size);
    return `| ${label} | ${date} | ${size} | [تنزيل APK](${r.url}) |`;
  });

  return [
    START,
    '### تحميل التطبيق / Download the app (APK)',
    '',
    '| النسخة | التاريخ | الحجم | التحميل |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    `آخر ${MAX} نسخ محفوظة على Google Drive. الأقدم بيتمسح لوحده. / The newest ${MAX} builds, older ones are removed automatically.`,
    END,
  ].join('\n');
}

function applyBlock(readme, block) {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start !== -1 && end > start) {
    return readme.slice(0, start) + block + readme.slice(end + END.length);
  }

  // No markers yet: place the block right under the title paragraph.
  const lines = readme.split('\n');
  const title = lines.findIndex((line) => line.startsWith('# '));
  if (title === -1) return `${block}\n\n${readme}`;
  let i = title + 1;
  while (i < lines.length && lines[i].trim() === '') i += 1; // blank line after the title
  while (i < lines.length && lines[i].trim() !== '') i += 1; // the intro paragraph
  return [...lines.slice(0, i), '', block, ...lines.slice(i)].join('\n');
}

async function main() {
  let index;
  try {
    index = await loadIndex();
  } catch (error) {
    // Keep the last good README rather than failing the job every hour.
    console.log(`::warning::${error.message}; README left unchanged`);
    return;
  }

  const releases = (Array.isArray(index.releases) ? index.releases : [])
    .filter((r) => r && r.version && Number.isFinite(Number(r.versionCode)) && /^https?:\/\//.test(r.url || ''))
    .sort((a, b) => Number(b.versionCode) - Number(a.versionCode))
    .slice(0, MAX);

  if (releases.length === 0) {
    console.log('::warning::the release index has no usable entries; README left unchanged');
    return;
  }

  const before = readFileSync(README, 'utf8');
  const after = applyBlock(before, renderBlock(releases));
  if (after === before) {
    console.log('README already current');
    return;
  }

  writeFileSync(README, after);
  console.log(`README updated with ${releases.length} release(s): ${releases.map((r) => r.version).join(', ')}`);
}

await main();
