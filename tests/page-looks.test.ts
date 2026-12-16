import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { buildApp } from '../src/app.js';
import {
  buildAgoraBookDeletedEmail,
  buildAgoraCircleClosedEmail,
  buildAgoraInviteEmail,
  buildAgoraRemovalEmail, buildAgoraAssignedEmail,
  buildOwnerDeletedAccountEmail,
} from '../src/agora/email.js';
import { loadAgoraConfig } from '../src/agora/types.js';
import { changeConfirmEmail, changeNoticeEmail, signupConfirmEmail } from '../src/account/confirm.js';
import { arcApprovedEmail, arcAuthorWaitingEmail, arcCodeEmail, arcDeclinedEmail, arcPendingEmail, arcReadyEmail } from '../src/arc/emails.js';
import { getBlogContent } from '../src/blog/content.js';
import { getBowmarketContent } from '../src/bowmarket/content.js';
import { getDropsContent, released } from '../src/drops/content.js';
import type { Config } from '../src/config.js';
import type { Db } from '../src/db.js';
import { inviteHtml } from '../src/email/invite.js';
import { appConnectedEmail, newSignInEmail, recoveryNewEmail, recoveryUsedEmail, twoStepOffEmail, twoStepOnEmail } from '../src/email/security.js';
import { welcomeEmail } from '../src/email/welcome.js';
import { getHelpContent } from '../src/help/content.js';
import type { MailMessage, Mailer, MailResult } from '../src/mailer.js';
import { resetEmail } from '../src/routes/account.js';
import { getSchoolContent } from '../src/school/content.js';
import { trialEndingMessage } from '../src/trial-mail.js';
import { getWeeklyContent } from '../src/weekly/content.js';
import { createTestDb, testConfig } from './helpers.js';

/* BEUK:looks — one look everywhere (V, 2026-11-28: "make sure that the new
   changes are applied all over the website, nothing stays on a different
   look"). tests/fixtures/page-looks.json names every page and email Beuk
   serves and the look it wears today; this guard keeps that list whole and
   true:

   - complete: the routes come from the app's own router (every route
     outside /api, and every /api GET that answers HTML), the static pages
     from client/, the Caddy rewrites from the Caddyfile and the email kinds
     from the `email-kind:` markers (tests/email-lifecycle.test.ts holds
     every send to carrying one). A new page or email is red here until it
     is classified, with a reason; a ledger entry whose page is gone is red
     too.
   - true: every sample is fetched from the real app (on PGlite, with a
     writer, an admin, a share link and an ARC campaign with one claimed
     reader), every static page is read from disk, every email is rendered
     by its own builder, and each must carry its look's markers and none of
     the markers it forbids.

   The ledger records what IS. Which pages move to the site's look is V's
   decision (the audit in .superpowers/look-audit/); when one moves, the
   page and its ledger entry change in the same commit. */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');

type Sample = { path: string; method?: 'GET' | 'POST'; form?: Record<string, string>; status: number; as?: 'writer' | 'admin'; needsBuild?: boolean; accept?: string };
type Entry = { look: string; reason: string; samples?: Sample[] };
type Look = { what: string; requires: string[]; forbids: string[]; tokensEqual?: string };
type Ledger = { note: string; looks: Record<string, Look>; pages: Record<string, Entry>; files: Record<string, Entry>; emails: Record<string, Entry> };
const ledger = JSON.parse(read('tests', 'fixtures', 'page-looks.json')) as Ledger;

/** The page or email's problems against its look ([] when it wears it). */
function lookProblems(look: string, html: string): string[] {
  const L = ledger.looks[look];
  if (!L) return [`no look named ${look}`];
  const out: string[] = [];
  for (const r of L.requires) if (!new RegExp(r, 'i').test(html)) out.push(`lacks ${r}`);
  for (const f of L.forbids) if (new RegExp(f, 'i').test(html)) out.push(`carries ${f}`);
  return out;
}

/* ------------------------------------------------ the app, with fixtures */

class CaptureMailer implements Mailer {
  sent: MailMessage[] = [];
  status() {
    return { configured: true, transport: 'smtp' as const, from: 'looks', detail: 'captured (tests/page-looks.test.ts)' };
  }
  async send(m: MailMessage): Promise<MailResult> {
    this.sent.push(m);
    return { delivered: true, messageId: `<looks-${this.sent.length}@example.com>` };
  }
  async verify() {
    return { ok: true, detail: 'captured' };
  }
}

type Layer = {
  name: string;
  regexp: RegExp & { fast_slash?: boolean };
  route?: { path: string | string[]; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
};
/** A mounted router's prefix, read back from the pattern express 4 built for
 *  it (path-to-regexp 0.1: "^\/read\/?(?=\/|$)"). */
function mountOf(re: Layer['regexp']): string {
  if (re.fast_slash) return '';
  const m = /^\^(.*?)\\\/\?\(\?=\\\/\|\$\)$/.exec(re.source);
  if (!m) throw new Error(`a router is mounted on a pattern this guard cannot read back: ${re.source}`);
  return m[1].replace(/\\(.)/g, '$1');
}
/** Every "METHOD /path" the app's routers hold. */
function routesOf(stack: Layer[], prefix = '', out = new Set<string>()): Set<string> {
  for (const l of stack) {
    if (l.route) {
      for (const p of Array.isArray(l.route.path) ? l.route.path : [l.route.path]) {
        for (const m of Object.keys(l.route.methods)) out.add(`${m.toUpperCase()} ${prefix}${p}`);
      }
    } else if (l.name === 'router' && l.handle.stack) routesOf(l.handle.stack, prefix + mountOf(l.regexp), out);
  }
  return out;
}

const ARC = { mailFrom: 'Beuk readers <readers@example.com>', smtpUrl: 'smtp://u:p@127.0.0.1:9', suppressionSalt: 'salt-looks-0123456789abcdef-0123' };
const LOOSE = { max: 100_000, windowMs: 3_600_000 };
let db: Db;
let server: Server;
let base = '';
let config: Config;
let routes: Set<string>;
const mail = new CaptureMailer();
const arcMail = new CaptureMailer();
const cookies: Record<'writer' | 'admin', string> = { writer: '', admin: '' };
const fill: Record<string, string> = {};

type Answer = { status: number; type: string; text: string; location: string | null };
async function call(p: string, opts: { method?: string; json?: unknown; form?: Record<string, string>; as?: 'writer' | 'admin'; accept?: string } = {}): Promise<Answer & { cookie: string | null }> {
  const headers: Record<string, string> = { accept: opts.accept ?? 'text/html' };
  if (opts.as) headers.cookie = cookies[opts.as];
  let body: string | undefined;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    headers['content-type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  }
  const r = await fetch(`${base}${p}`, { method: opts.method ?? 'GET', headers, body, redirect: 'manual' });
  const session = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('beuk_session='));
  return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text(), location: r.headers.get('location'), cookie: session ? session.split(';')[0] : null };
}

before(async () => {
  db = await createTestDb();
  // Agora is off by default; it is on here so the router walk reaches its pages and they are classified.
  config = testConfig({ kofiUrl: 'https://ko-fi.com/example', arisEnabled: true, arc: ARC, agora: loadAgoraConfig({ AGORA_ENABLED: 'true' }, 'http://localhost') });
  const app = buildApp({ db, config, mailer: mail, arcMailer: arcMail, arcLimits: { claimPerIp: LOOSE, checkPerIp: LOOSE, codesPerAddress: LOOSE } });
  routes = routesOf((app as unknown as { _router: { stack: Layer[] } })._router.stack);
  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no server address');
  base = `http://127.0.0.1:${address.port}`;

  // A writer and an admin, signed in.
  for (const who of ['writer', 'admin'] as const) {
    const r = await call('/api/auth/register', { method: 'POST', json: { email: `${who}@looks.example.com`, password: 'correct horse battery' }, accept: 'application/json' });
    assert.equal(r.status, 201, r.text);
    cookies[who] = r.cookie ?? '';
  }
  await db.query("update users set is_admin = true where email = 'admin@looks.example.com'");

  // A book with a share link, and a book with a running ARC campaign and one claimed reader.
  const doc = (title: string) => ({
    meta: { title, author: 'Ada Moss', language: 'en', description: 'A tide story.' },
    sections: [{ id: 'sec-one', kind: 'body', type: 'chapter', number: 'One', title: 'First Light', content: 'It began with the tide.' }],
  });
  const book = async (title: string) => {
    const r = await call('/api/manuscripts', { method: 'POST', json: { doc: doc(title) }, as: 'writer', accept: 'application/json' });
    assert.equal(r.status, 201, r.text);
    return (JSON.parse(r.text) as { manuscript: { id: string } }).manuscript.id;
  };
  const share = await call('/api/shares', { method: 'POST', json: { manuscriptId: await book('The Salt Road') }, as: 'writer', accept: 'application/json' });
  assert.equal(share.status, 201, share.text);
  fill.shareToken = (JSON.parse(share.text) as { token: string }).token;
  const camp = await call('/api/arc', {
    method: 'POST',
    json: { manuscriptId: await book('The Tide Clock'), launchDate: '2027-02-14', closesAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), tz: 'Europe/London' },
    as: 'writer',
    accept: 'application/json',
  });
  assert.equal(camp.status, 201, camp.text);
  fill.signup = (JSON.parse(camp.text) as { signupToken: string }).signupToken;
  const claim = await call(`/arc/${fill.signup}`, { method: 'POST', form: { name: 'Rhea Fox', email: 'reader@looks.example.com' } });
  assert.equal(claim.status, 303, claim.text.slice(0, 300));
  fill.codeRef = new URL(claim.location!, base).searchParams.get('r')!;
  const code = /\b(\d{6})\b/.exec(arcMail.sent.find((m) => m.to === 'reader@looks.example.com')!.text)![1];
  const check = await call(`/arc/${fill.signup}/check`, { method: 'POST', form: { r: fill.codeRef, code } });
  assert.equal(check.status, 303, check.text.slice(0, 300));
  fill.copyToken = /^\/arc\/r\/([A-Za-z0-9_-]+)$/.exec(check.location ?? '')![1];
  const ready = arcMail.sent.find((m) => /\/arc\/m\/[A-Za-z0-9_-]+\/not-me/.test(m.text));
  fill.mailToken = /\/arc\/m\/([A-Za-z0-9_-]+)\/not-me/.exec(ready!.text)![1];

  // The first real slug of each content-driven page.
  const help = getHelpContent();
  fill.guide = [...help.guideBySlug.keys()][0];
  fill.errorCode = [...help.errorByCode.keys()][0];
  const course = [...getSchoolContent().courseBySlug.values()][0];
  fill.course = course.slug;
  fill.lesson = [...course.lessonBySlug.keys()][0];
  const issue = [...getWeeklyContent().issueByNumber.values()][0];
  fill.issue = String(issue.number);
  fill.story = [...issue.storyBySlug.values()].find((s) => s.hasPage)!.slug;
  fill.monthly = getWeeklyContent().monthlies![0].month;
  fill.bow = [...getBowmarketContent().itemBySlug.keys()][0];
  fill.drop = String(released(getDropsContent())[0].number);
  fill.post = getBlogContent().posts[0].slug;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const filled = (p: string) =>
  p.replace(/\{(\w+)\}/g, (_m, k: string) => {
    assert.ok(fill[k], `the guard has no value for {${k}}`);
    return encodeURIComponent(fill[k]);
  });

/* ------------------------------------------------ the ledger itself */

test('looks ledger: every entry names a known look and gives a reason', () => {
  for (const [kind, map] of [['pages', ledger.pages], ['files', ledger.files], ['emails', ledger.emails]] as const) {
    for (const [key, e] of Object.entries(map)) {
      assert.ok(ledger.looks[e.look], `${kind} "${key}": unknown look ${e.look}`);
      assert.ok(e.reason?.trim(), `${kind} "${key}" has a reason`);
    }
  }
  for (const [name, L] of Object.entries(ledger.looks)) assert.ok(L.what?.trim(), `look ${name} says what it is`);
});

/* ------------------------------------------------ complete */

test('looks complete: every route the app answers outside /api is in the ledger, and every ledgered route exists', () => {
  const outside = [...routes].filter((r) => !/^[A-Z]+ \/api(\/|$)/.test(r));
  assert.ok(outside.length > 60, `found ${outside.length} routes outside /api: the router walk lost most of them`);
  assert.ok(outside.includes('GET /privacy') && outside.includes('GET /read/:token') && outside.includes('GET /studio/*'), 'the walk reaches the mounted routers');
  const unlisted = outside.filter((r) => !(r in ledger.pages)).sort();
  assert.deepEqual(unlisted, [], 'new routes: classify each in tests/fixtures/page-looks.json with its look and a reason');
  const stale = Object.keys(ledger.pages).filter((k) => !k.startsWith('(') && !routes.has(k)).sort();
  assert.deepEqual(stale, [], 'ledger routes the app no longer has: take them off');
});

test('looks complete: every /api GET that answers HTML is in the ledger', async () => {
  // Params filled with a dummy; asked as the admin (who reaches everything)
  // and signed out. A route that answers HTML only for a real id (a stored
  // HTML export) cannot be found this way: those are ledgered by hand.
  const api = [...routes].filter((r) => /^GET \/api(\/|$)/.test(r));
  assert.ok(api.length > 30, `found ${api.length} /api GET routes`);
  const html: string[] = [];
  for (const r of api) {
    const p = r.slice(4).replace(/:\w+/g, 'looks-x').replace(/\*/g, 'looks-x');
    for (const as of ['admin', undefined] as const) {
      const a = await call(p, { as });
      if (/text\/html/i.test(a.type)) html.push(r);
    }
  }
  const unlisted = [...new Set(html)].filter((r) => !(r in ledger.pages));
  assert.deepEqual(unlisted, [], '/api routes that answer HTML: classify them');
  assert.ok(html.includes('GET /api/invite/preview'), 'the probe finds the invite preview (it answers HTML to the admin)');
});

const NOT_SCANNED = new Set(['client/next']);
function htmlFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(path.join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (name.startsWith('_') || name.startsWith('.') || NOT_SCANNED.has(rel)) continue;
    if (statSync(path.join(root, rel)).isDirectory()) htmlFiles(rel, out);
    else if (name.endsWith('.html')) out.push(rel);
  }
  return out;
}

test('looks complete: every HTML page under client/ is in the ledger, and so is every page the Caddyfile rewrites to', () => {
  const files = htmlFiles('client').sort();
  assert.ok(files.includes('client/site/index.html') && files.includes('client/reset/index.html'), 'the scan finds the static pages');
  assert.deepEqual(files.filter((f) => !(f in ledger.files)), [], 'new static pages: classify them');
  assert.deepEqual(Object.keys(ledger.files).filter((f) => !files.includes(f)), [], 'ledgered files that are gone: take them off');
  const rewrites = [...read('Caddyfile').matchAll(/rewrite \* (\/site\/[\w/.-]+\.html)/g)].map((m) => `client${m[1]}`);
  assert.ok(rewrites.length >= 10, `found ${rewrites.length} Caddy rewrites`);
  assert.deepEqual(rewrites.filter((f) => !(f in ledger.files)), [], 'the Caddyfile serves a page the ledger does not know');
});

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? tsFiles(p) : name.endsWith('.ts') ? [p] : [];
  });
}
/** Every `email-kind:` marker in src/, with the lines after it (the send). */
function emailMarkers(): Map<string, { file: string; after: string }> {
  const out = new Map<string, { file: string; after: string }>();
  for (const file of tsFiles(path.join(root, 'src'))) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const m = /email-kind: ([a-z-]+)/.exec(line);
      if (m) out.set(m[1], { file: path.relative(root, file).split(path.sep).join('/'), after: lines.slice(i + 1, i + 9).join('\n') });
    });
  }
  return out;
}

test('looks complete: every email kind marked in src/ is in the ledger, and nothing else is', () => {
  const kinds = [...emailMarkers().keys()].sort();
  assert.ok(kinds.length >= 15, `found ${kinds.join(', ')}`);
  assert.deepEqual(kinds.filter((k) => !(k in ledger.emails)), [], 'new email kinds: classify them');
  assert.deepEqual(Object.keys(ledger.emails).filter((k) => !kinds.includes(k)), [], 'ledgered email kinds with no marker in src/: take them off');
});

/* ------------------------------------------------ true */

test('looks true: every page sample answers in its look', async (t) => {
  const built = existsSync(path.join(root, 'client', 'next', 'index.html'));
  let checked = 0;
  for (const [key, entry] of Object.entries(ledger.pages)) {
    for (const s of entry.samples ?? []) {
      const p = filled(s.path);
      await t.test(`${key} ← ${s.method ?? 'GET'} ${s.path}${s.as ? ` (${s.as})` : ''}`, async (st) => {
        if (s.needsBuild && !built) {
          st.skip('no 2.0 build on disk (client/next/ is built in the image and gitignored); the studio\'s look is studio/test/look.test.ts');
          return;
        }
        const form = s.form ? Object.fromEntries(Object.entries(s.form).map(([k, v]) => [k, v.replace(/\{(\w+)\}/g, (_m, n: string) => fill[n] ?? '')])) : undefined;
        const a = await call(p, { method: s.method, form, as: s.as, accept: s.accept });
        assert.equal(a.status, s.status, `${p} answered ${a.status}: ${a.text.slice(0, 200)}`);
        if (entry.look === 'not-a-page' || entry.look === 'writer-content') {
          assert.doesNotMatch(a.type, /text\/html/i, `${p} answers HTML but is ledgered as ${entry.look}`);
          return;
        }
        assert.match(a.type, /text\/html/i, `${p} is ledgered as a page in ${entry.look}`);
        assert.deepEqual(lookProblems(entry.look, a.text), [], `${p} does not wear ${entry.look}`);
        checked++;
      });
    }
  }
  assert.ok(checked > 40, `${checked} page samples checked`);
});

test('looks true: every static page under client/ carries its look', () => {
  for (const [file, entry] of Object.entries(ledger.files)) {
    assert.deepEqual(lookProblems(entry.look, read(file)), [], `${file} does not wear ${entry.look}`);
  }
});

test('looks true: the landing page\'s own copy of the site tokens is the same as client/site/site.css', () => {
  const rootBlock = (css: string) => {
    const m = /:root\s*\{([^}]*)\}/.exec(css);
    assert.ok(m, 'a :root block');
    return m[1].replace(/\s+/g, ' ').trim();
  };
  for (const [file, entry] of Object.entries(ledger.files)) {
    const want = ledger.looks[entry.look].tokensEqual;
    if (!want) continue;
    assert.equal(rootBlock(read(file)), rootBlock(read(want)), `${file}'s :root tokens drifted from ${want}`);
  }
});

/** Each email kind, rendered by its own builder (an array when one kind is
 *  a door for several builders). */
function emailRenders(c: Config): Record<string, () => string | string[]> {
  const at = new Date('2026-11-28T12:00:00Z');
  const ctx = (lang: 'en' | 'ar') => ({ lang, title: 'The Tide Clock', author: 'Ada Moss', mailToken: 'TOKEN' });
  const readers = (lang: 'en' | 'ar') => [
    arcCodeEmail(c, ctx(lang), '482913', { name: 'Rhea Fox', codePage: `${c.appBaseUrl}/arc/S/check?r=R` }).html,
    arcReadyEmail(c, ctx(lang), `${c.appBaseUrl}/arc/r/T`).html,
    arcPendingEmail(c, ctx(lang)).html,
    arcApprovedEmail(c, ctx(lang), `${c.appBaseUrl}/arc/r/T`).html,
    arcDeclinedEmail(c, ctx(lang)).html,
  ];
  return {
    'signup-confirm': () => signupConfirmEmail(c, `${c.appBaseUrl}/account/confirm?token=T`).html,
    welcome: () => [
      welcomeEmail(c, `${c.appBaseUrl}/account/confirm?token=T`, { billingOn: false, trial: null, priceLabel: null }).html,
      welcomeEmail(c, `${c.appBaseUrl}/account/confirm?token=T`, { billingOn: true, trial: { active: true, startedAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-22T00:00:00Z', daysLeft: 21 }, priceLabel: '$9' }).html,
    ],
    'password-reset': () => resetEmail(c, `${c.appBaseUrl}/reset?token=T`).html,
    'email-change-confirm': () => changeConfirmEmail(c, `${c.appBaseUrl}/account/confirm?token=T`, 'old@example.com').html,
    'email-change-notice': () => changeNoticeEmail(c, 'new@example.com').html,
    'security-new-sign-in': () => newSignInEmail(c, 'Firefox on Windows', at).html,
    'security-two-step-on': () => twoStepOnEmail(c, at).html,
    'security-two-step-off': () => twoStepOffEmail(c, at).html,
    'security-recovery-used': () => recoveryUsedEmail(c, 7, at).html,
    'security-recovery-new': () => recoveryNewEmail(c, at).html,
    'security-app-connected': () => appConnectedEmail(c, { clientName: 'An app', redirectHost: 'app.example.com', scopes: ['books:read'] }, at).html,
    'trial-ending': () => trialEndingMessage(c, 'w@example.com', '2026-12-01T12:00:00Z').html,
    invite: () => [inviteHtml(c, 'Myra', 'cid:beuk-logo'), inviteHtml(c, 'Myra', 'cid:beuk-logo', 'A note.')],
    'arc-code': () => [readers('en')[0], readers('ar')[0]],
    'arc-ready': () => [readers('en')[1], readers('ar')[1]],
    'arc-pending': () => [readers('en')[2], readers('ar')[2]],
    'arc-approved': () => [readers('en')[3], readers('ar')[3]],
    'arc-declined': () => [readers('en')[4], readers('ar')[4]],
    'arc-reader': () => [...readers('en'), ...readers('ar')],
    'arc-author-waiting': () => [arcAuthorWaitingEmail(c, 'The Tide Clock', 1).html, arcAuthorWaitingEmail(c, 'The Tide Clock', 3).html],
    'agora-invite': () => buildAgoraInviteEmail({ to: 'rhea@example.com', ownerName: 'Ada Moss', bookTitle: 'The Tide Clock', role: 'co_author', inviteUrl: `${c.appBaseUrl}/agora/invite/T` }).html ?? '',
    'agora-removed': () => buildAgoraRemovalEmail({ to: 'rhea@example.com', ownerName: 'Ada Moss', bookTitle: 'The Tide Clock' }).html ?? '',
    'agora-assigned': () =>
      buildAgoraAssignedEmail({ to: 'rhea@example.com', assignerName: 'Ada Moss', bookTitle: 'The Tide Clock', chapterTitle: 'Chapter 3', commentBody: 'The tide times here disagree with chapter 2.', bookUrl: 'https://beuk.studio/studio/?book=x' }).html ?? '',
    'agora-owner-deleted': () => buildOwnerDeletedAccountEmail({ to: 'rhea@example.com', ownerName: 'Ada Moss', bookTitle: 'The Tide Clock' }).html ?? '',
    'agora-circle-closed': () => buildAgoraCircleClosedEmail({ to: 'rhea@example.com', ownerName: 'Ada Moss', bookTitle: 'The Tide Clock' }).html ?? '',
    'agora-book-deleted': () => buildAgoraBookDeletedEmail({ to: 'rhea@example.com', ownerName: 'Ada Moss', bookTitle: 'The Tide Clock' }).html ?? '',
  };
}
/** Kinds composed inline at their send: the lines after the marker must call this. */
const INLINE: Record<string, RegExp> = { 'housekeeping-test': /\brenderEmail\(/ };

test('looks true: every email kind renders in its look', () => {
  const renders = emailRenders(testConfig({ mailFrom: 'Beuk <hello@example.com>' }));
  const markers = emailMarkers();
  for (const [kind, entry] of Object.entries(ledger.emails)) {
    const at = markers.get(kind);
    assert.ok(at, `${kind} has a marker`);
    if (entry.look === 'text-only') {
      const send = at.after.split('\n').find((l) => /\.send\(/.test(l)) ?? '';
      assert.ok(send, `${at.file}: ${kind}'s send follows its marker`);
      assert.doesNotMatch(send, /\bhtml\b/, `${at.file}: ${kind} is ledgered text-only but its send carries html`);
      continue;
    }
    if (INLINE[kind]) {
      // renderEmail is the account layout: an inline kind is checked by the call it makes.
      assert.equal(entry.look, 'account-email', `${kind}: an inline kind the guard cannot render must be an account-email made by renderEmail`);
      assert.match(at.after, INLINE[kind], `${at.file}: ${kind} is composed with ${INLINE[kind]}`);
      continue;
    }
    const render = renders[kind];
    assert.ok(render, `${kind} (${entry.look}): the guard has no renderer for it — add one to emailRenders`);
    const out = render();
    for (const html of Array.isArray(out) ? out : [out]) {
      assert.ok(html && html.length > 50, `${kind} renders HTML`);
      assert.deepEqual(lookProblems(entry.look, html), [], `${kind} does not wear ${entry.look}`);
    }
  }
  for (const kind of Object.keys(renders)) assert.ok(kind in ledger.emails, `emailRenders names ${kind}, which the ledger does not`);
});
