/* The typesetting engine beside the studio: what runs inside the frame that sets a book's pages for the previews
   (host.ts makes the frame and talks to it). It is the renderer's own engine (src/typeset/dom/adapter.ts, the very code
   of deploy/renderer/typeset.page.js), given the print document one section at a time, so a changed chapter is set
   again and no other.

   One section at a time must come out as it does in the whole book. What the engine reads of the rest of the book:
   - the side of the spread the section starts on: an empty section before it that counts one page or two;
   - the book's line pitch, the line height most of its text is set on: when the section's own is another, a hidden
     section after it carries enough lines on the book's (donor);
   - the script most of the book is written in: padding text keeps one Hebrew letter from reading as a Hebrew book
     here; the whole book is judged by host.ts (bookOff);
   - a section's notes: their heights, measured here as the renderer measures them, one line box each.
   tests in tools/typeset/parity.mjs hold the result against the renderer's PDF, line by line.

   The frame is sandboxed without allow-same-origin: it can reach neither the studio nor its storage, its own policy
   runs no script but this one, and Chrome gives it a process of its own, so setting a page never waits for a keystroke
   nor a keystroke for a page (measured: tools/typeset/typing.mjs). */
import { typeset, type Request } from '../../../src/typeset/dom/adapter.js';
import { noteRoom, sectionNotes, type NoteRoom } from './notes.js';
import type { FromFrame, SectionPages, ToFrame } from './protocol.js';

let config: unknown = {};
let patterns: Request['patterns'] = {};
let room: NoteRoom | null = null;

const say = (m: FromFrame) => parent.postMessage(m, '*');

async function book(m: Extract<ToFrame, { kind: 'book' }>): Promise<void> {
  config = m.config;
  patterns = m.patterns;
  room = noteRoom(m.footnotes);
  const root = document.documentElement;
  root.lang = m.lang;
  if (m.dir) root.dir = m.dir; else root.removeAttribute('dir');
  document.head.querySelectorAll('style').forEach((s) => s.remove());
  const style = document.createElement('style');
  style.textContent = m.css;
  document.head.append(style);
  document.fonts.clear();
  // the studio's faces come as bytes (this frame has no origin a font file would be served to)
  const faces = m.faces.map((f) => new FontFace(f.family, f.data, { style: f.style, weight: f.weight, unicodeRange: f.range || undefined }));
  await Promise.all(faces.map((f) => f.load()));
  for (const f of faces) document.fonts.add(f); // in this order: for a character two faces name, the later one is asked (the hyphens)
  // the book's own uploaded faces stand in its stylesheet as data: URLs
  await Promise.all([...document.fonts].filter((f) => f.status !== 'loaded').map((f) => f.load().catch(() => undefined)));
}

/** The pictures' sizes and the faces are there. Not img.decode() nor document.fonts.ready: both wait for this frame to be
 *  drawn, and a browser need not draw a frame nobody sees (on a phone Chrome does not: they never came). */
async function laidOut(): Promise<void> {
  await Promise.all([...document.images].map((i) => i.complete || new Promise((yes) => { i.onload = i.onerror = yes; })));
  void document.body.offsetHeight; // (a face is asked for by the layout that needs it)
  await Promise.all([...document.fonts].filter((f) => f.status === 'loading').map((f) => f.loaded.catch(() => undefined)));
}

/** The lines set on each line height. */
function tally(el: Element | null): [number, number][] {
  const lines = new Map<number, number>();
  if (el) {
    for (const p of el.querySelectorAll('.bk-l:first-child')) {
      const lh = parseFloat(getComputedStyle(p.parentElement!).lineHeight) || 0;
      if (lh) lines.set(lh, (lines.get(lh) ?? 0) + p.parentElement!.querySelectorAll(':scope > .bk-l').length);
    }
  }
  return [...lines];
}

const hidden = (id: string): HTMLElement => {
  const s = document.createElement('section');
  s.id = id;
  s.className = 'print-sec';
  s.style.display = 'none';
  return s;
};

/** Each note's height, set alone at the page's width (the renderer's notesDoc, read off the layout instead of a PDF; the
 *  renderer reads where the note ends from a link target, which a PDF of Chrome's gives in whole px, rounded down). */
function noteHeights(bodies: string[], width: number): number[] {
  const box = document.createElement('div');
  box.className = 'beuk-fn-doc';
  box.style.cssText = `position:absolute;left:0;top:0;width:${width}px;visibility:hidden`;
  for (const b of bodies) {
    const n = document.createElement('div');
    n.className = 'fn-note';
    n.innerHTML = b;
    const wrap = document.createElement('div');
    wrap.style.display = 'flow-root';
    wrap.append(n);
    box.append(wrap);
  }
  document.body.append(box);
  const out = [...box.children].map((w) => Math.floor(w.getBoundingClientRect().height));
  box.remove();
  return out;
}

async function set(m: Extract<ToFrame, { kind: 'set' }>): Promise<SectionPages> {
  const t0 = performance.now();
  const body = document.body;
  const lay = async (donor: number): Promise<Element | null> => {
    const pad = hidden('bk-pad');
    pad.textContent = 'a'.repeat(5 * m.html.replace(/data:[^"')\s]*/g, '').length);
    body.innerHTML = m.html;
    const el = body.querySelector('section');
    // the book's first section stays the first: the print stylesheet asks for no page break before that one
    if (m.first) body.append(pad); else body.prepend(pad);
    if (donor) {
      const d = hidden('bk-donor');
      d.style.cssText = 'display:block;break-before:page';
      d.innerHTML = '<p style="margin:0;text-indent:0;text-align:justify">x</p>'.repeat(donor);
      for (const p of d.children) (p as HTMLElement).style.lineHeight = m.pitch + 'px';
      body.append(d);
    }
    await laidOut();
    return el;
  };
  const list = room ? sectionNotes(m.html) : [];
  const heights = list.length ? noteHeights(list.map((n) => n.body), room!.width) : [];
  const request = (donor: boolean): Request => ({
    options: config, patterns,
    sections: [
      ...(m.first ? [] : [{ id: 'bk-pad', start: null, skip: 'pad', notes: null, pages: m.verso ? 1 : 2 }]),
      {
        id: m.id, start: null, skip: null,
        notes: list.length && room ? {
          refs: list.map((n) => n.ref), notes: list.map((n) => n.id), heights,
          line: room.line, sep: room.sep, cap: room.cap,
        } : null,
      },
      ...(donor ? [{ id: 'bk-donor', start: null, skip: null, notes: null }] : []),
    ],
  });
  let el = await lay(0);
  let report = typeset(request(false));
  let pitches = tally(el);
  // the book's pitch is another than the section's own (a letter in larger type, a page of verse): set it knowing that
  const [pitch, lines] = pitches.reduce((a, b) => (b[1] > a[1] ? b : a), [0, 0]);
  const alone = pitch || parseFloat(getComputedStyle(body).lineHeight) || 0;
  if (!report.off && m.pitch && Math.abs(alone - m.pitch) > 0.01) {
    el = await lay(lines * 2 + 20);
    report = typeset(request(true));
    pitches = tally(el);
  }
  const got = report.sections.find((s) => s.id === m.id);
  const left = report.left.find((l) => l.id === m.id);
  const out: SectionPages = {
    html: got ? got.html : null, left: got ? null : left ? left.reason : 'missing', off: report.off, pages: got ? got.pages : 0,
    notes: got && list.length ? { pages: got.notes.map((p) => (p && p.frags.length ? { frags: p.frags.map(({ note, from, to, h }) => ({ note, from, to, h })), area: p.area, continued: p.continued } : null)), made: list.map((n, i) => ({ html: n.body, h: heights[i] })), line: room!.line } : null,
    pitches, css: got ? report.css : '', ms: performance.now() - t0,
  };
  body.textContent = '';
  return out;
}

// one thing at a time, in the order asked
let last: Promise<void> = Promise.resolve();
addEventListener('message', (e: MessageEvent) => {
  if (e.source !== parent) return;
  const m = e.data as ToFrame;
  last = last.then(async () => {
    try {
      if (m.kind === 'book') { await book(m); say({ kind: 'booked' }); }
      else say({ kind: 'set', n: m.n, result: await set(m) });
    } catch (err) {
      say({ kind: 'failed', n: m.kind === 'set' ? m.n : 0, error: String((err as Error)?.message ?? err).slice(0, 200) });
    }
  });
});
say({ kind: 'ready' });
