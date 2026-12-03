import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Config } from '../config.js';
import { english, escAttr, escText, htmlLangAttrs, t } from '../i18n/server.js';
import { escapeHtml, renderMarkdown } from './markdown.js';

/**
 * M4 warmth pages. The guide pages live as plain static HTML files under
 * client/help/ (plus client/thanks/) — no build step. The dynamic slots
 * are filled HERE, at request time, by token substitution:
 *
 *   {{SUPPORT_EMAIL}}          the support address (mailto + text); wrap
 *                              it in <!--BEUK_IF_SUPPORT-->…<!--/BEUK_IF_SUPPORT-->
 *                              so it disappears while SUPPORT_EMAIL is unset
 *   {{SUPPORT_NAME}}           the named human on the Help page
 *   {{SUPPORT_REPLY_PROMISE}}  the reply-time promise wording
 *   <!--BEUK_KOFI_JAR-->       the Ko-fi tip jar block — rendered ONLY
 *                              when KOFI_URL is configured; when it is
 *                              not, the slot becomes nothing at all.
 *   <!--BEUK_SUPPORT_NAV-->    the header's "Caife" link to /support —
 *                              likewise only when KOFI_URL is configured.
 *   {{KOFI_URL}}               the Ko-fi page itself (the /support page's
 *                              button; that page is only served when set).
 *   <!--BEUK_BILLING_GATE-->   the Ko-fi gate script (client/help/
 *                              billing-gate.js) — only when KOFI_URL is
 *                              configured. It hides every data-kofi
 *                              element once GET /api/billing/status says
 *                              { live: true } (V's D4: the tip jar stays
 *                              only until paid plans are live); any other
 *                              answer, or none, leaves the jar showing.
 *   <!--BEUK_VERSION-->        the footer's quiet "Beuk 2.0" (BRAND_VERSION
 *                              below), after the footer links.
 *
 * The Changelog and Roadmap pages are rendered from their Markdown
 * sources (CHANGELOG.md at the repo root, docs/roadmap.md — the same
 * file Housekeeping's Reference pillar serves) inside the same chrome.
 */

/** The brand on every warmth page (V's D1/D6, 2026-10-25): the
 *  production domain is the sub-brand, so the line beside the wordmark
 *  matches the address writers type. The static pages under client/
 *  carry the same two strings; tests/branding.test.ts keeps them equal. */
export const BRAND_SUBLINE = 'beuk.studio';
export const BRAND_FOOTNOTE = english('site.brandFootnote');
/** Which Beuk this is, said once, quietly, in the footer (V, 2026-11-20).
 *  Plain text in the footer's own muted style: no link, no badge. The
 *  server-rendered pages (Help, the warmth pages, the account page) and
 *  the static warmth pages (their <!--BEUK_VERSION--> slot) all read this
 *  one string. The marketing pages and the School are static markup on
 *  client/site/site.css, which carries the same words for them. */
export const BRAND_VERSION = 'Beuk 2.0';
/** The tab icon, the same file on every page: the landing page's
 *  (client/site/index.html). Help, the warmth pages and the account page
 *  take it from here; the static pages carry the same two lines. */
export const SITE_ICON_HTML =
  '<link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png" />\n    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />';

export function repoRoot(): string {
  // src/warmth (tsx dev) and dist/warmth (compiled) both sit two levels
  // below the project root.
  return path.resolve(import.meta.dirname, '..', '..');
}

export function clientDir(): string {
  return path.join(repoRoot(), 'client');
}

/** The tip jar block. Framed as "support the maker" — support
 *  language only, never charity language — and rendered only when a
 *  Ko-fi URL is configured. */
export function kofiJarHtml(config: Config, lang = 'en'): string {
  if (!config.kofiUrl) return '';
  const url = escapeHtml(config.kofiUrl);
  return `<aside class="kofi-jar" data-kofi>
  <h2>${escText(t(lang, 'site.kofi.heading'))}</h2>
  <p>${escText(t(lang, 'site.kofi.body'))}</p>
  <p><a class="kofi-button" href="${url}" target="_blank" rel="noopener noreferrer">${escText(t(lang, 'site.kofi.button'))}</a></p>
  <p class="kofi-note">${escText(t(lang, 'site.kofi.note'))}</p>
</aside>`;
}

/** The cup on the header's Caife link: Lucide's "coffee", the same icon
 *  the studio's toolbar uses, inlined so the page loads no icon script. */
const CAIFE_CUP = '<svg class="caife-cup" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/></svg>';

/** The header link to the support page, "Caife" with a cup — only when
 *  Ko-fi is configured, so the nav never points at a page that 404s. */
export function supportNavHtml(config: Config, lang = 'en'): string {
  return config.kofiUrl ? `<a class="caife-link" href="/support" data-kofi>${CAIFE_CUP}${escText(t(lang, 'site.caife'))}</a>` : '';
}

/** The billing gate (see the slot list above) — only on a server with a
 *  tip jar to gate, so a server without Ko-fi makes no extra request. */
export function billingGateHtml(config: Config): string {
  return config.kofiUrl ? '<script src="/help/billing-gate.js"></script>' : '';
}

/** Remove every <!--BEUK_IF_SUPPORT-->…<!--/BEUK_IF_SUPPORT--> block
 *  when SUPPORT_EMAIL is unset (keep its contents, minus the markers,
 *  when it is set), so a static page never shows an empty mailto. */
export function supportBlocks(html: string, config: Config): string {
  return html.replace(/<!--BEUK_IF_SUPPORT-->([\s\S]*?)<!--\/BEUK_IF_SUPPORT-->/g, (_m, inner: string) =>
    config.supportEmail ? inner : '',
  );
}

/** Fill the dynamic slots of a static warmth page from config. The static
 *  pages are English (tests/fixtures/l10n-english-only.json), so their slots are too. */
export function fillSlots(html: string, config: Config): string {
  return supportBlocks(html, config)
    .split('{{KOFI_URL}}')
    .join(escapeHtml(config.kofiUrl ?? ''))
    .split('<!--BEUK_SUPPORT_NAV-->')
    .join(supportNavHtml(config))
    .split('{{SUPPORT_EMAIL}}')
    .join(escapeHtml(config.supportEmail ?? ''))
    .split('{{SUPPORT_NAME}}')
    .join(escapeHtml(config.supportName ?? ''))
    .split('{{SUPPORT_REPLY_PROMISE}}')
    .join(escapeHtml(config.supportReplyPromise ?? ''))
    .split('<!--BEUK_KOFI_JAR-->')
    .join(kofiJarHtml(config))
    .split('<!--BEUK_BILLING_GATE-->')
    .join(billingGateHtml(config))
    .split('<!--BEUK_VERSION-->')
    .join(footVersionHtml());
}

/** Read a static page from client/ (guarding against path escapes) and
 *  fill its slots. Returns null when the file does not exist. */
export async function readClientPage(
  config: Config,
  ...segments: string[]
): Promise<string | null> {
  const base = clientDir();
  const file = path.resolve(base, ...segments);
  if (!file.startsWith(base + path.sep)) return null;
  try {
    const html = await readFile(file, 'utf8');
    return fillSlots(html, config);
  } catch {
    return null;
  }
}

/** Wrap rendered document HTML in the warmth page chrome (Paper style,
 *  the same stylesheet the static guides use). */
/** The footer's links to the legal pages — on every warmth page, the
 *  help shelf, the reading-copy reader and the studio. */
export const LEGAL_LINKS_HTML = `<a href="/privacy">${english('site.link.privacy')}</a> · <a href="/terms">${english('site.link.terms')}</a>`;

/** The site-wide link set. Every page outside the marketing templates
 *  (legal, changelog, roadmap, account, support, thanks, reset) carries
 *  exactly the marketing site's header and footer links, so a reader can
 *  always get home and to every section from anywhere. Keep in step with
 *  client/site/*.html and src/school/render.ts. */
export const SITE_HOME_HREF = '/?home';
/** The links as [href, string key]: a page in another language reads the label in its language. */
export const SITE_NAV: ReadonlyArray<readonly [string, string]> = [
  ['/features', 'site.link.features'],
  ['/ramp', 'site.link.ramp'],
  ['/compare', 'site.link.compare'],
  ['/school', 'site.link.school'],
  ['/help', 'site.link.help'],
  ['/studio?signin', 'site.link.signIn'],
  ['/studio', 'site.link.startWriting'],
];
export const SITE_FOOT: ReadonlyArray<readonly [string, string]> = [
  ['/?home', 'site.link.home'],
  ['/features', 'site.link.features'],
  ['/ramp', 'site.link.ramp'],
  ['/compare', 'site.link.compare'],
  ['/school', 'site.link.school'],
  ['/studio', 'site.link.theStudio'],
  ['/help', 'site.link.help'],
  ['/changelog', 'site.link.changelog'],
  ['/roadmap', 'site.link.roadmap'],
  ['/privacy', 'site.link.privacy'],
  ['/terms', 'site.link.terms'],
];
/** The same links with their English labels, as [href, label]. */
export const SITE_NAV_LINKS: ReadonlyArray<readonly [string, string]> = SITE_NAV.map(([h, k]) => [h, english(k)] as const);
export const SITE_FOOT_LINKS: ReadonlyArray<readonly [string, string]> = SITE_FOOT.map(([h, k]) => [h, english(k)] as const);
/**
 * The site nav. A page that knows its reader is signed in (the account
 * portal) passes signedIn: "Sign in" becomes "Your account" in the same
 * place, so a signed-in reader is never offered a sign-in.
 */
export function siteNavHtml(opts: { signedIn?: boolean; current?: string; lang?: string } = {}): string {
  const lang = opts.lang ?? 'en';
  return SITE_NAV.map(([h, k]) => {
    const [href, key] = opts.signedIn && h === '/studio?signin' ? ['/account', 'site.link.yourAccount'] : [h, k];
    return `<a href="${href}"${opts.current === href ? ' aria-current="page"' : ''}>${escText(t(lang, key))}</a>`;
  }).join('\n        ');
}
export function siteFootLinksHtml(lang = 'en'): string {
  return SITE_FOOT.map(([h, k]) => `<a href="${h}">${escText(t(lang, k))}</a>`).join(' · ');
}
/** " · Beuk 2.0", closing a warmth footer's row of links. The spaces do
 *  not break, so a narrow row wraps before the words, never inside them
 *  and never leaving the dot to start a line. */
export function footVersionHtml(): string {
  return `&nbsp;· ${escapeHtml(BRAND_VERSION).replace(/ /g, '&nbsp;')}`;
}

export function pageChrome(
  config: Config,
  title: string,
  bodyHtml: string,
  opts: { titleSuffix?: string; description?: string; lang?: string } = {},
): string {
  const lang = opts.lang ?? 'en';
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} — ${escapeHtml(opts.titleSuffix ?? t(lang, 'site.helpTitleSuffix'))}</title>
    ${opts.description ? `<meta name="description" content="${escapeHtml(opts.description)}" />\n    ` : ''}${SITE_ICON_HTML}
    <!-- BEUK:fonts — self-hosted (no request to Google); Literata, Latin, preloaded -->
    <link rel="preload" href="/assets/fonts/literata/literata-latin-normal-400_500_600_700.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/assets/fonts/fonts.css" />
    <link rel="stylesheet" href="/assets/fonts/fonts-help.css" />
    <link rel="stylesheet" href="/help/warmth.css" />
    ${billingGateHtml(config)}
  </head>
  <body>
    <header class="site-head">
      <a class="wordmark" href="${SITE_HOME_HREF}">beuk</a>
      <span class="subbrand">${escapeHtml(BRAND_SUBLINE)}</span>
      <nav class="site-nav" aria-label="${escAttr(t(lang, 'site.navAria'))}">
        ${siteNavHtml({ lang })}
        ${supportNavHtml(config, lang)}
      </nav>
    </header>
    <main class="page">
${bodyHtml}
    </main>
    <footer class="site-foot">
${kofiJarHtml(config, lang)}
      <p class="foot-note">${escapeHtml(t(lang, 'site.brandFootnote'))}</p>
      <p class="foot-links">${siteFootLinksHtml(lang)}${footVersionHtml()}</p>
    </footer>
  </body>
</html>
`;
}

/**
 * The site's "page not found", for a reader who asked for a page at an
 * address the app does not answer (src/app.ts sends it, status 404). It
 * says nothing about the address: a page that is switched off on this
 * server (/support without KOFI_URL, /aris without ARIS_ENABLED) gets
 * exactly what an address that never existed gets.
 */
export function renderNotFoundPage(config: Config, lang = 'en'): string {
  return pageChrome(
    config,
    t(lang, 'site.notFound.title'),
    `      <h1>${escText(t(lang, 'site.notFound.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'site.notFound.lede'))}</p>
      <p><a href="${SITE_HOME_HREF}">${escText(t(lang, 'site.notFound.home'))}</a> · <a href="/studio">${escText(t(lang, 'site.openStudio'))}</a></p>`,
    { titleSuffix: 'Beuk', lang },
  );
}

/** The features (src/i18n/site/) the warmth chrome's pages read. */
export const WARMTH_FEATURES = ['site'] as const;

/** Render a Markdown document (Changelog / Roadmap) as a full page. */
export async function renderDocPage(
  config: Config,
  file: string,
  fallbackTitle: string,
  lang = 'en',
): Promise<string> {
  const source = await readFile(file, 'utf8');
  const title = /^#\s+(.+)$/m.exec(source)?.[1] ?? fallbackTitle;
  return pageChrome(config, title, renderMarkdown(source), { lang });
}
