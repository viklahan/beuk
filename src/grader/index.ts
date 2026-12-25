/** The typesetting grader: a measuring core over positioned letters, with a reader for pdf.js. No DOM, no dependencies;
 *  the same files run in Node (tools/typeset-grade.mjs) and in a visitor's browser (/grade). docs/typeset-grader.md. */
import { gradeBook } from './grade.js';
import { measureBook } from './measure.js';
import { FontTable, readPdfjsPage, type PdfjsOps, type PdfjsPage } from './pdfjs.js';
import { pageRows } from './rows.js';
import type { Graded, PageRows } from './types.js';

export * from './types.js';
export { gradeBook, letterFor } from './grade.js';
export { measureBook } from './measure.js';
export { pageRows } from './rows.js';

export interface PdfjsDocument {
  numPages: number;
  getPage(n: number): Promise<PdfjsPage>;
}

/** Reads every page of an open pdf.js document and grades the book. `onPage` runs after each page (progress, and a
 *  chance for a browser to draw). */
export async function gradePdfjs(doc: PdfjsDocument, OPS: PdfjsOps, onPage?: (done: number, of: number) => void | Promise<void>, onLine?: Parameters<typeof measureBook>[1]): Promise<Graded> {
  const fonts = new FontTable();
  const pages: PageRows[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    pages.push(pageRows(await readPdfjsPage(page, OPS, fonts)));
    page.cleanup();
    await onPage?.(n, doc.numPages);
  }
  const r = measureBook({ pages, fonts: fonts.facts }, onLine);
  return r.ok ? gradeBook(r) : r;
}
