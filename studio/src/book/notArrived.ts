import type { BookNotArrivedError } from './store';

/* Agora Part 0B, Task 7: what the writer is told when a copy of the book is refused because part of it has not arrived
   in this tab yet (store.ts BookNotArrivedError: a chapter's text from another tab, a held picture's bytes). Each
   missing piece is named as the writer knows it: a chapter by its title (side.untitled when it has none), a picture by
   its name (next.notArrivedPicture when it has none). */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type T = (key: any, p?: Record<string, unknown>) => string;

/** The missing pieces of a refusal, as one list for the `{what}` of next.notArrived / next.notArrivedStamp. */
export function notArrivedWhat(e: BookNotArrivedError, t: T): string {
  return [
    ...e.sections.map((s) => (s.title && s.title.trim()) || t('side.untitled')),
    ...e.pictures.map((p) => (p.name && p.name.trim()) || t('next.notArrivedPicture')),
  ].join(', ');
}

/** The refusal of an export as the writer reads it (the backup: nothing was exported). */
export const notArrivedText = (e: BookNotArrivedError, t: T): string => t('next.notArrived', { what: notArrivedWhat(e, t) });
