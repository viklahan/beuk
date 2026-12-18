/* The blog desk's editor in a real browser (tools/blogeditor.spec, slice 2): what a writer's keys, clicks and pastes
   do to the stored article, read back from the draft's file. The editor's model is tested without a browser in
   blog-desk-editor; this is the page itself, its autosave, and the browser's own paste.
   Needs playwright-core, as tools/page-selfchecks/run.mjs does: PLAYWRIGHT_CORE=<path to the playwright-core
   package> (else it is imported by name) and optionally CHROMIUM=<path to a Chromium executable>. Without it every
   test here is skipped, and says why. */
/// <reference lib="dom" />
// (the callbacks given to page.evaluate run in the browser)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
async function bench(): Promise<{ desk: Desk; root: string; page: Pw; errors: string[]; restart(): Promise<void>; done(): Promise<void> }> {
  const root = mkdtempSync(path.join(tmpdir(), 'blog-desk-browser-'));
  cpSync(path.join(BLOG, FONTS), path.join(root, FONTS), { recursive: true });
  let desk = await startDesk({ root, port: 0 });
  const browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  page.on('console', (m: Pw) => {
    if (m.type() === 'error' && !/favicon/.test(m.location()?.url ?? '')) errors.push(m.text());
  });
  return {
    get desk() {
      return desk;
    },
    root, page, errors,
    /** The desk stopped and started again on the same folder and port, as `npm run desk` run again: a new token. */
    async restart() {
      const port = Number(new URL(desk.base).port);
      await desk.close();
      desk = await startDesk({ root, port });
    },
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
    // Bold acts on the editor's own selection, which it takes from the browser a moment later: the word is in
    // section 1, and the sections list shows it once the editor has it
    await b.page.locator('.ed-secs li:nth-child(2).now').waitFor();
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

test('blog desk in a browser: a new article\'s published date is set in the editor and saved; a published article\'s is kept', { skip }, async () => {
  const b = await bench();
  try {
    await b.page.goto(`${b.desk.base}/new`);
    await b.page.locator('input[name="slug"]').fill('a-dated-article');
    // /new holds the blog form and the drop form (#283); this one is the blog's
    await b.page.locator('section.for-blog form.desk-form button[type="submit"]').click();
    await b.page.locator('.ProseMirror').waitFor();
    const draft = path.join(b.root, '_draft-a-dated-article', 'post.html');
    const box = b.page.locator('#ed-article label.ed-field', { hasText: 'Published date' }).locator('input');
    assert.equal(await box.getAttribute('readonly'), null);
    await box.fill('2027-01-15');
    await saved(draft, (t) => /^date: 2027-01-15$/m.test(t));
    assert.match((await b.page.locator('.post-meta').textContent())!, /· 15 January 2027 ·/);
    // a cleared box takes its date back, and nothing is saved without one
    await box.fill('');
    assert.equal(await box.inputValue(), '2027-01-15');
    await new Promise((r) => setTimeout(r, 1500));
    assert.match(readFileSync(draft, 'utf8'), /^date: 2027-01-15$/m);
    // a published article keeps its date: the box is there to read
    await fontsOpen(b);
    const kept = b.page.locator('#ed-article label.ed-field', { hasText: 'Published date' });
    assert.equal(await kept.locator('input').getAttribute('readonly'), '');
    assert.match((await kept.textContent())!, /A published article keeps its date\./);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

/** A published copy of the fonts article open in the editor; the draft's file, and the published text. */
async function fontsOpen(b: Awaited<ReturnType<typeof bench>>): Promise<{ draft: string; published: string }> {
  const published = readFileSync(path.join(b.root, FONTS, 'post.html'), 'utf8');
  await b.page.goto(`${b.desk.base}/`);
  await b.page.locator('li.post[data-slug="the-most-overused-book-fonts"] button').click();
  await b.page.goto(`${b.desk.base}/edit/the-most-overused-book-fonts`);
  await b.page.locator('.ProseMirror').waitFor();
  return { draft: path.join(b.root, '_draft-the-most-overused-book-fonts', 'post.html'), published };
}
const titles = (text: string) => [...text.matchAll(/<li id="s\d+"><span class="src-title">(.*?)<\/span>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));

test('blog desk in a browser: a source edited and then moved keeps its own words, and no other source is lost', { skip }, async () => {
  // review, 2026-12-07: the title's edit was saved, on leaving the field, under the number the source had before the move
  const b = await bench();
  try {
    const { draft, published } = await fontsOpen(b);
    const was = titles(published);
    const title = b.page.locator('#ed-sources > ol > li').nth(2).locator('input[type=text]').first();
    await title.click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' EDITED');
    await b.page.locator('button[aria-label="Move source 3 down"]').click();
    await b.page.locator('.ProseMirror > p').nth(2).click();
    const text = await saved(draft, (t) => t.includes(' EDITED'));
    const now = titles(text);
    assert.equal(now.length, was.length);
    assert.equal(now[2], was[3]);
    assert.equal(now[3], `${was[2]} EDITED`);
    assert.deepEqual([...now.slice(0, 2), ...now.slice(4)], [...was.slice(0, 2), ...was.slice(4)]);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: the Sources section cannot be typed over from the keyboard', { skip }, async () => {
  // review, 2026-12-07: ArrowDown from the closing list selects the section whole, and one letter replaced every source
  const b = await bench();
  try {
    const { draft, published } = await fontsOpen(b);
    await b.page.locator('.ProseMirror section.closer li').last().click();
    // (the editor takes a click in a moment later, from selectionchange: wait for the page to show it, as hands do)
    await b.page.locator('.ed-secs li.now', { hasText: /closing card/i }).waitFor();
    await b.page.keyboard.press('End');
    await b.page.keyboard.press('ArrowDown');
    await b.page.locator('.ProseMirror .sources.ProseMirror-selectednode').waitFor();
    await b.page.keyboard.type('x');
    await b.page.locator('#ed-status', { hasText: 'Sources panel' }).waitFor();
    await new Promise((r) => setTimeout(r, 1500)); // past the autosave's 800 ms: nothing is written
    assert.equal(readFileSync(draft, 'utf8'), published);
    assert.equal(await b.page.locator('.ProseMirror .src-all summary').textContent(), `Sources (${titles(published).length})`);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: words typed while a save is on its way are not shown as saved, and leaving still asks', { skip }, async () => {
  // review, 2026-12-07: the save's answer said "Saved at …" and turned the leave-page question off, though words
  // typed while it was on its way were not in it (they would have gone with the page)
  const b = await bench();
  try {
    const { draft } = await fontsOpen(b);
    let fetched!: () => void;
    const atServer = new Promise<void>((r) => { fetched = r; });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let posts = 0;
    await b.page.route('**/api/draft/the-most-overused-book-fonts', async (route: Pw) => {
      if (route.request().method() !== 'POST' || posts++ > 0) return route.continue();
      // the first save reaches the desk and is written; its answer is held back until the test lets it go
      const answer = await route.fetch();
      fetched();
      await gate;
      await route.fulfill({ response: answer });
    });
    await b.page.locator('.ProseMirror > p').nth(2).click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' First.');
    await atServer;
    await b.page.keyboard.type(' Second.');
    release();
    await b.page.waitForResponse((r: Pw) => r.request().method() === 'POST' && r.url().endsWith('/api/draft/the-most-overused-book-fonts'));
    await new Promise((r) => setTimeout(r, 150)); // the page reads the answer; its next save is 800 ms after " Second."
    assert.doesNotMatch(String(await b.page.locator('#ed-status').textContent()), /^Saved/);
    const asks = await b.page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    assert.ok(asks, 'leaving the page still asks');
    await saved(draft, (t) => t.includes(' First. Second.'));
    await b.page.locator('#ed-status', { hasText: /^Saved at/ }).waitFor();
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: after the desk is started again, an open page saves to it', { skip }, async () => {
  // review, 2026-12-07: each run of the desk has its own token; a page opened before a restart was refused (403) on
  // every save, while it said its changes would be saved when the desk answered
  const b = await bench();
  try {
    const { draft } = await fontsOpen(b);
    await b.restart();
    await b.page.locator('.ProseMirror > p').nth(2).click();
    await b.page.keyboard.press('End');
    await b.page.keyboard.type(' After the restart.');
    await saved(draft, (t) => t.includes(' After the restart.'));
    await b.page.locator('#ed-status', { hasText: /^Saved at/ }).waitFor();
    assert.deepEqual(b.errors.filter((e) => !/403/.test(e)), [], 'no script error (Chrome logs the refused request itself)');
  } finally {
    await b.done();
  }
});

/** A Python with Pillow, as the desk makes pictures with it (DESK_PYTHON names the one it uses). */
function pillow(): string | null {
  for (const exe of [process.env.DESK_PYTHON, 'python3', 'python'].filter(Boolean) as string[]) {
    if (spawnSync(exe, ['-I', '-c', 'import PIL'], { encoding: 'utf8' }).status === 0) return exe;
    if (process.env.DESK_PYTHON) return null;
  }
  return null;
}
const python = pillow();

test('blog desk in a browser: a picture asked for in the opening goes into a section, where its page places pictures', {
  skip: skip || (python ? false : 'needs a Python with Pillow, as the desk makes pictures with it: set DESK_PYTHON'),
}, async () => {
  // review, 2026-12-07: the dialog offered "Opening" (and chose it, from the opening), a place the blog's test fails;
  // and on a page that placed its own pictures, "after the first paragraph" is a place its test fails too
  const was = process.env.DESK_PYTHON;
  process.env.DESK_PYTHON = python!;
  const b = await bench();
  try {
    const { draft, published } = await fontsOpen(b);
    await b.page.locator('.ProseMirror > p').first().click();
    await b.page.locator('.ed-secs li:nth-child(1).now').waitFor();
    await b.page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 400;
      c.getContext('2d')!.fillRect(0, 0, 800, 400);
      const blob = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'drawn.png', { type: 'image/png' }));
      document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const dialog = b.page.locator('dialog.ed-dialog');
    await dialog.waitFor();
    assert.ok(await dialog.locator('input[value=here]').isDisabled(), 'not here, in the opening');
    assert.match(String(await dialog.locator('label', { has: b.page.locator('input[value=here]') }).textContent()), /opening/);
    assert.ok(await dialog.locator('input[value=section]').isChecked());
    // This page placed its own pictures: one closes each section, right above its break, and a second there would
    // leave the first not closing it. The sections offered are those with no closing picture yet (here, one).
    const body = published.slice(0, published.indexOf('<section class="sources">')).split('\n');
    const starts = body.flatMap((l, k) => (l.startsWith('<h2>') ? [k] : []));
    const open = starts.slice(0, -1).filter((_s, k) => {
      const end = starts[k + 1];
      return !body[body[end - 1] === '<hr />' ? end - 2 : end - 1].startsWith('<figure class="pic">');
    }).map((s) => body[s].replace(/<[^>]+>/g, ''));
    assert.deepEqual(open, ['6. The new defaults: Roboto, Montserrat and EB Garamond'], 'the sample as it is');
    const options = await dialog.locator('select option').allTextContents();
    assert.ok(!options.includes('Opening'), options.join(' | '));
    assert.deepEqual(options, open);
    assert.match(String(await dialog.locator('label', { has: b.page.locator('input[value=section]') }).textContent()), /^At the end of/);
    await dialog.locator('input[type=checkbox]').check();
    await dialog.getByRole('button', { name: 'Put the picture in' }).click();
    const text = await saved(draft, (t) => t.split('<figure class="pic">').length > published.split('<figure class="pic">').length);
    const lines = text.split('\n');
    const i = lines.findIndex((l) => l.startsWith('<figure class="pic">') && !published.includes(l));
    assert.ok(i > 0, 'the new picture is in the draft');
    assert.equal(lines.slice(0, i).filter((l) => l.startsWith('<h2>')).at(-1), `<h2>${open[0]}</h2>`, 'in the section chosen');
    assert.equal(lines[i + 1], '<hr />', 'at its end, right above its break, where this page places its pictures');
    await b.page.locator('#ed-status', { hasText: /^Saved at/ }).waitFor();
    const l = b.page.locator('#ed-checks .ed-checks li').filter({ has: b.page.locator('.ed-rule', { hasText: /^l$/ }) });
    assert.equal(`${await l.getAttribute('class')}: ${await l.locator('span').last().textContent()}`, 'pass: Each picture stands where its page placed it.');
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
    if (was === undefined) delete process.env.DESK_PYTHON;
    else process.env.DESK_PYTHON = was;
  }
});

test('blog desk in a browser: paragraphs pasted into a table cell go in as one line, and the table stays whole', { skip }, async () => {
  // review, 2026-12-07: two paragraphs pasted into a cell split the table in two
  const b = await bench();
  try {
    const { draft } = await fontsOpen(b);
    await b.page.locator('.ProseMirror > p').nth(2).click();
    await b.page.locator('.ed-secs li:nth-child(2).now').waitFor();
    await b.page.getByRole('button', { name: 'Add a block after this one' }).click();
    await b.page.locator('.ed-pop button.ed-pal', { hasText: /^Table$/ }).click();
    // a new table takes the cursor into its first cell, a heading cell; the inspector then shows the table's tools
    await b.page.getByRole('button', { name: 'Remove the column' }).waitFor();
    await b.page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/html', '<p>One <b style="font-weight:700">bold</b></p><p>Two.</p>');
      dt.setData('text/plain', 'One bold\n\nTwo.');
      document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const text = await saved(draft, (t) => t.includes('Two.'));
    assert.equal(text.split('<table').length - 1, 1, 'one table');
    assert.match(text, /<tr><th>One <strong>bold<\/strong> Two\.<\/th><th><\/th><\/tr>/);
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});

test('blog desk in a browser: a finding opened from the publish screen selects the words it quotes, and changes nothing', { skip }, async () => {
  const b = await bench();
  try {
    const draft = path.join(b.root, '_draft-the-most-overused-book-fonts', 'post.html');
    await b.page.goto(`${b.desk.base}/`);
    await b.page.locator('li.post[data-slug="the-most-overused-book-fonts"] button').click();
    const before = readFileSync(draft, 'utf8');
    // words from the opening paragraph, as the Beuk editor quotes them
    const words = 'and pick the name you know. That is';
    await b.page.goto(`${b.desk.base}/edit/the-most-overused-book-fonts?find=${encodeURIComponent(words)}`);
    await b.page.locator('.ProseMirror').waitFor();
    await b.page.waitForFunction((w: string) => window.getSelection()?.toString() === w, words, { timeout: 5000 });
    // words no one block holds: the editor says so, and opens as it always does
    await b.page.goto(`${b.desk.base}/edit/the-most-overused-book-fonts?find=${encodeURIComponent('1. How a font becomes overused | 2. Times New Roman')}`);
    await b.page.locator('.ProseMirror').waitFor();
    await b.page.waitForFunction(() => /not in one block of the draft/.test(document.querySelector('.ed-status')?.textContent ?? ''), null, { timeout: 5000 });
    await new Promise((r) => setTimeout(r, 1200)); // past the autosave's 800 ms: a selection is no change
    assert.equal(readFileSync(draft, 'utf8'), before, 'opening at a finding writes nothing');
    assert.deepEqual(b.errors, []);
  } finally {
    await b.done();
  }
});
