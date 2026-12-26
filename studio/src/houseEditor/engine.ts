import {
  anyCheckOn,
  effectiveChecksForSkills,
  ModelStartupError,
  resolveChecks,
  tasksForChecks,
  validateSceneReading,
  type CheckSwitches,
  type SceneReader,
  type SceneReading,
} from './events';
import { combineWithLedger, type BookScene } from './ledger';
import { read, reads, type Flag, type Input, type Report } from './rules';
import {
  defaultSceneCache,
  isBookForgottenSince,
  registerBookReading,
  sceneFingerprint,
  type SceneCacheStore,
} from './sceneCache';
import { readSections, scenesOf } from './text';

/* Part 2.1–2.4 Reading Engine: orchestrates scene cutting, SHA-256 fingerprinting, IndexedDB caching
   (`beuk-house-editor`), non-blocking scene-by-scene reading behind the single SceneReader interface,
   failure isolation, forget-book cancellation, stale fingerprint pruning, and full-book ledger replay.

   With no reader or with every check switch off, this returns Part 1's exact `read(input)` report without
   touching the cache or calling the reader. */

export type EngineOptions = {
  bookId: string;
  input: Input;
  reader?: SceneReader | null;
  /** Optional switch overrides (merged on top of DEFAULT_CHECKS and reader.checks). */
  checks?: Partial<CheckSwitches>;
  /** Cache store; defaults to IndexedDB database `beuk-house-editor`. */
  cache?: SceneCacheStore;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Yields control to the browser between scenes so reading never blocks typing or clicks. */
  yieldFrame?: () => Promise<void>;
};

export type EngineStats = {
  scenes: number;
  cacheHits: number;
  cacheMisses: number;
  failed: number;
  aborted: boolean;
  skipped: boolean;
  startupError?: string;
};

export type EngineResult = {
  report: Report;
  readings: Map<string, SceneReading>;
  stats: EngineStats;
};

const defaultYield = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Extract filter targets in a scene (relative to sceneStart) from Part 1's filter flags so the model only scores
 *  filter sentences the rules already found (3.2). */
function filterTargetsForScene(
  flags: readonly Flag[],
  secId: string,
  sceneStart: number,
  sceneEnd: number,
): { s: number; e: number; verb: string }[] {
  const out: { s: number; e: number; verb: string }[] = [];
  for (const f of flags) {
    if (f.kind !== 'filter' || f.sec !== secId) continue;
    if (f.s >= sceneStart && f.s < sceneEnd) {
      out.push({ s: f.s - sceneStart, e: Math.min(f.e, sceneEnd) - sceneStart, verb: f.key });
    }
  }
  return out;
}

/** Run Part 1 rules and, when a SceneReader is supplied with at least one check switch on, read uncached scenes
 *  asynchronously (yielding between scenes so the page never blocks), isolate scene failures without losing Part 1's
 *  report, stop immediately if the book is forgotten, prune stale fingerprints, and replay the full ledger. */
export async function readBookWithEngine(opts: EngineOptions): Promise<EngineResult> {
  const baseReport = read(opts.input);
  const rawChecks = resolveChecks(opts.reader?.checks, opts.checks);
  const checks = effectiveChecksForSkills(rawChecks, opts.reader?.skills);

  // Fast path: with all effective switches off or no reader or non-English book, behave identically to Part 1
  if (!opts.reader || !anyCheckOn(checks) || reads(opts.input.lang) !== 'all') {
    return {
      report: baseReport,
      readings: new Map(),
      stats: { scenes: 0, cacheHits: 0, cacheMisses: 0, failed: 0, aborted: false, skipped: true },
    };
  }

  const reader = opts.reader;
  const activeTasks = tasksForChecks(checks, reader.skills);
  const cache = opts.cache ?? defaultSceneCache;
  const yieldFrame = opts.yieldFrame ?? defaultYield;
  const rs = readSections(opts.input.sections);

  // Link external AbortSignal and register with forgetBook cancellation
  const internalCtrl = new AbortController();
  const onExternalAbort = () => internalCtrl.abort();
  if (opts.signal) {
    if (opts.signal.aborted) internalCtrl.abort();
    else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const { epoch: startEpoch, unregister } = registerBookReading(opts.bookId, internalCtrl);
  const isStopped = (): boolean => internalCtrl.signal.aborted || isBookForgottenSince(opts.bookId, startEpoch);

  // Build scene descriptors across the entire book
  const scenes: BookScene[] = [];
  for (const secRead of rs) {
    const cards = secRead.sec.sceneCards ?? [];
    for (const sc of scenesOf(secRead)) {
      const card = cards.find((c) => c && c.at === sc.at);
      const tags = Array.isArray(card?.tags)
        ? card!.tags.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
        : [];
      scenes.push({
        secIndex: secRead.index,
        secId: secRead.sec.id,
        secLabel: secRead.sec.label,
        at: sc.at,
        sceneStart: sc.s,
        sceneEnd: sc.e,
        text: secRead.sec.content.slice(sc.s, sc.e),
        tags,
        read: secRead,
        paragraphs: sc.paragraphs,
        reading: null,
      });
    }
  }

  const readings = new Map<string, SceneReading>();
  const activeFingerprints = new Set<string>();
  let cacheHits = 0;
  let cacheMisses = 0;
  let failed = 0;
  let aborted = false;
  let startupError: string | undefined;
  let done = 0;
  const total = scenes.length;

  try {
    for (const sc of scenes) {
      if (isStopped()) {
        aborted = true;
        break;
      }

      const { fp, foundPeople } = await sceneFingerprint(sc.text, opts.input.people, reader.revision, activeTasks);
      if (isStopped()) {
        aborted = true;
        break;
      }
      activeFingerprints.add(fp);

      let reading: SceneReading | null = null;
      try {
        reading = await cache.get(opts.bookId, fp, sc.text);
      } catch {
        reading = null;
      }

      if (reading) {
        cacheHits++;
      } else {
        await yieldFrame();
        if (isStopped()) {
          aborted = true;
          break;
        }
        try {
          const raw = await reader.readScene(
            {
              text: sc.text,
              secId: sc.secId,
              at: sc.at,
              people: foundPeople,
              filterTargets: filterTargetsForScene(baseReport.flags, sc.secId, sc.sceneStart, sc.sceneEnd),
              tasks: activeTasks,
            },
            internalCtrl.signal,
          );
          if (isStopped()) {
            aborted = true;
            break;
          }
          const validated = validateSceneReading(raw, sc.text, false);
          if (!validated) {
            // Malformed reading: skip this scene, do not cache it, keep Part 1 & other scenes
            failed++;
            done++;
            opts.onProgress?.(done, total);
            await yieldFrame();
            continue;
          }
          reading = validated;
          cacheMisses++;
          // Save each finished scene at once only if book has not been forgotten; ignore storage refusal
          if (!isStopped()) {
            await cache.put(opts.bookId, fp, reading).catch(() => false);
          }
        } catch (err) {
          if (isStopped()) {
            aborted = true;
            break;
          }
          // If the model cannot start at all, stop immediately instead of retrying on every scene
          if (err instanceof ModelStartupError || (err instanceof Error && err.name === 'ModelStartupError')) {
            startupError = err.message || 'Model failed to start.';
            failed = total - done;
            break;
          }
          // Reader threw on this scene: skip it, do not cache it, keep Part 1 & scenes already read
          failed++;
          done++;
          opts.onProgress?.(done, total);
          await yieldFrame();
          continue;
        }
      }

      sc.reading = reading;
      readings.set(`${sc.secId}:${sc.at}`, reading);
      done++;
      opts.onProgress?.(done, total);

      // Yield between scenes so reading events never block the page
      await yieldFrame();
    }

    // Only prune stale fingerprints when the whole book was scanned without abort/forget/startupError
    if (!aborted && !startupError && !isStopped()) {
      await cache.prune(opts.bookId, activeFingerprints).catch(() => undefined);
    }
  } finally {
    unregister();
    if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
  }

  const report = combineWithLedger(baseReport, rs, scenes, opts.input, checks, reader.revision);
  return {
    report,
    readings,
    stats: {
      scenes: total,
      cacheHits,
      cacheMisses,
      failed,
      aborted,
      skipped: false,
      ...(startupError ? { startupError } : {}),
    },
  };
}
