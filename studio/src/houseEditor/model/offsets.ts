/* Part 3.1 — Byte-level BPE offset reconstruction (ModernBERT / GPT-2 byte alphabet) and input padding.

   `@huggingface/tokenizers` 0.2.0 returns token ids and token strings without character offsets.
   ModernBERT's tokenizer is byte-level: every token string encodes raw UTF-8 bytes through the standard GPT-2
   byte-to-unicode table. Mapping each focus token's characters back to bytes and accumulating byte positions along
   the UTF-8 encoding of the judged text recovers exact UTF-16 character spans [s, e), snapping cleanly to whole
   Unicode code points (including surrogate-pair emoji) whenever a BPE token splits a multi-byte character. */

export type TokenSpan = [number, number] | null;

/** Build the standard GPT-2 byte <-> unicode character maps (exact bijection for all 256 byte values). */
function buildGpt2ByteMaps(): { byteToChar: string[]; charToByte: Map<string, number> } {
  const bs: number[] = [];
  for (let b = 33; b <= 126; b++) bs.push(b); // '!' .. '~'
  for (let b = 161; b <= 172; b++) bs.push(b); // '¡' .. '¬'
  for (let b = 174; b <= 255; b++) bs.push(b); // '®' .. 'ÿ'
  const cs = [...bs];
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n);
      n++;
    }
  }
  const byteToChar = new Array<string>(256);
  const charToByte = new Map<string, number>();
  for (let i = 0; i < bs.length; i++) {
    const ch = String.fromCodePoint(cs[i]!);
    byteToChar[bs[i]!] = ch;
    charToByte.set(ch, bs[i]!);
  }
  return { byteToChar, charToByte };
}

const { byteToChar: GPT2_BYTE_TO_CHAR, charToByte: GPT2_CHAR_TO_BYTE } = buildGpt2ByteMaps();

/** Encode raw UTF-8 bytes into GPT-2 byte-level BPE display string (useful in tests and token verification). */
export function encodeGpt2Bytes(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += GPT2_BYTE_TO_CHAR[bytes[i]!]!;
  return out;
}

/** Decode a GPT-2 byte-level token string back to its raw UTF-8 byte sequence, or null if it is not a byte token. */
export function decodeGpt2TokenBytes(token: string): Uint8Array | null {
  if (!token) return new Uint8Array(0);
  const out: number[] = [];
  for (const ch of token) {
    const b = GPT2_CHAR_TO_BYTE.get(ch);
    if (b === undefined) return null;
    out.push(b);
  }
  return new Uint8Array(out);
}

/** Build lookup tables mapping every UTF-8 byte offset `0..utf8Len` of `text` to the owning whole UTF-16 code-point
 *  start/end offsets in `text`. Splitting a multi-byte character (curly quote, accent, or 4-byte emoji surrogate pair)
 *  snaps cleanly to that whole character's `[charStart, charEnd]`. */
function utf8ByteToCharBounds(text: string): { utf8: Uint8Array; byteToStart: Int32Array; byteToEnd: Int32Array } {
  const enc = new TextEncoder();
  const utf8 = enc.encode(text);
  const byteToStart = new Int32Array(utf8.length + 1);
  const byteToEnd = new Int32Array(utf8.length + 1);

  let bytePos = 0;
  let charPos = 0;
  while (charPos < text.length) {
    const cp = text.codePointAt(charPos)!;
    const charLen = cp > 0xffff ? 2 : 1; // surrogate pair for astral code points (emoji)
    const byteLen = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    for (let k = 0; k < byteLen && bytePos + k < utf8.length; k++) {
      byteToStart[bytePos + k] = charPos;
      byteToEnd[bytePos + k] = charPos + charLen;
    }
    bytePos += byteLen;
    charPos += charLen;
  }
  byteToStart[utf8.length] = text.length;
  byteToEnd[utf8.length] = text.length;
  return { utf8, byteToStart, byteToEnd };
}

/** Reconstruct UTF-16 character offsets `[s, e)` in `judgedText` for every token in `tokens` where `focus[i] === 1`.
 *  Tokens with `focus[i] === 0` (first text in a pair, special tokens, padding) receive `null`.
 *  Snaps any token that splits a multi-byte UTF-8 sequence (e.g. an emoji split across two BPE tokens) to whole
 *  characters so returned slices never cut a surrogate pair or produce U+FFFD. */
export function reconstructFocusOffsets(
  judgedText: string,
  tokens: readonly string[],
  focus: readonly number[],
): TokenSpan[] {
  const { utf8, byteToStart, byteToEnd } = utf8ByteToCharBounds(judgedText);
  const spans: TokenSpan[] = new Array<TokenSpan>(tokens.length).fill(null);

  let byteCursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (focus[i] !== 1) continue;
    const tok = tokens[i]!;
    const tokBytes = decodeGpt2TokenBytes(tok);
    if (!tokBytes || tokBytes.length === 0) continue;

    // Align to the matching byte sequence at or just after byteCursor (handles skipped whitespace/normalization gracefully)
    let startByte = byteCursor;
    let matched = false;
    if (startByte + tokBytes.length <= utf8.length) {
      matched = true;
      for (let j = 0; j < tokBytes.length; j++) {
        if (utf8[startByte + j] !== tokBytes[j]) {
          matched = false;
          break;
        }
      }
    }
    if (!matched) {
      // Skip any leading whitespace stripped by the tokenizer at the start of the text
      let searchFrom = byteCursor;
      if (byteCursor === 0) {
        while (searchFrom < utf8.length && (utf8[searchFrom] === 0x20 || utf8[searchFrom] === 0x09)) {
          searchFrom++;
        }
      }
      // Search forward up to 32 bytes for exact byte sequence (handles leading spaces / whitespace merges)
      const limit = Math.min(utf8.length - tokBytes.length, searchFrom + 32);
      for (let probe = byteCursor; probe <= limit; probe++) {
        let ok = true;
        for (let j = 0; j < tokBytes.length; j++) {
          if (utf8[probe + j] !== tokBytes[j]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          startByte = probe;
          matched = true;
          break;
        }
      }
    }

    const endByte = Math.min(utf8.length, startByte + tokBytes.length);
    if (endByte <= startByte) continue;

    const charStart = byteToStart[startByte]!;
    const charEnd = byteToEnd[endByte - 1]!;
    spans[i] = [charStart, charEnd];
    byteCursor = endByte;
  }

  return spans;
}

/** Merge a token index range `[startTok, endTok]` (inclusive) into a single whole-character `[s, e)` span in `judgedText`,
 *  trimming outer ASCII whitespace cleanly. Returns null if no focus offset lies in the range. */
export function tokenRangeToCharSpan(
  judgedText: string,
  offsets: readonly TokenSpan[],
  startTok: number,
  endTok: number,
): { s: number; e: number } | null {
  if (startTok < 0 || endTok < startTok || endTok >= offsets.length) return null;
  let s = Infinity;
  let e = -1;
  for (let i = startTok; i <= endTok; i++) {
    const sp = offsets[i];
    if (!sp) continue;
    if (sp[0] < s) s = sp[0];
    if (sp[1] > e) e = sp[1];
  }
  if (s === Infinity || e < s) return null;
  while (s < e && /\s/.test(judgedText[s]!)) s++;
  while (e > s && /\s/.test(judgedText[e - 1]!)) e--;
  return e > s ? { s, e } : null;
}

export type PaddedInputs = {
  length: number;
  inputIds: BigInt64Array;
  attentionMask: BigInt64Array;
  focus: BigInt64Array;
};

/** Truncate to at most `maxTokens` (512) and pad `input_ids`, `attention_mask`, and `focus` to a multiple of 8
 *  as `BigInt64Array` buffers ready for ONNX Runtime `int64` tensors of shape `[1, length]`. */
export function padToMultipleOf8(
  ids: readonly number[],
  attentionMask: readonly number[],
  focus: readonly number[],
  padId: number,
  maxTokens = 512,
): PaddedInputs {
  const capped = Math.min(ids.length, maxTokens);
  const padded = Math.min(maxTokens, Math.max(8, Math.ceil(capped / 8) * 8));
  const inputIds = new BigInt64Array(padded);
  const mask = new BigInt64Array(padded);
  const foc = new BigInt64Array(padded);
  const padBig = BigInt(padId);
  for (let i = 0; i < padded; i++) {
    if (i < capped) {
      inputIds[i] = BigInt(ids[i]!);
      mask[i] = BigInt(attentionMask[i] ?? 1);
      foc[i] = BigInt(focus[i] ?? 0);
    } else {
      inputIds[i] = padBig;
      mask[i] = 0n;
      foc[i] = 0n;
    }
  }
  return { length: padded, inputIds, attentionMask: mask, focus: foc };
}
