import type { Config } from '../config.js';
import { MARK } from '../school/render.js';
import { escAttr, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { BRAND_SUBLINE, BRAND_VERSION, billingGateHtml, kofiJarHtml, supportBlocks, supportNavHtml, SITE_FOOT, SITE_ICON_HTML } from '../warmth/pages.js';
import { helpAssetUrl } from './assets.js';
import {
  ERROR_CATEGORIES,
  GUIDE_GROUPS,
  type Guide,
  type GuideBlock,
  type GuideSection,
  type HelpContent,
  type HelpError,
  type SaysLine,
} from './content.js';
import { humanDate, humanDateTimeUtc, sectionAnchor } from './render-util.js';
import type { SearchHit, SearchResult } from './search.js';
import type { ShelfStatus } from './status.js';

/**
 * Server-rendered Help pages (H1.4): /help/, /help/<slug>,
 * /help/errors, /help/errors/<code>, /help/search?q=. Everything a
 * reader needs is in the HTML — search, the error dictionary's rows
 * (native <details>) and the guide steps all work with JavaScript off;
 * client/help/help.js only adds the step ↔ pane highlighting, the
 * category filter, in-page search results and the theme toggle.
 *
 * Support contact (V, 2026-10-25): every line that names a person,
 * an address or a reply time renders ONLY when SUPPORT_EMAIL is
 * configured, and uses SUPPORT_NAME / SUPPORT_REPLY_PROMISE only when
 * those are set too. Unset means absent — no empty mailto, no promise.
 *
 * The pages' own words are src/i18n/site/help.json (and site.json for the
 * shared chrome); ctx.lang picks the language. The guides, the error
 * dictionary and the home page's cards are content (content/help/) and
 * stay as written.
 */

/* ==== BEUK:fonts ==== Self-hosted web fonts (client/assets/fonts/,
   served by Caddy's static handler at /assets/ for every path): no
   help page asks Google for anything. Literata, Karla and IBM Plex
   Mono in the weights this page always used; only the two faces on
   first paint (Literata headings, Karla text; Latin) are preloaded. */
export const FONTS_HREF = '/assets/fonts/fonts.css';
/** Literata 700 + italic 500: asked for by help and warmth pages, never by the studio. */
export const FONTS_HELP_HREF = '/assets/fonts/fonts-help.css';
export const HELP_FONT_PRELOADS = [
  '/assets/fonts/literata/literata-latin-normal-400_500_600_700.woff2',
  '/assets/fonts/karla/karla-latin-normal-400_500_600_700.woff2'
];
/* ==== /BEUK:fonts ==== */

/** The features (src/i18n/site/) the Help pages read. */
export const HELP_FEATURES = ['site', 'help'] as const;

export interface PageCtx {
  config: Config;
  content: HelpContent;
  status: ShelfStatus;
  /** The page's language (pickLang); English when absent. */
  lang?: string;
}

const langOf = (ctx: PageCtx) => ctx.lang ?? 'en';
const categoryName = (lang: string, id: string) => (ERROR_CATEGORIES.some((c) => c.id === id) ? t(lang, `help.category.${id}`) : id);
const groupName = (lang: string, id: string) => (GUIDE_GROUPS.some((g) => g.id === id) ? t(lang, `help.group.${id}`) : id);

/* ------------------------------ support ------------------------------ */

export function supportConfigured(config: Config): boolean {
  return Boolean(config.supportEmail);
}

/** The studio's own wording (top.homeport / top.homeportAria); /homeport redirects to the landing page. */
const homeportLink = (lang: string) => `<p class="homeport-link">${t(lang, 'help.homeportHtml')}</p>`;

function supportBlock(lang: string, config: Config): string {
  // No SUPPORT_EMAIL: no promise of a human. The section stays only for the Homeport link,
  // so /help/#support still lands somewhere and the page claims nothing it cannot back.
  if (!config.supportEmail) return `<section class="h-support" id="support" aria-label="${escAttr(t(lang, 'help.support.homeAria'))}">${homeportLink(lang)}</section>`;
  const email = esc(config.supportEmail);
  const promise = config.supportReplyPromise
    ? `<p>${tText(lang, 'help.support.promise', { promise: config.supportReplyPromise }, esc)}</p>`
    : `<p>${escText(t(lang, 'help.support.channel'))}</p>`;
  const intro = config.supportName ? tText(lang, 'help.support.introNamed', { name: config.supportName }, esc) : escText(t(lang, 'help.support.intro'));
  return `<section class="h-support" id="support" aria-labelledby="support-h">
      <p class="kicker accent">${escText(t(lang, 'help.support.kicker'))}</p>
      <h2 id="support-h">${escText(t(lang, 'help.support.heading'))}</h2>
      <p>${intro}</p>
      <p class="support-email"><a href="mailto:${email}">${email}</a></p>
      ${promise}
      <p class="muted small">${escText(t(lang, 'help.support.tips'))}</p>
      ${homeportLink(lang)}
    </section>`;
}

/** The no-results contact line — only when SUPPORT_EMAIL is set. */
function supportNoHit(lang: string, config: Config): string {
  if (!config.supportEmail) return '';
  const email = esc(config.supportEmail);
  return `<p>${config.supportName ? t(lang, 'help.noHit.supportNamedHtml', { name: esc(config.supportName), email }) : t(lang, 'help.noHit.supportHtml', { email })}</p>`;
}

/** The in-page results region; carries the server's contact line (or none) for help.js. */
function searchOut(lang: string, config: Config, inner = ''): string {
  const sup = supportNoHit(lang, config);
  return `<div class="search-out" data-search-out aria-live="polite"${sup ? ` data-support="${esc(sup)}"` : ''}>${inner}</div>`;
}

/* ------------------------------ status ------------------------------ */

function statusHeadline(lang: string, s: ShelfStatus): string {
  if (s.headline === 'down') return t(lang, 'help.status.down');
  if (s.headline === 'tidy') return t(lang, 'help.status.tidy');
  if (s.headline === 'partial') return t(lang, 'help.status.partial', { gaps: s.gaps.join('; ') });
  return t(lang, 'help.status.well');
}

function statusPill(lang: string, s: ShelfStatus): string {
  return `<a class="pill status-pill is-${s.headline}" href="/help/#status" title="${escAttr(t(lang, 'help.status.pillTitle'))}"><span class="dot" aria-hidden="true"></span>${esc(statusHeadline(lang, s))}</a>`;
}

/** One card of the server's reading: the part, its state and a note. The tone colours its mark as the harbour's key does:
    warn is "needs a look, or not set up"; none is a plain fact, neither good nor bad. */
type Row = [k: string, v: string, note: string, tone: 'ok' | 'warn' | 'bad' | ''];

function statusRows(lang: string, s: ShelfStatus): string {
  const rows: Row[] = [];
  const k = (id: string) => t(lang, `help.status.k.${id}`);
  rows.push([k('app'), t(lang, 'help.status.v.up'), t(lang, 'help.status.n.app'), 'ok']);
  rows.push([k('db'), t(lang, s.db === 'up' ? 'help.status.v.up' : 'help.status.v.down'), t(lang, s.db === 'up' ? 'help.status.n.dbUp' : 'help.status.n.dbDown'), s.db === 'up' ? 'ok' : 'bad']);
  if (s.queue) {
    const n = s.queue.queued + s.queue.running;
    rows.push(n === 0
      ? [k('jobs'), t(lang, 'help.status.v.idle'), t(lang, 'help.status.n.idle'), '']
      : [k('jobs'), t(lang, 'help.status.v.waiting', { count: n, n }), t(lang, 'help.status.n.queue', { running: s.queue.running, queued: s.queue.queued }), '']);
  } else rows.push([k('jobs'), t(lang, 'help.status.v.unknown'), t(lang, 'help.status.n.queueUnread'), 'warn']);
  rows.push([
    k('epubcheck'),
    t(lang, s.epubcheck === 'installed' ? 'help.status.v.installed' : 'help.status.v.notInstalled'),
    t(lang, s.epubcheck === 'installed' ? 'help.status.n.epubcheckOn' : 'help.status.n.epubcheckOff'),
    s.epubcheck === 'installed' ? 'ok' : 'warn',
  ]);
  if (s.selfChecks) {
    const pass = s.selfChecks.overall === 'pass';
    rows.push([
      k('selfChecks'),
      pass ? t(lang, 'help.status.v.passed') : t(lang, 'help.status.v.lastRun', { overall: s.selfChecks.overall }),
      t(lang, 'help.status.n.runs', { passed: s.selfChecks.passed, failed: s.selfChecks.failed, at: humanDateTimeUtc(s.selfChecks.at) }),
      pass ? 'ok' : 'bad',
    ]);
  } else if (s.selfChecksUnreadable) rows.push([k('selfChecks'), t(lang, 'help.status.v.unknown'), t(lang, 'help.status.n.historyUnread'), 'warn']);
  else if (s.db === 'up') rows.push([k('selfChecks'), t(lang, 'help.status.v.noneYet'), t(lang, 'help.status.n.noRun'), '']);
  else rows.push([k('selfChecks'), t(lang, 'help.status.v.unknown'), t(lang, 'help.status.n.dbNoAnswer'), 'warn']);
  return rows
    .map(([key, v, note, tone]) => `<li${tone ? ` class="is-${tone}"` : ''}><span class="k">${esc(key)}</span><span class="v">${esc(v)}</span><span class="note">${esc(note)}</span></li>`)
    .join('');
}

function statusBlock(lang: string, s: ShelfStatus): string {
  let line = t(lang, 'help.status.line', { headline: statusHeadline(lang, s) });
  if (s.headline === 'well') line += ` ${t(lang, 'help.status.upRunning')}`;
  if (s.selfChecks) {
    line += ` ${t(lang, s.selfChecks.overall === 'pass' ? 'help.status.lastPassed' : 'help.status.lastTidy', { date: humanDate(s.selfChecks.at) })}`;
  }
  /* BEUK:lighthouse — the harbour (client/help/lighthouse.js) reads
     /api/status/public itself; the server's own reading stays below it,
     opened by the script on a machine that cannot draw the scene. */
  return `<section class="h-status h-lighthouse" id="status" aria-labelledby="status-h">
      <div class="lh-head"><p class="kicker" id="status-h">${escText(t(lang, 'help.status.kicker'))}</p><button type="button" class="lh-meteor" id="lh-meteor" hidden>${escText(t(lang, 'help.status.meteor'))}</button></div>
      <figure class="lh-plate">
        <div class="lh-scene" id="lighthouse" data-status-url="/api/status/public" aria-hidden="true"><div class="tip" id="tip"></div></div>
        <figcaption class="lh-caption"><span>${escText(t(lang, 'help.status.plate'))}</span><span class="lh-hint">${escText(t(lang, 'help.status.hint'))}</span></figcaption>
      </figure>
      <div class="lh-legend"><span><i class="is-ok" aria-hidden="true"></i>${escText(t(lang, 'help.status.keyUp'))}</span><span><i class="is-warn" aria-hidden="true"></i>${escText(t(lang, 'help.status.keyLook'))}</span><span><i class="is-bad" aria-hidden="true"></i>${escText(t(lang, 'help.status.keyDown'))}</span></div>
      <div class="lh-now is-${s.headline}" id="lh-now">
        <p class="status-line" id="status-line">${esc(line)}</p>
        <p class="lh-since" id="lh-since"></p>
      </div>
      <details class="lh-reading" open>
        <summary>${escText(t(lang, 'help.status.reading'))}</summary>
        <p class="lh-read-at">${tText(lang, 'help.status.readAt', { at: humanDateTimeUtc(s.checkedAt) }, esc)}</p>
        <ul class="status-rows">${statusRows(lang, s)}</ul>
      </details>
      <script src="/assets/vendor/three.r128.min.js" integrity="sha512-dLxUelApnYxpLt6K2iomGngnHO83iUvZytA3YjDUCjT0HDOHKXnVYdf3hU4JjM8uEhxf9nD1/ey98U3t2vZ0qQ==" crossorigin="anonymous" defer></script>
      <script src="${helpAssetUrl('lighthouse.js')}" defer></script>
    </section>`;
}

/* ------------------------------ chrome ------------------------------ */

/** Link previews (Open Graph + Twitter card) for a Help page: its own title
 *  and description over the site's one preview image (client/site/og.png),
 *  as absolute URLs on APP_BASE_URL — a preview never fetches a relative one. */
export function linkPreviewTags(config: Config, title: string, description?: string): string {
  const img = `${config.appBaseUrl}/site/og.png`;
  return [
    '<meta property="og:type" content="website" />',
    '<meta property="og:site_name" content="Beuk" />',
    `<meta property="og:title" content="${esc(title)}" />`,
    description ? `<meta property="og:description" content="${esc(description)}" />` : '',
    `<meta property="og:image" content="${esc(img)}" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ]
    .filter(Boolean)
    .join('\n    ');
}

/** The way back to Beuk's home page, first in the header of every page that wears it, with the studio button's own anchor. */
const homeportNav = (lang: string) =>
  `<a class="nav-homeport" href="/homeport" aria-label="${escAttr(t(lang, 'help.nav.homeportAria'))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22V8"/><path d="M5 12H2a10 10 0 0 0 20 0h-3"/><circle cx="12" cy="5" r="3"/></svg>${escText(t(lang, 'help.nav.homeport'))}</a>`;

export function chrome(
  ctx: PageCtx,
  opts: { title: string; description?: string; active?: 'guides' | 'errors' | 'search' | 'changelog' | 'roadmap' | null; body: string; wide?: boolean; status?: number },
): string {
  const { config, status } = ctx;
  const lang = langOf(ctx);
  const nav = [
    ['guides', '/help/', 'help.nav.guides'],
    ['errors', '/help/errors', 'help.nav.errors'],
    ['search', '/help/search', 'help.nav.search'],
  ]
    .map(([id, href, key]) => `<a href="${href}"${opts.active === id ? ' aria-current="page"' : ''}>${escText(t(lang, key!))}</a>`)
    .join('');
  const footLinks: string[] = [];
  if (config.supportEmail) footLinks.push(`<a href="mailto:${esc(config.supportEmail)}">${esc(config.supportEmail)}</a>`);
  footLinks.push(`<a href="/help/#founders">${escText(t(lang, 'help.foot.founders'))}</a>`);
  // The full site link set (same as every other page), so Help never strands a reader.
  for (const [href, key] of SITE_FOOT) footLinks.push(`<a href="${href}">${escText(t(lang, key))}</a>`);
  // Which Beuk this is: plain text closing the row, in the footer's own muted colour.
  footLinks.push(`<span>${esc(BRAND_VERSION)}</span>`);
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <title>${esc(opts.title)}</title>
    ${opts.description ? `<meta name="description" content="${esc(opts.description)}" />` : ''}
    ${linkPreviewTags(config, opts.title, opts.description)}
    <script src="${helpAssetUrl('theme.js')}"></script>
    ${SITE_ICON_HTML}
    ${HELP_FONT_PRELOADS.map((u) => `<link rel="preload" href="${u}" as="font" type="font/woff2" crossorigin />`).join('\n    ')}
    <link rel="stylesheet" href="${FONTS_HREF}" />
    <link rel="stylesheet" href="${FONTS_HELP_HREF}" />
    <link rel="stylesheet" href="${helpAssetUrl('help.css')}" />
    ${billingGateHtml(config)}
  </head>
  <body class="help">
    <a class="skip" href="#main">${escText(t(lang, 'help.skip'))}</a>
    <header class="hh">
      <div class="hh-in">
        <a class="brand" href="/help/" aria-label="${escAttr(t(lang, 'help.brandAria'))}">
          ${MARK.replace('width="24" height="31"', 'width="28" height="36"')}
          <span class="brand-txt"><span class="brand-name">beuk</span><span class="brand-sub"><span class="subbrand">${esc(BRAND_SUBLINE)}</span> · ${escText(t(lang, 'help.brandSub'))}</span></span>
        </a>
        <span class="brand-div" aria-hidden="true"></span>
        <nav class="hh-nav" aria-label="${escAttr(t(lang, 'help.nav.aria'))}">${homeportNav(lang)}${nav}<a href="/ramp">${escText(t(lang, 'help.nav.showcase'))}</a><a href="/changelog"${opts.active === 'changelog' ? ' aria-current="page"' : ''}>${escText(t(lang, 'site.link.changelog'))}</a><a href="/roadmap"${opts.active === 'roadmap' ? ' aria-current="page"' : ''}>${escText(t(lang, 'site.link.roadmap'))}</a>${supportNavHtml(config, lang)}</nav>
        <div class="hh-right">
          ${statusPill(lang, status)}
          <button class="theme-btn" type="button" data-theme-toggle hidden>${escText(t(lang, 'help.theme.candlelight'))}</button>
          <a class="open-studio" href="/studio">${escText(t(lang, 'site.openStudio'))}</a>
        </div>
      </div>
    </header>
    <main id="main" class="${opts.wide ? 'h-main wide' : 'h-main'}">
${opts.body}
    </main>
    <footer class="hf">
      <div class="hf-in">
        <p class="foot-note">${esc(t(lang, 'site.brandFootnote'))}</p>
        <span class="hf-links">${footLinks.join('')}</span>
      </div>
      ${kofiJarHtml(config, lang)}
    </footer>
    <script src="${helpAssetUrl('help.js')}" defer></script>
  </body>
</html>
`;
}

/* ------------------------------ search ------------------------------ */

export function searchForm(q = '', opts: { big?: boolean; autofocus?: boolean; lang?: string } = {}): string {
  const lang = opts.lang ?? 'en';
  return `<form class="h-search${opts.big ? ' big' : ''}" action="/help/search" method="post" role="search" data-help-search>
      <label class="sr" for="help-q">${escText(t(lang, 'help.search.label'))}</label>
      <span class="prompt" aria-hidden="true">›</span>
      <textarea id="help-q" name="q" rows="1" maxlength="20000" spellcheck="false" placeholder="${escAttr(t(lang, 'help.search.placeholder'))}"${opts.autofocus ? ' autofocus' : ''}>${esc(q)}</textarea>
      <button type="button" class="clear" data-search-clear hidden>${escText(t(lang, 'help.search.clear'))}</button>
      <button type="submit" class="go">${escText(t(lang, 'help.search.go'))}</button>
    </form>`;
}

function suggestionChips(ctx: PageCtx): string {
  return `<div class="chips"><span class="muted">${escText(t(langOf(ctx), 'help.search.try'))}</span>${ctx.content.home.suggestions
    .map((s) => `<a class="chip${s.mono ? ' mono' : ''}" href="/help/search?q=${encodeURIComponent(s.label)}" data-q="${esc(s.label)}">${esc(s.label)}</a>`)
    .join('')}</div>`;
}

function snippetHtml(s: string): string {
  return esc(s).replace(/«/g, '<mark>').replace(/»/g, '</mark>');
}

function hitRow(lang: string, h: SearchHit, logId: string | null): string {
  const data = `data-ref="${esc(h.kind === 'error' ? h.ref : h.ref)}"${logId ? ` data-log="${esc(logId)}"` : ''}`;
  const how = h.match === 'code' ? t(lang, 'help.hit.matched', { code: h.matchedCode }) : h.match === 'similar' ? t(lang, 'help.hit.similar') : '';
  if (h.kind === 'error') {
    return `<a class="hit err" href="${esc(h.url)}" ${data}><span class="code">${esc(h.code ?? '')}</span><span class="t">${esc(h.title)}</span>${how ? `<span class="how">${esc(how)}</span>` : ''}<span class="snip">${snippetHtml(h.snippet)}</span></a>`;
  }
  return `<a class="hit" href="${esc(h.url)}" ${data}><span class="t">${esc(h.title)}</span>${how ? `<span class="how">${esc(how)}</span>` : ''}<span class="snip">${snippetHtml(h.snippet)}</span></a>`;
}

export function resultsHtml(ctx: PageCtx, r: SearchResult): string {
  if (!r.q) return '';
  const lang = langOf(ctx);
  const parts: string[] = [];
  if (r.codes.length) parts.push(`<p class="muted small">${t(lang, 'help.results.codesHtml', { codes: r.codes.map((c) => `<code>${esc(c)}</code>`).join(' ') })}</p>`);
  const group = (key: string, hits: SearchHit[]) =>
    hits.length ? `<div class="hits"><p class="kicker">${escText(t(lang, key))} · ${hits.length}</p><div class="hit-list">${hits.map((h) => hitRow(lang, h, r.logId)).join('')}</div></div>` : '';
  parts.push(group('help.results.errors', r.errors), group('help.results.guides', r.guides), group('help.results.sections', r.sections));
  if (!r.total) {
    parts.push(
      `<div class="no-hits"><p>${escText(t(lang, 'help.results.none'))}</p><p class="muted small">${escText(t(lang, 'help.results.logged'))}</p>${supportNoHit(lang, ctx.config)}</div>`,
    );
  }
  return `<div class="results" data-total="${r.total}">${parts.join('')}</div>`;
}

/* --------------------------- error dictionary --------------------------- */

const SAYS_FROM: Record<SaysLine['from'], string> = {
  epubcheck: 'help.says.epubcheck',
  validator: 'help.says.validator',
  server: 'help.says.server',
  studio: 'help.says.studio',
  store: 'help.says.store',
};

function youMightSee(lang: string, e: HelpError): string {
  if (e.maps.epubcheck.length) return e.maps.epubcheck.slice(0, 2).join(' · ') + (e.maps.epubcheck.length > 2 ? ' …' : '');
  if (e.maps.http.length) return 'HTTP ' + e.maps.http.map((h) => h.status).join(' · ');
  if (e.maps.store.length) return e.maps.store.join(' · ');
  if (e.maps.validator.length) return t(lang, 'help.see.validator');
  if (e.says.length) return t(lang, SAYS_FROM[e.says[0].from]);
  return '—';
}

function saysBox(lang: string, e: HelpError, limit = 99): string {
  if (!e.says.length) return `<p class="muted small">${escText(t(lang, 'help.says.none'))}</p>`;
  return `<ul class="says-list">${e.says
    .slice(0, limit)
    .map((s) => `<li><span class="from">${esc(t(lang, SAYS_FROM[s.from]))}${s.code && s.from === 'epubcheck' ? ' ' + esc(s.code) : ''}</span><span class="says">${esc(s.text)}</span></li>`)
    .join('')}</ul>`;
}

function errorRows(ctx: PageCtx, open: string | null = null): string {
  const lang = langOf(ctx);
  return ctx.content.errors
    .map((e) => {
      const g = ctx.content.guideBySlug.get(e.guide);
      return `<details class="err-row" data-cat="${esc(e.category)}" id="${esc(e.code)}"${open === e.code ? ' open' : ''}>
        <summary><span class="c-code">${esc(e.code)}</span><span class="c-see">${esc(youMightSee(lang, e))}</span><span class="c-title">${esc(e.title)}</span><span class="c-cat">${esc(categoryName(lang, e.category))}</span></summary>
        <div class="err-body">
          <div class="eb-a">${saysBox(lang, e, 3)}<p class="cause"><b>${escText(t(lang, 'help.err.whatHappenedLead'))}</b> ${esc(e.cause)}</p></div>
          <div class="eb-b"><p class="kicker">${escText(t(lang, 'help.err.workThrough'))}</p><ol>${e.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
            <p class="links">${g ? `<a href="/help/${esc(g.slug)}">${tText(lang, 'help.err.read', { title: g.title }, esc)}</a>` : ''}<a href="/help/errors/${esc(e.code)}">${escText(t(lang, 'help.err.fullEntry'))}</a></p></div>
        </div>
      </details>`;
    })
    .join('');
}

function categoryChips(ctx: PageCtx): string {
  const lang = langOf(ctx);
  const used = new Set(ctx.content.errors.map((e) => e.category));
  return `<div class="cat-chips" data-cat-filter hidden role="group" aria-label="${escAttr(t(lang, 'help.cat.filterAria'))}"><button type="button" class="chip on" data-cat="all" aria-pressed="true">${escText(t(lang, 'help.cat.all'))}</button>${ERROR_CATEGORIES.filter((c) => used.has(c.id))
    .map((c) => `<button type="button" class="chip" data-cat="${esc(c.id)}" aria-pressed="false">${esc(categoryName(lang, c.id))}</button>`)
    .join('')}</div>`;
}

function errorTable(ctx: PageCtx): string {
  const lang = langOf(ctx);
  const total = ctx.content.errors.length;
  const more = t(lang, 'help.table.openAll');
  /* The tools work in the page (client/help/help.js shows them), so a reader without scripts never meets a dead box. */
  return `<div class="err-tools" data-err-tools hidden>
        <input class="err-search" type="search" data-err-search autocomplete="off" aria-label="${escAttr(t(lang, 'help.table.filter'))}" placeholder="${escAttr(t(lang, 'help.table.filterPh'))}" />
        <span class="err-count" data-err-count role="status" data-words="${escAttr(t(lang, 'help.table.count'))}">${escText(t(lang, 'help.table.count', { shown: total, total }))}</span>
        <button type="button" class="err-toggle" data-err-toggle aria-pressed="false" data-more="${escAttr(more)}" data-less="${escAttr(t(lang, 'help.table.closeAll'))}">${escText(more)}</button>
      </div>
      <div class="err-table">
        <div class="err-head" aria-hidden="true"><span class="c-code">${escText(t(lang, 'help.table.beuk'))}</span><span class="c-see">${escText(t(lang, 'help.table.see'))}</span><span class="c-title">${escText(t(lang, 'help.table.means'))}</span><span class="c-cat">${escText(t(lang, 'help.table.area'))}</span></div>
        ${errorRows(ctx)}
      </div>
      <p class="err-empty" data-err-empty hidden>${t(lang, 'help.table.noneHtml')}</p>`;
}

/* ------------------------------ home ------------------------------ */

function guideIndex(ctx: PageCtx): string {
  const lang = langOf(ctx);
  return GUIDE_GROUPS.map(
    (grp) => `<div class="g-col"><p class="g-col-h">${esc(groupName(lang, grp.id))}</p>${ctx.content.guides
      .filter((g) => g.group === grp.id)
      .map(
        (g) =>
          `<a class="g-item" href="/help/${esc(g.slug)}"><span class="g-t">${esc(g.title)}${g.isNew ? `<span class="new">${escText(t(lang, 'help.new'))}</span>` : ''}</span><span class="g-b">${esc(g.blurb)}</span></a>`,
      )
      .join('')}</div>`,
  ).join('');
}

const founders = (lang: string) => `<section class="h-founders" id="founders" aria-labelledby="founders-h">
      <h2 id="founders-h">${escText(t(lang, 'help.founders.heading'))}</h2>
      <p>${escText(t(lang, 'help.founders.body'))}</p>
      <form id="founders-form" class="founders-form">
        <label>${escText(t(lang, 'help.founders.name'))} <input name="name" required maxlength="80" /></label>
        <label>${escText(t(lang, 'help.founders.email'))} <input name="email" type="email" required maxlength="254" /></label>
        <label class="wide">${escText(t(lang, 'help.founders.about'))} <input name="about" required maxlength="500" placeholder="${escAttr(t(lang, 'help.founders.aboutPlaceholder'))}" /></label>
        <p><button type="submit">${escText(t(lang, 'help.founders.submit'))}</button></p>
        <p id="founders-result" role="status"></p>
      </form>
      <noscript><p class="muted small">${escText(t(lang, 'help.founders.noScript'))}</p></noscript>
    </section>`;

export function renderHome(ctx: PageCtx): string {
  const lang = langOf(ctx);
  const paths = ctx.content.home.paths
    .map(
      (p) => `<div class="path-card"><span class="kicker gold mono">${esc(p.kicker)}</span><h3>${esc(p.title)}</h3><div class="path-links">${p.links
        .map((l) => `<a href="${esc(l.href)}"><span>${esc(l.label)}</span><span aria-hidden="true">→</span></a>`)
        .join('')}</div></div>`,
    )
    .join('');
  const body = `<div class="home">
    <section class="hero">
      <p class="kicker gold">${escText(t(lang, 'help.home.kicker'))}</p>
      <h1>${escText(t(lang, 'help.home.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'help.home.lede'))}</p>
    </section>
    <section class="search-wrap" id="search" aria-label="${escAttr(t(lang, 'help.home.searchAria'))}">
      ${searchForm('', { big: true, lang })}
      ${suggestionChips(ctx)}
      ${searchOut(lang, ctx.config)}
    </section>
    ${statusBlock(lang, ctx.status)}
    <section class="h-sec">
      <h2>${escText(t(lang, 'help.home.startHeading'))}</h2>
      <p class="sub">${escText(t(lang, 'help.home.startSub'))}</p>
      <div class="paths">${paths}</div>
    </section>
    <section class="h-sec" id="guides">
      <div class="sec-head"><h2>${escText(t(lang, 'help.home.guidesHeading'))}</h2><span class="muted">${escText(t(lang, 'help.home.guidesSub'))}</span></div>
      <div class="g-cols">${guideIndex(ctx)}</div>
    </section>
    <section class="h-sec" id="codes">
      <div class="sec-head"><div><h2>${escText(t(lang, 'help.dict.name'))}</h2><p class="sub">${t(lang, 'help.dict.introHtml')}</p></div>${categoryChips(ctx)}</div>
      ${errorTable(ctx)}
    </section>
    <section class="h-sec duo">
      ${supportBlock(lang, ctx.config)}
    </section>
    ${founders(lang)}
  </div>`;
  return chrome(ctx, { title: t(lang, 'help.home.title'), description: t(lang, 'help.home.description'), active: 'guides', body });
}

/* ------------------------------ guide ------------------------------ */

function codeChips(codes: string[]): string {
  return codes.length ? `<span class="code-chips">${codes.map((c) => `<a class="mono" href="/help/errors/${esc(c)}">${esc(c)}</a>`).join(' · ')}</span>` : '';
}

function blockHtml(lang: string, b: GuideBlock, g: Guide): string {
  if (b.kind === 'p') return `<p>${b.html}</p>`;
  if (b.kind === 'says') return `<p class="says">${esc(b.text)}</p>`;
  const items = b.items
    .map((it) => {
      const paneAttrs = it.pane ? ` data-pane="${esc(it.pane)}" data-hl="${esc(it.highlight.join('|'))}"` : '';
      const label = it.pane ? g.panes.find((p) => p.id === it.pane)?.label : null;
      const inner = `<span class="li-t">${it.html}</span>${codeChips(it.codes)}`;
      return it.pane
        ? `<li class="pick"${paneAttrs}>${inner}<button type="button" class="see" data-pick>${tText(lang, 'help.guide.showIn', { label: label ?? it.pane }, esc)}</button></li>`
        : `<li>${inner}</li>`;
    })
    .join('');
  return `<${b.kind} class="${b.kind === 'ul' ? 'plain-list' : 'num-list'}">${items}</${b.kind}>`;
}

function sectionHtml(lang: string, sec: GuideSection, g: Guide, level: 'h2' | 'h3' = 'h2'): string {
  const id = sectionAnchor(sec.heading);
  return `<section class="g-sec" id="${esc(id)}"><${level}>${esc(sec.heading)}</${level}>${sec.blocks.map((b) => blockHtml(lang, b, g)).join('')}</section>`;
}

function paneHtml(lang: string, g: Guide): string {
  if (!g.panes.length) return '';
  const tabs = g.panes
    .map((p, i) => `<button type="button" role="tab" id="tab-${esc(p.id)}" aria-controls="pane-${esc(p.id)}" aria-selected="${i === 0}" data-tab="${esc(p.id)}">${esc(p.label)}</button>`)
    .join('');
  const panes = g.panes
    .map(
      (p, i) => `<div class="pane" role="tabpanel" id="pane-${esc(p.id)}" aria-labelledby="tab-${esc(p.id)}" data-pane-id="${esc(p.id)}"${i === 0 ? '' : ' data-start-hidden'}>
          <p class="pane-cap"><span>${esc(p.caption)}</span></p>
          <div class="pane-lines" tabindex="0">${p.lines.map((l, n) => `<div class="ln" data-n="${n + 1}"><span class="n">${n + 1}</span><span class="t">${esc(l) || ' '}</span></div>`).join('')}</div>
          <p class="pane-foot"><b>${escText(t(lang, 'help.pane.excerpt'))}</b> ${esc(p.source)}</p>
        </div>`,
    )
    .join('');
  return `<aside class="g-pane" aria-label="${escAttr(t(lang, 'help.pane.aria'))}">
      <div class="pane-box"><div class="pane-tabs" role="tablist" data-tabs hidden>${tabs}</div>${panes}</div>
    </aside>`;
}

function guideNav(ctx: PageCtx, current: string): string {
  const lang = langOf(ctx);
  return `<nav class="g-nav" aria-label="${escAttr(t(lang, 'help.guideNav.aria'))}"><a class="back" href="/help/">${escText(t(lang, 'help.guideNav.back'))}</a>${GUIDE_GROUPS.map(
    (grp) =>
      `<p class="g-nav-h">${esc(groupName(lang, grp.id))}</p>${ctx.content.guides
        .filter((g) => g.group === grp.id)
        .map((g) => `<a href="/help/${esc(g.slug)}"${g.slug === current ? ' aria-current="page"' : ''}>${esc(g.title)}</a>`)
        .join('')}`,
  ).join('')}<p class="g-nav-h">${escText(t(lang, 'help.reference'))}</p><a href="/help/errors">${escText(t(lang, 'help.dict.name'))}</a></nav>`;
}

export function renderGuide(ctx: PageCtx, g: Guide): string {
  const lang = langOf(ctx);
  const hasTech = g.steps.some((s) => s.tech);
  const steps = g.steps.length
    ? `<section class="g-sec" id="steps"><h2>${escText(t(lang, 'help.guide.steps'))}</h2><ol class="steps">${g.steps
        .map((s, i) => {
          const label = s.pane ? g.panes.find((p) => p.id === s.pane)?.label ?? s.pane : null;
          return `<li class="step${s.pane ? ' pick' : ''}"${s.pane ? ` data-pane="${esc(s.pane)}" data-hl="${esc(s.highlight.join('|'))}"` : ''}><span class="num" aria-hidden="true">${i + 1}</span><span class="st"><span class="st-t">${s.html}</span>${
            s.techHtml ? `<span class="tech">${s.techHtml}</span>` : ''
          }${s.pane ? `<button type="button" class="see" data-pick>${tText(lang, 'help.guide.showInStep', { label: label! }, esc)}</button>` : ''}</span></li>`;
        })
        .join('')}</ol></section>`
    : '';
  const trouble = g.troubleshooting.length
    ? `<div class="trouble">${g.troubleshooting.map((s) => sectionHtml(lang, s, g)).join('')}</div>`
    : '';
  const related = g.related
    .map((r) => ctx.content.guideBySlug.get(r))
    .filter((x): x is Guide => Boolean(x));
  const relatedHtml = related.length
    ? `<div class="related"><p class="kicker">${escText(t(lang, 'help.guide.related'))}</p>${related.map((r) => `<a href="/help/${esc(r.slug)}">${esc(r.title)}</a>`).join('')}</div>`
    : '';
  const detail = escText(t(lang, 'help.guide.detail'));
  const article = `<article class="g-art">
      <p class="kicker gold">${tText(lang, 'help.guide.kicker', { group: groupName(lang, g.group) }, esc)}${g.isNew ? ` <span class="new">${escText(t(lang, 'help.new'))}</span>` : ''}</p>
      <h1>${esc(g.title)}</h1>
      ${g.lede.map((l) => `<p class="lede">${l.html}</p>`).join('')}
      <div class="g-meta">${hasTech ? `<span class="muted">${detail}</span><div class="seg" data-detail hidden role="group" aria-label="${escAttr(t(lang, 'help.guide.detail'))}"><button type="button" data-detail-set="plain" aria-pressed="false">${escText(t(lang, 'help.guide.plain'))}</button><button type="button" data-detail-set="tech" aria-pressed="true">${escText(t(lang, 'help.guide.tech'))}</button></div>` : ''}<span class="g-time">${tText(lang, 'help.guide.time', { n: g.readMinutes, date: humanDate(g.updated) }, esc)}</span></div>
      ${steps}
      ${g.explanation.map((s) => sectionHtml(lang, s, g)).join('')}
      ${trouble}
      ${relatedHtml}
    </article>`;
  const body = `<div class="g-page${g.panes.length ? ' has-pane' : ''}">
    ${guideNav(ctx, g.slug)}
    ${supportBlocks(article, ctx.config)}
    ${paneHtml(lang, g)}
  </div>`;
  return chrome(ctx, { title: t(lang, 'help.guide.title', { title: g.title }), description: g.blurb, active: 'guides', body, wide: true });
}

/* ------------------------------ errors ------------------------------ */

export function renderErrorsIndex(ctx: PageCtx): string {
  const lang = langOf(ctx);
  const body = `<div class="errs">
    <section class="hero slim">
      <p class="kicker gold">${escText(t(lang, 'help.reference'))}</p>
      <h1>${escText(t(lang, 'help.dict.name'))}</h1>
      <p class="lede">${t(lang, 'help.dict.introHtml')}</p>
    </section>
    <section class="search-wrap">${searchForm('', { lang })}${searchOut(lang, ctx.config)}</section>
    <section class="h-sec tight">${categoryChips(ctx)}${errorTable(ctx)}</section>
  </div>`;
  return chrome(ctx, { title: t(lang, 'help.errors.title'), description: t(lang, 'help.errors.description'), active: 'errors', body });
}

export function renderErrorPage(ctx: PageCtx, e: HelpError): string {
  const lang = langOf(ctx);
  const g = ctx.content.guideBySlug.get(e.guide);
  const mapRows: string[] = [];
  const th = (key: string) => `<th>${escText(t(lang, key))}</th>`;
  if (e.maps.epubcheck.length) mapRows.push(`<tr>${th('help.map.epubcheck')}<td>${e.maps.epubcheck.map((c) => `<code>${esc(c)}</code>`).join(' ')}</td></tr>`);
  if (e.maps.validator.length) mapRows.push(`<tr>${th('help.map.validator')}<td>${e.maps.validator.map((c) => `<code>${esc(c)}</code>`).join(' ')}</td></tr>`);
  if (e.maps.http.length) mapRows.push(`<tr>${th('help.map.http')}<td>${e.maps.http.map((h) => `<code>${h.status}</code> ${esc(h.route)}`).join('<br />')}</td></tr>`);
  if (e.maps.store.length) mapRows.push(`<tr>${th('help.map.store')}<td>${e.maps.store.map((s) => esc(s)).join(', ')}</td></tr>`);
  const severity = ['error', 'warning', 'info'].includes(e.severity) ? t(lang, `help.severity.${e.severity}`) : e.severity;
  const email = ctx.config.supportEmail ? esc(ctx.config.supportEmail) : '';
  const stuck = ctx.config.supportName
    ? t(lang, 'help.error.stuckNamedHtml', { name: esc(ctx.config.supportName), email, code: esc(e.code) })
    : t(lang, 'help.error.stuckHtml', { email, code: esc(e.code) });
  const body = `<div class="err-page">
    <p class="crumbs"><a href="/help/">${escText(t(lang, 'help.crumb.help'))}</a> / <a href="/help/errors">${escText(t(lang, 'help.crumb.dict'))}</a> / <span>${esc(e.code)}</span></p>
    <p class="err-chips"><span class="code-chip">${esc(e.code)}</span><span class="chip ghost">${esc(categoryName(lang, e.category))}</span><span class="chip ghost">${esc(severity)}</span></p>
    <h1>${esc(e.title)}</h1>
    <div class="err-cols">
      <div>
        <h2>${escText(t(lang, 'help.table.see'))}</h2>
        ${saysBox(lang, e)}
        <h2>${escText(t(lang, 'help.err.whatHappened'))}</h2>
        <p class="cause big">${esc(e.cause)}</p>
      </div>
      <div>
        <h2>${escText(t(lang, 'help.err.workThrough'))}</h2>
        <ol class="num-list">${e.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
        ${g ? `<p><a class="strong" href="/help/${esc(g.slug)}">${tText(lang, 'help.err.read', { title: g.title }, esc)}</a></p>` : ''}
        ${mapRows.length ? `<h2>${escText(t(lang, 'help.err.mapsTo'))}</h2><table class="maps">${mapRows.join('')}</table>` : ''}
        <h2>${escText(t(lang, 'help.err.sources'))}</h2>
        <ul class="sources">${e.sources.map((s) => `<li>${/^https:\/\//.test(s) ? linkify(s) : esc(s)}</li>`).join('')}</ul>
      </div>
    </div>
    ${supportConfigured(ctx.config) ? `<p class="muted small">${stuck}</p>` : ''}
  </div>`;
  return chrome(ctx, { title: t(lang, 'help.error.title', { code: e.code, title: e.title }), description: e.cause, active: 'errors', body });
}

function linkify(s: string): string {
  const m = /^(https:\/\/\S+)(.*)$/.exec(s)!;
  return `<a href="${esc(m[1])}" rel="noopener noreferrer">${esc(m[1])}</a>${esc(m[2])}`;
}

export function renderSearchPage(ctx: PageCtx, r: SearchResult, limited: { retryAfterSec: number } | null): string {
  const lang = langOf(ctx);
  const out = limited
    ? `<p class="no-hits">${escText(t(lang, 'help.search.limited', { count: limited.retryAfterSec, n: limited.retryAfterSec }))}</p>`
    : r.q
      ? resultsHtml(ctx, r)
      : `<p class="muted">${escText(t(lang, 'help.search.hint'))}</p>`;
  const body = `<div class="search-page">
    <section class="hero slim">
      <p class="kicker gold">${escText(t(lang, 'help.search.kicker'))}</p>
      <h1>${escText(t(lang, r.q ? 'help.search.results' : 'help.search.heading'))}</h1>
    </section>
    <section class="search-wrap">${searchForm(r.q, { big: true, lang })}${suggestionChips(ctx)}${searchOut(lang, ctx.config, out)}</section>
  </div>`;
  return chrome(ctx, { title: r.q ? t(lang, 'help.search.titleQ', { q: r.q.slice(0, 60) }) : t(lang, 'help.search.title'), active: 'search', body });
}

export function renderNotFound(ctx: PageCtx, what: string): string {
  const lang = langOf(ctx);
  const body = `<div class="err-page"><h1>${escText(t(lang, 'help.notFound.heading'))}</h1><p class="lede">${esc(what)}</p><p><a href="/help/">${escText(t(lang, 'help.notFound.allGuides'))}</a> · <a href="/help/errors">${escText(t(lang, 'help.dict.name'))}</a></p>${searchForm('', { lang })}</div>`;
  return chrome(ctx, { title: t(lang, 'help.notFound.title'), body });
}
