import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { COMPARE_SLUGS } from '../src/routes/site.js';
import { INVITABLE_ROLES } from '../src/agora/types.js';
import { createTestDb, startTestServer } from './helpers.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');

// The site pages beside the landing page: /features, /compare and /compare/<slug>.
const PAGES: { file: string[]; url: string }[] = [
  { file: ['client', 'site', 'features.html'], url: '/features' },
  { file: ['client', 'site', 'ramp.html'], url: '/ramp' },
  { file: ['client', 'site', 'agora.html'], url: '/agora' },
  { file: ['client', 'site', 'compare', 'index.html'], url: '/compare' },
  ...COMPARE_SLUGS.map((s) => ({ file: ['client', 'site', 'compare', `${s}.html`], url: `/compare/${s}` })),
];

// Same list as the landing page's test (tests/site.test.ts), plus claims these pages must never make.
const FALSE_CLAIMS = [
  /quietshelf/i, /open[- ]source/i, /zero-warning/i, /googleapis|gstatic/, /href="#"/, /data-cta/, /no features held back/i, /fare is free/i,
  /ten (stores|ports|export|presets|platform)/i, /six trim/i,
  // V's rules (2026-10-30): an account from day one, 21 days free, $20 a month; none of the old promises.
  /7-day|free week|No account needed|export always|Without an account/i,
  /\bthe best\b/i, /\bbest-in-class\b/i, /!(?![-=\[])/,
];

test('the site pages exist, make no false claims, carry link previews and a canonical URL', () => {
  assert.deepEqual([...COMPARE_SLUGS], ['atticus', 'vellum', 'reedsy-studio', 'dabble', 'scrivener', 'novelcrafter']);
  for (const p of PAGES) {
    assert.ok(existsSync(path.join(root, ...p.file)), p.file.join('/'));
    const html = read(...p.file);
    // Text only (no tags, comments or scripts) for the copy rules.
    const text = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');
    for (const bad of FALSE_CLAIMS.slice(0, 10)) assert.doesNotMatch(html, bad, `${p.url}: ${bad}`);
    for (const bad of FALSE_CLAIMS.slice(10)) assert.doesNotMatch(text, bad, `${p.url}: ${bad}`);
    assert.match(html, new RegExp(`<link rel="canonical" href="https://beuk\\.studio${p.url.replace(/\//g, '\\/')}" />`), p.url);
    assert.match(html, new RegExp(`<meta property="og:url" content="https://beuk\\.studio${p.url.replace(/\//g, '\\/')}" />`), p.url);
    for (const prop of ['og:title', 'og:description', 'og:image', 'og:url']) assert.match(html, new RegExp(`<meta property="${prop}" content="[^"]+"`), `${p.url} ${prop}`);
    assert.match(html, /<meta property="og:image" content="https:\/\/beuk\.studio\/site\/og\.png" \/>/, p.url);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image" \/>/, p.url);
    assert.match(html, /<title>[^<]+ — Beuk<\/title>/, p.url);
    // Self-hosted fonts and the shared site stylesheet.
    assert.ok(html.includes('<link rel="stylesheet" href="/assets/fonts/fonts-site.css" />'), p.url);
    assert.ok(html.includes('<link rel="stylesheet" href="/site/site.css" />'), p.url);
    // The doors are the landing page's.
    assert.ok(html.includes('href="/studio"'), `${p.url} opens the studio`);
    for (const d of ['/features', '/compare', '/help', '/privacy', '/terms']) assert.ok(html.includes(`href="${d}"`), `${p.url} links ${d}`);
    // Beuk's price is V's decided wording.
    // /agora states its own terms (the paid plan; the trial does not include Agora), so it does not repeat the line.
    if (p.url !== '/features' && p.url !== '/ramp' && p.url !== '/agora') assert.ok(html.includes('21 days free, then $20 a month — everything included'), `${p.url} states the price wording`);
  }
  assert.ok(read('client', 'site', 'features.html').includes('Price: 21 days free, then $20 a month — everything included.'));
  assert.ok(read('client', 'site', 'ramp.html').includes('21 days free, then $20 a month — everything included'));
});

test('every picture and stylesheet the site pages reference is a file of this origin; every studio picture has alt text and its real size', () => {
  for (const p of PAGES) {
    const html = read(...p.file);
    for (const m of html.matchAll(/(?:src|href)="(\/(?:site|assets)\/[^"?#]+)"/g)) assert.ok(existsSync(path.join(root, 'client', m[1])), `${p.url}: ${m[1]}`);
    assert.doesNotMatch(html, /<img [^>]*src="https?:/, `${p.url}: no remote images`);
  }
  const features = read('client', 'site', 'features.html');
  const imgs = [...features.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]);
  assert.ok(imgs.length >= 9, `features has its screenshots (${imgs.length})`);
  for (const a of imgs) {
    const src = /src="([^"]+)"/.exec(a)?.[1] ?? '';
    assert.match(src, /^\/site\/shots\/[a-z-]+\.webp$/, src);
    const alt = /alt="([^"]*)"/.exec(a)?.[1] ?? '';
    assert.ok(alt.length > 40, `${src} has a real description`);
    // width/height match the WebP's own size (VP8/VP8L/VP8X header).
    const w = Number(/width="(\d+)"/.exec(a)?.[1]);
    const h = Number(/height="(\d+)"/.exec(a)?.[1]);
    const buf = readFileSync(path.join(root, 'client', src));
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF', src);
    assert.equal(buf.toString('ascii', 8, 12), 'WEBP', src);
    const kind = buf.toString('ascii', 12, 16);
    let dims: [number, number];
    if (kind === 'VP8 ') dims = [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    else if (kind === 'VP8L') {
      const b = buf.readUInt32LE(21);
      dims = [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1];
    } else dims = [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
    assert.deepEqual(dims, [w, h], `${src} is ${dims.join('×')}`);
    assert.ok(buf.length < 200_000, `${src} stays small (${buf.length} bytes)`);
  }
  // Beta readers: two real screenshots (taken on a test account), and the one illustration says it is not a screenshot.
  for (const f of ['readers-reader.webp', 'readers-studio.webp']) assert.ok(features.includes(`/site/shots/${f}`), `the readers section shows ${f}`);
  assert.match(features, /readers-illustration\.webp[\s\S]*?<figcaption>An illustration, not a screenshot/);
  assert.doesNotMatch(features, /No picture here yet/);
});

test('every comparison page has a sources list of links to the vendor, with the date they were checked, and every fact mark points into it', () => {
  const vendorHost: Record<string, RegExp> = {
    atticus: /^https:\/\/www\.atticus\.io\//,
    vellum: /^https:\/\/(help\.)?vellum\.pub\//, // help.vellum.pub: Vellum's own help site (purchasing, refunds)
    'reedsy-studio': /^https:\/\/reedsy\.com\/studio/,
    dabble: /^https:\/\/www\.dabblewriter\.com\//,
    scrivener: /^https:\/\/www\.literatureandlatte\.com\//,
    novelcrafter: /^https:\/\/www\.novelcrafter\.com\//,
  };
  for (const slug of COMPARE_SLUGS) {
    const html = read('client', 'site', 'compare', `${slug}.html`);
    const sources = /<section class="sources" id="sources"[\s\S]*?<ol>([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? '';
    const checked = /checked (\d{1,2} [A-Z][a-z]+ 20\d\d)/.exec(html)?.[1] ?? '';
    assert.ok(checked, `${slug}: the date it was checked is visible above the table`);
    const items = [...sources.matchAll(new RegExp(`<li id="src-(\\d+)"><a href="([^"]+)"[^>]*>[^<]+<\\/a>[^<]*Checked ${checked}\\.<\\/li>`, 'g'))];
    assert.ok(items.length >= 1, `${slug}: a sources list`);
    assert.equal(items.length, (sources.match(/<li /g) ?? []).length, `${slug}: every source carries its link and the date`);
    for (const [, , url] of items) assert.match(url, vendorHost[slug], `${slug}: ${url} is the vendor's own site`);
    const ids = new Set(items.map((m) => m[1]));
    const marks = [...html.matchAll(/href="#src-(\d+)"/g)].map((m) => m[1]);
    assert.ok(marks.length >= 5, `${slug}: facts carry source marks`);
    for (const id of marks) assert.ok(ids.has(id), `${slug}: [${id}] is listed`);
    for (const id of ids) assert.ok(marks.includes(id), `${slug}: source ${id} is used`);
    // Fair: says where the other tool is stronger, and what Beuk doesn't do.
    assert.match(html, /<h2 id="h-honest">Where [^<]+ is stronger<\/h2>/, slug);
    assert.match(html, /What Beuk doesn't do/, slug);
  }
  const index = read('client', 'site', 'compare', 'index.html');
  for (const slug of COMPARE_SLUGS) assert.ok(index.includes(`href="/compare/${slug}"`), `index links ${slug}`);
});

test('sitemap.xml lists /features, /compare and every comparison', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, { appBaseUrl: 'https://beuk.studio' });
  try {
    const xml = await (await fetch(`${server.base}/sitemap.xml`)).text();
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    for (const p of PAGES) assert.ok(locs.includes(`https://beuk.studio${p.url}`), p.url);
    assert.equal(new Set(locs).size, locs.length, 'no duplicates');
    const robots = await (await fetch(`${server.base}/robots.txt`)).text();
    assert.doesNotMatch(robots, /Disallow: \/(features|compare)/);
  } finally {
    await server.close();
  }
});

test('Caddy serves each page at its exact path, and a trailing slash redirects to it', () => {
  const caddy = read('Caddyfile');
  for (const p of PAGES) {
    const target = '/' + p.file.slice(1).join('/');
    assert.ok(caddy.includes(`\tredir ${p.url}/ ${p.url} 308\n`), `${p.url}/ redirects`);
    assert.ok(
      caddy.includes(`\thandle ${p.url} {\n\t\theader Cache-Control "no-cache"\n\t\troot * /srv/client\n\t\trewrite * ${target}\n\t\timport door\n\t\tfile_server\n\t}\n`),
      `${p.url} → ${target}`,
    );
  }
  // and no earlier matcher takes a page's exact path first (until 2026-12-16 "@agora path /agora /agora/*" sent /agora to
  // the app, which answered "Cannot GET /agora": the page was in the sitemap and never shown)
  for (const p of PAGES) {
    for (const line of caddy.split('\n').filter((l) => /^\t@\S+ path /.test(l))) {
      assert.ok(!line.trim().split(/\s+/).slice(2).includes(p.url), `${line.trim()} takes ${p.url} before its page`);
    }
  }
  // The static catch-all stays last.
  assert.ok(caddy.indexOf('handle /compare/dabble {') < caddy.indexOf('# === STATIC CLIENT ==='));
});

test("1.0's worker copy leaves /features and /compare to the network (the root copy answers nothing at all: tests/sw-retire.test.ts)", () => {
  for (const p of [['client', 'assets', 'sw.js']]) {
    const sw = read(...p);
    const re = /if \(url\.origin === self\.location\.origin && \/(\^\\\/\([^)]+\)\(\\\/\|\$\))\/\.test\(url\.pathname\)\) return;/.exec(sw);
    assert.ok(re, p.join('/'));
    const rx = new RegExp(re![1].replace(/\\\//g, '/'));
    for (const u of ['/features', '/compare', '/compare/', '/compare/vellum', '/compare/reedsy-studio']) assert.ok(rx.test(u), `${p.join('/')}: ${u}`);
    for (const u of ['/', '/studio', '/index.html', '/featuresx', '/compared']) assert.ok(!rx.test(u), `${p.join('/')}: not ${u}`);
  }
});

test('the landing page links Features, Ramp and Compare in its top bar and footer', () => {
  const html = read('client', 'site', 'index.html');
  assert.equal((html.match(/href="\/features"/g) ?? []).length, 2);
  assert.equal((html.match(/href="\/ramp"/g) ?? []).length, 2);
  assert.equal((html.match(/href="\/compare"/g) ?? []).length, 2);
  assert.match(html, /<a class="nl" href="\/features">Features<\/a>\n\s+<a class="nl" href="\/ramp">Ramp<\/a>\n\s+<a class="nl" href="\/compare">Compare<\/a>/);
  assert.match(html, /<a href="\/features">Features<\/a>\n\s+<a href="\/ramp">Ramp<\/a>\n\s+<a href="\/compare">Compare<\/a>/);
});

test('the landing top bar hides nothing of its own: the two in-page links it gave up are still in the footer', () => {
  const html = read('client', 'site', 'index.html');
  const bar = /<nav[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  assert.ok(bar.includes('href="/features"') && bar.includes('href="/compare"'), 'the top bar links the new pages');
  assert.ok(!bar.includes('href="#ports"') && !bar.includes('href="#manifest"'), 'no hidden links left in the top bar');
  assert.doesNotMatch(html, /a\.nl\[href[^\]]*\]\{display:none\}/, 'no top-bar link hidden by CSS');
  assert.doesNotMatch(html, /a\.nl\[href[^\]]*\]\s*\{display:none\}/);
  for (const a of ['#ports', '#manifest', '#helm']) assert.ok(html.includes(`<a href="${a}">`), `footer keeps ${a}`);
});

test('the landing top bar is site links only: the tour bar beneath it is the way around the page', () => {
  const html = read('client', 'site', 'index.html');
  const bar = /<nav aria-label="Site">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  assert.ok(bar, 'the top bar is labelled Site, like every other site page');
  assert.doesNotMatch(bar, /href="#/, 'no in-page link in the top bar');
  const order = [...bar.matchAll(/<a class="(?:nl|btn-sm)" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ['/features', '/ramp', '/compare', '/school', '/byok', '/help', '/studio?signin', '/studio']);
  // One line each, at any width: a label never breaks in two.
  assert.match(html, /\.topbar nav a\.nl\{[^}]*white-space:nowrap/);
  // What gives way as the window narrows, in order: the tagline, then the
  // links' padding, then the links (Start writing stays). Measured in a
  // browser on 2026-11-19: no wrap and no sideways scroll from 390 to 1280.
  assert.match(html, /@media\(max-width:1000px\)\{\.tagline\{display:none\}\}/);
  assert.match(html, /@media\(max-width:820px\)\{\.topbar nav\{gap:2px\}\.topbar nav a\.nl\{font-size:13px;padding:8px 6px\}\}/);
  assert.match(html, /@media\(max-width:700px\)\{\.topbar nav a\.nl\{display:none\}\}/);
  // The two links the bar gave up are still in the footer, and the tour's
  // dots still reach both scenes.
  for (const a of ['#voyage', '#helm']) assert.ok(html.includes(`<a href="${a}">`), `footer keeps ${a}`);
  assert.match(html, /data-scene="9" aria-label="10 of 12 — Take the helm/);
});

test('the landing links Aris only where Aris is on: hidden in the markup, shown when the public config says so', async () => {
  const html = read('client', 'site', 'index.html');
  // /byok is 404 while ARIS_ENABLED is off, and this page is a static file
  // that cannot know. Both links ship hidden; the page asks the server's
  // public config, then shows them.
  assert.match(html, /<a class="nl" href="\/byok" data-aris hidden>BYOK<\/a>/);
  assert.match(html, /<a href="\/byok" data-aris hidden>BYOK<\/a>/);
  assert.equal((html.match(/href="\/byok"/g) ?? []).length, 2);
  // It never asks /byok itself: with it off that request is a 404, and a
  // 404 is a console error on every load (site audit, 2026-11-20).
  assert.doesNotMatch(html, /fetch\(\s*["']\/byok/);
  assert.match(html, /fetch\("\/api\/config\/public", \{ credentials: "omit" \}\)/);
  assert.match(html, /if \(j && j\.aris === true\) [\s\S]{0,120}querySelectorAll\("\[data-aris\]"\)[\s\S]{0,80}hidden = false/);
  // What the page reads: aris: true only while Aris is on. Off, the key is
  // absent, and the answer is still a 200 (nothing for the console to log).
  for (const [overrides, want] of [[{}, undefined], [{ arisEnabled: true, arisKeySecret: 'test-secret' }, true]] as const) {
    const server = await startTestServer(await createTestDb(), undefined, overrides);
    try {
      const res = await fetch(`${server.base}/api/config/public`);
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.aris, want);
      assert.equal('aris' in body, want === true);
    } finally {
      await server.close();
    }
  }
});

test("the site pages' numbers are the studio's", () => {
  const studio = read('client', 'index.html');
  const themes = /const PRESETS = \[([\s\S]*?)\n\s*\];/.exec(studio)?.[1] ?? '';
  const themeIds = [...themes.matchAll(/^\s+\{ id: "([a-z0-9-]+)", genre:/gm)].map((m) => m[1]);
  const layouts = [...(/const COVER_LAYOUTS = \[([^\]]*)\]/.exec(studio)?.[1] ?? '').matchAll(/"([a-z]+)"/g)];
  const platforms = /const PLATFORM_PRESETS = \[([\s\S]*?)\n\s*\];/.exec(studio)?.[1] ?? '';
  const presetIds = [...platforms.matchAll(/\{ id: "([a-z0-9]+)"/g)];
  const trims = [...(/const TRIM_SIZES = \[([\s\S]*?)\];/.exec(studio)?.[1] ?? '').matchAll(/\bid: "([0-9.x]+)"/g)];
  const packs = /const LANG_PACKS = \{([\s\S]*?)\n {6}\};/.exec(studio)?.[1] ?? '';
  const bookLangs = (packs.match(/^\s+"[A-Za-z-]+":\s+\{ name:/gm) ?? []).length;
  const uiLangs = [...(/const UI_LANG_ORDER = \[([^\]]*)\]/.exec(studio)?.[1] ?? '').matchAll(/"([A-Za-z-]+)"/g)];
  assert.equal(themeIds.length, 15, `15 themes: ${themeIds.join(', ')}`);
  assert.equal(layouts.length, 7, '7 cover layouts');
  assert.equal(presetIds.length, 11, '11 store presets');
  assert.equal(trims.length, 24, '24 trims');
  assert.equal(bookLangs, 54, '54 book languages');
  assert.equal(uiLangs.length, 15, '15 studio languages');
  const WORDS: Record<string, number> = { seven: 7, eleven: 11, thirteen: 13, fifteen: 15 };
  const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : WORDS[s.toLowerCase()] ?? NaN);
  // Every "N themes / layouts / presets / trim sizes / languages" on Beuk's side must match.
  const checks: [RegExp, number][] = [
    [/\b(\d+|[A-Za-z]+)(?: full-book)? themes\b/g, themeIds.length],
    [/\b(\d+|[A-Za-z]+) layouts\b/g, layouts.length],
    [/\b(\d+|[A-Za-z]+)(?: EPUB)?(?: store)? presets\b/g, presetIds.length],
    [/\b(\d+|[A-Za-z]+) book languages\b/g, bookLangs],
    [/speaks (\d+|[A-Za-z]+) languages\b/g, uiLangs.length],
  ];
  let seen = 0;
  for (const p of PAGES) {
    // Beuk's side only: the other tool's table cells hold that tool's own sourced numbers (Vellum's 24 trims).
    const text = read(...p.file)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<td data-label="(?!Beuk")[^"]*">[\s\S]*?<\/td>/g, '')
      .replace(/<[^>]+>/g, ' ');
    for (const [re, want] of checks) {
      for (const m of text.matchAll(re)) {
        const n = num(m[1]);
        if (Number.isNaN(n)) continue; // "Theme presets", "its store presets": no number
        seen++;
        assert.equal(n, want, `${p.url}: "${m[0]}" should say ${want}`);
      }
    }
    for (const m of text.matchAll(/\b(\d+) trim sizes\b/g)) assert.equal(Number(m[1]), trims.length, `${p.url}: "${m[0]}"`);
  }
  assert.ok(seen >= 15, `the counts were found on the pages (${seen})`);
});

test('the pages say what is free and what makes a PDF/X file the way the studio does', () => {
  const features = read('client', 'site', 'features.html');
  // Beuk's server makes PDF/X-1a for signed-in writers (README "Jobs (M5)"), so no page may say Beuk can't.
  for (const p of PAGES) {
    const text = read(...p.file).replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /does not (export a PDF directly|make PDF\/X files in the browser)/, p.url);
    assert.doesNotMatch(text, /no free tier after/i, p.url);
    assert.doesNotMatch(text, /one price after a free week|a free week, then one price\./i, p.url);
  }
  // Nov 2026: the server makes the print-ready PDF itself (01bc5b6); the browser's Print is a preview.
  assert.match(features, /Beuk's server makes the print-ready PDF and converts the interior to PDF\/X-1a; Print → Save as PDF in the browser gives a preview you can print yourself\./);
  assert.match(features, /<li><b>PDF\/X-1a print conversion<\/b> on Beuk's server/);
  assert.match(features, /Everything above is yours for 21 days\. Your book is saved on your device as you write, and an account adds:/);
  const vellum = read('client', 'site', 'compare', 'vellum.html');
  const stronger = /Where Vellum is stronger<\/h2>([\s\S]*?)<\/ul>/.exec(vellum)?.[1] ?? '';
  assert.doesNotMatch(stronger, /PDF\/X/, 'PDF/X is not a Vellum-only strength');
  assert.match(vellum, /Checks on Beuk's server<\/b>, with an account: the print interior converted to PDF\/X-1a, and your EPUB run through the official EPUBCheck\./);
  for (const slug of ['atticus', 'reedsy-studio']) {
    assert.match(read('client', 'site', 'compare', `${slug}.html`), /Its print-ready PDF and PDF\/X-1a file are made on Beuk's server, so they need an account and a connection\./, slug);
    assert.match(read('client', 'site', 'compare', `${slug}.html`), /Beuk needs an account from day one: 21 days free, then \$20 a month — everything included\./, slug);
  }
});

test('Ramp: every book opens on four spreads printed by Beuk, each a real WebP of the size the reader states, each described', () => {
  const html = read('client', 'site', 'ramp.html');
  const books = [...html.matchAll(/"([a-z-]+)": \{ title: "([^"]+)", c: "(#[0-9a-f]{6})", w: (\d+), h: (\d+), spreads: \[([\s\S]*?)\]\}/g)];
  assert.deepEqual(books.map((b) => b[1]), ['poems-of-joy', 'rain-on-calder-street', 'four-kitchens', 'the-sunken-vault', 'lunas-beach-treasure-hunt', 'salt-road', 'the-book-that-reads-you', 'the-woolly-school', 'the-travel-guide', 'the-bookbinders-letter']);
  for (const [, slug, title, , w, h, body] of books) {
    const spreads = [...body.matchAll(/\["([^"]+)", "([^"]+)"\]/g)];
    assert.equal(spreads.length, 4, `${slug}: four spreads (a book ends in four turns)`);
    spreads.forEach(([, caption, alt], i) => {
      assert.ok(caption.length > 30, `${slug} spread ${i + 1} has a caption`);
      assert.ok(alt.length > 40, `${slug} spread ${i + 1} is described`);
      for (const t of [caption, alt]) assert.doesNotMatch(t, /!/, `${slug} spread ${i + 1}: no exclamation marks in the copy`);
      const file = path.join(root, 'client', 'site', 'ramp', slug, `spread-${i + 1}.webp`);
      assert.ok(existsSync(file), file);
      const buf = readFileSync(file);
      assert.equal(buf.toString('ascii', 8, 12), 'WEBP', file);
      const kind = buf.toString('ascii', 12, 16);
      const dims = kind === 'VP8 ' ? [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]
        : kind === 'VP8L' ? [(buf.readUInt32LE(21) & 0x3fff) + 1, ((buf.readUInt32LE(21) >> 14) & 0x3fff) + 1]
        : [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
      assert.deepEqual(dims, [Number(w), Number(h)], `${file} is ${dims.join('×')}`);
      assert.ok(buf.length < 400_000, `${file} stays small (${buf.length} bytes)`);
    });
    assert.ok(html.includes(`data-book="${slug}"`) && html.includes(`aria-label="Open ${title}"`), `${slug} is on the shelf`);
  }
  // Honest provenance: printed by Beuk's renderer, pictures made with AI tools and licensed, stories invented, the travel guide's places real.
  assert.match(html, /printed to PDF by Beuk's own print renderer/);
  assert.match(html, /pictures made for Beuk with AI image tools and licensed by Beuk's owner/);
  // An author's own book says whose words and pictures they are.
  assert.match(html, /<i>Poems of joy<\/i> is its author's own: Destiny Hernandez wrote the poems and made the pictures with Gemini\./);
  assert.match(html, /in the stories every name, place and event is invented/);
  assert.match(html, /The travel guide's places are real; its photographs are made images, not photographs of those places\./);
  // Every site page beside it links Ramp.
  for (const f of [['client', 'site', 'index.html'], ['client', 'site', 'features.html'], ['client', 'site', 'compare', 'index.html']])
    assert.ok(read(...f).includes('href="/ramp"'), `${f.join('/')} links /ramp`);
});

test('no site page keeps an old promise: 7-day trial, free week, no account needed, export always open', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const f = path.join(dir, n);
      return statSync(f).isDirectory() ? walk(f) : f.endsWith('.html') ? [f] : [];
    });
  const files = walk(path.join(root, 'client', 'site'));
  assert.ok(files.length >= 9, 'landing, features, ramp and the compare pages');
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /7-day|free week|No account needed|export always|Without an account/i, path.relative(root, f));
});

test('/agora: the headline is real text, the motion is optional, nothing comes from another host, and Caddy serves it', () => {
  const html = read('client', 'site', 'agora.html');
  const css = read('client', 'site', 'agora.css');
  const js = read('client', 'site', 'agora.js');
  // The words are in the page; the canvas over them is decoration and says so.
  assert.match(html, /<h1 class="ag-hl" id="agora-head">Write your book with the people you love\.<\/h1>/);
  assert.match(html, /<canvas class="ag-stage" id="agora-stage" aria-hidden="true"><\/canvas>/);
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  // Honest status: Agora is announced, not shipped; what comes after it is named as planned.
  assert.match(html, /Agora &middot; coming soon/);
  assert.match(html, /These are planned, not yet built\./);
  // Reduced motion: the script does not start, the replay controls go, the birds hold still.
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\s*\.ag-motion\{display:none\}\s*\.ag-sky \.bd\{animation:none\}/);
  // Its own files only: no other host in the page, its sheet or its script.
  for (const [name, text] of [['agora.html', html.replace(/https:\/\/beuk\.studio\//g, '').replace(/xmlns="[^"]+"/g, '')], ['agora.css', css], ['agora.js', js]] as const)
    assert.doesNotMatch(text, /https?:\/\//, `${name} names no other host`);
  assert.ok(html.includes('<script src="/site/agora.js"></script>') && html.includes('<link rel="stylesheet" href="/site/agora.css" />'));
  // Each picture carries its file's real size and a description.
  const imgs = [...html.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]);
  assert.equal(imgs.length, 2);
  for (const a of imgs) {
    const src = /src="([^"]+)"/.exec(a)?.[1] ?? '';
    assert.match(src, /^\/site\/agora\/[a-z-]+\.webp$/, src);
    assert.ok((/alt="([^"]*)"/.exec(a)?.[1] ?? '').length > 40, `${src} has a real description`);
    const buf = readFileSync(path.join(root, 'client', src));
    assert.equal(buf.toString('ascii', 12, 16), 'VP8 ', src);
    assert.deepEqual([Number(/width="(\d+)"/.exec(a)?.[1]), Number(/height="(\d+)"/.exec(a)?.[1])], [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff], src);
  }
  // Dusk is the studio's Candlelight, value for value (client/index.html names them).
  const studio = read('client', 'index.html');
  for (const v of ['#0f1b20', '#152429', '#eef1ea', '#94a7a4', '#253840', '#5fb0c9', '#05161c', '#d6a94f']) {
    assert.ok(css.includes(v), `agora.css has ${v}`);
    assert.ok(studio.toLowerCase().includes(v), `the studio has ${v}`);
  }
  const caddy = read('Caddyfile');
  assert.match(caddy, /redir \/agora\/ \/agora 308\n\thandle \/agora \{[^}]*rewrite \* \/site\/agora\.html/);
});

/* V 2026-12-16: the Agora page says who can do what. Its role cards are the owner plus exactly the roles an owner can
 * invite (src/agora/types.ts), so a role added or withdrawn there fails here until the page says it. */
test('/agora: "Who can do what" names the owner and exactly the roles an owner can invite', () => {
  const html = read('client', 'site', 'agora.html');
  const sec = /<section class="ag-sec" id="roles">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  assert.match(sec, /<h2>Who can do what<\/h2>/);
  const label = (r: string) => r.replace('_', '-').replace(/^./, (c) => c.toUpperCase());
  const cards = [...sec.matchAll(/<div class="fact"><h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(cards, ['Owner', ...INVITABLE_ROLES.map(label)]);
  assert.match(html, /href="#roles"/, 'How it works points to it');
  // V 2026-12-16 "Limit export to owner and co-authors" (studio/src/agora/state.ts isAgoraExportAllowed): the cards say so
  const card = (name: string) => new RegExp(`<h3>${name}</h3><p>([^<]*)</p>`).exec(sec)?.[1] ?? '';
  for (const r of ['Owner', 'Co-author']) assert.match(card(r), /\bexport/, `${r} exports`);
  for (const r of ['Reviewer', 'Viewer']) assert.match(card(r), /export/, `${r}: says they don't export`);
  assert.doesNotMatch(html, /still read and export the book/, 'a lapsed reviewer or viewer never exports');
  // Agora Part 3 (#296): giving a comment to someone and the check before an export are built, so the page says what
  // they do and no longer lists them as coming
  const coming = /<h2>Coming after that<\/h2>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? '';
  assert.doesNotMatch(coming, /Conversations|give a comment/, 'Part 3 is not "coming" any more');
  assert.match(sec, /give any comment to the person who should act on it/);
  assert.match(sec, /lists the comments still open/);
});
