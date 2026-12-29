import type { NextFunction, Request, Response } from 'express';
import { readCookie, SESSION_COOKIE, tokenHash } from '../auth.js';
import type { Db } from '../db.js';
import { bearerToken } from '../oauth/bearer.js';
import { findAccessGrant } from '../oauth/model.js';

/**
 * The invite-only door (V, 2026-12-29: "put beuk behind an invite-only login
 * … which we can switch off later; already invited gets access", and "Blogs -
 * for now access is only for" the owner).
 *
 * Two switches in door_settings (migration 039), both off until the owner
 * turns them on at /account/access:
 *
 *   inviteOnly   Beuk's pages answer only to people on the access list. Any
 *                page not named in OPEN_PAGES is behind it, so a new page is
 *                behind it from the day it is added.
 *   blogPrivate  /blog answers only to the owner (an admin account).
 *
 * This file is the ONLY place that decides who is let in. Three doors ask it:
 * pageGate (every page the app serves), GET /api/door (the static pages Caddy
 * serves itself: the (door) snippet in the Caddyfile) and apiGate (writes).
 *
 * Someone who is signed in but not let in never loses their own words: they
 * still sign in, and /account (download everything, delete the account) and
 * every read of their own books stay open to them.
 */

export interface DoorState {
  inviteOnly: boolean;
  /** When invite-only was last switched on; null while it never was. */
  since: Date | null;
  blogPrivate: boolean;
}

/** Why a signed-in account is not let in. */
export type Refusal = 'not-listed' | 'unconfirmed';

export interface Visitor {
  id: string;
  email: string;
  admin: boolean;
  /** Null when the door lets this account in (whether or not it is shut). */
  refusal: Refusal | null;
}

export type AccessSource = 'account' | 'invite' | 'owner';
export interface AccessRow {
  email: string;
  source: AccessSource;
  addedAt: string;
  invitedAt: string | null;
  /** The account at that address, if there is one. */
  hasAccount: boolean;
  confirmed: boolean;
  admin: boolean;
}

/** How long a read of the switches is trusted (the owner's own change is seen at once). */
const STATE_TTL_MS = 5_000;

export const normalEmail = (email: string): string => email.trim().toLowerCase();

interface VisitorRow {
  id: string;
  email: string;
  is_admin: boolean;
  email_confirmed_at: string | Date | null;
  created_at: string | Date;
  listed: boolean;
}

const VISITOR_COLUMNS = `u.id, u.email, u.is_admin, u.email_confirmed_at, u.created_at,
  exists (select 1 from access_list a where a.email = lower(u.email)) as listed`;

export class Door {
  private cached: { state: DoorState; at: number } | null = null;

  /** mailOn: whether this server can send the confirmation link. While it cannot, nobody is asked to confirm. */
  constructor(
    readonly database: Db,
    private readonly mailOn: () => boolean,
  ) {}

  async state(): Promise<DoorState> {
    if (this.cached && Date.now() - this.cached.at < STATE_TTL_MS) return this.cached.state;
    const row = (
      await this.database.query<{ invite_only: boolean; invite_only_since: string | Date | null; blog_private: boolean }>(
        'select invite_only, invite_only_since, blog_private from door_settings where id',
      )
    ).rows[0];
    const state: DoorState = {
      inviteOnly: row?.invite_only === true,
      since: row?.invite_only_since ? new Date(row.invite_only_since) : null,
      blogPrivate: row?.blog_private === true,
    };
    this.cached = { state, at: Date.now() };
    return state;
  }

  async set(change: { inviteOnly?: boolean; blogPrivate?: boolean }): Promise<DoorState> {
    await this.database.query('insert into door_settings (id) values (true) on conflict (id) do nothing');
    if (change.inviteOnly !== undefined) {
      // Switching on what is already on keeps its first moment.
      await this.database.query(
        `update door_settings set updated_at = now(),
           invite_only_since = case when $1::boolean and not invite_only then now() else invite_only_since end,
           invite_only = $1::boolean where id`,
        [change.inviteOnly],
      );
    }
    if (change.blogPrivate !== undefined) {
      await this.database.query('update door_settings set blog_private = $1::boolean, updated_at = now() where id', [change.blogPrivate]);
    }
    this.cached = null;
    return this.state();
  }

  private async judge(row: VisitorRow | undefined): Promise<Visitor | null> {
    if (!row) return null;
    const { since } = await this.state();
    let refusal: Refusal | null = null;
    if (!row.is_admin) {
      if (!row.listed) refusal = 'not-listed';
      // Knowing an invited address is not enough: whoever signs up with it while the door is shut shows it is theirs.
      else if (!row.email_confirmed_at && since && new Date(row.created_at) > since && this.mailOn()) refusal = 'unconfirmed';
    }
    return { id: row.id, email: row.email, admin: row.is_admin, refusal };
  }

  /** The signed-in account behind a session cookie, or null. */
  async visitor(req: Request): Promise<Visitor | null> {
    const token = readCookie(req, SESSION_COOKIE);
    if (!token) return null;
    const found = await this.database.query<VisitorRow>(
      `select ${VISITOR_COLUMNS} from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [tokenHash(token)],
    );
    return this.judge(found.rows[0]);
  }

  async visitorById(userId: string): Promise<Visitor | null> {
    const found = await this.database.query<VisitorRow>(`select ${VISITOR_COLUMNS} from users u where u.id = $1`, [userId]);
    return this.judge(found.rows[0]);
  }

  /** Whether an account may work in Beuk now: always, while the door is open. */
  async lets(userId: string): Promise<boolean> {
    if (!(await this.state()).inviteOnly) return true;
    const v = await this.visitorById(userId);
    return v !== null && v.refusal === null;
  }

  /** Whether a new account may be made at this address now. */
  async maySignUp(email: string): Promise<boolean> {
    if (!(await this.state()).inviteOnly) return true;
    return (await this.database.query('select 1 from access_list where email = $1', [normalEmail(email)])).rows.length > 0;
  }

  /* ---------------------------------------------------------- the list */

  /** Puts an address on the list; true when it was not there. An address already on it keeps how it got there. */
  async add(email: string, source: AccessSource): Promise<boolean> {
    const r = await this.database.query('insert into access_list (email, source) values ($1, $2) on conflict (email) do nothing returning email', [
      normalEmail(email),
      source,
    ]);
    return r.rows.length > 0;
  }

  async markInvited(email: string): Promise<void> {
    await this.database.query('update access_list set invited_at = now() where email = $1', [normalEmail(email)]);
  }

  async remove(email: string): Promise<boolean> {
    return (await this.database.query('delete from access_list where email = $1 returning email', [normalEmail(email)])).rows.length > 0;
  }

  /** Everyone on the list, newest first. */
  async list(): Promise<AccessRow[]> {
    const r = await this.database.query<{
      email: string;
      source: AccessSource;
      added_at: string | Date;
      invited_at: string | Date | null;
      has_account: boolean;
      confirmed: boolean;
      admin: boolean;
    }>(
      `select a.email, a.source, a.added_at, a.invited_at, (u.id is not null) as has_account,
              (u.email_confirmed_at is not null) as confirmed, coalesce(u.is_admin, false) as admin
       from access_list a left join users u on lower(u.email) = a.email
       order by a.added_at desc, a.email`,
    );
    return r.rows.map((x) => ({
      email: x.email,
      source: x.source,
      addedAt: new Date(x.added_at).toISOString(),
      invitedAt: x.invited_at ? new Date(x.invited_at).toISOString() : null,
      hasAccount: x.has_account,
      confirmed: x.confirmed,
      admin: x.admin,
    }));
  }
}

/* ------------------------------------------------ what stays open */

/**
 * The pages the shut door leaves open, by prefix. Each is somebody's own link,
 * a way in or out, or a page the law wants reachable. Everything else is shut.
 */
export const OPEN_PAGES: ReadonlyArray<{ path: string; why: string }> = [
  { path: '/account', why: 'signing up, confirming an address, downloading your data and deleting the account; the page asks for a session itself' },
  { path: '/reset', why: 'choosing a new password from the reset email' },
  { path: '/authorize', why: "the Claude connector's sign-in and consent; what it may write is gated by apiGate" },
  { path: '/.well-known', why: 'the connector finds its sign-in here' },
  { path: '/read', why: "beta readers open a writer's link and have no account" },
  { path: '/arc', why: 'advance-copy readers open a writer’s link and have no account' },
  { path: '/agora/invite', why: "a co-writer's invitation; joining still needs an account, so the list still decides" },
  { path: '/privacy', why: 'the privacy policy' },
  { path: '/terms', why: 'the terms' },
  { path: '/status', why: 'uptime monitors, and anyone asking whether Beuk is down' },
  { path: '/robots.txt', why: 'crawlers' },
  { path: '/sitemap.xml', why: 'crawlers; it names only open pages while the door is shut' },
  { path: '/homeport', why: 'only a redirect to /, which is behind the door' },
];

const under = (path: string, prefix: string): boolean => path === prefix || path.startsWith(`${prefix}/`);

/** The parts a page is made of. They hold no writing, and the open pages need them. */
const PAGE_PART = /\.(?:css|js|mjs|map|woff2?|svg|png|jpe?g|webp|avif|gif|ico|webmanifest)$/i;

/** Whether a path outside /api is answered while the door is shut. Express matches paths in any case, so this does too. */
export function openWhileShut(rawPath: string): boolean {
  const path = rawPath.toLowerCase();
  if (OPEN_PAGES.some((o) => under(path, o.path))) return true;
  // The studio's own files (its service worker checks every one of them), never its page.
  if (path.startsWith('/studio/')) return /\.[a-z0-9]+$/.test(path) && !path.endsWith('.html');
  // The articles' pictures are the articles.
  if (under(path, '/blog')) return false;
  return PAGE_PART.test(path);
}

/* ------------------------------------------------ the gates */

export type ShowDoor = (req: Request, res: Response, visitor: Visitor | null, reason: 'door' | 'blog') => unknown;

/** In front of every page the app serves. The blog's own switch is asked too, whichever way the door stands. */
export function pageGate(door: Door, show: ShowDoor) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (/^\/api(?:\/|$)/i.test(req.path)) return next();
      const state = await door.state();
      const blog = state.blogPrivate && under(req.path.toLowerCase(), '/blog');
      const shut = state.inviteOnly && !openWhileShut(req.path);
      if (!blog && !shut) return next();
      const visitor = await door.visitor(req);
      if (shut && visitor?.refusal !== null) {
        // visitor?.refusal is undefined for nobody, a reason for someone not let in.
        show(req, res, visitor, 'door');
        return;
      }
      if (blog && !visitor?.admin) {
        show(req, res, visitor, 'blog');
        return;
      }
      // Personal while a switch is on: no shared cache may keep it for the next visitor.
      res.vary('Cookie');
      if (blog) res.locals.ownerOnly = true;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

/** Writes a signed-in account may still make when it is not let in: signing in and out, its own account, its bill. */
const OPEN_API = ['/api/auth', '/api/account', '/api/billing', '/api/oauth', '/api/door', '/api/csp-report', '/api/client-errors'];
/** Closing a link they once gave out is always theirs to do. */
const CLOSING_A_LINK = /^\/api\/(?:shares|arc)\/.+\/(?:revoke|close|close-open)\/?$/;

/**
 * In front of the API. Only writes by a signed-in account (cookie or
 * connector) that is not let in are refused; reads stay, so the account's own
 * books can always be fetched. A request with no account goes on: its router
 * answers it as it always did.
 */
export function apiGate(door: Door) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const path = req.path.toLowerCase();
      if (!under(path, '/api') || ['GET', 'HEAD', 'OPTIONS', 'DELETE'].includes(req.method)) return next();
      if (OPEN_API.some((p) => under(path, p)) || CLOSING_A_LINK.test(path)) return next();
      if (!(await door.state()).inviteOnly) return next();
      let visitor = await door.visitor(req);
      if (!visitor) {
        const bearer = bearerToken(req);
        const grant = bearer ? await findAccessGrant(door.database, bearer) : null;
        if (grant) visitor = await door.visitorById(grant.userId);
      }
      if (visitor?.refusal) {
        res.status(403).json({
          error:
            visitor.refusal === 'unconfirmed'
              ? 'Beuk is open by invitation for now. Confirm your email address first: the link is in your inbox.'
              : 'Beuk is open by invitation for now, and this account is not on the list. Your books and Download all my data are still yours at /account.',
          inviteOnly: true,
        });
        return;
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
