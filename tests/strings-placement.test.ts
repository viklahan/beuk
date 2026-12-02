import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { HTML_PATH, readSources } from '../tools/strings/strings.mjs';
import { generate } from '../tools/strings/model.mjs';

/*
 * Where `npm run strings` puts NEW strings (docs/strings.md, "Merge
 * conflicts"), so that two branches adding strings to different features
 * merge in git without a conflict in client/index.html:
 *
 *  - a new key's Hindi and Marathi go right after the nearest key before it
 *    in English page order that BEUK:ui-hi-mr already lists, i.e. beside
 *    the feature's own keys, not at the end of the packs;
 *  - a new feature block goes, by its name alone, right after the framed
 *    feature block whose name is the greatest not after it (or in front of
 *    the smallest), so different names land in different places.
 *
 * The merges here are real three-way merges (git merge-file) of what two
 * branches would each commit, against today's page as the base.
 */

const html = readFileSync(HTML_PATH, 'utf8');
const sources = readSources();
const LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans'];
const tmp = mkdtempSync(path.join(tmpdir(), 'beuk-strings-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

type Src = { feature: string; strings?: Record<string, Record<string, string>>; html?: unknown };
const clone = (): Src[] => JSON.parse(JSON.stringify(sources));
const addKey = (src: Src[], feature: string, key: string) => {
  const f = src.find((x) => x.feature === feature)!;
  for (const l of Object.keys(f.strings!)) f.strings![l][key] = `${key} ${l}`;
  return src;
};
const addFeature = (src: Src[], feature: string) => {
  const strings: Record<string, Record<string, string>> = {};
  for (const l of LANGS) strings[l] = { [`${feature}.hello`]: `Hello ${feature} ${l}` };
  src.push({ feature, strings });
  return src;
};
const packOf = (page: string, lang: 'hi' | 'mr') => {
  const at = page.indexOf(`UI_STRINGS["${lang}"] = {`);
  return page.slice(at, page.indexOf('\n      };', at));
};
/** git's own three-way merge of two pages against today's: { conflicts, merged } */
function merge3(ours: string, theirs: string) {
  const [o, b, t] = ['ours', 'base', 'theirs'].map((n) => path.join(tmp, `${n}.html`));
  writeFileSync(o, ours); writeFileSync(b, html); writeFileSync(t, theirs);
  const r = spawnSync('git', ['merge-file', '-p', o, b, t], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.ok(r.status !== null && r.status >= 0, `git merge-file ran (${r.error ? r.error.message : r.stderr})`);
  return { conflicts: r.status as number, merged: r.stdout };
}

test("a new key's Hindi and Marathi land beside its feature's own keys, not at the end of the packs", () => {
  const out = generate(html, addKey(clone(), 'rulerundo', 'rulerUndo.zzNew'));
  assert.equal(generate(out, addKey(clone(), 'rulerundo', 'rulerUndo.zzNew')), out, 'stable: regenerating changes nothing');
  for (const lang of ['hi', 'mr'] as const) {
    const pack = packOf(out, lang);
    // the rulerUndo.changed line (with the comment that trails it) is left as it was; the new key is the next line
    const line = packOf(html, lang).split('\n').find((l) => l.includes('"rulerUndo.changed"'))!;
    assert.ok(line.includes('/* BEUK:rulerundo'), `${lang}: the line carries its trailing comment today`);
    assert.ok(pack.includes(line + '\n        "rulerUndo.zzNew": "rulerUndo.zzNew ' + lang + '",\n'), `${lang}: right after rulerUndo.changed, whose line is unchanged`);
    assert.equal(pack.slice(-200), packOf(html, lang).slice(-200), `${lang}: the end of the pack is untouched`);
  }
});

test('keys added to two different features merge without a conflict, even neighbours (indentruler, rulerundo)', () => {
  const n = merge3(generate(html, addKey(clone(), 'rulerundo', 'rulerUndo.zzA')), generate(html, addKey(clone(), 'indentruler', 'indentRuler.zzB')));
  assert.equal(n.conflicts, 0, 'neighbouring features');
  assert.equal(n.merged, generate(html, addKey(addKey(clone(), 'rulerundo', 'rulerUndo.zzA'), 'indentruler', 'indentRuler.zzB')));
  // far apart in the page
  const a =generate(html, addKey(clone(), 'rulerundo', 'rulerUndo.zzA'));
  const b = generate(html, addKey(clone(), 'importreport', 'ir.zzB'));
  const m = merge3(a, b);
  assert.equal(m.conflicts, 0);
  assert.equal(m.merged, generate(html, addKey(addKey(clone(), 'rulerundo', 'rulerUndo.zzA'), 'importreport', 'ir.zzB')), 'the merge is what both sources generate');
});

/* The framed feature blocks in a page: a "/* ==== BEUK:<name> [strings] ==== … *\/" header followed by a
   `const …_STRINGS = {`. Read from the page itself, so the rule below never goes stale when features are added
   (#139's first version named today's neighbours, and the next feature sorting after "titleflag" broke it). */
const framedNames = (page: string): string[] =>
  [...page.matchAll(/\/\* ==== BEUK:([a-z0-9-]+)(?: strings)? ==== (?:(?!\*\/)[^])*\*\/\n\s*const [A-Z0-9_]+_STRINGS = \{/g)].map((m) => m[1]!);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('a new block goes by its name: after the greatest framed name not after it, or before the smallest', () => {
  const names = framedNames(html);
  assert.ok(names.length > 20, `framed blocks found: ${names.length}`);
  for (const name of ['alphafeat', 'betafeat', 'zetafeat']) {
    const prev = names.filter((n) => n <= name).sort().pop();
    const src = addFeature(clone(), name);
    const out = generate(html, src);
    const placed = prev
      ? new RegExp(`/\\* ==== /BEUK:${esc(prev)}(?: strings)? ==== \\*/\\n      /\\* ==== BEUK:${esc(name)} strings ====`).test(out)
      : new RegExp(`/\\* ==== /BEUK:${esc(name)}(?: strings)? ==== \\*/\\n      /\\* ==== BEUK:${esc(names.slice().sort()[0]!)}(?: strings)? ====`).test(out);
    assert.ok(placed, `${name} in its place (${prev ? 'after ' + prev : 'before ' + names.slice().sort()[0]})`);
    assert.equal(generate(out, src), out, `${name}: stable once written`);
    for (const lang of ['hi', 'mr'] as const) {
      assert.ok(packOf(out, lang).includes(`"${name}.hello": "Hello ${name} ${lang}"`), `${lang} has it`);
      assert.equal(packOf(out, lang).slice(-200), packOf(html, lang).slice(-200), `${name} ${lang}: not at the end of the pack`);
    }
  }
});

test('two new features whose names sort apart merge without a conflict', () => {
  const a = generate(html, addFeature(clone(), 'alphafeat'));
  const b = generate(html, addFeature(clone(), 'zetafeat'));
  const m = merge3(a, b);
  assert.equal(m.conflicts, 0);
  assert.equal(m.merged, generate(html, addFeature(addFeature(clone(), 'alphafeat'), 'zetafeat')));
});

test('what still conflicts (two new features in the same gap) resolves by taking either side and regenerating', () => {
  const both = generate(html, addFeature(addFeature(clone(), 'betafeat'), 'betafoo'));
  const a = generate(html, addFeature(clone(), 'betafeat'));
  const b = generate(html, addFeature(clone(), 'betafoo'));
  assert.ok(merge3(a, b).conflicts > 0, 'same gap: git conflicts (documented)');
  const merged = addFeature(addFeature(clone(), 'betafeat'), 'betafoo');
  assert.equal(generate(a, merged), both, 'ours + npm run strings');
  assert.equal(generate(b, merged), both, 'theirs + npm run strings');
});
