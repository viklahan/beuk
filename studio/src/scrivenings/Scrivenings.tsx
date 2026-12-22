import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import * as Y from 'yjs';
import { bodyFragment, escKey, sectionByKey, sectionKeys } from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { useMeta } from '../book/hooks';
import type { OutlineRow } from '../book/outlineRows';
import { textArrived, watchBook } from '../book/store';
import { closureIfLoaded } from '../closure/index';
import { activeEditor } from '../editor/active';
import { findEditorScroller } from '../editor/deskComfort';
import { useDeskSpacing } from '../editor/deskSpacing';
import { bookIndent } from '../editor/indent';
import { useKerningState } from '../editor/KerningControl';
import { poemClasses, usePoem } from '../editor/PoemMode';
import { useLocale } from '../i18n/LocaleProvider';
import { imageById, pictureSrc } from '../pictures/pictures';
import { Icon } from '../shell/Icon';
import { pageDom } from './pageDom';
import { setScrivenings, useScrivenings } from './setting';

/* BEUK:scrivenings — the book as one page (roadmap: "Several sections read and edited as one continuous page, each
   still its own section."). 2.0 only.

   - The desk shows every body chapter in book order, each under a rule with its name. The open chapter is the Desk's
     one full editor, at its place; every other chapter is drawn by pageDom, the same words in the same markup, with
     no editor. Clicking a word opens that chapter with the caret at that word, and the page does not move; the arrow
     keys walk from the last line of one chapter to the first of the next, and back.
   - ONE editor, always: Suggest mode, comments, a circle's read-only members, scene cards, the streak and the caret
     readers all belong to the open chapter's editor. A second live editor would write past every one of them.
   - Nothing is joined, moved or written by the view. */

/** The chapters on the page: body sections in book order. A Part is its name alone; a generated page (1.0's
 *  AUTO_TYPES) has no words of its own and is left out. */
export function runRows(rows: OutlineRow[]): OutlineRow[] {
  const auto = closureIfLoaded()?.api.AUTO_TYPES ?? [];
  return rows.filter((r) => r.isSection && r.kind === 'body' && (r.isPart || (r.editable && !auto.includes(r.type))));
}

export function ScriveningsButton({ className, collapse }: { className: string; collapse?: number }) {
  const { t } = useLocale();
  const bk = useBook();
  const on = useScrivenings();
  const flip = () => {
    if (!on) {
      // from a title page or the back matter: the page opens at the first chapter
      const run = runRows(bk.rows).filter((r) => !r.isPart);
      if (run.length && !run.some((r) => r.index === bk.active)) bk.select(run[0]!.index);
    }
    setScrivenings(!on);
  };
  return (
    <button type="button" className={className} data-collapse={collapse} id="btnScrivenings" aria-pressed={on} data-tip={on ? 'scriv.offTitle' : 'scriv.onTitle'} onMouseDown={(e) => e.preventDefault()} onClick={flip}>
      <Icon name="ScrollText" />
      <span className="tl">{t('scriv.mode')}</span>
    </button>
  );
}

/** Where the caret goes in the chapter about to open: at a point of the window, or at the chapter's first or last line. */
type Landing = { index: number } & ({ x: number; y: number; top: number } | { edge: 'start' | 'end' });

/** The moves between chapters. `desk` is the element that holds the whole run. */
export function useRunMoves(desk: RefObject<HTMLDivElement | null>, on: boolean, run: OutlineRow[]) {
  const bk = useBook();
  const landing = useRef<Landing | null>(null);
  const { active, select } = bk;
  const epoch = bk.book ? bk.book.id + ':' + bk.book.epoch : '';

  const open = (to: Landing) => {
    landing.current = to;
    select(to.index);
  };

  const wasOn = useRef(false);
  const shown = useRef('');
  // after the new chapter's editor has mounted (a child's effects run before this one's)
  useEffect(() => {
    const here = epoch + ':' + active;
    const moved = shown.current !== here || !wasOn.current;
    const turnedOff = wasOn.current && !on;
    shown.current = here;
    wasOn.current = on;
    const to = landing.current;
    landing.current = null;
    if (!on) {
      if (turnedOff) activeEditor()?.editor.view.setProps({ scrollThreshold: 0, scrollMargin: 5 }); // ProseMirror's own
      return;
    }
    if (!moved || active === null) return;
    const page = desk.current?.querySelector<HTMLElement>('#manuscript');
    if (!page) return;
    const scroller = findEditorScroller(page);
    const view = activeEditor()?.editor.view;
    const tools = desk.current?.querySelector<HTMLElement>('#insertToolbar');
    const bar = tools && getComputedStyle(tools).position === 'sticky' ? tools.offsetHeight : 0;
    // the toolbar stands over the top of the page: the caret is kept clear of it, as of the window's own edge
    view?.setProps({ scrollThreshold: { top: bar + 8, right: 0, bottom: 0, left: 0 }, scrollMargin: { top: bar + 24, right: 5, bottom: 5, left: 5 } }); // look: data, not a style
    if (!to || to.index !== active || !view) {
      // chosen in the outline, or the view was just turned on: bring the chapter's rule to the top
      const rule = desk.current?.querySelector<HTMLElement>('.scriv-rule[aria-current]');
      if (rule && scroller) scroller.scrollTop += rule.getBoundingClientRect().top - scroller.getBoundingClientRect().top - bar;
      return;
    }
    if ('top' in to) {
      if (scroller) scroller.scrollTop += page.getBoundingClientRect().top - to.top;
      const at = view.posAtCoords({ left: to.x, top: to.y }); // look: data, not a style
      land(view, at ? at.pos : 0, 1);
    } else {
      land(view, to.edge === 'start' ? 0 : view.state.doc.content.size, to.edge === 'start' ? 1 : -1);
      view.dispatch(view.state.tr.scrollIntoView());
    }
  }, [active, on, epoch, desk]);

  // Zen shows the open chapter alone, so the page's length changes both ways: the line being written is brought back,
  // as Zen comes and goes and again when its fade ends (its column takes its height only then)
  useEffect(() => {
    if (!on) return;
    const stage = () => ['zen', 'zen-fading'].filter((c) => document.body.classList.contains(c)).join(' ');
    let was = stage();
    const eye = new MutationObserver(() => {
      const now = stage();
      if (now === was) return;
      was = now;
      const view = activeEditor()?.editor.view;
      const page = desk.current?.querySelector<HTMLElement>('#manuscript');
      const scroller = page && findEditorScroller(page);
      if (!view || !scroller) return;
      const box = scroller.getBoundingClientRect();
      scroller.scrollTop += view.coordsAtPos(view.state.selection.head).top - box.top - box.height * 0.45;
    });
    eye.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => eye.disconnect();
  }, [on, desk]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!on || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const view = activeEditor()?.editor.view;
    if (!view || !view.dom.contains(e.target as Node) || !view.state.selection.empty) return;
    const down = e.key === 'ArrowDown';
    const { $head } = view.state.selection;
    // the outermost block the caret is in must be the chapter's last (its first, going up)
    if (down ? $head.indexAfter(0) < view.state.doc.childCount : $head.index(0) > 0) return;
    if (!view.endOfTextblock(down ? 'down' : 'up')) return;
    const words = run.filter((r) => !r.isPart);
    const next = words[words.findIndex((r) => r.index === active) + (down ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    open({ index: next.index, edge: down ? 'start' : 'end' });
  };

  return { open, onKeyDown };
}

function land(view: EditorView, pos: number, bias: 1 | -1): void {
  view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos), bias)));
  view.focus();
}

/** The rule over a chapter, with its name; the open chapter's says so, the others open theirs. */
export function RunRule({ row, open }: { row: OutlineRow; open: ((to: Landing) => void) | null }) {
  const { t, lang, dir } = useLocale();
  const name = <span className="scriv-name">{row.name || t('side.untitled')}</span>;
  if (row.isPart || !open)
    return (
      <div className={'scriv-rule' + (row.isPart ? ' is-part' : '')} aria-current={row.isPart ? undefined : 'true'} data-section={row.index} lang={lang} dir={dir}>
        {name}
      </div>
    );
  return (
    <button type="button" className="scriv-rule" data-section={row.index} data-tip="scriv.open" lang={lang} dir={dir} onClick={() => open({ index: row.index, edge: 'start' })}>
      {name}
    </button>
  );
}

/** A chapter of the run that is not open: its words, drawn, and a click away from the editor. */
export function RunPage({ ydoc, row, open }: { ydoc: Y.Doc; row: OutlineRow; open: (to: Landing) => void }) {
  const { t, lang, dir } = useLocale();
  const bk = useBook();
  const words = useRef<HTMLDivElement>(null);
  const key = sectionKeys(ydoc)[row.index];
  const sec = key === undefined ? undefined : sectionByKey(ydoc, key);
  const map = sec instanceof Y.Map ? sec : null;
  const poem = usePoem(map);
  const spacing = useDeskSpacing();
  const { kerning } = useKerningState(ydoc);
  const { mode, depth } = bookIndent(useMeta('theme'));
  const images = useMeta('images');
  const [rev, bump] = useState(0);
  const here = key !== undefined && textArrived(ydoc, key);

  // this chapter's own text changed under the view (another tab, a circle, Find & Replace, a rename)
  useEffect(() => {
    if (key === undefined) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = watchBook(ydoc, (docKey) => {
      if (docKey !== key || timer) return;
      timer = setTimeout(() => {
        timer = null;
        bump((n) => n + 1);
      }, 100);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [ydoc, key]);

  useLayoutEffect(() => {
    const el = words.current;
    const text = here && key !== undefined ? bodyFragment(ydoc, key) : null;
    if (!el || !text) return;
    el.replaceChildren(
      pageDom(text, {
        note: t('ws.note.label'),
        missing: t('scene.missing'),
        picture: (id) => {
          const im = imageById(ydoc, id);
          return im ? pictureSrc(im) : null;
        },
      }),
    );
  }, [ydoc, key, here, rev, images, t]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const picked = window.getSelection();
    if (picked && !picked.isCollapsed) return; // words selected to copy
    if ((e.target as HTMLElement).closest('a')) e.preventDefault(); // as in the editor: a click in a link is a caret
    open({ index: row.index, x: e.clientX, y: e.clientY, top: e.currentTarget.getBoundingClientRect().top });
  };

  if (!here)
    return (
      <p className="ms-note scriv-wait" role="status" lang={lang} dir={dir}>
        <Icon name="Info" />
        <span>{t('next.bodyNotArrived')}</span>
      </p>
    );
  const type = String(map?.get(escKey('type')) ?? 'chapter');
  return (
    <div
      className={'ms-page ms-editing scriv-page' + poemClasses(poem)}
      dir={bk.bookDir}
      lang={bk.bookLang}
      data-section={row.index}
      data-para={mode}
      data-type={type}
      data-first=""
      data-desk-spacing={spacing === 'standard' ? undefined : spacing}
      data-kerning={kerning === 'off' ? 'off' : undefined}
      style={{ ['--book-indent' as string]: depth }}
      onClick={onClick}
    >
      <div className="ProseMirror ms-editor" ref={words} />
    </div>
  );
}
