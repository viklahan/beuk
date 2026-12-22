import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import { clientDir } from '../warmth/pages.js';

/**
 * /aris — Aris is Beuk's own editor, who uses no key and no outside AI (V, 2026-12-22). Her page is still to be made, so
 * the address leads to /byok, where the key-based tools that used to carry her name are explained. What her page was
 * built with stays here for the next one: the hero that gathers into her name (client/aris/calling.js), the opened-card
 * dialog (client/aris/journey.js), the styles, and the six card pictures.
 *
 *   GET /aris               302 to /byok
 *   GET /aris/aris.css      the styles
 *   GET /aris/calling.js    the hero engine
 *   GET /aris/journey.js    the card dialog
 *   GET /aris/cards/1..6    a card's image: the writer drops
 *                           card-<n>.webp/.jpg/.jpeg/.png into
 *                           content/aris/cards/; until then a built-in
 *                           SVG placeholder answers, never a broken image
 *
 * With ARIS_ENABLED unset none of these exist: they fall through to the site's ordinary 404.
 */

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

export function arisPageRoutes(config: Config): Router {
  const router = Router();

  const asset = (file: string, type: string) => async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!config.arisEnabled) return next();
      const body = await readFile(path.join(clientDir(), 'aris', file), 'utf8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.type(type).send(body);
    } catch (err) {
      return next(err as Error);
    }
  };
  router.get('/aris/aris.css', asset('aris.css', 'css'));
  router.get('/aris/calling.js', asset('calling.js', 'application/javascript'));
  router.get('/aris/journey.js', asset('journey.js', 'application/javascript'));

  router.get('/aris/cards/:n', async (req, res, next) => {
    try {
      if (!config.arisEnabled) return next();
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

  router.get(['/aris', '/aris/'], (_req, res, next) => {
    if (!config.arisEnabled) return next();
    res.redirect(302, '/byok');
  });

  return router;
}
