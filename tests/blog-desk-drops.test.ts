import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkDropsContent, loadDropsContent, parseDrop } from '../src/drops/content.js';
import { startDesk } from '../tools/blog/desk/desk.js';
import { blankDrop, checkDropDraft, dropContentChecks, dropText, editPublishedDrop, isDropEdit, listDropDrafts, readFields, removeDrop, unpublishProblem, writeDrop } from '../tools/blog/desk/drops.js';

/* Bodega drops in the blog desk (V, 2026-12-15): one desk, a type picker at the top, and a drop's own form,
   preview, checks and pull request. A drop is written in the format the Bodega reads (src/drops/content.ts). */

const ROOT = path.resolve(import.meta.dirname, '..');
const BLOG = path.join(ROOT, 'content', 'blog', 'en');
const DROPS = path.join(ROOT, 'content', 'drops', 'en');

/** A repo-like folder: content/blog/en with one real post, content/drops/en with the real drop 1. */
function sampleRepo(): { repo: string; blog: string; drops: string } {
  const repo = mkdtempSync(path.join(tmpdir(), 'desk-drops-'));
  const blog = path.join(repo, 'content', 'blog', 'en');
  const drops = path.join(repo, 'content', 'drops', 'en');
  mkdirSync(blog, { recursive: true });
  mkdirSync(drops, { recursive: true });
  cpSync(path.join(BLOG, '2026-12-06-the-most-overused-book-fonts'), path.join(blog, '2026-12-06-the-most-overused-book-fonts'), { recursive: true });
  cpSync(path.join(DROPS, '001'), path.join(drops, '001'), { recursive: true });
  return { repo, blog, drops };
}
const form = (o: Record<string, string>) => ({ method: 'POST', redirect: 'manual' as const, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
const tokenOf = (html: string) => html.match(/name="token" value="([0-9a-f]+)"/)![1];

/** The edit form's fields, filled, as the browser sends them (multipart, with files). */
function dropForm(token: string, o: Record<string, string | string[]>, files: Record<string, [string, string]> = {}): FormData {
  const fd = new FormData();
  fd.set('token', token);
  for (const [k, v] of Object.entries(o)) for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  for (const [k, [name, body]] of Object.entries(files)) fd.set(k, new Blob([body]), name);
  return fd;
}
const GIVEAWAY = {
  kind: 'giveaway', title: 'The Revision Checklist', what: 'A free download: a one-page checklist for revising a chapter.', deck: 'A one-page list for the second draft.', date: '2026-12-20', closes: '2026-12-31',
  button: 'Download it', small: 'Yours to use for your own books.', pictureAlt: 'A checklist on a desk.',
  lede: 'Tomasz had read his chapter nine times and still could not say what was wrong with it.',
  sections: '## Twelve questions\n\nThe list asks of a chapter what an editor would.',
  turn: 'Twelve questions to ask of every chapter before you send it out.', step: ['Download the list.', 'Print it, or keep it beside the chapter.', ''], after: '',
};

test('blog desk drops: drop.md comes back field for field through the desk, for the real drop 1 (format)', () => {
  const text = readFileSync(path.join(DROPS, '001', 'drop.md'), 'utf8');
  const f = readFields(text);
  assert.equal(f.kind, 'prompt');
  assert.equal(f.title, 'The Lost-Property Office');
  assert.equal(f.steps.length, 5);
  assert.match(f.what, /^A writing prompt\./);
  assert.match(f.lede, /^At ten to six/, 'the scene, before any heading');
  assert.deepEqual([...f.sections.matchAll(/^## (.+)$/gm)].map((m) => m[1]), ['What a lost thing already knows', 'A clock on the shelf', 'Two doors into the same scene']);
  assert.match(f.turn, /^Shelf C goes tomorrow\./);
  assert.doesNotMatch(f.turn, /^1\./m, 'the steps are their own boxes');
  assert.equal(f.after, '');
  const again = dropText(1, f);
  assert.equal(again, text, 'written back byte for byte');
  // the same drop, as the Bodega reads it: every field and block the same
  const a = parseDrop(text, 'a', path.join(DROPS, '001'));
  const b = parseDrop(again, 'b', path.join(DROPS, '001'));
  assert.deepEqual({ ...b, source: '' }, { ...a, source: '' });
  assert.deepEqual(readFields(again), f, 'and back again, unchanged');
});

test('blog desk drops: a blank drop names what is missing, and drafts stay out of git and the image', () => {
  assert.equal(blankDrop('giveaway', '2026-12-20').button, 'Download it');
  assert.equal(blankDrop('prompt', '2026-12-20').button, 'Start it in Beuk');
  assert.ok(readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).includes('content/drops/en/_draft-*/'));
  assert.ok(readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split(/\r?\n/).includes('content/drops/en/_draft-*'));
});

test('blog desk drops: the type picker, a new drop, its form, its files and its preview', async () => {
  const { repo, blog, drops } = sampleRepo();
  const desk = await startDesk({ root: blog, port: 0 });
  try {
    // one desk, two kinds: the switch on both lists, the picker on New
    const home = await (await fetch(`${desk.base}/`)).text();
    assert.match(home, /<a class="btn" href="\/new">New article<\/a>/, 'the blog list is as it was');
    assert.match(home, /href="\/drops"[^>]*>Bodega drops</);
    const list = await (await fetch(`${desk.base}/drops`)).text();
    assert.match(list, /The Lost-Property Office/);
    assert.match(list, /href="\/new\?type=drop"/);
    const newPage = await (await fetch(`${desk.base}/new?type=drop`)).text();
    assert.match(newPage, /<input type="radio" name="type" value="blog" id="type-blog" \/>/);
    assert.match(newPage, /<input type="radio" name="type" value="drop" id="type-drop" checked \/>/);
    assert.match(newPage, /class="for-blog"/);
    assert.match(newPage, /class="for-drop"/);
    const token = tokenOf(newPage);

    // a form from anywhere else is refused, and makes nothing
    const forged = await fetch(`${desk.base}/new`, form({ type: 'drop', kind: 'giveaway', dropDate: '2026-12-20', token: 'nope' }));
    assert.equal(forged.status, 403);
    assert.ok(!readdirSync(drops).some((f) => f.startsWith('_draft')));

    // a new drop: the next number, in its own draft folder the Bodega never reads
    const made = await fetch(`${desk.base}/new`, form({ type: 'drop', kind: 'giveaway', date: '2026-12-20', token }));
    assert.equal(made.status, 303);
    assert.equal(made.headers.get('location'), '/drops/edit/2');
    assert.ok(existsSync(path.join(drops, '_draft-002', 'drop.md')));
    assert.equal(loadDropsContent(drops).all.length, 1, 'the Bodega still holds drop 1 alone');

    // the form shows what the draft still needs
    const empty = await (await fetch(`${desk.base}/drops/edit/2`)).text();
    assert.match(empty, /class="drop-checks bad"/);
    // the checks and a live look at the drop sit beside the form; the kind is a pair of tiles
    assert.match(empty, /<aside class="drop-side"[^>]*>\s*<div class="drop-checks bad"|<aside class="drop-side"[\s\S]*class="drop-checks bad"[\s\S]*<iframe src="\/drops\/draft\/2"/);
    assert.match(empty, /<input type="radio" name="kind" value="giveaway" id="kind-giveaway" checked \/>/);
    assert.match(empty, /class="drop-pic none"/);

    // a save from another origin is refused
    const offsite = await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', headers: { origin: 'http://evil.example' }, body: dropForm(token, GIVEAWAY) });
    assert.equal(offsite.status, 403);

    // a giveaway with its download: drop.md written in the Bodega's format, the file beside it, the checks clear
    const saved = await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, GIVEAWAY, { file: ['Revision Checklist.PDF', '%PDF-1.4 a list'] }) });
    assert.equal(saved.status, 200);
    // every drop has a picture: the desk holds it back until it has one
    assert.match(await saved.clone().text(), /add a picture: every drop has one/);
    const withPic = await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, GIVEAWAY, { picture: ['Desk.PNG', 'png bytes'] }) });
    assert.equal(withPic.status, 200);
    const savedPage = await withPic.text();
    assert.match(savedPage, /Saved /);
    assert.match(savedPage, /class="drop-checks ok"/);
    assert.match(savedPage, /<img src="\/drops\/draft\/2\/files\/desk\.png" alt="A checklist on a desk\." \/>/, 'the picture shows on the form');
    assert.equal((await fetch(`${desk.base}/drops/draft/2/files/desk.png`)).status, 200);
    const f = readFields(readFileSync(path.join(drops, '_draft-002', 'drop.md'), 'utf8'));
    assert.equal(f.file, 'revision-checklist.pdf', 'the file name made safe');
    assert.deepEqual(f.steps, ['Download the list.', 'Print it, or keep it beside the chapter.']);
    assert.ok(existsSync(path.join(drops, '_draft-002', 'revision-checklist.pdf')));

    // the preview: the page as the Bodega will serve it on its day, its download from the draft
    const preview = await (await fetch(`${desk.base}/drops/preview/2`)).text();
    assert.match(preview, /beuk\.studio\/bodega\/2/);
    assert.match(preview, /Not published yet/);
    const page = await (await fetch(`${desk.base}/drops/draft/2`)).text();
    assert.match(page, /The Revision Checklist/);
    assert.match(page, /\/drops\/draft\/2\/files\/revision-checklist\.pdf/);
    assert.doesNotMatch(page, /\/bodega\/2\/files\//);
    const file = await fetch(`${desk.base}/drops/draft/2/files/revision-checklist.pdf`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'application/pdf');
    assert.equal(await file.text(), '%PDF-1.4 a list');
    // only the files the drop names: never drop.md, never a path out
    assert.equal((await fetch(`${desk.base}/drops/draft/2/files/drop.md`)).status, 404);
    assert.equal((await fetch(`${desk.base}/drops/draft/2/files/..%2F..%2F001%2Fdrop.md`)).status, 404);
    // the Bodega route serves published drops only
    assert.equal((await fetch(`${desk.base}/bodega/2`)).status, 404);
    assert.equal((await fetch(`${desk.base}/bodega/1`)).status, 200);

    // a download that could run is refused, and the draft keeps its file
    const exe = await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, GIVEAWAY, { file: ['setup.exe', 'MZ'] }) });
    assert.equal(exe.status, 422);
    assert.equal(readFields(readFileSync(path.join(drops, '_draft-002', 'drop.md'), 'utf8')).file, 'revision-checklist.pdf');

    // a prompt hands nothing out: turning it into one removes the download and the small print
    const prompt = await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, { ...GIVEAWAY, kind: 'prompt', button: 'Start it in Beuk', closes: '' }) });
    assert.equal(prompt.status, 200);
    const g = readFields(readFileSync(path.join(drops, '_draft-002', 'drop.md'), 'utf8'));
    assert.equal(g.kind, 'prompt');
    assert.equal(g.file, '');
    assert.equal(g.small, '');
    assert.ok(!existsSync(path.join(drops, '_draft-002', 'revision-checklist.pdf')));
    assert.deepEqual(readdirSync(path.join(drops, '_draft-002')).sort(), ['desk.png', 'drop.md']);

    // twist, reward and the AI-made label: the download's name says so, the checks hold the mark tick
    const ai = { ...GIVEAWAY, twist: 'villain', reward: 'template', aiMade: 'Gemini' };
    const unticked = await (await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, ai, { file: ['pack.zip', 'zip'] }) })).text();
    assert.match(unticked, /needs marksChecked: yes/);
    const h = readFields(readFileSync(path.join(drops, '_draft-002', 'drop.md'), 'utf8'));
    assert.equal(h.file, 'pack-made-with-ai.zip');
    assert.ok(existsSync(path.join(drops, '_draft-002', 'pack-made-with-ai.zip')));
    assert.match(unticked, /<option value="villain" selected>/);
    const ticked = await (await fetch(`${desk.base}/drops/edit/2`, { method: 'POST', body: dropForm(token, { ...ai, marksChecked: 'yes' }) })).text();
    assert.match(ticked, /class="drop-checks ok"/);
    assert.match(ticked, /name="marksChecked" value="yes" checked/);
    const shown = await (await fetch(`${desk.base}/drops/draft/2`)).text();
    assert.match(shown, /Twist: Told from the villain’s side/);
    assert.match(shown, /You get: A template/);
    assert.match(shown, /Made with AI \(Gemini\)/);
  } finally {
    await desk.close();
    rmSync(repo, { recursive: true, force: true });
  }
});

test('blog desk drops: a twist comes once in ten drops (the plan\'s rotation rule)', () => {
  const { repo, drops } = sampleRepo();
  try {
    writeFileSync(path.join(drops, '001', 'drop.md'), readFileSync(path.join(drops, '001', 'drop.md'), 'utf8').replace('button: Start it in Beuk', 'button: Start it in Beuk\ntwist: villain'));
    mkdirSync(path.join(drops, '_draft-002'));
    const f = { ...blankDrop('prompt', '2026-12-20'), title: 'T', what: 'A writing prompt.', deck: 'D', lede: 'A scene.', sections: '## Why\n\nA reason.', turn: 'A thing.', steps: ['Do it.'], picture: 'p.png', pictureAlt: 'A picture.', twist: 'villain' };
    writeFileSync(path.join(drops, '_draft-002', 'drop.md'), dropText(2, f));
    writeFileSync(path.join(drops, '_draft-002', 'p.png'), 'png');
    assert.deepEqual(checkDropDraft(drops, 2), ['the twist "Told from the villain’s side" was used by drop 1; each twist comes once in ten drops']);
    writeFileSync(path.join(drops, '_draft-002', 'drop.md'), dropText(2, { ...f, twist: 'genre-swap' }));
    assert.deepEqual(checkDropDraft(drops, 2), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('blog desk drops: a desk on a lone content folder has no drops, and writes nothing beside it', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'desk-lone-'));
  cpSync(path.join(BLOG, '2026-12-06-the-most-overused-book-fonts'), path.join(root, '2026-12-06-the-most-overused-book-fonts'), { recursive: true });
  const desk = await startDesk({ root, port: 0 });
  try {
    assert.equal((await fetch(`${desk.base}/drops`)).status, 404);
    const token = tokenOf(await (await fetch(`${desk.base}/new`)).text());
    assert.equal((await fetch(`${desk.base}/new`, form({ type: 'drop', kind: 'prompt', date: '2026-12-20', token }))).status, 404);
    assert.ok(!existsSync(path.resolve(root, '..', '..', 'drops')));
  } finally {
    await desk.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('blog desk drops: publishing writes the drop where the Bodega reads it, and the content checks pass', () => {
  const { repo, drops } = sampleRepo();
  const wt = mkdtempSync(path.join(tmpdir(), 'desk-wt-'));
  try {
    // the worktree: main as it stands, with drop 1
    cpSync(path.join(repo, 'content'), path.join(wt, 'content'), { recursive: true });
    const draft = path.join(drops, '_draft-002');
    mkdirSync(draft);
    const f = { ...blankDrop('giveaway', '2026-12-20'), title: 'The Revision Checklist', deck: 'A one-page list.', lede: 'A scene.', sections: '## The list\n\nWhat it asks.', turn: 'Twelve questions.', steps: ['Download it.'], file: 'list.pdf' };
    writeFileSync(path.join(draft, 'drop.md'), dropText(2, f));
    writeFileSync(path.join(draft, 'list.pdf'), '%PDF');
    writeFileSync(path.join(draft, 'stray.txt'), 'not named by the drop');
    const wrote = writeDrop(wt, draft, 2);
    assert.ok(!('refused' in wrote), JSON.stringify(wrote));
    assert.deepEqual(readdirSync(path.join(wt, 'content', 'drops', 'en', '002')).sort(), ['drop.md', 'list.pdf'], 'only what the drop names');
    assert.deepEqual(dropContentChecks(wt), []);
    const all = loadDropsContent(path.join(wt, 'content', 'drops', 'en'));
    assert.deepEqual(checkDropsContent(all), []);
    assert.deepEqual(all.all.map((d) => d.number).sort(), [1, 2]);
    // and never over a drop main already has
    const again = writeDrop(wt, draft, 2);
    assert.ok('refused' in again);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(wt, { recursive: true, force: true });
  }
});

/* Edit and Unpublish (V, 2026-12-16): a published drop opens in the desk's form as an edit, and its pull request
   changes the drop in place; only the newest drop can be unpublished, and never the only one. */

test('blog desk drops: Edit copies a published drop into the form, and its publish changes only what changed', () => {
  const { repo, drops } = sampleRepo();
  const wt = mkdtempSync(path.join(tmpdir(), 'desk-wt-'));
  try {
    cpSync(path.join(repo, 'content'), path.join(wt, 'content'), { recursive: true });
    assert.deepEqual(editPublishedDrop(drops, 9), { refused: 'there is no published drop 9' });
    assert.equal(editPublishedDrop(drops, 1), 'made');
    assert.equal(editPublishedDrop(drops, 1), 'exists', 'an edit begun earlier is kept');
    assert.ok(isDropEdit(drops, 1));
    const card = listDropDrafts(drops).find((d) => d.number === 1)!;
    assert.equal(card.edit, true);
    assert.equal(card.fields.title, 'The Lost-Property Office');
    // drop 1 has no picture yet, and the desk asks for one; it is not "published already"
    assert.ok(card.problems.every((p) => !/published already/.test(p)), card.problems.join('; '));
    assert.ok(card.problems.some((p) => /add a picture/.test(p)));
    const draft = path.join(drops, '_draft-001');
    // nothing changed: nothing to publish
    assert.match((writeDrop(wt, draft, 1, true) as { refused: string }).refused, /nothing to publish/);
    // a new hook and a picture: drop.md changed, the picture added, and the edit mark stays out of the repo
    const f = readFields(readFileSync(path.join(draft, 'drop.md'), 'utf8'));
    writeFileSync(path.join(draft, 'drop.md'), dropText(1, { ...f, deck: 'Five things left behind.', picture: 'desk.png', pictureAlt: 'A lost-property shelf.' }));
    writeFileSync(path.join(draft, 'desk.png'), 'png');
    const wrote = writeDrop(wt, draft, 1, true);
    assert.ok(!('refused' in wrote), JSON.stringify(wrote));
    assert.deepEqual(wrote.files, [{ path: 'content/drops/en/001/desk.png', change: 'added' }, { path: 'content/drops/en/001/drop.md', change: 'changed' }]);
    assert.deepEqual(readdirSync(path.join(wt, 'content', 'drops', 'en', '001')).sort(), ['desk.png', 'drop.md']);
    assert.deepEqual(dropContentChecks(wt), []);
    // the picture taken out again: it leaves the repo
    writeFileSync(path.join(draft, 'drop.md'), dropText(1, { ...f, deck: 'Five things left behind.' }));
    const again = writeDrop(wt, draft, 1, true);
    assert.ok(!('refused' in again));
    assert.deepEqual(again.files, [{ path: 'content/drops/en/001/desk.png', change: 'removed' }, { path: 'content/drops/en/001/drop.md', change: 'changed' }]);
    assert.ok(!existsSync(path.join(wt, 'content', 'drops', 'en', '001', 'desk.png')));
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(wt, { recursive: true, force: true });
  }
});

test('blog desk drops: only the newest drop can be unpublished, never the only one, and the Bodega still checks clean', () => {
  const { repo, drops } = sampleRepo();
  const wt = mkdtempSync(path.join(tmpdir(), 'desk-wt-'));
  try {
    const one = loadDropsContent(drops).all;
    assert.match(unpublishProblem(one, 1)!, /the only drop/);
    // a second drop on main
    mkdirSync(path.join(drops, '002'));
    const f = { ...blankDrop('giveaway', '2026-12-20'), title: 'The Revision Checklist', what: 'A free download.', deck: 'A one-page list.', lede: 'A scene.', sections: '## The list\n\nWhat it asks.', turn: 'Twelve questions.', steps: ['Download it.'], file: 'list.pdf' };
    writeFileSync(path.join(drops, '002', 'drop.md'), dropText(2, f));
    writeFileSync(path.join(drops, '002', 'list.pdf'), '%PDF');
    const two = loadDropsContent(drops).all;
    assert.match(unpublishProblem(two, 1)!, /only the newest drop \(No\. 2\)/);
    assert.equal(unpublishProblem(two, 2), null);
    assert.match(unpublishProblem(two, 3)!, /no published drop 3/);
    cpSync(path.join(repo, 'content'), path.join(wt, 'content'), { recursive: true });
    assert.ok('refused' in removeDrop(wt, 1));
    const gone = removeDrop(wt, 2);
    assert.ok(!('refused' in gone), JSON.stringify(gone));
    assert.equal(gone.title, 'The Revision Checklist');
    assert.deepEqual(gone.files, [{ path: 'content/drops/en/002/drop.md', change: 'removed' }, { path: 'content/drops/en/002/list.pdf', change: 'removed' }]);
    assert.ok(!existsSync(path.join(wt, 'content', 'drops', 'en', '002')));
    assert.deepEqual(dropContentChecks(wt), []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
    rmSync(wt, { recursive: true, force: true });
  }
});

test('blog desk drops: the drops list offers Edit and Unpublish, and the unpublish screen says why it cannot', async () => {
  const { repo, blog, drops } = sampleRepo();
  const desk = await startDesk({ root: blog, port: 0 });
  try {
    const list = await (await fetch(`${desk.base}/drops`)).text();
    assert.match(list, /action="\/drops\/published\/1\/edit"/);
    assert.doesNotMatch(list, /href="\/drops\/unpublish\/1"/, 'the only drop offers no Unpublish');
    const token = tokenOf(list);
    assert.equal((await fetch(`${desk.base}/drops/published/1/edit`, form({ token: 'nope' }))).status, 403);
    const made = await fetch(`${desk.base}/drops/published/1/edit`, form({ token }));
    assert.equal(made.status, 303);
    assert.equal(made.headers.get('location'), '/drops/edit/1');
    assert.ok(isDropEdit(drops, 1));
    const edit = await (await fetch(`${desk.base}/drops/edit/1`)).text();
    assert.match(edit, /Editing published drop No\. 1/);
    assert.match(edit, /name="what" value="A writing prompt\./);
    assert.equal((edit.match(/name="step"/g) ?? []).length, 5);
    assert.match(edit, /<textarea name="lede" rows="9">At ten to six/);
    assert.match(edit, /<textarea name="sections" rows="16">## What a lost thing already knows/);
    assert.match(edit, /<textarea name="turn" rows="7">Shelf C goes tomorrow\./);
    assert.match(await (await fetch(`${desk.base}/drops`)).text(), /Edit of the published drop/);
    const un = await (await fetch(`${desk.base}/drops/unpublish/1`)).text();
    assert.match(un, /cannot be unpublished: it is the only drop/);
    assert.doesNotMatch(un, /Run the checks/);
  } finally {
    await desk.close();
    rmSync(repo, { recursive: true, force: true });
  }
});

test('blog desk drops: the form\'s preview redraws from the form as it is typed, unsaved, with its checks', async () => {
  // V, 2026-12-16: "Can we have 2 views where we change on the left and the preview gets updated on the right?"
  const { repo, blog, drops } = sampleRepo();
  const desk = await startDesk({ root: blog, port: 0 });
  try {
    const token = tokenOf(await (await fetch(`${desk.base}/drops`)).text());
    assert.equal((await fetch(`${desk.base}/drops/published/1/edit`, form({ token }))).status, 303);
    const page = await fetch(`${desk.base}/drops/edit/1`);
    assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'self';/, 'the form runs the desk\'s own script, and only that');
    const html = await page.text();
    assert.match(html, /<aside class="drop-side" aria-label="Checks and preview" data-live="\/drops\/live\/1">/);
    assert.match(html, /<script type="module" src="\/desk\/js\/droplive\.js"><\/script>/);
    assert.match(html, /<iframe src="\/drops\/draft\/1"/, 'without the script, the draft as last saved');
    const js = await fetch(`${desk.base}/desk/js/droplive.js`);
    assert.equal(js.status, 200);
    assert.match(await js.text(), /srcdoc/);
    assert.match((await fetch(`${desk.base}/drops/draft/1`)).headers.get('content-security-policy') ?? '', /script-src 'none'/, 'the drop page itself still runs none');

    const saved = readFileSync(path.join(drops, '_draft-001', 'drop.md'), 'utf8');
    const f = readFields(saved);
    const fields = (more: Record<string, string> = {}) => {
      const b = new URLSearchParams({ token, kind: f.kind, title: f.title, what: f.what, deck: f.deck, date: f.date, closes: f.closes, button: f.button,
        pictureAlt: f.pictureAlt, small: f.small, twist: f.twist, reward: f.reward, aiMade: f.aiMade, lede: f.lede, sections: f.sections, turn: f.turn, after: f.after });
      for (const s of f.steps) b.append('step', s);
      for (const [k, v] of Object.entries(more)) b.set(k, v);
      return { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: b.toString() };
    };
    const live = async (more: Record<string, string> = {}) => {
      const r = await fetch(`${desk.base}/drops/live/1`, fields(more));
      assert.equal(r.status, 200);
      return (await r.json()) as { html: string | null; problems: string[]; picture: string | null };
    };

    const typed = await live({ title: 'The Lost-Property Office, Revisited' });
    assert.match(typed.html!, /The Lost-Property Office, Revisited/, 'the page shows what was typed');
    assert.ok(typed.problems.some((p) => /^add a picture/.test(p)), 'drop 1 has no picture yet');
    assert.equal(readFileSync(path.join(drops, '_draft-001', 'drop.md'), 'utf8'), saved, 'nothing is saved');

    const pic = await live({ pictureChosen: 'Shelf C.JPG', pictureAlt: 'Shelf C of the lost-property office.' });
    assert.equal(pic.picture, '/drops/draft/1/files/shelf-c.jpg', 'a picture chosen, not saved, is named for the page to show from this machine');
    assert.match(pic.html!, /<img src="\/drops\/draft\/1\/files\/shelf-c\.jpg" alt="Shelf C of the lost-property office\." \/>/);
    assert.deepEqual(pic.problems, [], 'with a picture and its description, the checks pass');
    assert.ok(!existsSync(path.join(drops, '_draft-001', 'shelf-c.jpg')), 'no file is written');

    const broken = await live({ lede: '' });
    assert.equal(broken.html, null, 'a form the Bodega cannot read draws no page');
    assert.ok(broken.problems.some((p) => /opens with at least one paragraph/.test(p)), 'and the checks say why');

    assert.equal((await fetch(`${desk.base}/drops/live/1`, fields({ token: 'nope' }))).status, 403);
    assert.equal((await fetch(`${desk.base}/drops/live/1`, { ...fields(), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'http://evil.example' } })).status, 403);
    assert.equal((await fetch(`${desk.base}/drops/live/9`, fields())).status, 404);
  } finally {
    await desk.close();
    rmSync(repo, { recursive: true, force: true });
  }
});
