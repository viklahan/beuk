import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkWeeklyContent, loadWeeklyContent, MONTHLY_PARTS, type Monthly } from '../src/weekly/content.js';
import { readingOrder } from '../src/weekly/render.js';
import { createTestDb, startTestServer } from './helpers.js';

/* Beuk Monthly (V, 2026-12-15): one sheet a month, bound in among the
   weeklies right after the month's last weekly. The weeklies keep their
   numbers; a monthly has none. */

const root = path.resolve(import.meta.dirname, '..');

async function getPage(base: string, p: string) {
  const res = await fetch(`${base}${p}`);
  return { status: res.status, html: await res.text() };
}

const between = (html: string, start: string, end: string) => {
  const i = html.indexOf(start);
  assert.ok(i >= 0, `${start} is on the page`);
  return html.slice(i, html.indexOf(end, i) + end.length);
};

/** Published monthlies and the edition each stands after: the last weekly whose week starts in its month. Pins, so a
    lost or moved one shows; a new monthly needs no line here, its place is worked out from the weeklies below. */
const PLACED = { '2026-08': 16, '2026-09': 20, '2026-11': 27 } as const;

test('monthly content: August, September and November parse clean, each placed after its month’s last weekly, the weeklies unnumbered by them', () => {
  const w = loadWeeklyContent('en');
  assert.deepEqual(checkWeeklyContent(w), []);
  const months = (w.monthlies ?? []).map((m) => m.month);
  for (const month of Object.keys(PLACED)) assert.ok(months.includes(month), `${month} is still on disk`);
  assert.deepEqual(months, [...months].sort(), 'in date order');
  for (const m of w.monthlies!) {
    const ofMonth = w.issues.filter((i) => i.week.startsWith(`${m.month}-`));
    const expected = ofMonth[ofMonth.length - 1].number;
    assert.equal(m.after, expected, `${m.month} stands after Edition ${expected}, the last weekly of its month`);
    const pin = PLACED[m.month as keyof typeof PLACED];
    if (pin) assert.equal(expected, pin, `Edition ${pin} is still the last weekly of ${m.month}`);
    assert.deepEqual(m.sections.map((s) => s.part), MONTHLY_PARTS);
    assert.ok(m.words >= 1200 && m.words <= 1800, `${m.month}: ${m.words} words, the brief asks 1,200–1,800`);
    assert.ok(m.weather && m.sources.length > 0, `${m.month}: a weather box with its source`);
  }
  // The weeklies are still numbered from 1 in order, every one of them in the reading order once.
  assert.deepEqual(w.issues.map((i) => i.number), Array.from({ length: w.issues.length }, (_x, k) => k + 1));
  const order = readingOrder(w).map((x) => (x.kind === 'issue' ? x.issue.number : x.monthly.month));
  assert.deepEqual(order.filter((x) => typeof x === 'number'), w.issues.map((i) => i.number));
  for (const [month, n] of Object.entries(PLACED)) assert.equal(order[order.indexOf(n) + 1], month, `${month} right after Edition ${n}`);
});

test('monthly content: a digest that skips a weekly, names one from another month, or a takeaway list that is not three, is a problem', () => {
  {
    const w = loadWeeklyContent('en');
    const base = w.monthlies!.find((m) => m.month === '2026-09')!;
    const digest = base.sections.find((s) => s.part === 'digest')!;
    const entries = digest.blocks.filter((b) => b.kind === 'entry');
    // Drop Edition 18, add Edition 16 (an August weekly), cut a takeaway.
    const broken: Monthly = {
      ...base,
      sections: base.sections.map((s) =>
        s.part === 'digest'
          ? { ...s, blocks: [...s.blocks.filter((b) => !(b.kind === 'entry' && b.edition === 18)), { ...entries[0], edition: 16 }] }
          : s.part === 'takeaways'
            ? { ...s, blocks: s.blocks.slice(0, 2) }
            : s,
      ),
    };
    const problems = checkWeeklyContent({ ...w, monthlies: [broken] });
    assert.ok(problems.includes('monthly 2026-09: the digest leaves out Edition 18'), problems.join('\n'));
    assert.ok(problems.includes('monthly 2026-09: the digest names Edition 16, which is not a weekly of its month'));
    assert.ok(problems.includes('monthly 2026-09: exactly three takeaways, one paragraph each'));
    const homeless = checkWeeklyContent({ ...w, monthlies: [{ ...base, month: '2025-01', after: null }] });
    assert.ok(homeless.includes('monthly 2025-01: no weekly is dated in its month, so it has nowhere to stand'));
  }
});

test('monthly pages: each opens with its masthead, digest links into its own weeklies, three takeaways and the imprint; the stand and shelf bind it after its month’s last weekly', async () => {
  const w = loadWeeklyContent('en');
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    for (const m of w.monthlies!) {
      const page = await getPage(s.base, `/school/weekly/monthly/${m.month}`);
      assert.equal(page.status, 200, m.month);
      const label = new Date(`${m.month}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      assert.match(page.html, new RegExp(`<title>Beuk Monthly — ${label}`));
      assert.match(page.html, /<h1>Beuk Monthly<\/h1>/);
      assert.match(page.html, /<a href="\/school\/weekly" aria-current="page">Beuk Weekly<\/a>/);
      for (const line of ['Printed and published by Beuk', 'Free every month', 'Printed on recycled electrons']) assert.ok(page.html.includes(`<span>${line}</span>`), `${m.month}: ${line}`);
      assert.ok(!/draft/i.test(between(page.html, '<header class="mast', '<h2 class="banner">')), `${m.month}: no draft marking on the masthead or dateline`);
      const takeaways = between(page.html, '<section class="takeaway"', '</section>');
      assert.equal(takeaways.split('<li>').length - 1, 3, `${m.month}: three takeaways`);
      const ofMonth = w.issues.filter((i) => i.week.startsWith(`${m.month}-`));
      for (const i of ofMonth) assert.ok(page.html.includes(`href="/school/weekly/${i.number}"`), `${m.month}: the digest links Edition ${i.number}`);
      assert.ok(page.html.includes(`<li class="monthly current"><a href="/school/weekly/monthly/${m.month}" aria-current="page">`), `${m.month}: marked on its own shelf`);
      assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(page.html));
    }
    assert.equal((await getPage(s.base, '/school/weekly/monthly/2026-04')).status, 404, 'no monthly from before the paper began');
    assert.equal((await getPage(s.base, '/school/weekly/monthly/august')).status, 404);

    // The stand: a monthly tile straight after its weekly's tile (newest first, so just before it).
    const stand = between((await getPage(s.base, '/school/weekly')).html, '<ol class="stand"', '</ol>');
    const tiles = [...stand.matchAll(/<li class="(tile[^"]*|mtile)">\s*<a href="\/school\/weekly\/([^"]+)">/g)].map((x) => x[2]);
    for (const [month, n] of Object.entries(PLACED)) assert.equal(tiles[tiles.indexOf(String(n)) - 1], `monthly/${month}`, `${month} on the stand after Edition ${n}`);
    assert.equal(tiles.filter((t) => /^\d+$/.test(t)).length, w.issues.length, 'every weekly keeps its tile');

    // The shelf on a weekly page, newest first like the stand: the monthly just above its weekly.
    const shelf = between((await getPage(s.base, `/school/weekly/${w.latest!.number}`)).html, '<section class="issues"', '</section>');
    const rows = [...shelf.matchAll(/<a href="\/school\/weekly\/([^"]+)">/g)].map((x) => x[1]);
    for (const [month, n] of Object.entries(PLACED)) assert.equal(rows[rows.indexOf(String(n)) - 1], `monthly/${month}`, `${month} on the shelf after Edition ${n}`);

    const sitemap = await getPage(s.base, '/sitemap.xml');
    for (const month of Object.keys(PLACED)) assert.ok(sitemap.html.includes(`/school/weekly/monthly/${month}</loc>`), `sitemap lists ${month}`);
  } finally {
    await s.close();
  }
});
