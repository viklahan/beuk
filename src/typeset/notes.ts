/* How the notes at the foot of a page share the room there. The same rule the renderer has always used
   (deploy/renderer/footnotes.mjs assignNotes), one page at a time, so the page breaker can ask it while it is still
   choosing where the page ends; tests/typeset-core.test.ts holds the two to the same answer. Pure. */

export interface NoteRoom {
  /** Each note's height, in px. */
  heights: number[];
  /** The note's line height, the zone of the rule above the notes, and the most the notes may take of a page. */
  line: number; sep: number; cap: number;
}

export interface Fragment { note: number; from: number; to: number; h: number; whole: boolean }
export interface PageNotes {
  frags: Fragment[];
  /** The depth the notes take from the page, their rule included. */
  area: number;
  /** A note called for on this page could not begin on it. */
  displaced: boolean;
  continued: boolean;
  /** What runs on to the next page: a note and the first of its lines still to set. */
  carry: Array<{ note: number; from: number }>;
}

export function pageNotes(carry: Array<{ note: number; from: number }>, own: number[], r: NoteRoom): PageNotes {
  const capLines = Math.max(2, Math.floor((r.cap - r.sep) / r.line));
  const linesOf = (n: number) => Math.max(1, Math.round(r.heights[n] / r.line));
  const onGrid = (n: number) => Math.abs(r.heights[n] - linesOf(n) * r.line) < r.line * 0.3;
  const carryLeft = carry.reduce((k, c) => k + linesOf(c.note) - c.from, 0);
  const ownLines = own.reduce((k, n) => k + linesOf(n), 0);
  const carryCap = own.length ? Math.max(Math.min(2, carryLeft), capLines - ownLines) : capLines;
  const frags: Fragment[] = [];
  const next: Array<{ note: number; from: number }> = [];
  let used = 0, depth = 0, displaced = false;
  const place = (note: number, from: number, room: number, isOwn: boolean) => {
    const lines = linesOf(note), left = lines - from;
    if (left <= room) {
      const h = from === 0 ? r.heights[note] : left * r.line;
      frags.push({ note, from, to: lines, h, whole: from === 0 });
      used += left; depth += h;
    } else if (room >= Math.min(2, left) && onGrid(note)) {
      frags.push({ note, from, to: from + room, h: room * r.line, whole: false });
      used += room; depth += room * r.line;
      next.push({ note, from: from + room });
    } else {
      next.push({ note, from });
      if (isOwn && from === 0) displaced = true;
    }
  };
  let carryUsed = 0;
  for (const c of carry) {
    const before = used;
    const room = Math.min(capLines - used, carryCap - carryUsed);
    if (room <= 0) { next.push(c); continue; }
    place(c.note, c.from, room, false);
    carryUsed += used - before;
  }
  let blocked = false;
  for (const n of own) {
    if (blocked) { next.push({ note: n, from: 0 }); displaced = true; continue; }
    const had = next.length;
    place(n, 0, capLines - used, true);
    if (next.length > had && next[next.length - 1].from === 0) blocked = true;
  }
  return { frags, area: frags.length ? depth + r.sep : 0, displaced, continued: frags.length > 0 && frags[0].from > 0, carry: next };
}
