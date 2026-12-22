import { cloudFacts } from '../closure/index';
import { cloudIfLoaded } from '../cloud/cloud';

/* A call reads the shelf's copy of the book, and the shelf is saved a few seconds after the last key. A call made inside
   that pause would send the page as it was, with the caret counted on the page as it is: so what is unsaved is saved
   first. */

const WAIT_MS = 15_000;
const BEHIND = 'your latest words are not on your shelf yet, and a draft is made from the shelf’s copy — retry once the book is saved there';

/** Bring the shelf up to the page. Null when it is; otherwise what to tell the writer. */
export async function shelfFirst(signal?: AbortSignal): Promise<string | null> {
  const c = cloudIfLoaded();
  if (!c || !cloudFacts.user || !c.vars.cloudDirty) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<'late'>((r) => {
    timer = setTimeout(() => r('late'), WAIT_MS);
    signal?.addEventListener('abort', () => r('late'), { once: true });
  });
  const end = await Promise.race([Promise.resolve(c.api.cloudSaveNow()).then(() => 'ran' as const, () => 'late' as const), gaveUp]);
  clearTimeout(timer);
  // still dirty and "saving": saved, and typed into since. Dirty in any other state: it did not reach the shelf.
  return end === 'late' || (c.vars.cloudDirty && cloudFacts.syncStatus !== 'saving') ? BEHIND : null;
}
