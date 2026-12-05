import { useSyncExternalStore } from 'react';
import type { UiKey } from '../i18n/strings';

/* BEUK:deskspacing — the writing desk's line spacing (V, 2026-12-02). A view setting of this device only: the
   toolbar's Spacing button (and Ctrl+Shift+2, Cmd+Shift+2 on a Mac) cycles Standard → 1.5 lines → Double → Standard.

   It changes ONLY the editor's own line height on screen: the page (#manuscript) takes data-desk-spacing and the
   stylesheet (styles/charpalette.css) sets the editor's line-height from it. Standard sets no attribute, so the desk is
   exactly today's. Nothing here touches the book (its theme, its text, its Y documents), the preview, print, the page
   counts or any export; it is kept in localStorage (beuk.deskSpacing.v1), never in the book or on the shelf.

   The values ("lines", as a word processor's line spacing menu names them): single spacing is taken as 1.2 times the
   type size, so 1.5 lines is a line-height of 1.8 and Double 2.4. Standard stays the desk's own 1.6 (shell.css
   .ms-page), which is between single and 1.5 lines. */

export const DESK_SPACING_KEY = 'beuk.deskSpacing.v1';
export type DeskSpacing = 'standard' | '1.5' | '2';
export const DESK_SPACINGS: readonly DeskSpacing[] = ['standard', '1.5', '2'];
/** Each setting's name in the interface. */
export const DESK_SPACING_NAME: Readonly<Record<DeskSpacing, UiKey>> = { standard: 'ds.standard', '1.5': 'ds.oneHalf', '2': 'ds.double' };

const valid = (v: unknown): v is DeskSpacing => typeof v === 'string' && (DESK_SPACINGS as readonly string[]).includes(v);

function read(): DeskSpacing {
  try {
    const v = globalThis.localStorage?.getItem(DESK_SPACING_KEY);
    return valid(v) ? v : 'standard';
  } catch {
    return 'standard';
  }
}

let current: DeskSpacing | null = null;
const subs = new Set<() => void>();
const fire = () => subs.forEach((fn) => fn());

/** This device's desk spacing (Standard when nothing, or nothing valid, is stored, or storage cannot be read). */
export function deskSpacing(): DeskSpacing {
  if (current === null) current = read();
  return current;
}

/** Set it, and keep it on this device (storage that refuses it leaves the setting for this page only). */
export function setDeskSpacing(next: DeskSpacing): void {
  if (!valid(next)) return;
  current = next;
  try {
    if (next === 'standard') globalThis.localStorage?.removeItem(DESK_SPACING_KEY);
    else globalThis.localStorage?.setItem(DESK_SPACING_KEY, next);
  } catch {
    /* blocked or full: the setting holds for this page */
  }
  fire();
}

/** The next setting: Standard → 1.5 lines → Double → Standard. Returns it. */
export function cycleDeskSpacing(): DeskSpacing {
  const i = DESK_SPACINGS.indexOf(deskSpacing());
  const next = DESK_SPACINGS[(i + 1) % DESK_SPACINGS.length]!;
  setDeskSpacing(next);
  return next;
}

/** Another tab of this browser changed it: this one follows. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== DESK_SPACING_KEY && e.key !== null) return;
    const next = read();
    if (next === current) return;
    current = next;
    fire();
  });
}

export function useDeskSpacing(): DeskSpacing {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    deskSpacing,
    deskSpacing,
  );
}

/** Tests: forget the setting read (the next read takes storage again). */
export function resetDeskSpacing(): void {
  current = null;
  fire();
}

/** Whether a key event is the shortcut: Ctrl+Shift+2 on Windows and Linux, Cmd+Shift+2 on a Mac. The key is read by
 *  its place (code Digit2), so the shortcut is the same key on QWERTY, QWERTZ and AZERTY (where the digits take Shift). */
export function isDeskSpacingKey(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'> & { isComposing?: boolean }, mac: boolean): boolean {
  if (e.altKey || !e.shiftKey || e.isComposing) return false;
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && e.code === 'Digit2';
}
