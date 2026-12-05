import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { escKey } from '@book/editor/index.js';
import { useMeta, useSpine } from '../book/hooks';
import { arrivingRefusal } from '../book/notArrived';
import { TOAST_ACTION_MS, useDismissToasts, useToast } from '../shell/Toasts';
import { useLocale } from '../i18n/LocaleProvider';
import { styleSettle } from '../style/session';
import { bookIndent, depthLabel, emDepth, emOf, RULER_MAX_EM, RULER_STEP_EM, setBookIndent, snapEm, stepEm, type Measure } from './indent';

/* BEUK:indentruler — the ruler above the writing page (the rules are in indent.ts; V's ruling, 2026-11-30).

   - The scale runs from the text column's start to its end (measured on the editor: its box less its own padding),
     its ticks in em of the editor's own type: a numbered tick each em, a half-em tick, and quarter-em ticks over the
     marker's range.
   - The first-line marker stands at the book's indent. Dragging it (mouse, pen or touch: pointer events) moves the
     page's indent with it, and letting go writes the book's indentDepth through the Style tab's own path; a key writes
     after the Style session's pause (a run of presses is one write). Snapping: quarter-em steps from 0 to 4 em (the
     deepest of the Style list's four is 2.5 em; quarter ems are the finest step a writer can tell apart at 19 px type,
     and they keep the value readable, "1.75 em").
   - Keys: Arrow Right / Left (mirrored in a right-to-left book, so the key that points into the line deepens the
     indent), Arrow Up / Down, Page Up / Down a whole em, Home 0, End 4 em. Its name says the value.
   - A book whose paragraphs are spaced (paraMode "block") shows its marker disabled, at the depth an indent would take,
     and a note naming the Style tab's switch: the ruler sets the depth only, the paragraph mode stays the Style tab's
     one control (a ruler that switched the book's whole paragraph look would be a second, hidden switch for it).
   - A right-to-left book: the scale, the ticks and the marker start at the inline start (the right), as the indent does.
   - The page itself is told what to draw, whether or not the ruler is shown: data-para (indent | block), data-first
     (a body section: its first paragraph is the book's p.first), data-type (the section's type: a dedication and a
     copyright page set every paragraph flush) and --book-indent (the depth, or the depth being dragged), read by
     styles/ruler.css. */

type Props = {
  /** The page (#manuscript): it carries the indent the stylesheet draws. */
  page: RefObject<HTMLDivElement | null>;
  editor: Editor | null;
  dir: 'ltr' | 'rtl';
  section: Y.Map<unknown> | null;
  /** The ruler is drawn (the page shows prose: not a generated page, not a poem). */
  shown: boolean;
};

/** The ruler's change toast: one at a time (a later move replaces it), up as long as other Undo toasts. */
const RULER_TOAST = 'indentruler';
const RULER_TOAST_MS = TOAST_ACTION_MS;
/** A value set apart from the text around it (Unicode first-strong isolate), so bidi reordering can't split it. */
export const isolate = (s: string): string => '\u2068' + s + '\u2069';

const FALLBACK: Measure & { start: number; end: number } = { font: 19, root: 16, column: 0, start: 0, end: 0 };
const px = (v: string | null | undefined, d: number) => {
  const n = parseFloat(v ?? '');
  return Number.isFinite(n) && n > 0 ? n : d;
};

export function IndentRuler({ page, editor, dir, section, shown }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  const dismiss = useDismissToasts();
  const spine = useSpine();
  const theme = useMeta('theme');
  const { mode, depth } = bookIndent(theme);
  const block = mode === 'block';
  // a depth being dragged, or written by a key and not yet in the book: shown until the book's own changes
  const [live, setLive] = useState<string | null>(null);
  useEffect(() => setLive(null), [depth, mode]);
  const now = live ?? depth;
  const body = !section || String(section.get(escKey('kind')) ?? 'body') === 'body';
  const type = section ? String(section.get(escKey('type')) ?? 'chapter') : 'chapter';
  // buildBookCss's p.first is contentBlocksToHtml's isFirst: a body section, but not a Part (partDividerHtml sets its
  // text with isFirst false, so a Part's first paragraph is indented in the book)
  const first = body && type !== 'part';

  // the page draws the book's indent (and the one being dragged)
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    el.setAttribute('data-para', mode);
    el.setAttribute('data-type', type);
    el.style.setProperty('--book-indent', now);
    if (first) el.setAttribute('data-first', '');
    else el.removeAttribute('data-first');
  });

  // the text column, measured on the editor
  const scale = useRef<HTMLDivElement>(null);
  const [m, setM] = useState(FALLBACK);
  useLayoutEffect(() => {
    const ed = editor?.view.dom as HTMLElement | undefined;
    const sc = scale.current?.parentElement;
    if (!ed || !sc || !shown) return;
    const measure = () => {
      const r = ed.getBoundingClientRect();
      const box = sc.getBoundingClientRect();
      if (!r.width || !box.width) return;
      const cs = getComputedStyle(ed);
      const padS = px(cs.paddingInlineStart, 0), padE = px(cs.paddingInlineEnd, 0);
      const font = px(cs.fontSize, FALLBACK.font);
      const root = px(getComputedStyle(document.documentElement).fontSize, FALLBACK.root);
      // the column's edges from the ruler's own: in DOMRect x and width, so the start side follows the book's direction
      const fromStartSide = r.x - box.x, fromEndSide = box.x + box.width - (r.x + r.width);
      const ltr = dir !== 'rtl';
      const start = (ltr ? fromStartSide : fromEndSide) + padS;
      const end = (ltr ? fromEndSide : fromStartSide) + padE;
      const next = { font, root, column: r.width - padS - padE, start, end };
      setM((cur) => (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(cur[k] - next[k]) < 0.5) ? cur : next);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(ed);
    ro?.observe(sc); // a window resize changes one of the two boxes, so no window listener is needed
    return () => ro?.disconnect();
  }, [editor, dir, shown]);

  const em = Math.round(emOf(now, m) * 100) / 100;
  const label = depthLabel(now);
  const noteId = useId();

  // V 2026-12-02 (invitee feedback: "a way to go back in case the paragraphs are accidentally moved"; V confirmed
  // Ctrl+Z does not take a ruler move back, as the editor's undo holds the chapter's text, not the book's style): every
  // move the ruler writes says what it did, book-wide, with an Undo. A run of moves (key presses, drags while the toast
  // is up) is one change from where the run began, so one Undo takes the whole run back.
  const run = useRef<{ from: string; at: number } | null>(null);
  const said = (from: string, to: string) => {
    dismiss(RULER_TOAST);
    if (from === to) {
      run.current = null; // back where the run began: nothing to undo
      return;
    }
    // each depth isolated (FSI … PDI): in a right-to-left language "1.5 em" otherwise splits around the arrow
    toast(t('rulerUndo.changed', { from: isolate(depthLabel(from)), to: isolate(depthLabel(to)) }), 'Undo2', {
      label: t('chop.undo'),
      tag: RULER_TOAST,
      ms: RULER_TOAST_MS,
      onClick: () => {
        run.current = null;
        setLive(from);
        void setBookIndent(from).then((ok) => {
          if (ok) {
            toast(t('chop.undone'), 'Undo2');
            return;
          }
          setLive(null);
          const why = arrivingRefusal(spine, t);
          if (why) toast(why, 'Info');
        });
      },
    });
  };

  const commit = (d: string, paused = false) => {
    if (d === depth) {
      setLive(null);
      return;
    }
    setLive(d);
    void setBookIndent(d, paused).then((ok) => {
      if (ok) {
        const at = Date.now();
        if (!run.current || at - run.current.at > RULER_TOAST_MS) run.current = { from: depth, at };
        else run.current.at = at;
        said(run.current.from, d);
        return;
      }
      setLive(null);
      // refused: said, not a silent snap back. The Style session waits while a chapter's text is on its way from
      // another tab (the whole book is 1.0's state); the reason is the one every multi-chapter action gives
      const why = arrivingRefusal(spine, t);
      if (why) toast(why, 'Info');
    });
  };

  // a drag: the marker follows the pointer from where it was grabbed, in quarter ems; a press that does not move
  // (a click, a tap) writes nothing, so a depth set elsewhere off the quarter grid is never snapped by touching it
  const drag = useRef<{ id: number; x: number; from: number; moved: boolean } | null>(null);
  const at = (e: { clientX: number }, g = drag.current!) => {
    const dx = (e.clientX - g.x) * (dir === 'rtl' ? -1 : 1);
    return snapEm(g.from + dx / m.font);
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (block || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.focus();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* jsdom, or a pointer already gone */
    }
    drag.current = { id: e.pointerId, x: e.clientX, from: Math.min(em, RULER_MAX_EM), moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    if (!g.moved && Math.abs(e.clientX - g.x) < 3) return;
    g.moved = true;
    setLive(emDepth(at(e)));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (!g.moved && Math.abs(e.clientX - g.x) < 3) {
      setLive(null);
      return;
    }
    commit(emDepth(at({ clientX: e.clientX }, g)));
  };
  const onPointerCancel = () => {
    drag.current = null;
    setLive(null);
  };

  // the capture lost while a drag is still on (the marker went away, or something else took the pointer): the drag ends
  // as a cancel does, nothing written. The loss that follows every pointerup finds no drag and does nothing.
  const onLostCapture = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current && drag.current.id === e.pointerId) onPointerCancel();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (block) return;
    const deeper = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const shallower = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    let next: number | null = null;
    if (e.key === deeper || e.key === 'ArrowUp') next = stepEm(em, RULER_STEP_EM);
    else if (e.key === shallower || e.key === 'ArrowDown') next = stepEm(em, -RULER_STEP_EM);
    else if (e.key === 'PageUp') next = stepEm(em, 1);
    else if (e.key === 'PageDown') next = stepEm(em, -1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = RULER_MAX_EM;
    if (next === null) return;
    e.preventDefault();
    if (Math.abs(next - em) < 0.001) return; // nothing moves (the range's end, or a depth above it)
    commit(emDepth(next), true);
  };

  if (!shown) return null;
  const width = m.column ? m.column / m.font : 0;
  const whole = Math.max(Math.floor(width), Math.ceil(RULER_MAX_EM));
  const ticks: { at: number; kind: 'em' | 'half' | 'quarter' }[] = [];
  for (let q = 0; q <= whole * 4; q++) {
    const pos = q / 4;
    if (width && pos > width + 0.001) break;
    const kind = q % 4 === 0 ? 'em' : q % 2 === 0 ? 'half' : 'quarter';
    if (kind === 'quarter' && pos > RULER_MAX_EM) continue;
    ticks.push({ at: pos, kind });
  }
  return (
    <div className={'indent-ruler' + (block ? ' irl-block' : '')} dir={dir} role="group" aria-label={t('indentRuler.label')}>
      <div className="irl-scale" ref={scale} style={m.column ? { marginInlineStart: m.start, marginInlineEnd: m.end, fontSize: m.font } : undefined}>
        {ticks.map((k) => (
          <span key={k.at} className={'irl-tick irl-' + k.kind} style={{ insetInlineStart: k.at + 'em' }} aria-hidden="true">
            {k.kind === 'em' && <span className="irl-num">{k.at}</span>}
          </span>
        ))}
        <span className="irl-span" style={{ inlineSize: Math.min(em, width || em) + 'em' }} aria-hidden="true" />
        <div
          className="irl-marker"
          role="slider"
          tabIndex={0}
          style={{ insetInlineStart: em + 'em' }}
          aria-label={t('indentRuler.marker', { v: label })}
          aria-valuemin={0}
          aria-valuemax={Math.max(RULER_MAX_EM, em)}
          aria-valuenow={em}
          aria-valuetext={label}
          aria-orientation="horizontal"
          aria-disabled={block ? 'true' : undefined}
          aria-describedby={block ? noteId : undefined}
          data-tip={block ? undefined : 'indentRuler.hint'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onLostPointerCapture={onLostCapture}
          onKeyDown={onKeyDown}
          onBlur={() => styleSettle()}
        />
      </div>
      <span className="irl-value" aria-hidden="true">
        {/* the number before its unit in either direction ("2 em", not "em 2" in a right-to-left book) */}
        <bdi dir="ltr">{label}</bdi>
      </span>
      {block && (
        <p className="irl-note" id={noteId}>
          {t('indentRuler.blockNote', { indent: t('type.paraIndent'), tab: t('tab.type'), section: t('type.rhythmH') })}
        </p>
      )}
    </div>
  );
}
