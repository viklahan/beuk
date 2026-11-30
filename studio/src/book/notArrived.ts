import type * as Y from 'yjs';
import { arrivalGaps, type ArrivalGaps, type BookNotArrivedError } from './store';

/* Agora Part 0B, Task 7: what the writer is told while part of the book has not arrived in this tab yet (store.ts
   arrivalGaps / BookNotArrivedError: a chapter's text from another tab, a held picture's bytes). Each missing piece is
   named as the writer knows it: a chapter by its title (side.untitled when it has none), a picture by its name
   (next.notArrivedPicture when it has none).

   Ruling R35: a read for DISPLAY never throws (the chapter is shown pending, with next.arriving / next.arrivingShort; a
   count says it is partial, next.partial); a copy that LEAVES the tab waits or refuses with next.notArrived; a writer
   action that changes several chapters is refused (next.notArrivedWait) while anything is missing. */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type T = (key: any, p?: Record<string, unknown>) => string;

/** The missing pieces, as one list for a `{what}`. */
export function gapsWhat(g: Pick<ArrivalGaps, 'sections' | 'pictures'>, t: T): string {
  return [
    ...g.sections.map((s) => (s.title && s.title.trim()) || t('side.untitled')),
    ...g.pictures.map((p) => (p.name && p.name.trim()) || t('next.notArrivedPicture')),
  ].join(', ');
}

/** The missing pieces of a refusal, as one list for the `{what}` of next.notArrived / next.notArrivedStamp. */
export const notArrivedWhat = (e: BookNotArrivedError, t: T): string => gapsWhat(e, t);

/** The refusal of an export as the writer reads it (the backup: nothing was exported). */
export const notArrivedText = (e: BookNotArrivedError, t: T): string => t('next.notArrived', { what: notArrivedWhat(e, t) });

/** What has not arrived in this tab (chapters' texts only: what a reader of the whole book waits for), as a `{what}`;
 *  null when everything is here. */
export function arrivingWhat(spine: Y.Doc | null, t: T): string | null {
  if (!spine) return null;
  const g = arrivalGaps(spine);
  return g && g.sections.length ? gapsWhat({ sections: g.sections, pictures: [] }, t) : null;
}

/** A writer action that changes several chapters (structure and chapter operations, Use on every chapter, autoformat)
 *  asks this first: null to go on; else the reason it is refused now (next.notArrivedWait), to say and to show. */
export function arrivingRefusal(spine: Y.Doc | null, t: T): string | null {
  const what = arrivingWhat(spine, t);
  return what === null ? null : t('next.notArrivedWait', { what });
}
