import { createHash } from 'node:crypto';
import { LOOK_SCOPE, type RawLook, type RawLookFont } from '../book/look/closure.js';
import { checkLookCss, redactionRules } from './lookCss.js';
import { REDACT_RE, redactBlocks, type Snapshot, type SnapshotImage } from './render.js';
import { decodeEntities, sanitizeHtml } from './sanitize.js';

/**
 * BEUK:booklook — from the engine's raw look (src/book/look/closure.ts) to
 * what a beta reader's browser may receive.
 *
 *   1. Sections: the plain reading copy's, in its order (comments on), led
 *      by the engine's title page and then its copyright page when the
 *      plain copy lacks them (comments off). A plain section the engine
 *      did not set fails the look.
 *   1b. Redactions the engine wrote as text (its openings, its title
 *      page) become its own bars; one still readable after the
 *      sanitiser fails the look (barRedactions, redactionLeft).
 *   2. style=: every one the engine writes is either a measured property
 *      turned into a generated class with a rule in the scoped stylesheet
 *      (a redaction bar's width on span.rd-w → rw-N; a backdrop's raster
 *      data: picture on div.bd-layer → bg-<hash>) or dropped. The
 *      sanitiser keeps forbidding style=.
 *   3. Pictures: a data: picture the book holds becomes the share's own
 *      picture (beuk-img:<id>, served from the share's image route).
 *   4. The sanitiser, with its look option.
 *   5. Pins: each block gets the plain copy's paragraph index (data-p) by
 *      its visible text (alignAnchors), so a reader's comment lands where
 *      the writer's studio finds it. A block with no match gets none.
 *   6. The stylesheet passes checkLookCss; what it returns is what is kept.
 *   7. The stored look stays under LOOK_MAX_BYTES.
 *
 * Any failure returns { why }, and the share stays plain.
 */

export type LookWhy = 'busy' | 'timeout' | 'memory' | 'failed' | 'css' | 'too-big' | 'unfinished' | 'changed';
/** contents: the book's Contents page (BEUK:sharecontents); its entries point at the share's own pages as "#c-<index>". */
export type LookSection = { id: string; label: string; html: string; comments: boolean; contents?: boolean };
export type StoredLook = {
  v: 1;
  css: string;
  sections: LookSection[];
  /** Uploaded fonts the look wears and does not serve (each one a font check refused, or over the cap). */
  fontsLeftOut: string[];
  /** BEUK:booklook-fonts — the uploaded fonts the share serves, checked (withLookFonts). A look stored
   *  before fonts were served has none: read as an empty list. */
  fonts?: LookFont[];
  /** Their bytes (base64) by LookFont.sha; counted in LOOK_MAX_BYTES. Never sent with the page. */
  fontFiles?: Record<string, string>;
  anchored: { matched: number; total: number };
  /** The book's direction (the engine's own bookDirAttr), for the page to set on the look's container. */
  dir: 'ltr' | 'rtl';
  builtAt: string;
  engine: string;
};

/** The JSON size of a stored look, at most. */
export const LOOK_MAX_BYTES = 4 * 1024 * 1024;

const isStr = (v: unknown): v is string => typeof v === 'string';

const isRawFont = (f: unknown): f is RawLookFont => {
  if (!f || typeof f !== 'object') return false;
  const o = f as Record<string, unknown>;
  return isStr(o.id) && isStr(o.family) && isStr(o.ext) && isStr(o.weight);
};

/** The worker's answer, checked before anything reads it. */
function wellFormed(raw: unknown): raw is RawLook {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.css) || (r.dir !== 'ltr' && r.dir !== 'rtl')) return false;
  if (!Array.isArray(r.uploadedFonts) || !r.uploadedFonts.every(isRawFont)) return false;
  if (!Array.isArray(r.sections)) return false;
  return r.sections.every((s: unknown) => {
    if (!s || typeof s !== 'object') return false;
    const o = s as Record<string, unknown>;
    return isStr(o.id) && isStr(o.type) && isStr(o.kind) && isStr(o.title) && isStr(o.html) && (o.anchor === undefined || isStr(o.anchor));
  });
}

/* ---------- step 2 and 3: style= and pictures, before the sanitiser ---------- */

const TAG_RE = /<([A-Za-z][A-Za-z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const ATTR_RE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const hasClass = (cls: string, name: string) => cls.split(/\s+/).includes(name);
/** A redaction bar's width, as redactBarHtml writes it (index.html:31215-31221): "width: 1.5em". */
const WIDTH_RE = /^width:\s*(\d{1,4}(?:\.\d+)?)em;?$/;
/** A backdrop layer's picture, as backdropLayerHtml writes it (index.html:32145): a raster data: URL. */
const BACKDROP_RE = /^background-image:\s*url\((["']?)(data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2})\1\);?$/;

type Rewrite = { widths: Set<number>; backdrops: Map<string, string>; dropped: number; used: Set<string> };

function rewriteTags(html: string, byData: Map<string, string>, rw: Rewrite): string {
  return html.replace(TAG_RE, (whole, tagName: string, rawAttrs: string) => {
    const tag = tagName.toLowerCase();
    const selfClosed = /\/\s*$/.test(rawAttrs);
    const attrs: Array<{ name: string; value: string | null }> = [];
    let m: RegExpExecArray | null;
    ATTR_RE.lastIndex = 0;
    const body = rawAttrs.replace(/\/\s*$/, '');
    while ((m = ATTR_RE.exec(body))) attrs.push({ name: m[1].toLowerCase(), value: m[2] ?? m[3] ?? m[4] ?? null });
    const style = attrs.find((a) => a.name === 'style');
    const src = tag === 'img' ? attrs.find((a) => a.name === 'src') : undefined;
    if (!style && !src) return whole;
    let changed = false;
    if (src && src.value !== null) {
      const id = byData.get(decodeEntities(src.value).replace(/\s+/g, ''));
      if (id) {
        src.value = `beuk-img:${id}`;
        rw.used.add(id);
        changed = true;
      }
    }
    if (style) {
      changed = true;
      const value = decodeEntities(style.value ?? '').trim();
      const clsAttr = attrs.find((a) => a.name === 'class');
      const cls = decodeEntities(clsAttr?.value ?? '');
      let add: string | null = null;
      const w = WIDTH_RE.exec(value);
      const bg = BACKDROP_RE.exec(value);
      if (tag === 'span' && hasClass(cls, 'rd-w') && w) {
        const n = Math.round(Number(w[1]) * 100);
        rw.widths.add(n);
        add = `rw-${n}`;
      } else if (tag === 'div' && hasClass(cls, 'bd-layer') && bg) {
        add = `bg-${createHash('sha256').update(bg[2]).digest('hex').slice(0, 16)}`;
        rw.backdrops.set(add, bg[2]);
      } else rw.dropped++;
      if (add && clsAttr) clsAttr.value = `${cls} ${add}`;
      attrs.splice(attrs.indexOf(style), 1);
    }
    if (!changed) return whole;
    const out = attrs.map((a) => (a.value === null ? a.name : `${a.name}="${a.value.replace(/"/g, '&quot;')}"`));
    return `<${tagName}${out.length ? ' ' + out.join(' ') : ''}${selfClosed ? '/' : ''}>`;
  });
}

/* ---------- step 1b: redactions the engine left as text ----------

   The engine bars a redaction in the text it reads (contentBlocksToHtml,
   inlineMd), but its openings and title page write the writer's own
   strings escaped and nothing more: chapterOpeningHtml (the number, the
   title, the subtitle, the epigraph and its attribution), partDividerHtml
   (kicker, title, subtitle), the title page (title, subtitle, author). A
   "||words||" there arrives as text. Before anything else reads a
   section, every one still in a text run becomes the engine's own bar
   (redactBarHtml, index.html:31215-31221: one span.rd-w per word, its
   width in em), which step 2 turns into width classes like any other; in
   an attribute value it is said "redacted", as render.ts says one in an
   alt. An "||" with no closer is left as typed, as the plain copy leaves
   it. After the sanitiser, a redaction still readable anywhere (one that
   runs across a tag, which no bar can cover in place) fails the look:
   the share stays plain, where the words are barred. */

/** A character's width in the bar, as the engine's redactCharEm: a wide (CJK, full-width) one a whole em, any other half. */
const WIDE_RE = /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;
function redactBarHtml(words: string): string {
  const ws = words.trim().split(/\s+/).filter(Boolean);
  return '<span class="redact" role="img" aria-label="redacted">' + ws.map((w, i) => {
    const em = [...w].reduce((a, ch) => a + (WIDE_RE.test(ch) ? 1 : 0.5), 0) + (i < ws.length - 1 ? 0.5 : 0);
    return `<span class="rd-w" style="width: ${Math.round(em * 100) / 100}em"></span>`;
  }).join('<wbr/>') + '</span>';
}
const saidRedacted = (v: string) => v.replace(REDACT_RE, ' redacted ').replace(/ {2,}/g, ' ').trim();
const PIECE_RE = /<!--[\s\S]*?-->|<[A-Za-z/!?](?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g;

function barRedactions(html: string): string {
  if (!html.includes('||')) return html;
  return html.replace(PIECE_RE, (piece) => {
    if (!piece.includes('||') || piece.startsWith('<!--')) return piece;
    if (piece === '<') return piece;
    if (piece.startsWith('<')) {
      return piece.replace(/(=\s*)(?:"([^"]*)"|'([^']*)')/g, (whole, eq: string, dq?: string, sq?: string) => {
        const v = dq ?? sq ?? '';
        const q = dq !== undefined ? '"' : "'";
        return new RegExp(REDACT_RE.source).test(v) ? `${eq}${q}${saidRedacted(v)}${q}` : whole;
      });
    }
    return piece.replace(REDACT_RE, (_m, words: string) => redactBarHtml(decodeEntities(words)));
  });
}

/** Tags that end a line of text: a redaction never runs over one (REDACT_RE stops at a newline). */
const LINE_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'blockquote', 'div', 'figure', 'figcaption', 'header', 'section', 'aside', 'br', 'hr']);

/** A redaction still readable in sanitised HTML: in a text run, across inline tags, or in an attribute value. */
function redactionLeft(safe: string): boolean {
  const re = new RegExp(REDACT_RE.source);
  let line = '';
  for (const m of safe.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|[^<]+|</g)) {
    if (!m[2]) {
      line += decodeEntities(m[0]);
      continue;
    }
    if (LINE_TAGS.has(m[2])) line += '\n';
    for (const a of m[3].matchAll(/="([^"]*)"/g)) if (re.test(decodeEntities(a[1]))) return true;
  }
  return re.test(line);
}

/* ---------- step 5: pins ---------- */

type Node = { tag: string; open: number; kids: Array<Node | string>; cls: string; p: string | null };
const VOID = new Set(['br', 'img', 'hr', 'wbr']);
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'li', 'figure']);

/** The sanitiser's output as tokens and a tree over them (open tag → token index). */
function tree(html: string): { tokens: string[]; root: Node } {
  const tokens: string[] = [];
  const root: Node = { tag: '#root', open: -1, kids: [], cls: '', p: null };
  const stack: Node[] = [root];
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|[^<]+|</g)) {
    tokens.push(m[0]);
    const top = stack[stack.length - 1];
    if (!m[2]) {
      top.kids.push(m[0]);
      continue;
    }
    if (m[1]) {
      const at = stack.map((n) => n.tag).lastIndexOf(m[2]);
      if (at > 0) stack.length = at;
      continue;
    }
    const node: Node = {
      tag: m[2],
      open: tokens.length - 1,
      kids: [],
      cls: /(?:^|\s)class="([^"]*)"/.exec(m[3])?.[1] ?? '',
      p: /(?:^|\s)data-p="([^"]*)"/.exec(m[3])?.[1] ?? null,
    };
    top.kids.push(node);
    if (!VOID.has(m[2]) && !/\/\s*$/.test(m[3])) stack.push(node);
  }
  return { tokens, root };
}

function rawText(n: Node): string {
  if (n.tag === 'br') return ' ';
  const t = n.kids.map((k) => (typeof k === 'string' ? decodeEntities(k) : rawText(k))).join('');
  // a note's marker ("[1]", or the writer's own mark) is no part of the paragraph's words
  return n.tag === 'sup' && /^\s*\[[^\]]*\]\s*$/.test(t) ? '' : t;
}
/** Visible text, compared: entities decoded, note markers out, a line break a
 *  space, whitespace collapsed. A redaction is a bar of full blocks in the
 *  plain copy and empty boxes in the look, so the blocks are taken out of
 *  both sides. */
const norm = (n: Node) => rawText(n).replace(/█/g, ' ').replace(/\s+/g, ' ').trim();
const isBreak = (n: Node) => n.tag === 'div' && n.cls.split(/\s+/).includes('scene-break');
const isBlock = (n: Node) => BLOCK.has(n.tag) || isBreak(n);

function walk(n: Node, visit: (n: Node) => void): void {
  for (const k of n.kids) if (typeof k !== 'string') {
    visit(k);
    walk(k, visit);
  }
}
function hasBlockInside(n: Node): boolean {
  let found = false;
  walk(n, (k) => {
    if (isBlock(k)) found = true;
  });
  return found;
}

/* The engine's chapter opening (chapterOpeningHtml: header.chapter-opening
   holding p.chapter-number, h1.chapter-title, p.chapter-subtitle; then
   blockquote.chapter-epigraph) and part opening (partDividerHtml:
   p.part-kicker, h1.part-title, p.part-subtitle), and render.ts's ch-num.
   The plain copy numbers none of them, so no block inside one pins. */
const OPENING_CLASSES = ['chapter-title', 'chapter-subtitle', 'chapter-epigraph', 'chapter-number', 'ch-num', 'part-kicker', 'part-title', 'part-subtitle'];
const isOpening = (n: Node) => n.tag === 'header' || n.cls.split(/\s+/).some((c) => OPENING_CLASSES.includes(c));

/** Look ahead this many plain blocks for a match. */
const LOOKAHEAD = 8;
/** A block is part of another only at this length or more. */
const MIN_PART = 12;

/**
 * Pin the look's blocks to the plain copy's paragraph indices. The look's
 * blocks are the innermost p, h1–h6, blockquote, li, figure and scene
 * break; the plain copy's are its elements carrying data-p. In order, each
 * look block takes the first plain block within the next LOOKAHEAD that:
 * reads the same; is a scene break as it is; holds it (the engine split a
 * paragraph: the next look block may pin there too); or is held by it (the
 * engine merged paragraphs: pinned to the first, and every one held after
 * it is passed). No match, no pin. Any data-p the look carried is removed.
 *
 * Only reading the same, at 12 characters or more, may pass over a plain
 * block that has text and that no pin claimed (a shorter line that reads
 * the same pins only at the pointer): a scene break, a split or a merge pins only when every
 * plain block before it (from the pointer) is empty or claimed already. A
 * heading (h1–h6) pins only by reading the same. So a block whose own
 * counterpart is missing or reads differently (a chapter title quoted in a
 * later paragraph, a line of links set as text) pins nowhere, rather than
 * on a later paragraph that merely shares its words. A block inside the
 * engine's chapter or part opening (isOpening) never pins.
 */
export function alignAnchors(lookHtml: string, plainHtml: string): { html: string; matched: number; total: number } {
  const plainTree = tree(plainHtml);
  const plain: Array<{ p: string; text: string; brk: boolean }> = [];
  walk(plainTree.root, (n) => {
    if (n.p !== null && /^\d{1,6}$/.test(n.p)) plain.push({ p: n.p, text: norm(n), brk: isBreak(n) });
  });
  const look = tree(lookHtml);
  const blocks: Array<{ n: Node; opening: boolean }> = [];
  const collect = (n: Node, opening: boolean): void => {
    for (const k of n.kids) {
      if (typeof k === 'string') continue;
      const inK = opening || isOpening(k);
      if (isBlock(k) && !hasBlockInside(k)) blocks.push({ n: k, opening: inK });
      collect(k, inK);
    }
  };
  collect(look.root, false);
  const pins = new Map<number, string>();
  /** Plain blocks (by position) a pin claimed: pinned, or merged into a pinned look block. */
  const claimed = new Set<number>();
  const passable = (i: number) => !plain[i].text || claimed.has(i);
  let total = 0;
  let j = 0;
  for (const { n: b, opening } of blocks) {
    const brk = isBreak(b);
    const text = norm(b);
    if (!brk && !text) continue;
    total++;
    if (opening) continue;
    const heading = /^h[1-6]$/.test(b.tag);
    // clear: every plain block from j to k-1 is empty or claimed (nothing with text is passed over)
    let clear = true;
    for (let k = j; k < Math.min(j + LOOKAHEAD, plain.length); k++, clear = clear && passable(k - 1)) {
      const pl = plain[k];
      if (!brk && !pl.brk && pl.text && text === pl.text && (k === j || text.length >= MIN_PART)) {
        pins.set(b.open, pl.p);
        claimed.add(k);
        j = k + 1;
        break;
      }
      if (!clear || heading) continue;
      if (brk || pl.brk) {
        if (brk && pl.brk) {
          pins.set(b.open, pl.p);
          claimed.add(k);
          j = k + 1;
          break;
        }
        continue;
      }
      if (!pl.text) continue;
      if (text.length >= MIN_PART && pl.text.includes(text)) {
        pins.set(b.open, pl.p);
        claimed.add(k);
        j = k;
        break;
      }
      if (pl.text.length >= MIN_PART && text.includes(pl.text)) {
        pins.set(b.open, pl.p);
        claimed.add(k);
        let m = k + 1;
        while (m < plain.length && !plain[m].brk && plain[m].text.length >= MIN_PART && text.includes(plain[m].text)) claimed.add(m++);
        j = m;
        break;
      }
    }
  }
  const tokens = look.tokens.map((tok, i) => {
    if (!/^<[a-z0-9]/.test(tok)) return tok;
    const m = /^<([a-z0-9]+)([^>]*?)(\/?)>$/.exec(tok);
    if (!m) return tok;
    const attrs = m[2].replace(/\s+data-p="[^"]*"/g, '');
    const pin = pins.get(i);
    return `<${m[1]}${attrs}${pin !== undefined ? ` data-p="${pin}"` : ''}${m[3]}>`;
  });
  return { html: tokens.join(''), matched: pins.size, total };
}

/* ---------- the whole ---------- */

/** The look's section label when the engine's page has no title: the reader
 *  page puts its own words there (reader.look.titlePage, in the reader's
 *  language), so the stored label stays empty. */
const labelOf = (title: string) => title.replace(REDACT_RE, (_m, w: string) => redactBlocks(w)).trim().slice(0, 200);

/** BEUK:sharecontents — the Contents page's entries, from the export's targets (#sec-…) to the share's own pages
 *  (#c-<index in the stored look>; the reader page makes each a link to that page). An entry whose section the
 *  share does not carry (a Part with only a title, say) is set as text, never a dead link. */
function pointContents(
  html: string,
  plan: ReadonlyArray<{ id: string }>,
  rawById: ReadonlyMap<string, RawLook['sections'][number]>,
): string {
  const at = new Map<string, number>();
  plan.forEach((p, i) => {
    const a = rawById.get(p.id)?.anchor;
    if (a) at.set(a, i);
  });
  /* An entry with no words (an untitled title page, which the engine lists with an empty label) stays text: a link
     with nothing to read is invisible on the page and nameless to a screen reader. */
  const wordless = (inner: string) => !inner.replace(/<[^>]*>/g, '').trim();
  return html.replace(/<a class="toc-link" href="#(sec-[A-Za-z0-9_-]+)">([\s\S]*?)<\/a>/g, (_m, a: string, inner: string) =>
    at.has(a) && !wordless(inner) ? `<a class="toc-link" href="#c-${at.get(a)}">${inner}</a>` : inner,
  );
}

export function prepareLook(
  raw: RawLook,
  plain: Snapshot,
  docImages: Map<string, SnapshotImage>,
  builtAt: Date,
  engine: string,
  /** Only tests pass a smaller limit. */
  maxBytes: number = LOOK_MAX_BYTES,
): { look: StoredLook; images: Record<string, SnapshotImage> } | { why: LookWhy } {
  if (!wellFormed(raw)) return { why: 'failed' };

  // 1. sections
  const rawById = new Map(raw.sections.map((s) => [s.id, s]));
  const plainIds = new Set(plain.sections.map((s) => s.id));
  /* BEUK:poemshare — a copy of one section carries that section's page alone: no title page, no copyright page, no
     Contents page of a book the reader was not given. */
  const single = plain.only !== undefined;
  const front = (single ? [] : (['titlepage', 'copyright'] as const))
    .map((type) => raw.sections.find((s) => s.type === type))
    .filter((s): s is RawLook['sections'][number] => !!s && !plainIds.has(s.id));
  const plan: Array<{ id: string; label: string; html: string; plainHtml: string | null; contents?: true }> = front.map((s) => ({
    id: s.id, label: labelOf(s.title), html: s.html, plainHtml: null,
  }));
  /* BEUK:sharecontents (V, 2026-12-09) — the book's Contents page, at its place in the book: before the first
     section of the reading copy that follows it. */
  const rawAt = new Map(raw.sections.map((s, i) => [s.id, i]));
  const toc = single ? undefined : raw.sections.find((s) => s.type === 'toc' && !plainIds.has(s.id));
  const tocEntry = toc ? { id: toc.id, label: labelOf(toc.title), html: toc.html, plainHtml: null, contents: true as const } : null;
  for (const ps of plain.sections) {
    const rs = rawById.get(ps.id);
    if (!rs) return { why: 'failed' };
    if (tocEntry && !plan.includes(tocEntry) && (rawAt.get(ps.id) ?? 0) > (rawAt.get(tocEntry.id) ?? 0)) plan.push(tocEntry);
    plan.push({ id: ps.id, label: ps.label, html: rs.html, plainHtml: ps.html });
  }
  if (tocEntry && !plan.includes(tocEntry)) plan.push(tocEntry);
  if (tocEntry) tocEntry.html = pointContents(tocEntry.html, plan, rawById);

  const byData = new Map<string, string>();
  for (const [id, im] of docImages) {
    const url = `data:${im.mediaType};base64,${im.data}`;
    if (!byData.has(url)) byData.set(url, id);
  }
  const rw: Rewrite = { widths: new Set(), backdrops: new Map(), dropped: 0, used: new Set() };
  const sections: LookSection[] = [];
  let matched = 0;
  let total = 0;
  for (const s of plan) {
    // 1b, 2 and 3
    const rewritten = rewriteTags(barRedactions(s.html), byData, rw);
    // 4
    const safe = sanitizeHtml(rewritten, { look: true, resolveImage: (id) => (rw.used.has(id) ? `beuk-img:${id}` : null) });
    if (redactionLeft(safe)) return { why: 'failed' };
    // 5 (a page with no plain counterpart takes no comments, and no pins)
    const a = alignAnchors(safe, s.plainHtml ?? '');
    if (s.plainHtml !== null) {
      matched += a.matched;
      total += a.total;
    }
    sections.push({ id: s.id, label: s.label, html: a.html, comments: s.plainHtml !== null, ...(s.contents ? { contents: true } : {}) });
  }

  // 6
  const extra = [
    redactionRules(rw.widths, LOOK_SCOPE),
    ...[...rw.backdrops].map(([cls, url]) => `${LOOK_SCOPE} .${cls}{background-image:url(${url})}`),
  ].filter(Boolean).join('\n');
  const css = checkLookCss(extra ? `${raw.css}\n${extra}` : raw.css, LOOK_SCOPE);
  if (!css.ok) return { why: 'css' };

  const images: Record<string, SnapshotImage> = {};
  for (const id of rw.used) {
    const im = docImages.get(id);
    if (im) images[id] = im;
  }
  const look: StoredLook = {
    v: 1,
    css: css.css,
    sections,
    // none served yet: the job adds the ones that pass (withLookFonts)
    fontsLeftOut: raw.uploadedFonts.map((f) => f.family.slice(0, 200)),
    fonts: [],
    fontFiles: {},
    anchored: { matched, total },
    dir: raw.dir,
    builtAt: builtAt.toISOString(),
    engine,
  };
  // 7
  if (Buffer.byteLength(JSON.stringify(look), 'utf8') > maxBytes) return { why: 'too-big' };
  return { look, images };
}

/** How many style= values the look dropped (neither a width nor a backdrop), for a test's diagnostic. */
export function droppedStyles(raw: RawLook, docImages: Map<string, SnapshotImage> = new Map()): number {
  const rw: Rewrite = { widths: new Set(), backdrops: new Map(), dropped: 0, used: new Set() };
  const byData = new Map([...docImages].map(([id, im]) => [`data:${im.mediaType};base64,${im.data}`, id]));
  for (const s of raw.sections) rewriteTags(s.html, byData, rw);
  return rw.dropped;
}

/* ---------- BEUK:booklook-fonts — the book's uploaded fonts (V's call, 2026-12-08: "Serve them") ----------

   Each share serves its own book's uploaded fonts from its own link
   (/read/<token>/font/<sha>.<ext>), behind the same checks as the page.
   The engine names the fonts the book wears (id, family, ext, weight);
   the job takes their bytes from the doc the look was built from, by id,
   and keeps a font only when every check passes: a known extension, the
   bytes that extension's files start with, a family that cannot write
   CSS, a plain weight. The @font-face rules are the server's, written at
   serve time from these checked fields (lookFontFaceCss), never from the
   writer's stylesheet. */

export const LOOK_FONT_EXTS = ['ttf', 'otf', 'woff', 'woff2'] as const;
export type LookFontExt = (typeof LOOK_FONT_EXTS)[number];
export type LookFont = { sha: string; family: string; ext: LookFontExt; weight: string };

/** What the font route sends each one as. */
export const LOOK_FONT_TYPES: Record<LookFontExt, string> = { ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' };
const FONT_FORMATS: Record<LookFontExt, string> = { ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' };
/** The first four bytes of each kind of file: TrueType (00 01 00 00, or Apple's "true"), CFF OpenType, WOFF, WOFF2. */
const FONT_MAGIC: Record<LookFontExt, string[]> = { ttf: ['00010000', '74727565'], otf: ['4f54544f'], woff: ['774f4646'], woff2: ['774f4632'] };
/** A family that can sit in a quoted CSS string as it is: letters, marks and digits of any script (the studio
 *  names a font whose file name has no Latin letters by its translated fonts.defaultFamily), space, _ . -;
 *  never a quote, backslash, ; { } ( ) < > or control character. 1–64 code points (the u flag). */
export const LOOK_FONT_FAMILY_RE = /^[\p{L}\p{M}\p{N} _.-]{1,64}$/u;
/** The one family check, at build (withLookFonts, after trim) and at serve time (isServedFont). */
export const lookFontFamilyOk = (family: string): boolean => LOOK_FONT_FAMILY_RE.test(family);
const SHA16_RE = /^[0-9a-f]{16}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

const isLookFontExt = (ext: unknown): ext is LookFontExt => typeof ext === 'string' && (LOOK_FONT_EXTS as readonly string[]).includes(ext);

/** normal, bold, or 100–900 in hundreds; anything else is normal. */
export function lookFontWeight(w: unknown): string {
  const v = typeof w === 'number' ? String(w) : typeof w === 'string' ? w.trim() : '';
  return v === 'normal' || v === 'bold' || /^[1-9]00$/.test(v) ? v : 'normal';
}

/** The book's uploaded font bytes (base64) by font id, from its `fonts` list (the hydrated doc). */
export function docFontData(doc: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const fonts = doc && typeof doc === 'object' ? (doc as Record<string, unknown>).fonts : undefined;
  if (!Array.isArray(fonts)) return out;
  for (const f of fonts) {
    if (!f || typeof f !== 'object') continue;
    const o = f as Record<string, unknown>;
    if (typeof o.id === 'string' && typeof o.data === 'string' && !out.has(o.id)) out.set(o.id, o.data);
  }
  return out;
}

/** One font, checked; null when any check fails. */
function checkedFont(f: RawLookFont, data: string | undefined): { font: LookFont; b64: string } | null {
  if (!isLookFontExt(f.ext)) return null;
  const family = f.family.trim();
  if (!lookFontFamilyOk(family)) return null;
  const clean = (data ?? '').replace(/\s+/g, '');
  if (!clean || !B64_RE.test(clean)) return null;
  const bytes = Buffer.from(clean, 'base64');
  if (bytes.length < 4 || !FONT_MAGIC[f.ext].includes(bytes.subarray(0, 4).toString('hex'))) return null;
  const sha = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  return { font: { sha, family, ext: f.ext, weight: lookFontWeight(f.weight) }, b64: bytes.toString('base64') };
}

/**
 * The look with the uploaded fonts it may serve: each font the engine
 * named whose bytes (from `docFonts`, by id) pass every check is kept,
 * in the engine's order, while the stored look stays within `maxBytes`
 * (a font that would take it over is left out; the look is kept).
 * `fontsLeftOut` names every font not kept.
 */
export function withLookFonts(
  look: StoredLook,
  used: readonly RawLookFont[],
  docFonts: Map<string, string>,
  /** Only tests pass a smaller limit. */
  maxBytes: number = LOOK_MAX_BYTES,
): StoredLook {
  const out: StoredLook = { ...look, fonts: [], fontFiles: {}, fontsLeftOut: [] };
  for (const f of used) {
    const c = checkedFont(f, docFonts.get(f.id));
    if (c) {
      const next: StoredLook = {
        ...out,
        fonts: [...out.fonts!, c.font],
        fontFiles: c.font.sha in out.fontFiles! ? out.fontFiles : { ...out.fontFiles, [c.font.sha]: c.b64 },
      };
      // measured with every font named as left out: the largest the list can be, so the final look is never over
      if (Buffer.byteLength(JSON.stringify({ ...next, fontsLeftOut: used.map((u) => u.family.slice(0, 200)) }), 'utf8') <= maxBytes) {
        out.fonts = next.fonts;
        out.fontFiles = next.fontFiles;
        continue;
      }
    }
    out.fontsLeftOut.push(f.family.slice(0, 200));
  }
  return out;
}

/** A stored font entry the serve side will write a rule for: every field as withLookFonts keeps it. */
export function isServedFont(f: unknown): f is LookFont {
  if (!f || typeof f !== 'object') return false;
  const o = f as Record<string, unknown>;
  return typeof o.sha === 'string' && SHA16_RE.test(o.sha)
    && isLookFontExt(o.ext)
    && typeof o.family === 'string' && lookFontFamilyOk(o.family)
    && typeof o.weight === 'string' && lookFontWeight(o.weight) === o.weight;
}

/** The @font-face rules book.css leads with, for the share's link `token`
 *  (its open link's or a named link's: the token the stylesheet was asked
 *  under). Written from the checked fields only; an entry that fails a
 *  check gets no rule. */
export function lookFontFaceCss(token: string, fonts: unknown): string {
  if (!Array.isArray(fonts)) return '';
  const t = encodeURIComponent(token);
  return fonts
    .filter(isServedFont)
    .map((f) => `@font-face{font-family:"${f.family}";src:url("/read/${t}/font/${f.sha}.${f.ext}") format("${FONT_FORMATS[f.ext]}");font-weight:${f.weight};font-style:normal;}`)
    .join('\n');
}
