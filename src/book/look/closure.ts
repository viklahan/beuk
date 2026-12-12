import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { clientDir } from '../../warmth/pages.js';
import { ARRIVE, SET_UI_LANG } from '../epub/closure.js';
import {
  type ClosureSource, extractStudioSource, reachableFrom, runStudioWorker, siblingWorkerUrl,
} from '../studio/closure.js';
import type { WorkerJob } from './worker.js';

export { type ClosureSource } from '../studio/closure.js';

/* BEUK:booklook — the book's look for a beta-reader share: each section in
   the studio's own e-book markup (sectionHtml, as the standalone page and
   the viewer set it) and the book's own stylesheet (buildBookCss) under
   the share page's scope class. Built on the server by the studio's OWN
   code, lifted out of client/index.html and run in a fenced node:vm worker
   (the EPUB build's mechanism, src/book/epub/closure.ts). One source: no
   studio function is copied into src/.

   The reachable set is computed at load (reachableFrom, the insights
   pattern); a studio rename that drops a root or a dependency fails loudly
   at load with the missing name. The book enters as the EPUB build enters
   it: JSON parsed inside the context, then the EPUB's own arrival step
   (ARRIVE, the lines of applyBookDoc the export code reads).

   Pictures come back as data: URIs (sectionHtml(s, true, true)); mapping
   them is the caller's job. Uploaded fonts are described (id, family,
   ext, weight), never embedded: the stylesheet is buildBookCss alone,
   which declares no @font-face, and the bytes stay out of the worker's
   answer (the share's job takes them from the doc it read, by id). The
   book's direction is not in the section markup (the standalone page puts
   it on <html>), so it comes back as `dir`, from the studio's own
   bookDirAttr. */

/** sectionHtml / buildBookCss / buildStandaloneHtml / inBook /
 *  usedUploadedFonts are what the api calls; the three normalizers are
 *  what the arrival (ARRIVE) runs on sections, fonts and cover recipe. */
export const LOOK_ROOTS: readonly string[] = [
  'sectionHtml', 'buildBookCss', 'buildStandaloneHtml', 'inBook', 'usedUploadedFonts', 'normalizeSection', 'normalizeCustomFont', 'normalizeCoverRecipe',
  // BEUK:sharecontents — the Contents page's targets, as the HTML export makes them
  'tocAnchors', 'tocHrefOf',
];
/** Supplied by the sandbox / not lifted: `state` (the writer's book). */
export const LOOK_SUPPLIED: readonly string[] = ['state'];

/** The share page's scope class for the book's look (`.rd-book` is the title's). */
export const LOOK_SCOPE = '.rd-booklook';

export function reachableDeclarations(studioHtml: string, roots: readonly string[] = LOOK_ROOTS, stop: readonly string[] = LOOK_SUPPLIED): string[] {
  return reachableFrom(studioHtml, roots, stop);
}

/** The api the worker calls. build() returns JSON text, so nothing of the
 *  studio realm's object graph crosses the boundary. */
const API = `\n;globalThis.__beukLook = { setUiLang: ${SET_UI_LANG}, arrive: ${ARRIVE}, build: (withStandalone) => {
  /* BEUK:sharecontents — the Contents page links its entries as the HTML export does (#sec-…), and each section
     names its own target (anchor, "" for one the Contents page does not list): the share points the entries at its
     own pages (src/shares/look.ts prepareLook). */
  const anchors = tocAnchors();
  const tocHref = tocHrefOf(anchors);
  const sections = state.sections.filter(inBook).map((s) => ({ id: String(s.id), type: String(s.type), kind: String(s.kind), title: String(s.title == null ? "" : s.title), anchor: anchors && anchors.has(s) ? String(anchors.get(s)) : "", html: sectionHtml(s, true, true, s.type === "toc" && tocHref ? { tocHref: tocHref } : undefined) }));
  const out = { sections: sections, css: buildBookCss(${JSON.stringify(LOOK_SCOPE)}), uploadedFonts: usedUploadedFonts().map((f) => ({ id: String(f.id), family: String(f.family), ext: String(f.ext), weight: f.weight == null ? "normal" : String(f.weight) })), dir: bookDirAttr(state.meta && state.meta.language) ? "rtl" : "ltr" };
  if (withStandalone) out.standalone = buildStandaloneHtml();
  return JSON.stringify(out);
} };\n`;

export function extractLookSource(studioHtml: string, names: readonly string[] = reachableDeclarations(studioHtml)): ClosureSource {
  return extractStudioSource(studioHtml, names, { listRef: 'src/book/look/closure.ts reachableDeclarations', api: API, stringTables: true });
}

/** One uploaded font as the engine names it: its id in the book's `fonts`, never its bytes. */
export type RawLookFont = { id: string; family: string; ext: string; weight: string };
export type RawLook = {
  /** anchor: the section's target on the book's Contents page ("sec-…"), "" when the Contents page does not list it
   *  or the book has none; absent from a worker older than BEUK:sharecontents. */
  sections: Array<{ id: string; type: string; kind: string; title: string; html: string; anchor?: string }>;
  css: string;
  /** The uploaded fonts the book wears (the studio's usedUploadedFonts), without their bytes. */
  uploadedFonts: RawLookFont[];
  /** The book's direction, as the standalone page sets it on <html> (the studio's bookDirAttr of meta.language). */
  dir: 'ltr' | 'rtl';
  standalone?: string;
  notes: string[];
};
export type LookOptions = { lang: string; timeoutMs?: number; heapMb?: number; withStandalone?: boolean };
export type LookSandbox = {
  source: ClosureSource;
  /** The book's sections in its own look, its scoped stylesheet, and the uploaded fonts it wears. */
  build(state: Record<string, unknown>, opts: LookOptions): Promise<RawLook>;
};

/** A look that was not built: timed out, ran out of heap, or threw. */
export class LookBuildError extends Error {
  constructor(message: string, readonly reason: 'timeout' | 'memory' | 'failed') {
    super(message);
  }
}

const DEFAULT_TIMEOUT_MS = 60_000;
/** Heap cap of one look worker, MB, as the EPUB worker's. */
export const DEFAULT_LOOK_WORKER_HEAP_MB = 512;

function runWorker(job: WorkerJob, timeoutMs: number, heapMb: number): Promise<unknown> {
  return runStudioWorker(siblingWorkerUrl(import.meta.url), job, {
    timeoutMs, heapMb, noun: 'book look', error: (message, reason) => new LookBuildError(message, reason),
  });
}

const cache = new Map<string, LookSandbox>();

/** The studio's look code, lifted from `studioHtml` once (cached by the
 *  file's sha256) and run per book in a fresh worker and vm context. */
export function loadLookClosure(studioHtml: string, dir: string): LookSandbox {
  const key = createHash('sha256').update(studioHtml).update('\0' + dir).digest('hex');
  const hit = cache.get(key);
  if (hit) return hit;
  const source = extractLookSource(studioHtml);
  const sb: LookSandbox = {
    source,
    build: async (state, opts) => {
      const out = (await runWorker(
        { mode: 'look', code: source.code, clientDir: path.resolve(dir), stateJson: JSON.stringify(state), lang: opts.lang, withStandalone: opts.withStandalone === true },
        opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        opts.heapMb ?? DEFAULT_LOOK_WORKER_HEAP_MB,
      )) as { json: string; notes: string[] };
      return { ...(JSON.parse(out.json) as Omit<RawLook, 'notes'>), notes: out.notes };
    },
  };
  cache.set(key, sb);
  return sb;
}

let studio: { html: string; dir: string } | null = null;
/** The studio file is read once; its look code is lifted once per file
 *  (loadLookClosure caches by hash), as studioEpub. A missing studio file
 *  is a failed build that names it. */
export function studioLook(dir: string = clientDir()): LookSandbox {
  if (!studio || studio.dir !== dir) {
    if (!existsSync(path.join(dir, 'index.html'))) {
      throw new LookBuildError("the studio file client/index.html is missing on this server, so the book's look cannot be built", 'failed');
    }
    studio = { html: readFileSync(path.join(dir, 'index.html'), 'utf8'), dir };
  }
  return loadLookClosure(studio.html, dir);
}
