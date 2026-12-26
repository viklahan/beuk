/* The typesetting engine beside the studio, seen from the page: one hidden, sandboxed frame (frame.ts) that sets the
   print document's sections, the studio's faces handed to it as bytes, and what it has set kept, so a section that has
   not changed is never set twice. Both studios use this file: 2.0 imports it, 1.0's page loads the script `npm run
   typeset` makes of it (client/assets/typeset/host.js). What is set when, and what the previews show of it, is
   client/index.html's BEUK:typeset block. */
import type { PatternFile, Patterns } from '../../../src/typeset/hyphenate.js';
import { foreignScript } from '../../../src/typeset/text.js';
import type { Face, FromFrame, SectionPages, ToFrame } from './protocol';

export type { SectionPages } from './protocol';
export type Failed = { failed: string };
/** `html`: the section's markup as the print document holds it. `verso`: it starts on a left-hand page. */
export type SectionAsk = { book: BookAsk; id: string; html: string; first: boolean; verso: boolean; pitch: number | null };
/** What every section of a print document stands in. `text`: its sections, for the characters its faces must hold. */
export type BookAsk = { css: string; lang: string; dir: string; config: unknown; footnotes: string; text: string[] };

export interface HostEnv {
  document: Document;
  window: Window & typeof globalThis;
  /** Where client/assets/typeset stands, with a slash at its end: frame.js, hyphenation/, faces.json and print/ (tools/typeset/). */
  assets: string;
}
export interface Host {
  /** Why the engine sets nothing of a book of these sections, as far as its words tell (null: it sets it). */
  bookOff(sections: string[]): string | null;
  /** A section already set, or undefined. */
  peek(s: SectionAsk): SectionPages | undefined;
  set(s: SectionAsk): Promise<SectionPages | Failed>;
  /** Whether the book's words are divided where this browser divides them: the engine has no patterns for its language
   *  and asks the browser it runs in, which need not know what the renderer's knows. Known once `ready` has answered. */
  borrows(b: BookAsk): boolean;
  /** The book's faces and settings in place, so that `drawn` answers for it. */
  ready(b: BookAsk): Promise<Failed | null>;
  /** A stylesheet, or a style attribute, for drawing set pages in the studio: in the faces they were measured in. */
  drawn(css: string): string;
  /** The frame gone and everything forgotten. */
  close(): void;
  /** Sections set since the start (the tests: an edit sets one chapter, not the book). */
  readonly stats: { set: number; ms: number };
}

const READY_MS = 15000, SET_MS = 60000;
/** Versions of one section kept: both sides of the spread, before and after an undo. */
const KEEP = 6;
/** Settings kept (a trim or a typeface tried and taken back is there at once). */
const KEEP_BOOKS = 3;
/** As dom/adapter.ts LONG_DATA: a picture's bytes, which the engine hands back as a mark. */
const LONG_DATA = /data:[^"'()\s<>]{2000,}/g;

/** A line of faces.json: a font of one glyph, the hyphen, or the file the renderer has of a face (`file`). */
type Added = { family: string; style: string; weight: string; data?: string; file?: string };
/** The renderer's file of a family, beside the studio's own web font of that name. */
const alias = (family: string) => 'Beuk print ' + family;

type FaceRule = { family: string; style: string; weight: string; range: string; spans: [number, number][]; url: string };

/** "U+0000-00FF, U+0131, U+4??" as spans of code points; none given: every character. */
export function spansOf(range: string): [number, number][] {
  const out: [number, number][] = [];
  for (const part of range.split(',')) {
    const m = /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/i.exec(part);
    if (!m) continue;
    out.push([parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[2] ?? m[1].replace(/\?/g, 'F'), 16)]);
  }
  return out.length ? out : [[0, 0x10ffff]];
}

/** The language tags a print document names, each with its file of hyphenation patterns (deploy/renderer/typeset.mjs
 *  patternsFor, which reads the same document whole: 'en-CA' takes 'en''s; one there are none for is left out). */
export function patternFiles(index: Record<string, string>, lang: string, text: string[]): [tag: string, file: string][] {
  const out = new Map<string, string>();
  for (const html of [`<html lang="${lang}">`, ...text]) {
    for (const m of html.matchAll(/\slang="([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{1,8})*)"/g)) {
      const tag = m[1].toLowerCase(), short = tag.split('-')[0];
      const file = Object.hasOwn(index, tag) ? index[tag] : Object.hasOwn(index, short) ? index[short] : null;
      if (file) out.set(tag, file);
    }
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1));
}

export function createHost(env: HostEnv): Host {
  const { document, window } = env;
  let frame: HTMLIFrameElement | null = null;
  let ready: Promise<void> | null = null;
  /** What the frame holds now: the document's key and its faces. */
  let held = '';
  let n = 0;
  const waiting = new Map<number, { yes: (r: SectionPages) => void; no: (e: Error) => void }>();
  let booked: (() => void) | null = null;
  /** Settings, the newest last → section markup without its pictures' bytes → variant → what was set. */
  const books = new Map<string, Map<string, Map<string, SectionPages>>>();
  const stats = { set: 0, ms: 0 };
  let queue: Promise<unknown> = Promise.resolve();
  let rules: FaceRule[] | null = null;
  const files = new Map<string, Promise<ArrayBuffer>>();
  let added: Promise<Added[]> | null = null;
  /** The families drawn in the renderer's own files, and what is in the studio's document already. */
  const printed = new Set<string>(), shown = new Set<Added>();

  const post = (m: ToFrame) => frame!.contentWindow!.postMessage(m, '*'); // (its origin is opaque: no address would match)
  const late = <T,>(p: Promise<T>, ms: number, what: string): Promise<T> => {
    let t = 0;
    return Promise.race([p, new Promise<T>((_, no) => { t = window.setTimeout(() => no(new Error(what)), ms); })]).finally(() => window.clearTimeout(t));
  };
  let onReady: (() => void) | null = null;
  const hear = (e: MessageEvent) => {
    if (!frame || e.source !== frame.contentWindow) return;
    const m = e.data as FromFrame;
    if (m.kind === 'ready') onReady?.();
    else if (m.kind === 'booked') booked?.();
    else {
      const w = waiting.get(m.n);
      waiting.delete(m.n);
      if (m.kind === 'set') w?.yes(m.result); else w?.no(new Error(m.error));
    }
  };
  const drop = () => {
    window.removeEventListener('message', hear);
    frame?.remove();
    frame = null; ready = null; held = '';
    for (const w of waiting.values()) w.no(new Error('closed'));
    waiting.clear();
  };
  const open = (): Promise<void> => (ready ??= (async () => {
    const js = await (await fileAt('frame.js')).text();
    const nonce = Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    const f = document.createElement('iframe');
    // no allow-same-origin: the frame is a stranger to the studio, in a process of its own where the browser gives one
    f.setAttribute('sandbox', 'allow-scripts');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.title = '';
    f.style.cssText = 'position:fixed;inset-inline-start:-20000px;top:0;width:800px;height:1000px;border:0;visibility:hidden;pointer-events:none';
    f.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; font-src data:">` +
      `<script nonce="${nonce}">${js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script></head><body></body></html>`;
    frame = f;
    window.addEventListener('message', hear);
    const up = new Promise<void>((yes) => { onReady = yes; });
    document.body.append(f);
    await late(up, READY_MS, 'no-frame');
  })().catch((e) => { drop(); throw e; }));

  const fileAt = async (name: string): Promise<Response> => {
    const r = await window.fetch(env.assets + name);
    if (!r.ok) throw new Error(name + ' ' + r.status);
    return r;
  };
  /** The studio's own @font-face rules (client/assets/fonts), read once. */
  const faceRules = (): FaceRule[] => {
    if (rules?.length) return rules;
    rules = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let list: CSSRuleList;
      try { list = sheet.cssRules; } catch { continue; } // another origin's
      for (const r of Array.from(list)) {
        if (r.constructor.name !== 'CSSFontFaceRule' && (r as CSSRule).type !== 5) continue;
        const st = (r as CSSFontFaceRule).style;
        const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(st.getPropertyValue('src'));
        if (!url || /^data:/.test(url[1])) continue; // (a face of the book's own is in its stylesheet)
        const range = st.getPropertyValue('unicode-range');
        rules.push({
          family: st.getPropertyValue('font-family').trim().replace(/^["']|["']$/g, ''), style: st.getPropertyValue('font-style') || 'normal',
          weight: st.getPropertyValue('font-weight') || '400', range, spans: spansOf(range), url: new URL(url[1], sheet.href ?? document.baseURI).href,
        });
      }
    }
    return rules;
  };
  const fileOf = (url: string): Promise<ArrayBuffer> => {
    let p = files.get(url);
    if (!p) {
      p = window.fetch(url).then((r) => { if (!r.ok) throw new Error('font ' + r.status); return r.arrayBuffer(); });
      p.catch(() => files.delete(url));
      files.set(url, p);
    }
    return p;
  };
  const addedFaces = (): Promise<Added[]> => {
    if (!added) {
      added = fileAt('faces.json').then((r) => r.json() as Promise<Added[]>);
      added.catch(() => { added = null; });
    }
    return added;
  };
  const data = new Map<string, Promise<unknown>>();
  const dataAt = <T,>(name: string): Promise<T> => {
    let p = data.get(name);
    if (!p) {
      p = fileAt('hyphenation/' + name + '.json').then((r) => r.json());
      p.catch(() => data.delete(name));
      data.set(name, p);
    }
    return p as Promise<T>;
  };
  const bytesOf = (a: Added): Promise<ArrayBuffer> =>
    a.file ? fileOf(new URL(env.assets + a.file, document.baseURI).href) : Promise.resolve(Uint8Array.from(window.atob(a.data!), (c) => c.charCodeAt(0)).buffer as ArrayBuffer);
  /** The same faces in the studio's document: the renderer's files under a name of their own (the studio's text stays as
   *  it is), a hyphen beside the web font that lacks it. */
  const show = async (a: Added): Promise<void> => {
    if (shown.has(a)) return;
    shown.add(a);
    const f = new window.FontFace(a.file ? alias(a.family) : a.family, (await bytesOf(a)).slice(0), { style: a.style, weight: a.weight, ...(a.file ? {} : { unicodeRange: 'U+2010' }) });
    await f.load();
    document.fonts.add(f);
    if (a.file) printed.add(a.family);
  };

  /** The document's setting in the frame: sent when it changes, or when the text comes to need another face or language. */
  let settled: BookAsk | null = null, tags: Record<string, string> | null = null;
  const settle = async (b: BookAsk): Promise<void> => {
    await open();
    if (settled === b && held) return;
    const points = new Set<number>([0x20, 0x61]);
    for (const t of b.text) for (const m of t.matchAll(/[^\u0000-\u007e]+/g)) for (const c of m[0]) points.add(c.codePointAt(0)!);
    const list = [...points];
    const more = (await addedFaces()).filter((a) => b.css.includes(a.family)), own = new Set(more.filter((a) => a.file).map((a) => a.family));
    const use = faceRules().filter((r) => !own.has(r.family) && b.css.includes(r.family) && r.spans.some(([lo, hi]) => list.some((c) => c >= lo && c <= hi)));
    const tongues = patternFiles((tags = await dataAt<Record<string, string>>('index')), b.lang, b.text);
    const key = JSON.stringify([b.css, b.lang, b.dir, b.config, b.footnotes, use.map((r) => r.url), [...own], tongues]);
    settled = b;
    if (key === held) return;
    held = '';
    // (a face that cannot be fetched stops the setting: pages set in another face would be wrong pages)
    const faces: Face[] = await Promise.all(use.map(async (r) => ({ family: r.family, style: r.style, weight: r.weight, range: r.range, data: await fileOf(r.url) })));
    for (const a of more) faces.push({ family: a.family, style: a.style, weight: a.weight, range: a.file ? '' : 'U+2010', data: await bytesOf(a) });
    await Promise.all(more.map(show));
    const patterns: Patterns = {};
    for (const [tag, file] of tongues) {
      const { left, right, patterns: p, exceptions, capitals, serbian } = await dataAt<PatternFile>(file);
      patterns[tag] = { left, right, patterns: p, exceptions, capitals, serbian };
    }
    const heard = new Promise<void>((yes) => { booked = yes; });
    post({ kind: 'book', css: b.css, lang: b.lang, dir: b.dir, faces, patterns, config: b.config, footnotes: b.footnotes });
    await late(heard, SET_MS, 'time');
    held = key;
  };

  type Done = Map<string, Map<string, SectionPages>>;
  const keyed = new WeakMap<BookAsk, string>();
  /** What is set of a book in these settings, which become the newest. */
  const doneOf = (b: BookAsk): Done => {
    let k = keyed.get(b);
    if (k === undefined) keyed.set(b, (k = JSON.stringify([b.css, b.lang, b.dir, b.config, b.footnotes])));
    const done: Done = books.get(k) ?? new Map();
    books.delete(k);
    books.set(k, done);
    for (const old of [...books.keys()].slice(0, -KEEP_BOOKS)) books.delete(old);
    return done;
  };
  const idOf = (html: string) => /^<section[^>]* id="(ps-\d+)"/.exec(html)?.[1] ?? '';
  /** A section's markup with each picture's bytes as their size and a few of them: what tells one version from another. */
  const leans = new Map<string, { html: string; lean: string }>();
  const lean = (html: string): string => {
    const id = idOf(html), had = leans.get(id);
    if (had && had.html === html) return had.lean;
    const out = html.includes('data:')
      ? html.replace(LONG_DATA, (d) => { let few = ''; for (let i = 1; i < 60; i++) few += d[Math.floor((d.length * i) / 60)]; return 'data:' + d.length + few; })
      : window.structuredClone(html); // (a copy: a slice would hold the whole document it was cut from)
    leans.set(id, { html, lean: out });
    return out;
  };
  const variant = (s: SectionAsk) => (s.first ? 'f' : '') + (s.verso ? 'v' : 'r') + (s.pitch ?? '');
  const keep = (done: Done, s: SectionAsk, r: SectionPages) => {
    const key = lean(s.html);
    let v = done.get(key);
    if (!v) done.set(key, (v = new Map()));
    v.set(variant(s), r);
    const same = [...done.keys()].filter((h) => idOf(h) === s.id);
    for (const h of same.slice(0, Math.max(0, same.length - KEEP))) done.delete(h);
  };
  const scripts = new Map<string, { latin: number; other: [string, number][] }>();
  const scriptsOf = (html: string) => {
    const key = lean(html);
    let v = scripts.get(key);
    if (!v) {
      const other = new Map<string, number>();
      let latin = 0;
      for (const text of key.replace(/<[^>]*>/g, '\u0000').split('\u0000')) {
        const len = text.trim().length;
        if (!len) continue;
        const s = foreignScript(text);
        if (s) other.set(s, (other.get(s) ?? 0) + len); else latin += len;
      }
      v = { latin, other: [...other] };
      if (scripts.size > 2000) scripts.clear();
      scripts.set(key, v);
    }
    return v;
  };

  return {
    stats,
    bookOff(sections) { // (dom/adapter.ts bookScript: a fifth of the letters)
      let latin = 0;
      const other = new Map<string, number>();
      for (const h of sections) { const v = scriptsOf(h); latin += v.latin; for (const [k, n] of v.other) other.set(k, (other.get(k) ?? 0) + n); }
      const [top, most] = [...other].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
      return most > 0.2 * (latin + most) ? 'script:' + top : null;
    },
    borrows: (b) => !!tags && !/^(ar|he|iw|fa|ur|ks|sd|yi)\b/i.test(b.lang) && !patternFiles(tags, b.lang, []).length, // (those are never divided)
    ready(b) {
      const job = queue.then(async (): Promise<Failed | null> => {
        try { await settle(b); return null; } catch (e) { return { failed: String((e as Error)?.message ?? e) }; }
      });
      queue = job;
      return job;
    },
    drawn(css) {
      for (const f of printed) if (css.includes(f)) css = css.replace(new RegExp(`(["']|&quot;)${f}\\1`, 'g'), (_, q: string) => q + alias(f) + q);
      return css;
    },
    peek: (s) => doneOf(s.book).get(lean(s.html))?.get(variant(s)),
    set(s) {
      const b = s.book, into = doneOf(b);
      const job = queue.then(async (): Promise<SectionPages | Failed> => {
        const had = into.get(lean(s.html))?.get(variant(s));
        if (had) return had;
        try {
          await settle(b);
          const k = ++n;
          const got = new Promise<SectionPages>((yes, no) => waiting.set(k, { yes, no }));
          post({ kind: 'set', n: k, id: s.id, html: s.html, first: s.first, verso: s.verso, pitch: s.pitch });
          const r = await late(got, SET_MS, 'time');
          if (r.html != null) {
            // the pictures stayed here: put back where they were (adapter.ts LONG_DATA)
            const data = s.html.match(LONG_DATA) ?? [];
            r.html = r.html.replace(/\ue000(\d+)\ue000/g, (_, i) => data[Number(i)] ?? '');
          }
          stats.set++; stats.ms += r.ms;
          keep(into, s, r);
          return r;
        } catch (e) {
          const why = String((e as Error)?.message ?? e);
          if (why === 'time' || why === 'no-frame') drop();
          return { failed: why };
        }
      });
      queue = job.catch(() => undefined);
      return job;
    },
    close() { drop(); books.clear(); leans.clear(); scripts.clear(); },
  };
}
