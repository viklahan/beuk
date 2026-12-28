// The page numbers of the Contents page (BEUK:tocnumbers).
//
// Where a section starts is known only when the book is laid out, and
// Chromium cannot write it by itself (target-counter prints nothing;
// measured on Chromium 159). So the studio leaves an empty slot after each
// entry's dots, naming the section it lists, and the renderer writes the
// number in. The number is the one the page counts, counter(page): the
// first page of the file is 1 and blank pages count, whether or not the
// page prints its number.
//
// The slot's room is the same whatever stands in it (the studio's
// printContentsCss leaves it with four figures' worth), so a book can be
// measured with the slots blank but open, and nothing moves when they are
// filled. An empty slot takes no room at all: the entry then prints as it
// did before there were numbers.
//
// A number is printed only when the file it stands in, read back, starts
// every section listed where the number says. If it does not, or there is
// no time to print again, the page keeps its dots and the answer says so
// (x-beuk-contents). Plain data in, data out, as in spreads.mjs.

const SLOT = /(<span class="toc-no" data-for="(ps-\d+)">)[^<]*(<\/span>)/g;

/** The sections the Contents page lists with room for a number, in order. */
export const listed = (html) => [...html.matchAll(SLOT)].map((m) => m[2]);

/** The document with its slots blank but open, as it is measured. */
export const openSlots = (html) => html.replace(SLOT, '$1\u00a0$3');

/** The document with the numbers in: `starts` says the 0-based page every
 *  section starts on. Without it, or with a section it does not know,
 *  every slot is empty. */
export function withNumbers(html, starts) {
  const known = !!starts && listed(html).every((id) => starts.has(id));
  return html.replace(SLOT, (_, open, id, close) => open + (known ? starts.get(id) + 1 : '') + close);
}

/** True when every section listed starts on the page `said` gives it. */
export const holds = (ids, said, starts) => !!said && !!starts && ids.every((id) => starts.has(id) && said.get(id) === starts.get(id));

/** The sections the document itself links to: their names stay in the file. */
export const linkedTo = (html) => new Set([...html.matchAll(/ href="#(ps-\d+)"/g)].map((m) => m[1]));

/** The x-beuk-contents header: "entries=28; numbered=28", or
 *  "entries=28; numbered=0; reason=time". */
export const contentsHeader = ({ entries, numbered, reason }) => 'entries=' + entries + '; numbered=' + numbered + (numbered ? '' : '; reason=' + String(reason || 'none').replace(/[^\w-]/g, ''));
