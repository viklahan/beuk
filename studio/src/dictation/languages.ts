/* BEUK:dictlocal — Whisper Base supported languages, verified against
   onnx-community/whisper-base@27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c generation_config.json (99 tokens).
   Book languages missing from 1.0's DICT_LANGS: pa (Punjabi), as (Assamese), sa (Sanskrit) and sd (Sindhi) ARE in Whisper;
   or (Odia), mai, kok, doi, brx, ks, sat and mni are NOT in Whisper and stay on dict.hearFallback. */

export const WHISPER_LANGUAGES: ReadonlySet<string> = new Set([
  'af', 'am', 'ar', 'as', 'az', 'ba', 'be', 'bg', 'bn', 'bo', 'br', 'bs', 'ca', 'cs', 'cy',
  'da', 'de', 'el', 'en', 'es', 'et', 'eu', 'fa', 'fi', 'fo', 'fr', 'gl', 'gu', 'ha', 'haw',
  'he', 'hi', 'hr', 'ht', 'hu', 'hy', 'id', 'is', 'it', 'ja', 'jw', 'ka', 'kk', 'km', 'kn',
  'ko', 'la', 'lb', 'ln', 'lo', 'lt', 'lv', 'mg', 'mi', 'mk', 'ml', 'mn', 'mr', 'ms', 'mt',
  'my', 'ne', 'nl', 'nn', 'no', 'oc', 'pa', 'pl', 'ps', 'pt', 'ro', 'ru', 'sa', 'sd', 'si',
  'sk', 'sl', 'sn', 'so', 'sq', 'sr', 'su', 'sv', 'sw', 'ta', 'te', 'tg', 'th', 'tk', 'tl',
  'tr', 'tt', 'uk', 'ur', 'uz', 'vi', 'yi', 'yo', 'zh',
]);

/** Beuk book languages that 1.0's DICT_LANGS lacks, but Whisper Base supports natively. */
export const LOCAL_ONLY_BOOK_LANGS: ReadonlySet<string> = new Set(['pa', 'as', 'sa', 'sd']);

/** Special BCP-47 primary subtag aliases mapped to Whisper's token codes. */
const ALIAS: Readonly<Record<string, string>> = {
  fil: 'tl',
  iw: 'he',
  in: 'id',
  jv: 'jw',
  nb: 'no',
  cmn: 'zh',
  yue: 'zh',
};

/**
 * Convert a Beuk language code or BCP-47 recogniser tag (e.g. "en-US", "zh-Hans", "pt-PT", "pa", "as")
 * into Whisper's language code, or null if Whisper does not list it (e.g. "or" Odia).
 */
export function toWhisperLanguage(tag: string | null | undefined): string | null {
  if (!tag || typeof tag !== 'string') return null;
  const cleaned = tag.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return null;
  const primary = cleaned.split('-')[0] || '';
  const mapped = ALIAS[primary] ?? primary;
  return WHISPER_LANGUAGES.has(mapped) ? mapped : null;
}

export function isWhisperSupported(tag: string | null | undefined): boolean {
  return toWhisperLanguage(tag) !== null;
}

export function isLocalOnlyBookLang(code: string | null | undefined): boolean {
  if (!code) return false;
  return LOCAL_ONLY_BOOK_LANGS.has(code.trim().toLowerCase());
}
