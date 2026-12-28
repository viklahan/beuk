/* A tiny static server for the e2e script: the repo's client/ tree the way
   production serves it, with the real security headers.
   - /studio/<file>     → client/next/<file> (the 2.0 build; the directory keeps its name); sw.js with
                          Service-Worker-Allowed: /studio, as the app sends it (src/routes/studio.ts)
   - /studio, /studio/<route> → client/next/index.html (no redirect between /studio and /studio/, as the app),
                          or state.navStatus when set (a 502 during a deploy)
   - /next, /next/<x>   → 404: the old address is gone. (This tree holds the build at client/next/, which
                          production's static mount never has, so it must not be served from there.)
   - ONE (/index.html)  → client/index.html, 1.0's page: a TEST-ONLY door, for the runs that put a 1.0 book on the
                          device first or set 1.0 and 2.0 side by side (the "anything else" rule below; 1.0's code
                          is path-independent). Production never serves it there: Caddy answers /index.html with a
                          308 to /studio, and /studio is 2.0 (1.0 only under the STUDIO_CLASSIC rollback,
                          tests/studio.test.ts).
   - /api/*             → 404 JSON (no shelf in these runs), or, opt-in (wave 7a, constraint 84: startServer({ api: true })),
                          the REAL app (src/app.ts) on an embedded Postgres (PGlite, as tests/helpers.ts runs it), its
                          mail captured and never sent, billing off unless the caller passes Stripe test settings
                          pointed at a fake on 127.0.0.1. The earlier waves keep the 404. (Wave 7b: in that mode
                          /read/* too, the beta readers' page and its comment API, as Caddy proxies /read*.)
                          (Account hardening, task 4: and /account*, the account page, its confirm pages, account.js
                          and account.css, as Caddy proxies /account*. The Caddyfile's headers are its "?" defaults
                          there: whatever the app sets itself wins.)
                          (And /old-fonts*, as Caddy's @oldfonts: tests/old-fonts-browser.test.ts.)
                          (Agora Part 1: and /agora/*, plus the `/agora/ws` WebSocket upgrade when
                          `app.locals.agoraHub` is present, with `appBaseUrl` set to the bound origin.)

   - anything else      → client/<path>, else 404
   Every response carries the Content-Security-Policy (and the other
   default headers) copied from the Caddyfile at start, so the browser
   enforces exactly production's policy. */
import { createServer } from 'node:http';
import { readFileSync, statSync, createReadStream } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Where these runs open Beuk 1.0's page (client/index.html): see the header. */
export const ONE = '/index.html';
/** The studio (2.0): the build's base, vite.config.ts STUDIO_BASE. */
export const STUDIO = '/studio/';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
};

/** The default headers the Caddyfile sets on every response ("header ?Name value"). */
export function caddyHeaders(caddyfile) {
  const out = {};
  for (const m of caddyfile.matchAll(/^\s*header \?([\w-]+) "((?:[^"\\]|\\.)*)"\s*$/gm)) out[m[1]] = m[2].replace(/\\"/g, '"');
  if (!out['Content-Security-Policy']) throw new Error('Caddyfile: no Content-Security-Policy header found');
  return out;
}

/** Wave 7a: the real app for /api/* (and /read/*, /account*, /agora*), on PGlite (no Docker), loaded through tsx. */
async function realApi(repo, overrides = {}, origin = 'http://127.0.0.1') {
  const tsx = await import(pathToFileURL(path.join(repo, 'node_modules', 'tsx', 'dist', 'esm', 'api', 'index.mjs')).href);
  tsx.register();
  const helpers = await import(pathToFileURL(path.join(repo, 'tests', 'helpers.ts')).href);
  const { buildApp } = await import(pathToFileURL(path.join(repo, 'src', 'app.ts')).href);
  const { attachAgoraWebSocket, loadAgoraConfig } = await import(
    pathToFileURL(path.join(repo, 'src', 'agora', 'index.ts')).href
  );
  const db = await helpers.createTestDb();
  const mail = {
    sent: [],
    status: () => ({ configured: true, transport: 'smtp', from: 'beuk@example.test', detail: 'captured (e2e): nothing is sent' }),
    send: async (m) => {
      mail.sent.push(m);
      return { delivered: true, messageId: '<e2e-' + mail.sent.length + '@example.test>' };
    },
    verify: async () => ({ ok: true, detail: 'e2e' }),
  };
  const clock = { now: null };
  const appBaseUrl = overrides.appBaseUrl ?? origin;
  const agora = overrides.agora
    ? { ...overrides.agora, appBaseUrl: overrides.agora.appBaseUrl || appBaseUrl }
    : loadAgoraConfig(process.env, appBaseUrl);
  const config = helpers.testConfig({ appBaseUrl, ...overrides, agora });
  // BEUK:booklook — off, as tests/helpers.ts and test/cloud-server.ts have it: a share's look is built in a worker thread
  // (src/book/look/worker.ts), which does not inherit tsx's register() above and cannot resolve its .js imports of .ts
  // sources (share.look_failed … Cannot find module …/src/book/epub/sandbox.js); no e2e reads a share's look
  const app = buildApp({ db, config, mailer: mail, now: () => clock.now || new Date(), shareLook: false });
  return { app, db, mail, clock, config, attachAgoraWebSocket };
}

export async function startServer({ repo, port = 0, api = false, apiConfig = {} }) {
  let shelf = null;
  let agoraWs = null;
  const client = path.join(repo, 'client');
  const next = path.join(client, 'next');
  const headers = caddyHeaders(readFileSync(path.join(repo, 'Caddyfile'), 'utf8'));
  /* navStatus: when set (e.g. 502), every /studio/ page route answers it —
     the app container down behind Caddy during a deploy. */
  const state = { requests: [], navStatus: 0 };
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    state.requests.push(p);
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    const send = (file) => {
      let st;
      try {
        st = statSync(file);
      } catch {
        st = null;
      }
      if (!st || !st.isFile()) return false;
      res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-cache');
      // the app's header (src/routes/studio.ts): 2.0's worker is scoped to /studio, wider than its folder
      if (file === path.join(next, 'sw.js')) res.setHeader('Service-Worker-Allowed', '/studio');
      res.setHeader('Content-Length', st.size);
      createReadStream(file).pipe(res);
      return true;
    };
    const notFound = () => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain');
      res.end('not found');
    };
    const inside = (base, rel) => {
      const f = path.resolve(base, '.' + rel);
      return f === base || f.startsWith(base + path.sep) ? f : null;
    };
    // wave 7b + Agora Part 1: proxy /api/*, /read/*, and /agora* to the real app
    if ((p.startsWith('/api/') || p.startsWith('/read/') || p.startsWith('/agora/')) && shelf) {
      // the app sets its own headers for its answers
      for (const k of Object.keys(headers)) res.removeHeader(k);
      return shelf.app(req, res);
    }
    // account hardening (task 4): the account page is the app's (Caddy's handle /account*); the default headers stay
    // set, and the app's own setHeader replaces any it sends (the Caddyfile's "header ?Name" semantics)
    if ((p === '/account' || p.startsWith('/account/')) && shelf) return shelf.app(req, res);
    // the page for books in old Indian fonts, the same way (Caddy's handle @oldfonts)
    if ((p === '/old-fonts' || p.startsWith('/old-fonts/')) && shelf) return shelf.app(req, res);
    if (p.startsWith('/api/')) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json');
      return res.end('{"error":"not found"}');
    }
    if (p === '/next' || p.startsWith('/next/')) return notFound();
    // as the app (final review C2): 2.0's page at /studio and at /studio/, no redirect between the two
    if (p === '/studio' || p.startsWith('/studio/')) {
      if (state.navStatus && !/\.[a-z0-9]+$/i.test(p)) {
        res.statusCode = state.navStatus;
        res.setHeader('Content-Type', 'text/plain');
        return res.end('Bad Gateway');
      }
      const rel = p.slice('/studio'.length);
      const f = inside(next, rel);
      if (f && send(f)) return;
      if (/\.[a-z0-9]+$/i.test(p)) return notFound();
      return send(path.join(next, 'index.html')) || notFound();
    }
    const f = inside(client, p);
    if (f && send(f)) return;
    return notFound();
  });
  // Node closes an idle keep-alive socket after 5 s. The checks run in this same process, so work that holds the loop
  // past that (a bulk import) let a request go out on a socket about to be closed: "read ECONNRESET". Production has
  // the same rule (src/http-server.ts, applyUpstreamKeepAlive); stop() below still cuts every socket at once.
  server.keepAliveTimeout = 125_000;
  server.headersTimeout = 126_000;
  // Track sockets so stop() really cuts the network (keep-alive included).
  const sockets = new Set();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  // Bind first so ephemeral port 0 resolves to the real origin before realApi builds appBaseUrl / Agora Origin check.
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    if (api) {
      shelf = await realApi(repo, apiConfig, origin);
      if (shelf.app.locals.agoraHub) {
        agoraWs = shelf.attachAgoraWebSocket(server, shelf.app.locals.agoraHub);
      }
    }
  } catch (err) {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(() => r()));
    throw err;
  }
  return {
    origin,
    headers,
    state,
    shelf,
    stop: async () => {
      agoraWs?.close();
      await shelf?.app?.locals?.agoraHub?.shutdown?.();
      for (const s of sockets) s.destroy();
      await new Promise((r) => server.close(() => r()));
    },
  };
}
