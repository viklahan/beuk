import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadConfig, type Config } from '../src/config.js';
import { SITE_FILES } from '../src/i18n/server.js';
import { applyConditionals, legalFlags, parseLegalSource, renderLegalBody, type LegalFlags } from '../src/legal/render.js';
import { renderReaderPage } from '../src/shares/reader.js';
import { SITE_FOOT_LINKS, SITE_ICON_HTML, SITE_NAV_LINKS } from '../src/warmth/pages.js';
import { createTestDb, startTestServer, testConfig } from './helpers.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');

async function withServer(overrides: Partial<Config>, fn: (base: string) => Promise<void>): Promise<void> {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, overrides);
  try {
    await fn(server.base);
  } finally {
    await server.close();
  }
}

async function get(base: string, p: string): Promise<{ status: number; type: string; html: string }> {
  const res = await fetch(`${base}${p}`);
  return { status: res.status, type: res.headers.get('content-type') ?? '', html: await res.text() };
}

const NO_SLOTS: Partial<Config> = {
  supportEmail: null,
  legal: { operatorName: null, contactEmail: null, jurisdiction: null, postalAddress: null, hostingLocation: null, effectiveDate: null },
};

const ALL_SLOTS: Partial<Config> = {
  legal: {
    operatorName: 'Ada <Example> Lovelace',
    contactEmail: 'privacy@example.com',
    jurisdiction: 'England and Wales',
    postalAddress: '1 Example Street, Exampletown',
    hostingLocation: 'Germany (Hetzner)',
    effectiveDate: '2026-11-01',
  },
};

/** The parts of a page a CSP (the Caddyfile's) would judge. */
function cspIssues(html: string, policy: string): string[] {
  const issues: string[] = [];
  // Inline scripts: every <script> must have a src (script-src 'self';
  // the warmth chrome carries none inline, and none are needed).
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc=/.test(m[1])) issues.push(`inline <script>: ${m[2].slice(0, 60)}`);
  }
  if (/\son[a-z]+\s*=/i.test(html.replace(/<!--[\s\S]*?-->/g, ''))) issues.push('inline event handler attribute');
  if (/javascript:/i.test(html)) issues.push('javascript: URL');
  // External resources must be on a host the policy names for that kind.
  const directive = (name: string) => new RegExp(`${name} ([^;]+)`).exec(policy)?.[1] ?? '';
  for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="(https?:\/\/[^"/]+)/gi)) {
    if (!directive('style-src').includes(m[1])) issues.push(`stylesheet host not allowed: ${m[1]}`);
  }
  for (const m of html.matchAll(/<(?:script|img)\b[^>]*src="(https?:\/\/[^"/]+)/gi)) {
    issues.push(`third-party script/img: ${m[1]}`);
  }
  return issues;
}

const caddyPolicy = (): string => {
  const m = /header \?Content-Security-Policy "([^"]+)"/.exec(read('Caddyfile'));
  assert.ok(m, 'Caddyfile policy');
  return m[1];
};

test('legal: /privacy and /terms serve 200 HTML that covers every inventory category', async () => {
  await withServer({}, async (base) => {
    const privacy = await get(base, '/privacy');
    assert.equal(privacy.status, 200);
    assert.match(privacy.type, /text\/html/);
    for (const needle of [
      'IndexedDB', // the device copy
      'argon2id', // password hash
      'beuk_session', // session cookie
      '30 days', // SESSION_TTL_DAYS default in testConfig
      'export archive',
      'EPUBCheck',
      'writing streak',
      'Password resets',
      'beuk_reader', // reader-count cookie
      'hash of their IP address', // comment ip_hash
      // named reading links (2026-11-08): the open link's reach, a named link's name stamp and opened dates
      'Anyone who has the open link can read the book and every comment left through it',
      'A named link shows only its own comments',
      'On a named link you see only your own comments', // privacy bullet: a named reader sees no one else's
      "doesn't use the <code>beuk_reader</code> count", // named opens are not in the reader-count cookie (as rendered)
      'shown on every page of your copy',
      'updated at most once an hour',
      // the authorship record (2026-11-09): what a stamp holds, and the locked backup's password
      'fingerprint',
      'never leaves your device',
      // final fix M5: a stamp's every field named, the fingerprint is of the book, and stamps in the backups and retention lists
      "the book's internal id",
      'worked out from the book',
      'authorship stamps, share copies and comments',
      'Account, books, exports, authorship stamps,',
      // account hardening (2026-11-09): the device label, no IP address, two-step and the security emails
      'device label',
      'It keeps no IP address',
      'two-step sign-in',
      'recovery codes are stored only as hashes',
      'security emails',
      'security.json',
      'Help search',
      'first 200 characters',
      'Founders',
      'no access log',
      'in memory only',
      'security policy', // CSP reports
      'Backups',
      'not deleted automatically',
      'serve their typefaces from Beuk',
      'Openverse',
    ]) {
      assert.ok(privacy.html.includes(needle), `/privacy should mention ${needle}`);
    }
    assert.match(privacy.html, /Delete your account:<\/strong> write to/);
    assert.doesNotMatch(privacy.html, /googleapis|gstatic|Google receives/, 'the fonts are self-hosted: the page must not say otherwise');
    assert.match(privacy.html, /Drafted from the code on 2026-10-25[^>]*Not legal advice/);
    assert.match(privacy.html, /<h2 id="your-rights-and-how-to-use-them">/);

    const terms = await get(base, '/terms');
    assert.equal(terms.status, 200);
    for (const needle of [
      'Your writing is yours',
      'free to use',
      'without an account',
      'Please don',
      'Reading copies are yours to look after',
      'backups are best effort',
      'Export a backup',
      'As it is',
      'Limits on responsibility',
      'To delete your account',
      'Changes',
    ]) {
      assert.ok(terms.html.includes(needle), `/terms should mention ${needle}`);
    }
    assert.match(terms.html, /Drafted from the code on 2026-10-25[^>]*Not legal advice/);
    // Trailing-slash forms answer too.
    assert.equal((await get(base, '/privacy/')).status, 200);
    assert.equal((await get(base, '/terms/')).status, 200);
  });
});

test('legal: unset operator details are left out, never shown as in progress', async () => {
  await withServer({ ...NO_SLOTS, supportEmail: 'shelf@example.com' }, async (base) => {
    for (const p of ['/privacy', '/terms']) {
      const { html } = await get(base, p);
      assert.doesNotMatch(html, /data-legal-incomplete|data-legal-pending/, `${p}: no in-progress box or notice`);
      assert.doesNotMatch(html, /still being completed|has not been published|will be published|pre-launch|being completed|\byet\b/i, `${p}: no unfinished wording`);
      assert.doesNotMatch(html, /\{\{|\}\}|\[\[|undefined|null\b/, `${p}: no raw slot`);
      assert.match(html, /mailto:shelf@example\.com/, `${p}: contact still shown`);
      assert.match(html, p === '/privacy' ? /Last changed 26 December 2026\./ : /Last changed 16 November 2026\./, `${p}: the content file's own date`);
    }
    const terms = (await get(base, '/terms')).html;
    assert.doesNotMatch(terms, /The law that applies|governed by the law/, 'no governing-law section while unset');
    const privacy = (await get(base, '/privacy')).html;
    assert.doesNotMatch(privacy, /server is located/i);
    assert.match(privacy, /served from Beuk&#39;s own server\. The services|served from Beuk's own server\. The services/, 'hosting sentence collapses cleanly');
    for (const [p, html] of [['/terms', terms], ['/privacy', privacy]]) {
      assert.doesNotMatch(html.replace(/<[^>]+>/g, ''), /\.\./, `${p}: never a doubled full stop`);
    }
  });
});

test('legal: SUPPORT_EMAIL stands in for an unset LEGAL_CONTACT_EMAIL', async () => {
  await withServer({ supportEmail: 'shelf@example.com' }, async (base) => {
    const { html } = await get(base, '/privacy');
    assert.match(html, /<a href="mailto:shelf@example\.com">shelf@example\.com<\/a>/);
  });
  const cfg = loadConfig({ SUPPORT_EMAIL: 'help@example.com' } as NodeJS.ProcessEnv);
  assert.equal(cfg.legal.contactEmail, null);
  const cfg2 = loadConfig({ SUPPORT_EMAIL: 'help@example.com', LEGAL_CONTACT_EMAIL: ' law@example.com ' } as NodeJS.ProcessEnv);
  assert.equal(cfg2.legal.contactEmail, 'law@example.com');
  assert.equal(loadConfig({ LEGAL_EFFECTIVE_DATE: '2026-02-30' } as NodeJS.ProcessEnv).legal.effectiveDate, null);
  assert.equal(loadConfig({ LEGAL_EFFECTIVE_DATE: 'soon' } as NodeJS.ProcessEnv).legal.effectiveDate, null);
  assert.equal(loadConfig({ LEGAL_EFFECTIVE_DATE: '2026-11-01' } as NodeJS.ProcessEnv).legal.effectiveDate, '2026-11-01');
  assert.equal(loadConfig({} as NodeJS.ProcessEnv).legal.operatorName, null);
});

test('legal: set slots render their values (escaped) and no notice', async () => {
  await withServer(ALL_SLOTS, async (base) => {
    for (const p of ['/privacy', '/terms']) {
      const { html } = await get(base, p);
      assert.doesNotMatch(html, /data-legal-incomplete|data-legal-pending/, `${p}: nothing pending`);
      assert.match(html, /Ada &lt;Example&gt; Lovelace/, `${p}: operator, escaped`);
      assert.match(html, /1 Example Street, Exampletown/);
      assert.match(html, /mailto:privacy@example\.com/);
      assert.match(html, /In effect from 1 November 2026\./);
      assert.doesNotMatch(html, /\{\{|\[\[/);
    }
    assert.match((await get(base, '/terms')).html, /The law that applies[\s\S]*governed by the law of England and Wales/);
    assert.match((await get(base, '/privacy')).html, /The server is located in Germany \(Hetzner\)\./);
  });
});

test('legal: feature blocks follow this server\'s configuration', async () => {
  // Defaults: no billing, no Ko-fi, no off-site, no Pexels, no SMTP.
  await withServer({}, async (base) => {
    const privacy = (await get(base, '/privacy')).html;
    const terms = (await get(base, '/terms')).html;
    assert.doesNotMatch(privacy, /Stripe|Backblaze|Pexels|Ko-fi/);
    assert.doesNotMatch(terms, /Stripe|paid plan|Ko-fi/);
  });
  await withServer({ backupIntervalHours: 24 }, async (base) => {
    const privacy = (await get(base, '/privacy')).html;
    assert.match(privacy, /makes a backup of its data every 24 hours/);
    assert.doesNotMatch(privacy, /by hand/);
  });
  const offsite = { ...testConfig().offsite, b2KeyId: 'k', b2ApplicationKey: 'a', b2Bucket: 'b', b2Endpoint: 'https://s3.example', resticPassword: 'p' };
  await withServer(
    { kofiUrl: 'https://ko-fi.com/test', offsite, pexelsApiKey: 'px', smtpUrl: 'smtp://x@y:587', mailFrom: 'Beuk <a@b.c>' },
    async (base) => {
      const privacy = (await get(base, '/privacy')).html;
      assert.match(privacy, /Backblaze B2/);
      assert.match(privacy, /one a day for 7 days, one a week for 4 weeks, and one a month for 12 months/);
      assert.match(privacy, /Pexels/);
      assert.match(privacy, /Ko-fi/);
      assert.match(privacy, /password-reset link/);
      assert.match(privacy, /makes backups of the server&#39;s data by hand|makes backups of the server's data by hand/, 'testConfig: schedule off');
      assert.doesNotMatch(privacy, /every 0 hours/);
      const terms = (await get(base, '/terms')).html;
      assert.match(terms, /A tip says thank you and buys nothing/);
      assert.doesNotMatch(terms, /paid plan/, 'test-free: billing still off');
    },
  );
  // BYOK: every sentence about AI keys follows ARIS_ENABLED.
  await withServer({}, async (base) => assert.doesNotMatch((await get(base, '/privacy')).html, /BYOK|AI key|AI provider/));
  await withServer({ arisEnabled: true, arisKeySecret: 'x'.repeat(32) }, async (base) => {
    const privacy = (await get(base, '/privacy')).html;
    assert.match(privacy, /<h2[^>]*>Your own AI key \(BYOK\)<\/h2>/);
    assert.match(privacy, /<a href="\/byok">The BYOK page<\/a>/);
    assert.match(privacy, /never your AI key/);
    assert.match(privacy, /<strong>Your AI provider \(BYOK\)\.<\/strong>/);
    assert.match(privacy, /<strong>Your AI key:<\/strong> until you remove it/);
  });
  // Billing counts only when live: a test-mode key is not "paid plans".
  const testMode = legalFlags(testConfig({ stripeSecretKey: 'sk_test_x', stripePriceId: 'price_1', stripeWebhookSecret: 'whsec_x' }));
  assert.equal(testMode.billing, false);
  const live = legalFlags(testConfig({ stripeSecretKey: 'sk_live_x', stripePriceId: 'price_1', stripeWebhookSecret: 'whsec_x' }));
  assert.equal(live.billing, true);
  const doc = parseLegalSource(read('content', 'legal', 'terms.md'));
  assert.match(renderLegalBody('terms', doc, testConfig({ stripeSecretKey: 'sk_live_x', stripePriceId: 'price_1', stripeWebhookSecret: 'whsec_x' })), /paid plan/);
});

/* What the code does is held by studio/test/bring.test.ts (offered, imported, refused, a day old) and
   tests/old-fonts-browser.test.ts (what the button keeps, what the page itself deletes). */
test('legal: /privacy says what /old-fonts keeps in the browser, when it is sent and when it is deleted', async () => {
  await withServer({}, async (base) => {
    const { html } = await get(base, '/privacy');
    const from = html.indexOf('<h2 id="books-in-old-indian-fonts">');
    assert.notEqual(from, -1);
    const section = html.slice(from, html.indexOf('<h2', from + 1)).replace(/&#39;/g, "'");
    assert.match(section, /<a href="\/old-fonts">/);
    const button = SITE_FILES.find((f) => f.feature === 'oldfonts')!.strings.en!['oldfonts.app.bring']!;
    assert.ok(section.includes(`only if you press <strong>${button}</strong>`), 'the button by the name it has on the page');
    for (const says of ['the file, any font files you added to it, the file\'s name and the time', 'on your device', 'nothing, until you\'ve signed up or signed in and brought the book in', 'as soon as you say no', 'when the import ends, even if you cancelled it or it didn\'t work', 'once a day has passed']) assert.ok(section.includes(says), says);
    assert.match(html, /<strong>A file the old-fonts page keeps, in your own browser:<\/strong>/);
  });
});

test('legal: every flag combination leaves no directive or unknown slot behind', () => {
  const names: (keyof LegalFlags)[] = ['billing', 'kofi', 'offsite', 'stock', 'mail', 'schedule', 'noschedule', 'byok'];
  for (const page of ['privacy', 'terms'] as const) {
    const source = read('content', 'legal', `${page}.md`);
    assert.equal((source.match(/^\[\[if /gm) ?? []).length, (source.match(/^\[\[end\]\]/gm) ?? []).length, `${page}: balanced blocks`);
    const doc = parseLegalSource(source);
    assert.equal(doc.updated, { privacy: '2026-12-26', terms: '2026-11-16' }[page], `${page}: the date of its last change`);
    for (let mask = 0; mask < 1 << names.length; mask++) {
      const flags = Object.fromEntries(names.map((n, i) => [n, Boolean(mask & (1 << i))])) as unknown as LegalFlags;
      const md = applyConditionals(doc.body, flags);
      assert.doesNotMatch(md, /\[\[/, `${page} mask ${mask}`);
    }
    const html = renderLegalBody(page, doc, testConfig());
    assert.doesNotMatch(html, /\{\{|\}\}/, `${page}: every slot filled`);
  }
});

test('legal: 0 CSP issues against the enforced Caddyfile policy', async () => {
  const policy = caddyPolicy();
  for (const overrides of [NO_SLOTS, ALL_SLOTS, { kofiUrl: 'https://ko-fi.com/test' }]) {
    await withServer(overrides, async (base) => {
      for (const p of ['/privacy', '/terms']) {
        const { html } = await get(base, p);
        assert.deepEqual(cspIssues(html, policy), [], `${p}`);
      }
    });
  }
});

test('legal: linked from Help, warmth pages, reset, the reader and the studio', async () => {
  await withServer({ kofiUrl: 'https://ko-fi.com/test' }, async (base) => {
    for (const p of ['/help/', '/help/errors', '/thanks', '/support', '/changelog', '/roadmap', '/privacy', '/terms']) {
      const { status, html } = await get(base, p);
      assert.equal(status, 200, p);
      assert.match(html, /<a href="\/privacy"[^>]*>Privacy<\/a>/, `${p}: Privacy link`);
      assert.match(html, /<a href="\/terms"[^>]*>Terms<\/a>/, `${p}: Terms link`);
    }
  });
  assert.match(read('client', 'reset', 'index.html'), /<a href="\/privacy">Privacy<\/a> · <a href="\/terms">Terms<\/a>/);
  const reader = renderReaderPage({
    nonce: 'n',
    token: 't',
    snapshot: { v: 1, title: 'T', subtitle: '', author: '', language: 'en', sections: [{ id: 's1', kind: 'body', type: 'chapter', label: 'One', html: '<p>x</p>' }] },
    chapter: 0,
    allowComments: true,
    readerNameRequired: false,
  });
  assert.match(reader, /<a href="\/privacy" rel="noreferrer">Privacy<\/a>/);
  assert.match(reader, /<a href="\/terms" rel="noreferrer">Terms<\/a>/);

  const studio = read('client', 'index.html');
  assert.match(studio, /id="authLegal"[^\n]*href="\/privacy"[^\n]*href="\/terms"/);
  assert.match(studio, /id="legalLinksSettings" hidden[^\n]*href="\/privacy"[^\n]*href="\/terms"/);
  assert.match(studio, /ll\.hidden = !cloud\.available/);
  const block = /const LEGAL_STRINGS = \{\n([\s\S]*?)\n {6}\};/.exec(studio);
  assert.ok(block, 'LEGAL_STRINGS block');
  const langs = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'ja', 'zh-Hans'];
  const rows = block[1].split('\n');
  assert.equal(rows.length, 13);
  for (const [i, lang] of langs.entries()) {
    assert.ok(rows[i].trim().startsWith(`"${lang}": {`), `${lang} row`);
    for (const key of ['legal.authLine', 'legal.settingsLine', 'legal.privacy', 'legal.terms']) {
      assert.match(rows[i], new RegExp(`"${key.replace('.', '\\.')}": "[^"]+"`), `${lang} ${key}`);
    }
  }
});

// V, 2026-11-28: "these pages need to follow the theme for the rest of the pages on Beuk: /privacy, /terms".
test("legal: /privacy and /terms wear the public site's look around the same text, word for word", async () => {
  for (const overrides of [NO_SLOTS, ALL_SLOTS, { kofiUrl: 'https://ko-fi.com/test' }]) {
    const db = await createTestDb();
    const server = await startTestServer(db, undefined, overrides);
    try {
      for (const page of ['privacy', 'terms'] as const) {
        const { status, html } = await get(server.base, `/${page}`);
        assert.equal(status, 200, page);
        // The site's faces and sheet (as /features, /ramp and /school), plus the paper look for the text.
        for (const sheet of ['/assets/fonts/fonts-site.css', '/site/site.css', '/site/legal.css']) {
          assert.ok(html.includes(`<link rel="stylesheet" href="${sheet}" />`), `${page}: ${sheet}`);
          assert.ok(existsSync(path.join(root, 'client', sheet)), `${sheet} is on disk`);
        }
        assert.doesNotMatch(html, /warmth\.css|fonts-help\.css|class="site-head"|class="site-foot"/, `${page}: off the warmth chrome`);
        assert.ok(html.includes(SITE_ICON_HTML), `${page}: the site's tab icon`);
        // The site's top bar and footer, with the site's own link sets.
        assert.match(html, /<header class="topbar">[\s\S]*<a class="lockup" href="\/\?home" aria-label="Beuk — home">/);
        for (const [href, text] of SITE_NAV_LINKS) assert.match(html, new RegExp(`<a class="[^"]+" href="${href.replace(/[?]/g, '\\?')}">${text}</a>`), `${page} top bar: ${text}`);
        const footer = /<footer>[\s\S]*<\/footer>/.exec(html)?.[0] ?? '';
        for (const [href, text] of SITE_FOOT_LINKS) assert.ok(footer.includes(`<a href="${href}">${text}</a>`), `${page} footer: ${text}`);
        assert.ok(footer.includes('<p class="footline">beuk.studio — your EPUB &amp; print studio.</p>'), `${page}: the footline`);
        // The text: renderLegalBody's article, byte for byte, for this server's settings.
        const doc = parseLegalSource(read('content', 'legal', `${page}.md`));
        assert.ok(html.includes(`<div class="wrap">\n${renderLegalBody(page, doc, server.config)}\n      </div>`), `${page}: the article word for word`);
        assert.ok(html.includes(`<title>${doc.title} — Beuk</title>`), `${page}: the title`);
        assert.ok(html.includes(`<link rel="canonical" href="${server.config.appBaseUrl}/${page}" />`), `${page}: canonical`);
        // No script and no inline style at all.
        assert.doesNotMatch(html, /<script\b|\sstyle="|<style\b/, `${page}: nothing inline`);
      }
    } finally {
      await server.close();
    }
  }
});

test('legal: Caddy proxies the pages to the app, and the workers leave them to the network', () => {
  const caddy = read('Caddyfile');
  const legal = caddy.indexOf('handle /privacy* {');
  assert.ok(legal > 0 && caddy.indexOf('handle /terms* {') > 0, 'handle blocks');
  assert.ok(legal < caddy.indexOf('# === STATIC CLIENT ==='), 'before the static fallback');
  assert.match(caddy.slice(legal, legal + 60), /reverse_proxy app:3000/);
  // the root worker (client/sw.js) retires itself and answers nothing (tests/sw-retire.test.ts); 1.0's fallback copy:
  for (const sw of [read('client', 'assets', 'sw.js')]) {
    assert.match(sw, /\(help\|support\|thanks\|changelog\|roadmap\|privacy\|terms[|)]/);
    assert.match(sw, /const BEUK_CACHE = "beuk-shell-v22"/);
  }
  const env = read('.env.example');
  for (const k of ['LEGAL_OPERATOR_NAME', 'LEGAL_CONTACT_EMAIL', 'LEGAL_POSTAL_ADDRESS', 'LEGAL_JURISDICTION', 'LEGAL_HOSTING_LOCATION', 'LEGAL_EFFECTIVE_DATE']) {
    assert.match(env, new RegExp(`^${k}=$`, 'm'), `.env.example ${k}`);
    assert.match(read('docker-compose.yml'), new RegExp(`${k}: \\$\\{${k}:-\\}`), `compose ${k}`);
  }
});

/* Every email the code can send is named on the privacy page: each
 * `email-kind:` marker in src/ maps to words privacy.md must contain
 * (a new kind fails here until the page and this table say it). */
const EMAIL_KIND_NEEDLES: Record<string, string> = {
  welcome: 'a welcome email with a link to confirm your address',
  'signup-confirm': 'that confirmation link again',
  'email-change-confirm': 'a link to confirm the new address, sent to it',
  'email-change-notice': 'a notice to your old address',
  'password-reset': 'the password-reset link',
  'trial-ending': 'one reminder shortly before your free trial ends',
  'security-new-sign-in': 'signed in to from a device label none of your other sign-ins has',
  'security-two-step-on': 'when two-step sign-in is turned on or off',
  'security-two-step-off': 'when two-step sign-in is turned on or off',
  'security-recovery-used': 'when a recovery code is used',
  'security-recovery-new': 'when new recovery codes are made',
  'security-app-connected': 'when an app is connected to your account',
  'housekeeping-test': 'a test email an admin asks for',
  'backup-alert': 'backup alerts to the operator',
  'self-check-probe': 'a self-check message that is never delivered',
  invite: 'an invitation to try Beuk',
  // ARC campaigns (slice 1): the reader emails and the author's notice.
  'arc-code': 'a 6-digit code to confirm your address',
  'arc-ready': 'a link to your advance copy',
  'arc-pending': 'that your request is waiting for the author',
  'arc-approved': 'when the author approves or declines your request',
  'arc-declined': 'when the author approves or declines your request',
  'arc-author-waiting': 'when a reader is waiting for your approval',
  // The send in src/arc/mail.ts that every reader email goes through (Task 2's own kind).
  'arc-reader': 'Every email to a reader says why it was sent',
  // Agora (writing circles), sent only while AGORA_ENABLED is on.
  'agora-invite': 'an invitation to write a book with its owner',
  'agora-removed': 'when the owner removes you from a circle',
  'agora-circle-closed': 'closes the circle',
  'agora-book-deleted': 'deletes the book',
  'agora-owner-deleted': 'or deletes their account',
  // Part 3 (2026-12-16; the privacy wording awaits V's approval)
  'agora-assigned': 'when someone in the circle assigns you a comment',
};

function srcKinds(): Set<string> {
  const kinds = new Set<string>();
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = path.join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.ts')) for (const m of readFileSync(p, 'utf8').matchAll(/email-kind: ([a-z-]+)/g)) kinds.add(m[1]);
    }
  };
  walk(path.join(root, 'src'));
  return kinds;
}

test('legal: privacy.md names every kind of email the code can send', () => {
  const md = read('content', 'legal', 'privacy.md');
  const kinds = srcKinds();
  assert.ok(kinds.size >= 13, `found ${[...kinds].join(', ')}`);
  for (const k of kinds) {
    const needle = EMAIL_KIND_NEEDLES[k];
    assert.ok(needle, `email kind ${k} has no entry in EMAIL_KIND_NEEDLES: add it to privacy.md and here`);
    assert.ok(md.includes(needle), `privacy.md should mention ${k}: "${needle}"`);
  }
  assert.ok(kinds.has('trial-ending'), 'the trial-ending email carries its marker');
  assert.ok(kinds.has('email-change-notice'));
});
