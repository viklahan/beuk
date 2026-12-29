import type { Request, Response } from 'express';
import account from './site/account.json' with { type: 'json' };
import blog from './site/blog.json' with { type: 'json' };
import door from './site/door.json' with { type: 'json' };
import email from './site/email.json' with { type: 'json' };
import emailInvite from './site/email-invite.json' with { type: 'json' };
import arispage from './site/arispage.json' with { type: 'json' };
import grade from './site/grade.json' with { type: 'json' };
import help from './site/help.json' with { type: 'json' };
import invite from './site/invite.json' with { type: 'json' };
import legal from './site/legal.json' with { type: 'json' };
import oauth from './site/oauth.json' with { type: 'json' };
import oldfonts from './site/oldfonts.json' with { type: 'json' };
import reader from './site/reader.json' with { type: 'json' };
import school from './site/school.json' with { type: 'json' };
import site from './site/site.json' with { type: 'json' };

/**
 * BEUK:site-strings — the words of the server-rendered pages and emails
 * (2026-12-03, V: "yes, start the extraction").
 *
 * Sources: src/i18n/site/<feature>.json, one file per page family, in the
 * shape of the studio's src/i18n/strings/<feature>.json (docs/strings.md),
 * so a translation pass reads and writes both sets the same way:
 *
 *   { "feature": "account",
 *     "strings": { "en": { "account.title": "Your account", … }, "es": { … } },
 *     "plurals": { "pl": { "account.words": { "many": "{n} słów" } } },   // optional, as the studio's plurals-*.json
 *     "notes":   { "account.pausedList": "…" } }                           // optional, for translators; never rendered
 *
 * These strings never go into client/index.html (the studio would carry
 * them for nothing); the server imports the JSON (tsc copies it to dist/).
 *
 * Keys ending in "Html" hold markup (tags, entities): the page writes them
 * as they are, with every {placeholder} value escaped by the page first. All
 * other keys are plain text, escaped wherever the page writes them. A
 * translation keeps the same tags and the same {placeholders}.
 *
 * t() is the studio's t() (studio/src/i18n/translate.ts, itself 1.0's),
 * ported line for line: {named} placeholders, the "…Plural" twin for
 * params.n !== 1, params.count picking the CLDR form (an extra form from
 * "plurals", then the base key for "one", then the Plural twin), English
 * as the fallback, and a key found nowhere coming back as the key.
 * tests/site-strings.test.ts runs both on the same inputs.
 */

/* ------------------------------------------------ translate (the studio's, verbatim) */

export type Pack = Readonly<Record<string, string>>;
export type PluralForms = Readonly<Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>>;
export type Params = Readonly<Record<string, unknown>>;

export type Tables = {
  /** Loaded packs by language code; `en` is always present. */
  packs: Readonly<Record<string, Pack | undefined>> & { en: Pack };
  pluralForms: PluralForms;
};

const pluralRules: Record<string, Intl.PluralRules> = {};
function pluralCategory(lang: string, n: number): string {
  try {
    const loc = lang || 'en';
    if (!pluralRules[loc]) pluralRules[loc] = new Intl.PluralRules(loc);
    return pluralRules[loc].select(n);
  } catch {
    return n === 1 ? 'one' : 'other';
  }
}

function countForm(tables: Tables, pack: Pack, uiLang: string, lang: string, key: string, n: number): string | null {
  const cat = pluralCategory(uiLang, n);
  const extra = tables.pluralForms[lang]?.[key];
  if (extra && extra[cat] != null) return extra[cat]!;
  if (cat === 'one') return pack[key] != null ? pack[key]! : null;
  if (pack[key + 'Plural'] != null) return pack[key + 'Plural']!;
  return pack[key] != null ? pack[key]! : null;
}

export function translate(tables: Tables, uiLang: string, key: string, params?: Params): string {
  const en = tables.packs.en;
  const own = tables.packs[uiLang];
  const pack = own || en;
  const n = params?.n;
  let s: string | null | undefined = null;
  if (params && typeof params.count === 'number') {
    s = countForm(tables, pack, uiLang, own ? uiLang : 'en', key, params.count);
    if (s == null) s = params.count !== 1 && en[key + 'Plural'] != null ? en[key + 'Plural'] : en[key];
  } else if (typeof n === 'number' && n !== 1 && pack[key + 'Plural'] != null) s = pack[key + 'Plural'];
  else if (pack[key] != null) s = pack[key];
  else if (typeof n === 'number' && n !== 1 && en[key + 'Plural'] != null) s = en[key + 'Plural'];
  else s = en[key];
  if (s == null) return key;
  return String(s).replace(/\{(\w+)\}/g, (m, name: string) => (params && params[name] != null ? String(params[name]) : m));
}

/* ------------------------------------------------ the site strings */

export interface SiteFile {
  feature: string;
  strings: Record<string, Record<string, string>>;
  plurals?: Record<string, Record<string, Record<string, string>>>;
  notes?: Record<string, string>;
}

/** Every file, in one list: a new page family adds its import above and its file here. */
export const SITE_FILES: readonly SiteFile[] = [site, account, email, emailInvite, invite, help, legal, oauth, school, reader, blog, grade, oldfonts, door, arispage] as SiteFile[];

/** Features whose pages carry the language in their address (/old-fonts/hi: src/routes/old-fonts-page.ts). */
export const LANG_IN_ADDRESS: readonly string[] = ['oldfonts'];

/** The loaded strings: one pack per language (every feature's keys merged),
 *  the plural extras, and which languages each feature carries in full. */
export class SiteStrings {
  readonly tables: Tables;
  private readonly complete = new Map<string, Set<string>>();

  constructor(readonly files: readonly SiteFile[]) {
    const packs: Record<string, Record<string, string>> = { en: {} };
    const plurals: Record<string, Record<string, Record<string, string>>> = {};
    for (const f of files) {
      for (const [lang, pack] of Object.entries(f.strings)) Object.assign((packs[lang] ??= {}), pack);
      for (const [lang, forms] of Object.entries(f.plurals ?? {})) Object.assign((plurals[lang] ??= {}), forms);
      /* A feature speaks a language only when that language has every one of its English keys: a half-done
         translation never makes a page half English. */
      const enKeys = Object.keys(f.strings.en ?? {});
      const langs = new Set(['en']);
      for (const [lang, pack] of Object.entries(f.strings)) {
        if (lang !== 'en' && enKeys.every((k) => typeof pack[k] === 'string' && pack[k] !== '')) langs.add(lang);
      }
      this.complete.set(f.feature, langs);
    }
    this.tables = { packs: packs as Tables['packs'], pluralForms: plurals };
  }

  /** The languages a page made of these features can be shown in: those every one of them carries in full. English always. */
  langsOf(features: readonly string[]): string[] {
    let out: string[] | null = null;
    for (const f of features) {
      const has = this.complete.get(f);
      if (!has) throw new Error(`no site strings feature "${f}" (src/i18n/site/${f}.json)`);
      out = out === null ? [...has] : out.filter((l) => has.has(l));
    }
    return out ?? ['en'];
  }

  /** Every language any feature carries in full (the languages ?lang= may make sticky), but for the features whose
   *  pages have an address for each language: they need no cookie, so their languages start none. */
  allLangs(): string[] {
    const all = new Set<string>();
    for (const [feature, s] of this.complete) if (!LANG_IN_ADDRESS.includes(feature)) for (const l of s) all.add(l);
    return [...all];
  }

  t(lang: string, key: string, params?: Params): string {
    return translate(this.tables, lang, key, params);
  }
}

let current = new SiteStrings(SITE_FILES);

/** The strings in use. */
export function siteStrings(): SiteStrings {
  return current;
}

/** Test seam: use these strings instead (a fixture with a fake second language). Returns the ones it replaced. */
export function setSiteStrings(next: SiteStrings): SiteStrings {
  const prev = current;
  current = next;
  return prev;
}

/** The server pages' t(): the line for `key` in `lang`, English where that language has none. */
export function t(lang: string, key: string, params?: Params): string {
  return current.t(lang, key, params);
}

/** The English line, for the constants that stay English on purpose: what the static pages and the
 *  account emails share with the server pages (BRAND_FOOTNOTE, SITE_NAV_LINKS, SCOPE_COPY, …). */
export function english(key: string, params?: Params): string {
  return current.t('en', key, params);
}

/* ------------------------------------------------ writing strings into a page */

/** Text for an element's content: &, < and > escaped, quotes left as they are (as the pages' literal text had them). */
export function escText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Text for a double-quoted attribute: escText plus ", apostrophes left as they are (as the pages' literal attributes had them). */
export function escAttr(s: string): string {
  return escText(s).replace(/"/g, '&quot;');
}

/** Stands in for a {value} while the plain text around it is escaped (a private-use character no string carries). */
const SLOT = String.fromCharCode(0xe000);
const SLOT_RE = new RegExp(`${SLOT}(\\w+)${SLOT}`, 'g');

/**
 * A plain-text key written into a page: the line's own text escaped with `text` (escText by default, as for
 * an element's content), each {value} with `value` (the escaper the page used on that value before the
 * extraction). params.count, and params.n when it is a number, choose the plural form and are written as
 * digits.
 */
export function tText(lang: string, key: string, params: Params = {}, value: (s: string) => string = escText, text: (s: string) => string = escText): string {
  const marked: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) marked[k] = k === 'count' || (k === 'n' && typeof v === 'number') ? v : SLOT + k + SLOT;
  return text(t(lang, key, marked)).replace(SLOT_RE, (_m, k: string) => value(String(params[k])));
}

/** A single-quoted JavaScript string literal, for a line an inline script shows (safe inside <script>). */
export function jsString(s: string): string {
  return (
    "'" +
    s
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
      .replace(/</g, '\\x3c') +
    "'"
  );
}

/* ------------------------------------------------ choosing the language */

/** The cookie the studio writes when the writer picks the interface language (studio/src/i18n/strings.ts,
 *  storeUiLang; same name as its localStorage key) and ?lang= sets on a server page. */
export const UI_LANG_COOKIE = 'beuk.uiLang.v1';
const COOKIE_MAX_AGE_MS = 365 * 86_400_000;

/** Right-to-left scripts, by primary subtag: the book languages the studio marks rtl (LANG_PACKS in
 *  client/index.html; tests/site-strings.test.ts holds the two equal). */
export const RTL_LANGS: readonly string[] = ['ar', 'fa', 'he', 'ur', 'ks', 'sd'];

export interface PageLang {
  lang: string;
  dir: 'ltr' | 'rtl';
}

export function langDir(lang: string): 'ltr' | 'rtl' {
  return RTL_LANGS.includes(lang.toLowerCase().split('-')[0]!) ? 'rtl' : 'ltr';
}

/** `lang="…"`, and ` dir="rtl"` for a right-to-left language, for the page's <html>. */
export function htmlLangAttrs(lang: string): string {
  const safe = /^[A-Za-z0-9-]{1,35}$/.test(lang) ? lang : 'en';
  return `lang="${safe}"${langDir(safe) === 'rtl' ? ' dir="rtl"' : ''}`;
}

const TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

/** The supported language a tag names: the same code in any case; any Chinese tag → zh-Hans (the studio's
 *  detectDefaultUiLang); else the tag's primary subtag. Null when none is supported. */
export function matchLang(tag: string, supported: readonly string[]): string | null {
  const v = tag.trim().replace(/_/g, '-');
  if (!TAG.test(v)) return null;
  const lower = v.toLowerCase();
  const exact = supported.find((l) => l.toLowerCase() === lower);
  if (exact) return exact;
  const primary = lower.split('-')[0]!;
  if (primary === 'zh') return supported.find((l) => l === 'zh-Hans') ?? null;
  return supported.find((l) => l.toLowerCase() === primary) ?? null;
}

/** Accept-Language's tags, most wanted first (q=0 dropped; equal weights keep their order). */
export function acceptedTags(header: string | undefined): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part, i) => {
      const [tag, ...attrs] = part.trim().split(';');
      const q = attrs.map((a) => /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(a)?.[1]).find((x) => x !== undefined);
      return { tag: (tag ?? '').trim(), q: q === undefined ? 1 : Number(q), i };
    })
    .filter((x) => x.tag && x.tag !== '*' && Number.isFinite(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((x) => x.tag);
}

function readCookieValue(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The language a server page is shown in, among the languages its features carry in full (English always):
 *   1. ?lang=<code>: shown in it when supported, and made sticky (the cookie below) when ANY server page
 *      carries that language, or it is English (and only once a second language exists at all);
 *   2. the cookie beuk.uiLang.v1 (read when present; nothing writes it until the first translation ships, with its line on
 *      the privacy page: then the studio writes it when the writer picks the interface language);
 *   3. the request's Accept-Language, best supported match first;
 *   4. English.
 * When the page can be shown in more than one language its answer varies by those headers, and says so.
 * `only`: the languages the page is open in, when it is not open in all that its features carry (/old-fonts).
 */
export function pickLang(req: Request, res: Response | null, features: readonly string[], opts: { secure?: boolean; only?: readonly string[] } = {}): PageLang {
  const strings = current;
  const supported = strings.langsOf(features).filter((l) => !opts.only || opts.only.includes(l));
  const done = (lang: string): PageLang => ({ lang, dir: langDir(lang) });
  if (res && supported.length > 1) res.vary('Accept-Language').vary('Cookie');

  const asked = typeof req.query?.lang === 'string' ? req.query.lang : null;
  if (asked !== null) {
    const sticky = matchLang(asked, strings.allLangs());
    // No cookie while English is the only language (2026-12-03): the privacy page names every cookie Beuk sets, and a
    // language cookie with nothing to choose between would be one more for no use. It starts with the first translation,
    // together with its line on the privacy page (docs/privacy-inventory.md §2).
    if (sticky && res && strings.allLangs().length > 1) {
      res.cookie(UI_LANG_COOKIE, sticky, { path: '/', sameSite: 'lax', secure: !!opts.secure, maxAge: COOKIE_MAX_AGE_MS, httpOnly: false });
    }
    const here = matchLang(asked, supported);
    if (here) return done(here);
  }
  const cookie = readCookieValue(req, UI_LANG_COOKIE);
  if (cookie) {
    const here = matchLang(cookie, supported);
    if (here) return done(here);
  }
  for (const tag of acceptedTags(req.headers['accept-language'])) {
    const here = matchLang(tag, supported);
    if (here) return done(here);
  }
  return done('en');
}

/** English, for a page or email that has no request to choose from (every caller before the extraction). */
export const EN: PageLang = { lang: 'en', dir: 'ltr' };
