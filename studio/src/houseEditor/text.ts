/**
 * Pure text reader for the house editor.
 * Markup is blanked in place so every character offset matches the stored chapter text.
 */

export type ReadScope = 'full' | 'repeats' | 'none';

export const SCENE_BREAK_BLOCK_RE = /^(?:\s*(?:\*\s*\*\s*\*|-\s*-\s*-|—\s*—\s*—|~\s*~\s*~|#\s*#\s*#|•\s*•\s*•|\*\*\*|---)\s*)$/;

const CONTAINER_OPEN_RE = /^:::\s*([a-zA-Z0-9_-]+)(?:[^\n]*)?$/;
const CONTAINER_CLOSE_RE = /^:::\s*$/;

export interface TextSpan {
  s: number;
  e: number;
  text: string;
}

export interface BlockInfo {
  id: string;
  paragraphIndex: number;
  s: number;
  e: number;
  raw: string;
  clean: string;
  isHeading: boolean;
  isSceneBreak: boolean;
  isContainerMeta: boolean;
  containerKind: string | null; // 'verse' | 'letter' | 'refrain' | 'note' | 'signature' | etc.
  sceneIndex: number;
}

/**
 * Deterministic 64-bit-ish (two 32-bit FNV-1a lanes) hex hash for pure synchronous
 * provenance, paragraph IDs, and passage-change detection offline.
 */
export function hashText(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface SceneSlice {
  index: number;
  s: number;
  e: number;
  raw: string;
  clean: string;
  blocks: BlockInfo[];
}

export interface SentenceInfo {
  s: number;
  e: number;
  raw: string;
  clean: string;
  sceneIndex: number;
  blockIndex: number;
  containerKind: string | null;
}

export interface SpeechSpan {
  s: number;
  e: number;
  text: string;
  inner: string;
  sceneIndex: number;
  blockIndex: number;
}

export interface WordToken {
  word: string;
  lower: string;
  s: number;
  e: number;
}

export interface CovenantMatchEntry {
  id: string;
  name: string;
  aliases?: string[];
}

/**
 * Decides what the house editor reads for a given BCP-47 language tag.
 * English -> 'full', space-separated other languages -> 'repeats',
 * Japanese / Chinese / Thai -> 'none'.
 */
export function reads(lang?: string | null): ReadScope {
  if (!lang || !lang.trim()) return 'full';
  const base = lang.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'en') return 'full';
  if (base === 'ja' || base === 'zh' || base === 'th') return 'none';
  return 'repeats';
}

function blankRange(chars: string[], start: number, end: number): void {
  const hi = Math.min(end, chars.length);
  for (let i = Math.max(0, start); i < hi; i++) {
    if (chars[i] !== '\n' && chars[i] !== '\r') {
      chars[i] = ' ';
    }
  }
}

/**
 * Blanks markdown & Beuk container markup in place so string length and offsets never shift.
 * Leaves plain prose, quotation marks, and bracketed leftover notes (like [TK]) intact when
 * preserveLeftoverBrackets is true.
 */
export function blankMarkupInPlace(raw: string): string {
  const chars = Array.from(raw);
  const len = chars.length;

  // 1. Blank fenced container headers/closers and non-prose containers (note, signature)
  let pos = 0;
  let activeContainer: string | null = null;
  while (pos < len) {
    let end = raw.indexOf('\n', pos);
    if (end === -1) end = len;
    const line = raw.slice(pos, end);
    const trimmed = line.trim();
    const openMatch = !activeContainer ? CONTAINER_OPEN_RE.exec(trimmed) : null;
    if (openMatch) {
      activeContainer = openMatch[1].toLowerCase();
      blankRange(chars, pos, end);
    } else if (activeContainer && CONTAINER_CLOSE_RE.test(trimmed)) {
      activeContainer = null;
      blankRange(chars, pos, end);
    } else if (activeContainer === 'note' || activeContainer === 'signature') {
      blankRange(chars, pos, end);
    } else if (/^#{1,6}\s/.test(trimmed)) {
      // Headings are blanked for body prose rules
      blankRange(chars, pos, end);
    } else if (/^>\s?/.test(line)) {
      // Blank only the leading blockquote marker '>'
      const gt = line.indexOf('>');
      if (gt >= 0) chars[pos + gt] = ' ';
    }
    pos = end + 1;
  }

  let cur = chars.join('');

  // 2. HTML comments <!-- ... -->
  for (const m of cur.matchAll(/<!--[\s\S]*?-->/g)) {
    if (m.index !== undefined) blankRange(chars, m.index, m.index + m[0].length);
  }

  // 3. Inline code `...`
  cur = chars.join('');
  for (const m of cur.matchAll(/`[^`\n]+`/g)) {
    if (m.index !== undefined) blankRange(chars, m.index, m.index + m[0].length);
  }

  // 4. Markdown images ![alt](url) -> blank completely
  cur = chars.join('');
  for (const m of cur.matchAll(/!\[[^\]]*\]\([^)]*\)/g)) {
    if (m.index !== undefined) blankRange(chars, m.index, m.index + m[0].length);
  }

  // 5. Markdown links [label](url) -> keep label, blank brackets and (url)
  cur = chars.join('');
  for (const m of cur.matchAll(/\[([^\]]+)\]\(([^)]*)\)/g)) {
    if (m.index !== undefined) {
      const openIdx = m.index;
      const closeBracket = openIdx + 1 + m[1].length;
      chars[openIdx] = ' ';
      blankRange(chars, closeBracket, openIdx + m[0].length);
    }
  }

  // 6. Footnote refs [^1]
  cur = chars.join('');
  for (const m of cur.matchAll(/\[\^[^\]]+\]/g)) {
    if (m.index !== undefined) blankRange(chars, m.index, m.index + m[0].length);
  }

  // 7. HTML tags <em ...> </em> <br/>
  cur = chars.join('');
  for (const m of cur.matchAll(/<\/?[a-zA-Z][^>\n]*>/g)) {
    if (m.index !== undefined) blankRange(chars, m.index, m.index + m[0].length);
  }

  // 8. Emphasis delimiters (*, **, _, __, ~~) when bordering word chars
  cur = chars.join('');
  for (const m of cur.matchAll(/(\*\*|__|~~|\*|_)(?=\S)([\s\S]*?\S)\1/g)) {
    if (m.index !== undefined) {
      const markerLen = m[1].length;
      blankRange(chars, m.index, m.index + markerLen);
      blankRange(chars, m.index + m[0].length - markerLen, m.index + m[0].length);
    }
  }

  return chars.join('');
}

/**
 * Checks whether a raw slice contains inline markdown/HTML markup.
 */
export function hasInlineMarkup(rawSlice: string): boolean {
  if (/[*_`~<>]/.test(rawSlice)) return true;
  if (/\[[^\]]+\]\([^)]*\)/.test(rawSlice)) return true;
  if (/\[\^[^\]]+\]/.test(rawSlice)) return true;
  return false;
}

/**
 * Splits a section's raw text into blocks (paragraphs, headings, scene breaks, container fences)
 * and groups them into scenes separated by SCENE_BREAK_BLOCK_RE.
 */
export function parseBlocksAndScenes(
  raw: string,
  secId = 'sec',
): { blocks: BlockInfo[]; scenes: SceneSlice[] } {
  const clean = blankMarkupInPlace(raw);
  const blocks: BlockInfo[] = [];
  const len = raw.length;
  let pos = 0;
  let activeContainer: string | null = null;
  let sceneIndex = 0;
  let paragraphIndex = 0;

  const makeBlockId = (kindTag: string, idx: number, slice: string): string =>
    `${secId}:${kindTag}:${idx}:${hashText(slice).slice(0, 8)}`;

  // Walk line-by-line grouping non-empty consecutive lines into blocks,
  // while keeping container fences, headings, and scene breaks as standalone blocks.
  interface RawLine {
    s: number;
    e: number;
    text: string;
  }
  const lines: RawLine[] = [];
  while (pos <= len) {
    const nl = raw.indexOf('\n', pos);
    const e = nl === -1 ? len : nl;
    lines.push({ s: pos, e, text: raw.slice(pos, e) });
    if (nl === -1) break;
    pos = nl + 1;
  }

  let accStart = -1;
  let accEnd = -1;
  let accContainer: string | null = null;

  const flushParagraph = () => {
    if (accStart < 0) return;
    const rawSlice = raw.slice(accStart, accEnd);
    const cleanSlice = clean.slice(accStart, accEnd);
    const isSceneBreak = !accContainer && SCENE_BREAK_BLOCK_RE.test(rawSlice.trim());
    if (isSceneBreak) {
      blocks.push({
        id: makeBlockId('sb', blocks.length, rawSlice),
        paragraphIndex: -1,
        s: accStart,
        e: accEnd,
        raw: rawSlice,
        clean: cleanSlice,
        isHeading: false,
        isSceneBreak: true,
        isContainerMeta: false,
        containerKind: null,
        sceneIndex,
      });
      sceneIndex += 1;
    } else {
      const pIdx = paragraphIndex++;
      blocks.push({
        id: makeBlockId('p', pIdx, rawSlice),
        paragraphIndex: pIdx,
        s: accStart,
        e: accEnd,
        raw: rawSlice,
        clean: cleanSlice,
        isHeading: false,
        isSceneBreak: false,
        isContainerMeta: false,
        containerKind: accContainer,
        sceneIndex,
      });
    }
    accStart = -1;
    accEnd = -1;
    accContainer = null;
  };

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }
    const openMatch = !activeContainer ? CONTAINER_OPEN_RE.exec(trimmed) : null;
    if (openMatch) {
      flushParagraph();
      activeContainer = openMatch[1].toLowerCase();
      blocks.push({
        id: makeBlockId('co', blocks.length, line.text),
        paragraphIndex: -1,
        s: line.s,
        e: line.e,
        raw: line.text,
        clean: clean.slice(line.s, line.e),
        isHeading: false,
        isSceneBreak: false,
        isContainerMeta: true,
        containerKind: activeContainer,
        sceneIndex,
      });
      continue;
    }
    if (activeContainer && CONTAINER_CLOSE_RE.test(trimmed)) {
      flushParagraph();
      blocks.push({
        id: makeBlockId('cc', blocks.length, line.text),
        paragraphIndex: -1,
        s: line.s,
        e: line.e,
        raw: line.text,
        clean: clean.slice(line.s, line.e),
        isHeading: false,
        isSceneBreak: false,
        isContainerMeta: true,
        containerKind: activeContainer,
        sceneIndex,
      });
      activeContainer = null;
      continue;
    }
    if (!activeContainer && /^#{1,6}\s/.test(trimmed)) {
      flushParagraph();
      blocks.push({
        id: makeBlockId('h', blocks.length, line.text),
        paragraphIndex: -1,
        s: line.s,
        e: line.e,
        raw: line.text,
        clean: clean.slice(line.s, line.e),
        isHeading: true,
        isSceneBreak: false,
        isContainerMeta: false,
        containerKind: null,
        sceneIndex,
      });
      continue;
    }
    if (!activeContainer && SCENE_BREAK_BLOCK_RE.test(trimmed)) {
      flushParagraph();
      blocks.push({
        id: makeBlockId('sb', blocks.length, line.text),
        paragraphIndex: -1,
        s: line.s,
        e: line.e,
        raw: line.text,
        clean: clean.slice(line.s, line.e),
        isHeading: false,
        isSceneBreak: true,
        isContainerMeta: false,
        containerKind: null,
        sceneIndex,
      });
      sceneIndex += 1;
      continue;
    }

    if (accStart < 0) {
      accStart = line.s;
      accEnd = line.e;
      accContainer = activeContainer;
    } else {
      accEnd = line.e;
    }
  }
  flushParagraph();

  // Group non-scene-break blocks by sceneIndex into SceneSlice[]
  const byScene = new Map<number, BlockInfo[]>();
  for (const b of blocks) {
    if (b.isSceneBreak) continue;
    const arr = byScene.get(b.sceneIndex);
    if (arr) arr.push(b);
    else byScene.set(b.sceneIndex, [b]);
  }

  const scenes: SceneSlice[] = [];
  const sortedIndices = Array.from(byScene.keys()).sort((a, b) => a - b);
  for (let i = 0; i < sortedIndices.length; i++) {
    const scIdx = sortedIndices[i];
    const sBlocks = byScene.get(scIdx)!;
    const first = sBlocks[0];
    const last = sBlocks[sBlocks.length - 1];
    scenes.push({
      index: i,
      s: first.s,
      e: last.e,
      raw: raw.slice(first.s, last.e),
      clean: clean.slice(first.s, last.e),
      blocks: sBlocks,
    });
  }

  // Re-index blocks' sceneIndex cleanly to match scenes[] index
  const idxMap = new Map<number, number>();
  sortedIndices.forEach((orig, idx) => idxMap.set(orig, idx));
  for (const b of blocks) {
    if (!b.isSceneBreak && idxMap.has(b.sceneIndex)) {
      b.sceneIndex = idxMap.get(b.sceneIndex)!;
    }
  }

  return { blocks, scenes };
}

/**
 * Finds quoted speech spans (curly or straight double quotes) inside clean text.
 */
export function findSpeechSpans(blocks: BlockInfo[]): SpeechSpan[] {
  const spans: SpeechSpan[] = [];
  const quoteRe = /“([^”\n]*)”|"([^"\n]*)"/g;

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.isHeading || b.isSceneBreak || b.isContainerMeta) continue;
    if (b.containerKind === 'note' || b.containerKind === 'signature') continue;
    let m: RegExpExecArray | null;
    quoteRe.lastIndex = 0;
    while ((m = quoteRe.exec(b.clean)) !== null) {
      const inner = m[1] !== undefined ? m[1] : m[2];
      if (!inner || !inner.trim()) continue;
      spans.push({
        s: b.s + m.index,
        e: b.s + m.index + m[0].length,
        text: m[0],
        inner,
        sceneIndex: b.sceneIndex,
        blockIndex: bi,
      });
    }
  }
  return spans;
}

/**
 * Blanks speech spans in place inside a clean chapter string, returning narration-only text
 * with identical character offsets.
 */
export function blankSpeechInPlace(clean: string, speech: SpeechSpan[]): string {
  const chars = Array.from(clean);
  for (const sp of speech) {
    blankRange(chars, sp.s, sp.e);
  }
  return chars.join('');
}

/**
 * Returns the text inside dialogue quotation marks (used for dialogue share / pacing counts).
 */
export function insDialogueText(text: string): string {
  const clean = blankMarkupInPlace(text);
  const parts: string[] = [];
  const quoteRe = /“([^”\n]*)”|"([^"\n]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(clean)) !== null) {
    const inner = (m[1] !== undefined ? m[1] : m[2]).trim();
    if (inner) parts.push(inner);
  }
  return parts.join(' ');
}

const ABBREV_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Jan|Feb|Mar|Apr|Aug|Sept|Sep|Oct|Nov|Dec|etc|vs|cf|e\.g|i\.e)\.$/i;

/**
 * Splits prose blocks into sentences with exact character offsets in the original chapter.
 */
export function splitSentences(blocks: BlockInfo[], raw: string): SentenceInfo[] {
  const out: SentenceInfo[] = [];

  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi];
    if (b.isHeading || b.isSceneBreak || b.isContainerMeta) continue;
    if (b.containerKind === 'note' || b.containerKind === 'signature') continue;
    if (!b.clean.trim()) continue;

    const text = b.clean;
    let start = 0;
    let inDoubleQuote = false;
    let i = 0;

    while (i < text.length) {
      const ch = text[i];
      if (ch === '“') {
        inDoubleQuote = true;
      } else if (ch === '”') {
        inDoubleQuote = false;
      } else if (ch === '"') {
        inDoubleQuote = !inDoubleQuote;
      }

      const isTerm = ch === '.' || ch === '!' || ch === '?';
      if (isTerm) {
        // Consume ellipsis or repeated punctuation
        let end = i + 1;
        while (end < text.length && (text[end] === '.' || text[end] === '!' || text[end] === '?')) {
          end++;
        }
        // Consume closing quotes/parens right after punctuation
        let closedQuote = false;
        while (end < text.length && (text[end] === '”' || text[end] === '"' || text[end] === '’' || text[end] === ')' || text[end] === ']')) {
          if (text[end] === '”' || text[end] === '"') {
            inDoubleQuote = false;
            closedQuote = true;
          }
          end++;
        }

        const chunk = text.slice(start, end);
        const nextChar = text[end] ?? '';
        const atEnd = end >= text.length;
        const followedBySpace = !atEnd && /\s/.test(nextChar);

        // Do not split after common abbreviations like "Mr."
        const isAbbrev = ch === '.' && ABBREV_RE.test(chunk.trimEnd());
        // If quote just closed before a lowercase dialogue tag ("Wait," he said. / "Stop!" she cried.), keep together
        let isDialogueTagAfter = false;
        if (closedQuote && followedBySpace) {
          const rest = text.slice(end).trimStart();
          if (/^[a-z]/.test(rest)) {
            isDialogueTagAfter = true;
          }
        }

        if (!isAbbrev && !inDoubleQuote && !isDialogueTagAfter && (atEnd || followedBySpace)) {
          const trimmedLead = text.slice(start, end);
          const leadSpaces = trimmedLead.length - trimmedLead.trimStart().length;
          const trailSpaces = trimmedLead.length - trimmedLead.trimEnd().length;
          const s = b.s + start + leadSpaces;
          const e = b.s + end - trailSpaces;
          if (e > s) {
            out.push({
              s,
              e,
              raw: raw.slice(s, e),
              clean: text.slice(start + leadSpaces, end - trailSpaces),
              sceneIndex: b.sceneIndex,
              blockIndex: bi,
              containerKind: b.containerKind,
            });
          }
          start = end;
          i = end;
          continue;
        }
        i = end;
        continue;
      }
      i++;
    }

    if (start < text.length) {
      const rem = text.slice(start);
      if (rem.trim()) {
        const leadSpaces = rem.length - rem.trimStart().length;
        const trailSpaces = rem.length - rem.trimEnd().length;
        const s = b.s + start + leadSpaces;
        const e = b.s + text.length - trailSpaces;
        if (e > s) {
          out.push({
            s,
            e,
            raw: raw.slice(s, e),
            clean: text.slice(start + leadSpaces, text.length - trailSpaces),
            sceneIndex: b.sceneIndex,
            blockIndex: bi,
            containerKind: b.containerKind,
          });
        }
      }
    }
  }

  return out;
}

/**
 * Extracts word tokens with exact offsets in `text` (plus optional base offset).
 */
export function tokenizeWords(text: string, baseOffset = 0): WordToken[] {
  const tokens: WordToken[] = [];
  const re = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    tokens.push({
      word: m[0],
      lower: m[0].toLowerCase().replace(/’/g, "'"),
      s: baseOffset + m.index,
      e: baseOffset + m.index + m[0].length,
    });
  }
  return tokens;
}

export function countWords(text: string): number {
  const m = text.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu);
  return m ? m.length : 0;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-word, case-sensitive matcher against Covenant character names and aliases.
 * Ensures "Will" and "Grace" never match lowercase "will" and "grace".
 */
export function whoIs(
  mentionText: string,
  characters: CovenantMatchEntry[],
): CovenantMatchEntry | null {
  const clean = mentionText.trim().replace(/^[\s"'“”‘’(\[]+|[\s"'“”‘’.,;:!?)\]]+$/g, '');
  if (!clean) return null;

  // Prefer longest exact match first (e.g., "Mara Voss" over "Mara")
  const candidates: Array<{ entry: CovenantMatchEntry; label: string }> = [];
  for (const entry of characters) {
    if (entry.name && entry.name.trim()) {
      candidates.push({ entry, label: entry.name.trim() });
    }
    if (entry.aliases) {
      for (const alias of entry.aliases) {
        if (alias && alias.trim()) {
          candidates.push({ entry, label: alias.trim() });
        }
      }
    }
  }
  candidates.sort((a, b) => b.label.length - a.label.length);

  // 1. Exact full match (case-sensitive)
  for (const c of candidates) {
    if (clean === c.label || clean === `${c.label}'s` || clean === `${c.label}’s`) {
      return c.entry;
    }
  }

  // 2. Whole-word case-sensitive match inside a slightly larger mention phrase
  for (const c of candidates) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(c.label)}(?:'s|’s)?(?![\\p{L}\\p{N}_])`, 'u');
    if (re.test(clean)) {
      return c.entry;
    }
  }

  return null;
}

/**
 * Finds all whole-word, case-sensitive occurrences of a Covenant character in `text`.
 */
export function findCharacterMentions(
  text: string,
  characters: CovenantMatchEntry[],
): Array<{ entry: CovenantMatchEntry; label: string; s: number; e: number }> {
  const hits: Array<{ entry: CovenantMatchEntry; label: string; s: number; e: number }> = [];
  const candidates: Array<{ entry: CovenantMatchEntry; label: string }> = [];

  for (const entry of characters) {
    if (entry.name && entry.name.trim()) {
      candidates.push({ entry, label: entry.name.trim() });
    }
    if (entry.aliases) {
      for (const alias of entry.aliases) {
        if (alias && alias.trim()) {
          candidates.push({ entry, label: alias.trim() });
        }
      }
    }
  }
  candidates.sort((a, b) => b.label.length - a.label.length);

  const occupied: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) =>
    occupied.some(([a, b]) => s < b && e > a);

  for (const c of candidates) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(c.label)}(?![\\p{L}\\p{N}_])`, 'gu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const s = m.index;
      const e = s + m[0].length;
      if (!overlaps(s, e)) {
        occupied.push([s, e]);
        hits.push({ entry: c.entry, label: m[0], s, e });
      }
    }
  }

  hits.sort((a, b) => a.s - b.s);
  return hits;
}
