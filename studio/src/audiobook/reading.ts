import type { FromReader, ToReader } from './bookreader';
import type { Known, Script, SectionIn } from './types';

/** The page's side of bookreader.ts: a worker for one reading, gone when it is done. A worker that does not start, or
 *  stops, is an error here: the book is never read on the page instead, which would freeze it. */
export function readBook(book: string, sections: SectionIn[], known: Known[]): Promise<Script> {
  return new Promise((ok, no) => {
    const w = new Worker(new URL('./bookreader.ts', import.meta.url), { type: 'module' });
    const fail = (why: string): void => {
      w.terminate();
      no(new Error(why));
    };
    w.onmessage = ({ data }: MessageEvent<FromReader>) => ('script' in data ? ok(data.script) : fail(data.error));
    w.onerror = (e) => fail(e.message || 'the reader did not start');
    w.onmessageerror = () => fail('the reader’s answer did not arrive');
    w.postMessage({ book, sections, known, keep: import.meta.env.PROD } satisfies ToReader);
  });
}
