/* Beuk interface strings — the source files and the generated HTML.

   extract(html)          → Map<feature, file>   (the one-time migration)
   generate(html, files)  → html                 (npm run strings)

   A source file (src/i18n/strings/<feature>.json):
     feature   its name (= the file name)
     strings   { <lang>: { <key>: <text> } } — every language of the
               feature, Hindi and Marathi included
     plurals   { <lang>: { <key>: { <CLDR category>: <text> } } } (plural files)
     rows      { <lang>: { <column>: <text> } }   (the positional tables)
     html      where and how those strings are written in client/index.html
               (kept by these tools; see docs/strings.md)

   Hindi and Marathi are written into the BEUK:ui-hi-mr block, one key per
   line, in the order ui-hi-mr.json records; a key's hi/mr text lives in
   the file that defines its English (the last definition, as at runtime). */
import { scanRegions, ANON } from './regions.mjs';
import { captureObject, captureArray, orderKeys, orderKeysPlaced, renderMembers, writeValue } from './layout.mjs';

export const LANGS = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans'];
const HIMR = new Set(['hi', 'mr']);
export const HIMR_FILE = 'ui-hi-mr';
export const CORE_FILE = 'main-core';

const DEFAULT_ONELINE = { inline: true, lines: [], tail: ' ' };
const DEFAULT_CONST = { indent: '\n        ', lines: [], tail: '\n      ' };

const noNested = (k) => { throw new Error(`unexpected nested literal at key ${JSON.stringify(k)}`); };
const langRank = (l) => { const i = LANGS.indexOf(l); return i < 0 ? LANGS.length : i; };
const sortLangs = (obj) => Object.fromEntries(Object.keys(obj).sort((a, b) => langRank(a) - langRank(b)).map((k) => [k, obj[k]]));

export function constNameFor(feature) {
  return feature.toUpperCase().replace(/[^A-Z0-9]+/g, '_') + '_STRINGS';
}
export function defaultFrame(feature, name) {
  return {
    before: [`      /* ==== BEUK:${feature} strings ==== — the source is src/i18n/strings/${feature}.json (docs/strings.md) */`, `      const ${name} = `],
    after: [';', `      Object.keys(${name}).forEach((code) => { if (UI_STRINGS[code]) Object.assign(UI_STRINGS[code], ${name}[code]); });`, `      /* ==== /BEUK:${feature} ==== */`],
  };
}

function onlyTrivia(s) {
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) i++;
    else if (s.startsWith('/*', i)) { const e = s.indexOf('*/', i + 2); if (e < 0) return false; i = e + 2; }
    else if (s.startsWith('//', i)) { const e = s.indexOf('\n', i); i = e < 0 ? s.length : e; }
    else return false;
  }
  return true;
}

/* The comments directly above a line (contiguous, each opening at a line start). */
function commentsAbove(src, lineStart) {
  let top = lineStart;
  for (;;) {
    const above = src.slice(Math.max(0, top - 4000), top);
    const m = /\*\/[ \t]*\n$/.exec(above);
    if (!m) break;
    const open = above.lastIndexOf('/*', m.index);
    if (open < 0) break;
    const ls = above.lastIndexOf('\n', open - 1) + 1;
    if (!/^[ \t]*$/.test(above.slice(ls, open))) break;
    top = top - above.length + ls;
  }
  return src.slice(top, lineStart);
}

/* A set's name: the first BEUK:<name> of the nearest comment that names one
   (a later "BEUK:x" in the same comment is usually a cross-reference). */
function beukName(text) {
  const comments = text.match(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g) || [];
  for (let i = comments.length - 1; i >= 0; i--) {
    const m = /(?:^|[^/])BEUK:([A-Za-z0-9][\w-]*)/.exec(comments[i]);
    if (m) return m[1].toLowerCase();
  }
  return null;
}

function keyPrefix(keys) {
  const n = new Map();
  for (const k of keys) { const p = String(k).split('.')[0]; n.set(p, (n.get(p) || 0) + 1); }
  let best = 'strings', bn = 0;
  for (const [p, c] of n) if (c > bn) { best = p; bn = c; }
  return best.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
}

/* ------------------------------------------------------------------ */
/*  extract                                                            */
/* ------------------------------------------------------------------ */

export function extract(src) {
  const regions = scanRegions(src);
  const files = new Map();
  const newFile = (base) => {
    let n = base, i = 2;
    while (files.has(n)) n = `${base}-${i++}`;
    const f = { feature: n, strings: {}, html: {} };
    files.set(n, f);
    return f;
  };
  const put = (f, bucket, lang, key, value) => {
    const d = ((f[bucket] ||= {})[lang] ||= {});
    if (Object.prototype.hasOwnProperty.call(d, key)) throw new Error(`${f.feature}: ${bucket}.${lang}.${key} defined twice`);
    d[key] = value;
  };
  const enDefs = []; // [file, keys[]] in document order
  const himrValues = { hi: null, mr: null };
  const himr = newFile(HIMR_FILE);
  himr.html.himr = {};
  delete himr.strings;
  const core = newFile(CORE_FILE);
  core.html.core = { main: null, packs: {} };

  /* the core packs, split into their BEUK sections */
  function corePack(lang, node) {
    const cap = captureObject(node, noNested);
    const L = cap.layout;
    const sections = [];
    let cur = { name: 'core', keys: [] };
    for (const m of node.members) {
      const nm = /(?:\/\*|\/\/)[^\n]*?BEUK:([A-Za-z0-9][\w-]*)/.exec(m.gap);
      if (nm && cur.keys.length) { sections.push(cur); cur = { name: nm[1].toLowerCase(), keys: [] }; }
      else if (nm) cur.name = nm[1].toLowerCase();
      cur.keys.push(m.key);
    }
    sections.push(cur);
    const pack = { indent: L.indent };
    if (L.inline) pack.inline = true;
    pack.tail = L.tail;
    pack.sections = [];
    for (const s of sections) {
      const fname = 'main-' + s.name;
      const f = files.get(fname) || newFile(fname);
      f.html.runs ||= {};
      const ks = new Set(s.keys);
      const lines = L.lines.filter((line) => ks.has(line[0]));
      for (const line of lines) for (const k of line) if (!ks.has(k)) throw new Error(`core pack ${lang}: a line straddles section ${s.name}`);
      const run = { lines };
      for (const o of ['gap', 'colon', 'after', 'keyRaw', 'raw']) {
        if (!L[o]) continue;
        const sub = Object.fromEntries(Object.entries(L[o]).filter(([k]) => ks.has(k)));
        if (Object.keys(sub).length) run[o] = sub;
      }
      f.html.runs[lang] = run;
      for (const k of s.keys) put(f, 'strings', lang, k, cap.data[k]);
      if (lang === 'en') enDefs.push([f, s.keys]);
      pack.sections.push(fname);
    }
    core.html.core.packs[lang] = pack;
  }

  let set = null; // the anonymous set being filled
  let prevAnon = null;
  let seq = 0;
  for (const r of regions) {
    if (r.kind === 'main') {
      if (r.tree.members.length !== 1 || r.tree.members[0].key !== 'en') throw new Error(`line ${r.line}: UI_STRINGS should open with "en" alone`);
      const outer = captureObject(r.tree, () => ({ layout: null, data: null }));
      delete outer.layout.child;
      core.html.core.main = outer.layout;
      corePack('en', r.tree.members[0].value);
      continue;
    }
    if (r.kind === 'pack') {
      if (HIMR.has(r.lang)) {
        const cap = captureObject(r.tree, noNested);
        himr.html.himr[r.lang] = cap.layout;
        himrValues[r.lang] = cap.data;
      } else corePack(r.lang, r.tree);
      continue;
    }
    if (r.kind === 'const') {
      let base = r.name.replace(/_STRINGS$/, '').toLowerCase().replace(/_/g, '-');
      if (r.frame) base = beukName(src.slice(r.spanStart, src.indexOf('\n', r.spanStart))) || base;
      const f = newFile(base);
      const flat = r.tree.members.length > 0 && r.tree.members[0].value.kind === 'string';
      const cap = flat ? captureObject(r.tree, noNested) : captureObject(r.tree, (lang, node) => captureObject(node, noNested));
      f.html.const = r.name;
      f.html.frame = r.frame ? { before: src.slice(r.spanStart, r.litStart).split('\n'), after: src.slice(r.litEnd, r.spanEnd).split('\n') } : null;
      if (flat) f.html.flat = 'en';
      f.html.object = cap.layout;
      if (flat) for (const [k, v] of Object.entries(cap.data)) put(f, 'strings', 'en', k, v);
      else for (const [lang, d] of Object.entries(cap.data)) {
        if (HIMR.has(lang)) throw new Error(`${r.name}: Hindi/Marathi inside a feature block is not supported (they live in BEUK:ui-hi-mr)`);
        for (const [k, v] of Object.entries(d)) put(f, 'strings', lang, k, v);
      }
      if (f.strings.en) enDefs.push([f, Object.keys(f.strings.en)]);
      continue;
    }
    /* anonymous: assign, plural, table */
    const langKey = r.lang || '*';
    let fresh = !set || set.kind !== r.kind || r.kind === 'table' || r.lang === 'en' || set.langs.has(langKey);
    if (!fresh) {
      const between = src.slice(prevAnon.litEnd, r.lineStart);
      fresh = !(between.startsWith(');') && onlyTrivia(between.slice(2)));
    }
    if (fresh) {
      const label = beukName(commentsAbove(src, r.lineStart));
      let base;
      if (r.kind === 'table') base = label || 'table';
      else {
        const keys = r.tree.members.map((m) => m.key);
        const pk = r.kind === 'plural' && !r.lang ? r.tree.members.flatMap((m) => m.value.members.map((x) => x.key)) : keys;
        base = label || keyPrefix(pk);
        if (r.kind === 'plural') base = 'plurals-' + (label || keyPrefix(pk));
      }
      set = { file: newFile(base), kind: r.kind, langs: new Set() };
      set.file.html.regions = [];
    }
    set.langs.add(langKey);
    prevAnon = r;
    const f = set.file;
    const spec = { seq: seq++, kind: r.kind };
    if (r.kind === 'assign') {
      spec.lang = r.lang;
      const cap = captureObject(r.tree, noNested);
      spec.object = cap.layout;
      for (const [k, v] of Object.entries(cap.data)) put(f, 'strings', r.lang, k, v);
      if (r.lang === 'en') enDefs.push([f, Object.keys(cap.data)]);
    } else if (r.kind === 'plural') {
      if (r.lang) {
        spec.lang = r.lang;
        const cap = captureObject(r.tree, (k, n) => captureObject(n, noNested));
        spec.object = cap.layout;
        for (const [k, v] of Object.entries(cap.data)) put(f, 'plurals', r.lang, k, v);
      } else {
        const cap = captureObject(r.tree, (lang, n) => captureObject(n, (k, n2) => captureObject(n2, noNested)));
        spec.object = cap.layout;
        for (const [lang, d] of Object.entries(cap.data)) for (const [k, v] of Object.entries(d)) put(f, 'plurals', lang, k, v);
      }
    } else {
      const langs = r.tree.items.map((it) => {
        const first = it.value.kind === 'array' && it.value.items[0];
        if (!first || first.value.kind !== 'string') throw new Error(`line ${r.line}: a table row must open with its language`);
        return first.value.value;
      });
      const cap = captureArray(r.tree, langs, (lang, rowNode) => captureArray(rowNode, ['lang', ...r.columns], noNested));
      spec.array = cap.layout;
      f.rows ||= {};
      for (const [lang, row] of Object.entries(cap.data)) {
        if (row.lang !== lang) throw new Error(`line ${r.line}: row language mismatch`);
        const { lang: _l, ...rest } = row;
        if (f.rows[lang]) throw new Error(`${f.feature}: rows.${lang} twice`);
        f.rows[lang] = rest;
      }
      enDefs.push([f, r.defines]);
    }
    f.html.regions.push(spec);
  }

  /* Hindi and Marathi go to the file that owns each key's English */
  const owner = ownership(enDefs);
  for (const lang of ['hi', 'mr']) {
    if (!himrValues[lang]) throw new Error(`no UI_STRINGS["${lang}"] block found`);
    for (const [k, v] of Object.entries(himrValues[lang])) {
      const f = owner.get(k);
      if (!f) throw new Error(`${lang}.${k}: no block defines its English`);
      put(f, 'strings', lang, k, v);
    }
  }
  /* tidy: languages in interface order; hi/mr keys in their owner's English order */
  const enOrder = new Map();
  for (const [f, keys] of enDefs) keys.forEach((k) => { if (owner.get(k) === f) enOrder.set(k, enOrder.size); });
  for (const f of files.values()) {
    if (f.strings) {
      for (const lang of ['hi', 'mr']) if (f.strings[lang]) {
        f.strings[lang] = Object.fromEntries(Object.entries(f.strings[lang]).sort(([a], [b]) => enOrder.get(a) - enOrder.get(b)));
      }
      f.strings = sortLangs(f.strings);
      if (!Object.keys(f.strings).length) delete f.strings;
    }
    if (f.plurals) f.plurals = sortLangs(f.plurals);
    if (f.rows) f.rows = sortLangs(f.rows);
    const html = f.html;
    delete f.html;
    f.html = html;
  }
  return files;
}

/** key → the file whose English definition is the last (the one that wins at runtime). */
function ownership(enDefs) {
  const owner = new Map();
  for (const [f, keys] of enDefs) for (const k of keys) { owner.delete(k); owner.set(k, f); }
  return owner;
}

/**
 * The page with every managed region emptied ({} / [], and a framed
 * block's frame cut to a stub). generate() on this must give the page
 * back whole — the proof that the text comes from the sources, not from
 * the page.
 */
export function blankRegions(src) {
  let out = '';
  let at = 0;
  for (const r of scanRegions(src)) {
    let text = r.kind === 'table' ? '[\n      ]' : '{}';
    if (r.frame) text = `      /* ==== BEUK:blank ==== */\n      const ${r.name} = ${text};\n      Object.keys(${r.name});\n      /* ==== /BEUK:blank ==== */`;
    out += src.slice(at, r.spanStart) + text;
    at = r.spanEnd;
  }
  return out + src.slice(at);
}

/* ------------------------------------------------------------------ */
/*  generate                                                           */
/* ------------------------------------------------------------------ */

/** A new block's spot among the run's framed blocks, from its name alone. */
export function placeByName(run, name) {
  let pred = null, least = null;
  for (const p of run) {
    const n = p.file.feature;
    if (n <= name && (!pred || n > pred.file.feature)) pred = p;
    if (!least || n < least.file.feature) least = p;
  }
  return pred ? { pair: pred, where: 'after' } : { pair: least, where: 'before' };
}

function fail(msg) { throw new Error(`strings: ${msg}`); }

function renderFlat(layout, dict, where) {
  const keys = Object.keys(dict);
  return renderMembers(layout, orderKeys(layout, keys), (k) => {
    if (typeof dict[k] !== 'string') fail(`${where}: ${k} is not a string`);
    return writeValue(layout, k, dict[k]);
  });
}

export function generate(src, fileList) {
  const files = new Map();
  for (const f of fileList instanceof Map ? fileList.values() : fileList) {
    if (!f || typeof f.feature !== 'string') fail('a source file has no "feature"');
    if (files.has(f.feature)) fail(`two files named ${f.feature}`);
    files.set(f.feature, f);
  }
  const regions = scanRegions(src);
  const core = files.get(CORE_FILE);
  const himr = files.get(HIMR_FILE);
  if (!core || !core.html || !core.html.core) fail(`${CORE_FILE}.json is missing or has no html.core`);
  if (!himr || !himr.html || !himr.html.himr) fail(`${HIMR_FILE}.json is missing or has no html.himr`);

  /* who claims what */
  const constFiles = new Map();
  const anonSpecs = [];
  for (const f of files.values()) {
    const h = f.html || {};
    if (h.core || h.himr || h.runs) continue;
    if (h.regions) { for (const s of h.regions) anonSpecs.push({ file: f, spec: s }); continue; }
    const name = h.const || constNameFor(f.feature);
    if (constFiles.has(name)) fail(`${name} is claimed by ${constFiles.get(name).feature} and ${f.feature}`);
    constFiles.set(name, f);
  }
  anonSpecs.sort((a, b) => a.spec.seq - b.spec.seq);
  for (let i = 1; i < anonSpecs.length; i++) if (anonSpecs[i].spec.seq === anonSpecs[i - 1].spec.seq) fail(`seq ${anonSpecs[i].spec.seq} is claimed twice (${anonSpecs[i - 1].file.feature}, ${anonSpecs[i].file.feature})`);

  /* pair every region in the page with its source */
  const pairs = [];
  let ai = 0;
  const seenConst = new Set();
  for (const r of regions) {
    if (r.kind === 'main') pairs.push({ r, file: core });
    else if (r.kind === 'pack') pairs.push({ r, file: HIMR.has(r.lang) ? himr : core });
    else if (r.kind === 'const') {
      const f = constFiles.get(r.name);
      if (!f) fail(`index.html line ${r.line}: ${r.name} has no source file in src/i18n/strings/`);
      seenConst.add(r.name);
      pairs.push({ r, file: f });
    } else {
      const a = anonSpecs[ai++];
      if (!a) fail(`index.html line ${r.line}: a ${r.kind} region with no source (every source's regions are already matched)`);
      if (a.spec.kind !== r.kind || (a.spec.lang || null) !== (r.lang || null)) {
        fail(`index.html line ${r.line}: expected ${a.file.feature}.json seq ${a.spec.seq} (${a.spec.kind} ${a.spec.lang || ''}), found ${r.kind} ${r.lang || ''} — regions out of step`);
      }
      pairs.push({ r, file: a.file, spec: a.spec });
    }
  }
  if (ai !== anonSpecs.length) fail(`${anonSpecs[ai].file.feature}.json seq ${anonSpecs[ai].spec.seq}: no such region in index.html`);
  const newBlocks = [...constFiles.entries()].filter(([name]) => !seenConst.has(name)).sort(([, a], [, b]) => (a.feature < b.feature ? -1 : 1));
  for (const [, f] of newBlocks) if (f.html && (f.html.object || f.html.frame)) fail(`${f.feature}.json has a layout for ${f.html.const || constNameFor(f.feature)}, but index.html has no such block`);

  /* Where a new feature block goes, by its name alone, so two branches that
     each add one pick their places independently: among the framed blocks
     of the feature run (those before the older per-pack strings), right
     after the one whose name is the greatest name not after the new one
     (plain code-unit order); a name before them all goes in front of the
     block with the smallest name. New blocks that share a spot go in name
     order. Once written, a block is matched by name and stays where it is. */
  const firstAnon = regions.find((r) => ANON.has(r.kind));
  const run = pairs.filter((p) => p.r.kind === 'const' && p.r.frame && (!firstAnon || p.r.spanStart < firstAnon.spanStart));
  if (newBlocks.length && !run.length) fail('no framed feature block to place a new one by');
  const placed = new Map(); // pair → { before: [file], after: [file] }
  for (const [, nf] of newBlocks) {
    const spot = placeByName(run, nf.feature);
    const slot = placed.get(spot.pair) || { before: [], after: [] };
    slot[spot.where].push(nf);
    placed.set(spot.pair, slot);
  }

  /* English owners, in page order (a new block counts where it is inserted) */
  const enDefs = [];
  const enOf = (p) => {
    const f = p.file, r = p.r;
    if (r.kind === 'main') return core.html.core.packs.en.sections.flatMap((s) => Object.keys((files.get(s) && files.get(s).strings && files.get(s).strings.en) || {}).map((k) => [files.get(s), k]));
    if (r.kind === 'const') return Object.keys((f.strings && f.strings.en) || {}).map((k) => [f, k]);
    if (r.kind === 'assign' && r.lang === 'en') return Object.keys((f.strings && f.strings.en) || {}).map((k) => [f, k]);
    if (r.kind === 'table') return r.defines.map((k) => [f, k]);
    return [];
  };
  const newDefs = (list) => { for (const f of list) enDefs.push([f, Object.keys((f.strings && f.strings.en) || {})]); };
  for (const p of pairs) {
    const slot = placed.get(p);
    if (slot) newDefs(slot.before);
    for (const [f, k] of enOf(p)) enDefs.push([f, [k]]);
    if (slot) newDefs(slot.after);
  }
  const owner = ownership(enDefs);
  const problems = [];
  for (const f of files.values()) for (const lang of ['hi', 'mr']) {
    for (const k of Object.keys((f.strings && f.strings[lang]) || {})) {
      const o = owner.get(k);
      if (o !== f) problems.push(`${f.feature}.json has ${lang}.${k}, but ${o ? o.feature + '.json defines its English' : 'no file defines its English'}`);
    }
  }
  for (const [k, f] of owner) for (const lang of ['hi', 'mr']) {
    if (!f.strings || !f.strings[lang] || typeof f.strings[lang][k] !== 'string') problems.push(`${f.feature}.json: ${lang}.${k} is missing (every English key needs Hindi and Marathi)`);
  }
  if (problems.length) fail(problems.slice(0, 20).join('\n') + (problems.length > 20 ? `\n… and ${problems.length - 20} more` : ''));

  /* every language a file holds must have somewhere to go */
  for (const f of files.values()) {
    const h = f.html || {};
    if (h.core || h.himr) continue;
    const langs = Object.keys(f.strings || {}).filter((l) => !HIMR.has(l));
    if (h.runs) { for (const l of langs) if (!h.runs[l]) fail(`${f.feature}.json: strings.${l} has no run in index.html (core packs: ${Object.keys(h.runs).join(', ')})`); continue; }
    if (h.regions) {
      const have = new Set(h.regions.filter((s) => s.kind === 'assign').map((s) => s.lang));
      for (const l of langs) if (!have.has(l)) fail(`${f.feature}.json: strings.${l} has no Object.assign(UI_STRINGS.${l}, …) region to go in`);
      const pl = h.regions.filter((s) => s.kind === 'plural');
      const plHave = new Set(pl.map((s) => s.lang || '*'));
      for (const l of Object.keys(f.plurals || {})) if (!plHave.has(l) && !plHave.has('*')) fail(`${f.feature}.json: plurals.${l} has no region to go in`);
      if (f.rows && !h.regions.some((s) => s.kind === 'table')) fail(`${f.feature}.json: rows but no table`);
      continue;
    }
    if (h.flat && langs.some((l) => l !== 'en')) fail(`${f.feature}.json: a flat (English-only) block cannot hold ${langs.filter((l) => l !== 'en').join(', ')}`);
  }

  /* render */
  const renderPack = (lang) => {
    const p = core.html.core.packs[lang];
    if (!p) fail(`${CORE_FILE}.json: no core pack ${lang}`);
    const merged = { indent: p.indent, tail: p.tail, gap: {}, colon: {}, after: {}, keyRaw: {}, raw: {} };
    if (p.inline) merged.inline = true;
    const keys = [];
    const lineFirst = new Set();
    const values = {};
    for (const s of p.sections) {
      const sf = files.get(s);
      if (!sf || !sf.html || !sf.html.runs || !sf.html.runs[lang]) fail(`${CORE_FILE}.json lists ${s} for ${lang}, but ${s}.json has no such run`);
      const run = sf.html.runs[lang];
      const dict = (sf.strings && sf.strings[lang]) || {};
      const o = orderKeys({ lines: run.lines, indent: p.indent }, Object.keys(dict));
      for (const k of o.keys) {
        if (Object.prototype.hasOwnProperty.call(values, k)) fail(`core pack ${lang}: ${k} is in two sections`);
        keys.push(k);
        values[k] = dict[k];
      }
      for (const k of o.lineFirst) lineFirst.add(k);
      for (const o2 of ['gap', 'colon', 'after', 'keyRaw', 'raw']) if (run[o2]) Object.assign(merged[o2], run[o2]);
    }
    for (const f of files.values()) if (f.html && f.html.runs && f.html.runs[lang] && !p.sections.includes(f.feature)) fail(`${f.feature}.json has a ${lang} run that ${CORE_FILE}.json does not list`);
    return renderMembers(merged, { keys, lineFirst }, (k) => writeValue(merged, k, values[k]));
  };
  const renderHimr = (lang) => {
    const layout = himr.html.himr[lang];
    if (!layout) fail(`${HIMR_FILE}.json: no ${lang} layout`);
    /* a key the layout does not list yet goes right after the nearest key
       before it in English page order that the layout does list */
    const keys = [...owner.keys()];
    return renderMembers(layout, orderKeysPlaced(layout, keys), (k) => writeValue(layout, k, owner.get(k).strings[lang][k]));
  };
  const renderConstBody = (f) => {
    const h = f.html || {};
    const obj = h.object || DEFAULT_CONST;
    const strings = f.strings || {};
    if (h.flat) return renderFlat(obj, strings.en || {}, f.feature);
    const langs = Object.keys(strings).filter((l) => !HIMR.has(l));
    return renderMembers(obj, orderKeys(obj, langs), (l) => renderFlat((obj.child && obj.child[l]) || DEFAULT_ONELINE, strings[l], `${f.feature}.${l}`));
  };
  const frameOf = (f, r) => {
    const h = f.html || {};
    const name = h.const || constNameFor(f.feature);
    if (h.frame === null) { if (r && r.frame) fail(`${f.feature}.json says ${name} has no frame, but index.html frames it`); return null; }
    if (r && !r.frame) fail(`index.html line ${r.line}: ${name} lost its "/* ==== BEUK:… */" frame`);
    return h.frame || defaultFrame(f.feature, name);
  };
  const renderPlural = (f, spec) => {
    const obj = spec.object;
    const pl = f.plurals || {};
    const catObj = (o, k, d) => renderFlat((o.child && o.child[k]) || DEFAULT_ONELINE, d, `${f.feature} plurals ${k}`);
    if (spec.lang) {
      const d = pl[spec.lang] || {};
      return renderMembers(obj, orderKeys(obj, Object.keys(d)), (k) => catObj(obj, k, d[k]));
    }
    return renderMembers(obj, orderKeys(obj, Object.keys(pl)), (lang) => {
      const lo = (obj.child && obj.child[lang]) || DEFAULT_ONELINE;
      return renderMembers(lo, orderKeys(lo, Object.keys(pl[lang])), (k) => catObj(lo, k, pl[lang][k]));
    });
  };
  const renderTable = (f, spec, r) => {
    const outer = spec.array;
    const rows = f.rows || {};
    const cols = r.columns;
    return renderMembers(outer, orderKeys(outer, Object.keys(rows)), (lang) => {
      const row = rows[lang];
      const got = Object.keys(row);
      if (got.length !== cols.length || cols.some((c) => !Object.prototype.hasOwnProperty.call(row, c))) fail(`${f.feature}.json rows.${lang}: columns ${got.join(', ')}; the table's code takes ${cols.join(', ')}`);
      const rl = (outer.child && outer.child[lang]) || DEFAULT_ONELINE;
      return renderMembers(rl, orderKeys(rl, ['lang', ...cols]), (c) => writeValue(rl, c, c === 'lang' ? lang : row[c]), { array: true });
    }, { array: true });
  };

  const edits = [];
  for (const p of pairs) {
    const { r, file: f, spec } = p;
    let text;
    if (r.kind === 'main') {
      const outer = core.html.core.main;
      text = renderMembers(outer, orderKeys(outer, ['en']), () => renderPack('en'));
    } else if (r.kind === 'pack') text = HIMR.has(r.lang) ? renderHimr(r.lang) : renderPack(r.lang);
    else if (r.kind === 'const') {
      const fr = frameOf(f, r);
      text = renderConstBody(f);
      if (fr) text = fr.before.join('\n') + text + fr.after.join('\n');
    } else if (r.kind === 'assign') text = renderFlat(spec.object, (f.strings && f.strings[spec.lang]) || {}, `${f.feature}.${spec.lang}`);
    else if (r.kind === 'plural') text = renderPlural(f, spec);
    else text = renderTable(f, spec, r);
    const slot = placed.get(p);
    const whole = (nf) => { const fr = frameOf(nf, null); return fr.before.join('\n') + renderConstBody(nf) + fr.after.join('\n'); };
    if (slot && slot.before.length) edits.push({ start: r.spanStart, end: r.spanStart, text: slot.before.map((nf) => whole(nf) + '\n').join('') });
    edits.push({ start: r.spanStart, end: r.spanEnd, text });
    if (slot && slot.after.length) edits.push({ start: r.spanEnd, end: r.spanEnd, text: slot.after.map((nf) => '\n' + whole(nf)).join('') });
  }
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  let out = '';
  let at = 0;
  for (const e of edits) {
    if (e.start < at) fail('overlapping regions');
    out += src.slice(at, e.start) + e.text;
    at = e.end;
  }
  return out + src.slice(at);
}
