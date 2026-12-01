import blocklistData from './blocklist.json' with { type: 'json' };
import {
  BookTitleItemSchema,
  ChapterNameItemSchema,
  EpigraphItemSchema,
  FrameItemSchema,
  ImagePromptItemSchema,
  NameItemSchema,
  PromptItemSchema,
  type BookTitleItem,
  type ChapterNameItem,
  type EpigraphItem,
  type FrameItem,
  type GenerateKind,
  type GeneratedItem,
  type ImagePromptItem,
  type NameItem,
  type PromptItem,
} from './types.js';

/**
 * Shared post-validator used by BOTH the offline deterministic provider and
 * the optional Gemini provider.
 *
 * Rules enforced on every generated item:
 * 1. Zod schema conformance (word caps, field counts, valid language/kind/gender).
 * 2. No HTML or script tags (or inline script URI / event-handler attributes) in any text.
 * 3. No name, attribution, or frame value matching `src/generators/blocklist.json`'s `blocked` list.
 * 4. No epigraph attribution or person name matching `realPublicFigures`.
 */

export interface BlocklistConfig {
  blocked?: readonly string[];
  realPublicFigures?: readonly string[];
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
}

export interface ValidationSuccess<T> {
  ok: true;
  items: T[];
}

export type ValidationResult<T> = ValidationSuccess<T> | ValidationFailure;

const HTML_TAG_RE = /<\s*\/?\s*[a-zA-Z!/?][^>]*>/;
const SCRIPT_RE = /<\s*script\b|javascript\s*:|on[a-z]+\s*=/i;

/** Normalize a string for case-insensitive, diacritic-insensitive, punctuation-tolerant matching. */
export function normalizeForMatch(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[^a-z0-9\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when a string contains HTML markup or script injection syntax. */
export function containsHtmlOrScript(text: string): boolean {
  return HTML_TAG_RE.test(text) || SCRIPT_RE.test(text);
}

function buildNormalizedSet(base: readonly string[], extra?: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const entry of base) {
    const n = normalizeForMatch(entry);
    if (n) out.add(n);
  }
  if (extra) {
    for (const entry of extra) {
      const n = normalizeForMatch(entry);
      if (n) out.add(n);
    }
  }
  return out;
}

function matchesEntry(candidate: string, list: ReadonlySet<string>): string | null {
  const norm = normalizeForMatch(candidate);
  if (!norm) return null;
  if (list.has(norm)) return norm;
  // Also catch whole-phrase appearances (e.g., "Attributed to William Shakespeare" or "— Albert Einstein").
  for (const term of list) {
    if (term.length < 3) continue;
    if (
      norm === term ||
      norm.startsWith(term + ' ') ||
      norm.endsWith(' ' + term) ||
      norm.includes(' ' + term + ' ')
    ) {
      return term;
    }
  }
  return null;
}

function collectStrings(item: GeneratedItem): Array<{ field: string; value: string }> {
  if ('display' in item) {
    const out = [
      { field: 'display', value: item.display },
      { field: 'meaning', value: item.meaning },
      { field: 'seedRef', value: item.seedRef },
    ];
    if (item.transliteration !== null) {
      out.push({ field: 'transliteration', value: item.transliteration });
    }
    return out;
  }
  if ('attributedTo' in item) {
    return [
      { field: 'text', value: item.text },
      { field: 'attributedTo', value: item.attributedTo },
    ];
  }
  if ('altText' in item) {
    return [
      { field: 'title', value: item.title },
      { field: 'prompt', value: item.prompt },
      { field: 'altText', value: item.altText },
      { field: 'seedRef', value: item.seedRef },
    ];
  }
  if ('prompt' in item) {
    return [
      { field: 'title', value: item.title },
      { field: 'prompt', value: item.prompt },
      { field: 'hook', value: item.hook },
      { field: 'seedRef', value: item.seedRef },
    ];
  }
  if ('tagline' in item) {
    const out = [
      { field: 'title', value: item.title },
      { field: 'tagline', value: item.tagline },
      { field: 'seedRef', value: item.seedRef },
    ];
    if (item.subtitle !== null) {
      out.push({ field: 'subtitle', value: item.subtitle });
    }
    return out;
  }
  if ('note' in item) {
    const out = [
      { field: 'title', value: item.title },
      { field: 'note', value: item.note },
      { field: 'seedRef', value: item.seedRef },
    ];
    if (item.subtitle !== null) {
      out.push({ field: 'subtitle', value: item.subtitle });
    }
    return out;
  }
  const out: Array<{ field: string; value: string }> = [];
  item.fields.forEach((f, idx) => {
    out.push({ field: `fields[${idx}].label`, value: f.label });
    out.push({ field: `fields[${idx}].value`, value: f.value });
  });
  return out;
}

export function validateNameItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<NameItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of name items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: NameItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = NameItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
    }
    const hitBlocked =
      matchesEntry(item.display, blocked) ??
      (item.transliteration ? matchesEntry(item.transliteration, blocked) : null);
    if (hitBlocked) {
      errors.push(`item[${idx}].display: matches blocklisted term "${hitBlocked}"`);
    }
    if (item.kind === 'person') {
      const hitFigure =
        matchesEntry(item.display, realFigures) ??
        (item.transliteration ? matchesEntry(item.transliteration, realFigures) : null);
      if (hitFigure) {
        errors.push(`item[${idx}].display: matches real public figure "${hitFigure}"`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateEpigraphItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<EpigraphItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of epigraph items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: EpigraphItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = EpigraphItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
    }
    const hitBlocked = matchesEntry(item.attributedTo, blocked) ?? matchesEntry(item.text, blocked);
    if (hitBlocked) {
      errors.push(`item[${idx}]: matches blocklisted term "${hitBlocked}"`);
    }
    const hitFigure = matchesEntry(item.attributedTo, realFigures);
    if (hitFigure) {
      errors.push(`item[${idx}].attributedTo: real public figure "${hitFigure}" is not allowed`);
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateFrameItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<FrameItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of frame items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const items: FrameItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = FrameItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
      const hitBlocked = matchesEntry(value, blocked);
      if (hitBlocked) {
        errors.push(`item[${idx}].${field}: matches blocklisted term "${hitBlocked}"`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validatePromptItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<PromptItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of writing prompt items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: PromptItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = PromptItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
      const hitBlocked = matchesEntry(value, blocked);
      if (hitBlocked) {
        errors.push(`item[${idx}].${field}: matches blocklisted term "${hitBlocked}"`);
      }
      const hitFigure = matchesEntry(value, realFigures);
      if (hitFigure) {
        errors.push(`item[${idx}].${field}: real public figure "${hitFigure}" is not allowed`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateChapterNameItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<ChapterNameItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of chapter name items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: ChapterNameItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = ChapterNameItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
      const hitBlocked = matchesEntry(value, blocked);
      if (hitBlocked) {
        errors.push(`item[${idx}].${field}: matches blocklisted term "${hitBlocked}"`);
      }
      const hitFigure = matchesEntry(value, realFigures);
      if (hitFigure) {
        errors.push(`item[${idx}].${field}: real public figure "${hitFigure}" is not allowed`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateImagePromptItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<ImagePromptItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of image prompt items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: ImagePromptItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = ImagePromptItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
      const hitBlocked = matchesEntry(value, blocked);
      if (hitBlocked) {
        errors.push(`item[${idx}].${field}: matches blocklisted term "${hitBlocked}"`);
      }
      const hitFigure = matchesEntry(value, realFigures);
      if (hitFigure) {
        errors.push(`item[${idx}].${field}: real public figure "${hitFigure}" is not allowed`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateBookTitleItems(
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<BookTitleItem> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false, errors: ['expected a non-empty array of book title items'] };
  }
  const blocked = buildNormalizedSet(blocklistData.blocked, extra?.blocked);
  const realFigures = buildNormalizedSet(blocklistData.realPublicFigures, extra?.realPublicFigures);
  const items: BookTitleItem[] = [];
  const errors: string[] = [];

  rawItems.forEach((entry, idx) => {
    const parsed = BookTitleItemSchema.safeParse(entry);
    if (!parsed.success) {
      errors.push(`item[${idx}]: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      return;
    }
    const item = parsed.data;
    for (const { field, value } of collectStrings(item)) {
      if (containsHtmlOrScript(value)) {
        errors.push(`item[${idx}].${field}: HTML or script tags are not allowed`);
      }
      const hitBlocked = matchesEntry(value, blocked);
      if (hitBlocked) {
        errors.push(`item[${idx}].${field}: matches blocklisted term "${hitBlocked}"`);
      }
      const hitFigure = matchesEntry(value, realFigures);
      if (hitFigure) {
        errors.push(`item[${idx}].${field}: real public figure "${hitFigure}" is not allowed`);
      }
    }
    items.push(item);
  });

  return errors.length > 0 ? { ok: false, errors } : { ok: true, items };
}

export function validateGeneratedItems(
  kind: GenerateKind,
  rawItems: unknown,
  extra?: BlocklistConfig,
): ValidationResult<GeneratedItem> {
  if (kind === 'names') return validateNameItems(rawItems, extra);
  if (kind === 'titles') return validateBookTitleItems(rawItems, extra);
  if (kind === 'chapters') return validateChapterNameItems(rawItems, extra);
  if (kind === 'epigraphs') return validateEpigraphItems(rawItems, extra);
  if (kind === 'prompts') return validatePromptItems(rawItems, extra);
  if (kind === 'images') return validateImagePromptItems(rawItems, extra);
  return validateFrameItems(rawItems, extra);
}
