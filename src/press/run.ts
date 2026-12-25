import { fork } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../config.js';
import { PDFX_PROFILE } from '../jobs/iccprofile.js';
import { ghostscriptPdfxProblem, measureTac, pdfxIccPath, runPdfxPages, type TacMeasurement, type ToolOutcome } from '../jobs/tools.js';
import type { FromChild, PartsMessage, StartMessage } from './child.js';

/**
 * The pdfx job's way into the press writer (PDFX_ENGINE=beuk): runs it in
 * a process of its own (child.ts), has Ghostscript convert the pages it
 * hands back, and says in plain words what was done by whom, and why.
 */

export interface PressRun {
  pageCount: number;
  /** Milliseconds: the whole step, and what Ghostscript took of it. */
  totalMs: number;
  convertMs: number;
  writeMs: number;
  ghostscriptMs: number;
  /** Highest resident memory of the writer's process. */
  peakRssMb: number;
  /** Pages Ghostscript converted instead, each with the reason. */
  ghostscriptPages: { page: number; reason: string }[];
  gsVersion: string | null;
}

export type PressOutcome =
  | { kind: 'done'; run: PressRun; ink: ToolOutcome<TacMeasurement> }
  /** The writer does not take this file at all; Ghostscript should. */
  | { kind: 'refused'; reason: string }
  | { kind: 'failed'; error: string };

/** The JavaScript heap of the writer's process. Pictures and streams live
 *  outside it; page objects and coefficients inside. An operational cap:
 *  the 873-page novel and full-page paintings stay far below it. */
const HEAP_MB = 1024;

const sibling = (): string => fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './child.ts' : './child.js', import.meta.url));

/** Of this process's own flags, those a child run from source needs to
 *  read TypeScript (`--import tsx`); built JavaScript needs none. */
function loaderArgs(argv: string[]): string[] {
  if (!import.meta.url.endsWith('.ts')) return [];
  return argv.flatMap((a, i) => (/^--(import|require|loader)=/.test(a) ? [a] : /^(--import|--require|--loader|-r)$/.test(a) ? [a, argv[i + 1]] : []));
}

const pageWord = (pages: number[]): string => (pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, 12).join(', ')}${pages.length > 12 ? ` and ${pages.length - 12} more` : ''}`);

export async function runPressWriter(config: Config, inputPath: string, outputPath: string, workDir: string): Promise<PressOutcome> {
  const profile = pdfxIccPath(config.pdfxDefPath);
  if (!profile) return { kind: 'failed', error: 'the PDF/X definition file names no press colour profile. This is a server setup gap, not a finding about your book.' };
  const started = Date.now();
  const deadline = started + config.pdfxTimeoutMs;
  const grayInput = path.join(workDir, 'rendered-gray.pdf');

  const child = fork(sibling(), [], {
    // PATH and the like are not needed, and the server's secrets even less
    // (Windows' own libraries do want SystemRoot).
    env: { NODE_ENV: 'production', ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
    execArgv: [...loaderArgs(process.execArgv), `--max-old-space-size=${HEAP_MB}`],
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  let stderr = '';
  child.stderr!.on('data', (b: Buffer) => {
    if (stderr.length < 64 * 1024) stderr += b.toString('utf8');
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, config.pdfxTimeoutMs);

  let refusedPages: { page: number; reason: string }[] = [];
  let gsMs = 0;
  let gsVersion: string | null = null;
  /** Ink of the pages Ghostscript made, by page number. */
  const rastered = new Map<number, number>();
  let inkError: string | null = null;

  try {
    const outcome = await new Promise<PressOutcome | Extract<FromChild, { type: 'done' }>>((resolve) => {
      child.on('error', (err) => resolve({ kind: 'refused', reason: `Beuk's press writer could not be started (${err.message})` }));
      child.on('exit', (code, signal) => {
        if (timedOut) {
          resolve({ kind: 'failed', error: `Beuk's press writer did not finish within ${config.pdfxTimeoutMs} ms (PDFX_TIMEOUT_MS) and was stopped, so no converted PDF exists.` });
          return;
        }
        const last = stderr.trim().split('\n').pop();
        resolve({ kind: 'refused', reason: `Beuk's press writer stopped before it was done (${signal ? `killed by ${signal}` : `exit code ${code}`})${last ? `: ${last.slice(0, 200)}` : ''}` });
      });
      child.on('message', (raw) => {
        const m = raw as FromChild;
        if (m.type === 'done') resolve(m);
        else if (m.type === 'refused') resolve({ kind: 'refused', reason: m.reason });
        else if (m.type === 'error') resolve({ kind: 'refused', reason: `Beuk's press writer failed on this file (${m.error})` });
        else {
          refusedPages = m.refused;
          void convertPages(m.refused.map((r) => r.page)).then((answer) => {
            if ('kind' in answer) resolve(answer);
            else if (child.connected) child.send(answer);
          }).catch((err: unknown) => {
            // a full disk, a folder that cannot be made: this job's trouble, never the server's
            resolve({ kind: 'failed', error: `The pages Beuk's press writer hands over could not be converted by Ghostscript (${err instanceof Error ? err.message : String(err)}), so no converted PDF exists.` });
          });
        }
      });
      const start: StartMessage = {
        type: 'start',
        input: inputPath,
        output: outputPath,
        profile,
        intent: {
          outputConditionIdentifier: PDFX_PROFILE.outputConditionIdentifier,
          registryName: PDFX_PROFILE.registryName,
          info: PDFX_PROFILE.info,
        },
        grayInput,
        now: started,
      };
      child.send(start);
    });
    if (!('type' in outcome)) return outcome;

    const perPagePct = outcome.perPageInk.map((v, i) => rastered.get(i + 1) ?? v);
    const unknown = perPagePct.flatMap((v, i) => (v === null ? [i + 1] : []));
    const round = (v: number): number => Math.round(v * 10) / 10;
    return {
      kind: 'done',
      run: {
        pageCount: outcome.pageCount,
        totalMs: Date.now() - started,
        convertMs: outcome.convertMs,
        writeMs: outcome.writeMs,
        ghostscriptMs: gsMs,
        peakRssMb: outcome.peakRssMb,
        ghostscriptPages: refusedPages,
        gsVersion,
      },
      ink: unknown.length
        ? { ok: false, error: inkError ?? `the ink on ${pageWord(unknown)} is not known, so no total was measured` }
        : {
            ok: true,
            value: {
              maxTacPct: round(Math.max(...(perPagePct as number[]))),
              perPagePct: (perPagePct as number[]).map(round),
              dpi: rastered.size ? config.pdfxInkDpi : null,
              method: 'colours',
            },
          },
    };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }

  async function convertPages(pages: number[]): Promise<PartsMessage | PressOutcome> {
    const problem = ghostscriptPdfxProblem(config);
    if (problem) {
      return {
        kind: 'failed',
        error:
          `Beuk's press writer does not convert ${pageWord(pages)} itself (page ${refusedPages[0].page}: ${refusedPages[0].reason}) and hands such pages to Ghostscript, ` +
          `which cannot run here: ${problem}`,
      };
    }
    const gs = await runPdfxPages(config, grayInput, path.join(workDir, 'pdfx-pages'), pages, deadline);
    if (!gs.ok) {
      const why = [...new Set(refusedPages.map((r) => r.reason))].slice(0, 3).join('; ');
      return { kind: 'failed', error: `${gs.error} (Beuk's press writer had handed over ${pageWord(pages)}: ${why}.)` };
    }
    gsMs = gs.value.ms;
    gsVersion = gs.value.gsVersion;
    for (const part of gs.value.parts) {
      const ink = await measureTac(config, part.path, workDir, part.pages.length);
      if (!ink.ok) inkError = ink.error;
      else part.pages.forEach((p, i) => { if (ink.value.perPagePct[i] !== undefined) rastered.set(p, ink.value.perPagePct[i]); });
    }
    return { type: 'parts', parts: gs.value.parts };
  }
}
