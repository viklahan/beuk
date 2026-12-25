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
import type { SwitchOnGrant } from './switch-on-trial.js';
import type { TrialReminders } from './trial-mail.js';
import { attachAgoraWebSocket, type AgoraHub } from './agora/index.js';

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

// Billing switched on for the first time: every existing account gets a
// fresh trial, before the server takes a request (src/switch-on-trial.ts).
const grantSwitchOn = () =>
  (app.locals.grantSwitchOnTrials as () => Promise<SwitchOnGrant | null>)()
    .then((g) => {
      if (g) console.log(`billing switched on (${g.mode} keys): ${g.accounts} existing accounts given a fresh trial`);
    })
    .catch((err) => console.error('fresh trials at billing switch-on failed; trying again with the next trial tick', err));
await grantSwitchOn();

// The trial-ending email (once per account; only with email + billing on).
const trialReminders = app.locals.trialReminders as TrialReminders;
const trialTick = () =>
  void grantSwitchOn()
    .then(() => trialReminders.tick())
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

// Agora Part 1 (src/agora/WIRING.md section 4): the multiplexed /agora WebSocket server (src/agora/wsServer.ts).
// app.locals.agoraHub exists only while AGORA_ENABLED is on (src/app.ts), so with it off no upgrade listener and no
// plan-refresh timer is attached at all. wsServer answers 404 to an upgrade on any other path and 503 when the
// session or database read behind the upgrade check fails.
const agoraHub = app.locals.agoraHub as AgoraHub | undefined;
const agoraTimers: ReturnType<typeof setInterval>[] = [];
if (config.agora.enabled && agoraHub) {
  const agoraWs = attachAgoraWebSocket(server, agoraHub);
  server.once('close', () => agoraWs.close());
  // A trial that ends has no event of its own: re-check the connected writers' plans every minute so an expiry turns
  // their open connections read-only (the billing webhook does it at once, src/routes/billing.ts).
  const agoraPlanTimer = setInterval(() => {
    agoraHub.refreshConnectedPlanStates().catch((err) => console.error('[agora] plan refresh failed', err));
  }, 60_000);
  agoraPlanTimer.unref();
  agoraTimers.push(agoraPlanTimer);
}

const shutdown = createShutdown({
  server,
  graceMs: config.shutdownGraceMs,
  runner: jobsRunner,
  closeDb: async () => {
    await agoraHub?.shutdown();
    await db.end();
  },
  timers: [purgeTimer, backupTimer, trialTimer, ...agoraTimers],
});
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
