/* The blog desk's editor in a real browser (tools/blogeditor.spec, slice 2): what a writer's keys, clicks and pastes
   do to the stored article, read back from the draft's file. The editor's model is tested without a browser in
   blog-desk-editor; this is the page itself, its autosave, and the browser's own paste.
   Needs playwright-core, as tools/page-selfchecks/run.mjs does: PLAYWRIGHT_CORE=<path to the playwright-core
   package> (else it is imported by name) and optionally CHROMIUM=<path to a Chromium executable>. Without it every
   test here is skipped, and says why. */
/// <reference lib="dom" />
// (the callbacks given to page.evaluate run in the browser)
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { startDesk, type Desk } from '../tools/blog/desk/desk.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(ROOT, 'content', 'blog', 'en');
const FONTS = '2026-12-06-the-most-overused-book-fonts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pw = any;
async function playwright(): Promise<Pw | null> {
  try {
    const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
    return pw.chromium ? pw : pw.default;
  } catch {
    return null;
  }
}
const pw = await playwright();
const skip = pw ? false : 'needs playwright-core: set PLAYWRIGHT_CORE to its package folder (as for tools/page-selfchecks/run.mjs)';

/** A desk on a copy of one published article, and a browser page that reports any script error. */
async function bench(): Promise<{ desk: Desk; root: string; page: Pw; errors: string[]; done(): Promise<void> }> {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-browser-'));
  cpSync(path.join(BLOG, FONTS), path.join(root, FONTS), { recursive: true });
  const desk = await startDesk({ root, port: 0 });
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  page.on('console', (m: Pw) => {
    if (m.type() === 'error' && !/favicon/.test(m.location()?.url ?? '')) errors.push(m.text());
  });
  return {
    desk, root, page, errors,
    async done() {
      await browser.close();
      await desk.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** The draft's post.html once the autosave has written what `ok` waits for (the editor saves 800 ms after a change). */
async function saved(file: string, ok: (text: string) => boolean): Promise<string> {
  const end = Date.now() + 8000;
  let text = '';
  while (Date.now() < end) {
    text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (ok(text)) return text;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`the draft was not saved as expected within 8 s; it reads:\n${text}`);
}

test('blog desk in a browser: a copy of a published article, made bold in one word and undone, is the published file again', { skip }, async () => {
  const b = await bench();
  try {
    const published = readFileSync(path.join(b.root, FONTS, 'post.html'), 'utf8');
    const draft = path.join(b.root, '_draft-the-most-overused-book-fonts', 'post.html');
    await b.page.goto(`${b.desk.base}/`);
    await b.page.locator('li.post[data-slug="the-most-overused-book-fonts"] button').click();
    await b.page.goto(`${b.desk.base}/edit/the-most-overused-book-fonts`);
    await b.page.locator('.ProseMirror').waitFor();
    assert.equal(readFileSync(draft, 'utf8'), published, 'opening the editor writes nothing');

    // one word, made bold from the block's toolbar: that line, and nothing else, changes
    const at = await b.page.evaluate(() => {
      // the middle of the word "measurements" on the page, as a writer's pointer finds it
      const walk = document.createTreeWalker(document.querySelector('.ProseMirror')!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const i = n.textContent!.indexOf('measurements');
        if (i < 0) continue;
        const r = document.createRange();
        r.setStart(n, i);
        r.setEnd(n, i + 'measurements'.length);
        r.startContainer.parentElement!.scrollIntoView({ block: 'center' });
        const box = r.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      }
      return null;
    });
    assert.ok(at, 'the article holds the word');
    await b.page.mouse.dblclick(at.x, at.y);
    const word = await b.page.evaluate(() => getSelection()?.toString().trim());
    assert.equal(word, 'measurements');
    await b.page.locator('.ed-toolbar button[aria-label=Bold]').click();
    const bold = await saved(draft, (t) => t !== published);
    const changed = bold.split('\n').filter((l, i) => l !== published.split('\n')[i]);
    assert.equal(changed.length, 1);
    assert.ok(changed[0].includes(`<strong>${word}</strong>`), changed[0]);

    // Undo: byte for byte the published article again
    await b.page.keyboard.press('Control+z');
    await saved(draft, (t) => t === published);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: what is pasted from Google Docs keeps its words, its bold, its links and its list', { skip }, async () => {
  const b = await bench();
  try {
    await b.page.goto(`${b.desk.base}/new`);
    await b.page.locator('input[name=slug]').fill('a-pasted-article');
    await b.page.locator('input[name=slug]').press('Enter');
    await b.page.waitForURL(/\/edit\/a-pasted-article$/);
    await b.page.locator('.ProseMirror').waitFor();
    const draft = path.join(b.root, '_draft-a-pasted-article', 'post.html');

    // typed into the lede
    await b.page.locator('.ProseMirror p.lede').click();
    await b.page.keyboard.type('Typed words.');
    await saved(draft, (t) => t.includes('<p class="lede">Typed words.</p>'));

    // Google Docs wraps all it copies in <b style="font-weight:normal">, marks its bold with a style, and puts each
    // list line in a <p>
    await b.page.locator('.ProseMirror > p.ed-empty').first().click();
    // the editor learns of a click from the browser's selectionchange, a moment later; a writer's paste comes after
    // it, so the test waits for what the page shows once it has: section 1 is the current one in the sections list
    await b.page.locator('.ed-secs li:nth-child(2).now').waitFor();
    const prevented = await b.page.evaluate(() => {
      const html = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr" style="line-height:1.38">'
        + '<span style="font-weight:400">Words from a doc, </span><span style="font-weight:700">bold ones</span>'
        + '<span style="font-weight:400">, </span><span style="font-style:italic">slanted ones</span><span>, </span>'
        + '<a href="https://example.org/doc"><span style="text-decoration:underline">a link</span></a><span> and </span>'
        + '<a href="javascript:void(0)"><span>a script</span></a><span>.</span></p>'
        + '<ul><li dir="ltr"><p dir="ltr"><span>first item</span></p></li><li dir="ltr"><p dir="ltr"><span>second item</span></p></li></ul></b>';
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', 'Words from a doc');
      const ev = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      document.querySelector('.ProseMirror')!.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    assert.ok(prevented, 'the editor took the paste');
    const text = await saved(draft, (t) => t.includes('first item'));
    assert.ok(text.includes('<p>Words from a doc, <strong>bold ones</strong>, <em>slanted ones</em>, <a href="https://example.org/doc">a link</a> and a script.</p>\n<ul>\n<li>first item</li>\n<li>second item</li>\n</ul>\n'), text);
    assert.doesNotMatch(text, /<b>|javascript:/);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: a draft changed in another window is not written over, and the page offers to reload', { skip }, async () => {
  const b = await bench();
  try {
    const draft = path.join(b.root, '_draft-the-most-overused-book-fonts', 'post.html');
    await b.page.goto(`${b.desk.base}/`);
    await b.page.locator('li.post[data-slug="the-most-overused-book-fonts"] button').click();
    await b.page.goto(`${b.desk.base}/edit/the-most-overused-book-fonts`);
    await b.page.locator('.ProseMirror').waitFor();

    // another window saves first
    const other = readFileSync(draft, 'utf8').replace('The Most Overused Book Fonts', 'The Most Overused Book Faces');
    writeFileSync(draft, other);
    // then this page: its save is refused, and nothing is written over the other's
    await b.page.locator('.ProseMirror > p').nth(2).click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' Typed here.');
    await b.page.locator('#ed-status button', { hasText: 'Reload' }).waitFor();
    assert.equal(readFileSync(draft, 'utf8'), other);
    assert.equal(await b.page.locator('.ProseMirror').getAttribute('contenteditable'), 'false', 'the page stops taking changes');

    // its own Reload, offered after it said nothing was saved, asks nothing more and shows the other window's draft
    const dialogs: string[] = [];
    b.page.on('dialog', (d: Pw) => {
      dialogs.push(d.type());
      void d.dismiss();
    });
    await b.page.locator('#ed-status button', { hasText: 'Reload' }).click();
    await b.page.waitForFunction(() => document.querySelector('.post-head h1')?.textContent === 'The Most Overused Book Faces', null, { timeout: 5000 }).catch(() => {});
    assert.deepEqual(dialogs, []);
    assert.equal(await b.page.locator('.post-head h1').textContent(), 'The Most Overused Book Faces');
    assert.equal(await b.page.locator('.ProseMirror').getAttribute('contenteditable'), 'true');
    assert.deepEqual(b.errors.filter((e) => !/409/.test(e)), [], 'no script error (Chrome logs the refused save itself)');
  } finally {
    await b.done();
  }
});
