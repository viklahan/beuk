import { z } from 'zod';
import { sha256Hex } from '../book/editor/sha256.js';

/**
 * Single source of truth for Beuk's Generators types and validation schemas.
 * Imported by both the server (`src/generators/*`), the book schema (`src/book/schema.ts`),
 * and the offline Studio provider (`studio/src/generators/*`).
 *
 * Browser-safe: uses only `zod` and Beuk's pure-TS `sha256Hex`.
 */

/** The book languages the Workshop has words for: codes of `LANG_PACKS` (client/index.html) and `LANG_CODES` (src/book/upgrade.ts),
 *  all but the nine added 2026-12-25 (Maithili, Konkani, Dogri, Bodo, Sanskrit, Kashmiri, Sindhi, Santali, Manipuri), whose names and
 *  phrases need a native writer. A book in one of those starts the Workshop in English (WorkshopPanel). */
export const BOOK_LANGUAGES = [
  'en', 'en-GB', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'sv', 'nb', 'da', 'fi', 'cs', 'ro', 'hu',
  'el', 'ru', 'uk', 'bg', 'sr', 'tr', 'ar', 'fa', 'he', 'ur',
  'hi', 'mr', 'ne', 'gu', 'pa', 'bn', 'as', 'or', 'ta', 'te', 'kn', 'ml',
  'id', 'vi', 'th', 'ja', 'zh-Hans', 'zh-Hant', 'ko',
] as const;

export type BookLanguage = (typeof BOOK_LANGUAGES)[number];

export const BookLanguageSchema = z.enum(BOOK_LANGUAGES);

/** Non-Latin script languages that carry a Latin-script transliteration on generated names. */
export const NON_LATIN_LANGUAGES: ReadonlySet<BookLanguage> = new Set<BookLanguage>([
  'el', 'ru', 'uk', 'bg', 'sr', 'ar', 'fa', 'he', 'ur',
  'hi', 'mr', 'ne', 'gu', 'pa', 'bn', 'as', 'or', 'ta', 'te', 'kn', 'ml',
  'th', 'ja', 'zh-Hans', 'zh-Hant', 'ko',
]);

/** Human-readable English names of every Beuk book language (used in prompts and UI). */
export const BOOK_LANGUAGE_NAMES: Readonly<Record<BookLanguage, string>> = {
  en: 'English',
  'en-GB': 'British English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  pl: 'Polish',
  sv: 'Swedish',
  nb: 'Norwegian Bokmål',
  da: 'Danish',
  fi: 'Finnish',
  cs: 'Czech',
  ro: 'Romanian',
  hu: 'Hungarian',
  el: 'Greek',
  ru: 'Russian',
  uk: 'Ukrainian',
  bg: 'Bulgarian',
  sr: 'Serbian',
  tr: 'Turkish',
  ar: 'Arabic',
  fa: 'Persian',
  he: 'Hebrew',
  ur: 'Urdu',
  hi: 'Hindi',
  mr: 'Marathi',
  ne: 'Nepali',
  gu: 'Gujarati',
  pa: 'Punjabi',
  bn: 'Bengali',
  as: 'Assamese',
  or: 'Odia',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  id: 'Indonesian',
  vi: 'Vietnamese',
  th: 'Thai',
  ja: 'Japanese',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
  ko: 'Korean',
};

/** Count whitespace-delimited words in a string. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const NameKindSchema = z.enum(['person', 'place', 'ship', 'tavern', 'castle', 'organization']);
export type NameKind = z.infer<typeof NameKindSchema>;

export const NameGenderSchema = z.enum(['f', 'm', 'n']).nullable();
export type NameGender = z.infer<typeof NameGenderSchema>;

export const NameItemSchema = z.object({
  id: z.string().min(1).max(120),
  kind: NameKindSchema,
  language: BookLanguageSchema,
  display: z.string().trim().min(1).max(160),
  transliteration: z.string().trim().min(1).max(160).nullable(),
  gender: NameGenderSchema,
  meaning: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((v) => countWords(v) <= 20, { message: 'meaning must be at most 20 words' }),
  seedRef: z.string().min(1).max(200),
});
export type NameItem = z.infer<typeof NameItemSchema>;

export const EpigraphItemSchema = z.object({
  id: z.string().min(1).max(120),
  language: BookLanguageSchema,
  text: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .refine((v) => countWords(v) <= 60, { message: 'epigraph text must be at most 60 words' }),
  attributedTo: z.string().trim().min(1).max(160),
});
export type EpigraphItem = z.infer<typeof EpigraphItemSchema>;

/** Section-level epigraph stored on a chapter/section (`section.epigraph`). */
export const SectionEpigraphSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(600)
    .refine((v) => countWords(v) <= 60, { message: 'epigraph text must be at most 60 words' }),
  attributedTo: z.string().trim().min(1).max(160),
});
export type SectionEpigraph = z.infer<typeof SectionEpigraphSchema>;

/* ---- placements: what the Workshop wrote into the book from an accepted item, so it can be taken back ----
   V (2026-12-02): "Whatever we insert in the chapter from Workshop should also be deleted from the chapter from
   Workshop." Each write the Workshop makes from a saved item is recorded on that item, in the book (so the record
   travels with the book: devices, backups, the shelf):
   - an insert (a document frame, an image brief): the chapter's id and the exact text the chapter gained, as the
     chapter reads it back after the write (the whole block, its container lines included, without the blank line put
     before it);
   - an applied chapter title or book title: the target, the title (and subtitle, when the apply set one) before, and
     what was applied. `null` before: the chapter or book had none.
   An item accepted before this existed has no `placements`: nothing is offered for it. */

export const InsertPlacementSchema = z.object({
  kind: z.literal('insert'),
  sectionId: z.string().min(1).max(200),
  text: z.string().min(1).max(20000),
});
export type InsertPlacement = z.infer<typeof InsertPlacementSchema>;

const titleFields = {
  titleBefore: z.string().max(2000).nullable(),
  titleAfter: z.string().max(2000),
  /** Present only when the apply set the subtitle. */
  subtitleBefore: z.string().max(2000).nullable().optional(),
  subtitleAfter: z.string().max(2000).optional(),
};
export const ChapterTitlePlacementSchema = z.object({ kind: z.literal('chapterTitle'), sectionId: z.string().min(1).max(200), ...titleFields });
export type ChapterTitlePlacement = z.infer<typeof ChapterTitlePlacementSchema>;
export const BookTitlePlacementSchema = z.object({ kind: z.literal('bookTitle'), ...titleFields });
export type BookTitlePlacement = z.infer<typeof BookTitlePlacementSchema>;
export type Placement = InsertPlacement | ChapterTitlePlacement | BookTitlePlacement;

export const FrameKindSchema = z.enum(['letterhead', 'telegram', 'waybill', 'stamp']);
export type FrameKind = z.infer<typeof FrameKindSchema>;

export const FrameFieldSchema = z.object({
  label: z.string().trim().min(1).max(80),
  value: z.string().trim().min(1).max(240),
});
export type FrameField = z.infer<typeof FrameFieldSchema>;

export const FrameItemSchema = z.object({
  id: z.string().min(1).max(120),
  kind: FrameKindSchema,
  language: BookLanguageSchema,
  fields: z.array(FrameFieldSchema).min(1).max(8),
  placements: z.array(InsertPlacementSchema).optional(),
});
export type FrameItem = z.infer<typeof FrameItemSchema>;

export const PromptKindSchema = z.enum([
  'scene',
  'conflict',
  'opening',
  'dialogue',
  'twist',
  'world',
  'next-book',
  'next-story',
]);
export type PromptKind = z.infer<typeof PromptKindSchema>;

export const PromptItemSchema = z.object({
  id: z.string().min(1).max(120),
  kind: PromptKindSchema,
  language: BookLanguageSchema,
  title: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((v) => countWords(v) <= 16, { message: 'prompt title must be at most 16 words' }),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(2000)
    .refine((v) => countWords(v) <= 260, { message: 'prompt text must be at most 260 words' }),
  hook: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .refine((v) => countWords(v) <= 35, { message: 'prompt hook must be at most 35 words' }),
  seedRef: z.string().min(1).max(200),
});
export type PromptItem = z.infer<typeof PromptItemSchema>;

export const TitleStyleSchema = z.enum([
  'literary',
  'mystery',
  'historical',
  'series',
  'minimal',
  'gothic',
]);
export type TitleStyle = z.infer<typeof TitleStyleSchema>;

export const BookTitleItemSchema = z.object({
  id: z.string().min(1).max(120),
  style: TitleStyleSchema,
  language: BookLanguageSchema,
  title: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((v) => countWords(v) <= 14, { message: 'book title must be at most 14 words' }),
  subtitle: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .refine((v) => countWords(v) <= 20, { message: 'book subtitle must be at most 20 words' })
    .nullable(),
  tagline: z
    .string()
    .trim()
    .min(1)
    .max(260)
    .refine((v) => countWords(v) <= 28, { message: 'book tagline must be at most 28 words' }),
  seedRef: z.string().min(1).max(200),
  placements: z.array(BookTitlePlacementSchema).optional(),
});
export type BookTitleItem = z.infer<typeof BookTitleItemSchema>;

export const ChapterStyleSchema = z.enum([
  'evocative',
  'numbered',
  'action',
  'place',
  'minimal',
  'classic',
]);
export type ChapterStyle = z.infer<typeof ChapterStyleSchema>;

export const ChapterNameItemSchema = z.object({
  id: z.string().min(1).max(120),
  style: ChapterStyleSchema,
  language: BookLanguageSchema,
  title: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((v) => countWords(v) <= 16, { message: 'chapter title must be at most 16 words' }),
  subtitle: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .refine((v) => countWords(v) <= 22, { message: 'chapter subtitle must be at most 22 words' })
    .nullable(),
  note: z
    .string()
    .trim()
    .min(1)
    .max(240)
    .refine((v) => countWords(v) <= 30, { message: 'chapter note must be at most 30 words' }),
  seedRef: z.string().min(1).max(200),
  placements: z.array(ChapterTitlePlacementSchema).optional(),
});
export type ChapterNameItem = z.infer<typeof ChapterNameItemSchema>;

export const ImageUseSchema = z.enum([
  'cover',
  'chapter-plate',
  'scene-illustration',
  'map',
  'portrait',
  'vignette',
]);
export type ImageUse = z.infer<typeof ImageUseSchema>;

export const ImageMediumSchema = z.enum([
  'woodcut',
  'watercolor',
  'oil-painting',
  'ink-etching',
  'photography',
  'linocut',
]);
export type ImageMedium = z.infer<typeof ImageMediumSchema>;

export const ImageAspectSchema = z.enum(['2:3', '3:4', '4:3', '16:9', '1:1']);
export type ImageAspect = z.infer<typeof ImageAspectSchema>;

export const ImageMoodSchema = z.enum(['auto', 'atmospheric', 'dramatic', 'quiet', 'luminous', 'noir']);
export type ImageMood = z.infer<typeof ImageMoodSchema>;

export const ImagePromptItemSchema = z.object({
  id: z.string().min(1).max(120),
  use: ImageUseSchema,
  medium: ImageMediumSchema,
  language: BookLanguageSchema,
  title: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((v) => countWords(v) <= 16, { message: 'image prompt title must be at most 16 words' }),
  prompt: z
    .string()
    .trim()
    .min(1)
    .max(2400)
    .refine((v) => countWords(v) <= 280, { message: 'image prompt must be at most 280 words' }),
  altText: z
    .string()
    .trim()
    .min(1)
    .max(260)
    .refine((v) => countWords(v) <= 35, { message: 'alt text must be at most 35 words' }),
  aspectRatio: ImageAspectSchema,
  seedRef: z.string().min(1).max(200),
  placements: z.array(InsertPlacementSchema).optional(),
});
export type ImagePromptItem = z.infer<typeof ImagePromptItemSchema>;

export interface PromptSuggestion {
  id: string;
  label: string;
  genre: string;
  era: string;
  premise: string;
  promptKind: PromptKind;
  titleStyle: TitleStyle;
  chapterStyle: ChapterStyle;
  imageUse: ImageUse;
  imageMedium: ImageMedium;
}

/** Curated starter suggestions writers can click to fill Workshop controls and generate immediately. */
export const PROMPT_SUGGESTIONS: readonly PromptSuggestion[] = [
  {
    id: 'harbour-ledger',
    label: 'Maritime mystery · 1920s',
    genre: 'maritime mystery',
    era: '1920s',
    premise: 'a customs ledger with one missing page',
    promptKind: 'scene',
    titleStyle: 'mystery',
    chapterStyle: 'evocative',
    imageUse: 'cover',
    imageMedium: 'woodcut',
  },
  {
    id: 'border-crossing',
    label: 'Cold War espionage · 1960s',
    genre: 'espionage thriller',
    era: '1960s',
    premise: 'an unsigned telegraph warning before a night train',
    promptKind: 'conflict',
    titleStyle: 'mystery',
    chapterStyle: 'action',
    imageUse: 'chapter-plate',
    imageMedium: 'photography',
  },
  {
    id: 'family-house',
    label: 'Quiet literary realism · Modern',
    genre: 'literary realism',
    era: 'Modern',
    premise: 'emptying a house after forty winters',
    promptKind: 'opening',
    titleStyle: 'literary',
    chapterStyle: 'minimal',
    imageUse: 'vignette',
    imageMedium: 'watercolor',
  },
  {
    id: 'sealed-archive',
    label: 'Historical archive · Victorian',
    genre: 'historical fiction',
    era: 'Victorian',
    premise: 'two conflicting letters pinned to the same map',
    promptKind: 'dialogue',
    titleStyle: 'historical',
    chapterStyle: 'classic',
    imageUse: 'map',
    imageMedium: 'ink-etching',
  },
  {
    id: 'glass-ferry',
    label: 'Near-future transit · 2140s',
    genre: 'speculative fiction',
    era: 'Near Future',
    premise: 'a coastal shuttle delayed past curfew',
    promptKind: 'twist',
    titleStyle: 'minimal',
    chapterStyle: 'place',
    imageUse: 'scene-illustration',
    imageMedium: 'oil-painting',
  },
  {
    id: 'mountain-parish',
    label: 'Folk gothic · 1890s',
    genre: 'folk gothic',
    era: '1890s',
    premise: 'a bell tower that rings before storms arrive',
    promptKind: 'world',
    titleStyle: 'gothic',
    chapterStyle: 'numbered',
    imageUse: 'portrait',
    imageMedium: 'linocut',
  },
  {
    id: 'next-book-sequel',
    label: 'Next book · Unresolved sequel',
    genre: 'historical mystery',
    era: 'Victorian',
    premise: 'the surviving witness from Book One receives an unsigned estate deed',
    promptKind: 'next-book',
    titleStyle: 'series',
    chapterStyle: 'classic',
    imageUse: 'cover',
    imageMedium: 'ink-etching',
  },
  {
    id: 'next-story-standalone',
    label: 'Next story · Fresh standalone',
    genre: 'contemporary drama',
    era: 'Modern',
    premise: 'two estranged siblings inherit a failing coastal bookshop',
    promptKind: 'next-story',
    titleStyle: 'literary',
    chapterStyle: 'evocative',
    imageUse: 'cover',
    imageMedium: 'watercolor',
  },
];

/**
 * The optional `generated` field persisted inside a Beuk book document.
 * Omitted completely when a book has no accepted items.
 */
export const GeneratedBookDataSchema = z.object({
  names: z.array(NameItemSchema).optional(),
  titles: z.array(BookTitleItemSchema).optional(),
  chapters: z.array(ChapterNameItemSchema).optional(),
  epigraphs: z.array(EpigraphItemSchema).optional(),
  frames: z.array(FrameItemSchema).optional(),
  prompts: z.array(PromptItemSchema).optional(),
  imagePrompts: z.array(ImagePromptItemSchema).optional(),
  /** Maps a Covenant (`bible.entries`) character id to an accepted `NameItem.id`. */
});
export type GeneratedBookData = z.infer<typeof GeneratedBookDataSchema>;

export const GenerateKindSchema = z.enum(['names', 'titles', 'chapters', 'epigraphs', 'frames', 'prompts', 'images']);
export type GenerateKind = z.infer<typeof GenerateKindSchema>;

export const GenerateRequestSchema = z
  .object({
    kind: GenerateKindSchema,
    count: z.number().int().min(1).max(20),
    language: BookLanguageSchema,
    seed: z.string().trim().min(1).max(120).optional(),
    nameKind: NameKindSchema.optional(),
    gender: z.enum(['f', 'm', 'n', 'any']).optional(),
    titleStyle: TitleStyleSchema.optional(),
    chapterStyle: ChapterStyleSchema.optional(),
    genre: z.string().trim().min(1).max(80).optional(),
    era: z.string().trim().min(1).max(80).optional(),
    frameKind: FrameKindSchema.optional(),
    promptKind: PromptKindSchema.optional(),
    imageUse: ImageUseSchema.optional(),
    imageMedium: ImageMediumSchema.optional(),
    imageMood: ImageMoodSchema.optional(),
    premise: z.string().trim().min(1).max(200).optional(),
  })
  .strict();
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

export type GeneratedItem =
  | NameItem
  | BookTitleItem
  | ChapterNameItem
  | EpigraphItem
  | FrameItem
  | PromptItem
  | ImagePromptItem;

/** Canonical JSON serialization (keys sorted recursively) so parameter hashes are stable across runtimes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

/**
 * Deterministic ID generator for the Workshop's offline generator.
 * IDs are always created by code, never by a model:
 *   `${kind}-${sha256(seed + index + params).slice(0, 10)}`
 */
export function makeGeneratedId(
  kind: string,
  seed: string,
  index: number,
  params: string | Record<string, unknown>,
): string {
  const paramStr = typeof params === 'string' ? params : canonicalJson(params);
  const input = `${seed}${index}${paramStr}`;
  const hex = sha256Hex(new TextEncoder().encode(input));
  return `${kind}-${hex.slice(0, 10)}`;
}

/** True when a `GeneratedBookData` object holds no accepted items. */
export function isGeneratedDataEmpty(data: GeneratedBookData | undefined | null): boolean {
  if (!data) return true;
  const hasNames = Array.isArray(data.names) && data.names.length > 0;
  const hasTitles = Array.isArray(data.titles) && data.titles.length > 0;
  const hasChapters = Array.isArray(data.chapters) && data.chapters.length > 0;
  const hasEpigraphs = Array.isArray(data.epigraphs) && data.epigraphs.length > 0;
  const hasFrames = Array.isArray(data.frames) && data.frames.length > 0;
  const hasPrompts = Array.isArray(data.prompts) && data.prompts.length > 0;
  const hasImages = Array.isArray(data.imagePrompts) && data.imagePrompts.length > 0;
  return !hasNames && !hasTitles && !hasChapters && !hasEpigraphs && !hasFrames && !hasPrompts && !hasImages;
}
