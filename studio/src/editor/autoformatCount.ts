import type { ClosureApi } from '../closure';

/* BEUK:autoformatreport — what Auto-Format changed, by kind, with exact counts (V, 2026-12-02: the toast always said
   "smart quotes, em-dashes, ellipses, scene breaks", whatever it did, and in English for every interface language).

   HOW THE COUNTS ARE MADE. Auto-Format is 1.0's own beautifyText (tools.ts autoFormatText: a bare "[n]:" note label
   made "[^n]:" first). Its text is still exactly 1.0's: nothing here changes what Auto-Format writes. To count, the
   same steps are run again here, in beautifyText's order and with its own expressions (client/index.html
   beautifyText and curlify, read on 2026-12-02; the steps that need 1.0's tables run 1.0's own functions through the
   closure: holdRawContainers, holdContainerIndents, mdLinkRe and langPack), and each step counts the places where it
   changed something. The replay's result is then compared with 1.0's own: only when the two texts are identical are
   the counts given; otherwise `null`, and the toast says Auto-Format changed the chapter without numbers. Nothing is
   estimated.

   THE KINDS (every kind beautifyText performs):
   - quotes:      a straight quote made curly (each character curlify changes; in a book whose language sets other
                  marks, an apostrophe set to that language's own counts too);
   - dashes:      "---" or "--" made an em dash; a hyphen between two numbers made an en dash ("1914-1918"); a spaced
                  hyphen between words made a spaced em dash;
   - ellipses:    "..." made "…";
   - sceneBreaks: a line that is only three or more "*" or "#", three or more "-" or "_", or a lone "#", made the
                  book's "***" (a line already "***" is no change);
   - noteLabels:  a note definition's bare label "[1]:" made "[^1]:";
   - spacing:     runs of spaces and tabs made one space, a tab in a kept indent (a verse's) made four spaces, the
                  spaces at a line's end taken off, a note definition put on
                  a block of its own, three or more line breaks made two, the text's ends trimmed. Spacing is said as
                  done or not, never counted: one untidy place can take two of these steps, and a count of steps would
                  not be a count of places. */

export type AfKind = 'quotes' | 'dashes' | 'ellipses' | 'sceneBreaks' | 'noteLabels';
export type AfCounts = Record<AfKind, number> & { spacing: boolean };
export const AF_KINDS: readonly AfKind[] = ['quotes', 'dashes', 'ellipses', 'sceneBreaks', 'noteLabels'];

type Api = ClosureApi;

/** Replace every match of `re` in `s` by `fn`'s text, counting the matches whose text changed. */
function counted(s: string, re: RegExp, fn: (m: string, ...g: string[]) => string, tally: (n: number) => void): string {
  let n = 0;
  const out = s.replace(re, (m: string, ...rest: unknown[]) => {
    const groups = rest.slice(0, -2).map((g) => (g === undefined ? undefined : String(g))) as string[];
    const r = fn(m, ...groups);
    if (r !== m) n++;
    return r;
  });
  tally(n);
  return out;
}

/** 1.0's curlify, its own expressions in its order, counting each quote character it changes. */
function curlifyCounted(c: Api, text: string, add: (n: number) => void): string {
  const pack = c.langPack(c.bookLang());
  const dq = pack.dq, sq = pack.sq;
  let s = String(text);
  // each step replaces one quote character; it counts where that character becomes another
  s = counted(s, /(\w)['’](\w)/g, (m, a, b) => a + sq[1] + b, add);
  s = counted(s, /(\w)'(\w)/g, (m, a, b) => a + sq[1] + b, add);
  s = counted(s, /(^|[\s(\[{<])(\*{1,3})"(?=\S)/g, (m, a, st) => a + st + dq[0], add);
  s = counted(s, /(^|[\s(\[{<])"(?=\S)/g, (m, a) => a + dq[0], add);
  s = counted(s, /"/g, () => dq[1], add);
  s = counted(s, /(^|[\s(\[{<])(\*{1,3})'(?=\S)/g, (m, a, st) => a + st + sq[0], add);
  s = counted(s, /(^|[\s(\[{<])'(?=\S)/g, (m, a) => a + sq[0], add);
  s = counted(s, /'/g, () => sq[1], add);
  return s;
}

/** The counts of Auto-Format on `text` (what 1.0's textarea holds: no "\r"), or null when the replay does not give
 *  exactly 1.0's own result `expected`. */
export function autoFormatCounts(api: ClosureApi, text: string, expected: string): AfCounts | null {
  const c: Api = api;
  // (a closure built before these were named has none of them: no counts, rather than a guess)
  if (typeof c.holdRawContainers !== 'function' || typeof c.holdContainerIndents !== 'function' || typeof c.mdLinkRe !== 'function' || typeof c.langPack !== 'function') return null;
  const n: AfCounts = { quotes: 0, dashes: 0, ellipses: 0, sceneBreaks: 0, noteLabels: 0, spacing: false };
  const to = (k: AfKind) => (x: number) => {
    n[k] += x;
  };
  const sp = (x: number) => {
    if (x) n.spacing = true;
  };
  try {
    // tools.ts autoFormatText: the bare label first
    let s = counted(text, /^\[\^?(\d+)\]:/gm, (m, d) => '[^' + d + ']:', to('noteLabels'));
    // beautifyText, step by step
    const rawHeld: string[] = [];
    if (s.indexOf(':::') !== -1) s = c.holdRawContainers(s.replace(/\r\n?/g, '\n'), rawHeld);
    const linkUrls: string[] = [];
    s = s.replace(c.mdLinkRe(), (m: string, label: string, url: string) => {
      linkUrls.push(url);
      return '[' + label + '](' + (linkUrls.length - 1) + ')';
    });
    s = s.replace(/\r\n?/g, '\n');
    {
      // a kept indent (a verse's, a poem's) is held as it is, except that 1.0 sets each tab in it as four spaces
      const was = s.split('\n');
      s = c.holdContainerIndents(s);
      sp(s.split('\n').filter((l, i) => l.startsWith('') && /^[ \t]*\t/.test(was[i] ?? '')).length);
    }
    s = counted(s, /[ \t]+/g, () => ' ', sp);
    s = counted(s, /^[ \t]*([*#]{3,}|-{3,}|_{3,}|#)[ \t]*$/gm, () => '***', to('sceneBreaks'));
    s = counted(s, /[ \t]*\.\.\.([ \t]+)?/g, (m, trail) => '…' + (trail ? ' ' : ''), to('ellipses'));
    if (s.indexOf('') !== -1) s = s.replace(//g, ' ');
    s = counted(s, /---/g, () => '—', to('dashes'));
    s = counted(s, /--/g, () => '—', to('dashes'));
    s = counted(s, /(^|[^\p{L}\p{N}\-–/])(\d+)\s*-\s*(\d+)(?![\p{L}\p{N}]|[-–]\p{N})/gu, (m, a, x, y) => a + x + '–' + y, to('dashes'));
    {
      let k = 0;
      s = s.replace(/(\S) - (\S)/g, (m0: string, a: string, b: string, off: number, str: string) => {
        if (a === '>' && (off === 0 || str[off - 1] === '\n')) return m0;
        k++;
        return a + ' — ' + b;
      });
      to('dashes')(k);
    }
    s = curlifyCounted(c, s, to('quotes'));
    {
      const lines = s.split('\n');
      const trimmed = lines.map((l) => l.replace(/\s+$/g, ''));
      sp(trimmed.filter((l, i) => l !== lines[i]).length);
      s = trimmed.join('\n');
    }
    s = counted(s, /([^\n])\n(?=\[(?:\^[^\]\s]+|\d{1,3})\]:)/g, (m, a) => a + '\n\n', sp);
    s = counted(s, /\n{3,}/g, () => '\n\n', sp);
    if (linkUrls.length) s = s.replace(/(\d+)/g, (m: string, i: string) => linkUrls[+i]!);
    const trimmedAll = s.trim();
    sp(trimmedAll !== s ? 1 : 0);
    s = trimmedAll;
    if (rawHeld.length) s = s.replace(/(\d+)/g, (m: string, i: string) => rawHeld[+i]!);
    return s === expected ? n : null;
  } catch {
    return null;
  }
}

/** Whether anything at all was counted (a change that is only spacing counts). */
export const anyCounted = (n: AfCounts): boolean => n.spacing || AF_KINDS.some((k) => n[k] > 0);
