import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/core';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { expandAnchorForComment } from '../revision/model';
import { openCommentComposer, toggleWriteMode, useEditorialUi } from '../revision/state';
import { editorText } from './insert';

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

export function SelectionToolbar({ editor, host, marks, onMark, onTool, shown }: Props) {
  const { t, dir } = useLocale();
  const revUi = useEditorialUi();
  const barRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const dismissedRef = useRef(false);
  const lastSelKeyRef = useRef('');
  const [placed, setPlaced] = useState<Placed | null>(null);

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

  useEffect(() => {
    if (!editor || !shown) {
      setPlaced(null);
      return;
    }
    const onSel = () => measure();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && placed) {
        dismissedRef.current = true;
        setPlaced(null);
      }
    };
    const hostEl = host.current;
    const onHostPointerDown = () => {
      draggingRef.current = true;
      setPlaced(null);
    };
    const onWindowPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (barRef.current?.contains(target)) return;
      if (hostEl?.contains(target)) return;
      setPlaced(null);
    };
    const onWindowPointerUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      requestAnimationFrame(() => measure());
    };
    const onScrollOrResize = () => {
      if (!draggingRef.current) measure();
    };

    editor.on('selectionUpdate', onSel);
    editor.on('update', onSel);
    hostEl?.addEventListener('pointerdown', onHostPointerDown);
    window.addEventListener('pointerdown', onWindowPointerDown, true);
    window.addEventListener('pointerup', onWindowPointerUp, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    measure();

    return () => {
      editor.off('selectionUpdate', onSel);
      editor.off('update', onSel);
      hostEl?.removeEventListener('pointerdown', onHostPointerDown);
      window.removeEventListener('pointerdown', onWindowPointerDown, true);
      window.removeEventListener('pointerup', onWindowPointerUp, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [editor, host, shown, measure, placed]);

  if (!placed || !editor || !shown || typeof document === 'undefined') return null;

  const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault();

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
      <button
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
      </button>
    </div>,
    document.body,
  );
}
