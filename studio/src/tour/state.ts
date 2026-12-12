import { useEffect, useState } from 'react';
import {
  getAccountTour,
  saveAccountTour,
  type AccountTourInfo,
  type AccountTourStatus,
} from '../cloud/cloud';
import type { TourCenterTab, TourTrackId } from './tracks';

export type TourStatus = AccountTourStatus;
export type TourPhase = 'idle' | 'invite' | 'picker' | 'spotlight';

export type ImportedBookContext = {
  title: string;
  chapters: number;
};

export type TourUiState = {
  phase: TourPhase;
  track: TourTrackId;
  step: number;
  replay: boolean;
  returnTab: TourCenterTab | null;
  imported: ImportedBookContext | null;
};

const STORAGE_KEY_V2 = 'beuk.tour.v2';
const LEGACY_KEY_V1 = 'beuk.tour.v1';

type LocalTourRecord = {
  login: TourStatus;
  import: TourStatus;
};

const RANK: Record<TourStatus, number> = {
  pending: 0,
  skipped: 1,
  done: 2,
};

function normStatus(v: unknown): TourStatus {
  return v === 'done' || v === 'skipped' ? v : 'pending';
}

export function readLocalTourState(): LocalTourRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalTourRecord> | null;
      return {
        login: normStatus(parsed?.login),
        import: normStatus(parsed?.import),
      };
    }
    const legacy = localStorage.getItem(LEGACY_KEY_V1);
    if (legacy === 'done' || legacy === 'skipped') {
      return { login: legacy, import: 'pending' };
    }
  } catch {
    /* private/sandboxed storage */
  }
  return { login: 'pending', import: 'pending' };
}

export function writeLocalTourStatus(track: TourTrackId, status: TourStatus): LocalTourRecord {
  const cur = readLocalTourState();
  const next: LocalTourRecord = { ...cur, [track]: status };
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(next));
    if (track === 'login' && status !== 'pending') {
      localStorage.setItem(LEGACY_KEY_V1, status);
    }
  } catch {
    /* private/sandboxed storage */
  }
  return next;
}

/** Most-progressed status wins across account profile and device-local fallback. */
export function effectiveTourStatus(local: TourStatus, remote?: TourStatus | null): TourStatus {
  const r: TourStatus = remote ? normStatus(remote) : 'pending';
  return RANK[local] >= RANK[r] ? local : r;
}

/** True when a signed-in user is eligible for the First Verified Login tour. */
export function isVerifiedForLoginTour(info: AccountTourInfo | null): boolean {
  if (!info || !info.userId) return false;
  if (info.emailVerificationRequired) return info.emailConfirmed === true;
  return true;
}

export function shouldOfferLoginTour(info: AccountTourInfo | null): boolean {
  if (!isVerifiedForLoginTour(info)) return false;
  const local = readLocalTourState();
  return effectiveTourStatus(local.login, info?.tour.login) === 'pending';
}

export function shouldOfferImportTour(info: AccountTourInfo | null): boolean {
  const local = readLocalTourState();
  return effectiveTourStatus(local.import, info?.tour.import) === 'pending';
}

export function persistTourOutcome(track: TourTrackId, status: 'done' | 'skipped'): void {
  writeLocalTourStatus(track, status);
  const acc = getAccountTour();
  if (acc) {
    void saveAccountTour(track, status);
  }
}

/* ---- Reactive session UI store ---- */

const INITIAL: TourUiState = {
  phase: 'idle',
  track: 'login',
  step: 0,
  replay: false,
  returnTab: null,
  imported: null,
};

let state: TourUiState = { ...INITIAL };
const listeners = new Set<() => void>();

function setState(patch: Partial<TourUiState>): void {
  state = { ...state, ...patch };
  for (const fn of [...listeners]) fn();
}

export function getTourUi(): TourUiState {
  return state;
}

export function useTourUi(): TourUiState {
  const [snap, setSnap] = useState<TourUiState>(() => state);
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

export function openTourInvite(track: TourTrackId, imported: ImportedBookContext | null = null): void {
  setState({
    phase: 'invite',
    track,
    step: 0,
    replay: false,
    returnTab: null,
    imported: track === 'import' ? imported : null,
  });
}

export function openTourPicker(): void {
  setState({
    phase: 'picker',
    replay: true,
    step: 0,
  });
}

export function startTourSpotlight(opts: {
  track: TourTrackId;
  replay?: boolean;
  returnTab?: TourCenterTab | null;
  step?: number;
}): void {
  setState({
    phase: 'spotlight',
    track: opts.track,
    step: Math.max(0, opts.step ?? 0),
    replay: opts.replay ?? state.replay,
    returnTab: opts.returnTab !== undefined ? opts.returnTab : state.returnTab,
  });
}

export function setTourStep(step: number): void {
  setState({ step: Math.max(0, step) });
}

export function closeTourUi(): void {
  setState({
    phase: 'idle',
    step: 0,
    returnTab: null,
  });
}

/** Test helper: cleanly reset session tour UI store. */
export function resetTourUi(): void {
  state = { ...INITIAL };
  for (const fn of [...listeners]) fn();
}
