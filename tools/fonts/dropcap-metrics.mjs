#!/usr/bin/env node
/* BEUK:dropcapheight — the vertical metrics the drop cap is sized from, read from the font files Beuk ships.

     node tools/fonts/dropcap-metrics.mjs            prints the table client/index.html carries (DROPCAP_METRICS)
     node tools/fonts/dropcap-metrics.mjs --json     the same, every number with its source

   For each face a book can set its text or its headings in (client/index.html BODY_FONTS, HEAD_FONTS and the display
   faces), at the weight the text is set at (400) and the weight the drop cap is set at (600; 400 for a display face),
   the face the browser picks is found as CSS font matching picks it (CSS Fonts 4, 5.2: a weight over 500 looks up
   first, then down) among the Latin @font-face rules of client/assets/fonts/fonts.css and fonts-display.css, and that
   file's own tables are read:
     head.unitsPerEm
     OS/2.sCapHeight                       the cap height (OS/2 version 2 and later)
     OS/2.sTypoAscender / sTypoDescender   used for the line's ascent and descent when OS/2.fsSelection bit 7
     hhea.ascender / descender               (USE_TYPO_METRICS) is set; else hhea (macOS, Linux) and
     OS/2.usWinAscent / usWinDescent         usWin (Windows) — the table records all three and says which agree
   Nothing is estimated: a face whose file lacks a table is left out and named. WOFF2 is read with Node's own Brotli
   (the head, hhea and OS/2 tables are never transformed in WOFF2: W3C WOFF2 5.1). */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONTS = path.join(ROOT, 'client', 'assets', 'fonts');

const KNOWN_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];

/** The tables of a TrueType / OpenType (sfnt) or WOFF2 file: tag -> Buffer. */
export function fontTables(buf) {
  const sig = buf.toString('latin1', 0, 4);
  const out = new Map();
  if (sig === 'wOF2') {
    const num = buf.readUInt16BE(12);
    const compressed = buf.readUInt32BE(20);
    let p = 48;
    const base128 = () => {
      let v = 0;
      for (let i = 0; i < 5; i++) {
        const b = buf[p++];
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
      throw new Error('bad UIntBase128');
    };
    const dir = [];
    for (let i = 0; i < num; i++) {
      const flags = buf[p++];
      let tag;
      if ((flags & 0x3f) === 63) { tag = buf.toString('latin1', p, p + 4); p += 4; } else tag = KNOWN_TAGS[flags & 0x3f];
      const version = flags >> 6;
      const orig = base128();
      const transformed = (tag === 'glyf' || tag === 'loca') ? version === 0 : version !== 0;
      const length = transformed ? base128() : orig;
      dir.push({ tag, length });
    }
    if (buf.toString('latin1', 4, 8) === 'ttcf') throw new Error('a WOFF2 collection is not read here');
    const data = brotliDecompressSync(buf.subarray(p, p + compressed));
    let at = 0;
    for (const d of dir) { out.set(d.tag, data.subarray(at, at + d.length)); at += d.length; }
    return out;
  }
  if (sig === '\x00\x01\x00\x00' || sig === 'OTTO' || sig === 'true') {
    const num = buf.readUInt16BE(4);
    for (let i = 0; i < num; i++) {
      const r = 12 + 16 * i;
      const tag = buf.toString('latin1', r, r + 4), off = buf.readUInt32BE(r + 8), len = buf.readUInt32BE(r + 12);
      out.set(tag, buf.subarray(off, off + len));
    }
    return out;
  }
  throw new Error('not a font file (' + JSON.stringify(sig) + ')');
}

/** The numbers the drop cap needs, in font units, straight from the tables. */
export function fontMetrics(buf) {
  const t = fontTables(buf);
  const head = t.get('head'), hhea = t.get('hhea'), os2 = t.get('OS/2');
  if (!head || !hhea || !os2) throw new Error('missing ' + ['head', 'hhea', 'OS/2'].filter((x) => !t.get(x)).join(', '));
  const version = os2.readUInt16BE(0);
  return {
    upm: head.readUInt16BE(18),
    hhea: { asc: hhea.readInt16BE(4), desc: -hhea.readInt16BE(6), gap: hhea.readInt16BE(8) },
    typo: { asc: os2.readInt16BE(68), desc: -os2.readInt16BE(70), gap: os2.readInt16BE(72) },
    win: { asc: os2.readUInt16BE(74), desc: os2.readUInt16BE(76) },
    useTypo: !!(os2.readUInt16BE(62) & 0x80),
    os2Version: version,
    capHeight: version >= 2 ? os2.readInt16BE(88) : null,
  };
}

/* ---- the faces, as the studio's stylesheets declare them ---- */
function faces() {
  const out = [];
  for (const css of ['fonts.css', 'fonts-display.css']) {
    const text = readFileSync(path.join(FONTS, css), 'utf8');
    for (const m of text.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const b = m[1];
      const fam = /font-family:\s*'([^']+)'/.exec(b)?.[1];
      const style = /font-style:\s*(\w+)/.exec(b)?.[1] || 'normal';
      const w = /font-weight:\s*(\d+)(?:\s+(\d+))?/.exec(b);
      const src = /url\(([^)]+)\)/.exec(b)?.[1];
      const range = /unicode-range:\s*([^;]+);/.exec(b)?.[1] || 'U+0000-00FF';
      if (!fam || !w || !src || style !== 'normal') continue;
      // the Latin face: the one whose range holds "H" (U+0048)
      const holdsH = range.split(',').some((r) => { const x = /U\+([0-9A-F]+)(?:-([0-9A-F]+))?/i.exec(r.trim()); if (!x) return false; const a = parseInt(x[1], 16), z = parseInt(x[2] || x[1], 16); return a <= 0x48 && z >= 0x48; });
      if (!holdsH) continue;
      out.push({ family: fam, lo: Number(w[1]), hi: Number(w[2] || w[1]), file: src.replace(/^['"]|['"]$/g, '') });
    }
  }
  return out;
}
/** CSS font matching by weight (CSS Fonts 4, 5.2 step 4): the face for weight `want` among a family's faces. */
function pick(list, want) {
  const hit = list.find((f) => f.lo <= want && want <= f.hi);
  if (hit) return hit;
  const up = list.filter((f) => f.lo > want).sort((a, b) => a.lo - b.lo), down = list.filter((f) => f.hi < want).sort((a, b) => b.hi - a.hi);
  if (want > 500) return up[0] || down[0] || null;
  if (want < 400) return down[0] || up[0] || null;
  return list.find((f) => f.lo <= 500 && 500 <= f.hi) || down[0] || up[0] || null; // 400-500: 500 first, then down, then up
}

/** The families a book can wear, from client/index.html itself. */
export function bookFamilies() {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  const list = (name) => JSON.parse(/const NAME = (\[[^\]]*\]);/.exec(html.replace('NAME', name))?.[1] || (() => { const m = new RegExp('const ' + name + ' = (\\[[^\\]]*\\]);').exec(html); return m ? m[1] : '[]'; })());
  const display = [...html.matchAll(/\{ family: "([^"]+)", dir: "[a-z]+", file: "[^"]+", sha256/g)].map((m) => m[1]);
  return { body: list('BODY_FONTS'), head: list('HEAD_FONTS'), display };
}

const r4 = (x) => Math.round(x * 10000) / 10000;
/** The table: family -> { b: [ascent, descent, capHeight] at 400 per em, d: the same at the drop cap's weight, src } */
export function dropcapTable() {
  const all = faces();
  const fam = bookFamilies();
  const families = [...new Set([...fam.body, ...fam.head, ...fam.display])];
  const table = {}, notes = [];
  for (const f of families) {
    const list = all.filter((x) => x.family === f);
    if (!list.length) { notes.push(f + ': no Latin @font-face in fonts.css / fonts-display.css'); continue; }
    const row = {};
    for (const [key, want] of [['b', 400], ['d', fam.display.includes(f) ? 400 : 600]]) {
      const face = pick(list, want);
      const buf = readFileSync(path.join(FONTS, face.file));
      const m = fontMetrics(buf);
      if (m.capHeight == null || m.capHeight <= 0) { notes.push(`${f} ${want}: ${face.file} has no OS/2.sCapHeight`); continue; }
      const v = m.useTypo ? m.typo : m.hhea;
      // the ascent and descent every engine lays the line with: typo when the font asks for it (USE_TYPO_METRICS), and the
      // same hhea numbers macOS and Linux read; without the flag, Windows reads usWin, so then hhea and usWin must agree
      const agree = m.useTypo ? m.typo.asc === m.hhea.asc && m.typo.desc === m.hhea.desc : m.hhea.asc === m.win.asc && m.hhea.desc === m.win.desc;
      row[key] = [r4(v.asc / m.upm), r4(v.desc / m.upm), r4(m.capHeight / m.upm)];
      row[key + 'src'] = { file: face.file, sha256: createHash('sha256').update(buf).digest('hex'), weight: want, upm: m.upm, capHeight: m.capHeight, hhea: m.hhea, typo: m.typo, win: m.win, useTypo: m.useTypo, agree };
      if (!agree) notes.push(`${f} ${want}: ${face.file}: hhea ${m.hhea.asc}/${m.hhea.desc}, typo ${m.typo.asc}/${m.typo.desc} (USE_TYPO_METRICS ${m.useTypo}), win ${m.win.asc}/${m.win.desc} disagree`);
    }
    if (row.b && row.d) table[f] = row;
  }
  return { table, notes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { table, notes } = dropcapTable();
  if (process.argv.includes('--json')) console.log(JSON.stringify({ table, notes }, null, 1));
  else {
    const lines = Object.entries(table).map(([f, r]) => `        ${JSON.stringify(f)}: { b: [${r.b.join(', ')}], d: [${r.d.join(', ')}] }`);
    console.log('{\n' + lines.join(',\n') + '\n      }');
    for (const n of notes) console.error('note: ' + n);
  }
}
