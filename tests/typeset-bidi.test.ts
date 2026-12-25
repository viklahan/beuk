import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
// @ts-expect-error — a plain ES module of the renderer, no type declarations
import { planSections } from '../deploy/renderer/spreads.mjs';
// @ts-expect-error — as above
import { typesetBook, typesetHtml } from '../deploy/renderer/typeset.mjs';
import { bidiLevels, lineLevels, oneWay, turns } from '../src/typeset/bidi.js';

/* Lines that hold both directions. For every line the order its characters stand in on the page must be the one the same
   paragraph shows undivided when it is broken at the same place. Held to where the browser itself puts every character:
   the paragraph as it was given, its lines one after another in one paragraph, against the lines the engine wrote. */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------ the levels ------------------------------ */

/** Capitals stand for right-to-left letters here, as in UAX #9's own examples: A to M Hebrew, N to Z Arabic. */
const real = (s: string): string => s.replace(/[A-M]/g, (c) => String.fromCharCode(0x5d0 + c.charCodeAt(0) - 65)).replace(/[N-Z]/g, (c) => String.fromCharCode(0x633 + c.charCodeAt(0) - 78));
const levels = (s: string, base: 0 | 1): string => [...bidiLevels(real(s), base)].join('');

test('the levels are those of the bidirectional algorithm', () => {
  for (const [s, base, want] of [
    ['car means CAB.', 0, '00000000001110'],
    ['car MEANS CAB.', 1, '22211111111111'],
    ['AB 14-B', 1, '1112211'], // a Hebrew letter: 14 stays a number, the hyphen goes with the paragraph
    ['AB (vern 14-b) while', 1, '11112222222221122222'],
    ['ab (AB) cd', 0, '0000110000'],
    ['ab AB (CD) cd', 0, '0001111111000'], // the pair goes with what is in it when what stands before has that direction
    ['AB 12:30, 5% $3', 1, '111222221122122'],
    ['NO 12-30', 1, '11122122'], // digits after an Arabic letter are Arabic digits: a hyphen does not join them
    ['AB 12-30', 1, '11122222'], // after a Hebrew one it does
    ['ab AB 12.5 CD cd', 0, '0001112222111000'],
  ] as const) assert.equal(levels(s, base), want, s);
  assert.equal([...bidiLevels('\u05d0\u0301\u00ad\u05d1 a\u00adb', 1)].join(''), '11111222', 'marks and soft hyphens go with what they stand on');
});

test('spaces at the end of a line have the direction of the paragraph', () => {
  const t = 'ab cd ', all = Uint8Array.from([2, 2, 2, 2, 2, 2]);
  assert.deepEqual([...lineLevels(t, all, 0, 3, 1)], [2, 2, 1]);
});

test('a line is turned only where it would come out otherwise', () => {
  const of = (whole: string, from: number, to: number, base: 0 | 1, mark = '') => {
    const t = real(whole);
    return turns(t.slice(from, to), lineLevels(t, bidiLevels(t, base), from, to, base), mark, base);
  };
  assert.deepEqual(of('AB CD EF', 3, 8, 1), []);
  assert.deepEqual(of('AB (vern 14-b) while', 0, 12, 1), [{ from: 4, to: 12, rtl: false }]);
  assert.deepEqual(of('ab AB, CD cd', 0, 6, 0), [{ from: 3, to: 6, rtl: true }], 'the comma stands between two Hebrew words');
  assert.deepEqual(of('AB prussian', 0, 7, 1, '-'), [{ from: 3, to: 7, rtl: false }], 'the hyphen goes with the word it divides');
  assert.deepEqual(of('ab prussian', 0, 7, 0, '-'), []);
});

test('a line that can only come out one way does, wherever its paragraph is cut', () => {
  // the check in the browser passes such lines by: the claim is held here to every cut of many paragraphs
  let seed = 7, plain = 0, other = 0;
  const next = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x7fffffff) * n) % n; };
  const bits = ['ab', 'Cd', 'é', 'e\u0301', 'אב', 'שלום', 'كتاب', 'تہٕ', 'ב\u05b8', '14', '٣٤', '۵', '(', ')', '[', ']', '“', '”', '-', '–', '/', ':', ',', '.', '،', '؟', '%', '$', '+', '\u00ad', '\u200c', '\ufffc', '\u0655', '\u05b8', '\u0301', 'कि', '𞤀𞤣'];
  for (let k = 0; k < 6000; k++) {
    // mostly of a few kinds, so that whole lines of one kind come up beside the others
    const few = Array.from({ length: 2 + next(4) }, () => bits[next(bits.length)]);
    const words = Array.from({ length: 4 + next(8) }, () => Array.from({ length: 1 + next(3) }, () => few[next(few.length)]).join(''));
    const t = words.join(' '), cuts = [0, ...[...t.matchAll(/ /g)].map((m) => m.index + 1), t.length];
    for (const base of [0, 1] as const) {
      const all = bidiLevels(t, base);
      for (let i = 0; i < cuts.length - 1; i++) for (let j = i + 1; j < Math.min(cuts.length, i + 5); j++) {
        const line = t.slice(cuts[i], cuts[j]);
        if (!oneWay(line, base)) { other += 1; continue; }
        plain += 1;
        assert.ok(lineLevels(t, all, cuts[i], cuts[j], base).every((v) => v === base), `${JSON.stringify(line)} in ${JSON.stringify(t)}, ${base}`);
        assert.ok(lineLevels(line, bidiLevels(line, base), 0, line.length, base).every((v) => v === base), `${JSON.stringify(line)} alone, ${base}`);
      }
    }
  }
  assert.ok(plain > 5000 && other > 5000, `${plain} and ${other}`);
  for (const [line, base] of [['AB 14 CD', 1], ['AB (CD) NO', 1], ['AB cd', 1], ['ab', 1], ['AB', 0], ['...', 1], ['', 0], ['ab 14', 0]] as const) assert.equal(oneWay(real(line), base), false, line);
  for (const [line, base] of [['AB, CD. NO?', 1], ['“ab,” cd – ef', 0]] as const) assert.equal(oneWay(real(line), base), true, line);
});

/* ------------------------------ in the browser ------------------------------ */

const CHROMIUM = [process.env.RENDER_CHROMIUM_BIN, process.env.CHROMIUM, '/opt/pw-browsers/chromium', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const PUPPETEER = path.join(REPO, 'deploy/renderer/node_modules/puppeteer-core');
const skip = !CHROMIUM ? 'no Chromium here (set RENDER_CHROMIUM_BIN)' : !existsSync(PUPPETEER) ? 'the renderer\'s own packages are not installed (npm ci in deploy/renderer)' : false;

const WORDS: Record<string, string> = {
  ur: 'اس نے کہا کہ وہ دفتر میں تھی اور ہوا کے ساتھ بارش دیوار سے ٹکرا رہی تھی لیکن پیمائش درست نکلی، پھر خاموشی۔ کیا یہ وہی چابی ہے؟ نہیں؛ شاید',
  ks: 'تِم أس دَفتَرس تہٕ روٗد اوس پیوان یِتھ وۄں چھُ پزر، تَمہِ پتہٕ خاموشی۔ کیا یِہ چھا سۄے کُنز؟ نَہ؛ شایَد',
  sd: 'هن چيو ته هوءَ آفيس ۾ هئي ۽ مينهن ڀت سان ٽڪرائجي رهيو هو پر ماپ صحيح نڪتي، پوءِ خاموشي. ڇا هيءَ ساڳي چاٻي آهي؟ نه؛ شايد',
  ar: 'قالت إنها كانت في المكتب والمطر يضرب الجدار لكن القياس كان صحيحا، ثم ساد الصمت. هل هذا هو المفتاح نفسه؟ لا؛ ربما',
  fa: 'او گفت که در دفتر بوده و باران به دیوار می‌کوبید اما اندازه‌گیری درست بود، سپس سکوت. آیا این همان کلید است؟ نه؛ شاید',
  he: 'היא אמרה שהיתה במשרד והגשם הכה בקיר אבל המדידה היתה נכונה, ואז שתיקה. האם זה אותו מפתח? לא; אולי',
  en: 'she said that the office had been empty and the rain beat on the wall but the measurement was right, then silence. Is this the same key? No; perhaps',
};
/** What makes a line's ends matter: other letters, digits, brackets, currency, hyphens, dates, quotes within quotes. */
const MIXED = [
  '(Vernier 14-B) while coordinating with Marta Kováč-14', '48.20 kg', '12-05-2024', '1962/11/14', '$1,200.50', '₹ 5,000 – 7,500', '50%', 'ISBN 978-1-96204-811-4', '(Ch. XII, p. 14)',
  '“the so-called ‘Prussian’ blue”', '«Le ‹grand› livre»', '[A/7] & [B/9]', 'C++', 'well-known Prussian-born extraordinary measurements,', '+91 98765-43210', '10:30–11:45', 'v2.0-rc1:', '#7', 'a/b', '3 × 4 = 12',
];
const EAST = ['۴۸٫۲۰', '١٢٫٥٪', '۱۲-۰۵-۲۰۲۴', '(۱۴)', '١٩٦٢/١١/١٤'];

/** Paragraphs of one language with the other direction strewn in, the same on every run. */
function paragraphs(lang: string, count: number, guests: string[], seed: number): string {
  let s = seed;
  const next = (n: number): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
  const words = WORDS[lang].split(' '), out: string[] = [];
  let id = 0;
  for (let k = 0; k < count; k++) {
    const bits: string[] = [];
    for (let j = 0, n = 6 + next(10); j < n; j++) {
      const from = next(words.length);
      const own = Array.from({ length: 1 + next(6) }, (_, i) => words[(from + i) % words.length]).join(' '), guest = guests[next(guests.length)].replace('&', '&amp;');
      const both = [`${own} ${guest}`, `${own} (${guest})`, `${own}, ${guest}. ${words[0]}`, `“${own} ‘${guest}’ ${words[1]}”`, `${guest} — ${own}`][next(5)];
      // markup that begins and ends anywhere, over both directions too
      bits.push([both, both, `<em id="x${lang}${seed}-${id++}">${both}</em>`, `${own} <strong>${guest} ${own}</strong>`, `${own} <a href="#a">${guest.split(' ')[0]}</a> ${guest}<sup>${1 + next(30)}</sup>`, next(6) ? both : both + '<br/>'][next(6)]);
    }
    out.push(`<p>${bits.join(' ')}</p>`);
  }
  return out.join('\n');
}
const CSS = `@page { size: 4.2in 7in; margin: 0.5in; } body { margin: 0; font: 11pt/19pt 'Noto Naskh Arabic', 'DejaVu Sans', 'DejaVu Serif', serif; text-align: justify; hyphens: auto; orphans: 2; widows: 2; }
p { margin: 0; text-indent: 1.5em; } .print-sec { break-before: page; } .print-sec:first-of-type { break-before: auto; } sup { font-size: 0.7em; line-height: 0; }`;
const book = (lang: string, dir: string, body: string | string[]): string => `<!DOCTYPE html>\n<html lang="${lang}" dir="${dir}">\n<head>\n<meta charset="utf-8"/>\n<title>T</title>\n<style>\n${CSS}\n</style>\n</head>\n<body>\n${Array.isArray(body) ? body.map((b, k) => `<section class="print-sec chapter-sec" id="ps-${k + 1}">\n${b}\n</section>`).join('\n') : `<section class="print-sec chapter-sec" id="ps-1">\n${body}\n</section>`}\n</body>\n</html>`;

interface Seen { lines: number; mixed: number; turned: number; wrong: string[]; hyphens: number; astray: string[]; text: string; copied: string; plain: string; ids: number }
/** In the page: every line's characters from left to right, as written and as the undivided paragraph has them. */
function look(): Seen {
  type At = [number, string, number];
  const order = (line: Element): At[] => {
    const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), r = document.createRange(), out: At[] = [];
    let k = 0;
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) for (const g of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(n.data)) {
      k += 1;
      if (/^\s/.test(g.segment)) continue;
      r.setStart(n, g.index); r.setEnd(n, g.index + g.segment.length);
      const q = r.getBoundingClientRect();
      if (q.width > 0.01) out.push([q.left + q.width / 2, g.segment, k]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  const seen: Seen = { lines: 0, mixed: 0, turned: document.querySelectorAll('.bk-d').length, wrong: [], hyphens: 0, astray: [], text: document.body.textContent!, copied: '', plain: '', ids: 0 };
  const copy = (): string => { const s = getSelection()!; s.selectAllChildren(document.body); const t = s.toString(); s.removeAllRanges(); return t; };
  seen.copied = copy();
  for (const p of Array.from(document.querySelectorAll('section.print-sec p'))) {
    const lines = Array.from(p.querySelectorAll('.bk-l')) as HTMLElement[];
    if (!lines.length) continue;
    const whole = p.cloneNode(true) as HTMLElement;
    whole.style.cssText = 'width:0;text-indent:0;text-align:left';
    for (const s of Array.from(whole.querySelectorAll('.bk-d'))) s.replaceWith(...Array.from(s.childNodes));
    for (const s of Array.from(whole.querySelectorAll('.bk-h, .bk-m'))) s.classList.remove('bk-h', 'bk-m');
    const as = Array.from(whole.querySelectorAll('.bk-l')) as HTMLElement[];
    for (const l of as) { l.className = ''; l.style.cssText = 'display:inline;white-space:nowrap'; l.after(document.createElement('wbr')); }
    p.after(whole);
    lines.forEach((l, k) => {
      const got = order(l), want = order(as[k]);
      seen.lines += 1;
      if (/[\u0590-\u08ff]/.test(l.textContent!) && /[A-Za-z0-9]/.test(l.textContent!)) seen.mixed += 1;
      if (got.map((x) => x[2]).join() !== want.map((x) => x[2]).join()) seen.wrong.push(`${got.map((x) => x[1]).join('')}   for   ${want.map((x) => x[1]).join('')}`);
      const h = l.matches('.bk-h, .bk-m') ? l : l.querySelector('.bk-h, .bk-m');
      if (!h) return;
      // the added hyphen has no place of its own to ask for: it follows its letter when that letter is as far from the
      // line's end as the hyphen is wide (a line of right-to-left text ends at the left)
      seen.hyphens += 1;
      const w = document.createTreeWalker(l, NodeFilter.SHOW_TEXT), r = document.createRange();
      let end: Text | null = null;
      for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) if (n.data) end = n;
      r.setStart(end!, end!.length - 1); r.setEnd(end!, end!.length);
      const last = r.getBoundingClientRect(), box = l.getBoundingClientRect(), start = /[A-Za-z]+$/.exec(end!.data);
      if (!start) return;
      r.setStart(end!, start.index); r.setEnd(end!, start.index + 1);
      const first = r.getBoundingClientRect();
      const rtl = getComputedStyle(p).direction === 'rtl';
      // Latin letters: the hyphen stands to the right of the last one
      if (rtl ? first.left > box.left + 20 ? false : last.right > first.left && Math.abs(first.left - box.left) > 2.5 && got[0][1] === end!.data[start.index] : box.right - last.right < 1) seen.astray.push(l.textContent!);
    });
    whole.remove();
  }
  seen.ids = document.querySelectorAll('[id]').length - new Set(Array.from(document.querySelectorAll('[id]'), (e) => e.id)).size;
  for (const s of Array.from(document.querySelectorAll('.bk-d'))) s.replaceWith(...Array.from(s.childNodes));
  seen.plain = copy();
  return seen;
}

describe('lines of both directions, in the browser', { skip, timeout: 180_000 }, () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let browser: any;
  before(async () => {
    const entry = createRequire(path.join(REPO, 'deploy/renderer/package.json')).resolve('puppeteer-core');
    const { default: puppeteer } = await import(pathToFileURL(entry).href);
    browser = await puppeteer.launch({ executablePath: CHROMIUM, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  });
  after(async () => { await browser?.close(); });

  async function set(html: string): Promise<{ seen: Seen; report: { left: Array<{ id: string; reason: string }>; stats: Record<string, number> }; html: string }> {
    const page = await browser.newPage();
    try {
      const done = await typesetBook({ html, config: {}, page: { page, load: (h: string) => page.setContent(h, { waitUntil: 'load' }) }, plan: planSections(html), notes: null, ms: () => 60_000 });
      const out = typesetHtml(html, done);
      await page.setContent(out, { waitUntil: 'load' });
      // (tsx names the functions inside with a helper the page does not have)
      return { seen: await page.evaluate(`(() => { const __name = (f) => f; return (${look.toString()})(); })()`), report: done.report, html: out };
    } finally { await page.close(); }
  }
  const words = (s: string): string => s.replace(/\s+/g, '');

  for (const lang of ['ur', 'ks', 'sd', 'ar', 'fa', 'he']) {
    test(`a right-to-left book (${lang})`, async () => {
      const html = book(lang, 'rtl', [...[7, 8, 9, 10, 11, 12].map((seed) => paragraphs(lang, 10, [...MIXED, ...EAST], seed)), paragraphs('en', 6, [...MIXED, WORDS[lang].slice(0, 30)], 3)]);
      const { seen, report } = await set(html);
      assert.deepEqual(report.left, []);
      assert.ok(seen.mixed > 150, `${seen.mixed} lines of both directions`);
      assert.equal(seen.wrong.length, 0, `${seen.wrong.length} of ${seen.lines} lines, such as\n${seen.wrong.slice(0, 5).join('\n')}`);
      assert.deepEqual(seen.astray, [], 'a hyphen at the wrong end of its word');
      assert.ok(seen.turned > 0);
      assert.equal(words(seen.copied), words(seen.plain));
      assert.equal(seen.copied, seen.plain, 'the copied text does not know of the turned stretches');
      assert.doesNotMatch(seen.text, /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/, 'no control character is added');
      assert.equal(seen.ids, 0, 'an element cut in two keeps its id once');
    });
  }

  for (const lang of ['ar', 'he', 'ur']) {
    test(`a left-to-right book that quotes ${lang}`, async () => {
      const w = WORDS[lang].split(' '), quotes = Array.from({ length: 12 }, (_, k) => w.slice(k, k + 3 + (k % 5)).join(' ') + (k % 3 ? '' : ' 14-16, ' + w[k + 1]));
      const { seen, report } = await set(book('en', 'ltr', [11, 12, 13, 14, 15, 16, 17].map((seed) => paragraphs('en', 10, [...quotes, ...quotes, ...EAST, '48.20 kg'], seed))));
      assert.deepEqual(report.left, []);
      assert.ok(seen.mixed > 100, `${seen.mixed} lines of both directions`);
      assert.equal(seen.wrong.length, 0, `${seen.wrong.length} of ${seen.lines} lines, such as\n${seen.wrong.slice(0, 5).join('\n')}`);
      assert.deepEqual(seen.astray, []);
      assert.ok(seen.hyphens > 5, `${seen.hyphens} hyphens`);
      assert.equal(seen.copied, seen.plain);
      assert.equal(seen.ids, 0);
    });
  }

  test('an English word divided at the end of a right-to-left line keeps its hyphen after its last letter', async () => {
    const long = Array.from({ length: 40 }, (_, k) => `<p>${WORDS.ur.split(' ').slice(k % 9, 5 + (k % 9) + (k % 7)).join(' ')} <span lang="en">extraordinary Prussian measurements considerably coordinating representatives</span> ${WORDS.ur}</p>`).join('\n');
    const { seen } = await set(book('ar', 'rtl', long));
    assert.ok(seen.hyphens > 8, `${seen.hyphens} hyphens`);
    assert.deepEqual(seen.astray, []);
    assert.deepEqual(seen.wrong, []);
  });

  for (const lang of ['ur', 'ks', 'sd', 'fa']) test(`words are measured in the book's own language (${lang}): the browser takes another font, or other letters, for it`, async () => {
    // measured without it, Urdu came out a fifth too wide or too narrow and its sections went back to the browser
    const { seen, report } = await set(book(lang, 'rtl', [1, 2, 3].map((seed) => paragraphs(lang, 8, MIXED, seed))).replace("'Noto Naskh Arabic', 'DejaVu Sans', 'DejaVu Serif', serif", "'EB Garamond', 'Noto Naskh Arabic', serif"));
    assert.deepEqual(report.left, []);
    assert.deepEqual(seen.wrong, []);
  });

  test('a passage in another language is measured in that one', async () => {
    const { seen, report } = await set(book('ar', 'rtl', Array.from({ length: 12 }, (_, k) => `<p>${WORDS.ar} <span lang="ur">${WORDS.ur}</span> ${WORDS.ar} <em lang="ur">${WORDS.ks}</em> ${WORDS.ar.split(' ').slice(k % 7).join(' ')}</p>`).join('\n')));
    assert.deepEqual(report.left, []);
    assert.deepEqual(seen.wrong, []);
  });

  test('what cannot be shown to be right is left as the browser sets it', async () => {
    const own = WORDS.ur, odd = [
      `<p id="a">${own} \u2067${WORDS.ar} 48.20 kg\u2069 (Vernier 14-B) ${own}</p>`, // marks that set the direction by hand
      `<p id="b">${own} <bdi>Marta Kováč-14</bdi> (Vernier 14-B) ${own}</p>`,
      `<p id="c">${own} <span dir="ltr">Marta (Kováč) 14</span> ${own}</p>`,
      `<p id="d" style="unicode-bidi:plaintext">Marta ${own} (Vernier 14-B) ${own}</p>`,
    ];
    const { seen, html, report } = await set(book('ar', 'rtl', odd.join('\n') + '\n' + paragraphs('ur', 20, MIXED, 5)));
    assert.deepEqual(report.left, []);
    for (const id of ['a', 'b', 'c', 'd']) assert.doesNotMatch(new RegExp(`<p id="${id}".*?</p>`, 's').exec(html)![0], /bk-l/, id);
    assert.deepEqual(seen.wrong, []);
  });

  // a mark with no letter under it: after a space, a digit, a tag, a sign
  const MARKS: Array<[string, string, string]> = [
    ['a hamza after a space (a Kashmiri book)', 'ar', 'کتاب \u0655 تہٕ'], ['a hamza at the start of a paragraph\'s element', 'ar', '<em>\u0655کتاب</em> تہٕ'], ['a mark on a digit', 'ar', '14\u0655 کتاب 7\u0301'],
    ['a mark after a tag', 'ar', '<em>کتاب</em>\u064e تہٕ'], ['a keycap', 'ar', 'کتاب 1\ufe0f\u20e3 تہٕ'], ['a pause mark after a space', 'ar', 'کتاب \u06da تہٕ \u06d6'], ['nikud on a digit', 'he', 'שלום 5\u05b8 עולם \u05b7'],
  ];
  for (const [what, lang, odd] of MARKS) test(`a mark that stands on no letter does not cost the section its setting: ${what}`, async () => {
    const own = WORDS[lang === 'he' ? 'he' : 'ar'];
    const { seen, report } = await set(book(lang, 'rtl', Array.from({ length: 6 }, (_, k) => `<p>${own.split(' ').slice(k).join(' ')} ${odd} (Vernier 14-B) ${own} ${odd} ${own}</p>`).join('\n')));
    assert.deepEqual(report.left, []);
    assert.ok(seen.lines > 12, `${seen.lines} lines`);
    assert.deepEqual(seen.wrong, []);
  });

  const CAP = '.dropcap { float: left; font-size: 2.6em; line-height: 0.82; padding: 0.06em 0.14em 0 0; } .first { text-indent: 0; }';
  // (often enough that in any font a line ends inside one of them, and has a stretch to turn)
  const AGAIN = ['', ' at noon', ' by the old gate', ' when the lamps were lit', ' that week', ' or the next'].map((x) => `${x}, but ${WORDS.ar} 14-16, ${WORDS.he}`).join('');
  const opening = (open: string): string => `<p class="first has-dropcap">${open}he master said, and showed them ${WORDS.ar} (Vernier 14-B, ${WORDS.he}) before the ferry had left the harbour for the last time that winter, and nobody on the quay spoke of ${WORDS.ar} again${AGAIN}.</p>`;
  const OPENS = ['“<span class="dropcap">T</span>', '<em>“<span class="dropcap">T</span></em>', '‘“<span class="dropcap">T</span>', '<span class="dropcap">“T</span>', '<span class="dropcap">T</span>'];

  test('a quotation mark before the drop cap is no line in the wrong order', async () => {
    for (const open of OPENS) {
      const { seen, report } = await set(book('en', 'ltr', opening(open) + '\n' + paragraphs('en', 4, MIXED, 4)).replace('</style>', CAP + '</style>'));
      assert.deepEqual(report.left, [], open);
      assert.ok(seen.turned > 0, open);
    }
  });

  test('the engine\'s own check refuses a section whose lines come out in the wrong order', async () => {
    // the book's own style undoes what the engine writes to turn a stretch: the lines stand as they did before it did
    const undo = '.bk-d { unicode-bidi: normal !important; direction: inherit !important; }';
    for (const [lang, dir, body] of [['ar', 'rtl', paragraphs('ur', 8, MIXED, 7)], ['en', 'ltr', paragraphs('en', 8, [WORDS.ar + ' 14-16, ' + WORDS.he], 5)], ...OPENS.map((o) => ['en', 'ltr', opening(o)])]) {
      const html = book(lang, dir, body).replace('</style>', CAP + '</style>');
      assert.deepEqual((await set(html)).report.left, [], body.slice(0, 80));
      assert.deepEqual((await set(html.replace('</style>', undo + '</style>'))).report.left.map((x) => x.reason), ['order'], body.slice(0, 80));
    }
  });

  test('a book without right-to-left letters holds nothing of this', async () => {
    const { seen, html } = await set(book('en', 'ltr', paragraphs('en', 40, MIXED, 9)));
    assert.equal(seen.turned, 0);
    assert.doesNotMatch(html, /unicode-bidi|bk-d/);
    assert.deepEqual(seen.wrong, []);
  });
});
