import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { checkDropsContent, findDrop, isOpen, loadDropsContent, parseDrop, released } from '../src/drops/content.js';
import { dayLabel, renderDrop } from '../src/drops/render.js';
import { dropsRoutes } from '../src/routes/drops.js';
import { getSchoolContent } from '../src/school/content.js';
import { createTestDb, startTestServer, testConfig } from './helpers.js';

/* The Bodega (V, 2026-12-14): prompts and giveaways for writers at no set
   time, slice 1 (prompt and download giveaway pages, written by hand). */

const root = path.resolve(import.meta.dirname, '..');
const FIXTURE = path.join(root, 'tests', 'fixtures', 'drops', 'en');
const DAY = new Date('2026-12-20T12:00:00Z');

const OK = `---
number: 4
kind: giveaway
title: T
deck: D
date: 2026-12-10
closes: 2026-12-24
button: Download
file: a.pdf
---
A paragraph.

## The craft

Another paragraph.

## Your turn

1. One.
2. Two.
`;
const parse = (src: string) => parseDrop(src, '/x/004/drop.md', '/x/004');

test('drops content: the fixture drops parse clean, newest first; a future drop waits for its day', () => {
  const c = loadDropsContent(FIXTURE);
  assert.deepEqual(checkDropsContent(c), []);
  assert.deepEqual(c.all.map((d) => d.number), [3, 2, 1]);
  assert.deepEqual(released(c, DAY).map((d) => d.number), [2, 1], 'drop 3 is dated 2027-01-05');
  assert.equal(findDrop(c, 3, DAY), null);
  assert.ok(findDrop(c, 3, new Date('2027-01-05T00:00:00Z')), 'it appears at the start of its UTC day');
  const g = findDrop(c, 2, DAY)!;
  assert.equal(g.kind, 'giveaway');
  assert.equal(g.steps.length, 3);
  assert.deepEqual(g.lede.map((b) => b.kind), ['p']);
  assert.deepEqual(g.before.map((x) => x.heading), ['Six boxes']);
  assert.deepEqual(g.before[0].blocks.map((b) => b.kind), ['p', 'pull']);
  assert.deepEqual(g.turn.map((b) => b.kind), ['p']);
  assert.deepEqual(g.after.map((x) => x.heading), ['Craft note']);
  assert.ok(isOpen(g, new Date('2026-12-24T23:00:00Z')), 'open through its last day');
  assert.ok(!isOpen(g, new Date('2026-12-25T00:00:00Z')));
  const p = findDrop(c, 1, DAY)!;
  assert.equal(p.turn[0].kind, 'list');
  assert.deepEqual(p.after, []);
  assert.equal(dayLabel('2026-12-24'), '24 Dec 2026');
  assert.equal(dayLabel('2026-12-24', false), '24 Dec');
});

test('drops content: the live drops parse clean, and no course may take the address', () => {
  const c = loadDropsContent();
  assert.deepEqual(checkDropsContent(c), []);
  assert.ok(c.all.length >= 1);
  assert.ok(!getSchoolContent().courseBySlug.has('drops'));
});

test('drops content: bad kinds, dates, files, pictures and sections are refused', () => {
  assert.equal(parse(OK).file, 'a.pdf');
  assert.throws(() => parse(OK.replace('kind: giveaway', 'kind: contest')), /later slice/);
  assert.throws(() => parse(OK.replace('kind: giveaway', 'kind: raffle')), /prompt or giveaway/);
  assert.throws(() => parse(OK.replace('number: 4', 'number: 5')), /folder named 005/);
  assert.throws(() => parse(OK.replace('date: 2026-12-10', 'date: 2026-02-30')), /date is a day/);
  assert.throws(() => parse(OK.replace('closes: 2026-12-24', 'closes: 2026-12-01')), /close before it appears/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: ../../.env')), /plain file name/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: run.exe')), /plain file name/);
  assert.throws(() => parse(OK.replace('file: a.pdf\n', '')), /names its download/);
  assert.throws(() => parse(OK.replace('kind: giveaway', 'kind: prompt')), /only a giveaway has a file/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: a.pdf\npicture: p.png')), /go together/);
  assert.throws(() => parse(OK.replace('## Your turn', '## Rules')), /needs "## Your turn"/);
  assert.throws(() => parse(OK.replace('1. One.', 'More.\n\n## Your turn\n\n1. One.')), /comes twice/);
  assert.throws(() => parse(OK.replace('A paragraph.\n\n', '')), /opens with at least one paragraph/);
  assert.throws(() => parse(OK.replace('A paragraph.\n\n', '> Only a quote.\n\n')), /opens with at least one paragraph/, 'the scene is told, not quoted');
  assert.throws(() => parse(OK.replace('## The craft\n\nAnother paragraph.\n\n', '')), /at least one section before/);
  assert.throws(() => parse(OK.replace('Another paragraph.', 'Another paragraph.\n\n## Empty')), /"## Empty" is empty/);
  const many = Array.from({ length: 7 }, (_, i) => `## Part ${i}\n\nWords.\n\n`).join('');
  assert.throws(() => parse(OK.replace('## The craft\n\nAnother paragraph.\n\n', many)), /at most 6 sections/);
  assert.throws(() => parse(OK.replace('## Your turn\n\n1. One.\n2. Two.\n', '## Your turn\n\nNo steps.\n')), /ends with its steps/);
  assert.throws(() => parse(OK.replace('2. Two.', '2. Two.\n\nAfter the steps.')), /nothing after them/);
  assert.throws(() => parse(OK.replace('1. One.\n2. Two.', '1. One.\n2. Two.\n3. Three.\n4. Four.\n5. Five.\n6. Six.')), /one to five steps/);
  assert.throws(() => parse(OK.replace('2. Two.', '3. Two.')), /numbered list/);
  assert.throws(() => parse(OK.replace('Another paragraph.', '1. A list in the wrong place.')), /numbered list belongs at the end/);
  assert.throws(() => parse(OK.replace('Another paragraph.', '>> One.\n\n>> Two.')), /more than one pull quote/);
  assert.throws(() => parse(OK.replace('Another paragraph.', '### Smaller')), /a section heading is "## "/);
  const after = parse(`${OK}\n## Afterwards\n\nA last word.\n`);
  assert.deepEqual([after.before.map((x) => x.heading), after.after.map((x) => x.heading)], [['The craft'], ['Afterwards']]);
  assert.equal(after.steps.length, 2);
  const pull = parse(OK.replace('Another paragraph.', '>> A line set large.')).before[0].blocks[0];
  assert.deepEqual([pull.kind, pull.kind !== 'list' && pull.text], ['pull', 'A line set large.']);
  const raw = parse(OK.replace('A paragraph.', '<script>alert(1)</script>')).lede[0];
  assert.equal(raw.kind === 'p' && raw.html, '&lt;script&gt;alert(1)&lt;/script&gt;', 'raw HTML is escaped');
});

test('drops content: twist, reward and the AI-made label (V, 2026-12-15)', () => {
  const d = parse(OK.replace('file: a.pdf', 'file: a.pdf\ntwist: villain\nreward: template'));
  assert.equal(d.twist, 'villain');
  assert.equal(d.reward, 'template');
  assert.equal(d.aiMade, null);
  assert.equal(parse(OK).twist, null, 'both are optional');
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: a.pdf\ntwist: surprise')), /twist is one of/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: a.pdf\nreward: cash')), /reward is one of/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: a.pdf\ntwist: __proto__')), /twist is one of/);

  const AI = OK.replace('file: a.pdf', 'file: pack-made-with-ai.zip\naiMade: Gemini\nmarksChecked: yes');
  assert.equal(parse(AI).aiMade, 'Gemini');
  assert.throws(() => parse(AI.replace('marksChecked: yes\n', '')), /needs marksChecked: yes/, 'not until every picture was looked at');
  assert.throws(() => parse(AI.replace('marksChecked: yes', 'marksChecked: no')), /marksChecked is yes/);
  assert.throws(() => parse(AI.replace('pack-made-with-ai.zip', 'pack.zip')), /says so in its name, like pack-made-with-ai\.zip/);
  assert.throws(() => parse(AI.replace('A paragraph.', 'Exclusive art, just for you.')), /never calls itself "exclusive"/);
  assert.throws(() => parse(AI.replace('deck: D', 'deck: Original art for your cover')), /"original art"/);
  assert.throws(() => parse(AI.replace('aiMade: Gemini', 'aiMade: <b>')), /AI tool/);
  assert.throws(() => parse(OK.replace('file: a.pdf', 'file: a.pdf\nmarksChecked: yes')), /goes with aiMade/);
  const prompt = OK.replace('kind: giveaway', 'kind: prompt').replace('file: a.pdf\n', '').replace('closes: 2026-12-24\n', '');
  assert.throws(() => parse(prompt.replace('button: Download', 'button: Go\naiMade: Gemini\nmarksChecked: yes')), /neither/, 'there is nothing to label');

  // the page shows them: the recipe under the hook, the label after the button
  const both = parse(AI.replace('aiMade: Gemini', 'aiMade: Gemini\ntwist: one-form\nreward: keepsake'));
  const c = { all: [both], dir: '/x', stamp: '' };
  const html = renderDrop(testConfig(), c, both, DAY);
  assert.match(html, /<p class="dr-recipe"><span>Twist: Only dialogue, or only one sentence<\/span><span>You get: A keepsake \(a theme, frame or ornaments\)<\/span><\/p>/);
  assert.match(html, /<p class="dr-ai">Made with AI \(Gemini\)\. Free to use on your cover drafts and promo posts\.<\/p>/);
  assert.ok(html.indexOf('class="dr-hook"') < html.indexOf('class="dr-recipe"') && html.indexOf('class="dr-btn"') < html.indexOf('class="dr-ai"'));
  const plain = renderDrop(testConfig(), { all: [parse(OK)], dir: '/x', stamp: '' }, parse(OK), DAY);
  assert.doesNotMatch(plain, /dr-recipe|dr-ai/, 'a drop without them shows neither');
});

test('drops content: gaps in the numbering, drops out of date order and missing files are problems', () => {
  const c = loadDropsContent(FIXTURE);
  const gap = { ...c, all: c.all.filter((d) => d.number !== 2) };
  assert.match(checkDropsContent(gap).join('\n'), /without gaps/);
  const order = { ...c, all: c.all.map((d) => (d.number === 3 ? { ...d, date: '2026-11-01' } : d)) };
  assert.match(checkDropsContent(order).join('\n'), /dated before drop 2/);
  const missing = { ...c, all: c.all.map((d) => (d.number === 2 ? { ...d, file: 'gone.pdf' } : d)) };
  assert.match(checkDropsContent(missing).join('\n'), /gone\.pdf is not in the drop's folder/);
});

async function fixtureServer(now: Date) {
  const app = express();
  app.use(dropsRoutes(testConfig(), { content: () => loadDropsContent(FIXTURE), now: () => now }));
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test('drops pages: the list pins an open giveaway; each drop is an article, its parts in order; downloads serve only while open', async () => {
  const s = await fixtureServer(DAY);
  try {
    const list = await fetch(`${s.base}/bodega`);
    assert.equal(list.status, 200);
    const html = await list.text();
    assert.match(html, /<a href="\/bodega" aria-current="page">The Bodega<\/a>/);
    assert.match(html, /href="\/site\/drops\.css"/);
    assert.match(html, /<figure class="dr-shop"><img src="\/site\/bodega-1440\.webp" srcset="\/site\/bodega-800\.webp 800w, \/site\/bodega-1440\.webp 1440w"[^>]* width="1440" height="960"[^>]* alt="A watercolour of a corner shop[^"]+" \/><\/figure>/);
    assert.ok(html.indexOf('<h1>Small surprises') < html.indexOf('class="dr-shop"') && html.indexOf('class="dr-shop"') < html.indexOf('class="dr-about"'), 'the picture sits between the heading and what the Bodega is');
    assert.ok(html.indexOf('id="dr-open"') < html.indexOf('id="dr-all"'), 'the open giveaway is pinned on top');
    assert.match(html, /Drop No\. 2 · 10 Dec 2026 · Giveaway · Open until 24 Dec/);
    assert.doesNotMatch(html, /Not Yet/, 'a future drop is not listed');
    assert.equal((await fetch(`${s.base}/bodega/`, { redirect: 'manual' })).status, 301);

    const g = await (await fetch(`${s.base}/bodega/2`)).text();
    const parts = ['class="dr-stamp"', '<h1>The Scene Card</h1>', 'class="dr-hook"', 'class="dr-pic"', 'class="dr-lede"', 'id="dr-b0">Six boxes', 'id="dr-t">Your turn', 'class="dr-steps"', 'class="dr-btn"', 'id="dr-a0">Craft note', 'class="dr-small"', 'class="dr-from"', 'class="dr-around"'];
    const at = parts.map((p) => g.indexOf(p));
    assert.ok(at.every((i) => i > 0), `every part is there: ${parts.filter((_, i) => at[i] < 0).join(', ')}`);
    assert.deepEqual([...at].sort((a, b) => a - b), at, 'the parts come in order');
    assert.match(g, /href="\/bodega\/2\/files\/scene-card\.txt" download>Download the card</);
    assert.match(g, /<aside class="dr-pull"><p>Every scene is a small story\.<\/p><\/aside>/);
    assert.match(g, /<a rel="prev" href="\/bodega\/1">/);
    assert.doesNotMatch(g, /rel="next"/, 'drop 3 is not out yet');

    const p = await (await fetch(`${s.base}/bodega/1`)).text();
    assert.match(p, /<a class="dr-btn" href="\/studio">Start it in Beuk<\/a>/);
    assert.match(p, /<strong>out<\/strong>/);
    assert.match(p, /<a rel="next" href="\/bodega\/2">/);

    const dl = await fetch(`${s.base}/bodega/2/files/scene-card.txt`);
    assert.equal(dl.status, 200);
    assert.match(dl.headers.get('content-disposition') ?? '', /attachment; filename="scene-card\.txt"/);
    assert.match(await dl.text(), /SCENE CARD/);
    const pic = await fetch(`${s.base}/bodega/2/files/card.png`);
    assert.equal(pic.status, 200);
    assert.equal(pic.headers.get('content-type'), 'image/png');
    for (const bad of ['drop.md', '..%2F001%2Fdrop.md', 'other.txt']) assert.equal((await fetch(`${s.base}/bodega/2/files/${bad}`)).status, 404, bad);
    for (const bad of ['3', '0', '01', '9', 'x']) assert.equal((await fetch(`${s.base}/bodega/${bad}`)).status, 404, bad);
  } finally {
    await s.close();
  }
  const late = await fixtureServer(new Date('2026-12-26T12:00:00Z'));
  try {
    const g = await (await fetch(`${late.base}/bodega/2`)).text();
    assert.match(g, /This giveaway closed on 24 Dec 2026\./);
    assert.doesNotMatch(g, /class="dr-btn"/);
    assert.equal((await fetch(`${late.base}/bodega/2/files/scene-card.txt`)).status, 410);
    assert.doesNotMatch(await (await fetch(`${late.base}/bodega`)).text(), /id="dr-open"/, 'nothing pinned once it closes');
  } finally {
    await late.close();
  }
});

test('drops in the app: the live list and drop answer, the School home shows no drop (V, 2026-12-16), the sitemap lists them', async () => {
  const s = await startTestServer(await createTestDb());
  try {
    const live = released(loadDropsContent());
    const list = await fetch(`${s.base}/bodega`);
    assert.equal(list.status, 200);
    const one = await fetch(`${s.base}/bodega/${live[0].number}`);
    assert.equal(one.status, 200);
    assert.match(await one.text(), new RegExp(`<h1>${live[0].title}</h1>`));
    const home = await (await fetch(`${s.base}/school`)).text();
    assert.doesNotMatch(home, /drop-box|New drop|See every drop/, 'drops stay at /bodega, off the School home');
    assert.doesNotMatch(home, new RegExp(`href="/bodega/${live[0].number}"`));
    assert.match(home, /<a href="\/bodega">The Bodega<\/a>/);
    const sitemap = await (await fetch(`${s.base}/sitemap.xml`)).text();
    assert.match(sitemap, /\/bodega</);
    assert.match(sitemap, new RegExp(`/bodega/${live[0].number}<`));
  } finally {
    await s.close();
  }
});

test('drops: the stylesheet exists, every School tab names The Bodega, and Caddy sends /bodega to the app', () => {
  const caddy = readFileSync(path.join(root, 'Caddyfile'), 'utf8');
  assert.ok(caddy.includes('\t@bodega path /bodega /bodega/*\n\thandle @bodega {\n\t\treverse_proxy app:3000\n\t}'));
  assert.ok(caddy.indexOf('handle @bodega {') < caddy.indexOf('# === STATIC CLIENT ==='), 'before the static mount');
  assert.match(readFileSync(path.join(root, 'client', 'site', 'drops.css'), 'utf8'), /\.dr-btn/);
  for (const [name, width, height] of [['bodega-1440.webp', 1440, 960], ['bodega-800.webp', 800, 533]] as const) {
    const pic = readFileSync(path.join(root, 'client', 'site', name));
    assert.equal(pic.subarray(0, 4).toString('latin1') + pic.subarray(8, 12).toString('latin1'), 'RIFFWEBP', `${name} is a WebP`);
    assert.ok(pic.length < 400_000, `${name} stays small for the web (${pic.length} bytes)`);
    const vp8 = pic.subarray(12, 16).toString('latin1');
    assert.equal(vp8, 'VP8 ', `${name} is a plain lossy WebP`);
    assert.deepEqual([pic.readUInt16LE(26) & 0x3fff, pic.readUInt16LE(28) & 0x3fff], [width, height], `${name} is ${width}×${height}`);
  }
  assert.match(readFileSync(path.join(root, 'src', 'school', 'render.ts'), 'utf8'), /href="\/bodega"/);
});

test('Housekeeping self-check: The Bodega content parses clean', async () => {
  const { SELF_CHECK_CASES, buildCheckContext } = await import('../src/housekeeping/registry.js');
  const ctx = buildCheckContext(await createTestDb(), testConfig());
  const detail = await SELF_CHECK_CASES.find((c) => c.id === 'drops.content.parses-clean')!.run!(ctx);
  const c = loadDropsContent();
  assert.match(String(detail), new RegExp(`^${c.all.length} drop\\(s\\), ${released(c).length} out`));
});
