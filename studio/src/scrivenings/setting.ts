import { useSyncExternalStore } from 'react';

/* BEUK:scrivenings — whether this device reads the book as one page: a view setting of this device only (localStorage
   beuk.scrivenings.v1), like the desk's line spacing. Never in the book, never on the shelf. Off by default. */

export const SCRIVENINGS_KEY = 'beuk.scrivenings.v1';

function read(): boolean {
  try {
    return globalThis.localStorage?.getItem(SCRIVENINGS_KEY) === 'on';
  } catch {
    return false;
  }
}

let current: boolean | null = null;
const subs = new Set<() => void>();
const fire = () => subs.forEach((fn) => fn());

export function scriveningsOn(): boolean {
  if (current === null) current = read();
  return current;
}

/** Set it, and keep it on this device (storage that refuses it leaves the setting for this page only). */
export function setScrivenings(on: boolean): void {
  current = on;
  try {
    if (on) globalThis.localStorage?.setItem(SCRIVENINGS_KEY, 'on');
    else globalThis.localStorage?.removeItem(SCRIVENINGS_KEY);
  } catch {
    /* blocked or full: the setting holds for this page */
  }
  fire();
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== SCRIVENINGS_KEY && e.key !== null) return;
    const next = read();
    if (next === current) return;
    current = next;
    fire();
  });
}

export function useScrivenings(): boolean {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    scriveningsOn,
    scriveningsOn,
  );
}

/** Tests: forget the setting read. */
export function resetScrivenings(): void {
  current = null;
  fire();
}
