/* The article's front matter, as the editor's inspector changes it: one value at a time, a new key in the importer's
   order (tools/blog/import_post.py writes them in this order; rule n checks it), and a line the desk does not read
   kept where it stands. A browser module: the rules (server side) take the order from here. */
import type { FrontLine } from '../article.js';

export const FRONT_ORDER = ['title', 'category', 'date', 'standfirst', 'readMinutes', 'made', 'stampCaption', 'thumbnail',
  'thumbnailWidth', 'thumbnailHeight', 'thumbnailAlt', 'thumbnailCaption', 'importedFrom'];

export function getFront(front: FrontLine[], key: string): string {
  return front.find((l) => l.key === key && l.raw === undefined)?.value ?? '';
}

/** The front matter with one value set. A key it does not have yet goes in the importer's place for it; an empty
 *  value for a missing key adds no line. The list given is not changed. */
export function setFront(front: FrontLine[], key: string, value: string): FrontLine[] {
  const at = front.findIndex((l) => l.key === key && l.raw === undefined);
  if (at >= 0) return front.map((l, i) => (i === at ? { key, value } : l));
  if (value === '') return front;
  const rank = FRONT_ORDER.indexOf(key);
  // after the last line whose key the importer writes before this one
  let after = -1;
  front.forEach((l, i) => {
    const r = FRONT_ORDER.indexOf(l.key);
    if (l.raw === undefined && r >= 0 && r < rank) after = i;
  });
  return [...front.slice(0, after + 1), { key, value }, ...front.slice(after + 1)];
}
