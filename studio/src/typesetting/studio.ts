/* 2.0's side of the typesetting engine beside the studio (client/index.html BEUK:typeset; host.ts, frame.ts): one frame
   and one page count for the whole studio, whichever part of it shows pages. 1.0's code asks for them by its own names
   (typesetHost, typesetSafe; printCounts is counts.ts, typesetCountSoon print.ts: scripts/extract-closure.mjs).

   The host is loaded by a script tag, as 1.0's page loads it: the file `npm run typeset` writes, so that the engine is
   one file for both studios and is not a part of the bundle of a studio that shows no pages. */
import { cleanPrintDoc } from '../print/safe';

export type Host = { drawn: (css: string) => string };
type Lib = { createHost: (env: { document: Document; window: Window; assets: string }) => Host };
const ASSETS = '/assets/typeset/';

let loading: Promise<Host | null> | null = null;
/** 1.0's typesetHost: the frame's keeper; null when this browser cannot have it (asked again the next time). */
export function typesetHost(): Promise<Host | null> {
  if (typeof window.FontFace !== 'function' || !document.fonts) return Promise.resolve(null); // no way to give the frame its faces
  loading ??= new Promise<void>((yes, no) => {
    const el = document.createElement('script');
    el.src = ASSETS + 'host.js';
    el.onload = () => yes();
    el.onerror = () => no(new Error('host'));
    setTimeout(() => no(new Error('time')), 20_000); // (who shows pages waits for this answer)
    document.head.appendChild(el);
  })
    .then(() => (window as unknown as { beukTypesetHost: Lib }).beukTypesetHost.createHost({ document, window, assets: ASSETS }))
    .catch(() => {
      loading = null;
      return null;
    });
  return loading;
}

/** 1.0's typesetSafe: a section as the frame set it, and its stylesheet, held to what the print document is held to
 *  (constraint 59: cleanPrintDoc). An honest section is handed on as it is. */
export function typesetSafe(set: { html: string; css: string }): { html: string; css: string } {
  const doc = '<!DOCTYPE html>\n<html><head><style>' + set.css + '</style></head><body>' + set.html + '</body></html>';
  const clean = cleanPrintDoc(doc);
  if (clean === doc) return set;
  const d = new DOMParser().parseFromString(clean, 'text/html');
  return { html: d.body.innerHTML, css: Array.from(d.querySelectorAll('head > style'), (s) => s.textContent ?? '').join('\n') };
}
