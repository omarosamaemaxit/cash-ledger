import test from 'node:test';
import assert from 'node:assert/strict';
import { privacyHtml, privacyContact } from '../../src/privacy.mjs';

// The page each host serves: its contact address is theirs, and nothing is baked into the code.
test('with no contact the page carries no address and asks for the administrator instead',()=>{
  const page=privacyHtml('');
  assert.equal(page.includes('mailto'),false);
  assert.doesNotMatch(page, /[\w.+-]+@[\w-]+\.[\w.]+/);
  assert.match(page, /system administrator/);
  assert.match(page, /مسؤول النظام/);
  assert.equal(privacyHtml(undefined).includes('mailto'),false);
  assert.equal(privacyHtml('   ').includes('mailto'),false);
});

test('a configured contact appears in both languages and in the footer, escaped',()=>{
  const page=privacyHtml('ledger@example.com');
  assert.equal(page.split('mailto:ledger@example.com').length-1,3);
  const hostile=privacyHtml('"><script>alert(1)</script>');
  assert.equal(hostile.includes('<script>alert'),false);
  assert.ok(hostile.includes('&quot;&gt;&lt;script&gt;'));
});

test('a contact longer than the limit, or with control characters, is ignored',()=>{
  assert.equal(privacyContact('x'.repeat(121)),null);
  assert.equal(privacyContact('a@b\nc'),null);
  assert.equal(privacyContact(' a@b.c '),'a@b.c');
});
