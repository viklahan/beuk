/**
 * Named prompt templates for Beuk's optional Gemini generator provider.
 * Placeholders in `{braces}` are interpolated strictly by `renderPrompt`.
 */

export const NAMES =
  'Generate {count} distinct, authentic {kind} names in {languageName} ({languageCode}) for a {genre} story set {era}. Strictly follow historical and cultural naming conventions of the era (for example, Victorian names must use genuine 19th-century given names, period surnames, and optional middle initials, double-barrelled surnames, or period honorifics—never modern trendy baby names or clichés). Every name in the batch must have a unique first name and unique surname with zero repetition. Native script; transliteration only if the script is not Latin. No real public figures, no brand or product names. Return only JSON matching the schema.';

export const EPIGRAPHS =
  'Write {count} short fictional epigraphs in {languageName} for chapter openers in a {genre} story. Attribute each to an invented character. Never a real person. Return only JSON matching the schema.';

export const FRAMES =
  'Create {count} fictional {frameKind} document frames in {languageName} for a {genre} story. Plausible fields for the document type, invented names, places and reference numbers. Return only JSON matching the schema.';

export const BOOK_TITLES =
  'Generate {count} original, distinctive {titleStyle}-style book titles in {languageName} for a {genre} novel set {era}{premiseClause}. Each item needs a memorable book title (strictly ban overused AI clichés like Echoes, Whispers, Shadows of, Tapestry, or Silent Secrets, and zero duplicates), an optional subtitle (or null), and a sharp one-line jacket tagline grounded in concrete stakes. Never reference real public figures or existing copyrighted book titles. Return only JSON matching the schema.';

export const CHAPTER_NAMES =
  'Generate {count} original {chapterStyle}-style chapter titles in {languageName} for a {genre} book set {era}{premiseClause}. Include a crisp title, an optional short subtitle (or null), and a brief pacing note. Avoid generic clichés and never reference real public figures or copyrighted works. Return only JSON matching the schema.';

export const PROMPTS =
  'Write {count} original, literary-grade {promptKind} writing prompts in {languageName} for a {genre} story set {era}{premiseClause}. Ground every prompt in period-authentic locations, ordinary professions, concrete physical objects, and real moral or logistical friction (for next-book or next-story, pitch a sharp, specific sequel or standalone premise). Strictly avoid AI-slop clichés ("quiet standoff", "customs ledger", "brass transit seal", "whispered secrets", "tapestry", or generic melodrama). Each item needs a concise title, a concrete dramatic situation, and an actionable craft hook. Never reference real public figures or copyrighted franchises. Return only JSON matching the schema.';

export const IMAGE_PROMPTS =
  'Write {count} art-director-grade book illustration prompts in {languageName} for a {imageUse} rendered in {imageMedium} for a {genre} book set {era}{premiseClause}. Specify concrete foreground/background composition, deliberate negative space for book typography or print margins, period-accurate architecture and wardrobe, directional lighting, restrained pigment palette, and authentic paper or printmaking texture. Strictly avoid AI-slop buzzwords ("cinematic framing", "ethereal", "epic", "hyper-detailed", "low amber lantern light through mist", "glossy digital render") and forbid embedded text, lettering, borders, or watermarks. Include concise accessibility alt text and an aspect ratio. Never reference real living artists, public figures, or copyrighted franchises. Return only JSON matching the schema.';

export const GENERATOR_PROMPTS = {
  NAMES,
  BOOK_TITLES,
  CHAPTER_NAMES,
  EPIGRAPHS,
  FRAMES,
  PROMPTS,
  IMAGE_PROMPTS,
} as const;

export function renderPrompt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : full,
  );
}
