/**
 * Agora Part 1 — Server-side localization helper backed by `src/i18n/strings/agora.json`.
 *
 * Ensures every server-rendered string (emails, invite landing page, removal notices,
 * API error messages) comes from the single `agora.json` string table rather than
 * hardcoded English literals.
 */

import agoraStrings from '../i18n/strings/agora.json' with { type: 'json' };

type StringTable = Readonly<Record<string, Readonly<Record<string, string>>>>;

const PACKS = agoraStrings.strings as StringTable;
const EN = PACKS.en ?? {};

export type AgoraStringKey = keyof typeof agoraStrings.strings.en;

/**
 * Look up a key in `src/i18n/strings/agora.json` (falling back to English) and
 * interpolate `{placeholder}` values.
 */
export function agoraT(
  key: AgoraStringKey,
  params?: Readonly<Record<string, string | number>>,
  lang = 'en',
): string {
  const pack = PACKS[lang] ?? EN;
  let out = pack[key] ?? EN[key] ?? String(key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      out = out.split(`{${k}}`).join(String(v));
    }
  }
  return out;
}

/** Pick the best supported language from an `Accept-Language` header. */
export function pickAgoraLang(acceptLanguage: string | undefined): string {
  if (!acceptLanguage) return 'en';
  for (const part of acceptLanguage.split(',')) {
    const tag = part.split(';')[0]?.trim().toLowerCase();
    if (!tag) continue;
    if (tag.startsWith('zh')) return 'zh-Hans';
    if (PACKS[tag]) return tag;
    const base = tag.split('-')[0];
    if (base && PACKS[base]) return base;
  }
  return 'en';
}
