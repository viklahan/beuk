import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { createTestDb, startTestServer } from './helpers.js';

const ON = { arisEnabled: true, arisKeySecret: 'test-secret' };

async function get(base: string, p: string) {
  const res = await fetch(`${base}${p}`);
  return { status: res.status, type: res.headers.get('content-type') ?? '', text: await res.text() };
}

test('/byok says which parts of the studio use the key, and never in the name of Aris', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  try {
    const page = await get(server.base, '/byok');
    assert.equal(page.status, 200);
    assert.match(page.type, /html/);
    assert.match(page.text, /<h1>Bring your own AI key\.<\/h1>/);
    // where it works, and exactly what each tool sends
    assert.match(page.text, /The \/ menu:[\s\S]*A selection:[\s\S]*Editorial read:[\s\S]*Nothing else in Beuk makes an AI call/);
    // Aris is Beuk's own editor and uses no key (V, 2026-12-22)
    assert.doesNotMatch(page.text, /\bAris\b/);
    assert.equal((page.text.match(/<details class="byok-faq-item"/g) ?? []).length, 6);
    // the marks V asked for, each on a provider with its own steps, and every picture the page names is served
    for (const mark of ['openrouter', 'anthropic', 'openai', 'gemini']) assert.match(page.text, new RegExp(`data-steps="${mark}"><h3><img src="/byok/logos/${mark}\\.svg"`), mark);
    const pictures = new Set([...page.text.matchAll(/src="(\/byok\/logos\/[^"]+)"/g)].map((m) => m[1]!));
    assert.ok(pictures.size >= 10, `${pictures.size} logos`);
    for (const src of [...pictures, '/byok/night.svg']) {
      const r = await get(server.base, src);
      assert.equal(r.status, 200, src);
      assert.match(r.type, /svg/, src);
    }
    assert.equal((await get(server.base, '/byok/logos/nobody.svg')).status, 404);
    assert.equal((await get(server.base, '/byok/logos/README.md')).status, 404);
    // a landing page: the key and the switch are on the account page, and nothing here reads or changes an account
    assert.match(page.text, /href="\/account#ai-key"/);
    assert.doesNotMatch(page.text, /<input|<form/);
    const js = await get(server.base, '/byok/byok.js');
    assert.equal(js.status, 200);
    assert.match(js.type, /javascript/);
    assert.doesNotMatch(js.text, /fetch\(|\/api\/|apiKey|password|\bAris\b/);
    assert.equal((await get(server.base, '/byok/byok.css')).status, 200);
    const account = await get(server.base, '/account/ai-key.js');
    assert.match(account.text, /Use my AI key in the studio/);
    assert.match(account.text, /call\("PUT", "\/settings", \{ optedIn: cb\.checked \}\)/);
  } finally {
    await server.close();
  }
});

test('/byok and /account name their stylesheets and scripts by the hash of the bytes served, so a deploy never meets a browser\'s old copy', async () => {
  // 2026-12-25: the edge has browsers keep these files for 4 hours, so the new /byok was drawn with the old sheet and script.
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  try {
    const reg = await fetch(`${server.base}/api/auth/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'v@example.com', password: 'correct horse battery' }),
    });
    const cookie = reg.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const byok = (await get(server.base, '/byok')).text;
    const account = await (await fetch(`${server.base}/account`, { headers: { cookie } })).text();
    for (const [page, files] of [[byok, ['/byok/byok.css', '/byok/byok.js']], [account, ['/account/account.css', '/account/account.js', '/account/ai-key.js', '/help/warmth.css']]] as const) {
      for (const f of files) {
        const { text } = await get(server.base, f);
        const v = createHash('sha256').update(text).digest('hex').slice(0, 10);
        assert.ok(page.includes(`"${f}?v=${v}"`), f);
        assert.ok(!page.includes(`"${f}"`), `${f} without its hash`);
      }
    }
    assert.match(byok, /"\/site\/site\.css\?v=[0-9a-f]{10}"/); // served by the front server, not by the app
  } finally {
    await server.close();
  }
});

test('/aris says what she does, with no key and no switch, and sends nothing', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db); // ARIS_ENABLED off: that is the switch of the key-based tools
  try {
    const res = await fetch(`${server.base}/aris`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy') ?? '';
    for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "form-action 'none'"]) assert.ok(csp.includes(rule), rule);
    assert.doesNotMatch(csp, /unsafe|https?:|\*/);
    const html = await res.text();
    // the policy has no 'unsafe-inline', so an inline script, handler or style would silently do nothing
    assert.doesNotMatch(html, /<script(?![^>]*(?:src=|type="application\/json"))|\son[a-z]+="|<style|\sstyle="/);
    assert.doesNotMatch(html, /BYOK/);
    for (const f of ['aris.css', 'aris.js']) {
      const { status, text } = await get(server.base, `/aris/${f}`);
      assert.equal(status, 200, f);
      assert.ok(html.includes(`"/aris/${f}?v=${createHash('sha256').update(text).digest('hex').slice(0, 10)}"`), `${f} by its hash`);
    }
    assert.match((await get(server.base, '/aris/cards/1')).type, /webp/);
    assert.match((await get(server.base, '/sitemap.xml')).text, /\/aris</);

    // the made-up page: every mark is in its line, and the script asks for no word the page lacks
    const words = JSON.parse(/<script type="application\/json" id="aris-data">([\s\S]*?)<\/script>/.exec(html)![1]!) as Record<string, string>;
    for (const n of [1, 2, 3]) assert.ok(words[`p${n}`]!.includes(words[`mark${n}`]!), `mark${n}`);
    const js = readFileSync('client/aris/aris.js', 'utf8');
    const asked = new Set([...js.matchAll(/\bwords\.(\w+)/g)].map((m) => m[1]!));
    assert.deepEqual([...asked].sort(), Object.keys(words).sort());
    assert.doesNotMatch(js, /fetch\(|localStorage|sendBeacon/);
  } finally {
    await server.close();
  }
});

test('/aris shows the words of her own screen in the studio', async () => {
  const page = JSON.parse(readFileSync('src/i18n/site/arispage.json', 'utf8')).strings.en as Record<string, string>;
  const studio = JSON.parse(readFileSync('src/i18n/strings/ariseditor.json', 'utf8')).strings.en as Record<string, string>;
  const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_m, k: string) => v[k]!);
  const same: [string, string][] = [
    ['hello', studio['ared.hello']!], ['helloWhat', studio['ared.helloWhat']!], ['read', studio['ared.readBook']!],
    ['app.say1', studio['ared.leftBracket']!], ['app.do1', studio['ared.takeOut']!],
    ['app.say2', fill(studio['ared.vNoteFull']!, { name: 'Tom', words: page['arispage.app.mark2']! })],
    ['app.do2', fill(studio['ared.useWord']!, { word: page['arispage.app.fix2']! })],
    ['app.say3', fill(studio['ared.goneSpeaks']!, { name: 'Pell', chapter: 'Chapter 2' })], ['app.do3', studio['ared.letMe']!],
    ['app.fine', studio['ared.fine']!], ['app.hint', studio['ared.editHint']!], ['app.done', studio['ared.doneNext']!],
    ['app.changed', studio['ared.changed']!], ['app.left', studio['ared.leftIt']!], ['app.end', studio['ared.endAll']!], ['app.endNote', studio['ared.endNote']!],
  ];
  for (const [k, want] of same) assert.equal(page[`arispage.${k}`], want, k);
  assert.ok(page['arispage.how.one.p']!.includes(studio['ared.button']!));
});

test('/aris/cards/N serves the writer-dropped image, or a placeholder until then', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db, undefined, ON);
  // The writer's real art may occupy any slot. It is MOVED ASIDE, never
  // overwritten or unlinked, and always put back — a test must not eat art.
  const slot3 = 'content/aris/cards/card-3.webp';
  const slot6 = 'content/aris/cards/card-6.webp';
  const aside = (f: string) => { if (existsSync(f)) renameSync(f, `${f}.test-aside`); };
  const restore = (f: string) => { if (existsSync(`${f}.test-aside`)) renameSync(`${f}.test-aside`, f); };
  aside(slot3);
  aside(slot6);
  try {
    // an empty slot: a built-in SVG placeholder, never a broken image
    const ph = await get(server.base, '/aris/cards/3');
    assert.equal(ph.status, 200);
    assert.match(ph.type, /svg/);
    assert.match(ph.text, /<svg/);
    // a dropped file wins the slot
    writeFileSync(slot6, Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]));
    const img = await fetch(`${server.base}/aris/cards/6`);
    assert.equal(img.status, 200);
    assert.match(img.headers.get('content-type') ?? '', /webp/);
    // only the six slots exist
    for (const bad of ['0', '7', 'x', '1.webp']) assert.equal((await get(server.base, `/aris/cards/${bad}`)).status, 404);
  } finally {
    try { unlinkSync(slot6); } catch { /* our dummy, if it was written */ }
    restore(slot3);
    restore(slot6);
    await server.close();
  }
});

test('/byok is 404 when the feature is off', async () => {
  const db = await createTestDb();
  const server = await startTestServer(db);
  try {
    assert.equal((await get(server.base, '/byok')).status, 404);
    assert.equal((await get(server.base, '/byok/byok.js')).status, 404);
  } finally {
    await server.close();
  }
});

test('the sitemap, service workers and Caddyfile carry /byok', async () => {
  const db = await createTestDb();
  const off = await startTestServer(db);
  const on = await startTestServer(db, undefined, ON);
  try {
    // Listed only when the page exists (the /support pattern): never a 404 in the sitemap.
    assert.match((await get(on.base, '/sitemap.xml')).text, /\/byok</);
    assert.doesNotMatch((await get(off.base, '/sitemap.xml')).text, /\/byok</);
  } finally {
    await on.close();
    await off.close();
  }
  // 1.0's assets copy of its worker still caches, so /byok is on its straight-to-the-network list.
  assert.match(readFileSync('client/assets/sw.js', 'utf8'), /\|aris\|byok\)/, 'client/assets/sw.js');
  // The root worker retired itself with the 2.0 switch (v23): it answers no fetch at all, so /byok, like every
  // address, goes to the network and needs no entry in a list (tests/sw-retire.test.ts runs that worker).
  assert.doesNotMatch(readFileSync('client/sw.js', 'utf8'), /respondWith\s*\(/, 'client/sw.js answers no fetch');
  assert.match(readFileSync('Caddyfile', 'utf8'), /@byok path \/byok \/byok\/\*\s+handle @byok \{\s*reverse_proxy app:3000/);
  assert.match(readFileSync('Caddyfile', 'utf8'), /@aris path \/aris \/aris\/\*\s+handle @aris \{\s*reverse_proxy app:3000/);
});
