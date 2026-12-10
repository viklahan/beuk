import { useSyncExternalStore } from 'react';

/* BEUK:findreplace — the find bar's own state, kept outside the chapter editor: choosing another chapter remounts the
   editor (the Desk keys it by section), and the bar, its words and its options stay as the writer left them. Nothing
   here is saved: a reload closes the bar. */

export type Scope = 'chapter' | 'book';
export type FindState = {
  open: boolean;
  /** the Replace row shown */
  replace: boolean;
  query: string;
  to: string;
  scope: Scope;
  matchCase: boolean;
  wholeWord: boolean;
  /** a chapter chosen from the Whole book list: once its editor is there, its first match is selected */
  goFirst: boolean;
  /** asks the bar to focus its find field (a shortcut pressed while it is open) */
  focusTick: number;
};

let state: FindState = { open: false, replace: false, query: '', to: '', scope: 'chapter', matchCase: false, wholeWord: false, goFirst: false, focusTick: 0 };
const subs = new Set<() => void>();

export function findState(): FindState {
  return state;
}
export function setFind(patch: Partial<FindState>): void {
  state = { ...state, ...patch };
  subs.forEach((fn) => fn());
}
/** Open the bar (Find, or Find and Replace) and put the cursor in its find field. */
export function openFind(replace: boolean): void {
  setFind({ open: true, replace: replace || state.replace, focusTick: state.focusTick + 1 });
}
export function useFind(): FindState {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    () => state,
    () => state,
  );
}
/** Tests: the bar as a fresh page has it. */
export function resetFind(): void {
  setFind({ open: false, replace: false, query: '', to: '', scope: 'chapter', matchCase: false, wholeWord: false, goFirst: false, focusTick: 0 });
}

/** Whether a key event is one of the bar's shortcuts: Ctrl/Cmd+F opens Find; Ctrl+H (Windows, Linux) or Cmd+Shift+H
 *  (a Mac: Cmd+H hides the app there, and Ctrl+H deletes a letter) opens Find and Replace. */
export function shortcutOf(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>, mac: boolean): 'find' | 'replace' | null {
  if (e.altKey || typeof e.key !== 'string') return null;
  const k = e.key.toLowerCase();
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod) return null;
  if (k === 'f' && !e.shiftKey) return 'find';
  if (k === 'h' && (mac ? e.shiftKey : !e.shiftKey)) return 'replace';
  return null;
}
export const isMac = (): boolean => {
  const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { userAgentData?: { platform?: string } });
  const p = nav ? nav.userAgentData?.platform || nav.platform || nav.userAgent : '';
  return /mac|iphone|ipad|ipod/i.test(p);
};
