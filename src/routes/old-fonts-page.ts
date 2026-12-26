import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import { escAttr, escText, htmlLangAttrs, pickLang, siteStrings, t } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { assetHref } from '../warmth/asset-href.js';
import { clientDir, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';

/**
 * /old-fonts: rescues a book typed in an old Indian font (Shree-Lipi, Kruti Dev and fonts nobody has mapped). A visitor
 * chooses a PDF or Word file, sees its first pages as printed beside their text in Unicode, and can bring the whole book
 * into the studio. The reading is the studio's own import (src/legacy, src/legacy-import), in the same worker.
 *
 *   GET /old-fonts                  the page, in the visitor's language (words: src/i18n/site/oldfonts.json)
 *   GET /old-fonts/:lang            the same in one language, at an address of its own for search and for sharing; a parked
 *                                   language (OLD_FONTS_OPEN) redirects to the English one
 *   GET /old-fonts/old-fonts.css, .js, sample.js    its look, its script, its sample (client/old-fonts/)
 *   GET /old-fonts/reader.js        the worker (client/assets/legacyrescue.js) under a policy of its own
 *
 * The file never leaves the visitor's device, and the browser holds both halves to that:
 *   - the page may connect to nothing (`connect-src 'none'`: no fetch, no beacon, no socket);
 *   - the worker, which is given the file, needs the converter's data. A worker loaded from an address obeys the policy
 *     sent with it, so it comes from here and not from /assets: it may connect to those three files, by name, and to
 *     nothing else. Scripts and fonts load from this site alone, for both.
 */
export const OLD_FONTS_FEATURES = ['oldfonts'] as const;

export const OLD_FONTS_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ');

/** The converter's data, the only files the worker may fetch (src/legacy-import/worker.ts). */
const DATA_FILES = ['shapes.net', 'hi.lm', 'mr.lm'] as const;
/** `host`: the address the visitor used, since a policy names a single file only by its full address. */
export function readerCsp(host: string): string {
  return ["default-src 'none'", "script-src 'self'", "font-src 'self'", `connect-src ${DATA_FILES.map((f) => `${host}/assets/legacy/${f}`).join(' ')}`].join('; ');
}

/** What the page takes in: as many megabytes, and as many pages (the worker's own limit, src/legacy-import/worker.ts). */
export const LIMITS = { mb: 100, pages: 1500 } as const;

const ASKED = [
  ['oldfonts.ask.wrong.h3', 'oldfonts.ask.wrong.p'],
  ['oldfonts.ask.fonts.h3', 'oldfonts.ask.fonts.p'],
  ['oldfonts.ask.good.h3', 'oldfonts.ask.good.p'],
  ['oldfonts.ask.free.h3', 'oldfonts.ask.free.p'],
  ['oldfonts.ask.private.h3', 'oldfonts.ask.private.p'],
  ['oldfonts.ask.scripts.h3', 'oldfonts.ask.scripts.p'],
] as const;

/** The languages' own names; Hindi, Marathi and English stand at the top of the page, all of them at its foot. */
const NAMES: Record<string, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी', es: 'Español', fr: 'Français', de: 'Deutsch', it: 'Italiano', pt: 'Português', nl: 'Nederlands', pl: 'Polski', ru: 'Русский', tr: 'Türkçe', ar: 'العربية', ja: '日本語', 'zh-Hans': '简体中文' };
const FIRST = ['hi', 'mr', 'en'];

/**
 * The languages the page is open in, English first (V, 2026-12-26: English, Hindi and Marathi). The other translations in
 * oldfonts.json are parked: no address, menu, hreflang, sitemap line or browser setting leads to one, and /old-fonts/<parked>
 * goes to the English page. Adding a code here opens that language everywhere.
 */
export const OLD_FONTS_OPEN: string[] = ['en', 'hi', 'mr'];

/** The open languages the page has in full: each has its own address. */
export const oldFontsLangs = (): string[] => {
  const full = siteStrings().langsOf(OLD_FONTS_FEATURES);
  return OLD_FONTS_OPEN.filter((l) => full.includes(l));
};
/** English is /old-fonts itself for search; /old-fonts/en is for a reader whose browser asks for another language. */
export const oldFontsPath = (lang: string): string => (lang === 'en' ? '/old-fonts' : `/old-fonts/${lang}`);

/** The lines the script shows ('oldfonts.app.…'), in the page's language. */
function appWords(lang: string): Record<string, string> {
  const { packs } = siteStrings().tables;
  const out: Record<string, string> = {};
  for (const k of Object.keys(packs.en)) if (k.startsWith('oldfonts.app.')) out[k.slice('oldfonts.app.'.length)] = packs[lang]?.[k] ?? packs.en[k]!;
  return out;
}

function pageHtml(config: Config, lang: string): string {
  const w = (key: string) => escText(t(lang, key));
  const a = (key: string) => escAttr(t(lang, key));
  const langs = oldFontsLangs();
  const abs = (l: string) => escAttr(config.appBaseUrl + oldFontsPath(l));
  // the site's own links under this page's words for them: the shared chrome (site.json) is English only so far
  const label = (key: string) => w(key.replace(/^site\.link\./, 'oldfonts.nav.'));
  const lockup = (mark: string, more = '') => `<a class="lockup" href="${SITE_HOME_HREF}" aria-label="${a('oldfonts.nav.homeAria')}">
          ${mark}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>${more}
        </a>`;
  // with one language there is nothing to choose, and no menu for it
  const pick = (list: string[], cls: string) => (langs.length < 2 ? '' : `<nav class="${cls}" aria-label="${a('oldfonts.langs')}">
          ${list.filter((l) => langs.includes(l)).map((l) =>
    `<a href="/old-fonts/${l}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="page"' : ''}>${escText(NAMES[l] ?? l)}</a>`).join('\n          ')}
        </nav>`);
  // Data, not code: script-src leaves it alone. "<" is written so that no word in it can end the element.
  const data = JSON.stringify({
    lang, words: appWords(lang), reader: assetHref('/assets/legacyrescue.js').replace('/assets/legacyrescue.js', '/old-fonts/reader.js'), sample: assetHref('/old-fonts/sample.js'),
    root: '/assets/', limits: LIMITS, trialDays: config.trialDays,
  }).replace(/</g, '\\u003c');

  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${w('oldfonts.title')}</title>
    <meta name="description" content="${a('oldfonts.description')}" />
    <link rel="canonical" href="${abs(lang)}" />
    ${langs.length > 1 ? [...langs.map((l) => `<link rel="alternate" hreflang="${l}" href="${abs(l)}" />`), `<link rel="alternate" hreflang="x-default" href="${abs('en')}" />`].join('\n    ') : ''}
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${abs(lang)}" />
    <meta property="og:title" content="${a('oldfonts.title')}" />
    <meta property="og:description" content="${a('oldfonts.description')}" />
    <meta property="og:image" content="${escAttr(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="${assetHref('/site/site.css')}" />
    <link rel="stylesheet" href="${assetHref('/old-fonts/old-fonts.css')}" />
  </head>
  <body class="old-fonts">
    <a class="skip" href="#top">${w('oldfonts.skip')}</a>
    <header class="topbar">
      <div class="topbar-in">
        ${lockup(MARK, `\n          <span class="tagline">${w('oldfonts.nav.tagline')}</span>`)}
        <nav aria-label="${a('oldfonts.nav.site')}">
          ${SITE_NAV.map(([href, key]) => `<a class="${href === '/studio' ? 'btn-sm' : href === '/help' || href === '/studio?signin' ? 'nl opt' : 'nl'}" href="${href}">${label(key)}</a>`).join('\n          ')}
        </nav>
      </div>
    </header>

    <main id="top">
      <section class="wrap ask" id="ask">
        ${pick(FIRST, 'langs')}
        <h1>${w('oldfonts.h1')}</h1>
        <p class="lede">${w('oldfonts.lede')}</p>
        <div class="choose">
          <input class="file" type="file" id="file" multiple accept=".pdf,.docx,.doc,.ttf,.otf,application/pdf" disabled />
          <label class="btn" for="file">${w('oldfonts.choose')}</label>
          <p><span class="drop">${w('oldfonts.drop')} </span>${w('oldfonts.private')}</p>
        </div>
        <noscript><p class="no-script">${w('oldfonts.noScript')}</p></noscript>
      </section>

      <div id="status" class="sr" role="status"></div>
      <section class="wrap" id="busy" hidden></section>
      <section class="wrap" id="note" hidden></section>
      <div class="wrap" id="bench" hidden></div>

      <section class="wrap asked" aria-labelledby="asked-h">
        <h2 id="asked-h">${w('oldfonts.ask.h2')}</h2>
        <div class="asked-grid">
          ${ASKED.map(([h, p]) => `<div><h3>${w(h)}</h3><p>${w(p)}</p></div>`).join('\n          ')}
        </div>
      </section>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            ${lockup(MARK.replace('width="24" height="31"', 'width="21" height="28"'))}
            <p>${w('oldfonts.nav.blurb')}</p>
          </div>
          <nav aria-label="${a('oldfonts.nav.foot')}">
            ${SITE_FOOT.map(([href, key]) => `<a href="${href}">${label(key)}</a>`).join('\n            ')}
          </nav>
        </div>
        ${pick([...FIRST, ...langs.filter((l) => !FIRST.includes(l))], 'langs all')}
        <p class="footline">${w('oldfonts.footline')}</p>
      </div>
    </footer>
    <script type="application/json" id="old-fonts-data">${data}</script>
    <script type="module" src="${assetHref('/old-fonts/old-fonts.js')}"></script>
  </body>
</html>
`;
}

export function oldFontsPageRoutes(config: Config): Router {
  const router = Router();

  const file = (from: string, type: string, before?: (req: Request, res: Response) => void) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = await readFile(path.join(clientDir(), from), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      before?.(req, res);
      return res.type(type).send(body);
    } catch (err) {
      return next(err as Error);
    }
  };
  router.get('/old-fonts/old-fonts.css', file('old-fonts/old-fonts.css', 'css'));
  router.get('/old-fonts/old-fonts.js', file('old-fonts/old-fonts.js', 'application/javascript'));
  router.get('/old-fonts/sample.js', file('old-fonts/sample.js', 'application/javascript'));
  router.get('/old-fonts/reader.js', file('assets/legacyrescue.js', 'application/javascript', (req, res) => {
    const host = req.get('host') ?? '';
    // an address this cannot be sure of gets a worker that may fetch nothing: the page then says that it did not load
    res.setHeader('Content-Security-Policy', readerCsp(/^[a-z0-9.-]+(:\d+)?$/i.test(host) ? host : new URL(config.appBaseUrl).host));
  }));

  const send = (res: Response, lang: string) => {
    res.setHeader('Content-Security-Policy', OLD_FONTS_CSP);
    res.setHeader('Cache-Control', 'no-cache');
    return res.type('html').send(pageHtml(config, lang));
  };
  router.get(['/old-fonts', '/old-fonts/'], (req, res, next) => {
    try {
      return send(res, pickLang(req, res, OLD_FONTS_FEATURES, { secure: config.cookieSecure, only: OLD_FONTS_OPEN }).lang);
    } catch (err) {
      return next(err);
    }
  });
  router.get('/old-fonts/:lang', (req, res, next) => {
    try {
      const { lang } = req.params;
      if (oldFontsLangs().includes(lang)) return send(res, lang);
      // parked: 302, since the address is to come back. To /en, not the bare address, which might answer in Hindi
      return siteStrings().langsOf(OLD_FONTS_FEATURES).includes(lang) ? res.redirect(302, '/old-fonts/en') : next();
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
