import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { getHelpContent } from '../help/content.js';
import { chrome } from '../help/render.js';
import { readShelfStatus } from '../help/status.js';
import { renderMarkdown } from '../warmth/markdown.js';
import { clientDir, repoRoot } from '../warmth/pages.js';

/**
 * /byok — bring your own key: which parts of the studio use the writer's AI key, what each one sends, and the switch
 * that turns them on. The key itself is entered on /account#ai-key only. The copy is content/byok.md; its
 * "### Asked and answered" becomes the FAQ and the switch stands above it.
 *
 * Aris is Beuk's own editor and uses no key (V, 2026-12-22): this page does not name her. The code of these tools
 * still lives under src/aris, /api/aris and ARIS_ENABLED, names no writer sees.
 *
 *   GET /byok             the page
 *   GET /byok/byok.js     the switch
 *   GET /byok/byok.css    the styles
 *
 * With ARIS_ENABLED unset none of these exist: they fall through to the site's ordinary 404.
 */
const FAQ_HEAD = /^### Asked and answered\s*$/m;

export function byokPageRoutes(db: Db, config: Config): Router {
  const router = Router();

  const asset = (file: string, type: string) => async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!config.arisEnabled) return next();
      const body = await readFile(path.join(clientDir(), 'byok', file), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type(type).send(body);
    } catch (err) {
      return next(err as Error);
    }
  };
  router.get('/byok/byok.css', asset('byok.css', 'css'));
  router.get('/byok/byok.js', asset('byok.js', 'application/javascript'));

  router.get(['/byok', '/byok/'], async (_req, res, next) => {
    try {
      if (!config.arisEnabled) return next();
      const md = (await readFile(path.join(repoRoot(), 'content', 'byok.md'), 'utf8')).replace(/\r\n/g, '\n');
      const [copy, asked] = md.split(FAQ_HEAD);
      const parts = (asked ?? '').split(/^\*\*(.+?)\*\*\s*$/m);
      const faq: string[] = [];
      for (let i = 1; i < parts.length; i += 2) {
        faq.push(
          `<details class="byok-faq-item"><summary>${parts[i]!.trim()}</summary>\n${renderMarkdown((parts[i + 1] ?? '').trim())}\n</details>`,
        );
      }
      if (!faq.length) throw new Error('content/byok.md: "### Asked and answered" holds no **question** lines');
      const html = chrome(
        { config, content: getHelpContent(), status: await readShelfStatus(db, config) },
        {
          title: 'BYOK: bring your own key — Beuk',
          description: 'Bring your own AI key to Beuk: which parts of the studio use it, what each one sends, and how to turn it on.',
          body: `<link rel="stylesheet" href="/byok/byok.css" />
<article class="byok-page">
<h1>BYOK: bring your own key</h1>
${renderMarkdown(copy!.trim())}
<section class="byok-controls" id="turn-on" data-byok-controls aria-labelledby="turn-on-h">
  <h3 id="turn-on-h">Turn it on</h3>
  <p data-byok-signed-out>BYOK is turned on from your account. <a href="/account">Sign in</a> to set it up.</p>
  <div data-byok-signed-in hidden></div>
  <p class="byok-msg" data-byok-msg role="status" hidden></p>
</section>
<section aria-labelledby="byok-faq-h">
<h2 id="byok-faq-h">Asked and answered</h2>
${faq.join('\n')}
</section>
</article>
<script src="/byok/byok.js" defer></script>`,
        },
      );
      res.type('html').send(html);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
