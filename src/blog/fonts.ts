/* An article's own faces (V, 2026-12-12): its front matter may name a body font and a heading font, each one of
   the families Beuk already serves from /assets/fonts (no font host is asked for anything). An article that
   names none is set as before, in the blog's Literata. The blog desk's editor offers the same list
   (tools/blog/desk/editor/front.ts POST_FONTS; a test holds the two equal). No Node imports. */

/** Which sheet declares the family: fonts-site.css is on every blog page already. */
export type FontSheet = 'site' | 'fonts' | 'display' | 'scripts';
export type FontGeneric = 'serif' | 'sans-serif' | 'cursive' | 'monospace';

export const POST_FONTS: Record<string, { sheet: FontSheet; generic: FontGeneric }> = {
  Karla: { sheet: 'site', generic: 'sans-serif' },
  'IBM Plex Mono': { sheet: 'site', generic: 'monospace' },
  Alegreya: { sheet: 'fonts', generic: 'serif' },
  Cinzel: { sheet: 'fonts', generic: 'serif' },
  'Cormorant Garamond': { sheet: 'fonts', generic: 'serif' },
  'Crimson Pro': { sheet: 'fonts', generic: 'serif' },
  'EB Garamond': { sheet: 'fonts', generic: 'serif' },
  'Gentium Book Plus': { sheet: 'fonts', generic: 'serif' },
  Inter: { sheet: 'fonts', generic: 'sans-serif' },
  'Libre Baskerville': { sheet: 'fonts', generic: 'serif' },
  'Libre Caslon Text': { sheet: 'fonts', generic: 'serif' },
  Lora: { sheet: 'fonts', generic: 'serif' },
  Merriweather: { sheet: 'fonts', generic: 'serif' },
  Montserrat: { sheet: 'fonts', generic: 'sans-serif' },
  Newsreader: { sheet: 'fonts', generic: 'serif' },
  Oswald: { sheet: 'fonts', generic: 'sans-serif' },
  'PT Serif': { sheet: 'fonts', generic: 'serif' },
  'Playfair Display': { sheet: 'fonts', generic: 'serif' },
  'Source Sans 3': { sheet: 'fonts', generic: 'sans-serif' },
  'Source Serif 4': { sheet: 'fonts', generic: 'serif' },
  Spectral: { sheet: 'fonts', generic: 'serif' },
  'Abril Fatface': { sheet: 'display', generic: 'serif' },
  'Patrick Hand': { sheet: 'display', generic: 'cursive' },
  'Pinyon Script': { sheet: 'display', generic: 'cursive' },
  Amiri: { sheet: 'scripts', generic: 'serif' },
  'Noto Nastaliq Urdu': { sheet: 'scripts', generic: 'serif' },
  'Noto Sans Meetei Mayek': { sheet: 'scripts', generic: 'sans-serif' },
  'Noto Sans Ol Chiki': { sheet: 'scripts', generic: 'sans-serif' },
  'Noto Serif Bengali': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Devanagari': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Gujarati': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Gurmukhi': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Kannada': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Malayalam': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Oriya': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Tamil': { sheet: 'scripts', generic: 'serif' },
  'Noto Serif Telugu': { sheet: 'scripts', generic: 'serif' },
};

const SHEET_HREF: Record<Exclude<FontSheet, 'site'>, string> = {
  fonts: '/assets/fonts/fonts.css', display: '/assets/fonts/fonts-display.css', scripts: '/assets/fonts/fonts-scripts.css',
};

/** The family with what stands in for it: Literata where the face has no glyph, then the generic. */
export function fontStack(name: string): string {
  return `'${name}','Literata',${POST_FONTS[name].generic}`;
}

/** The sheets an article's faces need beyond the blog's own, each once. */
export function fontSheets(names: (string | null)[]): string[] {
  const out: string[] = [];
  for (const n of names) {
    const sheet = n ? POST_FONTS[n]?.sheet : undefined;
    if (sheet && sheet !== 'site' && !out.includes(SHEET_HREF[sheet])) out.push(SHEET_HREF[sheet]);
  }
  return out;
}

/** What the article's element carries as style: --book for the body, --post-head for h1, h2 and h3 (blog.css). */
export function fontStyle(body: string | null, heading: string | null): string {
  return [body ? `--book:${fontStack(body)}` : '', heading ? `--post-head:${fontStack(heading)}` : ''].filter(Boolean).join(';');
}
