/* The blog desk, slice 2 (tools/blogeditor.spec): the editor's page and its modules, and the draft's own API:
   load and save, a new article, its address, and its pictures through the importer's write_pictures. The desk
   writes only inside _draft-<slug> folders, and only for a request with this run's token from its own page. */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { deflateSync, crc32 } from 'node:zlib';
import { newArticleText } from '../tools/blog/desk/editor/convert.js';
import { startDesk, type Desk } from '../tools/blog/desk/desk.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(ROOT, 'content', 'blog', 'en');
const FONTS = '2026-12-06-the-most-overused-book-fonts';

function sampleRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-edit-'));
  for (const f of ['2026-12-05-10-typography-rules-worth-breaking', FONTS]) cpSync(path.join(BLOG, f), path.join(root, f), { recursive: true });
  return root;
}
const snapshot = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(path.join(dir, f)).toString('base64')]));

interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
/** A request exactly as written, with the headers given and no others. */
function call(desk: Desk, o: { path: string; method?: string; headers?: Record<string, string>; body?: string | Buffer }): Promise<Reply> {
  const u = new URL(desk.base);
  const data = o.body ?? '';
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: u.hostname, port: u.port, path: o.path, method: o.method ?? 'GET',
      headers: { host: u.host, 'content-length': Buffer.byteLength(data), ...o.headers },
    }, (r) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end(data);
  });
}
const tokenOf = (html: string) => html.match(/<meta name="desk-token" content="([0-9a-f]+)"/)![1];
const formToken = (html: string) => html.match(/name="token" value="([0-9a-f]+)"/)![1];
async function importDraft(desk: Desk, slug: string): Promise<void> {
  const home = await call(desk, { path: '/' });
  const form = new URLSearchParams({ token: formToken(home.body), slug }).toString();
  const r = await call(desk, { path: '/import', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  assert.equal(r.status, 303);
}
const json = (token: string, more: Record<string, string> = {}) => ({ 'content-type': 'application/json', 'x-desk-token': token, ...more });

test('blog desk editor: its page runs only its own scripts, and every module it imports is served as plain JavaScript', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  const out = mkdtempSync(path.join(tmpdir(), 'blog-desk-modules-'));
  try {
    await importDraft(desk, 'the-most-overused-book-fonts');
    const page = await call(desk, { path: '/edit/the-most-overused-book-fonts' });
    assert.equal(page.status, 200);
    // the bar: the length (filled by the editor), Focus, and Publish… with an id for its count of rules to fix
    assert.match(page.body, /<span class="ed-words" id="ed-words"><\/span>/);
    assert.match(page.body, /<button class="btn small" type="button" id="ed-focus" aria-pressed="false"[^>]*>Focus<\/button>/);
    assert.match(page.body, /<a class="btn small go" id="ed-publish" href="\/publish\/the-most-overused-book-fonts">Publish…<\/a>/);
    // the import map is the page's one inline script, allowed by its hash and nothing else
    const map = page.body.match(/<script type="importmap">([\s\S]*?)<\/script>/)![1];
    const hash = createHash('sha256').update(map).digest('base64');
    assert.equal(page.headers['content-security-policy'], `frame-ancestors 'self'; script-src 'self' 'sha256-${hash}'; object-src 'none'; base-uri 'none'`);
    assert.equal((page.body.match(/<script\b/g) ?? []).length, 2, 'the import map and the editor');
    const imports = JSON.parse(map).imports as Record<string, string>;
    // the article pages keep running no script at all
    const article = await call(desk, { path: '/draft/the-most-overused-book-fonts' });
    assert.match(String(article.headers['content-security-policy']), /script-src 'none'/);

    // walk the editor's imports from its entry: each one is served, as JavaScript that parses
    const entry = page.body.match(/<script type="module" src="([^"]+)"><\/script>/)![1];
    const seen = new Set<string>();
    const queue = [entry];
    while (queue.length) {
      const url = queue.shift()!;
      if (seen.has(url)) continue;
      seen.add(url);
      const r = await call(desk, { path: url });
      assert.equal(r.status, 200, url);
      assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8', url);
      const file = path.join(out, `${seen.size}.mjs`);
      writeFileSync(file, r.body);
      execFileSync(process.execPath, ['--check', file]); // throws on anything a browser would refuse to parse
      for (const [, spec] of r.body.matchAll(/(?:^|[;\s])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|[;\s])import\s*['"]([^'"]+)['"]/g)) {
        if (!spec) continue;
        queue.push(spec.startsWith('.') ? new URL(spec, `http://x${url}`).pathname : imports[spec] ?? assert.fail(`${url} imports ${spec}, which the import map does not name`));
      }
    }
    for (const want of ['/desk/js/editor/app.js', '/desk/js/editor/convert.js', '/desk/js/editor/schema.js', '/desk/js/article.js', '/desk/pm/prosemirror-view.js', '/desk/pm/prosemirror-history.js', '/desk/pm/w3c-keyname.js']) {
      assert.ok(seen.has(want), `the editor loads ${want}`);
    }
    // only the desk's browser files and the editor's packages: never the server's own code, never anything else
    for (const p of ['/desk/js/desk.js', '/desk/js/store.js', '/desk/js/rules.js', '/desk/js/editor/../desk.js', '/desk/js/editor/%2e%2e/desk.js',
      '/desk/pm/express.js', '/desk/pm/..%2fexpress%2findex.js', '/desk/js/editor/nope.js']) {
      assert.equal((await call(desk, { path: p })).status, 404, p);
    }
    assert.equal((await call(desk, { path: '/desk/pm/prosemirror.css' })).status, 200);
    assert.equal((await call(desk, { path: '/desk/editor.css' })).status, 200);
    // an editor for a draft that is not there is no page
    assert.equal((await call(desk, { path: '/edit/no-such-draft' })).status, 404);
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('blog desk editor: a draft loads, and saves only from the desk\'s own page, over the version it was read at', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    const live = snapshot(path.join(root, FONTS));
    await importDraft(desk, 'the-most-overused-book-fonts');
    const file = path.join(root, '_draft-the-most-overused-book-fonts', 'post.html');
    const token = tokenOf((await call(desk, { path: '/edit/the-most-overused-book-fonts' })).body);
    const api = '/api/draft/the-most-overused-book-fonts';

    assert.equal((await call(desk, { path: api })).status, 403, 'no token, no draft');
    const got = await call(desk, { path: api, headers: { 'x-desk-token': token } });
    assert.equal(got.status, 200);
    const draft = JSON.parse(got.body);
    assert.equal(draft.text, readFileSync(file, 'utf8'));
    assert.equal(draft.published, true, 'a copy of a published article');
    assert.deepEqual(draft.checks.map((c: { rule: string }) => c.rule), [...'abcdefghijklmnoqrst']);
    assert.ok(draft.checks.every((c: { status: string }) => c.status === 'pass'));

    const edited = draft.text.replace('\n<p>', '\n<p>EDITED ');
    const save = (body: object, headers = json(token)) => call(desk, { path: api, method: 'POST', headers, body: JSON.stringify(body) });
    // refused: another page's request, a request without the token, a form, a stale version, a broken file
    assert.equal((await save({ version: draft.version, text: edited }, json('0'.repeat(32)))).status, 403);
    assert.equal((await save({ version: draft.version, text: edited }, json(token, { origin: 'http://evil.example' }))).status, 403);
    assert.equal((await save({ version: draft.version, text: edited }, { 'content-type': 'text/plain', 'x-desk-token': token })).status, 415);
    const stale = await save({ version: 'f'.repeat(16), text: edited });
    assert.equal(stale.status, 409);
    assert.equal(JSON.parse(stale.body).version, draft.version);
    for (const bad of [edited.slice(0, -1), edited.replace(/^---\n/, ''), edited.replace(/\n/g, '\r\n')]) {
      const r = await save({ version: draft.version, text: bad });
      assert.equal(r.status, 422, bad.slice(0, 30));
      assert.ok(JSON.parse(r.body).says.length > 10);
    }
    assert.equal(readFileSync(file, 'utf8'), draft.text, 'nothing refused was written');

    const ok = await save({ version: draft.version, text: edited }, json(token, { origin: new URL(desk.base).origin }));
    assert.equal(ok.status, 200);
    const done = JSON.parse(ok.body);
    assert.equal(readFileSync(file, 'utf8'), edited, 'written exactly as sent');
    assert.equal(done.version, createHash('sha256').update(edited).digest('hex').slice(0, 16));
    assert.equal(done.checks.length, 19);
    assert.deepEqual(readdirSync(path.dirname(file)).filter((f) => f.startsWith('.')), [], 'no working file left behind');
    assert.deepEqual(snapshot(path.join(root, FONTS)), live, 'the published article is untouched');

    // a locked block is kept byte for byte: a save may drop it, never change it
    const withLocked = edited.replace('\n<h2>', '\n<p style="color:red">kept as it is</p>\n<h2>');
    writeFileSync(file, withLocked);
    const v = JSON.parse((await call(desk, { path: api, headers: { 'x-desk-token': token } })).body).version;
    const changed = await save({ version: v, text: withLocked.replace('kept as it is', 'changed') });
    assert.equal(changed.status, 422);
    assert.match(JSON.parse(changed.body).says, /locked/);
    assert.equal((await save({ version: v, text: withLocked.replace('<p style="color:red">kept as it is</p>\n', '') })).status, 200, 'a locked block may be deleted');
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('blog desk editor: a new article, and its address before it is published', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    const page = await call(desk, { path: '/new' });
    assert.equal(page.status, 200);
    const token = formToken(page.body);
    const make = (o: Record<string, string>, origin?: string) => call(desk, {
      path: '/new', method: 'POST', body: new URLSearchParams({ token, ...o }).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin ? { origin } : {}) },
    });
    const made = await make({ slug: 'a-fresh-article', date: '2026-12-20' }, new URL(desk.base).origin);
    assert.equal(made.status, 303);
    assert.equal(made.headers.location, '/edit/a-fresh-article');
    const file = path.join(root, '_draft-a-fresh-article', 'post.html');
    assert.equal(readFileSync(file, 'utf8'), newArticleText('2026-12-20'));
    assert.match((await call(desk, { path: '/' })).body, /href="\/edit\/a-fresh-article"/, 'its card opens the editor');

    // refused, and nothing written: another site's form, a draft that is there, a published address, a bad address or date
    assert.equal((await make({ slug: 'other', date: '2026-12-21' }, 'http://evil.example')).status, 403);
    writeFileSync(file, `${readFileSync(file, 'utf8')}`);
    for (const [o, words] of [
      [{ slug: 'a-fresh-article', date: '2026-12-21' }, /already a draft/],
      [{ slug: 'the-most-overused-book-fonts', date: '2026-12-21' }, /published/],
      [{ slug: 'Not An Address', date: '2026-12-21' }, /address/],
      [{ slug: 'fine-address', date: '2026-13-40' }, /date/],
    ] as const) {
      const r = await make(o);
      assert.equal(r.status, 400, o.slug);
      assert.match(r.body, words);
    }
    assert.equal(readFileSync(file, 'utf8'), newArticleText('2026-12-20'));
    assert.deepEqual(readdirSync(root).filter((f) => f.startsWith('_')).sort(), ['_draft-a-fresh-article']);

    // its address may change until it is published; a published article keeps its own
    const tok = tokenOf((await call(desk, { path: '/edit/a-fresh-article' })).body);
    const move = (slug: string, to: string) => call(desk, { path: `/api/draft/${slug}/address`, method: 'POST', headers: json(tok), body: JSON.stringify({ to }) });
    const moved = await move('a-fresh-article', 'a-better-address');
    assert.equal(moved.status, 200);
    assert.deepEqual(JSON.parse(moved.body), { slug: 'a-better-address' });
    assert.ok(existsSync(path.join(root, '_draft-a-better-address', 'post.html')) && !existsSync(path.join(root, '_draft-a-fresh-article')));
    assert.equal((await move('a-better-address', 'the-most-overused-book-fonts')).status, 409, 'a published address');
    assert.equal((await move('a-better-address', 'Bad Address')).status, 422);
    await importDraft(desk, 'the-most-overused-book-fonts');
    assert.equal((await move('the-most-overused-book-fonts', 'somewhere-else')).status, 409, 'a published article keeps its address');
    assert.equal((await move('a-better-address', 'the-most-overused-book-fonts')).status, 409, 'a draft is there');
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});

/** A Python with Pillow, as the desk would find it (DESK_PYTHON, else python3 or python on the path), or null. */
function pythonWithPillow(): string | null {
  for (const exe of [process.env.DESK_PYTHON, 'python3', 'python'].filter(Boolean) as string[]) {
    const r = spawnSync(exe, ['-I', '-c', 'import PIL'], { encoding: 'utf8' });
    if (r.status === 0) return exe;
    if (process.env.DESK_PYTHON) return null; // the one named is the one the desk uses
  }
  return null;
}
/** A PNG of w by h, all one colour. */
function png(w: number, h: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x80)]);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
/** A JPEG's width and height, from its first frame header. */
function jpegSize(b: Buffer): [number, number] {
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error('no frame header');
}

test('blog desk editor: a picture is made by the importer\'s own write_pictures, under the next free number', async (t) => {
  const python = pythonWithPillow();
  if (!python) {
    t.skip('no Python with Pillow here: the desk makes pictures with import_post.write_pictures; set DESK_PYTHON to a Python that has Pillow');
    return;
  }
  const before = process.env.DESK_PYTHON;
  process.env.DESK_PYTHON = python;
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    await importDraft(desk, 'the-most-overused-book-fonts');
    const dir = path.join(root, '_draft-the-most-overused-book-fonts');
    const token = tokenOf((await call(desk, { path: '/edit/the-most-overused-book-fonts' })).body);
    const send = (body: Buffer, q = '', headers: Record<string, string> = { 'content-type': 'image/png', 'x-desk-token': token }) =>
      call(desk, { path: `/api/draft/the-most-overused-book-fonts/picture${q}`, method: 'POST', headers, body });
    const numbers = readdirSync(dir).map((f) => /^pic-(\d+)\.jpg$/.exec(f)?.[1]).filter(Boolean).map(Number);
    const next = Math.max(...numbers) + 1;

    assert.equal((await send(png(40, 20), '', { 'content-type': 'image/png' })).status, 403, 'no token');
    assert.equal((await send(png(40, 20), '', { 'content-type': 'text/plain', 'x-desk-token': token })).status, 415);
    const r = await send(png(2000, 1000));
    assert.equal(r.status, 200, r.body);
    assert.deepEqual(JSON.parse(r.body), { file: `pic-${next}.jpg`, width: 1600, height: 800 });
    assert.deepEqual(jpegSize(readFileSync(path.join(dir, `pic-${next}.jpg`))), [1600, 800], 'at most 1600 on its long side');
    assert.deepEqual(jpegSize(readFileSync(path.join(dir, `pic-${next}-640.jpg`))), [640, 320], 'and its 640 copy');

    const lead = await send(png(1200, 900), '?lead=1');
    assert.equal(lead.status, 200, lead.body);
    assert.deepEqual(JSON.parse(lead.body), { file: 'thumb.jpg', width: 1200, height: 900 });
    assert.deepEqual(jpegSize(readFileSync(path.join(dir, 'thumb-640.jpg'))), [640, 480]);

    const notAPicture = await send(Buffer.from('just words'));
    assert.equal(notAPicture.status, 422);
    assert.match(JSON.parse(notAPicture.body).says, /picture/);
    assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('.')), [], 'no working file left behind');
  } finally {
    await desk.close();
    if (before === undefined) delete process.env.DESK_PYTHON;
    else process.env.DESK_PYTHON = before;
    rmSync(root, { recursive: true, force: true });
  }
});

test('blog desk editor: the sheet draws a section break with the blog page\'s own mark', async () => {
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    await importDraft(desk, 'the-most-overused-book-fonts');
    const editor = await call(desk, { path: '/edit/the-most-overused-book-fonts' });
    const mark = editor.body.match(/<template id="ed-break">([\s\S]*?)<\/template>/)![1];
    const page = await call(desk, { path: '/draft/the-most-overused-book-fonts' });
    const drawn = page.body.match(/<div class="brk" aria-hidden="true">[\s\S]*?<\/div>/)![0];
    assert.equal(mark, drawn);
    assert.match(mark, /<svg class="mark" width="14" height="18"/);
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('blog desk editor: a published article the blog cannot read stops the checks, not the draft', async () => {
  // review, 2026-12-07: the checks read every published post after the save was written, and one unreadable post
  // turned the reply into a 500; the page took that as "not answering", retried, and was told nothing was saved
  const root = sampleRoot();
  const desk = await startDesk({ root, port: 0 });
  try {
    await importDraft(desk, 'the-most-overused-book-fonts');
    const other = path.join(root, '2026-12-05-10-typography-rules-worth-breaking', 'post.html');
    writeFileSync(other, readFileSync(other, 'utf8').replace(/^date: 2026-12-05$/m, 'date: 2026-12-04'));
    const page = await call(desk, { path: '/edit/the-most-overused-book-fonts' });
    const token = tokenOf(page.body);
    const got = await call(desk, { path: '/api/draft/the-most-overused-book-fonts', headers: json(token) });
    assert.equal(got.status, 200, got.body);
    const read = JSON.parse(got.body);
    assert.equal(read.published, true, 'the article is still known as published, from its folder');
    assert.match(read.checks.at(-1).says, /^The checks could not run: /);
    const text = read.text.replace('</p>\n', ' Now.</p>\n');
    assert.notEqual(text, read.text);
    const put = await call(desk, { path: '/api/draft/the-most-overused-book-fonts', method: 'POST', headers: json(token), body: JSON.stringify({ text, version: read.version }) });
    assert.equal(put.status, 200, put.body);
    assert.equal(readFileSync(path.join(root, '_draft-the-most-overused-book-fonts', 'post.html'), 'utf8'), text);
    const answer = JSON.parse(put.body);
    assert.ok(answer.version && answer.checks.some((c: { status: string; says: string }) => c.status === 'fail' && /could not run/.test(c.says)));
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});
