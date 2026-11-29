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
import { exportRun } from '../export/state';
import { cleanBookCss, cleanFlowFragment } from '../preview/safe';
import { loadPrint, printRun } from '../print/print';
import type { EbookBook, PrintBook, PrintPage, ViewerBook } from './viewer';

type Rec = Record<string, unknown>;
type Sec = { id?: string; title?: string; kind?: string; type?: string };
type ModelPage = { n: number; blank: boolean; section: Sec | null; chapter: Sec | null; col: number };
type Model = { g: { pageW: number; pageH: number; bleedPx?: number; trim?: { label?: string } }; pages: ModelPage[]; spreads: number };

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function printBook(): { book: PrintBook; trimLabel: string } | null {
  const built = printRun((pc) => {
    const model = pc.api.buildPrintViewModel() as Model;
    return { model, pc };
  });
  if (!built || !built.model.pages.length) return null;
  const { model, pc } = built;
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
  return { book: { pageW: g.pageW + bpx, pageH: g.pageH + 2 * bpx, pages, pageEl }, trimLabel: str(g.trim?.label) };
}

function ebookBook(): { book: EbookBook | null; title: string; author: string; cover: string | null } | null {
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
      if (!inBook.length) return { book: null, title, author, cover };
      const html = String(c.api.buildStandaloneHtml());
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const parts = [...doc.querySelectorAll('section.book-section')];
      const sections = parts.map((p, i) => {
        const s = inBook[i] ?? {};
        const h = p.querySelector('h1');
        return {
          id: str(s.id) || 'sec-' + i,
          title: (h?.textContent ?? '').replace(/\s+/g, ' ').trim() || str(s.title),
          kind: str(s.kind), type: str(s.type),
          body: cleanFlowFragment(p.innerHTML),
        };
      });
      const css = cleanBookCss(String(c.api.buildBookCss('.bv-ebflow')), '.bv-ebflow').css;
      const lang = str(meta.language) || 'en';
      return { book: { sections, css, lang }, title, author, cover };
    }) ?? null
  );
}

/** The open book, for the viewer; null when there is no book (the export session is not open), and print or
 *  e-book null when that half has nothing in it. */
export async function loadViewerBook(untitled: string): Promise<ViewerBook | null> {
  await loadPrint();
  const eb = ebookBook();
  if (!eb) return null;
  /* The pagination depends on the book's typefaces. 1.0's view builds at once and builds again when
     document.fonts.ready resolves; the viewer measures once to ask for the faces, waits for them, and only then builds
     the model it shows, so it never shows a count about to change. (Measured 2026-11-29, headless: in one session the
     viewer and the print seam give the same count, every time; across sessions 2.0's own count of the sample was 121,
     122 or 123, and 1.0's page 122. Why it varies between sessions is not known: not explained by this wait.) */
  printRun((pc) => pc.api.buildPrintViewModel());
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) await document.fonts.ready;
  const pr = printBook();
  return { title: eb.title || untitled, author: eb.author, trimLabel: pr ? pr.trimLabel : '', cover: eb.cover, print: pr ? pr.book : null, ebook: eb.book };
}
