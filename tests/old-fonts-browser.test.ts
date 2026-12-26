/* /old-fonts in a real browser: the sample, a PDF and a Word file in an old font read on a phone's and a laptop's width,
   what the page and its worker may not do, and the file it keeps for the studio. The app and the static files are served
   with production's headers (studio/e2e/serve.mjs). How well the converter reads is tests/legacy-*.test.ts.
   Needs playwright-core, as tests/blog-desk-browser.test.ts does: PLAYWRIGHT_CORE=<path to the playwright-core package>
   (else it is imported by name) and optionally CHROMIUM=<path to a Chromium executable>. Without it every test here is
   skipped, and says why. */
/// <reference lib="dom" />
// (the callbacks given to page.evaluate run in the browser)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { LIMITS, OLD_FONTS_OPEN, oldFontsLangs } from '../src/routes/old-fonts-page.js';
import { legacyDocx, legacyPdf } from './legacy-fixture.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PHONE = 390, LAPTOP = 1366;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function playwright(): Promise<Any | null> {
  try {
    const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
    return pw.chromium ? pw : pw.default;
  } catch {
    return null;
  }
}
const pw = await playwright();
const skip = pw ? false : 'needs playwright-core: set PLAYWRIGHT_CORE to its package folder (as for tools/page-selfchecks/run.mjs)';

const pdf = (name = 'book.pdf') => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(legacyPdf()) });
const word = (name = 'book.docx', bytes = Buffer.from(legacyDocx())) => ({ name, mimeType: 'application/octet-stream', buffer: bytes });
/** A sound PDF of so many empty pages. */
function emptyPdf(pages: number): string {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ')}]>>`,
    ...Array.from({ length: pages }, () => '<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>')];
  let out = '%PDF-1.4\n';
  const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
  return `${out}xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${at.length + 1}/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`;
}

// each test is skipped by itself: a skipped group counts as "skipped 0", which CI would take for a full run
describe('/old-fonts in a browser', () => {
  let server: Any, browser: Any;
  before(async () => {
    if (!pw) return;
    const { startServer } = await import(pathToFileURL(path.join(ROOT, 'studio', 'e2e', 'serve.mjs')).href) as Any;
    server = await startServer({ repo: ROOT, api: true });
    browser = await pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  });
  after(async () => {
    await browser?.close();
    await server?.stop();
  });

  /** The page at one width, its sample on it. `errors`: whatever it printed or threw; `asked`: every address it loaded. */
  async function open(width: number, at = '/old-fonts/en') {
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 700, hasTouch: width < 700, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage(), errors: string[] = [], asked: string[] = [];
    page.on('pageerror', (e: Error) => errors.push(e.message));
    page.on('console', (m: Any) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
    context.on('request', (r: Any) => asked.push(new URL(r.url()).pathname));
    await page.goto(server.origin + at);
    await page.waitForSelector('.ways');
    return { page, errors, asked, wide: () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth) as Promise<number>, done: () => context.close() };
  }
  const rescued = (page: Any) => page.innerText('.read') as Promise<string>;
  /** What is kept for the studio: how many books, and whether there is a line for one. */
  const waiting = (page: Any) => page.evaluate(() => new Promise((ok, no) => {
    const db = indexedDB.open('beuk-bring', 1);
    db.onerror = () => no(db.error);
    db.onsuccess = () => {
      const q = db.result.transaction('book').objectStore('book').count();
      q.onsuccess = () => { db.result.close(); ok({ books: q.result, line: localStorage.getItem('beuk.bring.v1') !== null }); };
    };
  })) as Promise<{ books: number; line: boolean }>;
  const inHand = (page: Any) => page.evaluate(() => [...document.querySelectorAll('.ways b')].map((b) => b.textContent)) as Promise<string[]>;

  for (const width of [PHONE, LAPTOP]) {
    test(`${width} px: the sample is there at once and nothing heavy with it; a PDF is read, looked through, copied and saved`, { skip }, async () => {
      const { page, errors, asked, wide, done } = await open(width);
      try {
        assert.match(await rescued(page), /दिवाळी सणावर संक्रांत/);
        assert.ok(asked.includes('/old-fonts/sample.js'));
        assert.deepEqual(asked.filter((p) => /reader\.js|legacy|vendor|\.net$|\.lm$/.test(p)), [], 'the reader waits for a file');

        await page.setInputFiles('#file', pdf());
        await page.waitForSelector('.whole dl', { timeout: 170_000 });
        assert.match(await rescued(page), /गाँव के पुराने छापाखाने में हर सुबह/);
        assert.match(await page.innerText('.whole dl'), /Pages\s+2\s+Rescued words\s+\d{3}/);

        // the next word to check, by its button; the word after it, by the keyboard
        assert.deepEqual((await inHand(page))[1], 'पुराने');
        await page.click('.tools .next');
        const marked = await page.innerText('.read .on');
        assert.equal(await page.evaluate(() => !!document.querySelector('.read mark.on, .read mark .on, .read .on mark')), true, 'it is one of the marked words');
        assert.equal((await inHand(page))[1], marked);
        await page.focus('.read');
        await page.keyboard.press('ArrowRight');
        assert.notEqual((await inHand(page))[1], marked);

        await page.click('.tools .copy');
        await page.waitForFunction(() => document.querySelector('.told')?.textContent === 'Copied');
        const copied = await page.evaluate(() => navigator.clipboard.readText()) as string;
        const [file] = await Promise.all([page.waitForEvent('download'), page.click('.tools .save')]);
        assert.equal(file.suggestedFilename(), 'book unicode.txt');
        assert.equal(readFileSync(await file.path(), 'utf8'), `\ufeff${copied}`);
        assert.match(copied, /गाँव के पुराने छापाखाने में/);

        assert.ok((await wide()) <= 0, 'nothing runs off the side');
        assert.deepEqual(errors, []);
      } finally {
        await done();
      }
    });
  }

  test("a stranger's file: what it is called and what it says are words, never the page's own code", { skip }, async () => {
    // the fixture's English line, for markup of the same length
    const bytes = Buffer.from(legacyDocx()), line = 'Printed at the old press, 1987.', evil = 'Printed at the &lt;b&gt;press 1';
    assert.equal(evil.length, line.length);
    bytes.write(evil, bytes.indexOf(line), 'latin1');
    const { page, errors, done } = await open(LAPTOP);
    try {
      await page.setInputFiles('#file', word('<img src=x onerror=boo()>.docx', bytes));
      await page.waitForSelector('.whole dl', { timeout: 170_000 });
      assert.match(await rescued(page), /Printed at the <b>press 1/);
      assert.equal(await page.evaluate(() => document.querySelectorAll('.read b').length), 0);
      assert.match(await page.innerText('.bench-head'), /<img src=x onerror=boo\(\)>/);
      assert.equal(await page.evaluate(() => document.querySelectorAll('#bench img, #note img').length), 0);
      assert.deepEqual(errors, []);
    } finally {
      await done();
    }
  });

  test('the work ends when the visitor says so, and neither the page nor its reader can send anything', { skip }, async () => {
    const { page, done } = await open(PHONE);
    try {
      const started = page.waitForEvent('worker');
      await page.setInputFiles('#file', pdf());
      const worker = await started;
      const tries = async (where: Any, address: string) => where.evaluate((a: string) => fetch(a, { method: 'POST', body: 'x' }).then(() => 'sent', () => 'refused'), address);
      for (const address of [`${server.origin}/api/health`, 'https://example.com/']) {
        assert.equal(await tries(page, address), 'refused', `the page: ${address}`);
        assert.equal(await tries(worker, address), 'refused', `the reader: ${address}`);
      }
      assert.equal(await page.evaluate(() => navigator.sendBeacon('/api/health', 'x') && performance.getEntriesByName(`${location.origin}/api/health`).length > 0), false);

      /* Chromium lets a worker that is in the middle of a long step go two seconds after it is told to end (measured:
         1.9 to 2.0 s; at once when it is idle), so its own end is waited for, not looked up in the moment of the click. */
      const ended = worker.waitForEvent('close', { timeout: 15_000 }).then(() => true, () => false);
      await page.click('#busy .plain');
      await page.waitForFunction(() => document.getElementById('busy')!.hidden && !!document.querySelector('.ways'));
      assert.equal(await ended, true, 'cancelled: the reader is gone');
      assert.equal(page.workers().length, 0, 'and no other took its place');
      assert.match(await rescued(page), /दिवाळी/);
    } finally {
      await done();
    }
  });

  test('a file it cannot read: what happened, what to do, and the way back', { skip }, async () => {
    const { page, errors, done } = await open(PHONE);
    try {
      const says = async (files: Any, head: string) => {
        await page.setInputFiles('#file', files);
        await page.waitForFunction((h: string) => document.querySelector('.trouble h2')?.textContent === h, head, { timeout: 170_000 });
        assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'H2', 'a screen reader is taken to it');
      };
      await says({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('नमस्ते') }, 'This is not a PDF or a Word file');
      await says({ name: 'cut.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nnothing') }, 'This file could not be opened');
      await says({ name: 'long.pdf', mimeType: 'application/pdf', buffer: Buffer.from(emptyPdf(3)) }, 'This PDF has no text in it');
      await says({ name: 'long.pdf', mimeType: 'application/pdf', buffer: Buffer.from(emptyPdf(LIMITS.pages + 1)) }, 'This file is too large');
      await page.click('.trouble .plain');
      await page.waitForSelector('.ways');
      assert.deepEqual(errors, []);
    } finally {
      await done();
    }
  });

  test('on to the studio: the file waits in this browser under the name the studio looks for', { skip }, async () => {
    const { page, errors, done } = await open(LAPTOP, '/old-fonts/hi');
    try {
      await page.setInputFiles('#file', word());
      await page.waitForSelector('.whole a.btn', { timeout: 170_000 });
      assert.deepEqual(errors, []);
      await Promise.all([page.waitForURL('**/studio?signup&then=bring'), page.click('.whole a.btn')]);
      const kept = await page.evaluate(() => new Promise((ok, no) => {
        const db = indexedDB.open('beuk-bring', 1);
        db.onerror = () => no(db.error);
        db.onsuccess = () => {
          const q = db.result.transaction('book').objectStore('book').get('book');
          q.onsuccess = () => ok({ size: q.result.file.size, name: q.result.file.name, fonts: q.result.fonts.length, line: JSON.parse(localStorage.getItem('beuk.bring.v1')!).name, lang: localStorage.getItem('beuk.uiLang.v1') });
        };
      })) as Any;
      assert.deepEqual(kept, { size: legacyDocx().length, name: 'book.docx', fonts: 0, line: 'book.docx', lang: 'hi' });
    } finally {
      await done();
    }
  });

  test('a kept file nobody came for: the page deletes it after a day, and not before', { skip }, async () => {
    const { page, done } = await open(LAPTOP);
    try {
      for (const [hours, left] of [[23.9, 1], [24.1, 0]] as const) {
        await page.evaluate((h: number) => new Promise((ok) => {
          const db = indexedDB.open('beuk-bring', 1);
          db.onupgradeneeded = () => db.result.createObjectStore('book');
          db.onsuccess = () => {
            const tx = db.result.transaction('book', 'readwrite');
            tx.objectStore('book').put({ file: new File(['x'], 'a.pdf'), fonts: [] }, 'book');
            tx.oncomplete = () => { db.result.close(); localStorage.setItem('beuk.bring.v1', JSON.stringify({ name: 'a.pdf', at: Date.now() - h * 3_600_000 })); ok(null); };
          };
        }), hours);
        await page.reload();
        await page.waitForSelector('.ways');
        assert.deepEqual(await waiting(page), { books: left, line: left === 1 }, `${hours} hours old`);
      }
    } finally {
      await done();
    }
  });

  test('a browser with no room: the file is not half kept, and the visitor is told', { skip }, async () => {
    // either half fails: the line that says a book is there, or the book itself (its database)
    for (const half of ['line', 'book']) {
      const { page, done } = await open(LAPTOP);
      try {
        await page.setInputFiles('#file', word());
        await page.waitForSelector('.whole a.btn', { timeout: 170_000 });
        await page.evaluate((h: string) => {
          Object.assign(h === 'line' ? Storage.prototype : IDBObjectStore.prototype, { [h === 'line' ? 'setItem' : 'put']() { throw new DOMException('full', 'QuotaExceededError'); } });
        }, half);
        await page.click('.whole a.btn');
        await page.waitForFunction(() => /could not keep the file/.test(document.querySelector('.whole')!.textContent!));
        assert.deepEqual(await waiting(page), { books: 0, line: false }, half);
      } finally {
        await done();
      }
    }
  });

  test('every language on a phone: its own direction, nothing off the side, no error', { skip }, async () => {
    // the open ones, and Arabic, opened for this test: the page is to work from right to left the day it opens
    const parked = OLD_FONTS_OPEN.includes('ar') ? [] : ['ar'];
    OLD_FONTS_OPEN.push(...parked);
    try {
      await everyLanguage();
    } finally {
      OLD_FONTS_OPEN.splice(OLD_FONTS_OPEN.length - parked.length);
    }
  });
  async function everyLanguage() {
    for (const lang of oldFontsLangs()) {
      const { page, errors, wide, done } = await open(PHONE, `/old-fonts/${lang}`);
      try {
        assert.ok((await wide()) <= 0, `${lang} runs ${await wide()} px off the side`);
        assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).direction), lang === 'ar' ? 'rtl' : 'ltr', lang);
        // no line of the script left without its words
        assert.doesNotMatch(await page.innerText('main'), /\{\w+\}|undefined|oldfonts\./, lang);
        assert.deepEqual(errors, [], lang);
      } finally {
        await done();
      }
    }
  }
});
