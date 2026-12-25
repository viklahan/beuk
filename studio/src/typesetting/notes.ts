/* A section's notes as the print renderer reads them (deploy/renderer/footnotes.mjs footnoteConfig, sectionNotes): the
   same patterns, without the PDF library that file also needs. studio/test/typesetting.test.ts holds the two equal. */
const PT = 96 / 72;
const FN_BLOCK_RE = /<div class="endnotes fn-page"/;
const NOTE_RE = /<p class="endnote" id="([^"]+)"[^>]*><a class="note-back" href="#([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)<\/p>/g;

/** What the page keeps for its notes, px: a note's line, the rule's zone above them, the most they may take. */
export type NoteRoom = { line: number; sep: number; cap: number; width: number };
/** From the content of the print document's beuk-footnotes meta (printFootnoteConfig, in pt); null: none, or not whole. */
export function noteRoom(json: string): NoteRoom | null {
  if (!json) return null;
  const c = JSON.parse(json) as Record<string, unknown>;
  const n = (k: string) => (typeof c[k] === 'number' && isFinite(c[k] as number) && (c[k] as number) >= 0 ? (c[k] as number) : NaN);
  const line = n('noteLine') * PT, height = (n('trimH') - n('top') - n('bottom')) * PT, width = (n('trimW') - n('inside') - n('outside')) * PT;
  if (!(line > 0) || !(height > 0) || !(width > 0)) return null;
  return { line, sep: line, cap: (n('cap') > 0 && n('cap') <= 0.8 ? n('cap') : 0.5) * height, width };
}

export type Note = { id: string; ref: string; body: string };
export function sectionNotes(html: string): Note[] {
  const at = html.search(FN_BLOCK_RE);
  if (at < 0) return [];
  return [...html.slice(at).matchAll(NOTE_RE)].map((m) => ({ id: m[1]!, ref: m[2]!, body: '<span class="fn-num">' + m[3] + '</span>' + m[4] }));
}
