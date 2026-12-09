import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { epubState } from '../src/book/epub/state.js';
import { studioLook, type RawLook } from '../src/book/look/closure.js';
import { readBook } from '../src/book/read.js';
import { LOOK_MAX_BYTES, alignAnchors, droppedStyles, prepareLook, type StoredLook } from '../src/shares/look.js';
import { collectImages, renderSnapshot, type Snapshot, type SnapshotImage } from '../src/shares/render.js';
import { sanitizeHtml } from '../src/shares/sanitize.js';

/* BEUK:booklook — from the engine's raw look (Task 3) to what a beta
   reader's browser may receive: sanitised, style= turned into scoped
   classes, pictures on the share's own route, and each block pinned to
   the plain reading copy's paragraph index (data-p), so a comment lands
   where the writer's studio finds it. The books are Task 3's six, built
   by the real builder. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client');
const FIX = path.join(ROOT, 'tests', 'fixtures');

const BOOKS: string[] = [
  'books/real/lantern-coast-book-one.json',
  'books/real/reads-you.json',
  'books/real/salt-road-standalone.json',
  'share-look/poem.json',
  'epub-parity/books/uploaded-font.json',
  'epub-parity/books/rtl-arabic.json',
];
const SAMPLE = 'books/real/lantern-coast-book-one.json';
const BUILT_AT = new Date('2026-12-07T12:00:00Z');

const docOf = (rel: string): Record<string, unknown> =>
  (JSON.parse(readFileSync(path.join(FIX, rel), 'utf8')) as { book: Record<string, unknown> }).book;

type Built = { raw: RawLook; plain: Snapshot; docImages: Map<string, SnapshotImage> };
const buildOf = async (doc: Record<string, unknown>): Promise<Built> => {
  const read = readBook(doc);
  assert.equal(read.status, 'ok', 'readBook status');
  const state = epubState(read.book, 'generic');
  const raw = await studioLook(CLIENT).build(state, { lang: String((state.meta as { language?: unknown }).language || 'en') });
  return { raw, plain: renderSnapshot(doc, 'Untitled').snapshot, docImages: collectImages(doc) };
};
const built = new Map<string, Promise<Built>>();
const bookOf = (rel: string): Promise<Built> => {
  let p = built.get(rel);
  if (!p) built.set(rel, (p = buildOf(docOf(rel))));
  return p;
};
const ready = (r: ReturnType<typeof prepareLook>): { look: StoredLook; images: Record<string, SnapshotImage> } => {
  assert.ok(!('why' in r), `the look was prepared (why: ${'why' in r ? r.why : ''})`);
  return r as { look: StoredLook; images: Record<string, SnapshotImage> };
};
const prepared = async (rel: string) => {
  const b = await bookOf(rel);
  return ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
};

/* An independent reading of the HTML, for the checks: elements, their
   attributes, and their visible text normalised as the brief defines it
   (entities decoded, note markers "[n]" in sup removed, a line break a
   space, whitespace collapsed; redaction bars removed on both sides, as
   the look's bars carry no characters). */
type El = { tag: string; attrs: string; kids: Array<El | string> };
const VOID = new Set(['br', 'img', 'hr', 'wbr']);
function parse(html: string): El {
  const root: El = { tag: '#root', attrs: '', kids: [] };
  const stack: El[] = [root];
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|[^<]+/g)) {
    const top = stack[stack.length - 1];
    if (!m[2]) { top.kids.push(m[0]); continue; }
    if (m[1]) {
      const at = stack.map((e) => e.tag).lastIndexOf(m[2]);
      if (at > 0) stack.length = at;
      continue;
    }
    const el: El = { tag: m[2], attrs: m[3], kids: [] };
    top.kids.push(el);
    if (!VOID.has(m[2]) && !/\/\s*$/.test(m[3])) stack.push(el);
  }
  return root;
}
const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function rawText(e: El): string {
  if (e.tag === 'br') return ' ';
  const t = e.kids.map((k) => (typeof k === 'string' ? decode(k) : rawText(k))).join('');
  return e.tag === 'sup' && /^\s*\[[^\]]*\]\s*$/.test(t) ? '' : t;
}
const norm = (e: El) => rawText(e).replace(/█/g, ' ').replace(/\s+/g, ' ').trim();
const attr = (e: El, name: string): string | null => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(e.attrs)?.[1] ?? null;
const isBreak = (e: El) => e.tag === 'div' && /(?:^|\s)scene-break(?:\s|$)/.test(attr(e, 'class') ?? '');
function all(e: El, out: El[] = []): El[] {
  for (const k of e.kids) if (typeof k !== 'string') { out.push(k); all(k, out); }
  return out;
}

test('no pin lands on the wrong paragraph', async (t) => {
  for (const rel of BOOKS) {
    const b = await bookOf(rel);
    const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
    let pins = 0;
    for (const sec of look.sections) {
      const plainSec = b.plain.sections.find((s) => s.id === sec.id);
      const pinned = all(parse(sec.html)).filter((e) => attr(e, 'data-p') !== null);
      if (!plainSec) {
        assert.equal(sec.comments, false, `${rel} ${sec.id}: a section the plain copy lacks takes no comments`);
        assert.equal(pinned.length, 0, `${rel} ${sec.id}: and no pins`);
        continue;
      }
      const plainBlocks = new Map(all(parse(plainSec.html)).filter((e) => attr(e, 'data-p') !== null).map((e) => [attr(e, 'data-p')!, e]));
      for (const e of pinned) {
        pins++;
        const k = attr(e, 'data-p')!;
        const p = plainBlocks.get(k);
        assert.ok(p, `${rel} ${sec.id}: data-p="${k}" is a block of the plain copy`);
        if (isBreak(e) && isBreak(p)) continue;
        const a = norm(e), c = norm(p);
        assert.ok(a.length > 0 && (a.includes(c) || c.includes(a)), `${rel} ${sec.id} data-p="${k}":\n  look:  ${a}\n  plain: ${c}`);
      }
    }
    assert.equal(pins, look.anchored.matched, `${rel}: matched counts the pins`);
    assert.ok(look.anchored.matched > 0 && look.anchored.matched <= look.anchored.total, `${rel}: some pins`);
    t.diagnostic(`${rel}: pinned ${look.anchored.matched}/${look.anchored.total}; style= dropped (neither a bar width nor a backdrop): ${droppedStyles(b.raw, b.docImages)}`);
  }
});

/* The sample with chapter one ("The Ferry Crossing", subtitle "In which
   Mara returns") edited so a paragraph quotes what the engine's chapter
   opening shows and the plain copy numbers nowhere. Built by the real engine. */
type SecEdit = { id: string; content: string; epigraph?: { text: string; attributedTo: string } };
const sampleVariant = (edit: (sec: SecEdit) => void) => {
  let p: Promise<Built> | null = null;
  return (): Promise<Built> => {
    if (!p) {
      const doc = structuredClone(docOf(SAMPLE));
      const sec = (doc.sections as SecEdit[]).find((x) => x.id === 'sample-sec-9')!;
      const before = JSON.stringify(sec);
      edit(sec);
      assert.notEqual(JSON.stringify(sec), before, 'the fixture edit applied');
      p = buildOf(doc);
    }
    return p;
  };
};
const VARIANTS = {
  /** the second paragraph quotes the chapter's title and subtitle */
  'the sample, its second paragraph quoting the title': sampleVariant((sec) => {
    sec.content = sec.content.replace('She had not meant to come back.', 'She had not meant to come back: In which Mara returns to The Ferry Crossing.');
  }),
  /** the first paragraph quotes the subtitle, which sits at the pointer */
  'the sample, its first paragraph quoting the subtitle': sampleVariant((sec) => {
    sec.content = sec.content.replace('The ferry left the harbour', 'In which Mara returns, the ferry left the harbour');
  }),
  /** a chapter epigraph, quoted by the first paragraph */
  'the sample, its first paragraph quoting an epigraph': sampleVariant((sec) => {
    sec.epigraph = { text: 'The sea keeps what it is given', attributedTo: 'A Gullwick saying' };
    sec.content = sec.content.replace('The ferry left the harbour', 'The sea keeps what it is given, and the ferry left the harbour');
  }),
};

/** The classes the engine's chapter and part openings set (chapterOpeningHtml, partDividerHtml), and render.ts's ch-num. */
const OPENING_CLASS = /(?:^|\s)(?:chapter-title|chapter-subtitle|chapter-epigraph|chapter-number|ch-num|part-kicker|part-title|part-subtitle)(?:\s|$)/;
function pinsInOpening(e: El, inside = false, out: El[] = []): El[] {
  for (const k of e.kids) {
    if (typeof k === 'string') continue;
    const inK = inside || k.tag === 'header' || OPENING_CLASS.test(attr(k, 'class') ?? '');
    if (inK && attr(k, 'data-p') !== null) out.push(k);
    pinsInOpening(k, inK, out);
  }
  return out;
}

test('the chapter opening takes no pin', async () => {
  for (const [name, cls] of [['the sample, its first paragraph quoting the subtitle', 'chapter-subtitle'], ['the sample, its first paragraph quoting an epigraph', 'chapter-epigraph']] as const) {
    const b = await VARIANTS[name]();
    const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
    const html = look.sections.find((x) => x.id === 'sample-sec-9')!.html;
    const els = all(parse(html));
    const opening = els.find((e) => new RegExp(`(?:^|\\s)${cls}(?:\\s|$)`).test(attr(e, 'class') ?? ''));
    assert.ok(opening, `${name}: the look has its ${cls}`);
    assert.deepEqual(pinsInOpening(parse(html)).map((e) => norm(e)), [], `${name}: nothing in the opening is pinned`);
    assert.equal(attr(opening, 'data-p'), null, `${name}: the ${cls} itself`);
    const first = els.find((e) => e.tag === 'p' && /has-dropcap/.test(attr(e, 'class') ?? ''))!;
    assert.equal(attr(first, 'data-p'), '0', `${name}: the first paragraph pins to 0`);
  }
});

test('no pin skips a paragraph the plain copy shows, unless the texts are equal', async (t) => {
  // In order, each pin that is not an exact match of 12 characters or more
  // may pass over no plain block with text that nothing claimed: a block
  // passed over must be empty, pinned already, or held by the look block
  // pinned just before (a merge). And nothing in the engine's chapter
  // opening carries a pin. Besides the six books: the three sample variants.
  for (const [rel, get] of [...BOOKS.map((r) => [r, () => bookOf(r)] as const), ...Object.entries(VARIANTS)]) {
    const b = await get();
    const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
    let checked = 0;
    for (const sec of look.sections) {
      const plainSec = b.plain.sections.find((s) => s.id === sec.id);
      if (!plainSec) continue;
      assert.deepEqual(pinsInOpening(parse(sec.html)).map((e) => `${attr(e, 'data-p')}: ${norm(e)}`), [], `${rel} ${sec.id}: nothing in the chapter opening is pinned`);
      const plain = all(parse(plainSec.html)).filter((e) => attr(e, 'data-p') !== null).map((e) => ({ p: attr(e, 'data-p')!, text: norm(e) }));
      const claimed = new Set<number>();
      let last = -1;
      let lastText = '';
      for (const e of all(parse(sec.html)).filter((x) => attr(x, 'data-p') !== null)) {
        const q = plain.findIndex((x) => x.p === attr(e, 'data-p'));
        assert.ok(q >= last, `${rel} ${sec.id}: pins run in the plain copy's order (data-p="${attr(e, 'data-p')}")`);
        const text = norm(e);
        const equal = !isBreak(e) && text.length >= 12 && text === plain[q].text;
        if (!equal) {
          for (let i = last + 1; i < q; i++) {
            const pl = plain[i];
            const ok = !pl.text || claimed.has(i) || (pl.text.length >= 12 && lastText.includes(pl.text));
            assert.ok(ok, `${rel} ${sec.id}: data-p="${plain[q].p}" skips data-p="${pl.p}"
  look:    ${text}
  skipped: ${pl.text}`);
          }
        }
        claimed.add(q);
        last = q;
        lastText = text;
        checked++;
      }
    }
    t.diagnostic(`${rel}: ${checked} pins checked`);
  }
});

test('a drop-cap opening still pins', async () => {
  const { look } = await prepared(SAMPLE);
  const first = look.sections.find((s) => s.id === 'sample-sec-9');
  assert.ok(first, 'the first chapter is in the look');
  const p = all(parse(first.html)).find((e) => e.tag === 'p' && /has-dropcap/.test(attr(e, 'class') ?? ''));
  assert.ok(p, 'the opening paragraph has its drop cap');
  assert.equal(attr(p, 'data-p'), '0');
});

test('blocks the engine never shows take no pin', async () => {
  // A container whose mark lines are blocks of their own: render.ts gives
  // "::: center" and ":::" each a paragraph index; the engine shows neither.
  const doc = structuredClone(docOf('books/real/reads-you.json'));
  const sec = (doc.sections as Array<{ id: string; content: string }>).find((s) => s.id === 's6a9y4ir')!;
  const before = sec.content;
  sec.content = sec.content.replace('::: center\nThere is no OUT in this diagram.\n\nThat is also a clue.\n:::', '::: center\n\nThere is no OUT in this diagram.\n\nThat is also a clue.\n\n:::');
  assert.notEqual(sec.content, before, 'the fixture edit applied');
  const b = await buildOf(doc);
  const plainSec = b.plain.sections.find((s) => s.id === 's6a9y4ir')!;
  const markIdx = all(parse(plainSec.html)).filter((e) => /^:::( center)?$/.test(norm(e)) && attr(e, 'data-p') !== null).map((e) => attr(e, 'data-p')!);
  assert.equal(markIdx.length, 2, 'the plain copy holds both mark lines as paragraphs');
  const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
  const html = look.sections.find((s) => s.id === 's6a9y4ir')!.html;
  for (const k of markIdx) assert.ok(!html.includes(`data-p="${k}"`), `mark line ${k} pins nothing`);
  assert.match(html, /data-p="\d+">There is no OUT in this diagram\./, 'the text between the marks still pins');
});

test('split and merged blocks', () => {
  // equal
  let r = alignAnchors('<p>The tide came in at noon.</p>', '<p data-p="0">The tide came in at noon.</p>');
  assert.equal(r.html, '<p data-p="0">The tide came in at noon.</p>');
  assert.deepEqual([r.matched, r.total], [1, 1]);
  // one plain block split into two look blocks: both pinned to it
  r = alignAnchors(
    '<p>First half of the long paragraph,</p><p>and its second half, set apart.</p>',
    '<p data-p="3">First half of the long paragraph, and its second half, set apart.</p>',
  );
  assert.equal(r.html, '<p data-p="3">First half of the long paragraph,</p><p data-p="3">and its second half, set apart.</p>');
  assert.deepEqual([r.matched, r.total], [2, 2]);
  // two plain blocks merged into one look block: pinned to the first, and the next look block goes on after both
  r = alignAnchors(
    '<p>One line of the poem here. Another line of the poem.</p><p>After the poem, prose.</p>',
    '<p data-p="0">One line of the poem here.</p><p data-p="1">Another line of the poem.</p><p data-p="2">After the poem, prose.</p>',
  );
  assert.equal(r.html, '<p data-p="0">One line of the poem here. Another line of the poem.</p><p data-p="2">After the poem, prose.</p>');
  // an unmatched look block takes no data-p; the blocks after it still pin
  r = alignAnchors('<h1>Chapter One</h1><p>Nothing like the plain copy.</p><p>The real text.</p>', '<p data-p="0">The real text.</p>');
  assert.equal(r.html, '<h1>Chapter One</h1><p>Nothing like the plain copy.</p><p data-p="0">The real text.</p>');
  assert.deepEqual([r.matched, r.total], [1, 3]);
  // scene breaks pin to scene breaks; a data-p already in the look never survives
  r = alignAnchors('<p data-p="9">Before the break, a line.</p><div class="scene-break"><svg></svg></div>', '<p data-p="0">Before the break, a line.</p><div class="scene-break" data-p="1">❦</div>');
  assert.equal(r.html, '<p data-p="0">Before the break, a line.</p><div class="scene-break" data-p="1"><svg></svg></div>');
  // Probe A: a chapter title that a later paragraph quotes is no part of it (a heading pins by equality only)
  r = alignAnchors(
    '<h1 class="chapter-title">The Lighthouse Keeper</h1><p>The first paragraph of the chapter.</p><p>In the village they called him The Lighthouse Keeper, then.</p>',
    '<p data-p="0">The first paragraph of the chapter.</p><p data-p="1">In the village they called him The Lighthouse Keeper, then.</p>',
  );
  assert.equal(r.html, '<h1 class="chapter-title">The Lighthouse Keeper</h1><p data-p="0">The first paragraph of the chapter.</p><p data-p="1">In the village they called him The Lighthouse Keeper, then.</p>');
  // Probe B: a look block whose own counterpart reads differently passes over it to no later block
  r = alignAnchors(
    '<p>Also by the author: The Salt Road, and others.</p>',
    '<p data-p="0">Also by the author: [The Salt Road](https://x), and others.</p><p data-p="1">Another paragraph entirely.</p><p data-p="2">The Salt Road</p>',
  );
  assert.equal(r.html, '<p>Also by the author: The Salt Road, and others.</p>');
  // a heading equal to a plain heading pins, and an equal paragraph may still skip ahead
  r = alignAnchors('<h3>A heading inside</h3><p>Exactly this paragraph.</p>', '<h3 data-p="0">A heading inside</h3><p data-p="1">Something the look lacks, long enough.</p><p data-p="2">Exactly this paragraph.</p>');
  assert.equal(r.html, '<h3 data-p="0">A heading inside</h3><p data-p="2">Exactly this paragraph.</p>');
  // a split continues on its own block: the block it continues is claimed, not skipped
  r = alignAnchors('<p>The first half of a long one,</p><p>and the second half of it.</p><p>Then the next paragraph.</p>', '<p data-p="0">The first half of a long one, and the second half of it.</p><p data-p="1">Then the next paragraph. Said in full.</p>');
  assert.equal(r.html, '<p data-p="0">The first half of a long one,</p><p data-p="0">and the second half of it.</p><p data-p="1">Then the next paragraph.</p>');
  // a short equal line pins only at the pointer: it never skips ahead to a later line that reads the same
  r = alignAnchors(
    '<p>No.</p><p>She looked at him for a long while before she answered.</p><p>No.</p>',
    '<p data-p="0">No!</p><p data-p="1">She looked at him for a long while before she answered.</p><p data-p="2">No.</p>',
  );
  assert.equal(r.html, '<p>No.</p><p data-p="1">She looked at him for a long while before she answered.</p><p data-p="2">No.</p>');
  // a short look block is no part of a plain block (under 12 characters)
  r = alignAnchors('<p>Notes</p>', '<p data-p="0">Notes on the long text that follows.</p>');
  assert.equal(r.html, '<p>Notes</p>');
});

const rawOf = (html: string, extra: Partial<RawLook> = {}): RawLook => ({
  sections: [{ id: 'c1', type: 'chapter', kind: 'body', title: 'One', html }],
  css: '.rd-booklook p{margin:0}',
  uploadedFonts: [],
  dir: 'ltr',
  notes: [],
  ...extra,
});
const plainOf = (html: string): Snapshot => ({ v: 1, title: 'T', subtitle: '', author: '', language: 'en', sections: [{ id: 'c1', kind: 'body', type: 'chapter', label: 'One', html }] });

test('redaction keeps its bars and never its words', async () => {
  const engineBar = '<span class="redact" role="img" aria-label="redacted"><span class="rd-w" style="width: 1.5em"></span><wbr/><span class="rd-w" style="width: 3em"></span></span>';
  const r = ready(prepareLook(rawOf(`<p>He said ${engineBar} to me.</p>`), plainOf('<p data-p="0">He said <span class="redacted">██ █████</span> to me.</p>'), new Map(), BUILT_AT, 'e'));
  const html = r.look.sections[0].html;
  assert.match(html, /<span class="rd-w rw-150"><\/span>/);
  assert.match(html, /<span class="rd-w rw-300"><\/span>/);
  assert.match(html, /<span class="redact" role="img" aria-label="redacted">/);
  assert.match(html, /<wbr>/);
  assert.ok(!/style=/.test(html), 'no style=');
  assert.ok(r.look.css.includes('.rd-booklook .rw-150{width:1.5em}'), r.look.css);
  assert.ok(r.look.css.includes('.rd-booklook .rw-300{width:3em}'));
  assert.match(html, /<p data-p="0">He said/, 'a redacted paragraph still pins');
  // the real book: the redacted words reach no section of the look
  const { look } = await prepared('books/real/reads-you.json');
  const text = look.sections.map((s) => s.html).join('\n');
  for (const words of ['Withheld by the house', 'corridor||', 'The reader']) assert.ok(!text.includes(words), `"${words}" is not in the look`);
  assert.ok(!/style=/.test(text), 'no style= in the real book');
  assert.match(text, /class="rd-w rw-\d+"/);
  assert.match(look.css, /\.rd-booklook \.rw-\d+\{width:[0-9.]+em\}/);
});

/* The engine's openings and title page write the writer's own strings
   escaped and nothing more (chapterOpeningHtml, partDividerHtml, the title
   page in frontBackHtml): a "||words||" there arrives as text. The sample,
   with a redaction in every one of them, built by the real engine. */
const REDACTED_WORDS = [
  'TitleSecret', 'SubtitleSecret', 'AuthorSecret', 'Hidden Name', 'SubSecret', 'NumberSecret', 'EpiSecret', 'AttrSecret',
  'PartSecret', 'PartSubSecret', 'PartNumSecret',
];
let redactedBook: Promise<Built> | null = null;
const redactedSample = (): Promise<Built> => {
  if (!redactedBook) {
    const doc = structuredClone(docOf(SAMPLE));
    const meta = doc.meta as Record<string, string>;
    meta.title = 'The ||TitleSecret|| Coast';
    meta.subtitle = 'A ||SubtitleSecret|| novella';
    meta.author = 'April ||AuthorSecret|| Carooke';
    const sections = doc.sections as Array<Record<string, unknown>>;
    const ch = sections.find((s) => s.id === 'sample-sec-9')!;
    ch.title = 'The ||Hidden Name|| Affair';
    ch.subtitle = 'In which ||SubSecret|| returns';
    ch.number = '||NumberSecret||';
    ch.epigraph = { text: 'The sea ||EpiSecret|| keeps', attributedTo: 'A ||AttrSecret|| saying' };
    sections.splice(sections.indexOf(ch), 0, {
      ...structuredClone(ch), id: 'sample-part-1', type: 'part', kind: 'body', epigraph: undefined,
      title: 'The ||PartSecret|| Shore', subtitle: 'Where ||PartSubSecret|| begins', number: '||PartNumSecret||',
      content: 'The part has a few words of its own beneath its title.', plateId: null, plateAlt: '', backdropId: null, scenes: [],
    });
    redactedBook = buildOf(doc);
  }
  return redactedBook;
};

test("the openings and the title page keep a redaction's bars and never its words", async () => {
  const b = await redactedSample();
  // the engine wrote them as text: what this test guards against
  const rawText = b.raw.sections.map((s) => s.html).join('\n');
  for (const w of REDACTED_WORDS) assert.ok(rawText.includes(`||${w}||`), `the engine's raw look carries "||${w}||" (the fixture reaches it)`);
  const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
  const stored = JSON.stringify(look);
  for (const w of REDACTED_WORDS) assert.ok(!stored.includes(w), `"${w}" is nowhere in the stored look`);
  for (const s of look.sections) {
    assert.ok(!REDACTED_WORDS.some((w) => s.label.includes(w)), `${s.id}: label "${s.label}"`);
    assert.ok(!s.html.includes('||'), `${s.id}: no "||" left in the look`);
  }
  const bar = '<span class="redact" role="img" aria-label="redacted"><span class="rd-w rw-';
  const html = (id: string) => look.sections.find((s) => s.id === id)?.html ?? '';
  const barred = (h: string, cls: string) => {
    const m = new RegExp(`<(h1|p)[^>]*class="${cls}"[^>]*>([\\s\\S]*?)</\\1>`).exec(h);
    assert.ok(m, `a ${cls} is set`);
    assert.ok(m[2].includes(bar), `${cls} holds a bar: ${m[2]}`);
  };
  barred(html('sample-sec-2'), 'tp-title');
  barred(html('sample-sec-2'), 'tp-subtitle');
  barred(html('sample-sec-2'), 'tp-author');
  for (const cls of ['chapter-number', 'chapter-title', 'chapter-subtitle']) barred(html('sample-sec-9'), cls);
  assert.match(html('sample-sec-9'), /<blockquote class="chapter-epigraph[^"]*"><p>The sea <span class="redact"/);
  for (const cls of ['part-kicker', 'part-title', 'part-subtitle']) barred(html('sample-part-1'), cls);
  // each bar's width has its rule, and no style= is left
  for (const m of stored.matchAll(/rw-(\d+)/g)) assert.ok(look.css.includes(`.rd-booklook .rw-${m[1]}{`), `rw-${m[1]} has a rule`);
  assert.ok(!/style=/.test(look.sections.map((s) => s.html).join('')), 'no style=');
});

test("a redaction the engine left as text: words to bars, said 'redacted' in an attribute; an unclosed one stays as typed", () => {
  const plain = plainOf('<p data-p="0">He said <span class="redacted">█ █ █</span> to me, a || b and ||open.</p>');
  const r = ready(prepareLook(rawOf('<h1 class="chapter-title">The ||A &amp; B|| case</h1><p>He said ||A &amp; B|| to me, a || b and ||open. <a href="#n1" title="back to ||Secret|| here">x</a></p>'), plain, new Map(), BUILT_AT, 'e'));
  const h = r.look.sections[0].html;
  assert.ok(!h.includes('&amp;'), h);
  assert.ok(!h.includes('Secret'), h);
  assert.match(h, /<h1 class="chapter-title">The <span class="redact" role="img" aria-label="redacted"><span class="rd-w rw-100"><\/span><wbr><span class="rd-w rw-100"><\/span><wbr><span class="rd-w rw-50"><\/span><\/span> case<\/h1>/);
  assert.match(h, /a \|\| b and \|\|open\./, 'an unclosed "||" is left as the plain copy leaves it');
  assert.match(h, /title="back to redacted here"/);
  assert.match(h, /<p data-p="0">He said/, 'the paragraph still pins');
  for (const n of [100, 50]) assert.ok(r.look.css.includes(`.rd-booklook .rw-${n}{`), `rw-${n}`);
  // a redaction across a tag the look cannot bar in place: no look
  assert.deepEqual(prepareLook(rawOf('<p>He said ||Sec<em>ret||</em> to me.</p>'), plainOf('<p data-p="0">He said x to me.</p>'), new Map(), BUILT_AT, 'e'), { why: 'failed' });
});

test("a picture the book holds is the share's own picture", async () => {
  const b = await bookOf(SAMPLE);
  const { look, images } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
  const html = look.sections.map((s) => s.html).join('\n');
  const ids = [...html.matchAll(/src="beuk-img:([A-Za-z0-9_-]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 0, 'pictures point at the share route');
  for (const id of ids) {
    assert.ok(images[id], `${id} travels with the share`);
    assert.deepEqual(images[id], b.docImages.get(id));
  }
  for (const im of b.docImages.values()) assert.ok(!html.includes(im.data.slice(0, 200)), 'no picture the book holds stays inline');
  // a backdrop becomes a class whose rule carries the picture
  assert.match(html, /class="bd-layer bd-whisper bg-[0-9a-f]+"/);
  const bg = /class="bd-layer bd-whisper (bg-[0-9a-f]+)"/.exec(html)![1];
  assert.match(look.css, new RegExp(`\\.rd-booklook \\.${bg}\\{background-image:url\\(data:image/jpeg;base64,`));
});

test("each picture maps to its own id; one the book does not hold stays a data: picture", () => {
  // The fixtures' pictures are all the same placeholder bytes, so they cannot tell ids apart: these can.
  const a: SnapshotImage = { mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' };
  const b: SnapshotImage = { mediaType: 'image/jpeg', data: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEB' };
  const other = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  const docImages = new Map([['pic-a', a], ['pic-b', b], ['pic-unused', { mediaType: 'image/png', data: 'AAAA' }]]);
  const html = `<figure><img src="data:image/jpeg;base64,${b.data}" alt="b"/></figure><figure><img src="data:image/png;base64,${a.data}" alt="a"/></figure><figure><img src="${other}" alt="o"/></figure><figure><img src="beuk-img:pic-unused" alt="u"/></figure>`;
  const r = ready(prepareLook(rawOf(html), plainOf('<p data-p="0">x</p>'), docImages, BUILT_AT, 'e'));
  assert.equal(r.look.sections[0].html, `<figure><img src="beuk-img:pic-b" alt="b"></figure><figure><img src="beuk-img:pic-a" alt="a"></figure><figure><img src="${other}" alt="o"></figure><figure></figure>`);
  assert.deepEqual(r.images, { 'pic-a': a, 'pic-b': b });
});

test('an svg picture is dropped', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
  const r = ready(prepareLook(rawOf(`<figure><img src="data:image/svg+xml;base64,${svg}" alt="x"/></figure><p>Text after it here.</p>`), plainOf('<p data-p="0">Text after it here.</p>'), new Map(), BUILT_AT, 'e'));
  const html = r.look.sections[0].html;
  assert.ok(!/<img/.test(html), html);
  assert.ok(!/svg\+xml/.test(html));
});

test('a hostile book reaches the reader dead', () => {
  const hostile = [
    '<script>alert(1)</script>',
    '<p onclick="alert(2)">Click me, the hostile paragraph.</p>',
    '<a href="javascript:alert(3)">a link</a>',
    '<p style="background:url(https://evil.example/s.png)">styled</p>',
    '<img src="https://evil.example/x.png" alt="x">',
    '<link rel="stylesheet" href="https://evil.example/x.css">',
    '<svg><script>alert(4)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(5)" viewBox="0 0 1 1"><path d="M0 0" onclick="alert(6)"/></svg>',
    '<svg viewBox="0 0 1 1"><use href="https://evil.example/s.svg#a"/><use xlink:href="#x"/></svg>',
    '<svg viewBox="0 0 1 1"><foreignObject><p onclick="alert(7)">inside</p><iframe src="https://evil.example/"></iframe></foreignObject></svg>',
    '<svg viewBox="0 0 1 1"><rect width="1" height="1"><animate attributeName="fill" to="red"/><set attributeName="x" to="1"/></rect></svg>',
    '<svg viewBox="0 0 1 1"><rect width="1" height="1" fill="url(https://evil.example/x)" style="fill:red"/><path d="M0 0 url(x)" fill="javascript:x"/></svg>',
    '<svg viewBox="0 0 1 1"><image href="https://evil.example/i.png"/><a href="javascript:alert(8)"><rect/></a></svg>',
    '<svg viewBox="0 0 1 1"><rect fill="var(--x, url(https://evil.example/v))" stroke="expression(alert(9))"/></svg>',
    '<span class="rd-w" style="width: 1em; background:url(https://evil.example/r)"></span>',
    '<div class="bd-layer" style="background-image:url(https://evil.example/b.jpg)"></div>',
  ].join('\n');
  const r = ready(prepareLook(rawOf(hostile), plainOf('<p data-p="0">Click me, the hostile paragraph.</p>'), new Map(), BUILT_AT, 'e'));
  const out = r.look.sections[0].html + '\n' + r.look.css;
  for (const bad of [/<script/i, /alert\(/, /\son[a-z]+=/i, /javascript:/i, /style=/i, /evil\.example/, /<link/i, /<use/i, /foreignobject/i, /<animate/i, /<set/i, /<image/i, /<iframe/i, /url\(/i, /xlink/i])
    assert.ok(!bad.test(out), `${bad} is not in the output:\n${out}`);
  // the subset that does survive
  assert.match(out, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 1 1"><path d="M0 0"><\/path><\/svg>/);
  assert.match(out, /<rect width="1" height="1"><\/rect>/);
  assert.match(out, /<p data-p="0">Click me, the hostile paragraph\.<\/p>/);
  // and the same with the look option at serve time: idempotent on its own output
  assert.equal(sanitizeHtml(r.look.sections[0].html, { look: true, resolveImage: (id) => `beuk-img:${id}` }), r.look.sections[0].html);
});

test('right to left survives', async () => {
  const rtl = await prepared('epub-parity/books/rtl-arabic.json');
  assert.equal(rtl.look.dir, 'rtl');
  const ltr = await prepared(SAMPLE);
  assert.equal(ltr.look.dir, 'ltr');
  // a dir the engine writes inside a section survives the sanitiser
  const { look } = await prepared('books/real/reads-you.json');
  assert.match(look.sections.map((s) => s.html).join(''), / dir="ltr"/);
  const r = ready(prepareLook(rawOf('<p dir="rtl">نص عربي طويل بما يكفي</p>', { dir: 'rtl' }), plainOf('<p data-p="0">نص عربي طويل بما يكفي</p>'), new Map(), BUILT_AT, 'e'));
  assert.equal(r.look.sections[0].html, '<p dir="rtl" data-p="0">نص عربي طويل بما يكفي</p>');
});

test("the Contents page's entries point at the share's own pages; an entry the share does not carry is text", async () => {
  /* BEUK:sharecontents — the engine hands its Contents page in with the HTML export's targets (#sec-…) and names
     each section's own target (anchor); the stored look points each entry at its page in the share (#c-<index>),
     which the reader page turns into a link to that page. */
  const b = await bookOf(SAMPLE);
  const rawToc = b.raw.sections.find((s) => s.type === 'toc');
  assert.ok(rawToc, 'the sample book has a Contents page');
  const targets = [...rawToc.html.matchAll(/<a class="toc-link" href="#(sec-[A-Za-z0-9_-]+)">/g)].map((m) => m[1]);
  assert.ok(targets.length > 5, 'the engine linked the entries');
  const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
  const toc = look.sections.find((s) => s.contents);
  assert.ok(toc);
  assert.doesNotMatch(toc.html, /#sec-/, 'no export target is left');
  const want = targets.map((t) => {
    const id = b.raw.sections.find((s) => s.anchor === t)?.id;
    const i = look.sections.findIndex((s) => s.id === id);
    return i >= 0 ? `#c-${i}` : 'text';
  });
  assert.ok(want.some((w) => w !== 'text'), 'some entries are links');
  const got = [...toc.html.matchAll(/<li[^>]*>(<a class="toc-link" href="(#c-\d+)">)?<span class="toc-label">/g)].map((m) => m[2] ?? 'text');
  assert.deepEqual(got, want);
  // a page with no Contents page in the book has none in the share either
  const { look: ry } = await prepared('books/real/reads-you.json');
  assert.equal(ry.sections.filter((s) => s.contents).length, 0);
  /* a Contents entry whose section is not in the share is set as text: here the reading copy keeps one chapter, so
     only that chapter and the front pages every share carries (title page, copyright) stay links */
  const keep = b.plain.sections.find((s) => s.type === 'chapter')!.id;
  const plain = { ...b.plain, sections: b.plain.sections.filter((s) => s.id === keep) };
  const one = ready(prepareLook(b.raw, plain, b.docImages, BUILT_AT, 'test-engine')).look;
  const oneToc = one.sections.find((s) => s.contents)!;
  const oneWant = targets.map((t) => {
    const i = one.sections.findIndex((s) => s.id === b.raw.sections.find((r) => r.anchor === t)?.id);
    return i >= 0 ? `#c-${i}` : 'text';
  });
  assert.deepEqual(oneWant.filter((w) => w !== 'text').map((w) => one.sections[Number(w.slice(3))].id).sort(), ['sample-sec-2', 'sample-sec-3', keep].sort());
  const oneGot = [...oneToc.html.matchAll(/<li[^>]*>(<a class="toc-link" href="(#c-\d+)">)?<span class="toc-label">/g)].map((m) => m[2] ?? 'text');
  assert.deepEqual(oneGot, oneWant, 'every entry is still listed; only those three link');
});

test('too big is plain, with why', async () => {
  const b = await bookOf(SAMPLE);
  assert.equal(LOOK_MAX_BYTES, 4 * 1024 * 1024);
  assert.deepEqual(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine', 10_000), { why: 'too-big' });
  ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
});

test("sections: the plain copy's, title page and copyright first, no comments on those two", async () => {
  const b = await bookOf(SAMPLE);
  const { look } = ready(prepareLook(b.raw, b.plain, b.docImages, BUILT_AT, 'test-engine'));
  /* BEUK:sharecontents (V, 2026-12-09) — the book's own Contents page is in the share, at its place in the book
     (after the epigraph and the dedication here), as a page that takes no comments */
  const rawIdx = (id: string) => b.raw.sections.findIndex((s) => s.id === id);
  const plainIds = b.plain.sections.map((s) => s.id);
  const tocAt = plainIds.findIndex((id) => rawIdx(id) > rawIdx('sample-sec-6'));
  const bookOrder = [...plainIds.slice(0, tocAt), 'sample-sec-6', ...plainIds.slice(tocAt)];
  assert.deepEqual(look.sections.map((s) => s.id), ['sample-sec-2', 'sample-sec-3', ...bookOrder]);
  assert.deepEqual(look.sections.map((s) => s.comments), [false, false, ...bookOrder.map((id) => id !== 'sample-sec-6')]);
  assert.deepEqual(look.sections.filter((s) => s.contents).map((s) => s.id), ['sample-sec-6']);
  assert.deepEqual(look.sections.filter((s) => s.comments).map((s) => s.label), b.plain.sections.map((s) => s.label));
  assert.deepEqual(look.sections.filter((s) => !s.comments).map((s) => s.label), ['Title Page', 'Copyright', 'Table of Contents']);
  assert.match(look.sections[0].html, /<h1 class="tp-title">The Lantern Coast<\/h1>/);
  assert.equal(look.v, 1);
  assert.equal(look.builtAt, BUILT_AT.toISOString());
  assert.equal(look.engine, 'test-engine');
  assert.deepEqual(look.fontsLeftOut, []);
  // no cover-image page
  assert.ok(!look.sections.some((s) => s.id === 'sample-sec-0'));
  // a book with a title page and no copyright page
  const ry = await prepared('books/real/reads-you.json');
  assert.deepEqual(ry.look.sections.map((s) => s.comments).filter((c) => !c).length, 1);
  assert.equal(ry.look.sections[0].id, 's5hl80ab');
  // an uploaded font is named, left out
  assert.deepEqual((await prepared('epub-parity/books/uploaded-font.json')).look.fontsLeftOut, ['Writer Hand']);
  // a plain section the engine did not set: no look
  const plain = structuredClone(b.plain);
  plain.sections.push({ id: 'not-in-the-look', kind: 'body', type: 'chapter', label: 'X', html: '<p data-p="0">x</p>' });
  assert.deepEqual(prepareLook(b.raw, plain, b.docImages, BUILT_AT, 'test-engine'), { why: 'failed' });
});

test('a worker answer of the wrong shape is a failed look', () => {
  const plain = plainOf('<p data-p="0">Some text of the plain copy.</p>');
  const bad: unknown[] = [
    null,
    {},
    { ...rawOf('<p>x</p>'), sections: 'no' },
    { ...rawOf('<p>x</p>'), sections: [{ id: 'c1', type: 'chapter', kind: 'body', title: 'One', html: 7 }] },
    { ...rawOf('<p>x</p>'), sections: [null] },
    { ...rawOf('<p>x</p>'), css: 3 },
    { ...rawOf('<p>x</p>'), dir: 'up' },
    { ...rawOf('<p>x</p>'), uploadedFonts: [1] },
  ];
  for (const raw of bad) assert.deepEqual(prepareLook(raw as RawLook, plain, new Map(), BUILT_AT, 'e'), { why: 'failed' }, JSON.stringify(raw));
  // and a stylesheet the check refuses
  assert.deepEqual(prepareLook(rawOf('<p>x</p>', { css: 'body{color:red}' }), plain, new Map(), BUILT_AT, 'e'), { why: 'css' });
});

test("a plain share's sanitising is unchanged", () => {
  assert.equal(sanitizeHtml('<p>a<wbr>b</p>'), '<p>ab</p>');
  assert.equal(sanitizeHtml('<h1>T</h1><svg viewBox="0 0 1 1"><path d="M0 0"/></svg><span role="img" aria-label="x">y</span>'), 'T<span>y</span>');
  assert.equal(sanitizeHtml('<p>a<wbr>b</p>', { look: true }), '<p>a<wbr>b</p>');
});
