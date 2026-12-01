import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/**
 * Store-ready's EPUBCheck line names the EPUBCheck that judged the book.
 * The pass line (store.c.epub.ok) always did; the fail line
 * (store.c.epub.fail) did not. The page's own self-check
 * "store.epubcheck.version-on-pass-and-fail" runs the rendering in a
 * browser; this pins the strings and the call sites in every pack.
 */
const html = readFileSync(path.join(process.cwd(), 'client', 'index.html'), 'utf8');

function values(key: string): string[] {
  const re = new RegExp(String.raw`"${key.replace(/\./g, String.raw`\.`)}":\s*"((?:[^"\\]|\\.)*)"`, 'g');
  return [...html.matchAll(re)].map((m) => m[1]);
}

test('store.c.epub.fail carries {ver}, once, in every pack that has it, as the pass line does', () => {
  const ok = values('store.c.epub.ok');
  const fail = values('store.c.epub.fail');
  assert.equal(fail.length, ok.length, 'every pack with a pass line has a fail line');
  assert.ok(fail.length >= 15, `English and 14 packs (found ${fail.length})`);
  for (const f of fail) {
    assert.equal(f.split('{ver}').length - 1, 1, `exactly one {ver}: ${f}`);
    assert.equal(f.split('{f}').length - 1, 1, `{f} kept: ${f}`);
    assert.equal(f.split('{e}').length - 1, 1, `{e} kept: ${f}`);
  }
});

test('the English fail line reads "EPUBCheck {ver} found …"', () => {
  assert.ok(values('store.c.epub.fail').includes('EPUBCheck {ver} found {f} fatal error(s) and {e} error(s).'));
});

test('the Store-ready row passes the server-reported version to both the pass and the fail line', () => {
  assert.match(html, /t\("store\.c\.epub\.ok", \{ ver: ej\.result\.toolVersion \|\| "", w: c\.warnings \|\| 0 \}\)/);
  assert.match(html, /t\("store\.c\.epub\.fail", \{ ver: ej\.result\.toolVersion \|\| "", f: c\.fatal \|\| 0, e: c\.errors \|\| 0 \}\)/);
});
