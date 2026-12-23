// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import { extractEpubSource } from '../../src/book/epub/closure';
import { epubState } from '../../src/book/epub/state';
import { readBook } from '../../src/book/read';
import { bookState, loadClosure, type Closure } from '../src/closure/index';
import { themeSafe } from '../src/style/session';
import { BOOK_TO_EDITOR, bookIndent, DEFAULT_DEPTH, depthLabel, emDepth, emOf, snapEm, stepEm, RULER_MAX_EM } from '../src/editor/indent';
import { fixtures } from './fixtures';
import { studioHtml } from './one-source';

/* BEUK:indentruler — the writing page's indent is the book's, one rule with buildBookCss (V's ruling, 2026-11-30):

   - every paragraph buildBookCss sets with no first-line indent is classified in indent.ts BOOK_TO_EDITOR (the editor's
     markup for the same place, or null with the reason), and styles/ruler.css draws exactly the mapped ones: a new
     exception in buildBookCss, or a selector in the stylesheet no exception asks for, fails here;
   - the indent rule and the spaced (block) rule carry buildBookCss's own declarations;
   - bookIndent() reads a stored theme as 1.0's code does (ARRIVE's starting theme, the Style session's themeSafe,
     buildBookCss's "indent" test), on the values a book can hold;
   - a free value (1.75em) reaches the EPUB's stylesheet: the server's EPUB build's own lifted code (as
     test/style-css.test.ts builds it), not the browser's. */

type Rec = Record<string, unknown>;
const RULER_SRC = readFileSync(path.join(import.meta.dirname, '..', 'src', 'styles', 'ruler.css'), 'utf8');
/** Every page rule names the open chapter's page and Scrivenings' drawn ones together (2026-12-22); the checks below
 *  read them as the open page's, and the last test holds the two together. */
const PAGES = ':is(#manuscript, .scriv-page)';
const RULER_CSS = RULER_SRC.replaceAll(PAGES, '#manuscript');

/** The CSS's rules (inside @media too), as selector list + declarations. */
function rules(css: string): { sels: string[]; decls: Record<string, string> }[] {
  const out: { sels: string[]; decls: Record<string, string> }[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1]!.split(',').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (sels.some((s) => s.startsWith('@'))) continue;
    const decls: Record<string, string> = {};
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decls[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    out.push({ sels, decls });
  }
  return out;
}
/** A selector's last compound names a paragraph: "p", "p.first", "x + p", "x p.lg", "x p:first-child". */
const PARA = /(?:^|[\s>+~])p(?:[.:[][^\s]*)?$/;
const INDENT = '#manuscript[data-para="indent"]';
const BLOCK = '#manuscript[data-para="block"]';
/** The editor's selector without the page's prefix. */
const bare = (s: string) => {
  const type = /\[data-type="[\w-]+"\]/.exec(s)?.[0];
  const rest = s.replace('#manuscript', '').replace('[data-para="indent"]', '').replace('[data-para]', '').replace('[data-first]', '')
    .replace(/\[data-type="[\w-]+"\]/, '').replace(':not(.ms-poem)', '').trim();
  return type ? type + ' ' + rest : rest;
};
/** A page rule that applies in an indented book: indent mode's own, or either mode's rule for a section type (the two
 *  flush pages). The footnote and quote-line rules (either mode, no type) are not the book's paragraphs. */
const inIndentMode = (s: string) => s.startsWith(INDENT) || s.startsWith('#manuscript[data-para][data-type=');

let closure: Closure | null = null;
const C = async () => (closure ??= await loadClosure());

/** 1.0's state of a book whose stored theme is `theme` (undefined: none stored), as the Style session holds it. */
async function bookCss(theme: unknown): Promise<string> {
  const c = await C();
  const book = structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
  if (theme === undefined) delete book.theme;
  else book.theme = theme;
  const ydoc = new Y.Doc();
  importBook(book, ydoc);
  c.setState(null as never);
  const { state } = bookState(c, ydoc);
  themeSafe(c, (state as unknown as Rec).theme, new Set());
  c.setState(state);
  const css = c.api.buildBookCss('');
  ydoc.destroy();
  return css;
}

describe('the writing page’s indent is buildBookCss’s', () => {
  it('every no-indent paragraph of buildBookCss is classified, and the page draws exactly the mapped ones', async () => {
    const book = rules(await bookCss({ paraMode: 'indent', indentDepth: '1.75em' }));
    const zero = new Set<string>();
    for (const r of book) if (r.decls['text-indent'] === '0') for (const s of r.sels) if (PARA.test(s)) zero.add(s);
    // the paragraph rule's own five are there (the selector list this rests on)
    for (const s of ['p.first', 'blockquote + p', '.scene-break + p', 'h2 + p', 'h3 + p']) expect(zero, s).toContain(s);
    expect([...zero].sort()).toEqual(Object.keys(BOOK_TO_EDITOR).sort());

    const page = rules(RULER_CSS);
    const drawn = new Set<string>();
    for (const r of page) if (r.decls['text-indent'] === '0') for (const s of r.sels) if (inIndentMode(s)) drawn.add(bare(s));
    const wanted = new Set(Object.values(BOOK_TO_EDITOR).filter((v): v is string => v !== null));
    expect([...drawn].sort()).toEqual([...wanted].sort());
    // the first paragraph is a body section's only (buildBookCss's p.first: contentBlocksToHtml's isFirst)
    const first = page.flatMap((r) => r.sels).find((s) => bare(s) === BOOK_TO_EDITOR['p.first']);
    expect(first).toContain('[data-first]');
    // the two flush pages carry the book's own spacing too, in either mode (their rules name no data-para value)
    for (const [bookSel, edSel] of [['.dedication p', '[data-type="dedication"] .ms-editor p'], ['.copyright p', '[data-type="copyright"] .ms-editor p']] as const) {
      expect(BOOK_TO_EDITOR[bookSel]).toBe(edSel);
      const bookMargin = book.find((r) => r.sels.includes(bookSel) && 'margin' in r.decls)!.decls.margin;
      const pageRule = page.find((r) => r.sels.some((x) => bare(x) === edSel) && 'margin' in r.decls)!;
      expect(pageRule.decls.margin, bookSel).toBe(bookMargin);
      expect(pageRule.sels.every((x) => x.startsWith('#manuscript[data-para][')), bookSel + ': in both modes').toBe(true);
    }
    // and nothing in the stylesheet draws a poem's page: every page rule leaves .ms-poem alone
    for (const s of page.flatMap((r) => r.sels).filter((x) => x.startsWith('#manuscript['))) expect(s, s).toContain(':not(.ms-poem)');
  }, 60_000);

  it('the indent rule and the spaced rule carry buildBookCss’s declarations', async () => {
    const para = (css: string) => rules(css).find((r) => r.sels.length === 1 && r.sels[0] === 'p' && 'text-indent' in r.decls)!.decls;
    expect(para(await bookCss({ paraMode: 'indent', indentDepth: '1.75em' }))).toEqual({ margin: '0', 'text-indent': '1.75em' });
    const page = rules(RULER_CSS);
    const ind = page.find((r) => r.sels.includes(`${INDENT}:not(.ms-poem) .ms-editor p`))!;
    expect(ind.decls).toEqual({ margin: '0', 'text-indent': 'var(--book-indent)' });
    // the custom property is what bookIndent answers for the stored theme (the ruler sets it on the page)
    expect(bookIndent({ paraMode: 'indent', indentDepth: '1.75em' })).toEqual({ mode: 'indent', depth: '1.75em' });

    const blockBook = para(await bookCss({ paraMode: 'block', indentDepth: '1.75em' }));
    const blockPage = page.find((r) => r.sels.includes(`${BLOCK}:not(.ms-poem) .ms-editor p`))!.decls;
    expect(blockPage).toEqual(blockBook);
    expect(blockBook).toEqual({ margin: '0 0 0.85em 0', 'text-indent': '0' });
  }, 60_000);

  it('bookIndent reads a stored theme as 1.0’s code does (ARRIVE, themeSafe, buildBookCss)', async () => {
    const cases: unknown[] = [
      undefined,
      {},
      { paraMode: 'indent', indentDepth: '1.75em' },
      { paraMode: 'indent', indentDepth: '0em' },
      { paraMode: 'indent', indentDepth: '3.25em' },
      { paraMode: 'indent', indentDepth: '24px' },
      { paraMode: 'indent', indentDepth: '1.2rem' },
      { paraMode: 'indent', indentDepth: '' },
      { paraMode: 'indent', indentDepth: '1em; } body { color: red' },
      { paraMode: 'indent', indentDepth: ['2em'] },
      { paraMode: 'indent' },
      { indentDepth: '2em' },
      { paraMode: 'block', indentDepth: '2em' },
      { paraMode: 'weird', indentDepth: '2em' },
      { paraMode: null, indentDepth: '2em' },
    ];
    for (const th of cases) {
      const css = await bookCss(th === undefined ? undefined : structuredClone(th));
      const p = rules(css).find((r) => r.sels.length === 1 && r.sels[0] === 'p' && 'text-indent' in r.decls)!.decls;
      const seen = p['text-indent'] === '0' && p.margin !== '0' ? { mode: 'block' } : { mode: 'indent', depth: p['text-indent'] };
      const mine = bookIndent(th);
      expect(mine.mode === 'block' ? { mode: 'block' } : mine, JSON.stringify(th)).toEqual(seen);
    }
    expect(bookIndent(undefined).depth).toBe(DEFAULT_DEPTH);
  }, 120_000);

  it('the ruler’s numbers: quarter-em steps from 0 to 4 em, written as em, shown with the unit apart', () => {
    expect([0, 0.1, 0.13, 1.6, 1.63, 3.9, 9, -1].map(snapEm)).toEqual([0, 0, 0.25, 1.5, 1.75, 4, 4, 0]);
    expect([0, 1.5, 1.75, 2, 0.25].map(emDepth)).toEqual(['0em', '1.5em', '1.75em', '2em', '0.25em']);
    expect(depthLabel('1.75em')).toBe('1.75 em');
    expect(depthLabel('24px')).toBe('24 px');
    expect(stepEm(1.5, 0.25)).toBe(1.75);
    expect(stepEm(1.3, 0.25)).toBe(1.5); // onto the grid first
    expect(stepEm(4, 0.25)).toBe(4);
    expect(stepEm(0, -0.25)).toBe(0);
    expect(stepEm(6, 0.25)).toBe(6); // a depth set elsewhere, above the range: a step up does nothing
    expect(stepEm(6, -0.25)).toBe(RULER_MAX_EM);
    const m = { font: 19, root: 16, column: 600 };
    expect(emOf('1.75em', m)).toBe(1.75);
    expect(emOf('38px', m)).toBe(2);
    expect(emOf('2', m)).toBe(0); // not a valid text-indent: nothing is drawn
  });

  it('a free value reaches the EPUB’s stylesheet (the server’s EPUB build, 1.0’s lifted code)', () => {
    const book = structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
    book.theme = { ...(book.theme as Rec), paraMode: 'indent', indentDepth: '1.75em' };
    const code = extractEpubSource(studioHtml()).code + '\n;globalThis.__css = (s) => buildBookCss(s);';
    const ctx = vm.createContext(
      { URL, Blob, TextEncoder, TextDecoder, setTimeout, clearTimeout, queueMicrotask, btoa, atob,
        document: { baseURI: 'https://studio.beuk.invalid/', getElementById: () => null }, toast: () => undefined, samplePicsRequire: async () => undefined },
      { name: 'beuk-epub', codeGeneration: { strings: false, wasm: false } },
    );
    vm.runInContext('var window = globalThis, self = globalThis;', ctx);
    new vm.Script(code).runInContext(ctx);
    const read = readBook(book);
    expect(read.status).toBe('ok');
    if (read.status !== 'ok') return;
    ctx.__beukStateJson = JSON.stringify(epubState(read.book, String(read.book.exportPlatform ?? 'generic')));
    vm.runInContext('globalThis.state = JSON.parse(globalThis.__beukStateJson); delete globalThis.__beukStateJson;', ctx);
    const api = ctx.__beukEpub as { setUiLang: (l: string) => void; arrive: (s: unknown) => unknown };
    api.setUiLang('en');
    api.arrive(ctx.state);
    const css = (ctx.__css as (s: string) => string)('');
    expect(css).toContain('p { margin: 0; text-indent: 1.75em; }');
  }, 60_000);
});

describe('Scrivenings: a chapter drawn without an editor', () => {
  it('has every paragraph rule of the page: none is said of #manuscript alone', () => {
    const page = RULER_CSS.split('#manuscript[data-para').length - 1;
    expect(page).toBeGreaterThan(10);
    expect(RULER_SRC.split(PAGES + '[data-para').length - 1).toBe(page);
  });
});
