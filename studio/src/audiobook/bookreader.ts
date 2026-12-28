/* Reading the book (reader.ts: who says each line) off the page's own thread: a long novel takes seconds. The script is
   kept on the device under a key made of the text and of this file's own built name, which changes with the reader's code:
   the same book read by the same reader is never read twice, and a better reader reads it again. */
import { hash } from './hash';
import { readScript } from './reader';
import { getScript, putScript } from './store';
import type { Known, Script, SectionIn } from './types';

export type ToReader = { book: string; sections: SectionIn[]; known: Known[]; /** false in development, where the file's name stays the same */ keep: boolean };
export type FromReader = { script: Script } | { error: string };

const ctx = self as unknown as { onmessage: ((e: MessageEvent<ToReader>) => void) | null; postMessage: (m: FromReader) => void; close: () => void; location: Location };
ctx.onmessage = async ({ data: m }) => {
  try {
    const of = hash(JSON.stringify([ctx.location.pathname, m.sections, m.known]));
    // the kept script is a convenience: storage that does not answer only means reading again
    const kept = m.keep ? await getScript(m.book).catch(() => undefined) : undefined;
    if (kept?.of === of) ctx.postMessage({ script: kept.script });
    else {
      const script = readScript(m.sections, m.known);
      ctx.postMessage({ script });
      if (m.keep) await putScript({ book: m.book, of, script }).catch(() => {});
    }
  } catch (e) {
    ctx.postMessage({ error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
  ctx.close();
};
