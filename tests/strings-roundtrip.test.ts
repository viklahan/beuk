import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HTML_PATH, readSources } from '../tools/strings/strings.mjs';
import { blankRegions, generate } from '../tools/strings/model.mjs';
import { scanRegions } from '../tools/strings/regions.mjs';

/*
 * The interface strings' source of truth is src/i18n/strings/*.json; the
 * string blocks in client/index.html are generated from it by
 * `npm run strings` (docs/strings.md). These tests hold the two together:
 *
 *  - the committed page is exactly what the sources generate — a hand edit
 *    inside a generated block, or a source edited without
 *    `npm run strings`, fails here (this is CI's "stale block" check);
 *  - the page with every block emptied regenerates byte for byte, so the
 *    text really comes from the sources and not from the page;
 *  - the generator's edit paths (a new key, a new feature file, a missing
 *    Hindi/Marathi text) behave as docs/strings.md says.
 */

const html = readFileSync(HTML_PATH, 'utf8');
const sources = readSources();
const sha = (s: string) => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex');
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

test('client/index.html is exactly what src/i18n/strings generates (run `npm run strings` if this fails)', () => {
  const out = generate(html, sources);
  if (out !== html) {
    let i = 0;
    while (i < out.length && out[i] === html[i]) i++;
    const line = html.slice(0, i).split('\n').length;
    assert.fail(`index.html differs from the generated page from line ${line}: committed ${JSON.stringify(html.slice(i, i + 80))}, generated ${JSON.stringify(out.slice(i, i + 80))}`);
  }
  assert.equal(sha(out), sha(html));
});

test('every block emptied, the page regenerates byte for byte from the sources alone', () => {
  const blank = blankRegions(html);
  const left = scanRegions(blank);
  assert.equal(left.length, scanRegions(html).length);
  for (const r of left) assert.equal(r.tree.kind === 'array' ? r.tree.items.length : r.tree.members.length, 0, `line ${r.line} still holds strings`);
  assert.ok(!blank.includes('First-line indent {from} → {to}'), 'a known string is gone from the blanked page');
  assert.equal(sha(generate(blank, sources)), sha(html));
});

test('every string region in the page is claimed by a source (none left hand-written)', () => {
  const regions = scanRegions(html);
  const kinds: Record<string, number> = {};
  for (const r of regions) kinds[r.kind] = (kinds[r.kind] || 0) + 1;
  // generate() fails on an unclaimed region; this pins the inventory so a new shape is noticed
  assert.deepEqual(Object.keys(kinds).sort(), ['assign', 'const', 'main', 'pack', 'plural', 'table']);
  assert.equal(kinds.pack, 14, '12 core packs beside English, plus hi and mr');
});

test('a new key in a feature file lands in its block and in BEUK:ui-hi-mr; generating twice changes nothing', () => {
  const src = clone(sources);
  const f = src.find((x: any) => x.feature === 'rulerundo');
  for (const lang of Object.keys(f.strings)) f.strings[lang]['rulerUndo.zzTest'] = `zz-${lang}`;
  const out = generate(html, src);
  assert.notEqual(out, html);
  assert.equal(generate(out, src), out, 'idempotent');
  const block = out.slice(out.indexOf('const RULERUNDO_STRINGS = {'), out.indexOf('/* ==== /BEUK:rulerundo ==== */'));
  assert.match(block, /"en": \{ "rulerUndo\.changed": "[^"]*", "rulerUndo\.zzTest": "zz-en" \},/);
  assert.match(block, /"zh-Hans": \{ "rulerUndo\.changed": "[^"]*", "rulerUndo\.zzTest": "zz-zh-Hans" \}\n/);
  const himr = out.slice(out.indexOf('UI_STRINGS["hi"] = {'), out.indexOf('/* ==== /BEUK:ui-hi-mr ==== */'));
  assert.ok(himr.includes('"rulerUndo.zzTest": "zz-hi"') && himr.includes('"rulerUndo.zzTest": "zz-mr"'));
  // nothing else moved: removing the two key lines' worth of text gives the page back
  assert.equal(out.length - html.length, [...Object.keys(f.strings)].reduce((n, l) => n + (['hi', 'mr'].includes(l) ? `,\n        "rulerUndo.zzTest": "zz-${l}"`.length : `, "rulerUndo.zzTest": "zz-${l}"`.length), 0));
});

test('a new feature file becomes a whole framed block after the last one, read back as an existing block next time', () => {
  const src = clone(sources);
  const strings: Record<string, Record<string, string>> = {};
  for (const lang of ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans']) strings[lang] = { 'zzNew.a': `a-${lang}`, 'zzNew.b': `b-${lang}` };
  src.push({ feature: 'zznew', strings });
  const out = generate(html, src);
  assert.equal(generate(out, src), out, 'idempotent: the inserted block is matched by name next time');
  const at = out.indexOf('      /* ==== BEUK:zznew strings ====');
  assert.ok(at > 0);
  assert.ok(out.lastIndexOf('/* ==== /BEUK:legal ==== */', at) > 0, 'after the legal block');
  assert.ok(out.slice(at).startsWith(
    '      /* ==== BEUK:zznew strings ==== — the source is src/i18n/strings/zznew.json (docs/strings.md) */\n' +
    '      const ZZNEW_STRINGS = {\n        "en": { "zzNew.a": "a-en", "zzNew.b": "b-en" },\n        "es": '));
  assert.ok(out.includes('        "zh-Hans": { "zzNew.a": "a-zh-Hans", "zzNew.b": "b-zh-Hans" }\n      };\n' +
    '      Object.keys(ZZNEW_STRINGS).forEach((code) => { if (UI_STRINGS[code]) Object.assign(UI_STRINGS[code], ZZNEW_STRINGS[code]); });\n' +
    '      /* ==== /BEUK:zznew ==== */\n'));
  const himr = out.slice(out.indexOf('UI_STRINGS["mr"] = {'));
  assert.ok(himr.includes('"zzNew.a": "a-mr",\n        "zzNew.b": "b-mr"\n      };'), 'mr keys appended at the end of its pack');
});

test('an English key without its Hindi or Marathi text is refused, naming the file', () => {
  const src = clone(sources);
  const f = src.find((x: any) => x.feature === 'rulerundo');
  delete f.strings.mr['rulerUndo.changed'];
  assert.throws(() => generate(html, src), /rulerundo\.json: mr\.rulerUndo\.changed is missing/);
});

test('a hand edit inside a generated block is caught', () => {
  const at = html.indexOf('"rulerUndo.changed": "First-line indent');
  const edited = html.slice(0, at) + html.slice(at).replace('First-line indent', 'First line indent');
  assert.notEqual(generate(edited, sources), edited);
  assert.equal(generate(edited, sources), html, 'regenerating puts the source text back');
});
