import { applyUpstreamKeepAlive } from './http-server.js';
import type { Server } from 'node:http';
import { buildApp } from './app.js';
import { purgeExpiredSessions } from './auth.js';
import { purgeArcUnverified } from './arc/claims.js';
import { purgeExpiredOAuthTokens, purgeIdleOAuthClients } from './oauth/model.js';
import { createShutdown } from './shutdown.js';
import { loadConfig } from './config.js';
import { checkHelpContent, getHelpContent } from './help/content.js';
import { rebuildHelpIndex } from './help/search.js';
import { createPgDb, defaultMigrationsDir, runMigrations, type Db } from './db.js';
import type { BootCheck } from './housekeeping/context.js';
import { createPgScratchFactory } from './housekeeping/scratch.js';
import type { JobRunner } from './jobs/runner.js';
import type { BackupScheduler } from './housekeeping/offsite.js';
import type { OpsService } from './ops/service.js';
import type { TrialReminders } from './trial-mail.js';
import { WebSocketServer } from 'ws';
import { Hocuspocus, type WebSocketLike } from '@hocuspocus/server';
import type { AgoraHub } from './agora/hocuspocus.js';

const config = loadConfig();
if (!config.databaseUrl) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

// ADMIN_EMAILS used to grant admin by email match; it is ignored now.
if (process.env.ADMIN_EMAILS) {
  console.warn(
    'ADMIN_EMAILS is set but no longer grants admin. Grant it with: node dist/admin-cli.js grant <email>',
  );
}

const db = createPgDb(config.databaseUrl);
const applied = await runMigrations(db, defaultMigrationsDir());
if (applied.length) console.log(`migrations applied: ${applied.join(', ')}`);

// H1/H2: check the help content and (re)build its search index from the
// content files. Problems are logged loudly; the server still boots so
// the studio and API stay up, and /help reports what it can.
try {
  const problems = checkHelpContent(getHelpContent());
  if (problems.length) console.error(`help content: ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  const idx = await rebuildHelpIndex(db);
  console.log(`help search index: ${idx.upserted} documents, ${idx.removed} removed`);
} catch (err) {
  console.error('help content could not be loaded or indexed', err);
}

/** Rehearse boot check: stand the real app up on an ephemeral port
 *  against the scratch database and probe its health endpoint. */
const bootCheck: BootCheck = async (scratchDb: Db) => {
  const scratchApp = buildApp({ db: scratchDb, config });
  const server: Server = await new Promise((resolve) => {
    const s = scratchApp.listen(0, () => resolve(s));
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      return { ok: false, detail: 'boot check could not bind a port' };
    }
    const res = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; db?: string };
    return {
      ok: res.status === 200 && body.ok === true && body.db === 'up',
      detail: `GET /api/health → ${res.status} ${JSON.stringify(body)}`,
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

const app = buildApp({
  db,
  config,
  housekeeping: {
    scratchFactory: createPgScratchFactory(config.databaseUrl),
    bootCheck,
  },
});
// M5: pick up any jobs a previous process left behind — jobs stuck
// `running` are failed honestly, jobs still `queued` are re-run.
const jobsRunner = app.locals.jobsRunner as JobRunner | undefined;
await jobsRunner?.recover().catch((err) => console.error('job recovery failed', err));

// Expired sessions: purge once at boot, then periodically (cheap
// indexed delete; requireAuth already refuses expired ones).
// ARC claims whose address was never confirmed go after 24 hours.
const purge = () =>
  Promise.all([purgeExpiredSessions(db), purgeExpiredOAuthTokens(db), purgeArcUnverified(db, new Date())])
    // Clients after tokens: a registration whose last token just
    // expired is judged with that token gone.
    .then(async ([sessions, oauth, arc]) => [sessions, oauth, arc, await purgeIdleOAuthClients(db)] as const)
    .then(([sessions, oauth, arc, clients]) => {
      if (sessions) console.log(`sessions: purged ${sessions} expired`);
      if (oauth) console.log(`oauth: purged ${oauth} expired tokens`);
      if (arc) console.log(`arc: purged ${arc} unconfirmed claims`);
      if (clients) console.log(`oauth: forgot ${clients} never-connected client registrations`);
    })
    .catch((err) => console.error('purge failed (sessions, oauth tokens or clients, unconfirmed ARC claims)', err));
await purge();
const purgeTimer = setInterval(purge, config.sessionPurgeIntervalMs);
purgeTimer.unref();

// Scheduled local backups (+ off-site copy + weekly restore drill when
// configured): a cheap due-check every 15 minutes, the work itself under
// the Housekeeping lock and audited (src/housekeeping/offsite.ts).
const backupScheduler = app.locals.backupScheduler as BackupScheduler;
// After each tick: local retention, backup alerts, error-report purge.
const ops = app.locals.ops as OpsService;
const backupTick = () => void backupScheduler.tick().then(() => ops.afterBackupTick());
const backupTimer = setInterval(backupTick, 15 * 60_000);
backupTimer.unref();
setTimeout(backupTick, 30_000).unref();

// The trial-ending email (once per account; only with email + billing on).
const trialReminders = app.locals.trialReminders as TrialReminders;
const trialTick = () =>
  void trialReminders
    .tick()
    .then((r) => {
      if (r.sent || r.failed) console.log(`trial reminders: ${r.sent} sent, ${r.failed} not sent`);
    })
    .catch((err) => console.error('trial reminder tick failed', err));
const trialTimer = setInterval(trialTick, 60 * 60_000);
trialTimer.unref();
setTimeout(trialTick, 90_000).unref();

// Idle keep-alive sockets outlive Caddy's pool (src/http-server.ts):
// otherwise a request on a just-closed pooled socket is a 502.
const server = applyUpstreamKeepAlive(
  app.listen(config.port, () => {
    console.log(`beuk-api listening on :${config.port} (timezone ${config.timeZone})`);
  }),
);

// Agora Part 1 (src/agora/WIRING.md section 5): the /agora WebSocket upgrade. app.locals.agoraHub exists only
// while AGORA_ENABLED is on (src/app.ts), so with it off no upgrade listener is attached at all.
const agoraHub = app.locals.agoraHub as AgoraHub | undefined;
if (config.agora.enabled && agoraHub) {
  const hocuspocus = new Hocuspocus(agoraHub.createHocuspocusConfig());
  const wss = new WebSocketServer({ noServer: true, maxPayload: config.agora.maxPayloadBytes });
  server.on('upgrade', async (req, socket, head) => {
    const url = new URL(req.url ?? '/', config.appBaseUrl);
    if (url.pathname !== '/agora') {
      // No other upgrade is served here; answer instead of leaving the socket open.
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    let check: Awaited<ReturnType<AgoraHub['checkUpgrade']>>;
    try {
      check = await agoraHub.checkUpgrade(req);
    } catch (err) {
      // A failed session or database read refuses the upgrade; it must not become an unhandled rejection.
      console.error('[agora] upgrade check failed', err);
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!check.ok) {
      socket.write(`HTTP/1.1 ${check.status} ${check.reason}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }
    const user = check.user;
    wss.handleUpgrade(req, socket, head, (ws) => {
      let conn: ReturnType<AgoraHub['registerConnection']>;
      try {
        conn = agoraHub.registerConnection(user, { close: (code, reason) => ws.close(code, reason) });
      } catch {
        // The per-user cap was reached between the check and here (registerConnection throws): refuse, never crash.
        ws.close(4429, 'Connection limit reached');
        return;
      }
      // Hocuspocus 4.8.0's handleConnection reads nothing from the socket itself: its host hands it every message
      // and the close (its own Server does so through crossws). The drop's WIRING.md left these two out.
      const client = hocuspocus.handleConnection(ws as unknown as WebSocketLike, req as never, { agoraConnection: conn });
      ws.on('message', (data: Buffer | ArrayBuffer | Buffer[]) => {
        const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer);
        client.handleMessage(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      });
      ws.on('close', (code: number, reason: Buffer) => {
        client.handleClose({ code, reason: reason.toString() });
        agoraHub.unregisterConnection(conn.id);
      });
    });
  });
}

const shutdown = createShutdown({
  server,
  graceMs: config.shutdownGraceMs,
  runner: jobsRunner,
  closeDb: async () => {
    await agoraHub?.shutdown();
    await db.end();
  },
  timers: [purgeTimer, backupTimer, trialTimer],
});
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
