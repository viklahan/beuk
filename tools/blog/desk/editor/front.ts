/* The article's front matter, as the editor's inspector changes it: one value at a time, a new key in the importer's
   order (tools/blog/import_post.py writes them in this order; rule n checks it; bodyFont and headingFont, which only
   the desk writes, stand before importedFrom), and a line the desk does not read
   kept where it stands. A browser module: the rules (server side) take the order from here. */
import type { FrontLine } from '../article.js';

export const FRONT_ORDER = ['title', 'category', 'date', 'standfirst', 'readMinutes', 'made', 'stampCaption', 'thumbnail',
  'thumbnailWidth', 'thumbnailHeight', 'thumbnailAlt', 'thumbnailCaption', 'bodyFont', 'headingFont', 'importedFrom'];

/** An article's own faces (V, 2026-12-12): the families the blog serves, as src/blog/fonts.ts POST_FONTS has them
 *  (a test holds the two equal): the name, the sheet that declares it, the generic that ends its stack. */
export const POST_FONTS: [name: string, sheet: 'site' | 'fonts' | 'display' | 'scripts', generic: string][] = [
  ['Karla', 'site', 'sans-serif'],
  ['IBM Plex Mono', 'site', 'monospace'],
  ['Alegreya', 'fonts', 'serif'],
  ['Cinzel', 'fonts', 'serif'],
  ['Cormorant Garamond', 'fonts', 'serif'],
  ['Crimson Pro', 'fonts', 'serif'],
  ['EB Garamond', 'fonts', 'serif'],
  ['Gentium Book Plus', 'fonts', 'serif'],
  ['Inter', 'fonts', 'sans-serif'],
  ['Libre Baskerville', 'fonts', 'serif'],
  ['Libre Caslon Text', 'fonts', 'serif'],
  ['Lora', 'fonts', 'serif'],
  ['Merriweather', 'fonts', 'serif'],
  ['Montserrat', 'fonts', 'sans-serif'],
  ['Newsreader', 'fonts', 'serif'],
  ['Oswald', 'fonts', 'sans-serif'],
  ['PT Serif', 'fonts', 'serif'],
  ['Playfair Display', 'fonts', 'serif'],
  ['Source Sans 3', 'fonts', 'sans-serif'],
  ['Source Serif 4', 'fonts', 'serif'],
  ['Spectral', 'fonts', 'serif'],
  ['Abril Fatface', 'display', 'serif'],
  ['Patrick Hand', 'display', 'cursive'],
  ['Pinyon Script', 'display', 'cursive'],
  ['Amiri', 'scripts', 'serif'],
  ['Noto Nastaliq Urdu', 'scripts', 'serif'],
  ['Noto Sans Meetei Mayek', 'scripts', 'sans-serif'],
  ['Noto Sans Ol Chiki', 'scripts', 'sans-serif'],
  ['Noto Serif Bengali', 'scripts', 'serif'],
  ['Noto Serif Devanagari', 'scripts', 'serif'],
  ['Noto Serif Gujarati', 'scripts', 'serif'],
  ['Noto Serif Gurmukhi', 'scripts', 'serif'],
  ['Noto Serif Kannada', 'scripts', 'serif'],
  ['Noto Serif Malayalam', 'scripts', 'serif'],
  ['Noto Serif Oriya', 'scripts', 'serif'],
  ['Noto Serif Tamil', 'scripts', 'serif'],
  ['Noto Serif Telugu', 'scripts', 'serif'],
];
/** The menu's groups, by sheet. */
export const FONT_GROUPS: [sheet: string, label: string][] = [['site', 'The blog\u2019s own'], ['fonts', 'Text and titles'], ['display', 'Display'], ['scripts', 'Other scripts']];

/** The article element's style for its two faces, as src/blog/fonts.ts fontStyle writes it. */
export function fontStyle(body: string, heading: string): string {
  const stack = (name: string) => {
    const f = POST_FONTS.find((x) => x[0] === name);
    return f ? `'${f[0]}','Literata',${f[2]}` : '';
  };
  return [stack(body) && `--book:${stack(body)}`, stack(heading) && `--post-head:${stack(heading)}`].filter(Boolean).join(';');
}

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
