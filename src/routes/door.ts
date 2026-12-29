import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import type { Config } from '../config.js';
import type { Door, ShowDoor } from '../door/door.js';
import { normalEmail } from '../door/door.js';
import { ACCESS_FEATURES, accessLines, accessPage, accessRowsHtml, doorPage, DOOR_FEATURES } from '../door/page.js';
import { writeAudit } from '../housekeeping/context.js';
import { listAdmins, requireAdmin } from '../housekeeping/admin.js';
import { pickLang } from '../i18n/server.js';
import { clientDir } from '../warmth/pages.js';
import { inviteClosedPage } from './invite.js';

/**
 * The invite-only door's own addresses (src/door/door.ts decides, this answers):
 *
 *   GET  /api/door              asked by Caddy before it serves a static page
 *                               (the Caddyfile's (door) snippet): 204 with
 *                               X-Beuk-Door: open lets the page through,
 *                               anything else is sent to the visitor as it is
 *   GET  /account/door.js       the invitation page's script
 *   GET  /account/access        the owner's page: the switches and the list
 *   GET  /account/access.js     its script
 *   GET  /account/access/preview  the invitation page, for the owner to look at
 *   POST /api/access/switches   {inviteOnly?, blogPrivate?}
 *   POST /api/access/add        {emails}: addresses split by spaces, commas or lines
 *   POST /api/access/remove     {email}
 *
 * The owner's API is a plain 404 to everyone but an admin, as the invite API.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ADD_MAX = 500;

/** Sends the invitation page. The front page answers 200 (it is the site's face for now, to people, link previews and
 *  monitors); every other address says it needs signing in (401) or that this account may not (403). Never a 200 at
 *  /studio: the studio's service worker would keep it as the studio. */
export function showDoor(config: Config, frontPage = false): ShowDoor {
  return (req: Request, res: Response, visitor, reason) => {
    const { lang } = pickLang(req, res, DOOR_FEATURES, { secure: config.cookieSecure });
    res.vary('Cookie');
    res.setHeader('Cache-Control', 'no-store');
    if (!frontPage) res.setHeader('X-Robots-Tag', 'noindex');
    return res.status(frontPage ? 200 : visitor ? 403 : 401).type('html').send(doorPage(config, { visitor, reason, lang }));
  };
}

export function doorRoutes(config: Config, door: Door): { pages: Router; ask: Router; api: Router } {
  const db = door.database;

  const ask = Router();
  ask.get('/', async (req, res, next) => {
    try {
      const state = await door.state();
      const visitor = state.inviteOnly ? await door.visitor(req) : null;
      if (!state.inviteOnly || visitor?.refusal === null) {
        return res.setHeader('X-Beuk-Door', 'open').setHeader('Cache-Control', 'no-store').status(204).end();
      }
      return showDoor(config, req.get('x-beuk-page') === '/')(req, res, visitor, 'door');
    } catch (err) {
      return next(err);
    }
  });

  const pages = Router();
  for (const file of ['door.js', 'access.js']) {
    pages.get(`/account/${file}`, async (_req, res, next) => {
      try {
        const body = await readFile(path.join(clientDir(), 'account', file), 'utf8');
        return res.setHeader('Cache-Control', 'no-cache').type('application/javascript').send(body);
      } catch (err) {
        return next(err);
      }
    });
  }
  /** The owner, or null after telling anyone else why the page is closed. */
  const owner = async (req: Request, res: Response): Promise<string | null> => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex');
    const { lang } = pickLang(req, res, ACCESS_FEATURES, { secure: config.cookieSecure });
    const visitor = await door.visitor(req);
    if (visitor?.admin) return lang;
    res.status(visitor ? 403 : 401).type('html').send(inviteClosedPage(config, visitor?.email ?? null, lang, 'access'));
    return null;
  };
  pages.get('/account/access', async (req, res, next) => {
    try {
      const lang = await owner(req, res);
      if (lang === null) return undefined;
      return res.type('html').send(accessPage(config, { state: await door.state(), rows: await door.list(), owners: await listAdmins(db), lang }));
    } catch (err) {
      return next(err);
    }
  });
  pages.get('/account/access/preview', async (req, res, next) => {
    try {
      const lang = await owner(req, res);
      if (lang === null) return undefined;
      return res.type('html').send(doorPage(config, { visitor: null, reason: 'door', lang }));
    } catch (err) {
      return next(err);
    }
  });

  const api = Router();
  api.use(requireAdmin(db));
  const answer = async (req: Request, res: Response, more: Record<string, unknown> = {}) => {
    const { lang } = pickLang(req, res, ACCESS_FEATURES, { secure: config.cookieSecure });
    const [state, rows, owners] = [await door.state(), await door.list(), await listAdmins(db)];
    return res.json({ ...more, state, lines: accessLines(state, rows, owners, lang), rowsHtml: accessRowsHtml(rows, lang) });
  };
  const audit = (req: Request, action: string, params: Record<string, unknown>) =>
    writeAudit(db, { actorId: req.user!.id, actorEmail: req.user!.email, action, params, result: 'ok' });

  api.post('/switches', async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const change: { inviteOnly?: boolean; blogPrivate?: boolean } = {};
      for (const k of ['inviteOnly', 'blogPrivate'] as const) if (typeof body[k] === 'boolean') change[k] = body[k] as boolean;
      if (!Object.keys(change).length) return res.status(400).json({ error: 'nothing to change' });
      await door.set(change);
      await audit(req, 'access.switches', change);
      return await answer(req, res);
    } catch (err) {
      return next(err);
    }
  });
  api.post('/add', async (req, res, next) => {
    try {
      const typed = [...new Set(String((req.body as { emails?: unknown })?.emails ?? '').split(/[\s,;]+/).map(normalEmail).filter(Boolean))];
      if (typed.length > ADD_MAX) return res.status(400).json({ error: `Please add at most ${ADD_MAX} addresses at a time.` });
      const good = typed.filter((e) => e.length <= 254 && EMAIL_RE.test(e));
      let added = 0;
      for (const e of good) if (await door.add(e, 'owner')) added += 1;
      if (added) await audit(req, 'access.add', { added });
      return await answer(req, res, { added, bad: typed.filter((e) => !good.includes(e)) });
    } catch (err) {
      return next(err);
    }
  });
  api.post('/remove', async (req, res, next) => {
    try {
      if (await door.remove(String((req.body as { email?: unknown })?.email ?? ''))) await audit(req, 'access.remove', { removed: 1 });
      return await answer(req, res);
    } catch (err) {
      return next(err);
    }
  });

  return { pages, ask, api };
}
