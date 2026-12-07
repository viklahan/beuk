/* The blog desk's editor (tools/blogeditor.spec, slice 2), the one script of /edit/<slug>. It reads the draft, holds
   it as the editor's document, and saves it back to the draft's folder a moment after each change: every save
   re-checks, through docToText, that each block the writer did not touch is written back byte for byte, and the desk
   re-runs the article rules on what it saved. */
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { EditorState, type Command, type Transaction } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseArticle, type FrontLine } from '../article.js';
import { closerPlugin, leaveList, placed } from './blocks.js';
import { articleToDoc, docToText } from './convert.js';
import { setFront } from './front.js';
import { BOLD, CODE, ITALIC, toggleOf } from './marks.js';
import { Panels } from './panels.js';
import { schema } from './schema.js';
import { Sheet } from './sheet.js';
import { h, type Check, type Ctx } from './ui.js';
import { BreakView, LockedView, PictureView, placeholders, SourcesView } from './views.js';

const token = document.querySelector('meta[name="desk-token"]')?.getAttribute('content') ?? '';
const root = document.getElementById('ed')!;
const slug = root.dataset.slug!;
const statusEl = document.getElementById('ed-status')!;
const nameEl = document.getElementById('ed-name')!;
const undoBtn = document.getElementById('ed-undo') as HTMLButtonElement;
const redoBtn = document.getElementById('ed-redo') as HTMLButtonElement;
const api = (rest = '') => `/api/draft/${slug}${rest}`;
const headers = (type?: string): Record<string, string> => ({ 'x-desk-token': token, ...(type ? { 'content-type': type } : {}) });

function say(words: string, kind: 'ok' | 'problem' | 'busy' = 'ok', ...more: globalThis.Node[]): void {
  statusEl.className = `ed-status ${kind}`;
  statusEl.replaceChildren(words, ...more);
}

const hardBreak: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if (!$from.parent.inlineContent || !$from.parent.canReplaceWith($from.index(), $from.index(), schema.nodes.hard_break)) return false;
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
  return true;
};

async function open(): Promise<void> {
  let got: { text: string; version: string; published: boolean; checks: Check[]; categories?: string[]; says?: string };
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
  const changed = () => {
    if (stopped) return;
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
    say('Saving…', 'busy');
    saving = (async () => {
      try {
        const r = await fetch(api(), { method: 'POST', headers: headers('application/json'), body: JSON.stringify({ text, version }) });
        const j = await r.json();
        if (r.ok) {
          version = j.version;
          checks = j.checks;
          lastText = text;
          savedAt = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
          if (!again) {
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
        say(j.says ?? `Not saved (${r.status}).`, 'problem');
        return false;
      } catch {
        say('Not saved: the desk is not answering. Your changes are still on this page, and are saved when it answers.', 'problem');
        timer = setTimeout(() => void save(), 5000);
        return false;
      }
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
      try {
        const r = await fetch(api(`/picture${lead ? '?lead=1' : ''}`), { method: 'POST', headers: headers(file.type || 'application/octet-stream'), body: file });
        const j = await r.json();
        return r.ok ? j : (j.says ?? `The picture was not made (${r.status}).`);
      } catch {
        return 'The desk is not answering: the picture was not made.';
      }
    },
    async move(to: string) {
      if (dirty && !(await save())) return 'The draft is not saved, so its address was not changed.';
      const r = await fetch(api('/address'), { method: 'POST', headers: headers('application/json'), body: JSON.stringify({ to }) });
      const j = await r.json();
      if (!r.ok) return j.says ?? `The address was not changed (${r.status}).`;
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
    handlePaste(v, event) {
      const files = pictures(event.clipboardData);
      if (!files.length) return false;
      ctx.picture(indexAt(v.state.selection.from), files[0]);
      return true;
    },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged) changed();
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

  sheet.attach(ctx);
  const panels = new Panels(ctx, document.getElementById('ed-sections')!, document.getElementById('ed-inspector')!);
  sheet.drawHead();
  sheet.update();
  panels.refresh();
  say(got.published ? 'A copy of the published article. Changes save to the draft only.' : 'Changes save as you write.', 'ok');
}

void open();
