import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { closureIfLoaded, loadClosure, type Closure } from '../closure';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { codePoint, groups, insertChar, noteRecent, PALETTE, recentChars, type CharItem } from './specialChars';

/* BEUK:charpalette — the Em dash tool's second part (the small ▾ beside it) and the palette it opens
   (specialChars.ts says what is inserted, and how).

   THE PALETTE: a popover under the split button, in the look of the studio's other menus (the row menu's panel,
   line and shadow), portalled to <body> and fixed, kept inside the window and following its button on scroll and
   resize. Its groups: Recently used (when this device has used any), Dashes and spaces, Marks, Quotes, Letters (with
   a Capitals switch). Every character shows its glyph (a space shows its short label in a dashed box, as it cannot be
   seen) and has its name as its tooltip and accessible name, with its code point after the name in the tooltip.

   KEYS: the ▾ opens with Enter, Space or the down arrow; the first character takes the focus. The arrow keys move
   (left and right through every item in order, mirrored right to left; up and down to the nearest item in the row
   above or below), Home and End go to the first and last, Enter or Space inserts, Escape closes and gives the focus
   back where it was, Tab closes onto the ▾. A pointer press outside closes it. (A focused character shows its name
   in the studio's tooltip; while that tooltip shows, the first Escape puts it away and the next closes the palette,
   as with every dialog of the studio: shell/tooltip.ts, WCAG 1.4.13.)

   AFTER INSERTING the palette closes and the cursor is back in the page, just after the character. On a generated page
   (1.0's AUTO_TYPES) the ▾ is off and its tooltip says why; where the selection is not in the text (a picture
   selected) nothing is inserted and a message says why. */

type Props = {
  /** the open chapter's editor, while it lives */
  editor: () => Editor | null;
  /** the open section's `type` (a generated page refuses the palette) */
  sectionType: () => unknown;
};
type Cell = { key: string; row: number; centre: number };
type Back = 'editor' | 'button' | 'before' | null;

const SHIFT = '\u21E7';

export function CharPaletteButton({ editor, sectionType }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [caps, setCaps] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [closure, setClosure] = useState<Closure | null>(() => closureIfLoaded());
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  /** where the focus stood when the palette opened (the page, or the ▾ itself) */
  const before = useRef<Element | null>(null);

  useEffect(() => {
    if (!closure) void loadClosure().then(setClosure, () => undefined);
  }, [closure]);
  const generated = !!closure && closure.api.AUTO_TYPES.includes(String(sectionType() ?? ''));

  const close = useCallback(
    (back: Back) => {
      setOpen(false);
      const ed = editor();
      const toEditor = () => {
        if (ed && !ed.isDestroyed) ed.view.focus();
      };
      if (back === 'editor') toEditor();
      else if (back === 'button') btn.current?.focus();
      else if (back === 'before') {
        const b = before.current;
        if (b && b.closest?.('#manuscript')) toEditor();
        else if (b instanceof HTMLElement && b.isConnected && b !== document.body) b.focus();
        else btn.current?.focus();
      }
    },
    [editor],
  );

  const openPalette = () => {
    if (!editor()) return;
    const go = (c: Closure) => {
      if (c.api.AUTO_TYPES.includes(String(sectionType() ?? ''))) return; // 1.0's AUTO_TYPES: a generated page refuses it
      before.current = document.activeElement;
      setRecent(recentChars());
      setActive(null);
      setOpen(true);
    };
    const c = closureIfLoaded();
    if (c) go(c);
    else void loadClosure().then(go, () => undefined);
  };

  const pick = (it: CharItem) => {
    const ed = editor();
    if (!ed || ed.isDestroyed) return close(null);
    if (!insertChar(ed, it.ch)) {
      close('before');
      toast(t('cp.noPlace'), 'Info');
      return;
    }
    setRecent(noteRecent(it.ch));
    close('editor');
  };

  // the items in order, and each one's row and place across its row (the arrow keys' map)
  const cells: Cell[] = [];
  let row = 0;
  const addRow = (keys: string[], cols: number) => {
    keys.forEach((k, i) => cells.push({ key: k, row: row + Math.floor(i / cols), centre: ((i % cols) + 0.5) / cols }));
    row += Math.ceil(keys.length / cols);
  };
  const recentItems = recent.map((ch) => PALETTE.get(ch)).filter((x): x is CharItem => !!x);
  const all = groups(caps);
  if (recentItems.length) addRow(recentItems.map((it) => 'r:' + it.ch), 8);
  for (const g of all) {
    if (g.id === 'letters') addRow(['caps'], 1);
    addRow(g.items.map((it) => 'g:' + it.ch), g.cols);
  }
  const current = active ?? cells[0]?.key ?? null;

  const focusCell = (key: string) => {
    const el = pop.current?.querySelector<HTMLElement>(`[data-nav="${CSS.escape(key)}"]`);
    setActive(key);
    el?.focus();
  };

  // placed against the split button (its start edge), inside the window; the first item takes the focus
  const place = useCallback(() => {
    const m = pop.current;
    const b = btn.current;
    if (!m || !b) return;
    const anchor = (b.closest('.cp-wrap') as HTMLElement | null) ?? b;
    const r = anchor.getBoundingClientRect();
    const w = m.offsetWidth;
    const h = m.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const rtl = document.documentElement.getAttribute('dir') === 'rtl';
    let x = rtl ? r.right - w : r.left;
    x = Math.max(8, Math.min(x, vw - w - 8));
    let y = r.bottom + 4;
    if (y + h > vh - 8 && r.top - h - 4 >= 8) y = r.top - h - 4;
    // physical pixels from getBoundingClientRect, as the row menu (ChapterOps) places itself
    m.style.setProperty('left', x + 'px');
    m.style.setProperty('top', y + 'px');
    m.style.setProperty('max-height', Math.max(120, vh - y - 8) + 'px');
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const first = cells[0]?.key;
    if (first) focusCell(first);
    // once per open: the items' order does not move the focus afterwards
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (ev: PointerEvent) => {
      const tg = ev.target as Node | null;
      if (pop.current?.contains(tg) || btn.current?.contains(tg)) return;
      close(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place, close]);

  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const at = (document.activeElement as HTMLElement | null)?.getAttribute('data-nav') ?? null;
    const i = cells.findIndex((x) => x.key === at);
    const n = cells.length;
    let to: Cell | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const rtl = document.documentElement.getAttribute('dir') === 'rtl';
      const forward = e.key === 'ArrowRight' !== rtl;
      to = i < 0 ? cells[0] : cells[(i + (forward ? 1 : n - 1)) % n];
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const here = cells[i] ?? cells[0];
      if (!here) return;
      const target = here.row + (e.key === 'ArrowDown' ? 1 : -1);
      const inRow = cells.filter((x) => x.row === target);
      to = inRow.length ? inRow.reduce((a, b) => (Math.abs(b.centre - here.centre) < Math.abs(a.centre - here.centre) ? b : a)) : here;
    } else if (e.key === 'Home') to = cells[0];
    else if (e.key === 'End') to = cells[n - 1];
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close('before');
      return;
    } else if (e.key === 'Tab') {
      e.preventDefault();
      close('button');
      return;
    } else return;
    e.preventDefault();
    if (to) focusCell(to.key);
  };

  const nameOf = (it: CharItem) => t(it.name, it.letter ? { letter: it.letter } : undefined);
  const charButton = (it: CharItem, key: string) => (
    <button
      key={key}
      type="button"
      className={'cp-ch' + (it.label ? ' cp-space' : '')}
      data-nav={key}
      data-ch={it.ch}
      tabIndex={key === current ? 0 : -1}
      title={nameOf(it) + ' (' + codePoint(it.ch) + ')'}
      aria-label={nameOf(it)}
      onMouseDown={(e) => e.preventDefault()}
      onFocus={() => setActive(key)}
      onClick={() => pick(it)}
    >
      {it.label ? (
        <span className="cp-inv" aria-hidden="true">
          {t(it.label)}
        </span>
      ) : (
        <span aria-hidden="true">{it.ch}</span>
      )}
    </button>
  );
  const section = (id: string, title: string, cols: number, items: ReactNode, extra?: ReactNode) => (
    <div className="cp-group" key={id} data-group={id}>
      <div className="cp-head">
        <span className="cp-gname" id={'cpG-' + id}>
          {title}
        </span>
        {extra}
      </div>
      <div className="cp-grid" role="group" aria-labelledby={'cpG-' + id} style={{ '--cp-cols': cols } as CSSProperties}>
        {items}
      </div>
    </div>
  );
  const capsButton = (
    <button
      type="button"
      className="cp-caps"
      data-nav="caps"
      tabIndex={current === 'caps' ? 0 : -1}
      aria-pressed={caps}
      onMouseDown={(e) => e.preventDefault()}
      onFocus={() => setActive('caps')}
      onClick={() => setCaps((v) => !v)}
    >
      <span aria-hidden="true">{SHIFT}</span>
      <span>{t('cp.caps')}</span>
    </button>
  );

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="tool-btn cp-more"
        id="btnCharPalette"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? 'charPalette' : undefined}
        aria-label={t('cp.title')}
        aria-disabled={generated ? 'true' : undefined}
        title={generated ? t('cp.refused') : t('cp.openTitle')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (generated ? undefined : open ? close('before') : openPalette())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open && !generated) {
            e.preventDefault();
            openPalette();
          }
        }}
      >
        <Icon name="ChevronDown" />
      </button>
      {open &&
        createPortal(
          <div id="charPalette" className="cp-pop" role="dialog" aria-label={t('cp.title')} ref={pop} onKeyDown={onKey}>
            {recentItems.length > 0 && section('recent', t('cp.g.recent'), 8, recentItems.map((it) => charButton(it, 'r:' + it.ch)))}
            {all.map((g) => section(g.id, t(g.title), g.cols, g.items.map((it) => charButton(it, 'g:' + it.ch)), g.id === 'letters' ? capsButton : undefined))}
          </div>,
          document.body,
        )}
    </>
  );
}
