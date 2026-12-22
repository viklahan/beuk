/* A section's opening sentence (V, 2026-12-16: "The small caps has to end where the period is. We are starting the
   2nd sentence in small caps on the same line."). blog.css sets the first line of a section's opening paragraph in
   small caps (::first-line); a line cannot stop part-way, so the words after the first sentence are wrapped in
   <span class="rest">, which sets them back to plain letters. The desk's editor finds the same place with the same
   function (tools/blog/desk/editor/leadin.ts, a copy: the editor runs in the browser and loads no server code;
   tests/blog.test.ts keeps the two the same). */

// BEGIN leadInEnd (kept byte for byte the same in tools/blog/desk/editor/leadin.ts)
/** Words that end in a full stop without ending a sentence. */
const NOT_AN_END = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'mt', 'vs', 'etc', 'e.g', 'i.e', 'no', 'vol', 'p', 'pp', 'ch', 'cf', 'jr', 'sr', 'prof', 'fig', 'ed', 'eds', 'approx', 'ca']);
/**
 * Where the first sentence of a paragraph's text ends: the index just after its closing mark (. ! ? or …) and any
 * closing quotes or brackets, when other words follow it. Null when the paragraph is one sentence. A full stop after
 * a short form (Mr., e.g., etc.) or a single letter (J. K. Rowling) ends nothing, and a sentence ends only before a
 * word that does not start in lower case.
 */
export function leadInEnd(text: string): number | null {
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c !== '.' && c !== '!' && c !== '?' && c !== '…') continue;
    let j = i + 1;
    while (j < text.length && /[.!?…]/.test(text[j])) j++;
    while (j < text.length && /[’”"')\]»]/.test(text[j])) j++;
    if (j >= text.length || !/\s/.test(text[j])) continue;
    let k = j;
    while (k < text.length && /\s/.test(text[k])) k++;
    if (k >= text.length) return null;
    if (/\p{Ll}/u.test(text[k])) continue;
    if (c === '.') {
      const word = /([\p{L}.]+)$/u.exec(text.slice(0, i))?.[1].toLowerCase() ?? '';
      if (NOT_AN_END.has(word) || /^\p{L}$/u.test(word)) continue;
    }
    return j;
  }
  return null;
}
// END leadInEnd

const ENTITY = /^&(?:#\d+|#x[0-9a-f]+|[a-z]+);/i;

/** The paragraph's inner HTML with the words after its first sentence in <span class="rest">: tags open at that
 *  point are closed before the span and opened again inside it, so the markup stays well formed. */
export function withRestSpan(inner: string): string {
  // the text as read, and for each of its characters where it starts in the HTML
  let text = '';
  const at: number[] = [];
  for (let i = 0; i < inner.length;) {
    if (inner[i] === '<') {
      const close = inner.indexOf('>', i);
      if (close < 0) return inner;
      i = close + 1;
      continue;
    }
    const ent = inner[i] === '&' ? ENTITY.exec(inner.slice(i)) : null;
    const len = ent ? ent[0].length : 1;
    at.push(i);
    text += ent ? decode(ent[0]) : inner[i];
    i += len;
  }
  const end = leadInEnd(text);
  if (end === null) return inner;
  const cut = at[end];
  // the elements open at the cut, outermost first
  const open: { name: string; tag: string }[] = [];
  for (const m of inner.slice(0, cut).matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*?(\/?)>/gi)) {
    if (m[3]) continue;
    if (m[1]) open.pop();
    else if (!/^(?:br|img|wbr)$/i.test(m[2])) open.push({ name: m[2].toLowerCase(), tag: m[0] });
  }
  const closing = open.slice().reverse().map((o) => `</${o.name}>`).join('');
  const reopening = open.map((o) => o.tag).join('');
  return `${inner.slice(0, cut)}${closing}<span class="rest">${reopening}${inner.slice(cut)}</span>`;
}

/** One character for an entity (a decimal, hex or named one); the names in the articles are few. */
function decode(ent: string): string {
  const num = /^&#(x?)([0-9a-f]+);$/i.exec(ent);
  if (num) return String.fromCodePoint(parseInt(num[2], num[1] ? 16 : 10));
  return ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&nbsp;': ' ' } as Record<string, string>)[ent] ?? '￼';
}

/** Every section's opening paragraph (a plain <p> straight after an </h2>, the one blog.css gives small caps) with
 *  the words after its first sentence set back to plain letters. */
export function withLeadInEnds(article: string): string {
  return article.replace(/(<\/h2>\n<p>)([\s\S]*?)(<\/p>)/g, (_m, before: string, inner: string, after: string) => `${before}${withRestSpan(inner)}${after}`);
}
