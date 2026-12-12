/* BEUK:dictlocal — Per-device opt-in preference for on-device dictation.
   Kept strictly in localStorage (beuk.dictLocal.v1), off by default, never written to the book. */

import { useEffect, useState } from 'react';

export const DICT_LOCAL_PREF_KEY = 'beuk.dictLocal.v1';

const listeners = new Set<() => void>();

export function readLocalDictationPref(): boolean {
  try {
    return globalThis.localStorage?.getItem(DICT_LOCAL_PREF_KEY) === 'on';
  } catch {
    return false;
  }
}

export function writeLocalDictationPref(on: boolean): boolean {
  try {
    if (on) globalThis.localStorage?.setItem(DICT_LOCAL_PREF_KEY, 'on');
    else globalThis.localStorage?.removeItem(DICT_LOCAL_PREF_KEY);
  } catch {
    /* storage unavailable */
  }
  for (const fn of listeners) fn();
  return readLocalDictationPref();
}

export function subscribeLocalDictationPref(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useLocalDictationPref(): boolean {
  const [on, setOn] = useState<boolean>(() => readLocalDictationPref());
  useEffect(() => {
    setOn(readLocalDictationPref());
    return subscribeLocalDictationPref(() => setOn(readLocalDictationPref()));
  }, []);
  return on;
}
