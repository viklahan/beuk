/* The blog desk's Import (tools/blogeditor.spec, slice 3): published articles, several at once, copied into drafts;
   and a writer's post folder brought in through tools/blog/import_post.py as it is. The importer makes its pictures
   with Pillow, so the folder that imports whole needs DESK_PYTHON set to a Python with Pillow, and is skipped,
   saying why, without one; what the importer refuses is refused before any picture, and runs anywhere. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startDesk } from '../tools/blog/desk/desk.js';
import { importToDraft, loadDraft, python } from '../tools/blog/desk/store.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(ROOT, 'content', 'blog', 'en');
const FONTS = '2026-12-06-the-most-overused-book-fonts';
const HAPPY = '2026-12-01-epub-happy-hour';
const GAME = '2026-12-03-what-books-can-learn-from-game-design';
const pillow = spawnSync(python(), ['-I', '-c', 'import PIL'], { windowsHide: true }).status === 0;

/** A folder's files and their bytes. */
const snapshot = (dir: string) => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, readFileSync(path.join(dir, f)).toString('base64')]));
/** Folders the desk works in while it imports: none may be left behind. */
const working = (root: string) => readdirSync(root).filter((f) => f.includes('~'));

/** A desk on a copy of three published articles, and a place outside it for writers' folders. */
async function bench() {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-import-'));
  const blog = path.join(root, 'blog');
  const writer = path.join(root, 'writer');
  mkdirSync(writer);
  for (const f of [FONTS, HAPPY, GAME]) cpSync(path.join(BLOG, f), path.join(blog, f), { recursive: true });
  const desk = await startDesk({ root: blog, port: 0 });
  const page = async (p: string) => (await fetch(`${desk.base}${p}`)).text();
  const token = async () => /name="token" value="([0-9a-f]+)"/.exec(await page('/import'))![1];
  const post = async (p: string, fields: [string, string][]) => {
    const r = await fetch(`${desk.base}${p}`, {
      method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: desk.base }, body: new URLSearchParams(fields).toString(),
    });
    return { status: r.status, location: r.headers.get('location'), html: await r.text() };
  };
  return {
    root: blog, writer, desk, page, token, post,
    done: async () => {
      await desk.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** A writer's post folder as the importer reads them: one page (here the "sheet" form), its tb* picture and its
 *  fact-check.md, which never goes into the blog. */
function writersFolder(dir: string, name = '2026-12-08-a-writers-folder', o: { meta?: boolean } = {}): string {
  const d = path.join(dir, name);
  mkdirSync(d, { recursive: true });
  cpSync(path.join(BLOG, FONTS, 'thumb.jpg'), path.join(d, 'tbwriter.jpeg'));
  writeFileSync(path.join(d, 'fact-check.md'), '# Fact check\n\nNot for the blog.\n');
  writeFileSync(path.join(d, `${name.slice(11)}.html`), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><title>A writer’s folder</title></head>
<body><main class="desk"><article class="sheet"><div class="ink">
<p class="kicker">Craft &amp; Tools</p>
<h1>A writer’s folder</h1>
<p class="stand">What the importer reads, and what it writes.</p>
${o.meta === false ? '' : '<p class="meta">The Beuk Blog · Craft &amp; Tools · 8 December 2026 · 3 min read</p>'}
<div class="essay">
<p class="lead first">The opening paragraph of a post brought in from a folder.</p>
<h2>The first section</h2>
<p>A paragraph of the body.</p>
<p>Another paragraph.</p>
<h2>Before you publish: a short checklist</h2>
<ul class="check"><li>One thing to check.</li><li>Another thing to check.</li></ul>
</div>
<p class="made">How this was made: written for a test.</p>
<section class="sources"><h2 id="src-h">Sources</h2><ol>
<li><a href="https://example.com/">An example source</a> <span class="sup">Supports: the first section.</span></li>
</ol></section>
</div></article></main></body></html>
`);
  return d;
}

test('blog desk import: several published articles at once, each into its own draft; one that has a draft already is asked about, not replaced', async () => {
  const b = await bench();
  try {
    // a draft of one of them already, with a change in it
    importToDraft(b.root, 'what-books-can-learn-from-game-design');
    const kept = path.join(b.root, '_draft-what-books-can-learn-from-game-design', 'post.html');
    writeFileSync(kept, readFileSync(kept, 'utf8').replace(/\n<p>/, '\n<p>EDITED '));

    const screen = await b.page('/import');
    for (const slug of ['the-most-overused-book-fonts', 'epub-happy-hour', 'what-books-can-learn-from-game-design']) {
      assert.match(screen, new RegExp(`<input type="checkbox" name="slug" value="${slug}" />`), slug);
    }
    assert.match(screen, /<button class="btn" type="submit">Copy into drafts<\/button>/);
    const all: [string, string][] = [['slug', 'the-most-overused-book-fonts'], ['slug', 'epub-happy-hour'], ['slug', 'what-books-can-learn-from-game-design']];
    assert.equal((await b.post('/import', [...all, ['token', 'f00']])).status, 403);
    assert.equal((await b.post('/import', [['token', await b.token()]])).status, 400, 'none chosen');

    const r = await b.post('/import', [...all, ['token', await b.token()]]);
    assert.equal(r.status, 200);
    assert.match(r.html, /<h1>Copied into drafts<\/h1>/);
    assert.match(r.html, /<li><a href="\/edit\/the-most-overused-book-fonts">The most overused book fonts/i);
    assert.match(r.html, /<li><a href="\/edit\/epub-happy-hour">/);
    // the one with a draft: named, kept, and a form to replace it if that is what was meant
    assert.match(r.html, /already ha(s|ve) a draft/);
    assert.match(r.html, /<input type="hidden" name="slug" value="what-books-can-learn-from-game-design" \/><input type="hidden" name="replace" value="yes" \/>/);
    for (const f of [FONTS, HAPPY]) {
      assert.deepEqual(snapshot(path.join(b.root, `_draft-${f.slice(11)}`)), snapshot(path.join(b.root, f)), `${f}: the draft is the post, file for file`);
    }
    assert.ok(readFileSync(kept, 'utf8').includes('EDITED'), 'the existing draft is kept until you say');
    assert.deepEqual(working(b.root), []);
  } finally {
    await b.done();
  }
});

test('blog desk import: a writer\'s post folder goes through import_post.py as it is, into a draft; its fact-check.md stays behind', {
  skip: pillow ? false : 'no Python with Pillow here: import_post.py makes the pictures with it; set DESK_PYTHON to a Python that has Pillow',
}, async () => {
  const b = await bench();
  try {
    const folder = writersFolder(b.writer);
    const before = snapshot(folder);
    const screen = await b.page('/import');
    assert.match(screen, /<form [^>]*method="post" action="\/import\/folder">/);
    assert.match(screen, /<input name="folder" required/);

    const r = await b.post('/import/folder', [['folder', folder], ['token', await b.token()]]);
    assert.equal(r.status, 200, r.html);
    assert.match(r.html, /<h1>Imported into a draft<\/h1>/);
    // the importer's own report, as it printed it
    assert.match(r.html, /2026-12-08-a-writers-folder: 77 words, 1 sources, picture tbwriter\.jpeg -&gt; 1600x900/);
    assert.match(r.html, /<a class="btn" href="\/edit\/a-writers-folder">Open in the editor<\/a>/);
    const draft = path.join(b.root, '_draft-a-writers-folder');
    assert.deepEqual(readdirSync(draft).sort(), ['post.html', 'thumb-640.jpg', 'thumb.jpg']);
    assert.equal(loadDraft(b.root, 'a-writers-folder').title, 'A writer’s folder');
    assert.deepEqual(snapshot(folder), before, 'the writer\'s folder is untouched');
    assert.deepEqual(working(b.root), []);
    assert.match(await b.page('/'), /<li class="draft" data-slug="a-writers-folder">/);

    // again: asked first, with the folder carried, and replaced only when told to
    writeFileSync(path.join(draft, 'post.html'), readFileSync(path.join(draft, 'post.html'), 'utf8').replace('A paragraph of the body.', 'EDITED'));
    const asked = await b.post('/import/folder', [['folder', folder], ['token', await b.token()]]);
    assert.equal(asked.status, 200);
    assert.match(asked.html, /already has a draft/);
    assert.match(asked.html, /<form method="post" action="\/import\/folder">/);
    assert.ok(asked.html.includes(`<input type="hidden" name="folder" value="${folder.replaceAll('&', '&amp;')}" />`));
    assert.ok(readFileSync(path.join(draft, 'post.html'), 'utf8').includes('EDITED'));
    const replaced = await b.post('/import/folder', [['folder', folder], ['replace', 'yes'], ['token', await b.token()]]);
    assert.equal(replaced.status, 200);
    assert.ok(!readFileSync(path.join(draft, 'post.html'), 'utf8').includes('EDITED'), 'replaced from the folder');
    assert.deepEqual(working(b.root), []);
  } finally {
    await b.done();
  }
});

test('blog desk import: a post folder the importer refuses, or one it leaves alone, makes no draft, and the desk says why', async () => {
  const b = await bench();
  try {
    const tok = await b.token();
    const send = (folder: string) => b.post('/import/folder', [['folder', folder], ['token', tok]]);
    assert.equal((await b.post('/import/folder', [['folder', b.writer], ['token', 'f00']])).status, 403);

    const none = await send(path.join(b.writer, '2026-12-08-not-there'));
    assert.equal(none.status, 400);
    assert.match(none.html, /There is no folder at/);

    mkdirSync(path.join(b.writer, 'Notes'));
    const named = await send(path.join(b.writer, 'Notes'));
    assert.equal(named.status, 400);
    assert.match(named.html, /named YYYY-MM-DD-slug/);

    // the importer's own refusal, in its own words
    const bad = await send(writersFolder(b.writer, '2026-12-08-no-meta-line', { meta: false }));
    assert.equal(bad.status, 400);
    assert.match(bad.html, /FAILED 2026-12-08-no-meta-line: /);

    // an article rewritten in the repo: the importer leaves it alone, and so no draft is made
    const rewritten = Object.keys(JSON.parse(readFileSync(path.join(ROOT, 'tools', 'blog', 'corrections.json'), 'utf8'))._rewritten)[0];
    assert.ok(rewritten, 'corrections.json names a rewritten article');
    const left = await send(writersFolder(b.writer, `2026-11-20-${rewritten}`));
    assert.equal(left.status, 400);
    assert.match(left.html, /not imported, rewritten in the repo/);

    assert.deepEqual(readdirSync(b.root).filter((f) => f.startsWith('_')), [], 'no draft, and nothing left of the work');
  } finally {
    await b.done();
  }
});
