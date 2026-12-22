import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { StripeBillingProvider } from '../billing.js';
import { legalContactEmail, type Config } from '../config.js';
import { offsiteSettings } from '../housekeeping/offsite.js';
import { escAttr, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { escapeHtml as esc, renderMarkdown } from '../warmth/markdown.js';
import { repoRoot, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';

/**
 * The legal pages: GET /privacy and GET /terms (Caddy proxies both to
 * the app). The text lives in content/legal/<name>.md, written from
 * what the code does (docs/privacy-inventory.md holds the evidence).
 *
 * Content file format:
 *   title: …            front matter, one "key: value" per line,
 *   updated: YYYY-MM-DD  ended by a line "==="
 *   note: …             (rendered as an HTML comment, never visible)
 *   ===
 *   Markdown (src/warmth/markdown.ts), plus:
 *   [[if <flag>]] … [[end]]   kept only when the flag is true — the
 *                             page never describes a feature this
 *                             server has switched off. Flags: billing,
 *                             kofi, offsite, stock, mail, schedule,
 *                             noschedule, byok.
 *   {{slot}}                  filled from config after rendering.
 *
 * Operator slots (LEGAL_* in .env): a slot that is not set renders a
 * visible "will be published before launch" notice in its place, and the
 * page opens with a short pre-launch note naming every unset slot. Nothing is ever invented.
 *
 * The page's own words, and the sentences the slots fill in, are
 * src/i18n/site/legal.json (the shell's, site.json). The legal text in
 * content/legal/ is V's, in English, and is not a string.
 */

export type LegalPage = 'privacy' | 'terms';

/** The features (src/i18n/site/) the legal pages read. */
export const LEGAL_FEATURES = ['site', 'legal'] as const;

export interface LegalDoc {
  title: string;
  updated: string | null;
  note: string;
  body: string;
}

export function legalContentDir(): string {
  return path.join(repoRoot(), 'content', 'legal');
}

/** Split "key: value" front matter (ended by ===) from the Markdown. */
export function parseLegalSource(source: string): LegalDoc {
  const text = source.replace(/\r\n/g, '\n');
  const end = text.indexOf('\n===\n');
  const head = end === -1 ? '' : text.slice(0, end);
  const body = end === -1 ? text : text.slice(end + 5);
  const meta: Record<string, string> = {};
  for (const line of head.split('\n')) {
    const m = /^([a-z]+):\s*(.*)$/.exec(line.trim());
    if (m) meta[m[1]] = m[2];
  }
  return {
    title: meta.title || 'Beuk',
    updated: /^\d{4}-\d{2}-\d{2}$/.test(meta.updated ?? '') ? meta.updated : null,
    note: meta.note ?? '',
    body,
  };
}

export interface LegalFlags {
  billing: boolean;
  kofi: boolean;
  offsite: boolean;
  stock: boolean;
  mail: boolean;
  /** Scheduled local backups on (BACKUP_INTERVAL_HOURS > 0), and its opposite. */
  schedule: boolean;
  noschedule: boolean;
  /** The tools that work on a writer's own AI key (ARIS_ENABLED). */
  byok: boolean;
  /** Operator details that are published (LEGAL_* set). Unset ones are
   *  simply left out of the page, never shown as "to be completed". */
  jurisdiction: boolean;
  hosting: boolean;
}

/** What this server actually has switched on. billing = live billing,
 *  the same rule GET /api/billing/status uses for `live` (configured
 *  for checkout with a live-mode key); test mode takes no real money. */
export function legalFlags(config: Config): LegalFlags {
  const billing = new StripeBillingProvider(config);
  return {
    billing: billing.checkoutConfigured && billing.mode === 'live' && !billing.misconfiguration,
    kofi: Boolean(config.kofiUrl),
    offsite: offsiteSettings(config) !== null,
    stock: Boolean(config.pexelsApiKey),
    mail: Boolean(config.smtpUrl && config.mailFrom),
    schedule: config.backupIntervalHours > 0,
    noschedule: !(config.backupIntervalHours > 0),
    byok: config.arisEnabled,
    jurisdiction: Boolean(config.legal.jurisdiction),
    hosting: Boolean(config.legal.hostingLocation),
  };
}

/** Keep or drop [[if flag]] … [[end]] blocks (not nested). An unknown
 *  flag counts as off. */
export function applyConditionals(markdown: string, flags: LegalFlags): string {
  return markdown.replace(/^\[\[if ([a-z]+)\]\]\n([\s\S]*?)^\[\[end\]\]\n?/gm, (_m, flag: string, inner: string) =>
    (flags as unknown as Record<string, boolean>)[flag] === true ? inner : '',
  );
}

/** The visible stand-in for an operator detail that is not set yet. A
 *  notice that stands inside a sentence takes `end = ''`, because the
 *  sentence brings its own full stop. */
export function pendingNotice(what: string, end = '.', lang = 'en'): string {
  const line = end === '.' ? tText(lang, 'legal.pendingSentence', { what }, esc) : tText(lang, 'legal.pendingInline', { what }, esc) + end;
  return `<span class="legal-pending" data-legal-pending>${line}</span>`;
}

interface Slot {
  label: string;
  value: string | null;
}

export function operatorSlots(config: Config, lang = 'en'): Record<'operator' | 'contact' | 'address' | 'jurisdiction' | 'hosting', Slot> {
  return {
    operator: { label: t(lang, 'legal.slot.operator'), value: config.legal.operatorName },
    contact: { label: t(lang, 'legal.slot.contact'), value: legalContactEmail(config) },
    address: { label: t(lang, 'legal.slot.address'), value: config.legal.postalAddress },
    jurisdiction: { label: t(lang, 'legal.slot.jurisdiction'), value: config.legal.jurisdiction },
    hosting: { label: t(lang, 'legal.slot.hosting'), value: config.legal.hostingLocation },
  };
}


function whoRuns(config: Config, lang: string): string {
  const s = operatorSlots(config, lang);
  // Unset details are left out, not announced as pending.
  const name = s.operator.value ? `<p>${t(lang, 'legal.whoRunsHtml', { name: esc(s.operator.value) })}</p>` : '';
  const address = s.address.value ? `<p class="legal-address">${tText(lang, 'legal.postalAddress', { address: s.address.value }, esc)}</p>` : '';
  return name || address ? `<div class="legal-who">${name}${address}</div>` : '';
}

function contactHtml(config: Config, lang: string): string {
  const email = legalContactEmail(config);
  if (!email) return pendingNotice(operatorSlots(config, lang).contact.label, '', lang);
  return `<a href="mailto:${esc(email)}">${esc(email)}</a>`;
}

function jurisdictionHtml(config: Config, lang: string): string {
  const j = config.legal.jurisdiction;
  return j ? tText(lang, 'legal.jurisdiction', { place: j }, esc) : '';
}

function slugify(text: string): string {
  return text
    .replace(/<[^>]+>/g, '')
    .toLowerCase()
    .replace(/&[a-z]+;/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

function humanDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The page body (inside the site's shell, legalSitePage below). */
export function renderLegalBody(page: LegalPage, doc: LegalDoc, config: Config, lang = 'en'): string {
  const flags = legalFlags(config);
  let html = renderMarkdown(applyConditionals(doc.body, flags));
  // Anchors for every section heading (/privacy#your-rights-…).
  html = html.replace(/<h2>([\s\S]*?)<\/h2>/g, (_m, inner: string) => `<h2 id="${slugify(inner)}">${inner}</h2>`);
  // Block slots sit alone in their paragraph.
  html = html
    .replace(/<p>\{\{whoruns\}\}<\/p>/g, () => whoRuns(config, lang))
    .replace(/<p>\{\{jurisdiction\}\}<\/p>/g, () => (config.legal.jurisdiction ? `<p>${jurisdictionHtml(config, lang)}</p>` : ''));
  const o = config.offsite;
  const inline: Record<string, string> = {
    contact: contactHtml(config, lang),
    hosting: config.legal.hostingLocation ? ` ${tText(lang, 'legal.hosting', { place: config.legal.hostingLocation }, esc)}` : '',
    sessiondays: esc(String(config.sessionTtlDays)),
    backuphours: esc(String(config.backupIntervalHours)),
    keepdaily: esc(String(o.keepDaily)),
    keepweekly: esc(String(o.keepWeekly)),
    keepmonthly: esc(String(o.keepMonthly)),
  };
  html = html.replace(/\{\{([a-z]+)\}\}/g, (m, key: string) => inline[key] ?? m);

  // No "in progress" box: an unset operator detail is simply not shown.
  const notice = '';
  const date = config.legal.effectiveDate
    ? `<p class="legal-date">${tText(lang, 'legal.inEffect', { date: humanDate(config.legal.effectiveDate) }, esc)}</p>`
    : doc.updated
      ? `<p class="legal-date">${tText(lang, 'legal.lastChanged', { date: humanDate(doc.updated) }, esc)}</p>`
      : '';
  const other = `<p class="legal-other">${t(lang, page === 'privacy' ? 'legal.seeTermsHtml' : 'legal.seePrivacyHtml')}</p>`;
  // The h1 comes first; the date and the notice sit right under it.
  const h1End = html.indexOf('</h1>');
  const head = h1End === -1 ? '' : html.slice(0, h1End + 5);
  const rest = h1End === -1 ? html : html.slice(h1End + 5);
  const comment = doc.note ? `<!-- ${doc.note.replace(/--/g, '—')} -->\n` : '';
  return `${comment}<article class="legal" data-legal="${page}">
${head}
${date}
${notice}
${rest}
${other}
</article>`;
}

export async function readLegalDoc(page: LegalPage): Promise<LegalDoc> {
  const source = await readFile(path.join(legalContentDir(), `${page}.md`), 'utf8');
  return parseLegalSource(source);
}

/** One sentence each for search results and link previews, in the pages' own opening words (content/legal/): legal.description.*. */

/** The site's top-bar classes for SITE_NAV_LINKS, as client/site/*.html
 *  and src/school/render.ts write them: Help and Sign in drop out on a
 *  narrow screen, Start writing is the button. */
function navClass(href: string): string {
  if (href === '/studio') return 'btn-sm';
  return href === '/help' || href === '/studio?signin' ? 'nl opt' : 'nl';
}

/**
 * The legal pages in the public site's own shell (V, 2026-11-28: "these
 * pages need to follow the theme for the rest of the pages on Beuk"): the
 * marketing site's top bar and footer, /site/site.css and the self-hosted
 * /assets/fonts/fonts-site.css, as /features, /ramp and /school; the
 * sheet-of-paper look for the text is client/site/legal.css. The links are
 * src/warmth/pages.ts's SITE_NAV_LINKS and SITE_FOOT_LINKS (the same set as
 * the static pages), and the footer's quiet version words come from
 * site.css's .footline rule, as on every page that loads it. The article itself is
 * renderLegalBody's, word for word. No script, no inline style: the page
 * passes the Caddyfile's policy with room to spare.
 */
export function legalSitePage(config: Config, page: LegalPage, title: string, article: string, lang = 'en'): string {
  const canonical = `${config.appBaseUrl}/${page}`;
  const description = t(lang, `legal.description.${page}`);
  const pageTitle = `${title} — Beuk`;
  const nav = SITE_NAV.map(([href, key]) => `<a class="${navClass(href)}" href="${href}">${esc(t(lang, key))}</a>`).join('\n          ');
  const foot = SITE_FOOT.map(([href, key]) => `<a href="${href}">${esc(t(lang, key))}</a>`).join('\n            ');
  const home = escAttr(t(lang, 'site.shell.homeAria'));
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${esc(pageTitle)}</title>
    <meta name="description" content="${esc(description)}" />
    <link rel="canonical" href="${esc(canonical)}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:title" content="${esc(pageTitle)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${esc(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="/site/site.css" />
    <link rel="stylesheet" href="/site/legal.css" />
  </head>
  <body class="legal-page">
    <a class="skip" href="#top">${escText(t(lang, 'legal.skip'))}</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${home}">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${escText(t(lang, 'site.shell.tagline'))}</span>
        </a>
        <nav aria-label="${escAttr(t(lang, 'site.navAria'))}">
          ${nav}
        </nav>
      </div>
    </header>

    <main id="top">
      <div class="wrap">
${article}
      </div>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${home}">
              ${MARK.replace('width="24" height="31"', 'width="21" height="28"')}
              <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>${escText(t(lang, 'site.shell.footBlurb'))}</p>
          </div>
          <nav aria-label="${escAttr(t(lang, 'site.footAria'))}">
            ${foot}
          </nav>
        </div>
        <p class="footline">${escText(t(lang, 'legal.footline'))}</p>
      </div>
    </footer>
  </body>
</html>
`;
}

export async function renderLegalPage(page: LegalPage, config: Config, lang = 'en'): Promise<string> {
  const doc = await readLegalDoc(page);
  return legalSitePage(config, page, doc.title, renderLegalBody(page, doc, config, lang), lang);
}
