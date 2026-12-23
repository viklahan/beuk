import { useEffect, useState } from 'react';
import { getAgoraActions, getAgoraState } from '../agora/state';
import type { AnchorRange } from './model';
import { setSuggestModeProbe } from './gate';

export { suggestModeActive } from './gate';

/* Ephemeral editorial UI state (Write vs Suggest mode, focused item, inline comment
   composer) + device-local Split Reference View preferences. */

/** SUGGEST MODE IS HELD BACK (V, 2026-12-10, "Split it"): PR A ships comments, replies, the split reference view and
 *  the selection toolbar; Suggest mode waits for its rework in its own PR (docs/ENGINEERING.md, "Held: Suggest mode").
 *  This is the one switch. Off: nothing in the interface turns Suggest on, makes a suggestion or accepts one —
 *  the toolbar button, its shortcut, the selection bar's control and the revision bar's Write/Suggest switch are not
 *  drawn, setWriteMode/toggleWriteMode stay in Write, and useSectionEditorial hands the interface no suggestions (a
 *  book's stored `revisions` are kept as they are, and shown nowhere). The code, its strings and its tests stay: the
 *  tests turn it on with setSuggestModeForTests(true). */
export const SUGGEST_MODE_AVAILABLE = false;
let suggestOverride: boolean | null = null;
/** Whether Suggest mode can be used: the switch, unless a test turned it on or off. */
export function suggestModeAvailable(): boolean {
  return suggestOverride ?? SUGGEST_MODE_AVAILABLE;
}

export type WriteMode = 'write' | 'suggest';
export type SplitTab = 'revisions' | 'chapter' | 'bible' | 'notes' | 'files';

export type EditorialUiState = {
  mode: WriteMode;
  activeId: string | null;
  composer: AnchorRange | null;
  splitOpen: boolean;
  splitTab: SplitTab;
  splitSectionId: string | null;
  splitFileId: string | null;
  splitRatio: number;
};

const SPLIT_PREF_KEY = 'beuk.split.v1';

type SplitPrefs = {
  open?: boolean;
  tab?: SplitTab;
  ratio?: number;
};

/** The side pane's share of the desk, at least and at most. */
export const SPLIT_MIN = 0.28;
export const SPLIT_MAX = 0.58;
function clampRatio(v: unknown): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0.4;
  return Math.max(SPLIT_MIN, Math.min(SPLIT_MAX, n));
}

function validTab(v: unknown): SplitTab {
  return v === 'revisions' || v === 'chapter' || v === 'bible' || v === 'notes' || v === 'files' ? v : 'revisions';
}

function readSplitPrefs(): SplitPrefs {
  try {
    const raw = localStorage.getItem(SPLIT_PREF_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      open: parsed.open === true,
      tab: validTab(parsed.tab),
      ratio: clampRatio(parsed.ratio),
    };
  } catch {
    return {};
  }
}

function saveSplitPrefs(st: EditorialUiState): void {
  try {
    localStorage.setItem(
      SPLIT_PREF_KEY,
      JSON.stringify({
        open: st.splitOpen,
        tab: st.splitTab,
        ratio: st.splitRatio,
      }),
    );
  } catch {
    /* private/sandboxed storage: keep in-memory */
  }
}

function initialState(): EditorialUiState {
  const p = readSplitPrefs();
  return {
    mode: 'write',
    activeId: null,
    composer: null,
    splitOpen: p.open === true,
    splitTab: p.tab ?? 'revisions',
    splitSectionId: null,
    splitFileId: null,
    splitRatio: clampRatio(p.ratio),
  };
}

let state: EditorialUiState = initialState();
const listeners = new Set<() => void>();
// the guard the writers outside the editor ask (gate.ts): Suggest mode is on when it can be used and is chosen
setSuggestModeProbe(() => suggestModeAvailable() && state.mode === 'suggest');

function emit(patch: Partial<EditorialUiState>, persist = false): void {
  state = { ...state, ...patch };
  if (persist) saveSplitPrefs(state);
  listeners.forEach((fn) => fn());
}

export function getEditorialUi(): EditorialUiState {
  return state;
}

export function useEditorialUi(): EditorialUiState {
  const [snap, setSnap] = useState<EditorialUiState>(() => state);
  useEffect(() => {
    const sync = () => setSnap(state);
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);
  return snap;
}

export function setWriteMode(mode: WriteMode): void {
  if (mode === 'suggest' && !suggestModeAvailable()) return; // held back: Write only
  if (state.mode === mode) return;
  emit({ mode });
}

export function toggleWriteMode(): WriteMode {
  const next: WriteMode = state.mode === 'suggest' || !suggestModeAvailable() ? 'write' : 'suggest';
  if (next !== state.mode) emit({ mode: next });
  return next;
}

export function focusEditorialItem(id: string | null): void {
  if (state.activeId === id) return;
  emit({ activeId: id });
}

export function openCommentComposer(anchor: AnchorRange): void {
  if (getAgoraState().activeBook) {
    getAgoraActions()?.openFeedback('chapter');
    return;
  }
  emit({ composer: anchor });
}

export function closeCommentComposer(): void {
  if (!state.composer) return;
  emit({ composer: null });
}

export function setSplitOpen(open: boolean, tab?: SplitTab): void {
  emit({ splitOpen: open, ...(tab ? { splitTab: tab } : {}) }, true);
}

export function toggleSplitView(tab?: SplitTab): boolean {
  const next = !state.splitOpen;
  emit({ splitOpen: next, ...(next && tab ? { splitTab: tab } : {}) }, true);
  return next;
}

export function setSplitTab(tab: SplitTab): void {
  if (state.splitTab === tab && state.splitOpen) return;
  emit({ splitOpen: true, splitTab: tab }, true);
}

export function setSplitSectionId(id: string | null): void {
  if (state.splitSectionId === id) return;
  emit({ splitSectionId: id });
}

export function setSplitFileId(id: string | null): void {
  if (state.splitFileId === id) return;
  emit({ splitFileId: id });
}

export function setSplitRatio(ratio: number): void {
  const next = clampRatio(ratio);
  if (Math.abs(state.splitRatio - next) < 0.002) return;
  emit({ splitRatio: next }, true);
}

/** Tests only: turn the held Suggest mode on (true) or off (false), or back to the switch (null). Leaving it off puts
 *  the editor back in Write. */
export function setSuggestModeForTests(on: boolean | null): void {
  suggestOverride = on;
  if (!suggestModeAvailable() && state.mode === 'suggest') emit({ mode: 'write' });
}

/** Test helper: reset editorial UI state cleanly between test cases. */
export function resetEditorialUi(): void {
  state = initialState();
  listeners.forEach((fn) => fn());
}
