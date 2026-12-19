import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeDocument, documentName, isPdf, validateAdd } from '../format.mjs';
import { MAX_DOCUMENT } from '../../src/ledger-primitives.mjs';

const CLOCK = Date.parse('2026-12-18T20:00:00Z');
const id = '0b7d6f2e-1c3a-4d5e-8f90-112233445566';
const jpeg = Buffer.from([255, 216, 255, 224, 1, 2, 255, 217]).toString('base64');
const entry = over => ({ id, cents: 2500, date: '2026-12-18', kind: 'in', account: 'الخزنة', source: 'تحويل', note: '', images: [], ...over });

test('money in needs a source, money out needs a reason or a note', () => {
  assert.doesNotThrow(() => validateAdd(entry(), CLOCK));
  assert.throws(() => validateAdd(entry({ source: '' }), CLOCK), { code: 'INVALID_TRANSACTION' });
  assert.throws(() => validateAdd(entry({ source: '   ' }), CLOCK), { code: 'INVALID_TRANSACTION' });
  // Money out with a reason from the list and no note is complete.
  assert.doesNotThrow(() => validateAdd(entry({ kind: 'out', source: 'بوفيه', note: '', images: [jpeg] }), CLOCK));
  // Money out with only a note still works, exactly as before this release.
  assert.doesNotThrow(() => validateAdd(entry({ kind: 'out', source: '', note: 'تاكسي' }), CLOCK));
  assert.throws(() => validateAdd(entry({ kind: 'out', source: '', note: '  ' }), CLOCK), { code: 'INVALID_TRANSACTION' });
  // A label longer than the list allows is refused.
  assert.throws(() => validateAdd(entry({ kind: 'out', source: 'x'.repeat(101), note: '' }), CLOCK), { code: 'INVALID_TRANSACTION' });
  assert.doesNotThrow(() => validateAdd(entry({ kind: 'out', source: 'x'.repeat(100), note: '' }), CLOCK));
});

test('receipts belong to money out only, and every receipt must be a JPEG', () => {
  assert.doesNotThrow(() => validateAdd(entry({ kind: 'out', note: 'بوفيه', images: [jpeg] }), CLOCK));
  assert.throws(() => validateAdd(entry({ kind: 'in', images: [jpeg] }), CLOCK), { code: 'INVALID_TRANSACTION' });
  assert.throws(() => validateAdd(entry({ kind: 'out', note: 'x', images: ['not-a-jpeg'] }), CLOCK), { code: 'INVALID_IMAGE' });
});

test('a document must be a real PDF, within the size the ledger accepts', () => {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64)]);
  assert.equal(isPdf(pdf), true);
  assert.doesNotThrow(() => decodeDocument(pdf.toString('base64')));
  assert.equal(isPdf(Buffer.from('GIF89a....')), false);
  assert.equal(isPdf(Buffer.from('%PDF')), false);
  assert.equal(isPdf(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX_DOCUMENT)])), false);
  assert.throws(() => decodeDocument(''), { code: 'INVALID_DOCUMENT' });
  assert.throws(() => decodeDocument('aGVsbG8gd29ybGQ='), { code: 'INVALID_DOCUMENT' });
  // The name is a label, never a path, and control characters are not carried into the ledger.
  assert.equal(documentName('  فاتورة\n2291.pdf '), 'فاتورة2291.pdf');
  assert.equal(documentName('x'.repeat(200)).length, 120);
  assert.equal(documentName(null), '');
});
