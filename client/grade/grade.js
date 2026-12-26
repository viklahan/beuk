/* /grade: takes a PDF, has the grader core measure it here in the browser (src/grader/, served as /grade/core/…), and
 * shows the grade, the numbers and pictures of the worst places. Nothing leaves the page: the only requests it makes
 * are for its own code, and its Content-Security-Policy (src/routes/grade-page.ts) allows no others.
 *
 * pdf.js and the core load when a file is chosen, not before: they are most of the page's weight. */

const DATA = JSON.parse(document.getElementById('grade-data').textContent);
const $ = (id) => document.getElementById(id);
const MARK = '184,52,31';

/** A line of the page's words, with its {values}; the Plural twin when n is not 1. */
function say(key, values = {}) {
  const many = typeof values.n === 'number' && values.n !== 1 ? DATA.words[`${key}Plural`] : undefined;
  return (many ?? DATA.words[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (values[k] === undefined ? m : typeof values[k] === 'number' ? num(values[k]) : String(values[k])));
}
const num = (x, digits = 0) => new Intl.NumberFormat(DATA.lang, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);

/** An element: el('p.name', 'text' or [children], { attribute: value }). Text is always set as text. */
function el(what, inside, attrs = {}) {
  const [tag, ...cls] = what.split('.');
  const e = document.createElement(tag);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  if (typeof inside === 'string') e.textContent = inside;
  else for (const c of inside ?? []) if (c) e.append(c);
  return e;
}

/* ------------------------------------------------ taking a file */

const input = $('file'), result = $('result'), busy = $('busy'), status = $('status');
let run = 0, open = null;

input.disabled = false;
input.addEventListener('change', () => { if (input.files[0]) void take(input.files[0]); input.value = ''; });
let depth = 0;
const carries = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
addEventListener('dragenter', (e) => { if (carries(e)) { depth++; document.body.classList.add('over'); } });
addEventListener('dragleave', (e) => { if (carries(e) && --depth <= 0) { depth = 0; document.body.classList.remove('over'); } });
// anywhere on the page will do: a file dropped beside the target would otherwise open in place of the page
addEventListener('dragover', (e) => { if (carries(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('drop', (e) => {
  if (!carries(e)) return;
  e.preventDefault();
  depth = 0;
  document.body.classList.remove('over');
  if (e.dataTransfer.files[0]) void take(e.dataTransfer.files[0]);
});

function reset() {
  run++;
  void open?.destroy(); // the pdf.js loading task: ends its worker and frees the book
  open = null;
  document.body.classList.remove('has-file');
  result.hidden = busy.hidden = true;
  result.replaceChildren();
  status.textContent = '';
}
function again() { reset(); scrollTo(0, 0); input.focus(); }

async function take(file) {
  reset();
  const mine = run;
  const line = el('p.busy-line', say('loading')), bar = el('progress', null, { max: '1', 'aria-label': say('loading') });
  document.body.classList.add('has-file');
  busy.replaceChildren(el('div.busy', [line, bar, el('button.plain', say('cancel'), { type: 'button', onclick: again })]));
  busy.hidden = false;
  status.textContent = say('opening');
  scrollTo(0, 0);
  let core, pdfjs;
  try {
    [core, pdfjs] = await Promise.all([import(DATA.core), import(DATA.pdfjs)]);
    pdfjs.GlobalWorkerOptions.workerSrc = DATA.worker;
  } catch {
    if (mine === run) noGrade(say('loadFailed'));
    return;
  }
  if (mine !== run) return;
  line.textContent = say('opening');
  let doc;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    // a PDF says so in its first kilobyte
    if (!String.fromCharCode(...data.subarray(0, 1024)).includes('%PDF-')) { if (mine === run) noGrade(say('notPdf')); return; }
    if (mine !== run) return;
    open = pdfjs.getDocument({ data, verbosity: 0, fontExtraProperties: true, useWasm: false });
    doc = await open.promise;
    if (mine !== run) return;
    const r = await core.gradePdfjs(doc, pdfjs.OPS, (n, of) => {
      if (mine !== run) throw new Error('cancelled');
      line.textContent = say('reading', { n, of });
      bar.max = of;
      bar.value = n;
    });
    if (mine !== run) return;
    if (!r.ok) return noGrade(say(`no.${r.reason.replace(/-(\w)/g, (_m, c) => c.toUpperCase())}`));
    const meta = await doc.getMetadata().catch(() => null);
    if (mine === run) show(r, doc, titleFrom(meta?.info?.Title));
  } catch (err) {
    if (mine !== run) return;
    noGrade(say(err?.name === 'PasswordException' ? 'locked' : 'broken'));
  }
}

/** The PDF's own title, unless it is a file name or a program's note to itself. */
function titleFrom(t) {
  const s = typeof t === 'string' ? t.replace(/\s+\u2014 Print Interior\b.*$/, '').trim() : ''; // Beuk's own print files say so in their titles
  return s.length > 1 && s.length < 90 && !/\.(docx?|pdf|indd|tex|odt|html?|qxp|cdr)\b|^untitled|^microsoft word|^https?:/i.test(s) ? s : '';
}

function noGrade(why) {
  busy.hidden = true;
  const h = el('h2', say('failed'), { tabindex: '-1' });
  result.replaceChildren(el('section.wrap', [el('div.nograde', [h, el('p', why), el('button.btn', say('another'), { type: 'button', onclick: again })])]));
  result.hidden = false;
  status.textContent = '';
  h.focus();
}

/* ------------------------------------------------ the grade */

const PARTS = ['spacing', 'stranded', 'depth', 'details'];
const minus = (letter) => letter.replace('-', '\u2212');

function show(r, doc, title) {
  const { grade, measures: m, faults } = r;
  busy.hidden = true;
  const letter = el('p.letter', [grade.letter[0], grade.letter[1] ? el('sup', minus(grade.letter[1])) : null], { role: 'img', 'aria-label': say('gradeAria', { letter: grade.letter, score: grade.score }) });
  const name = el('p.card-title', title || say('untitled'), { dir: 'auto' });
  const field = el('input', null, { type: 'text', maxlength: '80', value: title, placeholder: say('untitled'), autocomplete: 'off', dir: 'auto' });
  const titled = () => field.value.trim() || say('untitled');
  field.addEventListener('input', () => { name.textContent = titled(); });
  const told = el('p.about', '', { role: 'status' });
  const text = () => say('shareText', { title: titled(), letter: minus(grade.letter), score: grade.score, url: DATA.url });
  const card = async () => {
    const blob = await drawCard(titled(), grade);
    return new File([blob], 'typesetting-grade.png', { type: 'image/png' });
  };
  const save = async () => {
    const a = el('a', null, { href: URL.createObjectURL(await card()), download: 'typesetting-grade.png' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };
  const share = navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] })
    ? el('button.btn', say('share'), { type: 'button', onclick: async () => { try { await navigator.share({ files: [await card()], text: text() }); } catch { /* the visitor closed the sheet */ } } })
    : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(text()); told.textContent = say('copied'); } catch { told.textContent = say('copyFailed'); }
  };
  const h = el('h2', say('done', { letter: minus(grade.letter), score: grade.score }), { class: 'sr', tabindex: '-1' });

  const report = el('section.wrap', [h, el('div.report', [
    el('div.card-sheet', [name, el('div.stand', [letter]), el('p.card-score', say('score', { score: grade.score })), el('p.card-verdict', say(`verdict.${grade.letter[0].toLowerCase()}`))]),
    el('div.report-side', [
      el('ul.parts', PARTS.map((k) => part(grade.parts.find((p) => p.key === k), m))),
      el('label.name-field', [say('cardTitle'), field]),
      el('div.acts', [share, el(share ? 'button.btn-ghost' : 'button.btn', say('save'), { type: 'button', onclick: save }), el('button.btn-ghost', say('copy'), { type: 'button', onclick: copy })]),
      told,
      el('p.about', say(/[a-z]{3}/i.test(m.body.font) ? 'about' : 'aboutNoFont', { pages: m.pages, font: fontName(m.body.font), size: num(m.body.size, m.body.size % 1 ? 1 : 0) })),
      el('button.plain', say('another'), { type: 'button', onclick: again }),
    ]),
  ])]);
  result.replaceChildren(report, numbers(m), ...pictures(doc, m, faults));
  result.hidden = false;
  status.textContent = '';
  h.focus();
  scrollTo(0, 0);
}

/** "EBGaramond-Regular" as a reader would write it. */
const fontName = (f) => f.replace(/[-,](regular|roman|normal|book|identity-h|\d+)+$/i, '').replace(/(MT|PS)+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/\bTe X\b/, 'TeX');

function part(p, m) {
  if (p.score === null) {
    const why = m.columns && p.key !== 'spacing' ? 'why.columns' : p.key === 'spacing' ? 'why.ragged' : p.key === 'stranded' ? 'why.turns' : 'why.pairs';
    return el('li', [el('div.part-head', [el('span', say(`part.${p.key}`)), el('span', say('notJudged'))]), el('p.part-why', say(why))]);
  }
  const fill = el(p.score < 60 ? 'i.low' : 'i');
  fill.style.width = `${Math.max(1, p.score)}%`;
  return el('li', [el('div.part-head', [el('span', say(`part.${p.key}`)), el('span', String(p.score))]), el('div.bar', [fill], { 'aria-hidden': 'true' })]);
}

/** The few numbers, beside those of the best book measured (docs/typeset-grader.md: Doyle, A Study in Scarlet). */
function numbers(m) {
  const pct = (s) => [say('percent', { x: num(100 * s.share, 100 * s.share < 10 ? 1 : 0) }), say('of', { n: s.count, of: s.of })];
  const best = (x) => say('percent', { x: num(x, 1) });
  const lone = (n) => [say('of', { n, of: m.turns })];
  const no = [say('dash')];
  const set = m.setting === 'justified', turns = !m.columns && m.turns > 0;
  const rows = [
    ['loose', set ? pct(m.words.over150) : no, best(0.1)],
    ['gaping', set ? pct(m.words.over200) : no, best(0)],
    ['worst', set ? [say('times', { x: num(m.words.worst, 1) })] : no, say('times', { x: num(1.6, 1) })],
    ['letters', set ? pct(m.letters.marked) : no, best(0)],
    ['jumps', set && m.letters.jumps.of ? pct(m.letters.jumps) : no, best(0)],
    ['widows', turns ? lone(m.widows.one) : no, say('of', { n: 0, of: 56 })],
    ['orphans', turns ? lone(m.orphans.one) : no, say('of', { n: 0, of: 56 })],
    ['uneven', !m.columns && m.uneven.of ? pct(m.uneven) : no, best(2.9)],
    ['hyphens', pct(m.hyphens.ends), best(2.2)],
    ['ladders', [say('once', { n: m.hyphens.ladders })], say('once', { n: 0 })],
    ['runts', pct(m.runts), best(2.1)],
  ];
  return el('section.wrap.nums', [
    el('h2', say('numbers')),
    el('table', [
      el('thead', [el('tr', [el('td', ''), el('th', say('yours'), { scope: 'col' }), el('th', say('best'), { scope: 'col' })])]),
      el('tbody', rows.map(([k, [main, small], b]) => el('tr', [el('th', say(`num.${k}`), { scope: 'row' }), el('td', [main, small ? el('small', small) : null]), el('td', b)]))),
    ]),
    el('p.aside', say('bestNote')),
  ]);
}

/* ------------------------------------------------ pictures of the worst places */

function pictures(doc, m, faults) {
  const of = (k) => faults.filter((f) => f.kind === k);
  const out = [];
  const jobs = []; // drawn one after another, once the words are on the screen
  const mine = run;

  /* the worst lines */
  const loose = of('loose').sort((a, b) => b.value - a.value || a.pdfPage - b.pdfPage);
  if (loose.length) {
    const list = el('div.line-list');
    const add = (from, to) => loose.slice(from, to).forEach((f) => {
      const cap = say('lineCap', { page: f.pdfPage, x: num(f.value, 1) });
      const c = el('canvas', null, { role: 'img', 'aria-label': `${cap} ${f.text}` });
      list.append(el('figure', [c, el('figcaption', cap)]));
      jobs.push(() => drawLine(doc, c, f, m.body.leading));
    });
    add(0, 6);
    const more = loose.length > 6 ? el('button.plain', say('more'), { type: 'button', onclick: () => { add(6, 18); more.remove(); void work(); } }) : null;
    out.push(shows('lines', 'linesNote', [list, more]));
  }

  /* lines filled by moving or reshaping the letters */
  const letters = of('letters').sort((a, b) => b.value - a.value || a.pdfPage - b.pdfPage).slice(0, 4);
  if (letters.length) {
    out.push(shows('letters', 'lettersNote', [el('div.line-list', letters.map((f) => {
      const cap = lettersCap(f);
      const c = el('canvas', null, { role: 'img', 'aria-label': `${cap} ${f.text}` });
      jobs.push(() => drawLine(doc, c, f, m.body.leading));
      return el('figure', [c, el('figcaption', cap)]);
    }))]));
  }

  /* the worst pages: the most, and the worst, faults on one page */
  const weigh = { loose: (f) => 0.5 + Math.min(2, f.value - 1.5), tight: () => 0.5, letters: () => 0.5, ladder: () => 2, widow: () => 3, orphan: () => 1.5, runt: () => 0.7, uneven: () => 1.5, short: () => 0 };
  const byPage = new Map();
  for (const f of faults) { const p = byPage.get(f.pdfPage) ?? { page: f.pdfPage, faults: [], weight: 0 }; if (f.kind !== 'short') { p.faults.push(f); p.weight += weigh[f.kind](f); } byPage.set(f.pdfPage, p); }
  const pages = [...byPage.values()].filter((p) => p.faults.length > 1).sort((a, b) => b.weight - a.weight || a.page - b.page).slice(0, 3);
  if (pages.length) {
    out.push(shows('pages', 'pagesNote', [el('div.page-list', pages.map((p) => {
      const cap = say('pageCap', { page: p.page, faults: list(p.faults) });
      const c = el('canvas', null, { role: 'img', 'aria-label': cap });
      jobs.push(() => drawPage(doc, c, p.page, p.faults));
      return el('figure', [c, el('figcaption', cap)]);
    }))]));
  }

  /* stranded lines, on pages not shown already */
  const lone = [...of('widow'), ...of('orphan')].filter((f) => !pages.some((p) => p.page === f.pdfPage)).slice(0, 3);
  if (lone.length) {
    out.push(shows('stranded', null, [el('div.page-list', lone.map((f) => {
      const cap = say(f.kind === 'widow' ? 'widowCap' : 'orphanCap', { page: f.pdfPage });
      const c = el('canvas', null, { role: 'img', 'aria-label': `${cap} ${f.text}` });
      jobs.push(() => drawPage(doc, c, f.pdfPage, [f], f));
      return el('figure', [c, el('figcaption', cap)]);
    }))]));
  }

  /* facing pages that do not end level */
  const pairs = of('uneven').sort((a, b) => b.value - a.value || a.pdfPage - b.pdfPage).slice(0, 2);
  if (pairs.length) {
    out.push(shows('uneven', null, [el('div.page-list.wide', pairs.map((f) => {
      const one = f.mate.pdfPage === f.pdfPage;
      const [a, b] = [f.pdfPage, f.mate.pdfPage].sort((x, y) => x - y);
      const cap = one ? say('unevenOneCap', { a, n: f.value }) : say('unevenCap', { a, b, n: f.value });
      const cs = (one ? [a] : [a, b]).map((p, i) => {
        const c = el('canvas', null, i ? { 'aria-hidden': 'true' } : { role: 'img', 'aria-label': cap });
        jobs.push(() => drawPage(doc, c, p, p === f.pdfPage ? [f] : []));
        return c;
      });
      return el('figure', [el(one ? 'div' : 'div.spread', cs), el('figcaption', cap)]);
    }))]));
  }
  if (!out.length) out.push(el('section.wrap.shows', [el('p', say('clean'))]));

  let working = false;
  async function work() {
    if (working) return;
    working = true;
    while (jobs.length && mine === run) { try { await jobs.shift()(); } catch { /* a page that cannot be drawn leaves its words */ } }
    working = false;
  }
  setTimeout(work, 0);
  return out;
}

const shows = (head, note, inside) => el('section.wrap.shows', [el('h2', say(head)), note ? el('p', say(note)) : null, ...inside]);

/** What was done to a line's letters: of moving and reshaping, the one that shows more (0.010 em shows as 3% does). */
function lettersCap(f) {
  const { track, scale, above } = f.fit;
  if (above) return say('stepCap', { page: f.pdfPage });
  const moved = Math.abs(track) / 0.01 >= Math.abs(scale) / 0.03;
  const key = moved ? (track > 0 ? 'openedCap' : 'squeezedCap') : scale > 0 ? 'widenedCap' : 'narrowedCap';
  return say(key, { page: f.pdfPage, x: num(100 * Math.abs(moved ? track : scale), 1) });
}

/** "4 loose lines, 1 run of hyphens" */
function list(faults) {
  const n = new Map();
  for (const f of faults) n.set(f.kind, (n.get(f.kind) ?? 0) + 1);
  const said = ['loose', 'tight', 'letters', 'ladder', 'widow', 'orphan', 'runt', 'uneven'].filter((k) => n.has(k)).map((k) => say(`n.${k}`, { n: n.get(k) }));
  return new Intl.ListFormat(DATA.lang, { type: 'unit', style: 'long' }).format(said);
}

/** Draws part of a page: `box` in points, on a canvas as sharp as its place on the screen needs. */
async function draw(doc, canvas, pageNo, box, mark) {
  const page = await doc.getPage(pageNo);
  const full = page.getViewport({ scale: 1 });
  const at = box ? { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(full.width, box.x1), y1: Math.min(full.height, box.y1) } : { x0: 0, y0: 0, x1: full.width, y1: full.height };
  const shown = canvas.clientWidth || 360;
  const scale = Math.min(4, (shown * Math.min(3, Math.max(1.5, devicePixelRatio || 1))) / (at.x1 - at.x0));
  canvas.width = Math.round((at.x1 - at.x0) * scale);
  canvas.height = Math.round((at.y1 - at.y0) * scale);
  const viewport = page.getViewport({ scale, offsetX: -at.x0 * scale, offsetY: -at.y0 * scale });
  await page.render({ canvas, viewport, background: '#ffffff' }).promise;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, -at.x0 * scale, -at.y0 * scale);
  ctx.globalCompositeOperation = 'multiply'; // the letters stay black under the mark
  mark(ctx);
  page.cleanup();
}

const fill = (ctx, b, strength) => { ctx.fillStyle = `rgba(${MARK},${strength})`; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); };

/** The line with a whole line above it and below. */
function drawLine(doc, canvas, f, leading) {
  const b = f.box, box = { x0: Math.min(b.x0, f.margin[0]) - 14, x1: Math.max(b.x1, f.margin[1]) + 14, y0: b.y0 - leading - 3, y1: b.y1 + leading + 3 };
  return draw(doc, canvas, f.pdfPage, box, (ctx) => marks(ctx, f));
}
function drawPage(doc, canvas, pageNo, faults) {
  return draw(doc, canvas, pageNo, null, (ctx) => faults.forEach((f) => marks(ctx, f)));
}

/** Word spaces are filled in; other lines are washed over; a page that ends short has the missing lines ruled in. */
function marks(ctx, f) {
  if (f.gaps) { for (const [x0, x1] of f.gaps) if (x1 > x0) fill(ctx, { ...f.box, x0, x1 }, 0.42); return; }
  if (f.kind === 'ladder') return fill(ctx, { ...f.box, x0: f.box.x1 - 0.12 * (f.box.x1 - f.box.x0) }, 0.3);
  if (f.kind === 'letters') return fill(ctx, f.box, 0.16); // whole paragraphs can be marked, so lightly
  if (f.kind !== 'uneven') return fill(ctx, { ...f.box, x0: f.box.x0 - 2, x1: f.box.x1 + 2 }, 0.3);
  fill(ctx, f.box, 0.2);
  ctx.strokeStyle = `rgb(${MARK})`;
  ctx.lineWidth = 1.2;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(f.box.x0, f.box.y1);
  ctx.lineTo(f.box.x1, f.box.y1);
  ctx.stroke();
}

/* ------------------------------------------------ the card to post */

/** 1200 × 630, the size link previews and feeds show whole. */
async function drawCard(title, grade) {
  const W = 1200, H = 630, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  await Promise.all(['700 400px Literata', 'italic 400 44px Literata', '700 30px Karla', '400 28px Karla'].map((f) => document.fonts.load(f)));
  x.fillStyle = '#f8f4e9'; x.fillRect(0, 0, W, H);
  // the page, with the lines its text would stand on
  x.fillStyle = '#fffdf4'; x.fillRect(48, 48, 470, 534);
  x.strokeStyle = '#d5dcc9'; x.lineWidth = 2; x.strokeRect(48, 48, 470, 534);
  x.strokeStyle = 'rgba(20,96,122,.16)'; x.lineWidth = 1.5;
  for (let y = 108; y < 468; y += 45) { x.beginPath(); x.moveTo(82, y); x.lineTo(484, y); x.stroke(); }
  x.strokeStyle = '#14607a'; x.lineWidth = 4; x.beginPath(); x.moveTo(82, 468); x.lineTo(484, 468); x.stroke();
  // the letter, standing on its line
  x.fillStyle = '#0d4a5f'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  x.font = '700 400px Literata, Georgia, serif';
  const [l, sign] = [grade.letter[0], grade.letter[1] ? minus(grade.letter[1]) : ''];
  const lw = x.measureText(l).width;
  // Literata's minus is a hairline at this size; Karla's holds its own beside the letter
  x.font = '700 150px Karla, sans-serif';
  const sw = sign ? x.measureText(sign).width : 0;
  const lx = 283 - (lw + sw) / 2;
  x.font = '700 400px Literata, Georgia, serif'; x.fillText(l, lx, 466);
  if (sign) { x.font = '700 150px Karla, sans-serif'; x.fillText(sign, lx + lw, 292); }
  x.font = '700 32px Karla, sans-serif'; x.textAlign = 'center'; x.fillStyle = '#22333a';
  x.fillText(say('score', { score: grade.score }), 283, 536);
  // the title and the parts
  x.textAlign = 'left';
  x.fillStyle = '#5d6d66'; x.font = '400 28px Karla, sans-serif'; x.fillText(say('cardLine'), 580, 84);
  x.fillStyle = '#22333a'; x.font = 'italic 400 46px Literata, Georgia, serif';
  const lines = wrap(x, title, 560, 2);
  x.direction = /^[^\p{L}]*[\u0590-\u08ff]/u.test(title) ? 'rtl' : 'ltr';
  lines.forEach((t, i) => x.fillText(t, 580, 146 + 56 * i));
  x.direction = 'ltr';
  let y = 278;
  for (const k of PARTS) {
    const p = grade.parts.find((q) => q.key === k);
    x.fillStyle = '#22333a'; x.font = '700 27px Karla, sans-serif'; x.fillText(say(`part.${k}`), 580, y);
    x.textAlign = 'right';
    if (p.score === null) { x.fillStyle = '#5d6d66'; x.font = '400 25px Karla, sans-serif'; x.fillText(say('notJudged'), 1140, y); } else {
      x.fillText(String(p.score), 1140, y);
      x.fillStyle = '#e4e8d6'; x.fillRect(580, y + 14, 560, 10);
      x.fillStyle = p.score < 60 ? `rgb(${MARK})` : '#14607a'; x.fillRect(580, y + 14, 5.6 * Math.max(1, p.score), 10);
    }
    x.textAlign = 'left';
    y += 70;
  }
  x.fillStyle = '#0d4a5f'; x.font = '700 30px Karla, sans-serif'; x.fillText(DATA.url, 580, 578);
  return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));
}

/** A title on at most `max` lines, cut with an ellipsis when it is longer. */
function wrap(x, text, width, max) {
  const out = [''];
  for (const w of text.split(/\s+/)) {
    const t = out[out.length - 1] ? `${out[out.length - 1]} ${w}` : w;
    if (x.measureText(t).width <= width || !out[out.length - 1]) out[out.length - 1] = t; else out.push(w);
  }
  if (out.length > max) { out.length = max; out[max - 1] += '\u2026'; }
  return out.map((l) => { while (x.measureText(l).width > width && l.length > 2) l = `${l.replace(/\u2026$/, '').slice(0, -1)}\u2026`; return l; });
}
