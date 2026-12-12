/* BEUK:dictlocal — Engine selection router and reactive UI store for download consent & slow-device notice.
   Decision table (desktop & tablet only; phones skip on-device dictation):
   1. Browser has SpeechRecognition, writer has NOT opted in, language in DICT_LANGS -> browser engine (default)
   2. Browser has NO SpeechRecognition -> on-device (after explicit download consent)
   3. Writer opted in ("Dictate on this device") -> on-device (after explicit download consent)
   4. Language is a Whisper-only book language (pa, as) -> on-device (after explicit download consent) */

import { useEffect, useState } from 'react';
import { canRunLocalDictation } from './device';
import { isLocalOnlyBookLang, isWhisperSupported } from './languages';
import { hasModelMarker, isDictationModelCached, removeDictationModel } from './modelCache';
import { disposeLocalEngineResources } from './LocalSpeechRecognition';
import { readLocalDictationPref } from './prefs';

export interface DictLangInfoShape {
  lang: string;
  fallback: boolean;
  book: string;
  code: string;
  chosen: boolean;
  localOnly?: boolean;
}

export interface DictLocalUiState {
  dialogOpen: boolean;
  dialogReason: 'no-browser' | 'opt-in' | 'language' | 'settings';
  dialogLangCode: string;
  modelCached: boolean;
  slowNotice: boolean;
}

type PendingContinue = (() => void) | null;

let uiState: DictLocalUiState = {
  dialogOpen: false,
  dialogReason: 'no-browser',
  dialogLangCode: '',
  modelCached: false,
  slowNotice: false,
};
let pendingAfterDownload: PendingContinue = null;
const uiListeners = new Set<() => void>();

function emitUi(): void {
  const snapshot = { ...uiState };
  uiState = snapshot;
  for (const fn of uiListeners) fn();
}

export function getDictLocalUiState(): DictLocalUiState {
  return uiState;
}

export function subscribeDictLocalUi(fn: () => void): () => void {
  uiListeners.add(fn);
  return () => {
    uiListeners.delete(fn);
  };
}

export function useDictLocalUi(): DictLocalUiState {
  const [st, setSt] = useState<DictLocalUiState>(() => uiState);
  useEffect(() => {
    setSt(uiState);
    return subscribeDictLocalUi(() => setSt(uiState));
  }, []);
  return st;
}

export async function refreshModelCachedStatus(): Promise<boolean> {
  const cached = await isDictationModelCached();
  if (uiState.modelCached !== cached) {
    uiState = { ...uiState, modelCached: cached };
    emitUi();
  }
  return cached;
}

export function openDownloadDialog(opts: {
  reason: DictLocalUiState['dialogReason'];
  langCode?: string;
  onComplete?: () => void;
}): void {
  pendingAfterDownload = opts.onComplete ?? null;
  uiState = {
    ...uiState,
    dialogOpen: true,
    dialogReason: opts.reason,
    dialogLangCode: opts.langCode ?? '',
  };
  emitUi();
}

export function closeDownloadDialog(completed = false): void {
  const cb = completed ? pendingAfterDownload : null;
  pendingAfterDownload = null;
  uiState = {
    ...uiState,
    dialogOpen: false,
    modelCached: completed ? true : uiState.modelCached,
  };
  emitUi();
  if (cb) cb();
}

export function setSlowMachineNotice(show: boolean): void {
  if (uiState.slowNotice === show) return;
  uiState = { ...uiState, slowNotice: show };
  emitUi();
}

export async function removeModelAndRefresh(): Promise<void> {
  disposeLocalEngineResources();
  await removeDictationModel();
  uiState = { ...uiState, modelCached: false, slowNotice: false };
  emitUi();
}

export function resetDictLocalUiState(): void {
  pendingAfterDownload = null;
  uiState = {
    dialogOpen: false,
    dialogReason: 'no-browser',
    dialogLangCode: '',
    modelCached: hasModelMarker(),
    slowNotice: false,
  };
  emitUi();
}

export function hasBrowserSpeechRecognition(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return typeof (w.SpeechRecognition || w.webkitSpeechRecognition) === 'function';
}

export function getBrowserSpeechCtor(): (new () => unknown) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/** Decide whether the on-device Whisper engine should handle dictation for the given language info. */
export function shouldUseLocalEngine(info?: DictLangInfoShape | null): {
  useLocal: boolean;
  reason: DictLocalUiState['dialogReason'];
} {
  if (!canRunLocalDictation()) {
    return { useLocal: false, reason: 'no-browser' };
  }
  const hasBrowser = hasBrowserSpeechRecognition();
  const optedIn = readLocalDictationPref();
  const langCode = info?.code || info?.book || '';
  const localOnlyLang = !!(info?.localOnly || isLocalOnlyBookLang(langCode));

  if (localOnlyLang && isWhisperSupported(langCode)) {
    return { useLocal: true, reason: 'language' };
  }
  if (optedIn && (!langCode || isWhisperSupported(info?.lang || langCode))) {
    return { useLocal: true, reason: 'opt-in' };
  }
  if (!hasBrowser) {
    return { useLocal: true, reason: 'no-browser' };
  }
  return { useLocal: false, reason: 'no-browser' };
}

export interface DictLocalBridge {
  canLocal: () => boolean;
  usingLocal: (info?: DictLangInfoShape | null) => boolean;
  needsDownload: (info?: DictLangInfoShape | null) => boolean;
  requestDownload: (info: DictLangInfoShape | null | undefined, onReady: () => void) => void;
  ctorFor: (info?: DictLangInfoShape | null) => (new () => unknown) | null;
}
