/* The blog desk's editor (tools/blogeditor.spec, slice 2), the one script of /edit/<slug>. It reads the draft, holds
   it as the editor's document, and saves it back to the draft's folder a moment after each change: every save
   re-checks, through docToText, that each block the writer did not touch is written back byte for byte, and the desk
   re-runs the article rules on what it saved. */
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseArticle, type FrontLine } from '../article.js';
import { closerPlugin, findWords, leaveList, oneLinePaste, placed } from './blocks.js';
import { articleToDoc, docToText } from './convert.js';
import { setFront } from './front.js';
import { BOLD, CODE, ITALIC, toggleOf } from './marks.js';
import { Panels, words } from './panels.js';
import { schema } from './schema.js';
import { Sheet } from './sheet.js';
import { keepSources } from './sources.js';
import { h, type Check, type Ctx } from './ui.js';
import { mountColumns } from './columns.js';
import { BreakView, LockedView, PairView, PictureView, placeholders, SourcesView } from './views.js';

let token = document.querySelector('meta[name="desk-token"]')?.getAttribute('content') ?? '';
const root = document.getElementById('ed')!;
const slug = root.dataset.slug!;
const statusEl = document.getElementById('ed-status')!;
const nameEl = document.getElementById('ed-name')!;
const undoBtn = document.getElementById('ed-undo') as HTMLButtonElement;
const redoBtn = document.getElementById('ed-redo') as HTMLButtonElement;
const wordsEl = document.getElementById('ed-words');
const focusBtn = document.getElementById('ed-focus') as HTMLButtonElement | null;
const publishEl = document.getElementById('ed-publish');
const api = (rest = '') => `/api/draft/${slug}${rest}`;
const headers = (type?: string): Record<string, string> => ({ 'x-desk-token': token, ...(type ? { 'content-type': type } : {}) });

/** Each run of the desk has its own token. After `npm run desk` is run again, the page takes the new one from its own
 *  address (only a page of the desk's origin can read it, as at first load). True when it changed. */
async function freshToken(): Promise<boolean> {
  try {
    const html = await (await fetch(location.pathname)).text();
    const next = /<meta name="desk-token" content="([0-9a-f]+)"/.exec(html)?.[1];
    if (!next || next === token) return false;
    token = next;
    return true;
  } catch {
    return false;
  }
}

/** One of the editor's own requests; refused for its token (the desk was started again), sent once more with the new one. */
async function ask(rest: string, method: string, type?: string, body?: string | Blob): Promise<Response> {
  const go = () => fetch(api(rest), { method, headers: headers(type), body });
  const r = await go();
  return r.status === 403 && (await freshToken()) ? go() : r;
}

/** A reply's JSON, or null when the desk answered with something else (an error page). */
async function replyOf(r: Response): Promise<Record<string, any> | null> {
  try {
    return await r.json();
  } catch {
    return null;
  }
}

function say(words: string, kind: 'ok' | 'problem' | 'busy' = 'ok', ...more: globalThis.Node[]): void {
  statusEl.className = `ed-status ${kind}`;
  statusEl.replaceChildren(words, ...more);
}

/** The bar's length: words as the Article panel counts them, and minutes at 200 words a minute (as the School counts). */
function tally(doc: Parameters<typeof words>[0]): void {
  if (!wordsEl) return;
  const n = words(doc);
  wordsEl.textContent = `${n.toLocaleString('en-GB')} ${n === 1 ? 'word' : 'words'} · ${Math.max(1, Math.ceil(n / 200))} min read`;
}

/** Publish… says how many of the article rules the last save did not keep, so the Checks need not be opened for it. */
function publishLabel(checks: Check[]): void {
  if (!publishEl) return;
  // the desk's "could not run" carries no rule letter: no count is true then
  const failed = checks.some((c) => c.rule === '') ? 0 : checks.filter((c) => c.status === 'fail').length;
  publishEl.textContent = failed ? `Publish… (${failed} to fix)` : 'Publish…';
  publishEl.classList.toggle('fixes', failed > 0);
}

const hardBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.inlineContent || !$from.parent.canReplaceWith($from.index(), $from.index(), schema.nodes.hard_break)) return false;
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
  return true;
};

async function open(): Promise<void> {
  let got: { text: string; version: string; published: boolean; pagePlaced?: boolean; checks: Check[]; categories?: string[]; says?: string };
  try {
    const r = await fetch(api(), { headers: headers() });
    got = await r.json();
    if (!r.ok) return say(got.says ?? `The draft could not be opened (${r.status}).`, 'problem');
  } catch {
    return say('The desk is not answering. Start it again and reload this page.', 'problem');
  }
  let article;
  try {
    article = parseArticle(got.text);
  } catch (e) {
    return say(`This draft cannot be edited: ${(e as Error).message}`, 'problem');
  }
  const loaded = articleToDoc(article);
  let front: FrontLine[] = article.front;
  let version = got.version;
  let checks = got.checks;
  let lastText = got.text;

  // ---------------------------------------------------------------- saving
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<boolean> | null = null;
  let again = false;
  let dirty = false;
  let stopped = false;
  let leaving = false;
  let savedAt = '';
  // every change counts: a save's answer marks the page saved only when no change came while it was on its way
  let edits = 0;
  const changed = () => {
    if (stopped) return;
    edits += 1;
    dirty = true;
    say('Not saved yet…', 'busy');
    clearTimeout(timer);
    timer = setTimeout(() => void save(), 800);
  };
  async function save(): Promise<boolean> {
    clearTimeout(timer);
    if (stopped) return false;
    if (saving) {
      again = true;
      return saving;
    }
    const out = docToText(view.state.doc, front, loaded);
    if (out.text === null) {
      say(out.problems.join(' '), 'problem');
      return false;
    }
    if (out.text === lastText) {
      dirty = false;
      say(savedAt ? `Saved at ${savedAt}` : 'No changes yet', 'ok');
      return true;
    }
    const text = out.text;
    const at = edits;
    say('Saving…', 'busy');
    saving = (async () => {
      let r: Response;
      try {
        r = await ask('', 'POST', 'application/json', JSON.stringify({ text, version }));
      } catch {
        say('Not saved: the desk is not answering. Your changes are still on this page, and are saved when it answers.', 'problem');
        timer = setTimeout(() => void save(), 5000);
        return false;
      }
      const j = await replyOf(r);
      if (!j) {
        // an error page, not the desk's word on the save: not retried over a version that may be stale by now
        say(`Not saved: the desk answered with an error (${r.status}). Your changes are still on this page; the desk's window may say why.`, 'problem');
        return false;
      }
      if (r.ok) {
        version = j.version;
        checks = j.checks;
        publishLabel(checks);
        lastText = text;
        savedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        if (!again && edits === at) {
          dirty = false;
          say(`Saved at ${savedAt}`, 'ok');
        }
        panels.refresh();
        return true;
      }
      if (r.status === 409) {
        stopped = true;
        view.setProps({ editable: () => false });
        // the page has said nothing was saved here: its own Reload asks nothing more (the browser's own still asks)
        say(j.says, 'problem', h('button', { type: 'button', class: 'ed-btn', onclick: () => { leaving = true; location.reload(); } }, 'Reload'));
        return false;
      }
      if (r.status === 403) {
        // refused again with a fresh token: not this desk's page any more (or the desk is another one)
        stopped = true;
        say('Not saved: the desk running now does not take this page\'s changes. Copy any words you need, then open the article from the desk again.', 'problem');
        return false;
      }
      say(j.says ?? `Not saved (${r.status}).`, 'problem');
      return false;
    })();
    const ok = await saving;
    saving = null;
    if (again) {
      again = false;
      return save();
    }
    return ok;
  }
  window.addEventListener('beforeunload', (e) => {
    if (!leaving && (dirty || saving)) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty) void save();
  });

  // ---------------------------------------------------------------- the editor
  const sheet = new Sheet(document.getElementById('ed-sheet')!);
  const ctx = {
    slug,
    published: got.published,
    pagePlaced: got.pagePlaced === true,
    categories: got.categories ?? [],
    front: () => front,
    setFront(key: string, value: string) {
      const next = setFront(front, key, value);
      if (next === front || JSON.stringify(next) === JSON.stringify(front)) return;
      front = next;
      if (key === 'title') nameEl.textContent = value || slug;
      sheet.drawHead();
      panels.refresh();
      changed();
    },
    checks: () => checks,
    run(tr: Transaction | string | null | undefined) {
      if (!tr) return false;
      if (typeof tr === 'string') {
        say(tr, 'problem');
        return false;
      }
      view.dispatch(tr);
      return true;
    },
    say,
    url: (file: string) => `/draft/${slug}/${file}`,
    async upload(file: Blob, lead: boolean) {
      let r: Response;
      try {
        r = await ask(`/picture${lead ? '?lead=1' : ''}`, 'POST', file.type || 'application/octet-stream', file);
      } catch {
        return 'The desk is not answering: the picture was not made.';
      }
      const j = await replyOf(r);
      return r.ok && j ? (j as { file: string; width: number; height: number }) : (j?.says ?? `The picture was not made (${r.status}).`);
    },
    async move(to: string) {
      if (dirty && !(await save())) return 'The draft is not saved, so its address was not changed.';
      let r: Response;
      try {
        r = await ask('/address', 'POST', 'application/json', JSON.stringify({ to }));
      } catch {
        return 'The desk is not answering: the address was not changed.';
      }
      const j = await replyOf(r);
      if (!r.ok || !j) return j?.says ?? `The address was not changed (${r.status}).`;
      leaving = true; // saved above: the move itself asks nothing more
      location.href = `/edit/${j.slug}`;
      return null;
    },
    palette: (index: number, anchor: HTMLElement) => sheet.palette(index, anchor),
    picture: (index: number, file?: File) => sheet.picture(index, file),
    leadChanged: () => {
      sheet.leadChanged();
      panels.leadChanged();
    },
  } as Omit<Ctx, 'view'> as Ctx;

  const state = EditorState.create({
    doc: loaded.doc, // the very nodes the save checks as untouched
    plugins: [
      history(),
      keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo, 'Mod-b': toggleOf(BOLD), 'Mod-i': toggleOf(ITALIC), 'Mod-`': toggleOf(CODE), 'Shift-Enter': hardBreak, Enter: leaveList }),
      keymap(baseKeymap),
      closerPlugin(),
      keepSources(() => say('The Sources section is changed in the Sources panel, on the right: it cannot be typed over or deleted here.', 'problem')),
      placeholders(),
    ],
  });
  const indexAt = (pos: number | undefined) => {
    const blocks = placed(view.state.doc).filter((b) => b.node.type !== schema.nodes.sources);
    if (pos === undefined) return blocks.length;
    const b = blocks.find((x) => x.pos <= pos && pos <= x.pos + x.node.nodeSize);
    return b ? b.index + 1 : blocks.length;
  };
  const pictures = (list: DataTransfer | null) => [...(list?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  const view = new EditorView({ mount: sheet.body }, {
    state,
    attributes: { 'aria-label': 'The article', spellcheck: 'true' },
    nodeViews: {
      picture: (node) => new PictureView(node, ctx),
      picture_pair: (node) => new PairView(node, ctx),
      hr: (node) => new BreakView(node),
      sources: (node) => new SourcesView(node),
      locked: (node) => new LockedView(node),
    },
    // a picture file dropped on the sheet goes after the block it lands on; pasted, after the cursor's block
    handleDrop(v, event, _slice, moved) {
      const files = pictures(event.dataTransfer);
      if (moved || !files.length) return false;
      event.preventDefault();
      ctx.picture(indexAt(v.posAtCoords({ left: event.clientX, top: event.clientY })?.pos), files[0]);
      return true;
    },
    handlePaste(v, event, slice) {
      const files = pictures(event.clipboardData);
      if (files.length) {
        ctx.picture(indexAt(v.state.selection.from), files[0]);
        return true;
      }
      // in a table's cell or caption, what is pasted goes in as one line: blocks there would split the table
      const line = oneLinePaste(slice, v.state.selection.$from);
      if (line === slice) return false;
      v.dispatch(v.state.tr.replaceSelection(line).scrollIntoView().setMeta('paste', true));
      return true;
    },
    dispatchTransaction(tr) {
      const before = view.state.doc;
      view.updateState(view.state.apply(tr));
      // a change a plugin refused leaves the document as it was: nothing to save, and its refusal stays on show
      if (view.state.doc !== before) {
        changed();
        tally(view.state.doc);
      }
      undoBtn.disabled = !undoDepth(view.state);
      redoBtn.disabled = !redoDepth(view.state);
      sheet.update();
      panels.refresh();
    },
  });
  ctx.view = view;
  // a file dropped anywhere else on the page must not open it in place of the editor
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (e) => {
      if ((e as DragEvent).dataTransfer?.types.includes('Files')) e.preventDefault();
    });
  }
  undoBtn.addEventListener('click', () => {
    undo(view.state, view.dispatch);
    view.focus();
  });
  redoBtn.addEventListener('click', () => {
    redo(view.state, view.dispatch);
    view.focus();
  });

  // Focus: the sections and the side panel go, and the page sits alone; pressed again, they come back
  focusBtn?.addEventListener('click', () => {
    const on = document.body.classList.toggle('ed-focus');
    focusBtn.setAttribute('aria-pressed', String(on));
    focusBtn.title = on ? 'Bring back the sections and the side panel' : 'Hide the sections and the side panel';
    window.dispatchEvent(new Event('resize')); // the sheet is wider: its toolbar and insert points are placed again
    view.focus();
  });
  // the side columns: drag a grip to resize, fold either away (V, 2026-12-16); the sheet places its toolbar again
  let placing = 0;
  mountColumns(root, () => {
    cancelAnimationFrame(placing);
    placing = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  });
  // a picture dragged over the page shows where it can be let go
  const sheetEl = document.getElementById('ed-sheet')!;
  let over = 0;
  const dropping = (on: boolean) => sheetEl.classList.toggle('ed-dropping', on);
  sheetEl.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    over += 1;
    dropping(true);
  });
  sheetEl.addEventListener('dragleave', () => {
    over = Math.max(0, over - 1);
    if (!over) dropping(false);
  });
  window.addEventListener('drop', () => {
    over = 0;
    dropping(false);
  });
  window.addEventListener('dragend', () => {
    over = 0;
    dropping(false);
  });

  sheet.attach(ctx);
  const panels = new Panels(ctx, document.getElementById('ed-sections')!, document.getElementById('ed-inspector')!);
  sheet.drawHead();
  sheet.update();
  panels.refresh();
  tally(view.state.doc);
  publishLabel(checks);
  say(got.published ? 'A copy of the published article. Changes save to the draft only.' : 'Changes save as you write.', 'ok');
  // opened from a finding on the publish screen: its words, selected (a selection is no change, so nothing saves)
  const find = new URLSearchParams(location.search).get('find');
  const at = find ? findWords(view.state.doc, find) : null;
  if (at) {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at.from, at.to)).scrollIntoView());
    view.focus();
  } else if (find) {
    say('The words that finding quotes are not in one block of the draft: they may have changed since, or the finding is about the whole article.', 'ok');
  }
}

void open();
