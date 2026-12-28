#!/usr/bin/env node
/* Beuk 2.0 studio — the one-click audiobook, seen in the built studio and made for real: a two-chapter book, the real
   voices, one button, and every finished file measured from outside with ffprobe and ffmpeg. Against the production
   build (client/next/, `npm run audiobook-voices` and `npm run build` first), under production's own headers.

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  node e2e/audiobook.mjs

   Needs ffprobe and ffmpeg on the PATH; without them, or without the voices, it fails and says so (no skip).
   What it checks: nothing is fetched before the button; no request leaves this origin; Stop, a closed tab, Carry on
   records only what is missing; a chapter can be heard while the next is made; the zip's files keep the shops' numbers
   by ffmpeg's measure, not Beuk's; every file says its voices are computer-made; changing one voice records again that
   person's lines alone; the book is read in a worker, started when the group is opened and not before; a person the text
   does not tell of, and a speaker the reader did not find, are settled by the writer in a tap. Exit 1 when a fact fails (each printed). */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startServer } from './serve.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-audiobook-')));
mkdirSync(OUT, { recursive: true });
const manifest = JSON.parse(readFileSync(path.join(STUDIO, 'scripts', 'audiobook-voices.manifest.json'), 'utf8'));
for (const [what, ok] of [['the voices in client/next (npm run audiobook-voices, then the build)', existsSync(path.join(REPO, 'client/next', manifest.basePath.replace('/studio/', ''), manifest.files[0].path))], ['ffprobe', spawnSync('ffprobe', ['-version']).status === 0], ['ffmpeg', spawnSync('ffmpeg', ['-version']).status === 0]]) {
  if (!ok) {
    console.log('FAIL needs ' + what);
    process.exit(1);
  }
}
const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
const chromium = pw.chromium || pw.default.chromium;

let bad = 0;
const check = (ok, what) => {
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'FAIL ') + what);
};

/* The book: two short chapters of our own, four people, a thought, a letter, a scene break, short tags, a postman with
   no name whose line the reader can only guess at. */
const ONE = `The wind dropped, and that was when they heard the bell.

"Is it the boat?" asked Mara.

"It can't be," said Tom. "Nobody has rung that bell in eleven years."

"Listen," said Mara.

They listened. The sound came again over the water, slow and flat, as if whoever pulled the rope had all night to do it. *I should go home*, she thought, and stayed where she was.

***

By morning the boat lay on the shingle, dry as toast, with a letter nailed to the mast.`;
const TWO = `Dr. Hale read it aloud in the kitchen at 7:30, with her coat still on.

"To whoever finds this," said Hale. "Do not ring back."

Nobody spoke. Tom put the kettle on.

"Well," said Tom, "that's that, then."

"No," said Mara. "That's where it starts."

"Is there tea?" asked Pip from the stairs.

There was a knock. It was the postman.

"Three for you. One, two, three."

"Who writes to us?" said Pip.`;
const src = JSON.parse(readFileSync(path.join(REPO, 'tests/fixtures/books/real/salt-road-standalone.json'), 'utf8'));
const ch = src.book.sections.filter((s) => s.type === 'chapter').slice(0, 2);
Object.assign(ch[0], { title: 'The Bell', number: '1', content: ONE });
Object.assign(ch[1], { title: 'The Letter', number: '2', content: TWO });
src.book.sections = ch;
src.book.activeId = ch[0].id;
Object.assign(src.book.meta, { title: 'The Bell at Low Water', subtitle: '', author: 'Beuk Test Desk' });
const FILE = path.join(mkdtempSync(path.join(os.tmpdir(), 'beuk-ab-')), 'bell.beuk-backup.json');
writeFileSync(FILE, JSON.stringify(src));

const srv = await startServer({ repo: REPO });
const profile = mkdtempSync(path.join(os.tmpdir(), 'beuk-ab-profile-'));
const errors = [], outside = [], fetched = [], readers = [];
const launch = async () => {
  const ctx = await chromium.launchPersistentContext(profile, { headless: true, viewport: { width: 1280, height: 900 }, acceptDownloads: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  await ctx.addInitScript(() => { try { localStorage.setItem('beuk.tour.v1', 'done'); } catch { /* no storage */ } });
  ctx.on('request', (r) => {
    const u = r.url();
    if (/^(blob|data):/.test(u)) return;
    if (!u.startsWith(srv.origin)) outside.push(u);
    if (u.includes('/audiobook-voices/')) fetched.push(u);
  });
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on('worker', (w) => /bookreader/.test(w.url()) && readers.push(w.url()));
  page.on('pageerror', (e) => errors.push(String(e?.stack ?? e)));
  page.on('console', (m) => m.type() === 'error' && /Content Security|Refused/.test(m.text()) && errors.push(m.text()));
  await page.goto(srv.origin + '/studio/');
  await page.waitForSelector('#topbar');
  return { ctx, page };
};
const openAudio = async (page) => {
  await page.waitForFunction(() => document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
  await page.click('#btnExport');
  await page.waitForFunction(() => document.getElementById('modalExport')?.classList.contains('open'), null, { timeout: 30_000 });
  const early = readers.length;
  await page.waitForTimeout(700);
  if (readers.length !== early) check(false, 'opening Export alone started the reader');
  await page.click('#exgHead-audiobook');
  await page.waitForSelector('#abFacts, #abBar, #abSave', { timeout: 30_000 });
};
const shot = async (page, name) => {
  await page.locator('#audiobookSec').screenshot({ path: path.join(OUT, name + '.png') });
  console.log('shot ' + path.join(OUT, name + '.png'));
};
const say = (page) => page.textContent('#abSay');
const recorded = async (page) => Number(/(\d+) of/.exec((await say(page)) ?? '')?.[1] ?? 0);

try {
  let { ctx, page } = await launch();
  await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
  await page.setInputFiles('#btnOpenBackup + input', FILE);
  await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
  await openAudio(page);
  console.log('     ' + (await page.textContent('#abFacts')));
  check(readers.length === 1, 'the book was read in a worker, started by opening the group');
  check(fetched.length === 0, 'nothing of the voices is fetched before the button is pressed');

  // the people the text does not tell of, before the button; and a speaker the reader did not find
  const untold = await page.$$eval('#abUntold li', (l) => l.map((x) => x.getAttribute('data-who')));
  check(untold.join() === 'mara,tom,pip', `asked first: who is a woman, a man, a girl, a boy (${untold.join(', ')}; most lines first)`);
  for (const [who, kind] of [['mara', 'Woman'], ['tom', 'Man'], ['pip', 'Boy']]) await page.locator(`#abUntold li[data-who="${who}"]`).getByRole('button', { name: kind, exact: true }).click();
  await page.waitForFunction(() => /\(0 /.test(document.querySelector('#abUntold > summary')?.textContent ?? ''), null, { timeout: 10_000 });
  check(/I should go home/.test((await page.textContent('#abDoubts')) ?? '') && /The narrator reads these lines/.test((await page.textContent('#abDoubts')) ?? ''), 'a guess too weak to cast is the narrator’s, and says so');
  await page.click('#abChecks > summary');
  const post = page.locator('#abChecks li', { hasText: 'One, two, three' });
  await post.locator('select').selectOption('+');
  await post.locator('input[type="text"]').fill('The postman');
  await post.getByLabel('Man', { exact: true }).check();
  await shot(page, '1-who');
  await post.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('#abChecks li [aria-pressed="true"]')].some((b) => b.textContent === 'The postman'), null, { timeout: 10_000 });
  await page.click('#abCast > summary');
  const voices = await page.$$eval('#abCast li', (l) => Object.fromEntries(l.map((x) => [x.querySelector('b').textContent, x.querySelector('select').selectedOptions[0].parentElement.label])));
  check(voices['The postman'] === voices.Tom && voices.Pip !== voices.Tom && voices.Mara !== voices.Tom, `each has a voice that fits, the postman too (${JSON.stringify(voices)})`);
  await page.click('#abCast > summary');
  await page.click('#abChecks > summary');
  await shot(page, '1-before');
  const t0 = Date.now();
  await page.click('#abMake');
  await page.waitForFunction(() => /^\d+ of/.test(document.getElementById('abSay')?.textContent ?? '') && Number(/^(\d+)/.exec(document.getElementById('abSay').textContent)[1]) >= 4, null, { timeout: 180_000 });
  await shot(page, '2-making');
  await page.click('#abStop');
  await page.waitForSelector('#abMake', { timeout: 5000 });
  const kept = await recorded(page);
  check(kept >= 4, `Stop answers at once and keeps what is recorded (${kept} lines)`);
  await ctx.close();

  // the tab is gone; the book and the recordings are on the device
  ({ ctx, page } = await launch());
  const before = fetched.length;
  await openAudio(page);
  check((await recorded(page)) === kept, 'after the tab was closed, the recorded lines are still there');
  await page.click('#abMake');
  await page.waitForSelector('#abFiles li[data-state="ready"] audio', { timeout: 240_000 });
  check((await page.locator('#abSave').count()) === 0, 'a finished file can be heard while the others are still made');
  await page.waitForSelector('#abSave, #abError', { timeout: 400_000 });
  check(!(await page.locator('#abError').count()), 'the whole book is made' + ((await page.locator('#abError').count()) ? ': ' + (await page.textContent('#abError')) : ''));
  check(fetched.length === before, 'carrying on fetches nothing again');
  console.log(`     made in ${((Date.now() - t0) / 1000).toFixed(0)} s, the download, the stop and the second start with it; ${await say(page)}`);
  if (await page.locator('#abListen').count()) console.log('     ' + (await page.textContent('#abListen > summary')));
  await shot(page, '3-done');

  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#abSave')]);
  const zip = path.join(OUT, dl.suggestedFilename()), dir = path.join(OUT, 'files');
  await dl.saveAs(zip);
  mkdirSync(dir, { recursive: true });
  execFileSync('unzip', ['-o', '-q', zip, '-d', dir]);
  execFileSync('unzip', ['-t', '-q', zip]);
  const names = readdirSync(dir).sort();
  console.log('     ' + names.join(' | '));
  check(names.filter((n) => n.endsWith('.mp3')).length === 5, 'the zip holds the credits, both chapters and the retail sample');
  for (const n of names.filter((x) => x.endsWith('.mp3'))) {
    const f = path.join(dir, n);
    const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' }));
    const a = p.streams[0], tags = p.format.tags ?? {};
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'f32le', '-ac', '1', '-'], { maxBuffer: 1 << 30 });
    const x = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length));
    let s = 0, top = 0, w = 0, low = Infinity;
    for (let i = 0; i < x.length; i++) {
      s += x[i] * x[i];
      w += x[i] * x[i];
      top = Math.max(top, Math.abs(x[i]));
      if ((i + 1) % 22050 === 0) (low = Math.min(low, w / 22050)), (w = 0);
    }
    const d = (v) => 20 * Math.log10(v || 1e-10), rms = d(Math.sqrt(s / x.length)), peak = d(top), floor = d(Math.sqrt(low));
    check(a.codec_name === 'mp3' && a.sample_rate === '44100' && a.channels === 1 && Math.abs(Number(a.bit_rate) - 192000) < 500 && rms >= -23 && rms <= -18 && peak <= -3 && floor <= -60 && Number(p.format.duration) <= 7200,
      `${n}: ${a.codec_name}, ${a.sample_rate} Hz, ${a.channels} channel, ${a.bit_rate} b/s, ${Number(p.format.duration).toFixed(1)} s, RMS ${rms.toFixed(1)} dB, peak ${peak.toFixed(1)} dB, floor ${floor.toFixed(0)} dB`);
    check(/computer-made/.test(JSON.stringify(tags)) && tags.artist === 'Beuk Test Desk' && tags.album === 'The Bell at Low Water' && !!tags.title, `${n}: its label names the book, the author and the computer-made voices (${tags.title}, ${tags.track})`);
  }
  check(/computer-made/.test(readFileSync(path.join(dir, 'Read me.txt'), 'utf8')), 'the page in the zip says it too');

  // one voice changed: that person's lines alone
  await page.click('#abCast > summary');
  const all = Number(await page.evaluate(() => document.querySelectorAll('#abCast li').length));
  check(all === 6, `the cast is shown (${all} voices)`);
  const his = page.locator('#abCast li[data-who="tom"] select');
  await his.selectOption((await his.inputValue()) === 'walter' ? 'conrad' : 'walter');
  await page.waitForSelector('#abMake');
  const line = (await say(page)) ?? '';
  console.log('     ' + line);
  check(/: [1-4]\./.test(line), 'another voice for one person asks for that person’s lines alone');
  await page.click('#abCast li[data-who="tom"] .ab-hear');
  await page.waitForFunction(() => document.querySelector('#abCast li[data-who="tom"] .ab-hear .lucide-square'), null, { timeout: 5000 });
  await shot(page, '4-cast');
  await page.click('#abMake');
  await page.waitForSelector('#abSave', { timeout: 200_000 });
  check(true, 'and the book is whole again');

  // a name said another way: heard first, then only the lines with that name again; taken back, nothing to record
  await page.click('#abNames > summary');
  const pip = page.locator('#abNames li', { hasText: 'Pip' });
  await pip.locator('input').fill('Pippah');
  await pip.locator('input').press('Enter');
  await page.waitForSelector('#abMake');
  console.log('     Pip said “Pippah”: ' + (await say(page)));
  check(/: [1-9]\./.test((await say(page)) ?? ''), 'a name spelled as it sounds asks for the lines with that name alone');
  await pip.locator('.ab-hear').click();
  await page.waitForFunction(() => document.querySelector('#abNames .ab-hear .lucide-square'), null, { timeout: 60_000 });
  check(true, 'and it can be heard before the book is made');
  await shot(page, '4-names');
  await pip.locator('input').fill('');
  await pip.locator('input').press('Enter');
  await page.waitForSelector('#abSave');
  check(true, 'the spelling taken back, the book is whole as it was');

  // the finer sound: off until asked for, its own time, every line again
  check(!(await page.locator('#abFine').isChecked()), 'the finer sound is off by default');
  console.log('     ' + (await page.textContent('.ab-fine')));
  check(/^Finer sound.* Every line is recorded again/.test((await page.textContent('.ab-fine')) ?? ''), 'and says what it means');
  await page.click('#abFine');
  await page.waitForSelector('#abMake');
  check(!!(await page.locator('#abFacts').count()), 'choosing it asks for the whole book again, and says so before it starts');
  const t1 = Date.now();
  await page.click('#abMake');
  await page.waitForSelector('#abSave', { timeout: 300_000 });
  console.log(`     the whole book again in the finer sound: ${((Date.now() - t1) / 1000).toFixed(0)} s`);
  await page.click('#abFine');
  await page.waitForSelector('#abMake');
  await page.click('#abMake');
  await page.waitForSelector('#abSave', { timeout: 300_000 });
  check(true, 'and back to the plain sound');

  for (const theme of ['paper', 'candlelight'])
    for (const [w, h, tag] of [[1280, 900, 'laptop'], [390, 844, 'phone']]) {
      await page.evaluate((t) => localStorage.setItem('beuk.theme.v1', t), theme);
      await page.setViewportSize({ width: w, height: h });
      await page.reload();
      await openAudio(page);
      await page.waitForSelector('#abSave');
      const wide = await page.evaluate(() => [...document.querySelectorAll('#audiobookSec, #audiobookSec *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => e.className || e.tagName).slice(0, 4));
      check(!wide.length, `${theme}, ${tag}: nothing wider than the window ${wide}`);
      // (the pictures alone: a window tall enough to show the whole section in the dialog)
      await page.setViewportSize({ width: w, height: 2600 });
      await page.waitForTimeout(400);
      await shot(page, `5-${theme}-${tag}`);
      await page.click('#abCast > summary');
      for (const id of ['#abDoubts', '#abChecks']) if (await page.locator(id).count()) await page.click(id + ' > summary');
      await shot(page, `6-${theme}-${tag}-cast`);
    }
  await ctx.close();
} catch (e) {
  bad++;
  console.log('FAIL ' + (e?.stack ?? e));
}
check(!errors.length, 'no page error, nothing refused by the security policy' + (errors.length ? ': ' + errors.join(' | ').slice(0, 900) : ''));
check(!outside.length, 'no request left this origin' + (outside.length ? ': ' + outside.slice(0, 3).join(' ') : ''));
await srv.close?.();
console.log(bad ? `${bad} failed` : 'all as it should be; files in ' + OUT);
process.exit(bad ? 1 : 0);
