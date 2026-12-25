import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import { escAttr, escText, htmlLangAttrs, pickLang, siteStrings, t } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { assetHref } from '../warmth/asset-href.js';
import { clientDir, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';

/**
 * /grade: the typesetting grader. A visitor drops a book PDF and gets a grade, the numbers behind it and pictures of the
 * worst lines and pages. All of it happens in their browser: the server sends the page and its files and is never sent
 * anything back. The page's own rules hold it to that (`connect-src 'none'`: no fetch, no beacon, no socket).
 *
 *   GET /grade                     the page (words: src/i18n/site/grade.json)
 *   GET /grade/grade.css, .js      its look and its script (client/grade/)
 *   GET /grade/core/:hash/:file    the measuring core, src/grader/ as JavaScript: the same code the command line runs
 *
 * pdf.js is the studio's vendored copy (client/assets/vendor/pdfjs-*), which Caddy serves. What is measured and how the
 * scale was set: docs/typeset-grader.md.
 */
export const GRADE_FEATURES = ['site', 'grade'] as const;

/** The page's Content-Security-Policy. pdf.js runs its parser in a worker from the site's own files. */
export const GRADE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join('; ');

/* ------------------------------------------------ the core, for a browser */

const CORE_DIR = path.resolve(import.meta.dirname, '..', 'grader');
interface Core { stamp: string; hash: string; files: ReadonlyMap<string, string> }
let core: Core | null = null;

/**
 * The core's modules as JavaScript. The built image has them already (dist/grader/*.js); run from source, TypeScript's
 * own transpiler takes the types out, as the blog desk does. They import each other by relative names, which cannot carry
 * a ?v=, so their hash is a folder in the address: the edge keeps scripts for 4 hours (src/warmth/asset-href.ts).
 */
export async function graderCore(): Promise<Core> {
  if (core && (process.env.NODE_ENV ?? '').toLowerCase() === 'production') return core;
  const built = existsSync(path.join(CORE_DIR, 'index.js'));
  const names = readdirSync(CORE_DIR).filter((f) => (built ? f.endsWith('.js') : f.endsWith('.ts') && !f.endsWith('.d.ts'))).sort();
  const stamp = names.map((f) => `${f}:${statSync(path.join(CORE_DIR, f)).mtimeMs}`).join();
  if (core?.stamp === stamp) return core;
  const files = new Map<string, string>();
  const ts = built ? null : (await import('typescript')).default;
  for (const f of names) {
    const code = readFileSync(path.join(CORE_DIR, f), 'utf8');
    files.set(f.replace(/\.ts$/, '.js'), ts
      ? ts.transpileModule(code, { fileName: f, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
      : code);
  }
  const hash = createHash('sha256').update([...files].map(([n, js]) => `${n}\n${js}`).join('\n')).digest('hex').slice(0, 12);
  core = { stamp, hash, files };
  return core;
}

const pdfjsDir = (): string => {
  const dir = readdirSync(path.join(clientDir(), 'assets', 'vendor')).filter((d) => /^pdfjs-[\d.]+$/.test(d)).sort().pop();
  if (!dir) throw new Error('client/assets/vendor holds no pdfjs-<version> folder');
  return `/assets/vendor/${dir}`;
};

/* ------------------------------------------------ the page */

/** The four parts, as the page explains them. */
const PARTS = [
  ['grade.how.spacing.h3', 'grade.how.spacing.p'],
  ['grade.how.stranded.h3', 'grade.how.stranded.p'],
  ['grade.how.depth.h3', 'grade.how.depth.p'],
  ['grade.how.details.h3', 'grade.how.details.p'],
] as const;
const LIMITS = ['grade.limits.li1', 'grade.limits.li2', 'grade.limits.li3', 'grade.limits.li4'] as const;

/** The lines the script shows ('grade.app.…'), in the page's language, English where a translation lacks one. */
function appWords(lang: string): Record<string, string> {
  const { packs } = siteStrings().tables;
  const out: Record<string, string> = {};
  for (const k of Object.keys(packs.en)) if (k.startsWith('grade.app.')) out[k.slice('grade.app.'.length)] = packs[lang]?.[k] ?? packs.en[k]!;
  return out;
}

async function gradeHtml(config: Config, lang: string): Promise<string> {
  const w = (key: string) => escText(t(lang, key));
  const a = (key: string) => escAttr(t(lang, key));
  const url = `${config.appBaseUrl}/grade`;
  const pdfjs = pdfjsDir();
  const { hash } = await graderCore();
  // Data, not code: script-src leaves it alone. "<" is written so that no word in it can end the element.
  const data = JSON.stringify({
    lang, words: appWords(lang), url: url.replace(/^https?:\/\//, ''),
    core: `/grade/core/${hash}/index.js`, pdfjs: `${pdfjs}/pdf.min.mjs`, worker: `${pdfjs}/pdf.worker.min.mjs`,
  }).replace(/</g, '\\u003c');
  const nav = SITE_NAV.map(([href, key]) =>
    `<a class="${href === '/studio' ? 'btn-sm' : href === '/help' || href === '/studio?signin' ? 'nl opt' : 'nl'}" href="${href}">${w(key)}</a>`);

  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${w('grade.title')}</title>
    <meta name="description" content="${a('grade.description')}" />
    <link rel="canonical" href="${escAttr(url)}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${escAttr(url)}" />
    <meta property="og:title" content="${a('grade.title')}" />
    <meta property="og:description" content="${a('grade.description')}" />
    <meta property="og:image" content="${escAttr(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="${assetHref('/site/site.css')}" />
    <link rel="stylesheet" href="${assetHref('/grade/grade.css')}" />
  </head>
  <body class="grade-page">
    <a class="skip" href="#top">${w('grade.skip')}</a>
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
      <section class="ask" id="ask">
        <div class="wrap ask-in">
          <div class="ask-txt">
            <h1>${w('grade.h1')}</h1>
            <p class="lede">${w('grade.lede')}</p>
            <p class="private">${w('grade.private')}</p>
          </div>
          <div class="sheet" id="sheet">
            <div class="sheet-block">
              <p class="sheet-drop">${w('grade.drop')}</p>
              <input class="file" type="file" id="file" accept="application/pdf,.pdf" disabled />
              <label class="btn" for="file">${w('grade.choose')}</label>
              <noscript><p class="no-script">${w('grade.noScript')}</p></noscript>
            </div>
          </div>
        </div>
      </section>

      <div id="status" class="sr" role="status"></div>
      <section class="wrap" id="busy" hidden></section>
      <div id="result" hidden></div>

      <section class="wrap how" aria-labelledby="how-h">
        <h2 id="how-h">${w('grade.how.h2')}</h2>
        <div class="how-grid">
          ${PARTS.map(([h, p]) => `<div><h3>${w(h)}</h3><p>${w(p)}</p></div>`).join('\n          ')}
        </div>
      </section>

      <section class="wrap how two" aria-label="${a('grade.limits.h2')}">
        <div>
          <h2>${w('grade.limits.h2')}</h2>
          <ul>${LIMITS.map((k) => `<li>${w(k)}</li>`).join('')}</ul>
        </div>
        <div>
          <h2>${w('grade.scale.h2')}</h2>
          <p>${w('grade.scale.p')}</p>
          <p>${w('grade.scale.repeat')}</p>
        </div>
      </section>

      <section class="wrap from-beuk" aria-labelledby="beuk-h">
        <div class="card">
          <h2 id="beuk-h">${w('grade.beuk.h2')}</h2>
          <p>${w('grade.beuk.p')}</p>
          <a class="btn-ghost" href="/features">${w('grade.beuk.go')}</a>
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
        <p class="footline">${w('grade.footline')}</p>
      </div>
    </footer>
    <script type="application/json" id="grade-data">${data}</script>
    <script type="module" src="${assetHref('/grade/grade.js')}"></script>
  </body>
</html>
`;
}

export function gradePageRoutes(config: Config): Router {
  const router = Router();

  const asset = (file: string, type: string) => async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const body = await readFile(path.join(clientDir(), 'grade', file), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type(type).send(body);
    } catch (err) {
      return next(err as Error);
    }
  };
  router.get('/grade/grade.css', asset('grade.css', 'css'));
  router.get('/grade/grade.js', asset('grade.js', 'application/javascript'));

  router.get('/grade/core/:hash/:file', async (req, res, next) => {
    try {
      const { hash, files } = await graderCore();
      const js = req.params.hash === hash ? files.get(req.params.file) : undefined;
      if (js === undefined) return next();
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.type('application/javascript').send(js);
    } catch (err) {
      return next(err);
    }
  });

  router.get(['/grade', '/grade/'], async (req, res, next) => {
    try {
      const { lang } = pickLang(req, res, GRADE_FEATURES, { secure: config.cookieSecure });
      res.setHeader('Content-Security-Policy', GRADE_CSP);
      res.setHeader('Cache-Control', 'no-cache');
      return res.type('html').send(await gradeHtml(config, lang));
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
