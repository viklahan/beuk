/*
 * What the book viewer shows, built in the export session (src/export/state.ts) from 1.0's own code, as every export
 * is: nothing here typesets or paginates.
 * - Print: 1.0's Print Interior View model (buildPrintViewModel) and its live pages (pivPageEl), built one page at a
 *   time as the viewer needs them, with the view's guides off for the call only (1.0's own toggle is put back).
 * - E-book: the sections of 1.0's standalone page (buildStandaloneHtml: one section.book-section per section in the
 *   book, in the book's order), parsed inert and each passed through the preview's flow cleaner; the book's stylesheet
 *   is 1.0's buildBookCss for the viewer's scope, through the preview's CSS check.
 * Reading writes nothing: the export session writes only a setting a call changed, and these calls change none.
 */
import { exportRefused, exportRun, sayExportRefused } from '../export/state';
import { cleanBookCss, cleanFlowFragment, picturesAside } from '../preview/safe';
import { loadPrint, printRun } from '../print/print';
import type { EbookBook, PrintBook, PrintPage, ViewerBook } from './viewer';

type Rec = Record<string, unknown>;
type Sec = { id?: string; title?: string; kind?: string; type?: string };
type ModelPage = { n: number; blank: boolean; section: Sec | null; chapter: Sec | null; col: number };
type Model = { g: { pageW: number; pageH: number; bleedPx?: number; trim?: { label?: string } }; pages: ModelPage[]; spreads: number };

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** `fn`, its time in the page's performance timeline as bv:<name> (the long-book measurements read them). */
function timed<T>(name: string, fn: () => T): T {
  const t0 = performance.now();
  try {
    return fn();
  } finally {
    try {
      performance.measure('bv:' + name, { start: t0, end: performance.now() });
    } catch {
      /* no timeline */
    }
  }
}

function printBook(): { book: PrintBook; trimLabel: string } | null {
  const built = printRun((pc) => {
    const model = timed('printModel', () => pc.api.buildPrintViewModel() as Model);
    // BEUK:typeset: the pages are the PDF's, or the viewer says where they may not be
    const said = pc.api.typesetSay(model) as { state: string; text: string };
    return { model, pc, note: said.state === 'same' || said.state === 'off' ? undefined : said.text };
  });
  if (!built || !built.model.pages.length) return null;
  const { model, pc, note } = built;
  const g = model.g, bpx = g.bleedPx || 0;
  const pages: PrintPage[] = model.pages.map((p) => ({
    n: p.n, blank: !!p.blank, sectionId: p.section ? str(p.section.id) || 'sec-' + model.pages.indexOf(p) : '',
    title: p.section ? str(p.section.title) : '', chapter: p.chapter ? str(p.chapter.title) : '',
    kind: p.section ? str(p.section.kind) : '', type: p.section ? str(p.section.type) : '',
  }));
  const piv = pc.api.piv as unknown as { guides: boolean };
  const pageEl = (i: number, side: 'left' | 'right'): HTMLElement => {
    const out = printRun((c) => {
      const keep = piv.guides;
      piv.guides = false;
      try {
        return c.api.pivPageEl(model.pages[i], side, model) as HTMLElement;
      } finally {
        piv.guides = keep;
      }
    });
    if (!out) throw new Error('the print pages are not available');
    return out;
  };
  return { book: { pageW: g.pageW + bpx, pageH: g.pageH + 2 * bpx, pages, pageEl, note }, trimLabel: str(g.trim?.label) };
}

/** The book's title, author and cover, and (with `withSections`) the e-book's sections; `has`: the book has a section in it. */
function ebookBook(withSections: boolean): { book: EbookBook | null; has: boolean; title: string; author: string; cover: string | null } | null {
  return (
    exportRun((c) => {
      const st = c.getState() as unknown as Rec & { sections?: Rec[]; meta?: Rec; cover?: unknown };
      const inBook = (st.sections ?? []).filter((s) => c.api.inBook(s)) as Sec[];
      const meta = (st.meta ?? {}) as Rec;
      const title = str(meta.title), author = str(meta.author);
      // 1.0's state.cover is { mediaType, data: base64 }: its address as 1.0's picDataSrc makes it (the same checks)
      const cv = st.cover as { data?: unknown; mediaType?: unknown } | null | undefined;
      const mt = str(cv?.mediaType), d = str(cv?.data);
      const cover = d && /^[\w.+-]+\/[\w.+-]+$/.test(mt) && /^[A-Za-z0-9+/=\s]*$/.test(d) ? 'data:' + mt + ';base64,' + d : null;
      if (!inBook.length || !withSections) return { book: null, has: inBook.length > 0, title, author, cover };
      const html = timed('standalone', () => String(c.api.buildStandaloneHtml()));
      // the pictures' bytes held aside while the page is parsed and cleaned, and put back in the cleaned sections
      const aside = picturesAside(html);
      const doc = timed('parse', () => new DOMParser().parseFromString(aside.lean, 'text/html'));
      const parts = [...doc.querySelectorAll('section.book-section')];
      const sections = timed('clean', () => parts.map((p, i) => {
        const s = inBook[i] ?? {};
        const h = p.querySelector('h1');
        return {
          id: str(s.id) || 'sec-' + i,
          title: (h?.textContent ?? '').replace(/\s+/g, ' ').trim() || str(s.title),
          kind: str(s.kind), type: str(s.type),
          body: (() => {
            const fr = cleanFlowFragment(p.innerHTML);
            aside.restoreTree(fr);
            return fr;
          })(),
        };
      }));
      const css = cleanBookCss(String(c.api.buildBookCss('.bv-ebflow')), '.bv-ebflow').css;
      const lang = str(meta.language) || 'en';
      // the book's direction, as the standalone page sets it on its <html> (1.0's bookDirAttr): it goes on each section
      const dir: 'ltr' | 'rtl' = (doc.documentElement.getAttribute('dir') || '').trim().toLowerCase() === 'rtl' ? 'rtl' : 'ltr';
      return { book: { sections, css, lang, dir }, has: true, title, author, cover };
    }) ?? null
  );
}

/** The book's typefaces as print sets them (1.0's fontStack of its body, head and label faces; the book stylesheet
 *  1.0's view uses is put in place first, so uploaded faces are declared), each loaded in roman, italic and bold. */
export async function loadBookFaces(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts || typeof document.fonts.load !== 'function') return;
  const stacks =
    printRun((pc) => {
      pc.api.pivEnsureStyle();
      const th = ((pc.getState() as Rec | null)?.theme ?? {}) as Rec;
      const stack = (f: unknown) => (f ? String(pc.api.fontStack(f)) : '');
      return [stack(th.bodyFont), stack(th.headFont), stack(pc.api.labelFaceOf(th))];
    }) ?? [];
  const specs: string[] = [];
  for (const f of new Set(stacks.filter(Boolean))) for (const style of ['', 'italic ', 'bold ', 'italic bold ']) specs.push(style + '10pt ' + f);
  await Promise.all(specs.map((s) => document.fonts.load(s).catch(() => undefined)));
}

/** The open book, for the viewer; null when there is no book (the export session is not open), and print or
 *  e-book null when that half has nothing in it. */
export async function loadViewerBook(untitled: string, mode: 'print' | 'ebook' = 'print'): Promise<ViewerBook | null> {
  await loadPrint();
  /* the e-book's sections only when the viewer opens on them; otherwise the first switch builds them (ebookLater):
     measured 2026-11-29 on a 376-page book with pictures, they cost about 0.7 s at open */
  const eb = ebookBook(mode === 'ebook');
  if (!eb) return null;
  /* The model is built once (review I4), and only after the book's typefaces have loaded (re-review N1): nothing else on
     the export screen may have asked for them, and a model measured on fallback metrics breaks its pages elsewhere than
     the PDF does. So the faces are asked for here (body, heads and the label face, roman, italic and bold, as the PDF's
     own path loads its label face first, print.ts printSeam.html), then fonts.ready is awaited. */
  await loadBookFaces();
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) await document.fonts.ready;
  /* An across chapter (its plate and opening as one picture over the gutter) flows with its baked halves, or, until they
     are baked, as print's fallback: the two can break pages differently. 1.0's view bakes them and builds again when they
     land; the viewer builds once, so it bakes first (an e-book opening starts the bake for a later switch to print). */
  const bake = Promise.resolve(printRun((pc) => pc.api.pivBakeAcross() as Promise<unknown>)).catch(() => undefined);
  if (mode === 'print') await bake;
  /* BEUK:typeset: the viewer's pages are drawn from one model, built once, so the engine sets the book first (what the
     print view or the hardcover already set is there at once) */
  const setPages = () => Promise.resolve(printRun((pc) => pc.api.typesetFill() as Promise<unknown>)).catch(() => undefined);
  if (mode === 'print') await setPages();
  /* the print model likewise: only when the viewer opens on print; an e-book opening builds it on the first switch */
  const pr = mode === 'print' ? printBook() : null;
  /* Agora 0B: a half built later is null when the export refuses (a chapter on its way in this tab): the reason is said,
     and the viewer asks again at the next switch */
  const said = <T,>(v: T | null): T | null => {
    if (v === null && exportRefused()) sayExportRefused();
    return v;
  };
  const later = !eb.book && eb.has ? () => said(ebookBook(true)?.book ?? null) : undefined;
  /* an e-book opening: the switch to print waits for the bake it started (and the faces) before the one model is built,
     or the model would be print's fallback for an across chapter, never built again (re-review 2) */
  const printLater = mode === 'print' || !eb.has ? undefined : async () => {
    await bake;
    await loadBookFaces();
    await setPages();
    return said(printBook());
  };
  return { title: eb.title || untitled, author: eb.author, trimLabel: pr ? pr.trimLabel : '', cover: eb.cover, print: pr ? pr.book : null, ebook: eb.book, ebookLater: later, printLater };
}
