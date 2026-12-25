import { readFileSync, writeFileSync } from 'node:fs';
import { neutralRgbToGray } from '../jobs/pdfpress.js';
import { PressConverter, type OutputIntent } from './convert.js';
import { PressUnsupported } from './pdf.js';

/**
 * The press writer's own process (started by run.ts). Converting a long
 * book keeps one core busy for seconds, which the web server's process
 * must not do; and what is read here is shaped by a writer's text,
 * pictures and fonts, so it is read in a process that has none of the
 * server's secrets in its environment and can be stopped from outside.
 *
 * It talks over the IPC channel: one ToChild 'start', then its answers.
 */

export interface StartMessage {
  type: 'start';
  input: string;
  output: string;
  profile: string;
  intent: OutputIntent;
  /** Where to put the book for Ghostscript, when some pages need it. */
  grayInput: string;
  now: number;
}

/** Pages Ghostscript converted, as PDF/X files. */
export interface PartsMessage {
  type: 'parts';
  parts: { path: string; pages: number[] }[];
}

export type ToChild = StartMessage | PartsMessage;

export type FromChild =
  /** Nothing in the file can be converted here, and why. */
  | { type: 'refused'; reason: string }
  /** These pages (1-based) need Ghostscript; answer with 'parts'. */
  | { type: 'pages'; refused: { page: number; reason: string }[] }
  | { type: 'done'; pageCount: number; perPageInk: (number | null)[]; convertMs: number; writeMs: number; peakRssMb: number }
  | { type: 'error'; error: string };

const send = (m: FromChild): Promise<void> => new Promise((resolve) => process.send!(m, () => resolve()));

const nextMessage = (): Promise<ToChild> => new Promise((resolve) => process.once('message', (m) => resolve(m as ToChild)));

async function main(): Promise<void> {
  const start = await nextMessage();
  if (start.type !== 'start') return;
  const began = Date.now();
  const pdf = readFileSync(start.input);
  const converter = new PressConverter(pdf, readFileSync(start.profile));
  const pages = Array.from({ length: converter.pageCount }, (_, i) => converter.convertPage(i));
  const refused = pages.flatMap((p, i) => (p.reason === null ? [] : [{ page: i + 1, reason: p.reason }]));
  const convertMs = Date.now() - began;
  if (refused.length) {
    // Ghostscript gets the same greys-on-black-only rewrite as always.
    const gray = neutralRgbToGray(pdf);
    if (gray.skipped) {
      await send({ type: 'refused', reason: `page ${refused[0].page} cannot be converted here (${refused[0].reason}), and it cannot be prepared for Ghostscript on its own: ${gray.skipped}` });
      return;
    }
    writeFileSync(start.grayInput, gray.pdf);
    const answer = nextMessage();
    await send({ type: 'pages', refused });
    const parts = await answer;
    if (parts.type !== 'parts') return;
    for (const part of parts.parts) converter.takePages(readFileSync(part.path), part.pages.map((p) => p - 1));
  }
  const writing = Date.now();
  writeFileSync(start.output, converter.finish(start.intent, new Date(start.now)));
  await send({
    type: 'done',
    pageCount: converter.pageCount,
    perPageInk: pages.map((p) => p.ink),
    convertMs,
    writeMs: Date.now() - writing,
    peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
  });
}

if (process.send) {
  main()
    .catch((err: unknown) =>
      err instanceof PressUnsupported
        ? send({ type: 'refused', reason: err.message })
        : send({ type: 'error', error: err instanceof Error ? err.message : String(err) }),
    )
    .finally(() => process.disconnect());
}
