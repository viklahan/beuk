/* Beuk interface strings — a small lexer and parser for the object
   literals that hold the strings in client/index.html.

   It is deliberately narrow: it understands string literals ("…" and
   '…'), comments, identifiers, numbers and the punctuation of object and
   array literals. Anything else inside a literal (an operator, a call, a
   template literal) marks the literal impure, and the caller refuses to
   manage that region. Every token keeps its exact source text, so the
   parse is lossless: joining the tokens gives the input back. */

/** Lex from src[start] (which must be "{" or "[") to its matching closer. */
export function lexBalanced(src, start) {
  const open = src[start];
  if (open !== '{' && open !== '[') throw new Error(`lexBalanced: expected { or [ at ${start}, found ${JSON.stringify(src[start])}`);
  const tokens = [];
  const stack = [];
  let i = start;
  let impure = null;
  while (i < src.length) {
    const c = src[i];
    const from = i;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      while (i < src.length && (src[i] === ' ' || src[i] === '\t' || src[i] === '\n' || src[i] === '\r')) i++;
      tokens.push({ t: 'ws', s: src.slice(from, i) });
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      if (e < 0) throw new Error(`unterminated comment at ${i}`);
      i = e + 2;
      tokens.push({ t: 'comment', s: src.slice(from, i) });
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      tokens.push({ t: 'comment', s: src.slice(from, i) });
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '\n') throw new Error(`newline inside string literal at ${i}`);
        else i++;
      }
      i++;
      tokens.push({ t: 'str', s: src.slice(from, i) });
      continue;
    }
    if (c === '{' || c === '[' || c === '(') {
      stack.push(c);
      tokens.push({ t: 'punct', s: c });
      i++;
      if (c === '(' && !impure) impure = `"(" at offset ${from}`;
      continue;
    }
    if (c === '}' || c === ']' || c === ')') {
      const want = c === '}' ? '{' : c === ']' ? '[' : '(';
      if (stack.pop() !== want) throw new Error(`unbalanced ${c} at ${i}`);
      tokens.push({ t: 'punct', s: c });
      i++;
      if (stack.length === 0) return { end: i, tokens, impure };
      continue;
    }
    if (c === ':' || c === ',') {
      tokens.push({ t: 'punct', s: c });
      i++;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      while (i < src.length && /[A-Za-z0-9_$]/.test(src[i])) i++;
      tokens.push({ t: 'ident', s: src.slice(from, i) });
      continue;
    }
    if (/[0-9]/.test(c)) {
      while (i < src.length && /[0-9.]/.test(src[i])) i++;
      tokens.push({ t: 'num', s: src.slice(from, i) });
      continue;
    }
    /* anything else: an operator, a template literal… — keep it, mark impure */
    if (c === '`') {
      i++;
      while (i < src.length && src[i] !== '`') i += src[i] === '\\' ? 2 : 1;
      i++;
    } else i++;
    tokens.push({ t: 'other', s: src.slice(from, i) });
    if (!impure) impure = `${JSON.stringify(src.slice(from, i))} at offset ${from}`;
  }
  throw new Error(`unterminated literal starting at ${start}`);
}

/** Decode a JS string literal's source ("…" or '…') to its value. */
export function decodeLiteral(raw) {
  const q = raw[0];
  if ((q !== '"' && q !== "'") || raw[raw.length - 1] !== q) throw new Error(`not a string literal: ${raw}`);
  const body = raw.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') { out += c; continue; }
    const n = body[++i];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case '0': out += '\0'; break;
      case 'u': {
        if (body[i + 1] === '{') {
          const e = body.indexOf('}', i);
          out += String.fromCodePoint(parseInt(body.slice(i + 2, e), 16));
          i = e;
        } else {
          out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16));
          i += 4;
        }
        break;
      }
      case 'x': out += String.fromCharCode(parseInt(body.slice(i + 1, i + 3), 16)); i += 2; break;
      case '\n': break;
      default: out += n;
    }
  }
  return out;
}

/** The canonical way a value is written: a JSON string literal. */
export function encodeLiteral(value) {
  return JSON.stringify(value);
}

/* ---- parse a token list into a tree that keeps every byte ----

   object: { kind: 'object', members: [{ gap, keyRaw, key, colon, value, after }], tail }
     gap   — trivia before the key (after "{" or after the previous ",")
     colon — the exact text from the end of the key to the start of the value (": ")
     after — the text from the end of the value up to and including its "," ('' when none)
     tail  — trivia after the last member (and its comma) up to "}"
   array:  { kind: 'array', items: [{ gap, value, after }], tail }
   string: { kind: 'string', raw, value }
   other scalars: { kind: 'scalar', raw }                                        */
export function parseTokens(tokens) {
  let p = 0;
  const trivia = () => {
    let s = '';
    while (p < tokens.length && (tokens[p].t === 'ws' || tokens[p].t === 'comment')) s += tokens[p++].s;
    return s;
  };
  const expect = (s) => {
    if (!tokens[p] || tokens[p].s !== s) throw new Error(`parse: expected ${s}, found ${tokens[p] ? JSON.stringify(tokens[p].s) : 'end'}`);
    p++;
  };
  function value() {
    const tk = tokens[p];
    if (!tk) throw new Error('parse: unexpected end');
    if (tk.s === '{') return object();
    if (tk.s === '[') return array();
    if (tk.t === 'str') { p++; return { kind: 'string', raw: tk.s, value: decodeLiteral(tk.s) }; }
    if (tk.t === 'ident' || tk.t === 'num') { p++; return { kind: 'scalar', raw: tk.s }; }
    throw new Error(`parse: unexpected ${JSON.stringify(tk.s)}`);
  }
  function object() {
    expect('{');
    const members = [];
    for (;;) {
      const gap = trivia();
      if (tokens[p] && tokens[p].s === '}') { p++; return { kind: 'object', members, tail: gap }; }
      const kt = tokens[p++];
      if (!kt || (kt.t !== 'str' && kt.t !== 'ident' && kt.t !== 'num')) throw new Error(`parse: bad key ${kt ? JSON.stringify(kt.s) : 'end'}`);
      let colon = trivia();
      expect(':');
      colon += ':' + trivia();
      const v = value();
      let after = '';
      const save = p;
      const t2 = trivia();
      if (tokens[p] && tokens[p].s === ',') { p++; after = t2 + ','; }
      else p = save;
      members.push({ gap, keyRaw: kt.s, key: kt.t === 'str' ? decodeLiteral(kt.s) : kt.s, colon, value: v, after });
      if (!after) {
        const tail = trivia();
        expect('}');
        return { kind: 'object', members, tail };
      }
    }
  }
  function array() {
    expect('[');
    const items = [];
    for (;;) {
      const gap = trivia();
      if (tokens[p] && tokens[p].s === ']') { p++; return { kind: 'array', items, tail: gap }; }
      const v = value();
      let after = '';
      const save = p;
      const t2 = trivia();
      if (tokens[p] && tokens[p].s === ',') { p++; after = t2 + ','; }
      else p = save;
      items.push({ gap, value: v, after });
      if (!after) {
        const tail = trivia();
        expect(']');
        return { kind: 'array', items, tail };
      }
    }
  }
  const v = value();
  if (p !== tokens.length) throw new Error(`parse: ${tokens.length - p} tokens left over`);
  return v;
}

/** Print a tree back to source; must equal the parsed text exactly. */
export function printTree(node) {
  if (node.kind === 'string') return node.raw;
  if (node.kind === 'scalar') return node.raw;
  if (node.kind === 'object') return '{' + node.members.map((m) => m.gap + m.keyRaw + m.colon + printTree(m.value) + m.after).join('') + node.tail + '}';
  if (node.kind === 'array') return '[' + node.items.map((m) => m.gap + printTree(m.value) + m.after).join('') + node.tail + ']';
  throw new Error(`printTree: ${node.kind}`);
}
