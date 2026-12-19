import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAX_RENDERED_PAGES, renderDocument } from '../document.mjs';

const sample = readFileSync(new URL('./fixtures/sample.pdf', import.meta.url));

test('a PDF is turned into pages the phone can show as images', () => {
  const { pageCount, pages } = renderDocument(sample);
  assert.equal(pageCount, 1);
  assert.equal(pages.length, 1);
  // A JPEG, not some other format: the app shows these through the same path as receipt photos.
  assert.equal(pages[0][0], 255);
  assert.equal(pages[0][1], 216);
  assert.equal(pages[0].at(-2), 255);
  assert.equal(pages[0].at(-1), 217);
  assert.ok(pages[0].length > 2000);
});

test('a broken file is refused instead of stored', () => {
  assert.throws(() => renderDocument(Buffer.from('%PDF-1.4 not really a pdf')));
});

test('a long document renders the first pages and reports how many it holds', () => {
  const { pageCount, pages } = renderDocument(sample, { maxPages: 0 });
  assert.equal(pageCount, 1);
  assert.equal(pages.length, 0);
  assert.ok(MAX_RENDERED_PAGES >= 10);
});
