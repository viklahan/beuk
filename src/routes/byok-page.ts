import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { DEFAULT_MODELS } from '../aris/key.js';
import type { Config } from '../config.js';
import { t } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { assetHref } from '../warmth/asset-href.js';
import { escapeHtml as esc, renderMarkdown } from '../warmth/markdown.js';
import { clientDir, repoRoot, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';

/**
 * /byok — bring your own key: the public landing page ("The night swarm", V's pick of three samples, 2026-12-23). It
 * shows and explains, and nothing on it changes an account: the key AND the on/off switch are on /account#ai-key only
 * (V, 2026-12-24: "Why is the lever on this link? It's just the landing page"). So it asks the server nothing.
 *
 * The words that must stay exact (how to connect each provider, what each tool sends) are content/byok.md, whose
 * "### Connect" and "### Small print" hold **heading** blocks. Without the script every provider's steps show at once and
 * the page reads whole; client/byok/byok.js adds the swarm, the worked example and the provider picker.
 *
 * Aris is Beuk's own editor and uses no key (V, 2026-12-22): this page does not name her. The code of these tools
 * still lives under src/aris, /api/aris and ARIS_ENABLED, names no writer sees.
 *
 *   GET /byok               the page
 *   GET /byok/byok.js       the animation and the worked example
 *   GET /byok/byok.css      the styles, on the site's own shell
 *   GET /byok/night.svg     the harbour behind the swarm
 *   GET /byok/logos/:file   the providers' marks (client/byok/logos/README.md says where each is from)
 *
 * With ARIS_ENABLED unset none of these exist: they fall through to the site's ordinary 404.
 */
const TITLE = 'BYOK: bring your own AI key — Beuk';
const DESCRIPTION = 'Connect your own AI key to Beuk, from OpenRouter, Anthropic, OpenAI or Google Gemini, and draft, rewrite and check your book with it.';

/** content/byok.md's "### Connect" headings, each with the mark it wears. */
const CONNECT_LOGOS: Readonly<Record<string, string>> = {
  OpenRouter: 'openrouter',
  Anthropic: 'anthropic',
  OpenAI: 'openai',
  'Google Gemini': 'gemini',
};
/** Models whose way in is an OpenRouter key. */
const VIA_OPENROUTER = [['meta', 'Llama'], ['mistral', 'Mistral'], ['deepseek', 'DeepSeek'], ['qwen', 'Qwen'], ['grok', 'Grok'], ['kimi', 'Kimi']] as const;
/** What the swarm can spell: the word ("key" is drawn), its mark, its label and the one line under it. */
const SWARM = [
  ['key', '', 'Your key', 'One key, kept in your account. Every AI tool in the studio uses it.'],
  ['Claude', 'claude', 'Claude', 'With an Anthropic key, or through OpenRouter.'],
  ['ChatGPT', 'openai', 'ChatGPT', 'The GPT models behind ChatGPT, with an OpenAI key or through OpenRouter.'],
  ['Gemini', 'gemini', 'Gemini', 'With a Google AI Studio key, or through OpenRouter.'],
  ['OpenRouter', 'openrouter', 'OpenRouter', 'One key for hundreds of models.'],
] as const;

const logo = (name: string, size: number) =>
  `<img src="/byok/logos/${name}.svg" width="${size}" height="${size}" alt="" decoding="async" />`;

/** One "### name" part of content/byok.md as its **heading** blocks. An empty part is a broken page, so it throws. */
function blocks(md: string, name: string): [string, string][] {
  const part = md.split(/^### /m).find((s) => s.startsWith(`${name}\n`)) ?? '';
  const cut = part.split(/^\*\*([^*]+)\*\*[ ]*$/m);
  const out: [string, string][] = [];
  for (let i = 1; i < cut.length; i += 2) out.push([cut[i]!.trim(), renderMarkdown(cut[i + 1]!.trim())]);
  if (!out.length) throw new Error(`content/byok.md: "### ${name}" holds no **heading** blocks`);
  return out;
}

function byokHtml(config: Config, md: string): string {
  const url = `${config.appBaseUrl}/byok`;
  const word = (key: string) => esc(t('en', key));
  const link = (href: string, label: string, current = false) =>
    href === '/studio'
      ? `<a class="btn-sm" href="${href}">${label}</a>`
      : `<a class="nl${current || href === '/help' || href === '/studio?signin' ? ' opt' : ''}" href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a>`;
  const nav = SITE_NAV.map(([href, key]) => (href === '/help' ? `${link('/byok', 'BYOK', true)}\n          ` : '') + link(href, word(key)));
  const connect = blocks(md, 'Connect').map(([name, steps]) => {
    const mark = CONNECT_LOGOS[name];
    if (!mark) throw new Error(`content/byok.md: "### Connect" names ${name}, which has no logo in src/routes/byok-page.ts`);
    return { name, mark, steps };
  });

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="dark" />
    <title>${TITLE}</title>
    <meta name="description" content="${DESCRIPTION}" />
    <link rel="canonical" href="${esc(url)}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${esc(url)}" />
    <meta property="og:title" content="${TITLE}" />
    <meta property="og:description" content="${DESCRIPTION}" />
    <meta property="og:image" content="${esc(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="${assetHref('/site/site.css')}" />
    <link rel="stylesheet" href="${assetHref('/byok/byok.css')}" />
  </head>
  <body class="byok-page">
    <a class="skip" href="#top">Skip to the page</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${word('site.shell.homeAria')}">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${word('site.shell.tagline')}</span>
        </a>
        <nav aria-label="${word('site.navAria')}">
          ${nav.join('\n          ')}
        </nav>
      </div>
    </header>

    <main id="top">
      <section class="night" data-swarm>
        <canvas data-swarm-canvas role="img" aria-label="A swarm of small glowing letters"></canvas>
        <div class="night-top">
          <h1>Bring your own AI key.</h1>
          <p>Draft, rewrite and check your book with a model you choose.</p>
        </div>
        <div class="night-dock">
          <p class="night-tell" data-swarm-tell aria-live="polite">${SWARM[0][3]}</p>
          <div class="chips" data-needs-script hidden>
            ${SWARM.map(([w, mark, label, tell], i) => `<button type="button" class="chip" data-word="${w}" data-tell="${tell}" aria-pressed="${i === 0}">${mark ? logo(mark, 22) : ''}${label}</button>`).join('\n            ')}
          </div>
          <div class="night-go">
            <a class="btn" href="/account#ai-key">Add your key</a>
            <button type="button" class="quiet" data-swarm-play data-needs-script hidden>Pause</button>
          </div>
        </div>
      </section>

      <section class="wrap" id="desk" data-desk data-model="${esc(DEFAULT_MODELS.openrouter!)}" aria-labelledby="desk-h">
        <h2 id="desk-h">Try it on a page</h2>
        <div class="tools">
          <button type="button" class="tool" data-tool="menu" aria-pressed="true"><b>Type /</b><span>Write the next lines</span></button>
          <button type="button" class="tool" data-tool="select" aria-pressed="false"><b>Select a passage</b><span>Rewrite, expand, condense</span></button>
          <button type="button" class="tool" data-tool="read" aria-pressed="false"><b>Editorial read</b><span>Check the whole book</span></button>
        </div>
        <div class="desk" data-needs-script hidden>
          <div class="desk-bar"><b>The Lantern Coast</b><span class="using" data-using role="status"></span></div>
          <div class="sheet" data-sheet></div>
        </div>
        <p class="aside">A worked example with prepared words. This page calls no model.</p>
      </section>

      <section class="connect" id="turn-on" data-connect aria-labelledby="connect-h">
        <div class="wrap">
          <h2 id="connect-h">Connect yours</h2>
          <div class="marks" data-needs-script hidden>
            ${connect.map((c, i) => `<button type="button" class="mark-pick" data-pick="${c.mark}" aria-pressed="${i === 0}">${logo(c.mark, 52)}<b>${esc(c.name)}</b></button>`).join('\n            ')}
          </div>
          ${connect.map((c) => `<div class="steps" data-steps="${c.mark}"><h3>${logo(c.mark, 28)}${esc(c.name)}</h3>${c.steps}</div>`).join('\n          ')}
          <p class="connect-go"><a class="btn" href="/account#ai-key">Add your key</a></p>
          <div class="also"><p>One OpenRouter key also opens</p>
            <ul>${VIA_OPENROUTER.map(([mark, name]) => `<li>${logo(mark, 30)}${name}</li>`).join('')}</ul>
          </div>
        </div>
      </section>

      <section class="wrap" aria-label="What it will never do">
        <ul class="never">
          <li>It never starts on its own.</li>
          <li>It never writes in your book until you press Insert.</li>
          <li>It is off until you switch it on.</li>
        </ul>
      </section>

      <section class="wrap small" aria-labelledby="small-h">
        <h2 id="small-h">The small print</h2>
        <div>
          ${blocks(md, 'Small print').map(([q, a]) => `<details class="byok-faq-item"><summary>${esc(q)}</summary>\n${a}\n</details>`).join('\n          ')}
          <p class="aside">Names and logos belong to their owners. Beuk is not affiliated with them or endorsed by them.</p>
        </div>
      </section>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${word('site.shell.homeAria')}">
              ${MARK.replace('width="24" height="31"', 'width="21" height="28"')}
              <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>${word('site.shell.footBlurb')}</p>
          </div>
          <nav aria-label="${word('site.footAria')}">
            ${SITE_FOOT.map(([href, key]) => `<a href="${href}">${word(key)}</a>`).join('\n            ')}
          </nav>
        </div>
      </div>
    </footer>
    <script src="${assetHref('/byok/byok.js')}" defer></script>
  </body>
</html>
`;
}

export function byokPageRoutes(config: Config): Router {
  const router = Router();

  const asset = (type: string, ...file: string[]) => async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!config.arisEnabled) return next();
      const body = await readFile(path.join(clientDir(), 'byok', ...file), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type(type).send(body);
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === 'ENOENT' ? next() : next(err as Error);
    }
  };
  router.get('/byok/byok.css', asset('css', 'byok.css'));
  router.get('/byok/byok.js', asset('application/javascript', 'byok.js'));
  router.get('/byok/night.svg', asset('svg', 'night.svg'));
  router.get('/byok/logos/:file', (req, res, next) =>
    /^[a-z]+\.svg$/.test(req.params.file) ? asset('svg', 'logos', req.params.file)(req, res, next) : next(),
  );

  router.get(['/byok', '/byok/'], async (_req, res, next) => {
    try {
      if (!config.arisEnabled) return next();
      const md = (await readFile(path.join(repoRoot(), 'content', 'byok.md'), 'utf8')).replace(/\r\n/g, '\n');
      res.type('html').send(byokHtml(config, md));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
