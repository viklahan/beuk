/**
 * Part 3.1: Exact UTF-16 character offset reconstruction for byte-level BPE tokenizers
 * (such as ModernBERT via `@huggingface/tokenizers` 0.2.0, which returns token strings
 * without character offset mappings).
 *
 * Maps GPT-2 byte-level unicode characters back to raw UTF-8 bytes, decodes byte ranges
 * against the original UTF-16 string, and snaps cleanly across split multi-byte characters
 * and surrogate-pair emoji.
 */

export type CharOffset = [number, number];

/**
 * Builds the exact GPT-2 bytes-to-unicode table and its inverse (unicode char -> byte 0..255).
 */
function buildCharToByteTable(): Map<string, number> {
  const bs: number[] = [];
  for (let b = 33; b <= 126; b++) bs.push(b); // '!'..'~'
  for (let b = 161; b <= 172; b++) bs.push(b); // '¡'..'¬'
  for (let b = 174; b <= 255; b++) bs.push(b); // '®'..'ÿ'

  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n);
      n++;
    }
  }

  const map = new Map<string, number>();
  for (let i = 0; i < bs.length; i++) {
    map.set(String.fromCharCode(cs[i]), bs[i]);
  }
  return map;
}

const CHAR_TO_BYTE = buildCharToByteTable();

/**
 * Converts a byte-level BPE token string (e.g. "Ġhello", "âĢľ", "ðŁĺĬ") into its raw UTF-8 bytes.
 */
export function tokenToBytes(token: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of token) {
    const b = CHAR_TO_BYTE.get(ch);
    if (b !== undefined) {
      bytes.push(b);
    } else {
      // Fallback for characters not in GPT-2 table: encode as UTF-8
      for (const eb of new TextEncoder().encode(ch)) {
        bytes.push(eb);
      }
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Builds a lookup mapping each UTF-8 byte position [0..byteLength] of `text`
 * to its enclosing whole-character UTF-16 code-unit start and end indices.
 * This ensures split multi-byte characters (accents, curly quotes, emoji surrogate pairs)
 * always snap to complete UTF-16 character boundaries.
 */
function buildByteToUtf16Map(text: string): {
  byteToStart: number[];
  byteToEnd: number[];
  totalBytes: number;
} {
  const encoder = new TextEncoder();
  const byteToStart: number[] = [];
  const byteToEnd: number[] = [];
  let utf16Index = 0;

  for (const cp of text) {
    const codeUnitLen = cp.length; // 1 for BMP, 2 for astral/emoji surrogate pairs
    const cpBytes = encoder.encode(cp);
    for (let k = 0; k < cpBytes.length; k++) {
      byteToStart.push(utf16Index);
      byteToEnd.push(utf16Index + codeUnitLen);
    }
    utf16Index += codeUnitLen;
  }

  return {
    byteToStart,
    byteToEnd,
    totalBytes: byteToStart.length,
  };
}

/**
 * Reconstructs UTF-16 `[start, end]` character offsets in `text` for a sequence of
 * byte-level tokens belonging to `text`.
 *
 * Special tokens (e.g. `[CLS]`, `[SEP]`, `[PAD]`) or tokens outside focus get `[0, 0]`.
 * When a multi-byte character (curly quote, accented letter, or emoji) is split across
 * adjacent tokens, each token's offset snaps cleanly to whole UTF-16 character boundaries.
 */
export function reconstructTokenOffsets(
  text: string,
  tokens: string[],
  specialMask?: boolean[],
): CharOffset[] {
  const { byteToStart, byteToEnd, totalBytes } = buildByteToUtf16Map(text);
  const textBytes = new TextEncoder().encode(text);
  const offsets: CharOffset[] = [];
  let byteCursor = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (specialMask?.[i] || !tok) {
      offsets.push([0, 0]);
      continue;
    }

    const tb = tokenToBytes(tok);
    if (tb.length === 0) {
      offsets.push([0, 0]);
      continue;
    }

    // Advance cursor if needed to match the token's bytes in `textBytes`
    let matchPos = -1;
    const searchLimit = Math.min(totalBytes - tb.length, byteCursor + 32);
    for (let p = byteCursor; p <= searchLimit; p++) {
      let ok = true;
      for (let k = 0; k < tb.length; k++) {
        if (textBytes[p + k] !== tb[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matchPos = p;
        break;
      }
    }

    const startByte = matchPos >= 0 ? matchPos : Math.min(byteCursor, Math.max(0, totalBytes - 1));
    const endByteExclusive = Math.min(totalBytes, startByte + tb.length);
    const lastByte = Math.max(startByte, endByteExclusive - 1);

    if (totalBytes === 0 || startByte >= totalBytes) {
      offsets.push([text.length, text.length]);
    } else {
      const utf16Start = byteToStart[startByte];
      const utf16End = byteToEnd[lastByte];
      offsets.push([utf16Start, utf16End]);
    }

    byteCursor = endByteExclusive;
  }

  return offsets;
}

/**
 * Helper to encode an arbitrary UTF-8 string into GPT-2 byte-level token characters
 * (useful in tests and parity verification).
 */
export function bytesToGpt2String(bytes: Uint8Array): string {
  const bs: number[] = [];
  for (let b = 33; b <= 126; b++) bs.push(b);
  for (let b = 161; b <= 172; b++) bs.push(b);
  for (let b = 174; b <= 255; b++) bs.push(b);
  const byteToChar = new Map<number, string>();
  for (const b of bs) byteToChar.set(b, String.fromCharCode(b));
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!byteToChar.has(b)) {
      byteToChar.set(b, String.fromCharCode(256 + n));
      n++;
    }
  }
  let out = '';
  for (const b of bytes) out += byteToChar.get(b) ?? '';
  return out;
}
