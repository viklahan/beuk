/* The desk's PDF (tools/blogeditor.spec 6, slice 3). Chromium, through playwright-core (PLAYWRIGHT_CORE, with CHROMIUM
   for the executable, the seams beuk_editor.py and the page self-checks read), prints the preview page with page.pdf,
   on A4 or US Letter. blog.css has no print rules, so the options come from a stylesheet of the desk's own, added to
   the printed copy only. The PDF is for our own checking: it goes to the browser that asked for it and is kept
   nowhere, never published and never committed. */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface PdfOptions {
  paper: 'a4' | 'letter';
  pictures: boolean;
  /** The sources as the full list (their details open) or as one line (shut). */
  sources: 'full' | 'line';
  /** The "How this was made" line, with its stamp. */
  made: boolean;
  /** Page numbers, in Chromium's footer. */
  numbers: boolean;
}

/** The options as the preview's form sends them: a box left unticked is not sent, and so is off. */
export function pdfOptions(f: URLSearchParams): PdfOptions {
  return {
    paper: f.get('paper') === 'letter' ? 'letter' : 'a4',
    pictures: f.has('pictures'),
    sources: f.get('sources') === 'line' ? 'line' : 'full',
    made: f.has('made'),
    numbers: f.has('numbers'),
  };
}

/** The desk's own print stylesheet. The article prints, not the site around it (its bar, the breadcrumbs, the older
 *  and newer links, the footer); a picture, a pull quote or a table is not cut across two pages. */
export function printCss(o: PdfOptions): string {
  return [
    '.topbar,.crumbs,.post-more,footer{display:none !important}',
    'figure,.pull,table{break-inside:avoid}',
    'h2,h3{break-after:avoid}',
    o.pictures ? '' : '.post-pic,figure.pic{display:none !important}',
    o.made ? '' : '.post-made{display:none !important}',
  ].filter(Boolean).join('\n');
}

/** What page.pdf is given: the paper, the page's own colours, and page numbers in the footer when asked. */
export function pdfArgs(o: PdfOptions): {
  format: 'A4' | 'Letter';
  printBackground: boolean;
  displayHeaderFooter: boolean;
  headerTemplate?: string;
  footerTemplate?: string;
  margin: { top: string; bottom: string; left: string; right: string };
} {
  return {
    format: o.paper === 'letter' ? 'Letter' : 'A4',
    printBackground: true,
    displayHeaderFooter: o.numbers,
    ...(o.numbers ? {
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font:9px sans-serif;color:#6b6b6b"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    } : {}),
    margin: { top: '16mm', bottom: o.numbers ? '18mm' : '16mm', left: '14mm', right: '14mm' },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pw = any;

/** playwright-core, from PLAYWRIGHT_CORE (else by name); null when there is none. */
export async function playwright(): Promise<Pw | null> {
  try {
    const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
    return pw.chromium ? pw : pw.default;
  } catch {
    return null;
  }
}

/** The loaded page made ready to print: the desk's stylesheet added, the sources open or shut, every picture loaded
 *  (on screen they load lazily, as they come into view, which a print never does), the fonts ready. */
export async function prepare(page: Pw, o: PdfOptions): Promise<void> {
  await page.addStyleTag({ content: printCss(o) });
  await page.evaluate(async (full: boolean) => {
    for (const d of Array.from(document.querySelectorAll('details.src-all'))) (d as HTMLDetailsElement).open = full;
    const imgs = Array.from(document.images);
    for (const i of imgs) i.loading = 'eager';
    await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => {
      i.addEventListener('load', r, { once: true });
      i.addEventListener('error', r, { once: true });
    }))));
    await document.fonts.ready;
  }, o.sources === 'full');
}

const NO_PLAYWRIGHT = 'The PDF is printed by Chromium through playwright-core, which the desk cannot find. Start the desk with PLAYWRIGHT_CORE set to the playwright-core package folder (and CHROMIUM to a Chromium, if it has none of its own).';

/** The page at url, printed. */
export async function printPdf(url: string, o: PdfOptions): Promise<{ pdf: Buffer } | { refused: string }> {
  const pw = await playwright();
  if (!pw) return { refused: NO_PLAYWRIGHT };
  let browser: Pw;
  try {
    browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  } catch (e) {
    return { refused: `Chromium did not start: ${(e as Error).message.split('\n')[0]}` };
  }
  try {
    // the desk's pages run no script of their own; the printed copy's stylesheet is the desk's, added here
    const ctx = await browser.newContext({ bypassCSP: true });
    const page = await ctx.newPage();
    const r = await page.goto(url, { waitUntil: 'load' });
    if (!r || !r.ok()) return { refused: `The page to print did not open (${r ? r.status() : 'no answer'}).` };
    await prepare(page, o);
    return { pdf: await page.pdf(pdfArgs(o)) };
  } finally {
    await browser.close();
  }
}
