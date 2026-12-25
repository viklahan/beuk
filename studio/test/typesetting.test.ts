import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error — the renderer's plain ES module, no type declarations
import { patternsFor } from '../../deploy/renderer/typeset.mjs';
import { createHost, patternFiles, spansOf, type BookAsk, type Host } from '../src/typesetting/host';
import type { FromFrame, SectionPages, ToFrame } from '../src/typesetting/protocol';
import { typesetSafe } from '../src/typesetting/studio';

/* BEUK:typeset — the keeper of the engine's frame (src/typesetting/host.ts) against a frame that answers at once: what is
   asked of the frame, what is kept, what is given back. The engine itself and its pages are held in a browser against
   the renderer (tools/typeset/parity.mjs). jsdom has no FontFace and runs no frame: both are stood in for here. */

const REPO = path.resolve(__dirname, '../..');
const PIC = 'data:image/png;base64,' + 'A'.repeat(3000);
const FACES = [
  { family: 'Alegreya', style: 'normal', weight: '400', data: btoa('hyphen') },
  { family: 'Source Serif 4', style: 'normal', weight: '400', file: 'print/Source_Serif_4-normal-400.woff2' },
];
const book = (over: Partial<BookAsk> = {}): BookAsk => ({ css: 'body { font-family: "Source Serif 4", serif }', lang: 'en', dir: '', config: {}, footnotes: '', text: ['x'], ...over });
const section = (b: BookAsk, html: string, over = {}) => ({ book: b, id: 'ps-1', html, first: false, verso: false, pitch: null, ...over });

let host: Host | null = null;
afterEach(() => { host?.close(); host = null; });

function setup(answer: (m: Extract<ToFrame, { kind: 'set' }>) => Partial<SectionPages> | 'fail' = () => ({})) {
  const sent: ToFrame[] = [], fetched: string[] = [], added: { family: string }[] = [];
  const docFonts = { add: (f: { family: string }) => added.push(f) };
  const win = new Proxy(window, {
    get(t, k) {
      if (k === 'fetch') return async (url: string) => {
        fetched.push(url);
        const name = url.split('/').pop()!;
        return { ok: true, text: async () => '/* frame */', json: async () => (name === 'faces.json' ? FACES : JSON.parse(readFileSync(path.join(REPO, 'client/assets/typeset/hyphenation', name), 'utf8')) as unknown), arrayBuffer: async () => new TextEncoder().encode(name).buffer };
      };
      if (k === 'FontFace') return class { family: string; constructor(family: string) { this.family = family; } async load() { return this; } };
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' && !/^[A-Z]/.test(String(k)) ? v.bind(t) : v;
    },
  });
  const doc = new Proxy(document, {
    get(t, k) {
      if (k === 'fonts') return docFonts;
      if (k === 'createElement') return (n: string) => {
        const el = t.createElement(n);
        if (n !== 'iframe') return el;
        const self = { postMessage: (m: ToFrame) => { sent.push(m); reply(m); } };
        Object.defineProperty(el, 'contentWindow', { value: self });
        const say = (m: FromFrame) => queueMicrotask(() => { const e = new MessageEvent('message', { data: m }); Object.defineProperty(e, 'source', { value: self }); window.dispatchEvent(e); });
        const reply = (m: ToFrame) => {
          if (m.kind === 'book') return say({ kind: 'booked' });
          const a = answer(m);
          say(a === 'fail' ? { kind: 'failed', n: m.n, error: 'broken' } : { kind: 'set', n: m.n, result: { html: m.html, unset: null, off: null, pages: 1, notes: null, pitches: [], css: '', ms: 1, ...a } });
        };
        setTimeout(() => say({ kind: 'ready' }), 0);
        return el;
      };
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  host = createHost({ document: doc, window: win as unknown as Window & typeof globalThis, assets: '/assets/typeset/' });
  return { host, sent, fetched, added, sets: () => sent.filter((m) => m.kind === 'set').length };
}

describe('the engine beside the studio: the keeper of its frame', () => {
  it('sets a section once: the same markup on the same side is there at once, another side or another text is set', async () => {
    const { host, sets } = setup();
    const b = book(), a = section(b, '<section id="ps-1">one</section>');
    expect(host.peek(a)).toBeUndefined();
    expect(await host.set(a)).toMatchObject({ pages: 1 });
    expect(host.peek(a)).toMatchObject({ html: a.html });
    await host.set({ ...a, book: book() }); // the same settings, read again
    expect(sets()).toBe(1);
    expect(host.peek({ ...a, verso: true })).toBeUndefined();
    await host.set({ ...a, verso: true });
    await host.set({ ...a, html: '<section id="ps-1">two</section>' });
    expect(sets()).toBe(3);
    expect(host.peek(section(book({ css: 'other' }), a.html))).toBeUndefined();
  });

  it("a picture's bytes come back in place of the engine's mark, and another picture is another section", async () => {
    const { host } = setup((m) => ({ html: m.html.replace(PIC, '\ue0000\ue000') }));
    const b = book(), a = section(b, `<section id="ps-1"><img src="${PIC}"/></section>`);
    expect(((await host.set(a)) as SectionPages).html).toBe(a.html);
    expect(host.peek(section(b, a.html.replace(PIC, PIC.replace(/A/g, 'B'))))).toBeUndefined();
  });

  it("the renderer's own file of a family is asked for and drawn under a name of its own; the studio's face stays", async () => {
    const { host, fetched, added } = setup();
    const b = book();
    expect(host.drawn(b.css)).toBe(b.css); // not before it is there
    expect(await host.ready(b)).toBeNull();
    expect(fetched.some((u) => u.endsWith('/assets/typeset/print/Source_Serif_4-normal-400.woff2'))).toBe(true);
    expect(added.map((f) => f.family)).toEqual(['Beuk print Source Serif 4']); // (Alegreya is not in this book)
    expect(host.drawn(b.css)).toBe('body { font-family: "Beuk print Source Serif 4", serif }');
    expect(host.drawn("x: 'Source Serif 4'; y: &quot;Source Serif 4&quot;; the words Source Serif 4")).toBe("x: 'Beuk print Source Serif 4'; y: &quot;Beuk print Source Serif 4&quot;; the words Source Serif 4");
  });

  it('a section the frame cannot set is said, not kept, and the next is asked as before', async () => {
    let n = 0;
    const { host } = setup(() => (n++ ? {} : 'fail'));
    const a = section(book(), '<section id="ps-1">one</section>');
    expect(await host.set(a)).toEqual({ failed: 'broken' });
    expect(host.peek(a)).toBeUndefined();
    expect(await host.set(a)).toMatchObject({ pages: 1 });
  });

  it('a book mostly in another script is not the engine\'s, as in the renderer (a fifth of its letters)', () => {
    const { host } = setup();
    expect(host.bookOff(['<section><p>English words here, and more of them.</p></section>'])).toBeNull();
    expect(host.bookOff(['<section><p>यह किताब हिंदी में लिखी गई है और इसमें बहुत शब्द हैं</p></section>'])).toBeNull();
    expect(host.bookOff(['<section><p>この本は日本語で書かれていて、たくさんの言葉があります。</p></section>'])).toMatch(/^script:/);
  });

  it("the hyphenation patterns the frame is given are the ones the renderer takes for the same document", () => {
    const index = JSON.parse(readFileSync(path.join(REPO, 'client/assets/typeset/hyphenation/index.json'), 'utf8')) as Record<string, string>;
    for (const [lang, text] of [['en-CA', []], ['pt-BR', ['<p lang="de">Wort</p>', '<i lang="fr-FR">mot</i><i lang="cs">slovo</i>']], ['cs', []], ['', ['<b lang="SR">реч</b>']]] as [string, string[]][]) {
      const theirs = patternsFor(`<html lang="${lang}"><body>${text.join('')}</body></html>`) as Record<string, { patterns: string }>;
      const ours = patternFiles(index, lang, text);
      expect(ours.map(([tag]) => tag)).toEqual(Object.keys(theirs).sort());
      for (const [tag, file] of ours) {
        const got = JSON.parse(readFileSync(path.join(REPO, 'client/assets/typeset/hyphenation', file + '.json'), 'utf8')) as { patterns: string };
        expect(got.patterns === theirs[tag].patterns, tag).toBe(true);
      }
    }
  });

  it('a book whose language the engine has no patterns for is known by it (its words are divided as this browser divides them)', async () => {
    const { host } = setup();
    expect(host.borrows(book({ lang: 'cs' }))).toBe(false); // not known yet
    expect(await host.ready(book())).toBeNull();
    expect(['en', 'de-AT', 'cs', 'hi', 'ar', 'he-IL'].map((lang) => host.borrows(book({ lang })))).toEqual([false, false, true, true, false, false]);
  });

  it('unicode-range as code points', () => {
    expect(spansOf('U+0000-00FF, U+0131, U+4??')).toEqual([[0, 0xff], [0x131, 0x131], [0x400, 0x4ff]]);
    expect(spansOf('')).toEqual([[0, 0x10ffff]]);
  });
});

describe('what the frame hands back is held to what the print document is (constraint 59)', () => {
  const honest = { html: '<section class="print-sec" id="ps-2"><p><span class="bk-l bk-p" style="word-spacing:0.2px">A line</span></p></section>', css: '.bk-h::after { content: "\\2010" }' };
  it('an honest section is handed on as it is', () => expect(typesetSafe(honest)).toBe(honest));
  it('handlers, scripts and addresses elsewhere are taken out', () => {
    const got = typesetSafe({ html: honest.html + '<img src="https://x.test/a.png" onerror="x()"><script>x()</script>', css: honest.css + ' p { background: url(https://x.test/b) }' });
    expect(got.html).toContain('A line');
    expect(got.html + got.css).not.toMatch(/onerror|<script|x\.test/);
  });
});
