/* The demonstration on /aris: three findings on a made-up page, answered with the studio's own buttons. Nothing here
   reads a visitor's book, and nothing is sent or kept. */
const words = JSON.parse(document.getElementById('aris-data').textContent);
const book = document.getElementById('book');
const panel = document.getElementById('panel');
const hello = [...panel.childNodes];
const FINDS = [
  { line: 0, mark: words.mark1, say: words.say1, act: words.do1, fix: (s) => s.replace(words.mark1, '').trim() },
  { line: 1, mark: words.mark2, say: words.say2, act: words.do2, fix: (s) => s.replace(words.mark2, words.fix2) },
  { line: 2, mark: words.mark3, say: words.say3, act: words.do3 },
];
let text = [];
let undo = null;

const el = (tag, cls, content) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (content) e.textContent = content;
  return e;
};
const button = (label, cls, press) => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.addEventListener('click', press);
  return b;
};

function drawPage(find) {
  book.replaceChildren(...text.map((line, i) => {
    const p = el('p');
    const at = find && find.line === i ? line.indexOf(find.mark) : -1;
    if (at < 0) p.textContent = line;
    else p.append(line.slice(0, at), el('mark', '', find.mark), line.slice(at + find.mark.length));
    return p;
  }));
}

function show(...parts) {
  panel.replaceChildren(...parts.filter(Boolean));
  panel.focus({ preventScroll: true });
}

/** The line under her name after an answer: what happened, and the way back. */
function answered(note, before, n) {
  undo = { note, before, n };
}
function drawUndo() {
  if (!undo) return null;
  const { note, before, n } = undo;
  const p = el('p', 'was', note);
  p.append(' ', button(words.undo, 'link', () => { text = before; undo = null; step(n); }));
  return p;
}

function step(n) {
  if (n >= FINDS.length) return end();
  const find = FINDS[n];
  drawPage(find);
  const next = (note, lines) => { answered(note, text, n); text = lines; step(n + 1); };
  const acts = el('div', 'acts');
  acts.append(
    button(find.act, 'btn', () => (find.fix ? next(words.changed, text.map((l, i) => (i === find.line ? find.fix(l) : l))) : edit(n))),
    button(words.fine, 'btn-ghost', () => next(words.left, text)),
  );
  show(drawUndo(), el('p', 'count', words.progress.replace('{n}', n + 1).replace('{all}', FINDS.length)), el('p', 'says', find.say), acts);
}

/** "Let me fix it": the line opens for writing on the page, and she waits. */
function edit(n) {
  const { line } = FINDS[n];
  const box = el('textarea');
  box.rows = 3;
  box.value = text[line];
  box.setAttribute('aria-label', words.edit);
  book.children[line].replaceWith(box);
  const acts = el('div', 'acts');
  acts.append(button(words.done, 'btn', () => {
    const now = text.map((l, i) => (i === line ? box.value.trim() : l));
    answered(now[line] === text[line] ? words.left : words.changed, text, n);
    text = now;
    step(n + 1);
  }));
  show(el('p', 'says', words.hint), acts);
  box.focus();
}

function end() {
  drawPage(null);
  const acts = el('div', 'acts');
  acts.append(button(words.again, 'btn-ghost', () => {
    undo = null;
    text = [words.p1, words.p2, words.p3, words.p4];
    drawPage(null);
    show(...hello);
  }));
  show(drawUndo(), el('p', 'says', words.end), el('p', '', words.endNote), acts);
}

text = [words.p1, words.p2, words.p3, words.p4];
const read = document.getElementById('read');
read.hidden = false;
read.addEventListener('click', () => step(0));
