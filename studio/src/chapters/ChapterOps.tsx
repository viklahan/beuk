import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as Y from 'yjs';
import { sectionList } from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import type { OutlineRow } from '../book/outlineRows';
import { closureIfLoaded, loadClosure } from '../closure/index';
import { caretOffset, settleActiveEditor } from '../editor/active';
import { fmtNum, snapshotLabel } from '../history/HistoryDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { useConfirm } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useDismissToasts, useToast } from '../shell/Toasts';
import {
  chopDelete, chopDuplicate, chopMenuItems, chopMerge, chopMessage, chopRestore, chopSplit, chopSplitWhy, chopUndo, emptyRemoved, removedList,
  type ChopDone, type ChopEnv, type ChopRec, type MenuItem,
} from './chop';
import { toggleIncluded } from '../structure/structure';

/* BEUK:chapterops — the row's action menu and the Undo toast (1.0's
   chopRowButton, chopOpenMenu, chopPlaceMenu, chopMenuPick, chopRun's
   toast; client/index.html). Markup and keys as 1.0's:
   - the row button .mini.chop-more[data-act=more][aria-haspopup=menu]
     [aria-expanded], titled chop.more, named chop.moreFor; shown on every
     row 1.0 offers a menu on (not on a generated page);
   - #chopMenu.chop-menu[role=menu] (portalled to <body>, fixed, z-index 75),
     named chop.moreFor, its items button[role=menuitem].chop-item
     [data-chop-act]; a refused item carries aria-disabled, its reason as
     title and as visible .chop-why text (aria-describedby); a danger item
     after a separator;
   - keys: ArrowUp/ArrowDown wrap, Home/End, Escape closes and returns focus
     to the button, Tab closes; a pointer down outside closes; it is placed
     against its button on the inline-end side, kept inside the window,
     follows the row on scroll and resize, and closes when the row is gone;
   - picking a refused item says its reason in a toast (no hover on touch);
     a keyboard pick puts focus on the toast's Undo, a mouse pick leaves
     focus alone; when the toast leaves holding focus, focus goes to the
     active row (1.0's chopFocusAfter).
   A whole book arriving (another generation, a backup, a restore) takes the
   Undo toasts down and closes the menu (1.0's chopBookArrived). */

type Open = { id: string; index: number; items: MenuItem[] };

export function useChapterOps({ openHistory }: { openHistory: () => void }): { tools: (row: OutlineRow) => ReactNode; menu: ReactNode; removed: ReactNode } {
  const { t, lang } = useLocale();
  const confirm = useConfirm();
  const [rmOpen, setRmOpen] = useState(false);
  const bk = useBook();
  const toast = useToast();
  const dismiss = useDismissToasts();
  const [open, setOpen] = useState<Open | null>(null);
  const [ready, setReady] = useState(() => !!closureIfLoaded());
  const menuRef = useRef<HTMLDivElement>(null);
  const ydoc = bk.book?.ydoc ?? null;
  const bkRef = useRef(bk);
  bkRef.current = bk;

  useEffect(() => {
    if (!ready && bk.phase === 'open') void loadClosure().then(() => setReady(true)).catch(() => undefined);
  }, [ready, bk.phase]);

  // 1.0's chopBookArrived: a whole book arriving takes the Undo toasts down and closes the menu
  useEffect(() => {
    dismiss('chop');
    setOpen(null);
  }, [ydoc, dismiss]);

  const trigger = (id: string) => document.querySelector<HTMLElement>(`#structureList .sec-item[data-sec="${CSS.escape(id)}"] [data-act="more"]`);
  const focusActiveRow = () => {
    const row = document.querySelector<HTMLElement>('#structureList .sec-item.active');
    if (row && row.offsetParent !== null) row.focus();
  };

  const close = useCallback((refocus: boolean) => {
    setOpen((o) => {
      if (o && refocus) requestAnimationFrame(() => trigger(o.id)?.focus());
      return null;
    });
  }, []);

  const idAt = (index: number | null): string | null => (index === null ? null : bkRef.current.rows.find((r) => r.index === index)?.id ?? null);
  const indexOf = (y: Y.Doc, id: string | null): number | null => {
    if (!id) return null;
    const i = sectionList(y).findIndex((m) => m instanceof Y.Map && m.get('id') === id);
    return i < 0 ? null : i;
  };
  const env = (): ChopEnv | null => {
    const c = closureIfLoaded();
    const b = bkRef.current;
    if (!c || !b.book) return null;
    return { c, ydoc: b.book.ydoc, t: t as ChopEnv['t'], activeId: idAt(b.active) };
  };

  const undo = (rec: ChopRec) => {
    const e = env();
    if (!e) return;
    const r = chopUndo(e, rec, bkRef.current.isLive);
    if (r.ok) {
      bkRef.current.select(indexOf(e.ydoc, r.activeId));
      toast(t('chop.undone'), 'Undo2');
    } else if (r.changed !== null) {
      toast(t('chop.undoChanged', { name: r.changed, snap: snapshotLabel(rec.snap, t as never) }), 'History', { label: t('history.open'), ms: e.c.api.CHOP_TOAST_MS, onClick: openHistory });
    }
  };

  const finish = (e: ChopEnv, done: ChopDone | null, icon: 'Trash2' | 'CopyPlus' | 'Scissors' | 'Merge' | 'Undo2', viaKeyboard: boolean) => {
    if (!done) return;
    bkRef.current.select(indexOf(e.ydoc, done.activeId));
    toast(chopMessage(done.rec, t as ChopEnv['t']), icon, {
      label: t('chop.undo'), ms: e.c.api.CHOP_TOAST_MS, onClick: () => undo(done.rec), onGone: focusActiveRow, focus: viaKeyboard, tag: 'chop',
    });
  };

  const pick = (it: MenuItem, viaKeyboard: boolean) => {
    if (!open) return;
    if (it.why) {
      toast(it.why, 'Info'); // refused, said plainly: on a touch screen there is no hover to read the reason from
      return;
    }
    const { id, index } = open;
    close(false);
    settleActiveEditor(); // the open chapter's pending normalisation first, so the text the operation reads is settled
    const e = env();
    if (!e) return;
    if (it.act === 'leave') {
      // a page Beuk builds: the eye's toggle (Leave out of the book / Put back in the book)
      toggleIncluded(e.c, e.ydoc, id);
    } else if (it.act === 'del') {
      const r = chopDelete(e, id);
      if (r === 'keepOne') toast(t('chop.keepOne'), 'TriangleAlert');
      else finish(e, r, 'Trash2', viaKeyboard);
    } else if (it.act === 'dup') finish(e, chopDuplicate(e, id), 'CopyPlus', viaKeyboard);
    else if (it.act === 'split') finish(e, chopSplit(e, id, caretOffset(index)), 'Scissors', viaKeyboard);
    else finish(e, chopMerge(e, id), 'Merge', viaKeyboard);
  };

  const openMenu = (row: OutlineRow) => {
    if (open?.id === row.id) {
      close(true);
      return;
    }
    const e = env();
    if (!e) return;
    settleActiveEditor();
    const caret = caretOffset(row.index);
    const items = chopMenuItems(e.c, e.ydoc, row.id, t as ChopEnv['t'], (s) => chopSplitWhy(e.c, s, e.activeId, caret, t as ChopEnv['t']));
    if (!items.length) return;
    setOpen({ id: row.id, index: row.index, items });
  };

  // place against the trigger (1.0's chopPlaceMenu), follow it, close when it is gone; focus the first usable item
  const place = useCallback(() => {
    const m = menuRef.current;
    if (!m || !open) return;
    const trig = trigger(open.id);
    if (!trig) {
      close(false);
      return;
    }
    const r = trig.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const rtl = document.documentElement.getAttribute('dir') === 'rtl';
    let x = r.right - w; // the button's inline-end side
    if (rtl) x = r.left;
    x = Math.max(8, Math.min(x, vw - w - 8));
    let y = r.bottom + 4;
    if (y + h > vh - 8) y = Math.max(8, r.top - h - 4);
    // physical pixels from getBoundingClientRect, as 1.0 (and the tooltip, wave 1a ruling 15)
    m.style.setProperty('left', x + 'px');
    m.style.setProperty('top', y + 'px');
  }, [open, close]);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const m = menuRef.current;
    const first = m?.querySelector<HTMLElement>('[role=menuitem]:not([aria-disabled="true"])') ?? m?.querySelector<HTMLElement>('[role=menuitem]');
    first?.focus();
    // the menu is open once per open; re-placing on every change of the list follows the row
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      const tgt = ev.target as Element | null;
      if (menuRef.current?.contains(tgt) || tgt?.closest?.('[data-act="more"]')) return;
      close(false);
    };
    const sc = document.getElementById('structureScroll');
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', place);
    sc?.addEventListener('scroll', place, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', place);
      sc?.removeEventListener('scroll', place);
    };
  }, [open, place, close]);
  // the outline re-rendered (the book's list changed): follow the row, or close when it is gone
  useEffect(() => {
    if (open) place();
  }, [bk.rows, open, place]);
  // the open row carries .chop-open while its menu is open
  useEffect(() => {
    if (!open) return;
    const row = trigger(open.id)?.closest('.sec-item');
    row?.classList.add('chop-open');
    return () => row?.classList.remove('chop-open');
  }, [open, bk.rows]);

  const onMenuKey = (ev: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const n = items.length;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      items[(i + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus();
    } else if (ev.key === 'Home' || ev.key === 'End') {
      ev.preventDefault();
      items[ev.key === 'Home' ? 0 : n - 1]?.focus();
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close(true);
    } else if (ev.key === 'Tab') close(false);
  };

  const AUTO = ready ? closureIfLoaded()!.api.AUTO_TYPES : null;
  const tools = (row: OutlineRow): ReactNode => {
    // 1.0's chopRowButton: a button wherever the menu has items; Batch 1: a generated page's menu holds Leave out / Put back
    if (!AUTO || !ydoc || !row.isSection) return null;
    const expanded = open?.id === row.id;
    return (
      <button
        type="button"
        className="mini chop-more"
        data-act="more"
        aria-haspopup="menu"
        aria-expanded={expanded ? 'true' : 'false'}
        title={t('chop.more')}
        aria-label={t('chop.moreFor', { name: row.chopName })}
        onClick={(ev) => {
          ev.stopPropagation();
          openMenu(row);
        }}
      >
        <Icon name="Ellipsis" />
      </button>
    );
  };

  const menuRow = open ? bk.rows.find((r) => r.id === open.id) : undefined;
  const menu = open
    ? createPortal(
        <div id="chopMenu" className="chop-menu" role="menu" aria-label={t('chop.moreFor', { name: menuRow?.chopName ?? '' })} ref={menuRef} onKeyDown={onMenuKey}>
          {open.items.map((it, i) => (
            <MenuButton key={it.act} it={it} sep={!!it.danger && i > 0} onPick={pick} />
          ))}
        </div>,
        document.body,
      )
    : null;
  /* Batch 1 (V 2026-12-08): "Recently removed", the panel's fourth group, shown only while it holds something, collapsed
     until opened. Each row: the section's name, when it was removed, its words, and Restore (a chapter operation with
     its own Undo toast). Empty clears it for good, after Beuk's own dialog names how many sections and words go. */
  const c0 = ready ? closureIfLoaded() : null;
  const list = ydoc && c0 ? removedList(ydoc) : [];
  const wordsOf = (sec: unknown): number => {
    try {
      return c0 ? Number(c0.api.sectionWords(c0.api.normalizeSection(sec))) || 0 : 0;
    } catch {
      return 0;
    }
  };
  const whenOf = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return t('rm.removedAt', { when: new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d) });
  };
  const restore = (id: string) => {
    settleActiveEditor();
    const e = env();
    if (!e) return;
    finish(e, chopRestore(e, id), 'Undo2', false);
  };
  const empty = async () => {
    const y = bkRef.current.book?.ydoc;
    if (!y) return;
    const now = removedList(y);
    if (!now.length) return;
    const words = now.reduce((n, x) => n + wordsOf(x.section), 0);
    const ok = await confirm({
      title: t('rm.emptyTitle'), body: t('rm.emptyBody', { n: fmtNum(now.length, lang), words: fmtNum(words, lang) }),
      yes: t('rm.emptyYes'), no: t('rm.cancel'), defaultNo: true,
    });
    if (ok !== true || bkRef.current.book?.ydoc !== y) return;
    emptyRemoved(y, now.map((x) => x.id)); // the entries the dialog named, and only those
    toast(t('rm.emptied'), 'Trash2');
  };
  const removed = list.length ? (
    <>
      <button
        type="button"
        className="group-label group-toggle"
        data-og="removed"
        aria-expanded={rmOpen ? 'true' : 'false'}
        aria-controls="og-removed"
        aria-label={t('rm.group') + ' — ' + t('side.groupCount', { n: list.length })}
        onClick={() => setRmOpen((o) => !o)}
      >
        <Icon name="ChevronDown" className="og-chev" />
        <span className="og-name">{t('rm.group')}</span>
        <span className="og-count" aria-hidden="true">
          {fmtNum(list.length, lang)}
        </span>
      </button>
      <div className={'outline-group rm-group' + (rmOpen ? '' : ' og-collapsed')} id="og-removed" data-og-group="removed">
        {rmOpen &&
          list.map((x) => {
            const name = c0 ? String(c0.api.chopName(x.section)) : String(x.section.title ?? '');
            const w = wordsOf(x.section);
            return (
              <div key={x.section.id} className="sec-item rm-item" data-removed={x.section.id}>
                <span className="drag">
                  <Icon name="Trash2" />
                </span>
                <span className="sec-name">
                  {name}
                  <small className="rm-when">{whenOf(x.removedAt)}</small>
                </span>
                <span className="sec-wc">{fmtNum(w, lang) + ' ' + t('side.wordUnit', { count: w })}</span>
                <button type="button" className="mini rm-restore" data-act="restore" title={t('rm.restore')} aria-label={t('rm.restoreFor', { name })} onClick={() => restore(x.section.id)}>
                  <Icon name="Undo2" />
                </button>
              </div>
            );
          })}
        {rmOpen && (
          <div className="og-extra">
            <button type="button" id="btnEmptyRemoved" onClick={() => void empty()}>
              <Icon name="Trash2" />
              {t('rm.empty')}
            </button>
          </div>
        )}
      </div>
    </>
  ) : null;

  return { tools, menu, removed };
}

function MenuButton({ it, sep, onPick }: { it: MenuItem; sep: boolean; onPick: (it: MenuItem, viaKeyboard: boolean) => void }) {
  return (
    <>
      {sep && <div className="chop-sep" role="separator" />}
      <button
        type="button"
        role="menuitem"
        className={'chop-item' + (it.danger ? ' danger' : '')}
        data-chop-act={it.act}
        aria-disabled={it.why ? 'true' : undefined}
        title={it.why || undefined}
        aria-describedby={it.why ? 'chopWhy-' + it.act : undefined}
        onClick={(ev) => onPick(it, ev.detail === 0)}
      >
        <Icon name={it.icon} />
        <span>{it.label}</span>
        {it.why && (
          <span className="chop-why" id={'chopWhy-' + it.act}>
            {it.why}
          </span>
        )}
      </button>
    </>
  );
}
