import * as Y from 'yjs';
import { bodyKeyOf, notesOnly, sectionByKey, sectionKeys, sectionPlain } from '@book/editor/index.js';
import { bookState, closureIfLoaded, pageEnv, structEnv, styleEnv, writeEnv, type Closure, type State } from '../closure/index';
import { ValueSession, patchValue, plainCopy } from '../book/valueSession';
import { placeKey } from '../notebook/notebook';
import { repackHistory } from '../history/history';
import { desk } from '../environment/page';
import { allTextArrived, onSettleWrites, watchBook } from '../book/store';
import { anchorsOnly } from '../revision/anchors';
import { pictureSrc } from '../pictures/pictures';
import { readThemes, serializeThemes, writeThemes } from './themes';

/* Step 5 wave 4a (inventory D1, D2): the Style tab — the data side.

   Everything is 1.0's own code (client/index.html "UI: typography studio", BEUK:bookcolour, the flourishes, the
   custom themes and the uploaded fonts), lifted into the browser closure. 1.0's handlers edit its global
   `state.theme`, `activePreset`, `bookColour`, `customThemes`, `fonts`, `images` (a flourish) and, when a face
   leaves, `coverRecipe`. 2.0 runs that code on 1.0's state of the open book (styleRun) and, when the call returns,
   writes into the Y `meta` map exactly what 1.0's serializeBook writes for each of those keys — and only the keys
   whose serialized form changed in the call (constraint 30). So opening the tab, browsing the presets and opening
   the creator write nothing (review focus #4).

   One state per session (as the Covenant's, src/covenant/covenant.ts): while nothing else changes the book and no
   other part of the studio set a state of its own into the shared closure, the next call runs on the very same
   state (the creator's draft and 1.0's handlers keep no references into it, but the session saves a rebuild per
   event). A range dragged or a name typed (an `input` event) is written after 300 ms of quiet, as the Covenant's
   typing; everything else at once.

   The tab's HTML is 1.0's renderers' (innerHTML strings built from the book's values). Some of those values reach
   the markup unescaped in 1.0 (a flourish's mediaType in an <img src>, a font family in a style attribute), and the
   book is untrusted: every innerHTML 1.0 writes into the tab is parsed inert first (a <template>), cleaned (no
   script-bearing element, no on* attribute, an <img> only from 2.0's checked picture URL) and only then put in place
   (safeHtml, through the `$` 1.0's code reaches the tab by). */

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The keys the Style tab's code can change, as serializeBook writes them. */
export const STYLE_KEYS = ['theme', 'activePreset', 'colour', 'fonts', 'customThemes', 'images', 'coverRecipe',
  // wave 4c: the cover maker's "Use as My Cover", Project Settings' Upload Cover and Remove (1.0's state.cover)
  'cover'] as const;
type Key = (typeof STYLE_KEYS)[number];
type Out = Partial<Record<Key, unknown>>;

/** `base`: each key's serialized form as loaded (or last written), to see what a call changed; `values`: the book values
 *  the state was loaded from (or last written), the base every write is made against (Task 9: what another tab changed
 *  meanwhile stays). */
/** `out`: each key as serializedStyle wrote it when the state was built (or last written): a write lays over the base
 *  only what changed from it (fix round 1, I-1). */
type Session = { ydoc: Y.Doc; state: State; ver: number; base: Sig; hidden: Hidden; values: ValueSession; out: Out; whole: Whole };
/** Fix round 2: the cover and its recipe as objects of the session's state (when it was built, or last written). 1.0
 *  edits a recipe in place (a face leaving: its elements' fonts) but sets a new one when the writer chooses a whole
 *  design: the cover maker's "Use as My Cover" (adoptCoverRecipe: state.coverRecipe = normalizeCoverRecipe(the maker's
 *  working recipe), state.cover its picture), Project Settings' upload and Remove. A value the call replaced is the
 *  writer's whole choice and is written whole; one it edited in place, only what changed in it. */
type Whole = { coverRecipe: unknown; cover: unknown };
const WHOLE_KEYS = ['coverRecipe', 'cover'] as const;
const wholeOf = (st: State): Whole => ({ coverRecipe: (st as unknown as Rec).coverRecipe, cover: (st as unknown as Rec).cover });
/** The book values the session hides from 1.0's code (sourceSafe), each with what the book stores, put back whenever
 *  the session writes that list: the book keeps them exactly. */
type Hidden = { images: Map<unknown, Rec>; fonts: Map<unknown, Rec>; cover?: Rec };
/** Each key's serialized form: JSON for the small ones; for `images` and `fonts`, their fields with the bytes held
 *  by reference (compared with ===: no copy, no hash of megabytes per event). */
type Sig = { json: Partial<Record<Key, string>>; images: unknown[][]; fonts: unknown[][]; cover: unknown[][] };

let session: Session | null = null;
/** A doc's transactions since the session last matched it: `n` counts them; `touched` holds the section keys whose
 *  body text alone changed; `full` is set by anything else (meta, the order, the layout, a section's own fields, the
 *  blobs, a v1 doc). The session's own writes (styleFlush) are not counted: its state already holds them. */
type Ver = { n: number; touched: Set<string>; full: boolean };
const versions = new WeakMap<Y.Doc, Ver>();
function verOf(ydoc: Y.Doc): Ver {
  let v = versions.get(ydoc);
  if (!v) {
    v = { n: 0, touched: new Set(), full: false };
    const box = v;
    // the whole book (watchBook): a transaction of the spine is anything but a chapter's text (values, the order, a
    // section's own fields, the blobs); a transaction of a body doc (bodies.ts bodyKeyOf) is that chapter's text alone
    watchBook(ydoc, (_docKey, tr: Y.Transaction) => {
      if (flushing && session?.ydoc === ydoc) return;
      // a chapter's comments and suggestions never reach the output (normalizeSection keeps none): nothing to redo
      // nor a suggestion's anchors (a body doc's suggest-anchors map): where a suggestion sits, not the text
      if (notesOnly(ydoc, tr) || anchorsOnly(tr)) return;
      box.n++;
      if (box.full) return;
      const body = tr.doc === ydoc ? null : bodyKeyOf(tr.doc);
      if (!body || body.spine !== ydoc) {
        box.full = true;
        box.touched.clear();
        return;
      }
      box.touched.add(body.key);
    });
    versions.set(ydoc, v);
  }
  return v;
}
/** The session matches the doc as it stands. */
function settled(ydoc: Y.Doc): void {
  const v = verOf(ydoc);
  v.touched.clear();
  v.full = false;
}
const isCurrent = (v: Ver): boolean => !v.full && v.touched.size === 0;
/** Session counters (tests and the e2e read them): full rebuilds, section patches, and the sections the last patch read. */
export const styleStats = { builds: 0, patches: 0, lastRead: 0 };

/** What 1.0's serializeBook writes for the Style keys of the closure's current state (undefined: no key). */
export function serializedStyle(c: Closure): Out {
  const a = c.api;
  const st = c.getState() as unknown as Rec & { theme: Rec };
  const h = session && session.state === (st as unknown) ? session.hidden : null;
  const back = (list: unknown, m: Map<unknown, Rec> | undefined) => (Array.isArray(list) ? list.map((x) => (m && m.get(x)) ?? x) : []);
  const themeCopy: Rec = Object.assign({}, st.theme);
  if (st.theme.header) themeCopy.header = JSON.parse(JSON.stringify(st.theme.header));
  else delete themeCopy.header;
  return {
    theme: themeCopy,
    activePreset: st.activePreset,
    colour: a.bookColourSet() ? a.bookColour() : undefined,
    fonts: back(st.fonts, h?.fonts).map((f) => a.normalizeCustomFont(f)).filter(Boolean),
    customThemes: serializeThemes(c, st.customThemes),
    images: h && h.images.size ? back(st.images, h.images) : st.images,
    coverRecipe: st.coverRecipe ? a.normalizeCoverRecipe(st.coverRecipe) : null,
    // wave 4c: serializeBook's `cover: state.cover` — a cover hidden from 1.0's code (sourceSafe) is the book's own
    // while 1.0 has not replaced or removed it
    cover: st.cover === null && h?.cover ? h.cover : st.cover,
  };
}
const SMALL: Key[] = ['theme', 'activePreset', 'colour', 'customThemes', 'coverRecipe'];
function sigOf(out: Out): Sig {
  const json: Sig['json'] = {};
  for (const k of SMALL) json[k] = out[k] === undefined ? 'undefined' : JSON.stringify(out[k]);
  const list = (v: unknown, fields: string[]) => (Array.isArray(v) ? v.map((x) => (isRec(x) ? fields.map((f) => x[f]) : [x])) : []);
  return {
    json,
    images: list(out.images, ['id', 'name', 'mediaType', 'ext', 'data', 'flourish', 'credit']),
    fonts: list(out.fonts, ['id', 'name', 'family', 'ext', 'mediaType', 'data', 'kind', 'signatureKey', 'aspectRatio', 'svgPath']), // BEUK:signatures
    cover: out.cover === undefined ? [['undefined']] : list([out.cover], ['data', 'mediaType', 'ext', 'name']),
  };
}
const sameRows = (a: unknown[][], b: unknown[][]) =>
  a.length === b.length && a.every((r, i) => r.length === b[i]!.length && r.every((v, j) => (isRec(v) ? JSON.stringify(v) === JSON.stringify(b[i]![j]) : v === b[i]![j])));
function changedKeys(a: Sig, b: Sig): Key[] {
  const out: Key[] = SMALL.filter((k) => a.json[k] !== b.json[k]);
  if (!sameRows(a.images, b.images)) out.push('images');
  if (!sameRows(a.fonts, b.fonts)) out.push('fonts');
  if (!sameRows(a.cover, b.cover)) out.push('cover');
  return out;
}

/** 1.0's state of the open book for the Style tab: the whole book (as applyBookDoc holds it: ARRIVE, plus its
 *  custom themes and active preset lines), set into the closure. */
function build(c: Closure, ydoc: Y.Doc): Session {
  const { book, state } = bookState(c, ydoc);
  const values = new ValueSession(ydoc, STYLE_KEYS); // the base, read with the book the state is built from
  const st = state as State & Rec;
  const a = c.api;
  // applyBookDoc's lines ARRIVE (the EPUB build's arrival) leaves out
  st.activePreset = book.activePreset || (book.theme ? null : a.PRESETS[0]!.id);
  st.customThemes = readThemes(c, book.customThemes);
  const hidden = sourceSafe(c, st, book); // book values 1.0's code takes unescaped (below)
  c.setState(st);
  const s: Session = { ydoc, state: st, ver: verOf(ydoc).n, base: { json: {}, images: [], fonts: [], cover: [] }, hidden, values, out: {}, whole: wholeOf(st) };
  session = s;
  const out0 = serializedStyle(c);
  s.base = sigOf(out0);
  s.out = plainCopy(out0);
  settled(ydoc);
  styleStats.builds++;
  return s;
}

/** Only section bodies changed since the session matched the doc: each touched section read again (exportBook's
 *  sectionPlain, ARRIVE's normalizeSection) and put in its place; the state and every other section stay the same
 *  objects. False (nothing changed) when a touched section is gone or not where the state holds it: rebuild. */
function patch(c: Closure, s: Session): boolean {
  const y = s.ydoc;
  const v = verOf(y);
  const list = (s.state as unknown as { sections: Rec[] }).sections;
  if (!Array.isArray(list)) return false;
  const keys = sectionKeys(y);
  if (keys.length !== list.length) return false;
  const next: Array<[number, Rec]> = [];
  for (const key of v.touched) {
    const i = keys.indexOf(key);
    const map = sectionByKey(y, key);
    if (i < 0 || !(map instanceof Y.Map)) return false;
    const plain = sectionPlain(y, key, `sections[${i}]`) as Rec;
    const stored = typeof plain.id === 'string' && plain.id ? plain.id : null;
    if (stored !== null && list[i]!.id !== stored) return false;
    const sec = c.api.normalizeSection(structuredClone(plain));
    if (stored === null) sec.id = list[i]!.id; // the id normalizeSection minted when the state was built stays
    next.push([i, sec]);
  }
  const out = list.slice();
  for (const [i, sec] of next) out[i] = sec;
  (s.state as unknown as { sections: Rec[] }).sections = out;
  s.ver = v.n;
  styleStats.patches++;
  styleStats.lastRead = next.length;
  settled(y);
  return true;
}

/** 1.0's state of the open book, current. Null without a book or a closure, or while a chapter's text has not arrived. */
export function styleEnter(): Closure | null {
  const c = closureIfLoaded();
  const ydoc = desk.ydoc;
  // (Task 7) and while a chapter's text has not arrived in this tab: 1.0's state is the whole book, not readable yet
  if (!c || !ydoc || !allTextArrived(ydoc)) return null;
  const s = session;
  const v = verOf(ydoc);
  if (s && s.ydoc === ydoc && (s.ver === v.n || isCurrent(v))) {
    // the book is unchanged: another session (the preview, the export, My themes) only set its own state into the
    // closure. Ours stands again. Rebuilding here would drop an edit a call still open has made (it has no held flag
    // until its call ends): seen as a header style lost when the preview redrew inside the select's change.
    if (c.getState() !== s.state) c.setState(s.state);
    return c;
  }
  // wave 4b's cost, removed: a keystroke re-reads only the section it changed (the state keeps any held edit)
  if (s && s.ydoc === ydoc && !v.full && v.touched.size) {
    if (c.getState() !== s.state) c.setState(s.state);
    if (patch(c, s)) return c;
  }
  if (s && (held || depth > 0)) styleFlush(); // a held edit, or an open call's edit, is written before the state is built again
  session = build(c, ydoc);
  return c;
}

let flushing = false;
/** True while the session writes (the Style tab's own meta observer leaves those transactions alone). */
export const styleWriting = (): boolean => flushing;

/** Write what 1.0 changed: each Style key whose serialized form changed, as serializeBook writes it. */
export function styleFlush(): void {
  if (held) {
    clearTimeout(held);
    held = null;
  }
  const c = closureIfLoaded();
  const s = session;
  if (!c || !s) return;
  if (c.getState() !== s.state) c.setState(s.state);
  const out = serializedStyle(c);
  const sig = sigOf(out);
  const keys = changedKeys(s.base, sig);
  if (!keys.length) return;
  const y = s.ydoc;
  // each changed key: only what changed in its serialized form since the state was built (or last written), laid over
  // the stored base (Task 9; fix round 1, I-1: 1.0's defaults for what the stored value lacks are never written);
  // undefined: the key goes (nothing is written when the book has none)
  const after: Rec = {};
  const replaced = (k: Key): boolean => (WHOLE_KEYS as readonly string[]).includes(k) && (s.state as unknown as Rec)[k] !== s.whole[k as keyof Whole];
  for (const k of keys) if (k !== 'customThemes') after[k] = replaced(k) ? out[k] : patchValue(s.values.base(k), s.out[k], out[k]);
  const themes = keys.includes('customThemes');
  const themesAfter = themes ? patchValue(s.values.base('customThemes'), s.out.customThemes, out.customThemes) : undefined;
  const write = () => {
    for (const k of Object.keys(after)) if (after[k] !== undefined) placeKey(y, k);
    s.values.flush(after);
    if (themes) writeThemes(y, themesAfter, s.values);
  };
  flushing = true;
  try {
    if (!s.values.changed(themes ? { ...after, customThemes: themesAfter } : after).length) {
      // what changed in the serialized form is what the book already holds: nothing to write
    } else if (keys.includes('images') || keys.includes('fonts') || keys.includes('cover')) {
      // History names the book's pictures, fonts and cover: packed again in the same transaction (wave 1a ruling 2)
      repackHistory(c, y, write);
      c.setState(s.state); // repackHistory read the book with bookState, which set its own state: ours stands again
    } else y.transact(write);
  } finally {
    flushing = false;
  }
  s.base = sig;
  s.out = plainCopy(out);
  s.whole = wholeOf(s.state);
  // the session's own writes are not counted (verOf), so a keystroke made before them is still owed to the state
  if (isCurrent(verOf(y))) s.ver = verOf(y).n;
  if (keys.includes('cover')) delete s.hidden.cover;
}

/** Wave 4c: 1.0's clearCover was run (Project Settings' Remove): a cover the session hid is removed too. */
export function styleCoverCleared(): void {
  if (session) delete session.hidden.cover;
}

/* ---- the toast 1.0's code raises ---- */
type ToastAction = { label: string; ms?: number; onClick: () => void };
export const styleUi: { toast: (msg: string, icon?: string, action?: ToastAction) => void } = { toast: () => undefined };

let depth = 0;
/* ---- the FontFaces the book's own faces became (1.0's registerUploadedFont adds them to document.fonts) ----
   Every face the page gains during a session is the open book's: they are taken out again when the book goes
   (styleRelease), and 1.0's registeredFontIds is cleared, so another book's face of the same family name is its own. */
const owned = new Set<FontFace>();
let facesBefore: Set<FontFace> | null = null;
function pageFaces(): Set<FontFace> | null {
  const set = typeof document !== 'undefined' ? (document as Document & { fonts?: Iterable<FontFace> }).fonts : undefined;
  if (!set || typeof (set as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== 'function') return null;
  return new Set(set as Iterable<FontFace>);
}
function noteFaces(): void {
  const before = facesBefore;
  facesBefore = null;
  const now = before && pageFaces();
  if (!before || !now) return;
  for (const f of now) if (!before.has(f)) owned.add(f);
}
let kept: { toast: typeof structEnv.toast; edited: typeof writeEnv.noteBookEdited } | null = null;
let pauseWrite = false;
const PAUSE_MS = 300;
let held: ReturnType<typeof setTimeout> | null = null;
function hold(): void {
  if (held) clearTimeout(held);
  held = setTimeout(() => {
    held = null;
    if (depth > 0) return hold();
    styleFlush();
  }, PAUSE_MS);
}
/** Write a held edit now (nothing when none is held) — also from inside a running call: the write is diff-based, so
 *  the call's own end writes again only what it changes after this. */
export function styleSettle(): void {
  if (held) styleFlush();
}
onSettleWrites(styleSettle);

/** The first half of styleRun, for 1.0's own listeners: the book's state stands, its toast and save are caught; the
 *  returned function (once) writes what changed. Null without a book or a closure. */
export function styleBegin(paused = false): (() => void) | null {
  const c = styleEnter();
  if (!c) return null;
  depth++;
  if (depth === 1) {
    facesBefore = pageFaces();
    kept = { toast: structEnv.toast, edited: writeEnv.noteBookEdited };
    structEnv.toast = (msg, icon, action) => styleUi.toast(msg, icon, action);
    writeEnv.noteBookEdited = () => undefined; // 1.0's save: styleFlush writes when the call returns
    pauseWrite = paused;
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (depth === 1) {
      if (kept) {
        structEnv.toast = kept.toast;
        writeEnv.noteBookEdited = kept.edited;
        kept = null;
      }
      try {
        if (pauseWrite) hold();
        else styleFlush();
      } finally {
        pauseWrite = false;
        depth--;
        noteFaces();
      }
      return;
    }
    depth--;
  };
}

/** 1.0's Style code on the open book: `fn` runs on 1.0's state of it; what it changed is written when it returns.
 *  Undefined without a book or a closure. */
export function styleRun<T>(fn: (c: Closure) => T, paused = false): T | undefined {
  const end = styleBegin(paused);
  if (!end) return undefined;
  try {
    return fn(closureIfLoaded()!);
  } finally {
    end();
  }
}
// 1.0's uploads read their file, then edit the book's state: the FileReader's callbacks run in a session
styleEnv.run = (fn) => void styleRun(() => fn());

/** Forget the session (a test, or the book went). */
export function styleReset(): void {
  if (held) clearTimeout(held);
  held = null;
  session = null;
}
/** The session's state, for the tests. */
export const styleState = (): State | null => session?.state ?? null;

/* ---- 1.0's HTML, made safe before it reaches the tab ----
   An ALLOWLIST of what 1.0's Style renderers write (renderStudio, renderFlourishes, renderMyThemes, renderFonts,
   renderBookColour, fontOptionsHtml, tcBaseOptions, buildCreatorControls, renderTcPreview, ORNAMENTS' SVG): anything
   else — SVG animation (animate, set, animateMotion, animateTransform), use, a, foreignObject, math, style
   elements, scripts, frames — is dropped with its content; an attribute not on the list goes (so are SVG animation
   attributes: values, to, from, by, attributeName). A style attribute keeps only the typographic properties 1.0 sets
   (font-family, size, alignment, casing, margins…, and the swatch's --sw), each with a plain value: no url(), no
   expression, no escape. SVG presentation values are checked by shape. An <img src> stands only as 2.0's own checked
   data: URL for the picture its bytes are (pictureSrc). */
const TAGS = new Set(['div', 'span', 'p', 'b', 'i', 'em', 'strong', 'small', 'br', 'h4', 'button', 'img', 'label', 'select', 'option', 'optgroup', 'input',
  'svg', 'g', 'path', 'rect', 'circle',
  // wave 5a: the export modal's results (the validator's and the audit's lists, a failed line's error-dictionary link)
  'ul', 'li', 'a',
  // wave 5c: the ACX script's and the submission manuscript's dialogs (acxRender, msRender: headings, the file and
  // pronunciation tables, the contact block's address field)
  'h3', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'textarea',
  // wave 6: the import report (irRenderReport: its groups as <details>, each item's before and after as <code>)
  'details', 'summary', 'code',
  // store publishing checks (BEUK:ebookcheck): a store's own sentence, quoted as the store wrote it
  'q']);
const ATTRS = new Set(['class', 'id', 'title', 'alt', 'role', 'tabindex', 'type', 'value', 'label', 'for', 'min', 'max', 'step', 'checked', 'disabled', 'selected',
  'placeholder', 'xmlns', 'viewbox', 'focusable', 'width', 'height', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'd', 'fill', 'stroke', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'opacity', 'src', 'style',
  // wave 4c: the cover maker's spine and back controls (sbBuildControls: a text's maxlength, a file input's accept)
  'maxlength', 'accept',
  // wave 5c: the manuscript's fields (a textarea's rows, the e-mail field's autocomplete) and its title page's dir
  'rows', 'autocomplete', 'dir',
  // wave 6: a report group shown open (irRenderReport: the dropped group, or one of six items or fewer)
  'open',
  // wave 7b: the new beta link's field (betaRenderSection: readonly)
  'readonly',
  // store publishing checks (BEUK:ebookcheck): the quoted store sentence's language (lang="en"; a language tag only)
  'lang']);

const STYLE_PROPS = new Set(['font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'text-align', 'text-transform', 'letter-spacing',
  'line-height', 'opacity', 'margin', 'margin-top', 'margin-bottom', 'display', '--sw',
  // wave 4c: the cover maker's swatches (background) and the hardcover legend (color, background), paint values only
  'color', 'background', 'background-color',
  // wave 5a: the package inspector's file list (1.0 indents each file by its depth)
  'padding-left']);
/** Wave 4c: a paint value — a hex colour, rgb()/rgba() of plain numbers, a custom property of the app, or a keyword. */
const PAINT_CSS = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|var\(--[\w-]+\)|[a-z]+)$/i;
const PAINT_PROPS = new Set(['color', 'background', 'background-color']);
/** A plain CSS value: words, numbers, units, quotes, commas, hashes — nothing that loads or escapes. */
const PLAIN_CSS = /^[\p{L}\p{M}\p{N}\s#.,%'"+_-]*$/u;
const SVG_PAINT = /^(none|currentColor|#[0-9a-f]{3,8}|var\(--[\w-]+(,\s*#[0-9a-f]{3,8})?\))$/i;
const SVG_NUM = /^[-\d.\s,]*$/;
const SVG_PATH = /^[\d\s.,MLHVCSQTAZmlhvcsqtaz+-]*$/;
const MEDIA = /^[\w.+-]+\/[\w.+-]+$/;
/** Wave 5a: 1.0's error-dictionary link (beukCodeLinkHtml: /help/errors/BEUK-<letter><3 digits>). */
const HELP_LINK = /^\/help\/errors\/BEUK-[A-Z]\d{3}$/;
/** Wave 6: the import report's chips, each a link to its own group in the same dialog (irRenderReport: #ir-g-<group>). */
const IR_LINK = /^#ir-g-[a-z]+$/;
/** Wave 7b: the archive's Download link (renderArchiveList: /api/exports/<id>/download, this site's own). */
const ARC_LINK = /^\/api\/exports\/[0-9a-f-]{36}\/download$/;
/** Store publishing checks (BEUK:ebookcheck): the store's own published rule page a line cites (EBOOK_RULES.kdp.sources:
 *  a KDP help topic, the Kindle Publishing Guidelines PDF), opened in a new tab. A later store adds its own pages here. */
const STORE_SOURCE_LINK = /^https:\/\/(kdp\.amazon\.com\/en_US\/help\/topic\/[A-Z0-9]+|kindlegen\.s3\.amazonaws\.com\/AmazonKindlePublishingGuidelines\.pdf)$/;
const linkOk = (v: string): boolean => HELP_LINK.test(v) || IR_LINK.test(v) || ARC_LINK.test(v) || STORE_SOURCE_LINK.test(v);

function cleanStyle(v: string): string {
  const out: string[] = [];
  for (const decl of v.split(';')) {
    const m = /^\s*(--sw|[a-z-]+)\s*:\s*([\s\S]*?)\s*$/i.exec(decl);
    if (!m) continue;
    const prop = m[1]!.toLowerCase(), val = m[2]!;
    if (PAINT_PROPS.has(prop)) {
      if (PAINT_CSS.test(val.trim())) out.push(prop + ':' + val);
    } else if (STYLE_PROPS.has(prop) && PLAIN_CSS.test(val) && !/url|expression|javascript/i.test(val)) out.push(prop + ':' + val);
  }
  return out.length ? out.join(';') + (/;\s*$/.test(v) ? ';' : '') : '';
}
function cleanAttr(el: Element, name: string, value: string): string | null {
  const n = name.toLowerCase();
  if (n.startsWith('data-') || n.startsWith('aria-')) return /^[\w-]+$/.test(n.slice(5)) ? value : null;
  // wave 5a: a link only as 1.0's validator writes one (beukCodeLinkHtml): to this site's error dictionary, a new tab
  if (n === 'href') return el.tagName.toLowerCase() === 'a' && linkOk(value) ? value : null;
  if (n === 'target') return el.tagName.toLowerCase() === 'a' && value === '_blank' ? value : null;
  if (n === 'rel') return el.tagName.toLowerCase() === 'a' && /^noopener( noreferrer)?$/.test(value) ? value : null;
  if (!ATTRS.has(n)) return null;
  if (n === 'style') return cleanStyle(value) || null;
  if (n === 'lang') return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(value) ? value : null;
  if (n === 'src') {
    if (el.tagName.toLowerCase() !== 'img') return null;
    const m = /^data:([^;,]*);base64,([A-Za-z0-9+/=]*)$/.exec(value);
    return (m && pictureSrc({ mediaType: m[1], data: m[2] })) || null;
  }
  if (n === 'fill' || n === 'stroke') return SVG_PAINT.test(value) ? value : null;
  if (n === 'd') return SVG_PATH.test(value) ? value : null;
  if (['viewbox', 'x', 'y', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'stroke-width', 'opacity'].includes(n)) return SVG_NUM.test(value) ? value : null;
  return value;
}
/** Clean a parsed (inert) fragment in place, by the allowlist. */
export function cleanFragment(root: DocumentFragment | Element): void {
  const walk = (parent: ParentNode) => {
    for (const el of Array.from(parent.children)) {
      if (!TAGS.has(el.tagName.toLowerCase())) {
        el.remove(); // with everything inside it
        continue;
      }
      // wave 5a: a link stands only as 1.0's validator writes it — an HTML <a> to the error dictionary; any other <a>
      // (an SVG one, one to anywhere else) goes, with its content
      if (el.tagName.toLowerCase() === 'a' && !(el.namespaceURI === 'http://www.w3.org/1999/xhtml' && linkOk(el.getAttribute('href') || ''))) {
        el.remove();
        continue;
      }
      for (const at of Array.from(el.attributes)) {
        const v = cleanAttr(el, at.name, at.value);
        if (v === null) el.removeAttribute(at.name);
        else if (v !== at.value) el.setAttribute(at.name, v);
      }
      walk(el);
    }
  };
  walk(root);
}
/** 1.0's HTML, parsed inert (a <template>: nothing loads, no handler runs) and cleaned. */
function safeFragment(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html);
  cleanFragment(tpl.content);
  return tpl.content;
}
/** Put 1.0's HTML into `el`: parsed inert, cleaned, then moved in. */
export function safeHtml(el: Element, html: string): void {
  el.replaceChildren(safeFragment(html));
}
/** insertAdjacentHTML, cleaned: the nodes placed where the HTML would go. */
function safeAdjacent(el: Element, pos: string, html: string): void {
  const frag = safeFragment(html);
  const p = pos.toLowerCase();
  if (p === 'beforebegin') el.before(frag);
  else if (p === 'afterbegin') el.prepend(frag);
  else if (p === 'beforeend') el.append(frag);
  else if (p === 'afterend') el.after(frag);
}
const proxies = new WeakMap<Element, Element>();
/** An element of the Style tab as 1.0's code reaches it: every way of writing HTML into it (innerHTML, outerHTML,
 *  insertAdjacentHTML, setHTMLUnsafe) goes through the cleaner. */
function guarded(el: Element): Element {
  let p = proxies.get(el);
  if (!p) {
    p = new Proxy(el, {
      get(t, k) {
        if (k === 'insertAdjacentHTML') return (pos: string, html: string) => safeAdjacent(t, pos, html);
        if (k === 'setHTMLUnsafe' || k === 'setHTML') return (html: string) => safeHtml(t, html);
        const v = Reflect.get(t, k, t);
        return typeof v === 'function' ? v.bind(t) : v;
      },
      set(t, k, v) {
        if (k === 'innerHTML') safeHtml(t, String(v));
        else if (k === 'outerHTML') t.replaceWith(safeFragment(String(v)));
        else Reflect.set(t, k, v, t);
        return true;
      },
    });
    proxies.set(el, p);
  }
  return p;
}
/** The Style tab's root (StyleTab sets it while mounted). */
export const styleRoot: { el: HTMLElement | null } = { el: null };
/** Wave 4c: more roots whose descendants 1.0's code writes HTML into (the cover maker, Project Settings' cover row):
 *  each one's descendants are reached through the cleaner (the root itself is handed over as it is: 1.0 compares a
 *  click's target with it), a canvas never (1.0 only paints them, and draws one canvas into another). */
export const guardRoots = new Set<Element>();
const page$ = pageEnv.$;
pageEnv.$ = (id: string) => {
  const el = page$(id);
  if (!(el instanceof Element)) return el;
  if (styleRoot.el && styleRoot.el.contains(el)) return guarded(el);
  if (typeof HTMLCanvasElement !== 'undefined' && el instanceof HTMLCanvasElement) return el;
  for (const r of guardRoots) if (r !== el && r.contains(el)) return guarded(el);
  return el;
};

/* ---- at the source: book values 1.0's code takes unescaped ----
   1.0 puts book values into its markup and its CSS unescaped: a picture's data and mediaType into an <img src>
   (renderStudio, renderFlourishes), a font's data into a FontFace src (registerUploadedFont: url(data:…) — a `)` there
   adds another source), an uploaded face's family into style attributes and @font-face rules, and every theme font name
   into fontStack's quoted string, which becomes the book's stylesheet (buildBookCss). A crafted book could carry
   markup, CSS or a remote request there; 1.0 has the same gap (reported to V). So, in the session's state only:
   - a picture whose data is not base64, or whose mediaType is not a plain media type, and a font whose data is not
     base64 or whose family is not a plain name, are HIDDEN from 1.0's code (not shown, not offered, never a FontFace);
     the book keeps them exactly as stored (the session puts them back whenever it writes that list);
   - a theme font name (body, heading, the header design's three; the book's theme and every custom theme) that is
     neither a library face nor one of the book's shown uploaded families becomes 1.0's own default (removeUploadedFont's
     fallbacks: EB Garamond, Libre Baskerville, the heading face), written only with the next theme write;
   - a font stored without an id gets a stable one (its place: "fx<n>"), not 1.0's random uid on every read. */
export const B64 = /^[A-Za-z0-9+/=\s]*$/;
/** A picture id as 1.0 makes them (uid: letters and digits), or as the sample and imports name them (with - and _). */
export const PICTURE_ID = /^[\w-]+$/;
/** A family name safe in a quoted CSS string, a style attribute and a FontFace: letters (any script), digits, spaces
 *  and . , & ( ) + _ - only. */
export const SAFE_FAMILY = /^[\p{L}\p{M}\p{N} _.,&()+-]+$/u;
/** Wave 4b: a header style as a class name, and an indent as a plain CSS length. */
const PLAIN_ID = /^[\w-]*$/;
const PLAIN_LEN = /^\d*\.?\d+(em|rem|px|pt|%)?$/;
/** Review round 2: the theme's numeric fields, and a number written as a plain decimal string. */
const NUMERIC_THEME = ['fontSize', 'lineHeight', 'dropDepth', 'smallCapsWords'] as const;
const PLAIN_NUM = /^\s*-?\d*\.?\d+\s*$/;
/** Wave 5a review (Important 1): absent, or a string matching `re` — never another type (1.0 writes values into its
 *  markup and CSS by concatenation, where an array or an object becomes its text). */
const plainOr = (v: unknown, re: RegExp): boolean => v === undefined || (typeof v === 'string' && re.test(v));
function fontValid(f: unknown): f is Rec {
  return isRec(f) && (f.ext === 'ttf' || f.ext === 'otf') && typeof f.data === 'string' && !!f.data && typeof f.family === 'string' && !!f.family.trim();
}
export function sourceSafe(c: Closure, st: Rec, book: Rec): Hidden {
  const hidden: Hidden = { images: new Map(), fonts: new Map() };
  // stable ids: ARRIVE's normalizeCustomFont kept the valid fonts in order and minted a random id where none was stored
  if (Array.isArray(st.fonts) && Array.isArray(book.fonts)) {
    const raw = book.fonts.filter(fontValid);
    const taken = new Set(raw.map((f) => (typeof f.id === 'string' ? f.id : '')));
    (st.fonts as Rec[]).forEach((f, k) => {
      const r = raw[k];
      if (!r || (typeof r.id === 'string' && r.id)) return;
      let id = 'fx' + (k + 1), n = 1;
      while (taken.has(id)) id = 'fx' + (k + 1) + '-' + ++n;
      taken.add(id);
      f.id = id;
    });
  }
  if (Array.isArray(st.fonts))
    for (const f of st.fonts) {
      if (!isRec(f)) continue;
      if (typeof f.data === 'string' && B64.test(f.data) && typeof f.family === 'string' && SAFE_FAMILY.test(f.family.trim())) continue;
      hidden.fonts.set(f, { ...f });
      f.family = '';
      f.data = '';
    }
  if (Array.isArray(st.images))
    for (const [k, im] of st.images.entries()) {
      if (!isRec(im)) continue;
      // wave 4c review (Important 2): an id 1.0 writes unescaped into an attribute (the maker's art grid) must be a
      // plain one (1.0's uid: "s" and base-36), else the picture is hidden and its id replaced in the session's state
      const plainId = typeof im.id !== 'string' || PICTURE_ID.test(im.id);
      // wave 5a review (Important 1): a value is plain only as a string that matches (1.0 concatenates an array as its
      // joined text); an absent one stays absent
      if (plainId && plainOr(im.data, B64) && plainOr(im.mediaType, MEDIA)) continue;
      hidden.images.set(im, { ...im });
      if (!plainId) im.id = 'hidden-picture-' + k;
      im.data = '';
      im.mediaType = 'application/octet-stream';
      im.ext = '';
      im.flourish = false;
    }
  // review round 2: the cover (1.0's sectionHtml writes its mediaType unescaped into an <img src>; the hardcover's
  // board wears it) — hidden from 1.0's code when its data is not base64 or its media type not plain. The Style
  // session never writes `cover` (STYLE_KEYS), so the book keeps it exactly.
  if (isRec(st.cover) && !(plainOr(st.cover.data, B64) && plainOr(st.cover.mediaType, MEDIA))) {
    // wave 4c: the session writes `cover` now: the stored cover is put back whenever 1.0 has not replaced it
    hidden.cover = isRec(book.cover) ? book.cover : { ...st.cover };
    st.cover = null;
  }
  // theme font names: a library face or a shown uploaded family, else 1.0's default
  const shown = new Set((Array.isArray(st.fonts) ? st.fonts : []).filter((f) => isRec(f) && f.family).map((f) => String((f as Rec).family).trim()));
  const fix = (th: unknown) => themeSafe(c, th, shown);
  fix(st.theme);
  if (Array.isArray(st.customThemes)) for (const ct of st.customThemes) if (isRec(ct)) fix(ct.theme);
  coverSafe(c, st, shown);
  return hidden;
}

/** BEUK:finetune: the theme's Fine-tune fields and their steps (client/index.html TITLE_SCALES, TITLE_TRACKINGS,
 *  KERNINGS). The default step (the one written as nothing) is "standard", for kerning "on". */
export const FINE_TUNE: readonly (readonly [string, readonly string[]])[] = [
  ['titleScale', ['smaller', 'standard', 'larger']],
  ['titleTracking', ['tight', 'standard', 'open', 'wide']],
  ['kerning', ['on', 'off']],
];
/** A theme's values 1.0's code interpolates unchecked, corrected in place (sourceSafe's rules, for the book's theme, its
 *  custom themes and — per-user themes, constraint 48 — a My theme before it is listed or applied): a font name that is
 *  neither a library face nor one of `shown` (the uploaded families the theme may wear) becomes 1.0's default, a header
 *  style or indent that is not a plain value 1.0's default, a number that is not a finite number the default theme's. */
export function themeSafe(c: Closure, th: unknown, shown: Set<string>): void {
  if (!isRec(th)) return;
  const a = c.api;
  const ok = (v: unknown) => typeof v === 'string' && (a.ALL_LIBRARY_FONTS.includes(v) || shown.has(v));
  if (!ok(th.bodyFont)) th.bodyFont = 'EB Garamond';
  if (!ok(th.headFont)) th.headFont = 'Libre Baskerville';
  if (isRec(th.header)) for (const k of a.HD_KEYS) { const e = th.header[k]; if (isRec(e) && !ok(e.font)) e.font = th.headFont; }
  // wave 4b: 1.0 writes these two into the preview's markup and CSS as they are (chapterOpeningHtml's class
  // attribute, buildBookCss's text-indent): a value that is not a plain one becomes 1.0's default
  // (wave 5a review, Important 1: a non-string value is not plain either; an absent one stays absent)
  if (!plainOr(th.headerStyle, PLAIN_ID)) th.headerStyle = 'classic_centered';
  if (!plainOr(th.indentDepth, PLAIN_LEN)) th.indentDepth = '1.5em';
  // review round 2: the numbers 1.0's CSS and markup builders interpolate as they are (buildBookCss's font-size,
  // line-height, the drop cap's size and initial-letter; sectionHtml's small-caps count): a finite number, else the
  // default theme's (PRESETS[0], 1.0's starting theme)
  const def = a.PRESETS[0]!.theme as Rec;
  for (const k of NUMERIC_THEME) {
    if (!(k in th)) continue;
    const n = typeof th[k] === 'number' ? (th[k] as number) : typeof th[k] === 'string' && PLAIN_NUM.test(th[k] as string) ? Number(th[k]) : NaN;
    th[k] = Number.isFinite(n) ? n : def[k];
  }
  // BEUK:finetune: the chapter title's two Fine-tune steps (1.0's titleScaleOf / titleTrackingOf). A step is kept; any
  // other value present becomes "standard", which is how 1.0's builders already read it (they write nothing for it);
  // an absent one stays absent
  for (const [k, steps] of FINE_TUNE)
    if (Object.hasOwn(th, k) && !(typeof th[k] === 'string' && steps.includes(th[k] as string))) th[k] = steps.includes('standard') ? 'standard' : steps[0]!;
}

/** Wave 4c (constraint 43): the cover recipe as 1.0's painters and the maker's controls take it. ARRIVE's
 *  normalizeCoverRecipe already holds its layout, background type, texture, sizes, positions and the wrap's numbers,
 *  colours and enums to 1.0's shapes; it keeps an element's font when it names an uploaded family, and its colours as
 *  any string. So, in the session's state only (written with the next cover write, as R15):
 *  - an element's font that is neither a cover face (COVER_FONTS) nor a shown uploaded family becomes the default
 *    recipe's font for that element; the spine's and back's become "" (1.0's "follow the front");
 *  - a background or element colour that is not a plain hex colour becomes the default recipe's. */
export const PLAIN_HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
function coverSafe(c: Closure, st: Rec, shown: Set<string>): void {
  const r = st.coverRecipe;
  if (!isRec(r)) return;
  const a = c.api;
  const d = a.defaultCoverRecipe() as Rec & { elements: Record<string, Rec> };
  const ok = (v: unknown) => typeof v === 'string' && (a.COVER_FONTS.includes(v) || shown.has(v));
  for (const k of ['bgColor', 'bgColor2'] as const) if (!(typeof r[k] === 'string' && PLAIN_HEX.test(r[k] as string))) r[k] = d[k];
  const els = isRec(r.elements) ? r.elements : null;
  if (els)
    for (const k of a.CM_ELEMENTS) {
      const e = els[k];
      if (!isRec(e)) continue;
      if (!ok(e.font)) e.font = d.elements[k]!.font;
      if (!(typeof e.color === 'string' && PLAIN_HEX.test(e.color))) e.color = d.elements[k]!.color;
    }
  const w = isRec(r.wrap) ? r.wrap : null;
  if (w)
    for (const part of ['spine', 'back'] as const) {
      const p = w[part];
      if (isRec(p) && p.font !== '' && !ok(p.font)) p.font = '';
    }
}

/** The book went (or another arrives): a held edit is written, the faces it added leave the page, 1.0's record of
 *  registered faces is cleared, and the session is let go. */
export function styleRelease(): void {
  styleSettle();
  if (typeof document !== 'undefined') {
    const set = (document as Document & { fonts?: { delete?: (f: FontFace) => unknown } }).fonts;
    for (const f of owned) set?.delete?.(f);
  }
  owned.clear();
  const c = closureIfLoaded();
  if (c) {
    const reg = c.api.registeredFontIds as Record<string, unknown> | undefined;
    if (reg) for (const k of Object.keys(reg)) delete reg[k];
    c.vars.fontPickerSig = null;
  }
  styleReset();
}
