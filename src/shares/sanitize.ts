/**
 * Allowlist HTML sanitizer for beta-reader share pages.
 *
 * The share renderer (render.ts) already escapes every piece of book
 * text, so its output is safe by construction. This is the second gate:
 * EVERY body of book HTML passes through here at share time AND again at
 * serve time, so even a tampered or legacy snapshot row cannot reach a
 * reader with live markup. Rules:
 *
 *   - Only the tags in ALLOWED_TAGS survive; any other tag is dropped
 *     (its text kept). script/style/iframe/object/… are dropped WITH
 *     their contents.
 *   - Only allowlisted attributes survive, each with a strict value
 *     pattern. No event handlers (on*), no style, no srcset, ever.
 *   - <a href> must be an in-page fragment (#id). No javascript:, no
 *     data:, no external links.
 *   - <img src> must be a same-origin share image (beuk-img:<id>,
 *     resolved by the caller to /read/<token>/img/<id>) or a data:
 *     URI of a raster image type. Anything else drops the image.
 *   - Comments, doctype and processing instructions are removed; a
 *     stray "<" or ">" in text is escaped.
 *
 * Not a general-purpose HTML sanitizer — it is sized to the markup the
 * share renderer emits, and refuses everything else. No dependency.
 *
 * BEUK:booklook — with `look: true` (a share in the book's own look,
 * src/shares/look.ts) it also keeps exactly what the studio's e-book
 * markup needs, measured over the look's test books (LOOK_TAGS,
 * lookAttr, and the inline-SVG subset below). Without the option,
 * nothing changes.
 */

const ALLOWED_TAGS = new Set([
  // BEUK:headdepths: h5 and h6, a section's headings at the third depth and below (render.ts)
  'p', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'br', 'em', 'strong', 'i', 'b',
  'sup', 'sub', 'a', 'span', 'figure', 'figcaption', 'img', 'div', 'section', 'hr',
  's', // BEUK:supsubs — a writer's struck word (V, 2026-12-09)
]);

/** Dropped together with everything inside them. */
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript',
  'textarea', 'title', 'svg', 'math', 'frame', 'frameset', 'applet', 'xmp',
  'noembed', 'noframes', 'select', 'button', 'form', 'video', 'audio', 'canvas',
]);

const VOID_TAGS = new Set(['br', 'img', 'hr']);

/* BEUK:booklook — the tags the engine's e-book markup adds, each for a reason
   measured over the look's test books (Task 3's measurement):
     h1      the chapter title, the title page's title (h1.chapter-title, h1.tp-title)
     header  the chapter opening that holds them (header.chapter-opening)
     aside   a margin note (aside.mnote)
     ul, ol, li  a list the writer typed (ul.book-list); ol is the engine's numbered list
     wbr     the break between a redaction's word bars (redactBarHtml joins them with <wbr/>) */
const LOOK_TAGS = new Set(['h1', 'header', 'aside', 'ul', 'ol', 'li', 'wbr']);
const LOOK_VOID_TAGS = new Set(['wbr']);

/* BEUK:booklook — the inline SVG the engine draws its ornaments with (title
   page, chapter rule, scene break: <svg class="ornament">). Only these tags;
   any other tag inside an svg (script, use, image, foreignObject, a,
   animate, set, style, …) is dropped with everything inside it. */
const SVG_TAGS = new Set(['svg', 'g', 'path', 'circle', 'rect']);
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_NUM = /^-?(?:\d{1,7}(?:\.\d{1,7})?|\.\d{1,7})(?:[eE][-+]?\d{1,3})?$/;
const SVG_VIEWBOX = /^\s*(?:-?(?:\d{1,7}(?:\.\d{1,7})?|\.\d{1,7})[\s,]+){3}-?(?:\d{1,7}(?:\.\d{1,7})?|\.\d{1,7})\s*$/;
/* Path data: its commands, numbers and separators only. */
const SVG_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9 ,.eE+-]{1,20000}$/;
const COLOUR = String.raw`(?:#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(?:,\s*(?:0|1|0?\.\d{1,4})\s*)?\)|[a-zA-Z]{3,20})`;
/* A paint: a colour, currentColor, none, or (measured: the rule ornament's
   rect, fill="var(--orn-bg, #fff)") a custom property with a colour fallback. */
const SVG_PAINT = new RegExp(String.raw`^(?:${COLOUR}|var\(--[A-Za-z0-9-]{1,40}(?:\s*,\s*${COLOUR})?\))$`);

const SAFE_CLASS = /^[A-Za-z0-9 _-]{1,200}$/;
const SAFE_ID = /^[A-Za-z0-9_-]{1,100}$/;
const SAFE_DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/;
const SHARE_IMG = /^beuk-img:([A-Za-z0-9_-]{1,100})$/;

export interface SanitizeOptions {
  /** Map a share image id to its URL for this page. Return null to
   *  drop the image. Defaults to dropping beuk-img: references. */
  resolveImage?: (id: string) => string | null;
  /** BEUK:booklook — the book's own look: keep the engine's e-book markup
   *  as listed above (LOOK_TAGS, lookAttr, the SVG subset). */
  look?: true;
}

function esc(text: string): string {
  return text
    .replace(/&(?!(#\d{1,7}|#x[0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Decode the entities a browser would, so a check like "starts with
 *  #" cannot be dodged by &#106;avascript: style encoding. */
export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]{1,6});?/g, (_m, h: string) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d{1,7});?/g, (_m, d: string) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function cleanAttrs(tag: string, raw: string, opts: SanitizeOptions): string | null {
  const out: string[] = [];
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  let imgSrc: string | null = null;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (name === 'class' && SAFE_CLASS.test(value)) out.push(`class="${escAttr(value)}"`);
    else if (name === 'id' && SAFE_ID.test(value)) out.push(`id="${escAttr(value)}"`);
    else if (name === 'data-p' && /^\d{1,6}$/.test(value)) out.push(`data-p="${value}"`);
    else if (name === 'data-s' && SAFE_ID.test(value)) out.push(`data-s="${escAttr(value)}"`);
    else if (name === 'lang' && /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(value)) out.push(`lang="${value}"`);
    else if (name === 'dir' && /^(ltr|rtl|auto)$/.test(value)) out.push(`dir="${value}"`);
    else if (tag === 'a' && name === 'href' && /^#[A-Za-z0-9_-]{1,100}$/.test(value)) out.push(`href="${value}"`);
    else if (tag === 'img' && name === 'alt') out.push(`alt="${escAttr(value.slice(0, 1000))}"`);
    else if (opts.look && lookAttr(tag, name, value)) out.push(`${name}="${escAttr(value)}"`);
    else if (tag === 'img' && name === 'src') {
      const shared = SHARE_IMG.exec(value);
      if (shared) imgSrc = opts.resolveImage ? opts.resolveImage(shared[1]) : null;
      else if (SAFE_DATA_IMAGE.test(value)) imgSrc = value.replace(/\s+/g, '');
      else imgSrc = null;
    }
    // Everything else (on*, style, srcset, formaction, xlink:href, …) is dropped.
  }
  if (tag === 'img') {
    if (!imgSrc) return null; // an image without a safe source is no image
    out.unshift(`src="${escAttr(imgSrc)}"`);
  }
  return out.length ? ' ' + out.join(' ') : '';
}

/* BEUK:booklook — the attributes the engine's e-book markup adds, each for a
   reason (measured over the look's test books):
     role="img" + aria-label   a redaction bar is one picture said "redacted" (span.redact)
     aria-hidden               a backdrop layer is decoration (div.bd-layer)
     title on <a>              a note's way back says where it goes (a.note-back)
   (dir and lang are kept for every share already.) Dropped on purpose:
   epub:type (an e-reader's, and no rule of the book's stylesheet reads it),
   role="presentation" (the layer is aria-hidden already), and style= (the
   look turns the measured ones into classes before this runs). */
function lookAttr(tag: string, name: string, value: string): boolean {
  const plain = value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
  if (name === 'role') return value === 'img';
  if (name === 'aria-label') return plain;
  if (name === 'aria-hidden') return value === 'true' || value === 'false';
  if (name === 'title') return tag === 'a' && plain;
  return false;
}

/* BEUK:booklook — an SVG tag's attributes: each with a strict value. The
   names come out in SVG's own case (viewBox). */
function svgAttrs(raw: string): string {
  const out: string[] = [];
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    const name = m[1].toLowerCase();
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim();
    let ok = false;
    let as = name;
    switch (name) {
      case 'viewbox': ok = SVG_VIEWBOX.test(value); as = 'viewBox'; break;
      case 'xmlns': ok = value === SVG_NS; break;
      case 'aria-hidden': case 'focusable': ok = value === 'true' || value === 'false'; break;
      case 'role': ok = value === 'img'; break;
      case 'class': ok = SAFE_CLASS.test(value); break;
      case 'd': ok = SVG_PATH.test(value); break;
      case 'cx': case 'cy': case 'r': case 'x': case 'y': case 'width': case 'height': case 'opacity':
      // measured: salt-road's ornament draws its stem with a stroke (stroke="currentColor" stroke-width="1.6")
      case 'stroke-width':
        ok = SVG_NUM.test(value); break;
      case 'fill': case 'stroke': ok = SVG_PAINT.test(value); break;
    }
    if (ok) out.push(`${as}="${escAttr(value)}"`);
  }
  return out.length ? ' ' + out.join(' ') : '';
}

/** HTML's void elements: they hold nothing, so dropping one drops the tag alone. */
const HTML_VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Index just past what a dropped element holds: its close tag, or the end. */
function skipContent(html: string, i: number, tag: string, rawAttrs: string): number {
  if (/\/\s*$/.test(rawAttrs) || HTML_VOID.has(tag)) return i;
  const cm = new RegExp(`</${tag}\\s*>`, 'i').exec(html.slice(i));
  return cm ? i + cm.index + cm[0].length : html.length;
}

export function sanitizeHtml(input: string, opts: SanitizeOptions = {}): string {
  const html = String(input ?? '');
  let out = '';
  let i = 0;
  /* BEUK:booklook — inside an inline svg (look only): the svg tags open now. */
  const svg: string[] = [];
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      out += esc(html.slice(i));
      break;
    }
    out += esc(html.slice(i, lt));
    // Comments, doctype, CDATA, processing instructions: drop.
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    if (html[lt + 1] === '!' || html[lt + 1] === '?') {
      const end = html.indexOf('>', lt);
      i = end === -1 ? html.length : end + 1;
      continue;
    }
    const tagMatch = /^<(\/?)([A-Za-z][A-Za-z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(html.slice(lt));
    if (!tagMatch) {
      // A lone "<" that does not open a tag: it is text.
      out += '&lt;';
      i = lt + 1;
      continue;
    }
    const closing = tagMatch[1] === '/';
    const tag = tagMatch[2].toLowerCase();
    const rawAttrs = tagMatch[3];
    i = lt + tagMatch[0].length;
    if (svg.length || (opts.look && tag === 'svg' && !closing)) {
      if (closing) {
        const at = svg.lastIndexOf(tag);
        if (at >= 0) while (svg.length > at) out += `</${svg.pop()}>`;
        continue;
      }
      if (!SVG_TAGS.has(tag)) {
        i = skipContent(html, i, tag, rawAttrs);
        continue;
      }
      out += `<${tag}${svgAttrs(rawAttrs.replace(/\/\s*$/, ''))}>`;
      // a self-closed svg tag is closed at once: the output never relies on "/>"
      if (/\/\s*$/.test(rawAttrs)) out += `</${tag}>`;
      else svg.push(tag);
      continue;
    }
    if (DROP_WITH_CONTENT.has(tag)) {
      if (!closing && !/\/\s*$/.test(rawAttrs)) {
        const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
        const rest = html.slice(i);
        const cm = closeRe.exec(rest);
        i = cm ? i + cm.index + cm[0].length : html.length;
      }
      continue;
    }
    if (!ALLOWED_TAGS.has(tag) && !(opts.look && LOOK_TAGS.has(tag))) continue; // drop the tag, keep its text
    const isVoid = VOID_TAGS.has(tag) || (!!opts.look && LOOK_VOID_TAGS.has(tag));
    if (closing) {
      if (!isVoid) out += `</${tag}>`;
      continue;
    }
    const attrs = cleanAttrs(tag, rawAttrs.replace(/\/\s*$/, ''), opts);
    if (attrs === null) continue;
    out += `<${tag}${attrs}>`;
  }
  // an svg left open at the end is closed here, so nothing after it is read as SVG
  while (svg.length) out += `</${svg.pop()}>`;
  return out;
}
