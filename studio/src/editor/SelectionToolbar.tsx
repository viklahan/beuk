import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { expandAnchorForComment } from '../revision/model';
import { openCommentComposer, suggestModeAvailable, toggleWriteMode, useEditorialUi } from '../revision/state';
import { editorText } from './insert';
import { TRACKING_EM, TRACKING_STEPS, type TrackingStep } from '@book/editor/index.js';
import type { TrackingInfo } from './tracking';
import { TRACKING_LABEL, trackingTitle } from './trackingUi';

/* Floating mini format toolbar that appears cleanly above (or below) any non-empty
   text selection inside #manuscript on the writing desk. Positioned via CSS custom
   properties + translate3d (no physical left/right CSS rules) and mirrors cleanly
   under RTL chrome. All controls use Beuk's unified data-tip tooltips and 15-language
   localization. */

export type SelectionToolKind = 'link' | 'redact' | 'blockquote';

type Props = {
  editor: Editor | null;
  host: RefObject<HTMLDivElement | null>;
  marks: { strong: boolean; em: boolean };
  onMark: (name: 'strong' | 'em') => void;
  onTool: (kind: SelectionToolKind) => void;
  shown: boolean;
  /** BEUK:tracking — the selection's letter spacing, and setting it (a step, or null to clear). */
  tracking?: TrackingInfo;
  onTracking?: (step: TrackingStep | null) => void;
  /** BEUK:poemmode — the chapter is a poem: Redact, the quotation and Suggest mode step aside, as on the toolbar. */
  poemOn?: boolean;
};

type RectBox = { x0: number; x1: number; y0: number; y1: number };
type Placed = { x: number; y: number; place: 'above' | 'below' };

const BAR_EST_W = 246;
const BAR_EST_H = 38;
const GAP = 10;
const MARGIN = 10;
const TOP_GUARD = 58;

function selectionRect(editor: Editor, hostEl: HTMLElement | null): RectBox | null {
  if (typeof window === 'undefined') return null;
  try {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      if (!hostEl || hostEl.contains(range.commonAncestorContainer)) {
        const r = range.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) {
          return { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
        }
      }
    }
  } catch {
    /* fall back to ProseMirror coordinates */
  }
  try {
    const { from, to } = editor.state.selection;
    const a = editor.view.coordsAtPos(from);
    const b = editor.view.coordsAtPos(to);
    return {
      x0: Math.min(a.left, b.left),
      x1: Math.max(a.right, b.right),
      y0: Math.min(a.top, b.top),
      y1: Math.max(a.bottom, b.bottom),
    };
  } catch {
    return null;
  }
}

function hasTextSelected(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const { from, to, empty } = editor.state.selection;
  if (empty || to <= from) return false;
  return editor.state.doc.textBetween(from, to, ' ').trim().length > 0;
}

export function SelectionToolbar({ editor, host, marks, onMark, onTool, shown, tracking, onTracking, poemOn = false }: Props) {
  const { t, dir, lang } = useLocale();
  const revUi = useEditorialUi();
  const barRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const dismissedRef = useRef(false);
  const lastSelKeyRef = useRef('');
  const [placed, setPlaced] = useState<Placed | null>(null);
  /* BEUK:tracking — the Spacing menu: open or not, and whether to move the focus into it (opened from the keyboard) */
  const [trkMenu, setTrkMenu] = useState<null | { focus: boolean }>(null);
  const trkBtnRef = useRef<HTMLButtonElement>(null);
  const trkMenuRef = useRef<HTMLDivElement>(null);

  const measure = useCallback(() => {
    if (!shown || !editor || editor.isDestroyed) {
      setPlaced(null);
      return;
    }
    if (draggingRef.current) return;
    if (typeof document !== 'undefined' && document.querySelector('.modal-back.open')) {
      setPlaced(null);
      return;
    }
    if (!hasTextSelected(editor)) {
      dismissedRef.current = false;
      lastSelKeyRef.current = '';
      setPlaced(null);
      return;
    }
    const { from, to } = editor.state.selection;
    const selKey = `${from}:${to}`;
    if (selKey !== lastSelKeyRef.current) {
      lastSelKeyRef.current = selKey;
      dismissedRef.current = false;
      setTrkMenu(null); // another selection: the Spacing menu was about the last one
    }
    if (dismissedRef.current) {
      setPlaced(null);
      return;
    }
    const hostEl = host.current;
    const box = selectionRect(editor, hostEl);
    if (!box) {
      setPlaced(null);
      return;
    }
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    // Hide when scrolled completely out of the viewport
    if (box.y1 < 0 || box.y0 > vh) {
      setPlaced(null);
      return;
    }
    const barW = barRef.current?.offsetWidth || BAR_EST_W;
    const barH = barRef.current?.offsetHeight || BAR_EST_H;
    const midX = (box.x0 + box.x1) / 2;
    const clampedLeft = Math.max(MARGIN, Math.min(vw - barW - MARGIN, Math.round(midX - barW / 2)));
    let place: 'above' | 'below' = 'above';
    let y = Math.round(box.y0 - barH - GAP);
    if (y < TOP_GUARD) {
      place = 'below';
      y = Math.min(vh - barH - MARGIN, Math.round(box.y1 + GAP));
    }
    // Under RTL, inset-inline-start: 0 anchors to viewport's right edge, so shift relative to (vw - barW)
    const x = dir === 'rtl' ? clampedLeft - (vw - barW) : clampedLeft;
    setPlaced((prev) => (prev && prev.x === x && prev.y === y && prev.place === place ? prev : { x, y, place }));
  }, [shown, editor, host, dir]);

  // Re-measure cleanly once the bar mounts so actual offsetWidth/offsetHeight refines centering
  useLayoutEffect(() => {
    if (placed && barRef.current) {
      const barW = barRef.current.offsetWidth;
      if (barW > 0 && Math.abs(barW - BAR_EST_W) > 6) measure();
    }
  }, [placed, measure]);

  // The bar's own listeners (CI on PR #235, 2026-12-10). The editor's selection events and a press on the page are
  // always heard (both scoped to this editor); the window's (an outside press, Escape and Alt+F10, resize, scroll) only
  // while words are selected, the bar shown or scrolled out of view and waiting to come back. With nothing selected
  // the desk holds no window listener of the bar's. A press on the page holds a one-shot pointerup for that press.
  const [selected, setSelected] = useState(false);
  const placedRef = useRef<Placed | null>(null);
  placedRef.current = placed;

  useEffect(() => {
    if (!editor || !shown) {
      setPlaced(null);
      setSelected(false);
      return;
    }
    const onSel = () => {
      setSelected(hasTextSelected(editor));
      measure();
    };
    const hostEl = host.current;
    let release: (() => void) | null = null;
    const onPressEnd = () => {
      release?.();
      release = null;
      if (!draggingRef.current) return;
      draggingRef.current = false;
      requestAnimationFrame(() => measure());
    };
    const onHostPointerDown = () => {
      draggingRef.current = true;
      setPlaced(null);
      if (!release) {
        window.addEventListener('pointerup', onPressEnd, true);
        release = () => window.removeEventListener('pointerup', onPressEnd, true);
      }
    };
    editor.on('selectionUpdate', onSel);
    editor.on('update', onSel);
    hostEl?.addEventListener('pointerdown', onHostPointerDown);
    onSel();
    return () => {
      editor.off('selectionUpdate', onSel);
      editor.off('update', onSel);
      hostEl?.removeEventListener('pointerdown', onHostPointerDown);
      release?.();
      release = null;
    };
  }, [editor, host, shown, measure]);

  useEffect(() => {
    if (!editor || !shown || !selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (!placedRef.current) return;
      if (e.key === 'Escape') {
        // from inside the bar, the page gets the keyboard back (the writer's selection as it was)
        const inBar = !!barRef.current && barRef.current.contains(document.activeElement);
        dismissedRef.current = true;
        setPlaced(null);
        if (inBar && !editor.isDestroyed) editor.view.focus();
      } else if (e.key === 'F10' && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        // the editors' usual key into a floating toolbar (aria-keyshortcuts on the bar)
        const first = barRef.current?.querySelector<HTMLButtonElement>('button');
        if (!first) return;
        e.preventDefault();
        first.focus();
      }
    };
    const hostEl = host.current;
    const onWindowPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (barRef.current?.contains(target)) return;
      if (hostEl?.contains(target)) return;
      setPlaced(null);
    };
    const onScrollOrResize = () => {
      if (!draggingRef.current) measure();
    };
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('pointerdown', onWindowPointerDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [editor, host, shown, selected, measure]);

  // the bar gone, its Spacing menu with it; opened from the keyboard, the menu takes the focus (the checked step, else the first)
  useEffect(() => {
    if (!placed) setTrkMenu(null);
  }, [placed]);
  useEffect(() => {
    if (!trkMenu?.focus) return;
    const items = Array.from(trkMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    (items.find((b) => b.getAttribute('aria-checked') === 'true') ?? items[0])?.focus();
  }, [trkMenu]);

  if (!placed || !editor || !shown || typeof document === 'undefined') return null;

  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

  /** The arrows walk the bar's buttons (in reading order: mirrored right to left), Home and End go to its ends. */
  const walk = (e: { key: string; preventDefault: () => void }) => {
    const btns = Array.from(barRef.current?.querySelectorAll<HTMLButtonElement>(':scope > button') ?? []); // the bar's own, not its menu's
    const at = btns.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 || !btns.length) return;
    const fwd = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    let to = -1;
    if (e.key === fwd) to = (at + 1) % btns.length;
    else if (e.key === back) to = (at - 1 + btns.length) % btns.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = btns.length - 1;
    if (to < 0) return;
    e.preventDefault();
    btns[to]!.focus();
  };

  /* BEUK:tracking — the Spacing menu (role menu): the five steps as radio items, each drawn at its own spacing, and
     Clear. Up and Down walk it (wrapping), Home and End go to its ends, Escape closes it and gives Spacing the focus
     back (the bar stays); choosing closes it, the focus going back to Spacing when it was in the menu. */
  const openTrkMenu = (focus: boolean) => setTrkMenu((cur) => (cur ? null : { focus }));
  const closeTrkMenu = (refocus: boolean) => {
    setTrkMenu(null);
    if (refocus) trkBtnRef.current?.focus();
  };
  const chooseTrk = (step: TrackingStep | null) => {
    const inMenu = !!trkMenuRef.current && trkMenuRef.current.contains(document.activeElement);
    onTracking?.(step);
    closeTrkMenu(inMenu);
  };
  const trkMenuKeys = (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
    const items = Array.from(trkMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') to = (at - 1 + items.length) % items.length;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = items.length - 1;
    else if (e.key === 'Escape' || e.key === 'Tab') {
      e.stopPropagation(); // the menu, not the bar
      if (e.key === 'Escape') e.preventDefault();
      closeTrkMenu(e.key === 'Escape');
      return;
    } else if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation(); // the bar's own arrows do not walk the menu
    if (to >= 0 && items[to]) items[to]!.focus();
  };

  const startComment = () => {
    if (editor.isDestroyed) return;
    const snap = editorText(editor);
    openCommentComposer(expandAnchorForComment(snap.text, snap.start, snap.end));
    dismissedRef.current = true;
    setPlaced(null);
  };

  return createPortal(
    <div
      ref={barRef}
      id="selectionToolbar"
      className="sel-bar"
      role="toolbar"
      aria-label={t('next.selBar.aria')}
      aria-keyshortcuts="Alt+F10"
      onKeyDown={walk}
      data-place={placed.place}
      style={{ '--sel-x': `${placed.x}px`, '--sel-y': `${placed.y}px` } as CSSProperties}
      onMouseDown={keepFocus}
    >
      <button
        type="button"
        id="selBtnBold"
        className="sel-btn"
        aria-label={t('tool.bold')}
        aria-pressed={marks.strong}
        data-tip="tool.boldTitle"
        onMouseDown={keepFocus}
        onClick={() => onMark('strong')}
      >
        <Icon name="Bold" />
      </button>
      <button
        type="button"
        id="selBtnItalic"
        className="sel-btn"
        aria-label={t('tool.italic')}
        aria-pressed={marks.em}
        data-tip="tool.italicTitle"
        onMouseDown={keepFocus}
        onClick={() => onMark('em')}
      >
        <Icon name="Italic" />
      </button>
      <button
        type="button"
        id="selBtnLink"
        className="sel-btn"
        aria-label={t('tool.link')}
        data-tip="tool.linkTitle"
        onMouseDown={keepFocus}
        onClick={() => onTool('link')}
      >
        <Icon name="Link" />
      </button>
      {!poemOn && (
        <>
          <button
            type="button"
            id="selBtnRedact"
            className="sel-btn"
            aria-label={t('tool.redact')}
            data-tip="tool.redactTitle"
            onMouseDown={keepFocus}
            onClick={() => onTool('redact')}
          >
            <Icon name="EyeOff" />
          </button>
          <button
            type="button"
            id="selBtnQuote"
            className="sel-btn"
            aria-label={t('tool.blockquote')}
            data-tip="tool.blockquoteTitle"
            onMouseDown={keepFocus}
            onClick={() => onTool('blockquote')}
          >
            <Icon name="Quote" />
          </button>
        </>
      )}
      {onTracking && (
        <button
          ref={trkBtnRef}
          type="button"
          id="selBtnSpacing"
          className="sel-btn sel-btn-trk"
          aria-label={t('next.kerning.selBtn')}
          aria-haspopup="menu"
          aria-expanded={!!trkMenu}
          aria-controls={trkMenu ? 'selTrkMenu' : undefined}
          data-tip="next.kerning.selBtnTitle"
          data-trk={tracking?.step ?? undefined}
          onMouseDown={keepFocus}
          // a click from the keyboard (Space; detail 0) moves into the menu, as Enter and Down do below
          onClick={(e) => openTrkMenu(e.detail === 0)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              setTrkMenu({ focus: true });
            }
          }}
        >
          <span className="sel-trk-glyph" aria-hidden="true">
            A↔V
          </span>
        </button>
      )}
      <span className="sel-sep" aria-hidden="true" />
      <button
        type="button"
        id="selBtnComment"
        className="sel-btn"
        aria-label={t('next.rev.comment')}
        data-tip="next.rev.commentTitle"
        onMouseDown={keepFocus}
        onClick={startComment}
      >
        <Icon name="MessageSquareQuote" />
      </button>
      {suggestModeAvailable() && !poemOn && <button
        type="button"
        id="selBtnSuggest"
        className="sel-btn"
        aria-label={t('next.rev.suggestMode')}
        aria-pressed={revUi.mode === 'suggest'}
        data-tip="next.rev.suggestTitle"
        onMouseDown={keepFocus}
        onClick={() => toggleWriteMode()}
      >
        <Icon name="FilePenLine" />
      </button>}
      {trkMenu && onTracking && (
        <div ref={trkMenuRef} id="selTrkMenu" className="sel-trk-menu" role="menu" aria-label={t('next.kerning.selBtn')} onKeyDown={trkMenuKeys}>
          {TRACKING_STEPS.map((step) => (
            <button
              key={step}
              type="button"
              role="menuitemradio"
              aria-checked={tracking?.step === step}
              className="sel-trk-item"
              data-trk-step={step}
              title={trackingTitle(t, lang, step)}
              onMouseDown={keepFocus}
              onClick={() => chooseTrk(step)}
            >
              <span style={{ letterSpacing: TRACKING_EM[step] + 'em' }}>{t(TRACKING_LABEL[step])}</span>
            </button>
          ))}
          <span className="sel-trk-rule" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            className="sel-trk-item"
            data-trk-clear=""
            title={t('next.kerning.clear')}
            disabled={!tracking?.any}
            onMouseDown={keepFocus}
            onClick={() => chooseTrk(null)}
          >
            {t('next.kerning.clear')}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
