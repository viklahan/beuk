import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import { escAttr, escText, htmlLangAttrs, pickLang, siteStrings, t } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { assetHref } from '../warmth/asset-href.js';
import { clientDir, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';

/**
 * /aris: what Aris, Beuk's own editor, does, said as simply as it can be (V, 2026-12-29). The first screen is her panel at
 * work on a made-up page: three findings, the same buttons and words as in the studio (src/i18n/strings/ariseditor.json).
 * It is a demonstration written into the page, not her engine, and it says the page is made up.
 *
 *   GET /aris               the page (words: src/i18n/site/arispage.json)
 *   GET /aris/aris.css, .js its look and its script (client/aris/)
 *   GET /aris/cards/1..6    a picture: content/aris/cards/card-<n>.webp/.jpg/.jpeg/.png, or a built-in SVG placeholder,
 *                           never a broken image. The page uses the first.
 *
 * She uses no key, so none of this depends on ARIS_ENABLED, which is the switch of the key-based tools (/byok).
 */
export const ARIS_PAGE_FEATURES = ['site', 'arispage'] as const;

/** The page asks nothing of any server, its own included, and its policy holds it to that. */
export const ARIS_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ');

const CARD_EXTS = ['webp', 'jpg', 'jpeg', 'png'] as const;
const CARD_TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const cardsDir = () => path.join(clientDir(), '..', 'content', 'aris', 'cards');

/** The placeholder: the laurel sprig, faint, on nothing — legible on
 *  Paper and Candlelight alike until the real art lands. */
const CARD_PLACEHOLDER = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400" width="600" height="400">
  <rect width="600" height="400" fill="#888" fill-opacity=".07"/>
  <g fill="none" stroke="#888" stroke-opacity=".55" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" transform="translate(174,74) scale(10.5)" style="stroke-width:.5">
    <path d="M12 21C12 15 12 9 12 3"/>
    <path d="M12 17C8 17 6 14 6 11C9 11 11 13 12 17"/>
    <path d="M12 17C16 17 18 14 18 11C15 11 13 13 12 17"/>
    <path d="M12 11C8.5 10.5 7 8 7 5.5C10 6 11.5 8 12 11"/>
    <path d="M12 11C15.5 10.5 17 8 17 5.5C14 6 12.5 8 12 11"/>
  </g>
</svg>`;

/** The lines the script shows ('arispage.app.…'), in the page's language, English where a translation lacks one. */
function appWords(lang: string): Record<string, string> {
  const { packs } = siteStrings().tables;
  const out: Record<string, string> = {};
  for (const k of Object.keys(packs.en)) if (k.startsWith('arispage.app.')) out[k.slice('arispage.app.'.length)] = packs[lang]?.[k] ?? packs.en[k]!;
  return out;
}

const STEPS = [
  ['arispage.how.one.h3', 'arispage.how.one.p'],
  ['arispage.how.two.h3', 'arispage.how.two.p'],
  ['arispage.how.three.h3', 'arispage.how.three.p'],
] as const;
const TOLD = [
  ['arispage.tell.a.you', 'arispage.tell.a.she'],
  ['arispage.tell.b.you', 'arispage.tell.b.she'],
  ['arispage.tell.c.you', 'arispage.tell.c.she'],
] as const;
const SAFE = ['arispage.safe.key', 'arispage.safe.ai', 'arispage.safe.device'] as const;

function arisHtml(config: Config, lang: string): string {
  const w = (key: string) => escText(t(lang, key));
  const a = (key: string) => escAttr(t(lang, key));
  const url = `${config.appBaseUrl}/aris`;
  const words = appWords(lang);
  // Data, not code: script-src leaves it alone. "<" is written so that no word in it can end the element.
  const data = JSON.stringify(words).replace(/</g, '\\u003c');
  const nav = SITE_NAV.map(([href, key]) =>
    `<a class="${href === '/studio' ? 'btn-sm' : href === '/help' || href === '/studio?signin' ? 'nl opt' : 'nl'}" href="${href}">${w(key)}</a>`);

  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${w('arispage.title')}</title>
    <meta name="description" content="${a('arispage.description')}" />
    <link rel="canonical" href="${escAttr(url)}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${escAttr(url)}" />
    <meta property="og:title" content="${a('arispage.title')}" />
    <meta property="og:description" content="${a('arispage.description')}" />
    <meta property="og:image" content="${escAttr(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="${assetHref('/site/site.css')}" />
    <link rel="stylesheet" href="${assetHref('/aris/aris.css')}" />
  </head>
  <body class="aris-page">
    <a class="skip" href="#top">${w('arispage.skip')}</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${a('site.shell.homeAria')}">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${w('site.shell.tagline')}</span>
        </a>
        <nav aria-label="${a('site.navAria')}">
          ${nav.join('\n          ')}
        </nav>
      </div>
    </header>

    <main id="top">
      <section class="stage" aria-labelledby="aris-h">
        <img class="scene" src="/aris/cards/1" alt="" width="1600" height="1073" />
        <div class="wrap stage-in">
          <div class="stage-txt">
            <h1 id="aris-h">${w('arispage.h1')}</h1>
            <p class="lede">${w('arispage.lede')}</p>
          </div>
          <div class="desk" role="group" aria-label="${a('arispage.try')}">
            <div class="paper">
              <p class="made-up">${w('arispage.sample')}</p>
              <div class="book" id="book">
                ${['p1', 'p2', 'p3', 'p4'].map((k) => `<p>${escText(words[k]!)}</p>`).join('\n                ')}
              </div>
            </div>
            <div class="panel">
              <p class="panel-name">${w('arispage.panel')}</p>
              <div id="panel" tabindex="-1">
                <p class="says">${w('arispage.hello')}</p>
                <p>${w('arispage.helloWhat')}</p>
                <button type="button" class="btn" id="read" hidden>${w('arispage.read')}</button>
                <noscript><p>${w('arispage.noScript')}</p></noscript>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="wrap" aria-labelledby="how-h">
        <h2 id="how-h">${w('arispage.how.h2')}</h2>
        <ol class="steps">
          ${STEPS.map(([h, p]) => `<li><h3>${w(h)}</h3><p>${w(p)}</p></li>`).join('\n          ')}
        </ol>
      </section>

      <section class="told" aria-labelledby="tell-h">
        <div class="wrap">
          <h2 id="tell-h">${w('arispage.tell.h2')}</h2>
          <p class="told-lede">${w('arispage.tell.p')}</p>
          <ul>
            ${TOLD.map(([you, she]) => `<li><p class="you"><b>${w('arispage.tell.you')}</b>${w(you)}</p><p class="she"><b>${w('arispage.tell.she')}</b>${w(she)}</p></li>`).join('\n            ')}
          </ul>
        </div>
      </section>

      <section class="wrap safe" aria-labelledby="safe-h">
        <h2 id="safe-h">${w('arispage.safe.h2')}</h2>
        <ul>${SAFE.map((k) => `<li>${w(k)}</li>`).join('')}</ul>
        <p>${w('arispage.safe.lang')}</p>
        <div class="go">
          <a class="btn" href="/studio">${w('arispage.go')}</a>
          <a class="btn-ghost" href="/help/aris-editor">${w('arispage.guide')}</a>
        </div>
      </section>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${a('site.shell.homeAria')}">
              ${MARK.replace('width="24" height="31"', 'width="21" height="28"')}
              <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>${w('site.shell.footBlurb')}</p>
          </div>
          <nav aria-label="${a('site.footAria')}">
            ${SITE_FOOT.map(([href, key]) => `<a href="${href}">${w(key)}</a>`).join('\n            ')}
          </nav>
        </div>
        <p class="footline">${w('arispage.footline')}</p>
      </div>
    </footer>
    <script type="application/json" id="aris-data">${data}</script>
    <script type="module" src="${assetHref('/aris/aris.js')}"></script>
  </body>
</html>
`;
}

export function arisPageRoutes(config: Config): Router {
  const router = Router();

  const asset = (file: string, type: string) => async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const body = await readFile(path.join(clientDir(), 'aris', file), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type(type).send(body);
    } catch (err) {
      return next(err as Error);
    }
  };
  router.get('/aris/aris.css', asset('aris.css', 'css'));
  router.get('/aris/aris.js', asset('aris.js', 'application/javascript'));

  router.get('/aris/cards/:n', async (req, res, next) => {
    try {
      if (!/^[1-6]$/.test(req.params.n)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      for (const ext of CARD_EXTS) {
        const file = path.join(cardsDir(), `card-${req.params.n}.${ext}`);
        try {
          await stat(file);
          res.type(CARD_TYPES[ext]);
          return res.send(await readFile(file));
        } catch {
          /* this extension was not dropped; try the next */
        }
      }
      return res.type('image/svg+xml').send(CARD_PLACEHOLDER);
    } catch (err) {
      return next(err as Error);
    }
  });

  router.get(['/aris', '/aris/'], (req, res, next) => {
    try {
      const { lang } = pickLang(req, res, ARIS_PAGE_FEATURES, { secure: config.cookieSecure });
      res.setHeader('Content-Security-Policy', ARIS_CSP);
      res.setHeader('Cache-Control', 'no-cache');
      return res.type('html').send(arisHtml(config, lang));
    } catch (err) {
      return next(err as Error);
    }
  });

  return router;
}
