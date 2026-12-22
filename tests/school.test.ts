import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { readZip } from '../src/housekeeping/packages.js';
import { checkSchoolContent, loadSchoolContent, parseLesson, parseSections, parseShots } from '../src/school/content.js';
import { Client, createTestDb, registerUser, startTestServer } from './helpers.js';

/* Beuk School (V, 2026-10-28): free, at /school, English first, media from
   the box, AI narration, progress for signed-in writers only. */

const root = path.resolve(import.meta.dirname, '..');

async function getPage(base: string, p: string, redirect: RequestRedirect = 'follow') {
  const res = await fetch(`${base}${p}`, { redirect });
  return { status: res.status, html: await res.text(), headers: res.headers };
}

test('school content: Maiden Voyage parses clean, 12 lessons in order, every step narrated and recordable', () => {
  const c = loadSchoolContent('en');
  assert.deepEqual(checkSchoolContent(c), []);
  const mv = c.courseBySlug.get('maiden-voyage');
  assert.ok(mv, 'the first course is there');
  assert.equal(mv.lessons.length, 12);
  assert.deepEqual(mv.lessons.map((l) => l.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(mv.stages, ['idea', 'draft', 'ship']);
  for (const l of mv.lessons) {
    assert.ok(l.title && l.blurb && l.lede.length, `${l.slug} has a title, blurb and lede`);
    for (const [i, s] of l.steps.entries()) {
      assert.ok(s.say.length > 10, `${l.slug} step ${i + 1} is narrated`);
      assert.ok(s.shots.some((cmd) => cmd.verb !== 'wait' && cmd.verb !== 'key'), `${l.slug} step ${i + 1} shows something in the studio`);
    }
    assert.equal(l.script[0].id, 'intro');
    assert.equal(l.script.length, 1 + l.steps.length + (l.takeaway ? 1 : 0));
  }
  assert.equal(mv.lessons[0].setup, 'empty', 'lesson 1 starts on an empty desk');
  // One folder per language; only English this pass.
  assert.deepEqual(readdirSync(path.join(root, 'content', 'school')), ['en']);
});

test('school content: a lesson without narration, or with an unknown studio command, is refused', () => {
  const ok = '---\ntitle: T\nblurb: B\n---\nLede.\n\n## Steps\n1. Do it.\n   say: Do it now, please.\n   do: click "Export"\n';
  assert.equal(parseLesson(ok, '/x/01-t.md', 'c').steps.length, 1);
  assert.throws(() => parseLesson(ok.replace(/   say:.*\n/, ''), '/x/01-t.md', 'c'), /has no say:/);
  assert.throws(() => parseLesson(ok.replace('click "Export"', 'drag "Export"'), '/x/01-t.md', 'c'), /unknown do: command/);
  assert.throws(() => parseLesson(ok, '/x/t.md', 'c'), /NN-slug\.md/);
  assert.deepEqual(parseShots('click "A b"; wait 1.5; key Escape; show "C"', 'f'), [
    { verb: 'click', arg: 'A b' },
    { verb: 'wait', arg: '1.5' },
    { verb: 'key', arg: 'Escape' },
    { verb: 'show', arg: 'C' },
  ]);
  assert.throws(() => parseShots('click Export', 'f'), /quoted text/);
});

test('school pages: home, course and lesson render in the site shell; Read works with no media; unknown paths 404', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const home = await getPage(s.base, '/school');
    assert.equal(home.status, 200);
    assert.match(home.html, /<a class="nl" href="\/school" aria-current="page">School<\/a>/);
    assert.match(home.html, /href="\/site\/site\.css"/);
    assert.match(home.html, /Maiden Voyage/);
    assert.match(home.html, /12 lessons/);
    assert.match(home.html, /Everything here is free/);
    assert.ok(!/fonts\.googleapis|fonts\.gstatic/.test(home.html), 'self-hosted fonts only');
    assert.equal((await getPage(s.base, '/school/', 'manual')).status, 301);

    const course = await getPage(s.base, '/school/maiden-voyage');
    assert.equal(course.status, 200);
    assert.equal((course.html.match(/class="ls"/g) ?? []).length, 12);
    assert.match(course.html, /href="\/school\/maiden-voyage\/bring-your-book-in"/);

    const lesson = await getPage(s.base, '/school/maiden-voyage/pass-inspection');
    assert.equal(lesson.status, 200);
    assert.match(lesson.html, /Lesson 11 of 12/);
    assert.match(lesson.html, /data-mode="read"/);
    assert.ok(!/data-mode="watch"|data-mode="listen"|<video|<audio/.test(lesson.html), 'no media folder → Read only, nothing invented');
    assert.match(lesson.html, /href="\/help\/check-your-book"/);
    assert.match(lesson.html, /href="\/studio" target="_blank"/);

    assert.equal((await getPage(s.base, '/school/no-such-course')).status, 404);
    assert.equal((await getPage(s.base, '/school/maiden-voyage/no-such-lesson')).status, 404);
  } finally {
    await s.close();
  }
});

test('school course page: a lesson with no recorded screenshot shows its numbered tablet, never a broken image', async () => {
  // V 2026-12-02: "make sure the chapters for school media is not empty boxes" (all 48 lesson thumbnails on prod were)
  const dir = path.join(root, 'client', 'site', 'school', 'lessons');
  const have = new Set(readdirSync(dir));
  const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const course = await getPage(s.base, '/school/maiden-voyage');
    const thumbs = [...course.html.matchAll(/<span class="tn">(?:<img src="([^"]+)"[^>]*\/>)?<\/span>/g)].map((m) => m[1] ?? null);
    assert.equal(thumbs.length, 12);
    thumbs.forEach((src, i) => {
      const want = have.has(roman[i] + '.webp') ? `/site/school/lessons/${roman[i]}.webp` : null;
      // with no media in the test box, every thumbnail is the lesson's tablet if it is made, else the empty box
      assert.equal(src, want, `lesson ${i + 1}`);
    });
    // every tablet the page names is a file that is there (never a broken image)
    for (const src of thumbs.filter((x): x is string => !!x)) assert.ok(existsSync(path.join(root, 'client', src)), src);
    assert.ok(thumbs.filter(Boolean).length >= 11, 'II to XII are made');
  } finally {
    await s.close();
  }
});

test('school home: Courses shows courses only; Beuk Weekly is its own tab and nothing of it stands among the courses', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const html = (await getPage(s.base, '/school')).html;
    assert.match(html, /<a href="\/school" aria-current="page">Courses<\/a>/);
    assert.match(html, /<a href="\/school\/weekly">Beuk Weekly<\/a>/, 'the paper is one tab away');
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    assert.ok(main.includes('class="shelf" aria-label="Courses"'), 'the courses are there');
    assert.ok(!main.includes('/school/weekly'), 'no link to the Weekly among the courses');
    assert.ok(!/weekly-band|weekly-stand/.test(html), 'no band and no stand');
  } finally {
    await s.close();
  }
});

test('school media: a manifest turns on Watch and Listen with the files from /school/media; a missing file turns its view off', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const dir = path.join(s.config.schoolMediaDir, 'en', 'maiden-voyage', 'make-a-cover');
    mkdirSync(dir, { recursive: true });
    for (const f of ['video.mp4', 'audio.mp3', 'step-1.jpg']) writeFileSync(path.join(dir, f), 'x');
    const manifest = {
      video: { file: 'video.mp4', seconds: 75.4 },
      audio: { file: 'audio.mp3', seconds: 75.4 },
      shots: ['step-1.jpg', 'step-2.jpg'],
      cues: { intro: 0, 'step-1': 9.5 },
      voice: 'Kokoro-82M, af_heart',
      recordedAt: '2026-10-28T20:00:00.000Z',
      studioBuild: '0.1.0',
    };
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    let html = (await getPage(s.base, '/school/maiden-voyage/make-a-cover')).html;
    assert.match(html, /<video[^>]+src="\/school\/media\/en\/maiden-voyage\/make-a-cover\/video\.mp4"/);
    assert.match(html, /<audio[^>]+src="\/school\/media\/en\/maiden-voyage\/make-a-cover\/audio\.mp3"/);
    assert.match(html, /Watch · 1:15/);
    assert.match(html, /data-seek="9\.5"/);
    assert.match(html, /Narrated by an AI voice \(Kokoro-82M, af_heart\)/);
    assert.match(html, /step-1\.jpg/);
    assert.ok(!html.includes('step-2.jpg'), 'a screenshot that is not on disk is not shown');
    // The course page uses the measured length.
    assert.match((await getPage(s.base, '/school/maiden-voyage')).html, /1:15/);

    // The manifest names a video that is not there: Watch disappears, Listen stays.
    writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...manifest, video: { file: 'gone.mp4', seconds: 10 } }));
    html = (await getPage(s.base, '/school/maiden-voyage/make-a-cover')).html;
    assert.ok(!html.includes('<video'), 'no video when its file is missing');
    assert.match(html, /<audio/);
  } finally {
    await s.close();
  }
});

test('school progress: anonymous visitors get nothing kept; a signed-in writer marks lessons done and undone', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const anon = new Client(s.base);
    assert.equal((await anon.get('/api/school/progress')).status, 401);
    assert.equal((await anon.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'make-a-cover', done: true })).status, 401);
    assert.equal(Number((await db.query<{ n: number }>('select count(*)::int as n from school_progress')).rows[0].n), 0);

    const c = new Client(s.base);
    await registerUser(c, 'learner@example.com');
    assert.deepEqual((await c.get('/api/school/progress')).body, { done: [] });
    const r = await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'make-a-cover', done: true });
    assert.equal(r.status, 200);
    const done = r.body.done as { course: string; lesson: string; completedAt: string }[];
    assert.equal(done.length, 1);
    assert.equal(done[0].lesson, 'make-a-cover');
    assert.match(done[0].completedAt, /^\d{4}-\d{2}-\d{2}T/);
    // Marking it again is harmless.
    assert.equal(((await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'make-a-cover', done: true })).body.done as unknown[]).length, 1);
    assert.equal((await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'nope', done: true })).status, 404);
    assert.equal((await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'make-a-cover' })).status, 400);

    // Another writer sees only their own.
    const other = new Client(s.base);
    await registerUser(other, 'other@example.com');
    assert.deepEqual((await other.get('/api/school/progress')).body, { done: [] });

    assert.deepEqual((await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'make-a-cover', done: false })).body, { done: [] });
  } finally {
    await s.close();
  }
});

test('school progress belongs to the account: in "Download all my data" and gone with "Delete my account"', async () => {
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const c = new Client(s.base);
    await registerUser(c, 'leaving@example.com');
    await c.post('/api/school/progress', { course: 'maiden-voyage', lesson: 'read-it-back', done: true });
    const zip = await c.download('/api/account/export');
    assert.equal(zip.status, 200);
    const entry = readZip(zip.bytes).find((e) => e.name === 'school.json');
    assert.ok(entry, 'school.json is in the export');
    const school = JSON.parse(entry.data.toString('utf8')) as { lessonsDone: { lesson: string }[] };
    assert.deepEqual(school.lessonsDone.map((l) => l.lesson), ['read-it-back']);

    const del = await c.post('/api/account/delete', { currentPassword: 'correct horse battery', confirmPhrase: 'delete my account' });
    assert.equal(del.status, 200);
    assert.equal((del.body.removed as Record<string, number>).school_progress, 1);
    assert.equal(Number((await db.query<{ n: number }>('select count(*)::int as n from school_progress')).rows[0].n), 0);
  } finally {
    await s.close();
  }
});

test('the site links School: every site page nav and footer, the sitemap lists every lesson, Caddy routes media before pages', async () => {
  const pages = ['index.html', 'features.html', 'ramp.html', 'agora.html', ...readdirSync(path.join(root, 'client', 'site', 'compare')).map((f) => `compare/${f}`)];
  for (const p of pages) {
    const html = readFileSync(path.join(root, 'client', 'site', p), 'utf8');
    assert.match(html, /<a class="nl" href="\/school">School<\/a>/, `${p} nav links School`);
    assert.match(html, /<a href="\/school">School<\/a>/, `${p} footer links School`);
  }
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const xml = await (await fetch(`${s.base}/sitemap.xml`)).text();
    assert.match(xml, /<loc>http:\/\/127\.0\.0\.1\/school<\/loc>/);
    assert.match(xml, /\/school\/maiden-voyage\/the-print-edition<\/loc>/);
    assert.equal((xml.match(/\/school\/maiden-voyage\//g) ?? []).length, 12);
  } finally {
    await s.close();
  }
  const caddy = readFileSync(path.join(root, 'Caddyfile'), 'utf8');
  assert.ok(caddy.indexOf('handle /school/media/*') >= 0 && caddy.indexOf('handle /school/media/*') < caddy.indexOf('handle /school* {'));
  assert.match(caddy, /root \* \/srv\/school-media/);
});

test('Housekeeping self-checks: School content parses clean, the progress table is sound, media is counted honestly', async () => {
  const { SELF_CHECK_CASES, buildCheckContext, NotConfigured } = await import('../src/housekeeping/registry.js');
  const { testConfig } = await import('./helpers.js');
  const db = await createTestDb();
  const config = testConfig();
  const ctx = buildCheckContext(db, config);
  const run = (id: string) => SELF_CHECK_CASES.find((c) => c.id === id)!.run!(ctx);
  // Counted from the content itself, so a new course never breaks this test.
  const content = loadSchoolContent('en');
  const total = content.courses.reduce((n, c) => n + c.lessons.length, 0);
  assert.ok((await run('school.content.parses-clean')).includes(`${content.courses.length} course(s), ${total} lesson(s)`));
  assert.match(await run('school.schema.progress-table'), /0 lesson\(s\) marked done/);
  // No media on this server: reported as not configured, never as a pass.
  await assert.rejects(run('school.media.manifests-whole'), (e: unknown) => e instanceof NotConfigured);
  const dir = path.join(config.schoolMediaDir, 'en', 'maiden-voyage', 'make-a-cover');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'video.mp4'), 'x');
  writeFileSync(path.join(dir, 'step-1.jpg'), 'x');
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ video: { file: 'video.mp4', seconds: 60 }, shots: ['step-1.jpg'] }));
  assert.ok((await run('school.media.manifests-whole')).includes(`1 of ${total} lessons have video, 0 have audio, 1 have step pictures`));
  // A manifest naming a screenshot that is not there fails the check.
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ video: { file: 'video.mp4', seconds: 60 }, shots: ['step-1.jpg', 'step-2.jpg'] }));
  await new Promise((r) => setTimeout(r, 20));
  await assert.rejects(run('school.media.manifests-whole'), /screenshot named in the manifest is missing/);
  // Step pictures with no video or audio are fine; a manifest with nothing to show is not.
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ shots: ['step-1.jpg'] }));
  await new Promise((r) => setTimeout(r, 20));
  assert.ok((await run('school.media.manifests-whole')).includes(`0 of ${total} lessons have video, 0 have audio, 1 have step pictures`));
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ shots: [] }));
  await new Promise((r) => setTimeout(r, 20));
  await assert.rejects(run('school.media.manifests-whole'), /names no video, audio or picture/);
});

test('a course cover, when set, is a real file under client/ and leads the course card', async () => {
  const c = loadSchoolContent('en');
  for (const course of c.courses) {
    if (!course.cover) continue;
    assert.ok(existsSync(path.join(root, 'client', course.cover)), `${course.slug} cover ${course.cover} exists`);
  }
  assert.equal(c.courseBySlug.get('maiden-voyage')?.cover, '/site/school/maiden-voyage.webp');
  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const { html } = await getPage(s.base, '/school');
    assert.match(html, /<a class="cc" href="\/school\/maiden-voyage"[^>]*>\s*<span class="thumb cover"><img src="\/site\/school\/maiden-voyage\.webp" alt="" loading="lazy" \/><span class="t">Maiden Voyage<\/span><\/span>/);
    // Sectioned: the course sits in its band, with its level and counts.
    assert.match(html, /<section class="band" aria-labelledby="sec-1">\s*<div class="band-h">\s*<h2 id="sec-1">Start here<\/h2>\s*<p>The whole studio, end to end, on one book\.<\/p>/);
    assert.match(html, /<span class="lv" title="Level: Novice"><span class="bars" aria-hidden="true"><i class="on"><\/i><i><\/i><i><\/i><\/span>Novice<\/span><span class="n">12 lessons<\/span>/);
    assert.match(html, /<h2 id="sec-2">From the Studio<\/h2>[\s\S]*?href="\/school\/chapter-content"/, 'the second band holds the two-minute tours');
    assert.match(html, /<h2 id="sec-3">While you write<\/h2>[\s\S]*?href="\/school\/the-working-draft"/, 'the third band holds The working draft');
    assert.match(html, /<h2 id="sec-4">Make it print<\/h2>[\s\S]*?href="\/school\/print-properly"/, 'the fourth band holds Print, properly');
    assert.match(html, /<h2 id="sec-7">Books in company<\/h2>[\s\S]*?href="\/school\/beta-readers"/, 'the last band holds Beta readers');
  } finally {
    await s.close();
  }
});


test('sections.md: names in order, each with a blurb; a course must name a listed section', () => {
  assert.deepEqual(parseSections('## Start here\nOne line.\n\n## Make it print\nPages and\nfiles.\n', 'x.md'), [
    { name: 'Start here', blurb: 'One line.' },
    { name: 'Make it print', blurb: 'Pages and files.' },
  ]);
  assert.throws(() => parseSections('## A\n', 'x.md'), /needs a one-line blurb/);
  assert.throws(() => parseSections('## A\nx\n## A\ny\n', 'x.md'), /listed twice/);
  assert.throws(() => parseSections('stray\n## A\nx\n', 'x.md'), /before the first/);
  assert.deepEqual(parseSections('<!-- a\nnote -->\n## A\nx\n', 'x.md'), [{ name: 'A', blurb: 'x' }]);
  const c = loadSchoolContent('en');
  assert.deepEqual(c.sections.map((s) => s.name), ['Start here', 'From the Studio', 'While you write', 'Make it print', 'Export and more', 'Narration', 'Books in company']);
  const pp = c.courseBySlug.get('print-properly');
  assert.ok(pp);
  assert.equal(pp.lessons.length, 6);
  assert.equal(pp.level, 'beginner');
  for (const l of pp.lessons) {
    assert.equal(l.guide, 'print-interiors');
    for (const [i, st] of l.steps.entries()) {
      assert.ok(st.say.length > 10, `${l.slug} step ${i + 1} is narrated`);
      assert.ok(st.shots.some((cmd) => cmd.verb === 'show' || cmd.verb === 'click'), `${l.slug} step ${i + 1} points at something`);
    }
  }
  assert.equal(c.courseBySlug.get('maiden-voyage')?.level, 'novice');
});

test('The working draft: eight lessons in the While you write band, each step narrated and pointing at the studio', () => {
  const c = loadSchoolContent('en');
  assert.deepEqual(checkSchoolContent(c), []);
  const wd = c.courseBySlug.get('the-working-draft');
  assert.ok(wd, 'the course is there');
  assert.equal(wd.section, 'While you write');
  assert.equal(wd.level, 'beginner');
  assert.deepEqual(wd.stages, ['idea', 'draft']);
  assert.equal(wd.setup, 'sample', 'every lesson follows the sample, which carries the notes, threads and earlier draft it points at');
  assert.deepEqual(wd.lessons.map((l) => l.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  const help = new Set(['move-split-merge', 'saving']);
  for (const l of wd.lessons) {
    assert.ok(l.title && l.blurb && l.lede.length && l.takeaway, `${l.slug} has a title, blurb, lede and takeaway`);
    if (l.guide) assert.ok(help.has(l.guide), `${l.slug} links a guide that covers it`);
    for (const [i, st] of l.steps.entries()) {
      assert.ok(st.say.length > 10, `${l.slug} step ${i + 1} is narrated`);
      assert.ok(st.shots.some((cmd) => cmd.verb === 'show' || cmd.verb === 'click' || cmd.verb === 'tab'), `${l.slug} step ${i + 1} points at something`);
    }
  }
});

test('school content: ## Sources lists a lesson\'s pages and a closing line; shown, never spoken', () => {
  const base = '---\ntitle: T\nblurb: B\n---\nLede.\n\n## Steps\n1. Do it.\n   say: Do it now, please.\n\n## Takeaway\nIn short.\n';
  const l = parseLesson(`${base}\n## Sources\n- KDP: [Pricing](https://kdp.amazon.com/en_US/help/topic/G1)\n- [Two](https://example.com/2)\n\nChecked on 3 December 2026.\n`, '/x/01-t.md', 'c');
  assert.ok(l.sources);
  assert.deepEqual(l.sources.items.map((s) => s.text), ['KDP: Pricing', 'Two']);
  assert.equal(l.sources.items[0].html, 'KDP: <a href="https://kdp.amazon.com/en_US/help/topic/G1">Pricing</a>');
  assert.deepEqual(l.sources.note.map((p) => p.text), ['Checked on 3 December 2026.']);
  assert.equal(l.takeaway?.text, 'In short.', 'the takeaway ends where ## Sources begins');
  assert.ok(!l.script.some((s) => /kdp\.amazon|Pricing|Checked on/.test(s.text)), 'sources are not narrated');
  assert.equal(parseLesson(base, '/x/01-t.md', 'c').sources, null, 'a lesson without ## Sources has none');
  assert.throws(() => parseLesson(`${base}\n## Sources\nChecked on 3 December.\n`, '/x/01-t.md', 'c'), /at least one/);
  assert.throws(() => parseLesson(`${base}\n## Sources\n- [A](https://a.example)\nChecked.\n- [B](https://b.example)\n`, '/x/01-t.md', 'c'), /sources first/);
  assert.throws(() => parseLesson(`${base}\n## Further reading\n- [A](https://a.example)\n`, '/x/01-t.md', 'c'), /unknown section/);
});

test('Live on Kindle: eight lessons in Make it print; every lesson names the KDP pages it rests on; only the file lesson is in the studio', async () => {
  const c = loadSchoolContent('en');
  assert.deepEqual(checkSchoolContent(c), []);
  const k = c.courseBySlug.get('live-on-kindle');
  assert.ok(k, 'the course is there');
  assert.equal(k.section, 'Make it print');
  assert.equal(k.level, 'beginner');
  assert.deepEqual(k.stages, ['ship']);
  assert.deepEqual(k.lessons.map((l) => l.slug), [
    'make-the-kindle-file', 'title-series-and-author', 'the-description', 'keywords-and-categories',
    'cover-and-drm', 'price-and-royalty', 'kdp-select-or-not', 'pre-order-and-publish',
  ]);
  const inStudio = (l: (typeof k.lessons)[number]) => l.steps.filter((s) => s.shots.some((cmd) => cmd.verb === 'show' || cmd.verb === 'click' || cmd.verb === 'tab')).length;
  for (const l of k.lessons) {
    assert.ok(l.title && l.blurb && l.lede.length && l.takeaway, `${l.slug} has a title, blurb, lede and takeaway`);
    for (const [i, st] of l.steps.entries()) assert.ok(st.say.length > 10, `${l.slug} step ${i + 1} is narrated`);
    assert.ok(l.sources && l.sources.items.length >= 2, `${l.slug} names its sources`);
    for (const s of l.sources.items) assert.match(s.html, /<a href="https:\/\/kdp\.amazon\.com\/[^"]+">/, `${l.slug}: every source is a KDP help page`);
    assert.match(l.sources.note.map((p) => p.text).join(' '), /^Checked against KDP's help pages on \d{1,2} [A-Z][a-z]+ 20\d\d\./, `${l.slug} says when it was checked`);
  }
  // Lesson 1 is Beuk's own export screen; the rest happen on KDP's site, so they point at nothing in the studio and
  // the recorder leaves them Read only rather than narrate them over an idle studio.
  assert.equal(k.lessons[0].guide, 'platform-presets');
  assert.equal(inStudio(k.lessons[0]), 3);
  for (const l of k.lessons.slice(1)) assert.equal(inStudio(l), 0, `${l.slug} has no studio command`);

  const db = await createTestDb();
  const s = await startTestServer(db);
  try {
    const page = await getPage(s.base, '/school/live-on-kindle/price-and-royalty');
    assert.equal(page.status, 200);
    assert.match(page.html, /<div class="l-sources">\s*<h2 class="kicker">Sources<\/h2>/);
    assert.match(page.html, /<li>KDP: <a href="https:\/\/kdp\.amazon\.com\/en_US\/help\/topic\/G200644210">eBook Royalties<\/a><\/li>/);
    assert.match(page.html, /Checked against KDP's help pages on/);
    assert.ok(page.html.indexOf('class="pull"') < page.html.indexOf('class="l-sources"'), 'the sources sit under the takeaway');
    const plain = await getPage(s.base, '/school/maiden-voyage/pass-inspection');
    assert.ok(!plain.html.includes('l-sources'), 'a lesson without ## Sources shows no empty box');
    const course = await getPage(s.base, '/school/live-on-kindle');
    assert.equal((course.html.match(/class="ls"/g) ?? []).length, 8);
  } finally {
    await s.close();
  }
});
