/*
 * The book viewer's timings and the pure rules of its motion, each once, verbatim from the prototype V accepted
 * (book-viewer-proto/index.html; spec 2026-11-28 "Decisions as V made them"). No DOM.
 */
import type { Dir } from './types';

export const TURN_MS = 420; /* a key or click turn, ease-in-out cubic */
export const RIFFLE_SCALE = 0.7; /* a queued turn (a held key riffles), ease-out */
export const JUMP_SCALE = 1.15; /* a turn across more than one spread */
export const PEEK_MS = 260;
export const PEEK_LEAVE_MS = 220;
export const RELEASE_MIN_MS = 140;
export const RELEASE_MAX_SCALE = 1.1;
export const FLICK_PX_PER_MS = 0.45;
export const FLICK_WINDOW_MS = 100;
export const DRAG_START_PX = 6;
export const COVER_MS = 900;
export const COVER_EASE = 'cubic-bezier(.45,.05,.35,1)';
export const REDUCED_FADE_MS = 240;
export const EBOOK_SLIDE_MS = 300;
export const EBOOK_EASE = 'cubic-bezier(.2,.75,.25,1)';
export const CONTROLS_FADE_MS = 2400;
export const READY_WAIT_MS = 250;
export const CURL = 0.5;
export const SHADOW = 0.6;

export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number): number => 1 - Math.pow(1 - t, 3);

/** How high the corner rises at the middle of a key turn (prototype goTo): pageH × (0.06 + 0.2 × curl). */
export const turnLift = (pageH: number, curl = CURL): number => pageH * (0.06 + 0.2 * curl);
/** A turn's duration (prototype goTo): ×0.7 when queued (riffling), ×1.15 across more than one spread. */
export const turnMs = (fast: boolean, spreads: number): number => TURN_MS * (fast ? RIFFLE_SCALE : 1) * (Math.abs(spreads) > 1 ? JUMP_SCALE : 1);
/** The corner peek's offset (prototype setPeek): k = pageW × (0.05 + 0.07 × curl). */
export const peekK = (pageW: number, curl = CURL): number => pageW * (0.05 + 0.07 * curl);

export type Sample = { x: number; t: number };
/** px/ms over the last 100 ms before release (prototype releaseVelocity): a drag that stops and is then let go is not
 *  a flick. */
export function releaseVelocity(samples: Sample[], xNow: number, now: number): number {
  const s = samples.concat([{ x: xNow, t: now }]).filter((p) => p.t >= now - FLICK_WINDOW_MS);
  if (s.length < 2) return 0;
  const a = s[0]!, b = s[s.length - 1]!;
  return b.t - a.t > 8 ? (b.x - a.x) / (b.t - a.t) : 0;
}
/** Whether a released drag completes the turn (prototype endPointer): past halfway, or a flick the turn's way past
 *  4%; never when the pointer was cancelled. */
export function releaseCompletes(progress: number, vx: number, dir: Dir, cancelled: boolean): boolean {
  const flick = (dir > 0 ? -vx : vx) > FLICK_PX_PER_MS;
  return !cancelled && (progress > 0.5 || (flick && progress > 0.04));
}
/** The release's duration (prototype endPointer): scaled by the distance left, 140 ms to 1.1 × the turn. */
export const releaseMs = (dist: number, pageW: number): number => clamp(TURN_MS * (0.3 + (0.7 * dist) / (2 * pageW)), RELEASE_MIN_MS, TURN_MS * RELEASE_MAX_SCALE);

/** The e-book's drag (prototype ebEnd): a page turn when |dx| > 0.18 of a page or |vx| > 0.4 px/ms; dx < 0 goes on. */
export function ebookDragTurn(dx: number, vx: number, step: number, cancelled: boolean): 0 | 1 | -1 {
  if (cancelled || !(Math.abs(dx) > step * 0.18 || Math.abs(vx) > 0.4)) return 0;
  return dx < 0 ? 1 : -1;
}
/** The e-book's tap (prototype ebEnd): the first 30% of the screen goes back, anywhere else goes on. */
export const ebookTap = (fracX: number): 1 | -1 => (fracX < 0.3 ? -1 : 1);

export type ViewerAction = 'next' | 'prev' | 'home' | 'end' | 'full' | 'toc' | 'mode' | 'open' | null;
/** The viewer's keys (prototype keydown; #83's reading keys): → PageDown Space go on, ← PageUp Shift+Space go back,
 *  Home End, F full screen, C contents, M print ⇄ e-book, Enter opens the closed book. None with Ctrl/Alt/Meta. */
export function viewerKey(e: { key: string; shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean }, closed = false): ViewerAction {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  const k = e.key;
  if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) return 'next';
  if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey)) return 'prev';
  if (k === 'Home') return 'home';
  if (k === 'End') return 'end';
  if (k === 'f' || k === 'F') return 'full';
  if (k === 'c' || k === 'C') return 'toc';
  if (k === 'm' || k === 'M') return 'mode';
  if (k === 'Enter' && closed) return 'open';
  return null;
}
