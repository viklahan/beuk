/* /old-fonts: takes a PDF or Word file typed in an old Indian font, has the studio's own reader read it here in the
 * browser (src/legacy-import, in a worker), and shows its first pages as printed beside their text in Unicode.
 *
 * Nothing leaves the page. Its Content-Security-Policy lets it connect to nothing; the worker's lets that fetch the
 * reader's three data files and nothing else (src/routes/old-fonts-page.ts). All that comes from a file is set as text
 * or drawn from numbers, never as markup. The reader loads when a file is chosen, not before. */

const DATA = JSON.parse(document.getElementById('old-fonts-data').textContent);
const $ = (id) => document.getElementById(id);
const SHOW = { pages: 10, words: 3000 };

/** A line of the page's words, with its {values}. */
function say(key, values = {}) {
  return (DATA.words[key] ?? key).replace(/\{(\w+)\}/g, (m, k) => (values[k] === undefined ? m : typeof values[k] === 'number' ? num(values[k]) : String(values[k])));
}
const num = (x) => new Intl.NumberFormat(DATA.lang).format(x);

/** An element: el('p.name', 'text' or [children], { attribute: value }). Text is always set as text. */
function el(what, inside, attrs = {}) {
  const [tag, ...cls] = what.split('.');
  const e = document.createElement(tag);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs)) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== null) e.setAttribute(k, v);
  if (typeof inside === 'string') e.textContent = inside;
  else for (const c of inside ?? []) if (c) e.append(c);
  return e;
}
const button = (cls, text, onclick) => el(`button.${cls}`, text, { type: 'button', onclick });

/* ------------------------------------------------ taking a file */

const input = $('file'), busy = $('busy'), note = $('note'), bench = $('bench'), status = $('status');
/** One file at a time: a later one, Cancel and leaving the page all end the one before. */
let run = 0, worker = null, guard = 0, held = null;

input.disabled = false;
input.addEventListener('change', () => { const files = [...input.files]; input.value = ''; if (files.length) take(files); });
let depth = 0;
const carries = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
const over = (on) => document.body.classList.toggle('over', on);
addEventListener('dragenter', (e) => { if (carries(e)) { depth++; over(true); } });
addEventListener('dragleave', (e) => { if (carries(e) && --depth <= 0) { depth = 0; over(false); } });
addEventListener('dragover', (e) => { if (carries(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
addEventListener('drop', (e) => {
  if (!carries(e)) return;
  e.preventDefault();
  depth = 0;
  over(false);
  if (e.dataTransfer.files.length) take([...e.dataTransfer.files]);
});
addEventListener('pagehide', () => { if (worker) halt(); if (!busy.hidden) home(); });

/** Ends the reading: a worker that is ended stops where it is and frees the book. */
function halt() {
  run++;
  clearTimeout(guard);
  worker?.terminate();
  worker = null;
  mark(false);
}
/** A phone that runs out of memory takes the page with it. This says, to the page that is loaded next, what happened. */
const BUSY = 'beuk.oldFonts.reading';
function mark(on) { try { if (on) sessionStorage.setItem(BUSY, '1'); else sessionStorage.removeItem(BUSY); } catch { /* private window: it is not said then */ } }

const isFont = (f) => /\.(ttf|otf)$/i.test(f.name);
function take(files) {
  const book = files.find((f) => !isFont(f)), fonts = files.filter(isFont);
  if (book) void read({ file: book, fonts });
  else if (held) void read({ ...held, fonts: [...held.fonts, ...fonts] });
  else trouble('font');
}

/** The most pages a device is asked to read to the end. Two hundred close-set pages took 1.3 GB in a test, and a phone that
 *  runs out closes the page with everything on it. Only some browsers tell how many gigabytes there are. */
const ROOM = navigator.deviceMemory <= 2 ? 30 : navigator.deviceMemory <= 4 ? 150 : Infinity;

const has = (bytes, ...b) => b.every((v, i) => bytes[i] === v);
/** What a file is, by its own bytes and not by its name. */
function kindOf(bytes) {
  const head = bytes.subarray(0, 1024);
  if (String.fromCharCode(...head).includes('%PDF-')) return 'pdf';
  if (has(head, 0x50, 0x4b, 3, 4)) return 'docx';
  if (has(head, 0xd0, 0xcf, 0x11, 0xe0)) {
    // a Word file with a password and a Word file of before 2007 are both this kind; the first names its lock
    const mark = [...'EncryptedPackage'].flatMap((c) => [c.charCodeAt(0), 0]);
    for (let i = bytes.indexOf(mark[0]); i >= 0; i = bytes.indexOf(mark[0], i + 1)) if (mark.every((v, k) => bytes[i + k] === v)) return 'lockedWord';
    return 'oldDoc';
  }
  return 'other';
}

/** One question to the worker. Its answer is { result, whole, pages }; `step` hears how far it is. */
function ask(message, bytes, step) {
  const mine = run;
  return new Promise((done, fail) => {
    // a reader that says nothing for this long is not going to
    const alive = () => { clearTimeout(guard); guard = setTimeout(() => fail({ why: 'memory' }), 180_000); };
    const id = (ask.id = (ask.id ?? 0) + 1);
    let heard = false;
    worker.onerror = (e) => { e.preventDefault?.(); fail({ why: heard ? 'memory' : 'load' }); };
    worker.onmessage = ({ data: m }) => {
      if (m.id !== id || mine !== run) return; // pdf.js, loaded in there, greets the page too
      alive();
      heard = true;
      if (m.ok) { clearTimeout(guard); done(m); } else if (m.ok === false) {
        clearTimeout(guard);
        fail({ why: m.name === 'PasswordException' ? 'locked' : m.name === 'TooLong' ? 'large' : m.name === 'NotLoaded' ? 'load' : /allocation|memory|Invalid array length/i.test(m.error) ? 'memory' : 'broken' });
      } else step(m.stage, m.done);
    };
    alive();
    worker.postMessage({ id, bytes, gibberish: 1, root: DATA.root, show: SHOW, ...message }, [bytes.buffer]);
  });
}

const PARTS = { load: [0, 0.3], read: [0.3, 0.45], solve: [0.45, 0.85], check: [0.85, 1] };
const LINES = { load: 'loading', read: 'reading', solve: 'solving', check: 'checking' };
const share = (stage, done) => { const [a, b] = PARTS[stage] ?? [0, 0]; return a + (b - a) * done; };

async function read(book) {
  halt();
  const mine = run;
  held = book;
  const line = el('p.busy-line', say('loading')), bar = el('progress', null, { max: '1', value: '0', 'aria-label': say('loading') });
  document.body.classList.add('has-file');
  note.hidden = bench.hidden = true;
  bench.replaceChildren();
  busy.replaceChildren(line, bar, button('plain', say('cancel'), () => { halt(); home(); input.focus(); }));
  busy.hidden = false;
  status.textContent = say('loading');
  scrollTo(0, 0);
  try {
    if (book.file.size > DATA.limits.mb * 1e6) throw { why: 'large' };
    let bytes = new Uint8Array(await book.file.arrayBuffer().catch(() => { throw { why: 'broken' }; }));
    const kind = kindOf(bytes);
    if (kind !== 'pdf' && kind !== 'docx') throw { why: kind };
    if (mine !== run) return;
    const fonts = await Promise.all(book.fonts.slice(0, 8).map(async (f) => ({ name: f.name.replace(/\.\w+$/, ''), data: new Uint8Array(await f.arrayBuffer()) })));
    if (mine !== run) return;
    try { worker = new Worker(DATA.reader); } catch { throw { why: 'load' }; }
    mark(true);
    let said = 'load';
    const step = (stage, done) => {
      bar.value = Math.max(bar.value, share(stage, done));
      if (stage !== said) { said = stage; line.textContent = status.textContent = say(LINES[stage] ?? 'reading'); }
    };
    const message = { kind, password: book.password, fonts };
    let answer = await ask({ ...message, quick: true }, bytes, step);
    bytes = null;
    // too few old words on the first pages to tell: the whole book is asked before anything is said of it
    if (!answer.whole && kind === 'pdf' && !reads(answer.result)) {
      bar.value = 0;
      answer = await ask(message, new Uint8Array(await book.file.arrayBuffer()), step);
    }
    if (mine !== run) return;
    const r = answer.result;
    if (!reads(r)) throw { why: whyNot(r, kind), fonts: names(r.facts?.bare.length ? r.facts.bare : r.fonts) };
    busy.hidden = true;
    const view = show(r, { kind, name: book.file.name, pages: answer.pages });
    if (r.facts.bare.length) missing(r.facts.bare);
    if (answer.whole || kind === 'docx') { halt(); view.found(r, answer.pages); return; }
    if (answer.pages > ROOM) { halt(); view.failed('restLong'); return; }
    try {
      const all = await ask(message, new Uint8Array(await book.file.arrayBuffer()), (stage, done) => view.counting(share(stage, done)));
      if (mine !== run) return;
      halt();
      if (!reads(all.result)) { view.failed(); return; }
      view.again(all.result);
      view.found(all.result, all.pages);
    } catch { if (mine === run) { halt(); view.failed(); } }
  } catch (err) {
    if (mine !== run) return;
    halt();
    trouble(err?.why ?? 'broken', { fonts: err?.fonts ?? '' });
  }
}

const names = (list) => new Intl.ListFormat(DATA.lang, { type: 'unit', style: 'long' }).format(list.slice(0, 4));

/** Another script's font can be read as Hindi of a sort: then nearly every word is one to check, and none is shown. */
const reads = (r) => r.state === 'read' && r.toCheck <= 0.6 * r.words;

/** Shree-Lipi and the DV-TT family name the script in the font's name: SHREE-GUJ-0768, TM-TTVALLUVAR. */
const OTHER = /shree[-_ ]?(guj|ben|ban|tam|tel|kan|mal|ori|pun|gur|asm)|^(gj|bn|tm|tl|kn|ml|or|pn|as)[-_ ]?tt/i;

/** Why there is nothing to show, from what the file is made of. */
function whyNot(r, kind) {
  const f = r.facts;
  if (r.state === 'read') return 'nowords';
  if (!f || !f.letters) return kind === 'pdf' ? 'scan' : 'empty';
  if (f.deva + f.other > 0.3 * (f.deva + f.other + f.latin)) return 'unicode';
  if (r.why === 'nofont' && f.bare.length) return f.bare.every((n) => OTHER.test(n)) ? 'script' : 'nofont';
  return r.state === 'unreadable' && f.latin < 0.5 * f.letters ? 'nowords' : 'noold';
}

/* ------------------------------------------------ when it did not work */

function home() {
  held = null;
  document.body.classList.remove('has-file');
  busy.hidden = note.hidden = true;
  status.textContent = '';
  void sample();
}

function trouble(why, values = {}) {
  busy.hidden = bench.hidden = true;
  status.textContent = '';
  if (why === 'font') held = null;
  const h = el('h2', say(`no.${why}.h`), { tabindex: '-1' });
  const box = el('div.trouble', [h, el('p', say(`no.${why}.p`, { ...DATA.limits, ...values }))]);
  if (why === 'locked') {
    const field = el('input', null, { type: 'password', autocomplete: 'off', required: '' });
    box.append(el('form', [el('label', [say('password'), field]), el('button.btn', say('open'), { type: 'submit' })], { onsubmit: (e) => { e.preventDefault(); if (held) void read({ ...held, password: field.value }); } }));
    if (held?.password) box.append(el('p', say('wrongPassword'), { role: 'alert' }));
  }
  box.append(el('div.acts', [
    why === 'nofont' ? button('btn', say('addFont'), () => input.click()) : why === 'locked' ? null : button('btn', say('another'), () => input.click()),
    button('plain', say('backSample'), () => { home(); scrollTo(0, 0); }),
  ]));
  note.replaceChildren(box);
  note.hidden = false;
  document.body.classList.add('has-file');
  h.focus();
  scrollTo(0, 0);
}
function missing(fonts) {
  note.replaceChildren(el('div.trouble', [el('p', say('missing', { fonts: names(fonts) })), el('div.acts', [button('btn-ghost', say('addFont'), () => input.click())])]));
  note.hidden = false;
}

/* ------------------------------------------------ the pages, and the word in hand */

const SVG = 0, WIDE = 430, HIGH = 620;
/** Letters of an ordinary font a Word file does not carry have no outline; the browser's own stand in for them. */
const drawn = (s) => s && s[2 + SVG];

/** A Word file has no pages: its words are set here, in the file's own letters. */
function setPages(d) {
  const M = 32, SIZE = 14, LEAD = 27;
  let x = M, y = HIGH - M - SIZE, no = 1;
  const down = () => { x = M; y -= LEAD; if (y < M) { y = HIGH - M - SIZE; no++; } };
  const wide = (g, k) => ((d.shape[g[k]].get(g[k + 1])?.[1] ?? 500) * SIZE) / 1000;
  for (const p of d.paras) {
    x = M + 16;
    for (const i of p) {
      const g = d.words[i].g;
      let w = 0;
      for (let k = 0; k < g.length; k += 5) w += wide(g, k);
      if (x + w > WIDE - M && x > M) down();
      d.words[i].page = no;
      for (let k = 0; k < g.length; k += 5) { g[k + 2] = x; g[k + 3] = y; g[k + 4] = SIZE; x += wide(g, k); }
      x += SIZE * 0.3;
    }
    down();
  }
  d.pages = Array.from({ length: Math.max(...d.words.map((w) => w.page), 1) }, (_, i) => [i + 1, 0, 0, WIDE, HIGH]);
}

function prepare(shown, kind) {
  const d = { ...shown, kind, shape: shown.fonts.map((f) => new Map(f.shapes.map((s) => [s[0], s]))), paths: new Map() };
  if (kind === 'docx') setPages(d);
  const at = new Map(d.pages.map((p, i) => [p[0], i]));
  d.lines = d.pages.map(() => []);
  for (const p of d.paras) {
    let here = -1;
    for (const w of p) {
      const n = at.get(d.words[w].page);
      if (n === undefined) continue;
      if (n !== here) { d.lines[n].push([]); here = n; }
      d.lines[n].at(-1).push(w);
    }
  }
  return d;
}

/** Shows a result; gives back what the reading of the whole book has to say to it. */
function show(r, about) {
  const isSample = !about;
  let d = prepare(r.shown, about?.kind ?? 'pdf'), page = 0, hand = -1;
  const lang = r.language ?? 'hi';

  const print = el('canvas', null, { 'aria-hidden': 'true' }), raw = el('b.raw', '', { translate: 'no' }), text = el('b.deva', '', { lang, translate: 'no' });
  const ways = el('div.ways', [
    el('div', [el('span', say('printed')), print]), el('div', [el('span', say('inFile')), raw]), el('div', [el('span', say('rescued')), text]),
  ]);
  const where = el('span', ''), prev = button('arr', [el('span.arr-i', '\u2190')], () => turn(page - 1)), next = button('arr', [el('span.arr-i', '\u2192')], () => turn(page + 1));
  prev.setAttribute('aria-label', say('prev')); next.setAttribute('aria-label', say('next'));
  const check = button('next', '', () => {
    const n = d.words.length;
    for (let i = 1; i <= n; i++) { const w = (Math.max(hand, -1) + i) % n; if (d.words[w].q) { go(w); status.textContent = `${d.words[w].t}, ${say('toCheck')}`; return; } }
  });
  const told = el('p.told', '', { role: 'status' });
  const all = () => `${d.paras.map((p) => p.map((w) => d.words[w].t).join(' ')).join('\n')}\n`;
  const copy = button('copy', say('copy'), async () => {
    try { await navigator.clipboard.writeText(all()); told.textContent = say('copied'); } catch { told.textContent = say('copyFailed'); }
  });
  const save = button('save', say('save'), () => {
    // the mark at its head tells Notepad and Word that the file is Unicode
    const a = el('a', null, { href: URL.createObjectURL(new Blob(['\ufeff', all()], { type: 'text/plain;charset=utf-8' })), download: `${(about?.name ?? 'sample').replace(/\.\w+$/, '')} unicode.txt` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  });
  const sheet = el('canvas', null, { role: 'img', 'aria-label': say(d.kind === 'docx' ? 'wordCap' : 'pageCap') }), lit = el('i.lit', null, { hidden: '' });
  const box = el('div.read', [], { tabindex: '0', role: 'group', 'aria-label': say('textAria'), lang, dir: 'ltr' });
  const many = about ? (d.kind === 'docx' ? say('firstWords', { n: d.words.length }) : say('firstPages', { n: d.pages.length })) : '';
  const partOnly = about && (d.kind === 'docx' ? d.words.length < r.words : d.pages.length < about.pages);
  const head = el('p', isSample ? say('sample') : [el('b', about.name, { dir: 'auto' }), partOnly ? ` ${many}` : ''], { tabindex: '-1' });
  const whole = isSample ? null : el('section.card.whole', [], { 'aria-labelledby': 'whole-h' });

  bench.replaceChildren(
    el('div.bench-head', [head, isSample ? null : button('plain', say('backSample'), () => { halt(); home(); scrollTo(0, 0); })]),
    el('div.bench', [ways, el('div.tools', [el('div.pager', [prev, where, next]), check, copy, save, told]),
      el('div.desk', [el('figure', [el('figcaption', say('textCap')), box]), el('figure.print', [el('figcaption', say(d.kind === 'docx' ? 'wordCap' : 'pageCap')), el('div.sheet', [sheet, lit])])])]),
    el('p.small', say(isSample ? 'credit' : d.kind === 'docx' ? 'set' : 'drawn')),
    ...(whole ? [whole] : []),
  );
  bench.hidden = false;

  const path = (f, s) => { const k = `${f} ${s[0]}`; let p = d.paths.get(k); if (!p) d.paths.set(k, (p = new Path2D(s[2]))); return p; };
  /** Draws words in their own letters: k pixels to the point, (left, foot) at the lower left corner. */
  function draw(ctx, words, k, left, foot, height) {
    for (const w of words) for (let g = w.g, i = 0; i < g.length; i += 5) {
      const s = d.shape[g[i]].get(g[i + 1]), e = (k * g[i + 4]) / 1000;
      ctx.setTransform(e, 0, 0, -e, (g[i + 2] - left) * k, height - (g[i + 3] - foot) * k);
      if (drawn(s)) ctx.fill(path(g[i], s));
      else if (d.kind === 'docx' && g[i + 1] > 32) { ctx.scale(1, -1); ctx.font = '900px Georgia, serif'; ctx.fillText(String.fromCodePoint(g[i + 1]), 0, 0); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  /** The box a word fills, in the page's points. */
  function boxOf(w) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let g = w.g, i = 0; i < g.length; i += 5) {
      const s = d.shape[g[i]].get(g[i + 1]), e = g[i + 4] / 1000, [a, b, c, h] = drawn(s) ? s.slice(3) : [0, 0, s?.[1] || 400, 600];
      x0 = Math.min(x0, g[i + 2] + a * e); x1 = Math.max(x1, g[i + 2] + c * e); y0 = Math.min(y0, g[i + 3] + b * e); y1 = Math.max(y1, g[i + 3] + h * e);
    }
    return [x0, y0, x1, y1];
  }
  const sharp = () => Math.min(2.5, Math.max(1, devicePixelRatio || 1));
  const wordsOf = (n) => d.lines[n].flat();

  function drawSheet() {
    const [, left, foot, wide, high] = d.pages[page], css = sheet.parentNode.clientWidth;
    if (!css || !(wide > 0) || !(high > 0)) return;
    // no page, however odd its shape, may ask for more dots than a phone can hold
    const k = Math.min((css * sharp()) / wide, Math.sqrt(6e6 / (wide * high)));
    sheet.width = Math.max(1, Math.round(wide * k)); sheet.height = Math.max(1, Math.round(high * k));
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = getComputedStyle(sheet).color;
    draw(ctx, wordsOf(page).map((w) => d.words[w]), k, left, foot, sheet.height);
  }
  /** Characters with no picture of their own are shown as a box. */
  const seen = (s) => s.replace(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/g, '\u25a1') || '\u25a1';

  function pick(w) {
    hand = w;
    box.querySelector('.on')?.classList.remove('on');
    const x = d.words[w], k = sharp();
    lit.hidden = !x;
    raw.textContent = x ? seen(x.raw) : '';
    text.textContent = x ? x.t : '';
    print.width = print.clientWidth * k; print.height = print.clientHeight * k;
    if (!x) return;
    box.querySelector(`[data-w="${w}"]`)?.classList.add('on');
    const [x0, y0, x1, y1] = boxOf(x), [, left, foot, wide, high] = d.pages[page], pc = (v, of) => `${(100 * v) / of}%`;
    lit.style.left = pc(x0 - left - 1.5, wide); lit.style.width = pc(x1 - x0 + 3, wide);
    lit.style.top = pc(high - (y1 - foot) - 1.5, high); lit.style.height = pc(y1 - y0 + 3, high);
    const ctx = print.getContext('2d'), size = Math.min(print.width / (x1 - x0 + 1), print.height / (y1 - y0 + 1), (34 * k) / (x.g[4] || 12));
    ctx.fillStyle = getComputedStyle(print).color;
    const rtl = document.documentElement.dir === 'rtl', spare = print.width / size - (x1 - x0);
    draw(ctx, [x], size, rtl ? x0 - spare : x0, y0 - (print.height / size - (y1 - y0)) / 2, print.height);
  }
  function turn(n, w) {
    page = Math.max(0, Math.min(d.pages.length - 1, n));
    where.textContent = say('page', { n: d.pages[page][0], of: about?.pages || d.pages.length });
    prev.disabled = page === 0; next.disabled = page === d.pages.length - 1;
    const left = d.words.reduce((a, x) => a + (x.q ? 1 : 0), 0);
    check.textContent = left ? say('check', { n: left }) : say('checkNone'); check.disabled = !left;
    box.replaceChildren(...d.lines[page].map((p) => {
      const e = el('p', []);
      for (const i of p) { const x = d.words[i]; e.append(el(x.q ? 'mark' : 'span', x.t, { 'data-w': String(i), title: x.q ? say('toCheck') : null }), ' '); }
      return e;
    }));
    if (!box.firstChild) box.append(el('p', say('noWords'), { lang: DATA.lang }));
    box.scrollTop = 0;
    drawSheet();
    const own = wordsOf(page);
    pick(w ?? own.find((i) => d.words[i].old && d.words[i].t.length > 5) ?? own[0] ?? -1);
  }
  /** To a word, on whatever page it stands. */
  function go(w) {
    const n = d.lines.findIndex((l) => l.some((p) => p.includes(w)));
    if (n < 0) return;
    if (n !== page) turn(n, w); else pick(w);
    const s = box.querySelector('.on');
    if (!s) return;
    // on a laptop the text scrolls in its own box and the page stays still
    if (box.scrollHeight > box.clientHeight + 4) box.scrollTop = s.offsetTop - box.clientHeight / 3;
    else s.scrollIntoView({ block: 'center' });
  }
  box.addEventListener('click', (e) => { const s = e.target.closest('[data-w]'); if (s) pick(+s.dataset.w); });
  box.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by && !e.altKey && !e.ctrlKey && !e.metaKey && d.words[hand + by]) { e.preventDefault(); go(hand + by); const x = d.words[hand]; status.textContent = x.q ? `${x.t}, ${say('toCheck')}` : x.t; }
  });
  sheet.addEventListener('click', (e) => {
    const r = sheet.getBoundingClientRect(), [, left, foot, wide, high] = d.pages[page];
    const x = ((e.clientX - r.left) / r.width) * wide + left, y = high - ((e.clientY - r.top) / r.height) * high + foot;
    const w = wordsOf(page).find((i) => { const b = boxOf(d.words[i]); return x > b[0] - 2 && x < b[2] + 2 && y > b[1] - 3 && y < b[3] + 3; });
    if (w !== undefined) pick(w);
  });
  let width = 0;
  show.watch?.disconnect();
  show.watch = new ResizeObserver(() => { const w = sheet.parentNode.clientWidth; if (w && w !== width) { width = w; drawSheet(); pick(hand); } });
  show.watch.observe(sheet.parentNode);
  turn(0);

  if (isSample) return null;
  status.textContent = say('done');
  head.focus({ preventScroll: true });
  scrollTo(0, 0);

  const counts = el('div'), bar = el('progress', null, { max: '1', value: '0', 'aria-label': say('whole') }), line = el('p.counting', '');
  whole.append(el('h2', say('whole'), { id: 'whole-h' }), counts, bring());
  const list = (rows) => el('dl', rows.filter(([, n]) => n > 0).map(([k, n]) => el('div', [el('dt', say(k)), el('dd', num(n))])));
  return {
    counting(done) {
      if (!bar.isConnected) counts.replaceChildren(list([['pages', about.pages]]), line, bar, button('plain', say('stop'), () => { halt(); counts.replaceChildren(list([['pages', about.pages]]), el('p.counting', say('stopped'))); }));
      bar.value = Math.max(bar.value, done);
      line.textContent = say('counting', { p: Math.floor(100 * bar.value) });
    },
    failed(line = 'restFailed') { counts.replaceChildren(list([['pages', about.pages]]), el('p.counting', say(line))); },
    found(all, pages) {
      counts.replaceChildren(list([['pages', d.kind === 'pdf' ? pages : 0], ['words', all.words], ['toCheckWords', all.toCheck]]), el('p.small', say(all.toCheck > 0.25 * all.words ? 'rough' : 'honest')));
    },
    /** The whole book teaches the reader more than ten pages do: the pages shown are put right by it, in place. */
    again(all) {
      const was = d.words[hand], old = d.pages[page][0];
      d = prepare(all.shown, d.kind);
      const n = Math.max(0, d.pages.findIndex((p) => p[0] === old));
      const same = was ? d.words.findIndex((x) => x.page === was.page && x.g[2] === was.g[2] && x.g[3] === was.g[3]) : -1, top = box.scrollTop;
      turn(n, same < 0 ? undefined : same);
      box.scrollTop = top;
    },
  };
}

/* ------------------------------------------------ on to the studio */

/* The studio is the same site, so it can read what this page keeps in the browser: the file, in a database of its own,
 * and a line that says it is there. studio/src/import/bring.ts offers it, and deletes it. */
const KEPT = { db: 'beuk-bring', store: 'book', line: 'beuk.bring.v1', day: 86_400_000 };

function kept(work) {
  return new Promise((done, fail) => {
    const open = indexedDB.open(KEPT.db, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(KEPT.store);
    open.onerror = open.onblocked = () => fail(open.error);
    open.onsuccess = () => {
      const db = open.result, tx = db.transaction(KEPT.store, 'readwrite');
      tx.oncomplete = () => { db.close(); done(); };
      tx.onabort = tx.onerror = () => { db.close(); fail(tx.error); };
      try { work(tx.objectStore(KEPT.store)); } catch (e) { fail(e); tx.abort(); }
    };
  });
}

function bring() {
  const go = el('a.btn', say('bring'), { href: '/studio?signup&then=bring' }), told = el('p.small', say('bringKeep'), { role: 'status' });
  go.addEventListener('click', async (e) => {
    if (go.dataset.kept || !held) return;
    e.preventDefault();
    try {
      const fonts = await Promise.all(held.fonts.map(async (f) => ({ name: f.name.replace(/\.\w+$/, ''), data: new Uint8Array(await f.arrayBuffer()) })));
      // the line first: a file is never kept without the line that has it deleted
      localStorage.setItem(KEPT.line, JSON.stringify({ name: held.file.name, at: Date.now() }));
      await kept((s) => s.put({ file: held.file, fonts }, 'book'));
      // the studio opens in the language of this page, unless this browser already has one chosen there
      if (DATA.lang !== 'en' && !localStorage.getItem('beuk.uiLang.v1')) localStorage.setItem('beuk.uiLang.v1', DATA.lang);
      location.assign(go.href);
    } catch {
      // no room, or a private window that keeps nothing: nor is a book from an earlier press left behind
      try { localStorage.removeItem(KEPT.line); } catch { /* no storage at all */ }
      await kept((s) => s.delete('book')).catch(() => {});
      go.dataset.kept = 'no';
      go.href = '/studio?signup';
      go.textContent = say('openBeuk');
      told.textContent = say('bringFailed');
    }
  });
  return el('div', [el('p', `${say('bringHow')}${DATA.trialDays > 0 ? ` ${say('bringTrial', { n: DATA.trialDays })}` : ''}`), go, told]);
}
/** A book nobody came to fetch for a day is deleted. */
try {
  const line = localStorage.getItem(KEPT.line);
  if (line && !(Date.now() - JSON.parse(line).at < KEPT.day)) { localStorage.removeItem(KEPT.line); kept((s) => s.delete('book')).catch(() => {}); }
} catch { /* nothing is kept in this window */ }

/* ------------------------------------------------ the sample */

let ready = null;
async function sample() {
  const mine = run;
  try { ready ??= (await import(DATA.sample)).default; } catch { return; } // without it the page still takes a file
  if (mine === run && busy.hidden && note.hidden) show(ready);
}

let crashed = false;
try { crashed = sessionStorage.getItem(BUSY) === '1'; } catch { /* as above */ }
mark(false);
if (crashed) trouble('memory'); else void sample();
