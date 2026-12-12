import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildEpub } from '../src/book/epub/build.js';
import type { Db } from '../src/db.js';
import { readZip } from '../src/housekeeping/packages.js';

/* BEUK:finetune — the server's EPUB (src/book/epub/build.ts, the store-ready download) carries the Typography Studio's
   Fine-tune: a real fixture book with titleScale "larger" and titleTracking "wide", built for the KDP preset from
   `{ book }`, has the rules in its stylesheet (OEBPS/Styles/blitz.css), after the rules they refine; the same book with
   the fields absent or "standard" has none of them, and its stylesheet is the same either way. Byte-for-byte parity of
   the standard book with the studio is tests/book-epub-parity.test.ts's (its captures do not change). */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = (name: string) => (JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'books', 'real', name + '.json'), 'utf8')) as { book: Record<string, unknown> }).book;
/** A book that names no stored picture never reaches the database (hydrateDoc): a stub that refuses any query says so. */
const noDb = { query: async () => { throw new Error('the database was asked'); } } as unknown as Db;
const LIMITS = { maxBytes: 16 * 1024 * 1024, timeoutMs: 120_000, heapMb: 512 };

async function blitz(themeOver: Record<string, unknown>): Promise<string> {
  const book = structuredClone(fixture('lantern-coast-book-one'));
  book.theme = Object.assign({}, book.theme as Record<string, unknown>, themeOver);
  const { bytes } = await buildEpub(noDb, 'u-fine-tune', { book }, 'kdp', 'en', LIMITS);
  const css = readZip(bytes).find((e) => e.name === 'OEBPS/Styles/blitz.css');
  assert.ok(css, 'the package has its stylesheet');
  return css.data.toString('utf8');
}

test('Fine-tune: the server EPUB (KDP) carries Larger and Wide on the chapter title, after the rules they refine', async () => {
  const css = await blitz({ titleScale: 'larger', titleTracking: 'wide' });
  const lines = css.split('\n');
  const want = [
    '.chapter-title { font-size: 2.128em; letter-spacing: 0.07em; }',
    '.chapter-title.small { font-size: 1.668em; }',
    '.ch-editorial_left .chapter-title { font-size: 2.358em; }',
  ];
  for (const l of want) assert.ok(lines.includes(l), `the stylesheet has: ${l}`);
  assert.ok(lines.indexOf(want[0]!) > lines.findIndex((l) => l.startsWith('.chapter-title { font-family:')));
  assert.ok(lines.indexOf(want[2]!) > lines.indexOf('.ch-editorial_left .chapter-title { text-align: left; font-size: 2.05em; }'));
  assert.doesNotMatch(css, /calc\(/);
});

test('Fine-tune: Standard, or the fields absent, writes none of it and the same stylesheet', async () => {
  const absent = await blitz({});
  const standard = await blitz({ titleScale: 'standard', titleTracking: 'standard' });
  const odd = await blitz({ titleScale: 'huge', titleTracking: 3 });
  assert.equal(standard, absent);
  assert.equal(odd, absent);
  assert.ok(!/\.chapter-title[^{]*\{[^}]*letter-spacing/.test(absent), 'no letter-spacing on the title');
  assert.ok(!absent.includes('2.128em'));
});

test('Fine-tune (2026-12-08): Tight and Kerning Off reach the server EPUB; Kerning On writes nothing', async () => {
  const absent = await blitz({});
  const lines = (await blitz({ titleTracking: 'tight', kerning: 'off' })).split('\n');
  assert.ok(lines.includes('.chapter-title { letter-spacing: -0.02em; }'), 'Tight on the chapter title');
  assert.ok(lines.includes('body { font-kerning: none; font-feature-settings: "kern" 0; }'), 'Kerning Off on the book');
  assert.equal(await blitz({ kerning: 'on' }), absent);
  assert.equal(await blitz({ kerning: 'OFF' }), absent);
  assert.ok(!absent.includes('font-kerning'), 'the default stylesheet sets no kerning');
});
