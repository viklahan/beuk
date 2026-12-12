// Hemingway Editor (hemingwayapp.com, the free web editor) over every text in <dir>: one page, the editor's own
// setContent, the sidebar read after it settles. Writes <out.json>: per file the grade, words, sentences, hard and
// very hard counts, weakeners, simpler alternatives, plus the highlighted weakener phrases and very hard sentences.
// PLAYWRIGHT_CORE=… node hemingway.mjs <dir with .txt> <out.json> [name filter]
// The word count reads "1,234" whole (it read 1 until 2026-12-06).
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const [dir, out, only] = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith('.txt') && (!only || f.includes(only))).sort();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await page.goto('https://hemingwayapp.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.ProseMirror', { timeout: 60000 }); await page.waitForFunction(() => document.querySelector('.ProseMirror')?.editor, null, { timeout: 60000 });
const results = {};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
for (const f of files) {
  const text = readFileSync(path.join(dir, f), 'utf8');
  const html = text.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b) => `<p>${esc(b)}</p>`).join('');
  const r = await page.evaluate(`(async (html) => {
    const ed = document.querySelector('.ProseMirror');
    ed.editor.commands.setContent(html);
    const side = () => document.querySelector('[class*="fixed right-3"]').innerText;
    let last = '', same = 0;
    for (let i = 0; i < 40 && same < 3; i++) { await new Promise(r => setTimeout(r, 500)); const s = side(); same = s === last ? same + 1 : 0; last = s; }
    const s = side();
    const num = (re) => { const m = s.match(re); return m ? m.slice(1).map((x) => Number(String(x).replace(/,/g, ''))) : null; };
    const groups = (cls) => { const g = new Map(); for (const e of ed.querySelectorAll('span.' + cls)) { const id = (e.dataset.highlightId || '').split('/issue/')[1] || Math.random(); g.set(id, (g.get(id) || '') + e.innerText); } return [...g.values()].map(t => t.trim()); };
    return {
      grade: (s.match(/Grade \\d+|Post-graduate/) || [null])[0],
      words: num(/Words:\\s*([\\d,]+)/), veryHard: num(/(\\d+)\\s*of (\\d+) sentences? (?:is|are) very hard/),
      hard: num(/(\\d+)\\s*of (\\d+) sentences? (?:is|are) hard/), issues: num(/(\\d+)\\s*writing issues?/),
      weakeners: num(/(\\d+)\\s*weakeners?/), simpler: num(/(\\d+)\\s*words? with (?:a )?simpler/),
      weakenerPhrases: groups('bg-sky-200'), veryHardSentences: groups('bg-red-200'), hardSentences: groups('bg-yellow-200'),
    };
  })(${JSON.stringify(html)})`);
  results[f.replace(/\.txt$/, '')] = r;
  console.log(f.slice(0, 44).padEnd(44), r.grade, 'words', r.words?.[0], 'very hard', r.veryHard?.join('/'), 'hard', r.hard?.join('/'), 'weakeners', r.weakeners?.[0], 'simpler', r.simpler?.[0]);
}
writeFileSync(out, JSON.stringify(results, null, 1));
await browser.close();
