import { escAttr, escText, langDir, t, tText } from '../i18n/server.js';
import { sanitizeHtml } from './sanitize.js';
import { TRACK_READER_CSS, barredWith, redactPlain, type Snapshot } from './render.js';
import type { StoredLook } from './look.js';
import { STUDIO_FONT_CSS } from '../book/studio/fonts.js';

/**
 * Server-rendered beta-reader pages, in the Paper aesthetic of the help
 * reading room (client/help/warmth.css, served at /help/warmth.css).
 *
 * The page is read-only and works without JavaScript (chapter
 * navigation is plain links). The one script on the page is the small
 * comment helper below, allowed by a per-response CSP nonce; there are
 * no inline event handlers anywhere. The owner's account (email, id)
 * is never part of anything rendered here.
 *
 * The pages' words are src/i18n/site/reader.json, in the reader's language
 * (pickLang). The reading copy itself keeps the book's language: the page's
 * <html lang> is the book's, as it always was. The named link's line and
 * watermark (stampText) stay English, like the ARC stamp.
 */

/** The features (src/i18n/site/) the reading-copy pages read. */
export const READER_FEATURES = ['site', 'reader'] as const;

function esc(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The book's title, subtitle or author in the page's header: escaped, each "||words||" in it as its bar, as a
 *  chapter title shows one. Barred here, when the page is served, because a copy frozen before this holds the words
 *  in its snapshot. Text with no redaction is exactly esc(text). */
const barred = (text: string): string => barredWith(text, esc);

/** The reader page's security headers. */
export function readerHeaders(nonce: string): Record<string, string> {
  return {
    'Content-Security-Policy': [
      "default-src 'none'",
      "img-src 'self' data:",
      `style-src 'self' 'nonce-${nonce}'`,
      `script-src 'nonce-${nonce}'`,
      "connect-src 'self'",
      "font-src 'self'",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    // The token is in the URL: never leak it to another site.
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'Cache-Control': 'no-store',
  };
}

/** A picture served from a frozen copy (the beta reader's images, an ARC
 *  build's cover): its own type, never sniffed, never framed or scripted. */
export function imageHeaders(mediaType: string): Record<string, string> {
  return {
    'Content-Type': mediaType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'",
  };
}

const READER_CSS = `
.rd-head{max-width:46rem;margin:0 auto;padding:1.1rem 1.5rem .8rem;border-bottom:1px solid var(--line)}
.rd-kicker{color:var(--ink-soft);font-style:italic;font-size:.95rem;margin:0}
.rd-book{font-size:1.7rem;line-height:1.2;margin:.15em 0 0}
.rd-by{color:var(--ink-soft);margin:.2em 0 0}
.rd-nav{margin:.8rem 0 0}
.rd-nav summary{cursor:pointer;color:var(--amber)}
.rd-nav ol{margin:.5rem 0 0;padding-left:1.4rem}
.rd-nav li{margin:.2em 0}
.rd-nav a[aria-current]{font-weight:700;color:var(--ink);text-decoration:none}
.rd-page{max-width:40rem;margin:0 auto;padding:1.2rem 1.5rem 2rem}
.rd-page .ch-num{text-align:center;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-soft);font-size:.95rem;margin:1.4em 0 0}
.rd-page .ch-title{text-align:center;margin:.3em 0 .2em}
.rd-page .ch-sub{text-align:center;font-style:italic;color:var(--ink-soft);margin:0 0 1.2em}
.rd-page p{text-indent:1.4em;margin:0}
.rd-page p.ch-num,.rd-page p.ch-sub,.rd-page .endnote,.rd-page .endnotes-h{text-indent:0}
.rd-page h2+p,.rd-page .ch-sub+p,.rd-page .scene-break+p,.rd-page h3+p,.rd-page h4+p,.rd-page h5+p,.rd-page h6+p{text-indent:0}
.rd-page h5,.rd-page h6{font-size:1em}
.rd-page h5,.rd-page h6{font-style:italic}
.rd-page h6{font-weight:400}
.rd-page .scene-break{text-align:center;margin:1em 0;color:var(--ink-soft)}
.rd-page .redacted{background:currentColor;letter-spacing:0;user-select:none}
.rd-page figure{margin:1.2em 0;text-align:center}
.rd-page img{max-width:100%;height:auto}
.rd-page figcaption{font-size:.95rem;color:var(--ink-soft);font-style:italic}
.rd-page .endnotes{border-top:1px solid var(--line);margin-top:2em;padding-top:.6em;font-size:.98rem}
.rd-page .endnotes-h{font-weight:700}
.rd-page sup.wmark,.rd-page sub.wmark{font-size:.72em;line-height:0}
.rd-page s{text-decoration:line-through}
.rd-page [data-p].has-notes{background:linear-gradient(transparent 60%,var(--amber-soft) 60%)}
.rd-pager{display:flex;justify-content:space-between;gap:1rem;max-width:40rem;margin:0 auto;padding:0 1.5rem 1.5rem}
.rd-box{max-width:40rem;margin:0 auto 2rem;padding:0 1.5rem}
.rd-box h2{font-size:1.2rem}
.rd-c{border:1px solid var(--line);background:#fffdf8;border-radius:8px;padding:.6rem .9rem;margin:.6rem 0}
.rd-c q{display:block;font-style:italic;color:var(--ink-soft);margin-bottom:.3em}
.rd-c .who{font-size:.92rem;color:var(--ink-soft)}
.rd-form label{display:block;font-size:.95rem;margin:.5em 0 .2em}
.rd-form input,.rd-form textarea{width:100%;font:inherit;font-size:1rem;padding:.45rem .6rem;border:1px solid var(--line);border-radius:6px;background:#fffdf8;color:var(--ink)}
.rd-form button,.rd-float{font:inherit;font-size:1rem;background:var(--amber);color:#fff7ed;border:0;border-radius:999px;padding:.45rem 1.1rem;margin-top:.6rem;cursor:pointer}
.rd-form .quote{font-style:italic;color:var(--ink-soft);border-left:3px solid var(--amber);padding-left:.7rem;margin:.4rem 0}
.rd-hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
.rd-float{position:absolute;z-index:5;margin:0;box-shadow:0 2px 8px rgba(0,0,0,.18)}
.rd-msg{font-size:.98rem;color:var(--ink-soft)}
.rd-hint{font-size:.95rem;color:var(--ink-soft);font-style:italic}
@media (max-width:520px){.rd-page,.rd-head,.rd-box,.rd-pager{padding-left:1rem;padding-right:1rem}.rd-book{font-size:1.4rem}}
/* Full screen (BEUK:fullscreen): the button exists only once the script runs; without
   element full screen (iPhone Safari) it offers "Just the text" instead, which hides the
   page's surroundings (header details, comments, footer) and keeps the chapter. */
.rd-full{float:right;font:inherit;font-size:.9rem;background:transparent;color:var(--amber);border:1px solid var(--line);border-radius:999px;padding:.3rem .85rem;margin:0 0 .4rem .8rem;cursor:pointer}
[dir=rtl] .rd-full{float:left;margin:0 .8rem .4rem 0}
.rd-full[aria-pressed=true]{background:var(--amber-soft)}
.rd-full:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
.rd-full[hidden]{display:none}
/* BEUK:sharecontents — the way back to the book's Contents page (a link, on every page), or, in a book without one,
   the button that opens the chapter menu (it exists only once the script runs). */
.rd-contents,.rd-menu{float:right;font:inherit;font-size:.9rem;line-height:inherit;background:transparent;color:var(--amber);border:1px solid var(--line);border-radius:999px;padding:.3rem .85rem;margin:0 0 .4rem .8rem;cursor:pointer;text-decoration:none}
[dir=rtl] .rd-contents,[dir=rtl] .rd-menu{float:left;margin:0 .8rem .4rem 0}
.rd-contents[aria-current]{background:var(--amber-soft);color:var(--ink)}
.rd-contents:focus-visible,.rd-menu:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
.rd-menu[hidden]{display:none}
html:fullscreen{background:var(--paper,#fbf8f1);overflow-y:auto}
html.rd-imm .rd-kicker,html.rd-imm .rd-by,html.rd-imm .rd-box,html.rd-imm .site-foot{display:none}
html.rd-imm .rd-head{position:sticky;top:0;z-index:4;background:var(--paper,#fbf8f1);padding-top:max(.6rem,env(safe-area-inset-top))}
html.rd-imm .rd-book{font-size:1.15rem}
html.rd-imm .rd-pager{padding-bottom:max(1.5rem,env(safe-area-inset-bottom))}
`;

/* Named reading links: the watermark. Emitted only when the page has a
 * recipient, so the open page is byte-equal to what it was.
 *
 * The reader page has no dark theme (warmth.css and READER_CSS set the
 * paper colours unconditionally, with no prefers-color-scheme rule), so a
 * dark-mode browser still shows paper. The ink is the page's own --ink
 * with a faint light halo, so the stamp also shows if a browser force-darkens
 * the page (Chrome's auto dark mode, Samsung Internet). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `Shared with <name> \u00B7 <d Mon yyyy>`: the link's created_at in UTC. */
export function stampText(name: string, createdAtIso: string): string {
  const d = new Date(createdAtIso);
  if (Number.isNaN(d.getTime())) throw new Error('stampText: createdAt is not a date');
  return `Shared with ${name} \u00B7 ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Bidi format characters: ALM, LRM, RLM, LRE…RLO, LRI…PDI. */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** The name as it goes into the SVG stamp: its own bidi controls dropped
 *  (only there; the HTML line keeps the name exact inside <bdi>) and the
 *  rest between FSI and PDI, so an RLO can't reorder "Shared with" or the
 *  date and an RTL name can't pull the date's digits into its run. */
export function stampSvgName(name: string): string {
  return `\u2068${name.replace(BIDI_CONTROLS, '')}\u2069`;
}

/** A generous width estimate, in em, for one character of the stamp
 *  (Georgia-ish). Over-estimating only adds space; under-estimating would
 *  clip the text at the tile's edge. */
function stampEm(ch: string): number {
  if (/[\p{Cf}\p{Mn}]/u.test(ch)) return 0;
  if (/[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(ch)) return 1.05;
  if (/[MW@%]/.test(ch)) return 1;
  if (/[\p{Lu}\p{Nd}]/u.test(ch)) return 0.75;
  if (ch === ' ') return 0.35;
  return 0.58;
}
const emOf = (s: string) => [...s].reduce((n, ch) => n + stampEm(ch), 0);
const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;

/** The stamp tile: an SVG with the text rotated −30°, XML-escaped, then
 *  encodeURIComponent-encoded, so it is safe inside CSS url("…") (no `"`,
 *  `\`, `<` or newline can survive). One line at 15px when it fits a 360px
 *  phone; otherwise "Shared with" / the name / "· date" on three lines, the
 *  font shrinking to no less than 10px. The tile is at least 360×200 and
 *  grows to hold the whole text, so a long name is never clipped. The SVG's
 *  character content is always exactly `text`. */
export function stampDataUri(text: string): string {
  const fit = 320; // the widest a rotated stamp should be, to show whole on a phone
  const pre = 'Shared with ';
  const sep = text.lastIndexOf(` ${String.fromCharCode(0xb7)} `);
  let lines = [text];
  let font = 15;
  if (emOf(text) * font * COS30 > fit && text.startsWith(pre) && sep >= pre.length) {
    lines = [pre, text.slice(pre.length, sep + 1), text.slice(sep + 1)];
    const widest = Math.max(...lines.map(emOf));
    font = Math.max(10, Math.min(15, Math.floor(fit / (widest * COS30))));
  }
  const lh = Math.round(font * 1.35);
  const bw = Math.max(...lines.map(emOf)) * font; // the text block, unrotated
  const bh = lines.length * lh;
  const w = Math.max(360, Math.ceil(bw * COS30 + bh * SIN30 + 30));
  const h = Math.max(200, Math.ceil(bw * SIN30 + bh * COS30 + 30));
  const cx = w / 2;
  const cy = h / 2;
  const top = cy - ((lines.length - 1) * lh) / 2;
  const body =
    lines.length === 1
      ? esc(text)
      : lines.map((l, i) => `<tspan x="${cx}" y="${top + i * lh}">${esc(l)}</tspan>`).join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<text x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central" direction="ltr" ` +
    `transform="rotate(-30 ${cx} ${cy})" font-family="Georgia,'Times New Roman',serif" font-size="${font}" ` +
    `fill="#22333a" fill-opacity="0.11" stroke="#ffffff" stroke-opacity="0.12" stroke-width="0.5">` +
    `${body}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function namedCss(svgText: string): string {
  return `.rd-stamp{position:fixed;inset:0;pointer-events:none;z-index:0;background-image:url("${stampDataUri(svgText)}");background-repeat:repeat;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rd-head,.rd-page,.rd-pager,.rd-box,.site-foot{position:relative;z-index:1}
html.rd-imm .rd-kicker.rd-named{display:block}
.rd-kicker.rd-named{overflow-wrap:anywhere}
@media print{.rd-stamp{position:fixed;inset:0;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact}.rd-kicker.rd-named{display:block}}
`;
}

/* BEUK:booklook — the three places the comment helper differs on a page in the
 * book's look: a note marks every block that carries its pin (the engine may
 * split a paragraph), a block is found in either body, and a selection in the
 * look outside any pinned block still comments, by its quote alone (paragraph
 * null; the studio places a comment by its quote first). The plain page's
 * script is exactly what it was. */
const MARK_PLAIN = `var p=document.querySelector('.rd-page [data-p="'+c.paragraph+'"]'); if(p)p.classList.add('has-notes');`;
const MARK_LOOK = `document.querySelectorAll('.rd-booklook [data-p="'+c.paragraph+'"]').forEach(function(p){p.classList.add('has-notes');});`;
const FIND_PLAIN = `var blk=elx&&elx.closest?elx.closest('.rd-page [data-p]'):null;
    if(!blk){btn.style.display='none';return;}`;
const FIND_LOOK = `var blk=elx&&elx.closest?elx.closest('.rd-page [data-p], .rd-booklook [data-p]'):null;
    var inLook=!blk&&!!(elx&&elx.closest&&elx.closest('.rd-booklook'));
    if(!blk&&!inLook){btn.style.display='none';return;}`;
const PIN_PLAIN = `parseInt(blk.getAttribute('data-p'),10)`;
const PIN_LOOK = `blk?parseInt(blk.getAttribute('data-p'),10):null`;

/* The comment helper. It reads the share's path from the page, never
 * writes HTML from data (textContent only), and talks only to this
 * share's own comments endpoint. */
const readerJs = (look: boolean) => `
(function(){
  /* Full screen (BEUK:fullscreen): the Fullscreen API with the webkit one for Safari/iPad;
     where neither exists (iPhone Safari) the button says "Just the text" and only hides
     the page's surroundings. F toggles it (not while typing); Escape leaves it. */
  var b=document.getElementById('rdFull'); if(!b) return;
  var de=document.documentElement;
  var can=!!((de.requestFullscreen||de.webkitRequestFullscreen)&&(document.fullscreenEnabled||document.webkitFullscreenEnabled));
  function now(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
  function imm(){return de.classList.contains('rd-imm');}
  function sync(){
    var on=!!now()||imm(), native=can&&!imm();
    b.setAttribute('aria-pressed',on?'true':'false');
    b.textContent=b.getAttribute(on?(native?'data-exit':'data-fill-exit'):(can?'data-enter':'data-fill'));
    b.title=b.textContent+' (F)';
  }
  function setImm(on){de.classList.toggle('rd-imm',on); sync();}
  function toggle(){
    if(imm()){setImm(false);return;}
    if(now()){var x=document.exitFullscreen||document.webkitExitFullscreen; try{var r=x.call(document); if(r&&r.catch)r.catch(function(){});}catch(e){} return;}
    if(can){try{var q=(de.requestFullscreen||de.webkitRequestFullscreen).call(de); if(q&&q.catch)q.catch(function(){can=false;setImm(true);});return;}catch(e){can=false;}}
    setImm(true);
  }
  b.hidden=false; sync();
  b.addEventListener('click',toggle);
  document.addEventListener('fullscreenchange',sync); document.addEventListener('webkitfullscreenchange',sync);
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'&&imm()){e.preventDefault();setImm(false);return;}
    if((e.key!=='f'&&e.key!=='F')||e.ctrlKey||e.metaKey||e.altKey||e.repeat||e.isComposing) return;
    var t=e.target, tag=t&&t.tagName;
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable)) return;
    e.preventDefault(); toggle();
  });
})();
(function(){
  /* BEUK:sharecontents: a book with no Contents page. The Contents button opens the chapter menu and puts the
     reader on its current entry; the menu's own summary still opens it too. */
  var b=document.getElementById('rdContents'), nav=document.getElementById('rdNav'); if(!b||!nav) return;
  function sync(){b.setAttribute('aria-expanded',nav.open?'true':'false');}
  b.hidden=false; sync();
  nav.addEventListener('toggle',sync);
  b.addEventListener('click',function(){
    nav.open=!nav.open; sync();
    if(nav.open){var a=nav.querySelector('a[aria-current]')||nav.querySelector('a'); if(a) a.focus();}
  });
})();
(function(){
  var root=document.getElementById('rdRoot'); if(!root) return;
  var base=root.getAttribute('data-base'); var sec=root.getAttribute('data-section');
  var allow=root.getAttribute('data-allow')==='1';
  var list=document.getElementById('rdList'); var form=document.getElementById('rdForm');
  var qBox=document.getElementById('rdQuote'); var msg=document.getElementById('rdMsg');
  var anchor={p:null,quote:''};
  function el(tag,cls,text){var e=document.createElement(tag); if(cls)e.className=cls; if(text!=null)e.textContent=text; return e;}
  function render(items){
    list.textContent='';
    var mine=items.filter(function(c){return c.sectionId===sec;});
    document.querySelectorAll('[data-p].has-notes').forEach(function(n){n.classList.remove('has-notes');});
    if(!mine.length){list.appendChild(el('p','rd-hint',root.getAttribute('data-empty')));return;}
    mine.forEach(function(c){
      var d=el('div','rd-c');
      if(c.quote) d.appendChild(el('q',null,c.quote));
      d.appendChild(el('div',null,c.body));
      d.appendChild(el('div','who',(c.readerName||root.getAttribute('data-anon'))+' · '+new Date(c.createdAt).toLocaleDateString()));
      list.appendChild(d);
      if(c.paragraph!=null){${look ? MARK_LOOK : MARK_PLAIN}}
    });
  }
  function load(){fetch(base+'/comments',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():{comments:[]};}).then(function(j){render(j.comments||[]);}).catch(function(){});}
  load();
  if(!allow||!form) return;
  var btn=el('button','rd-float',root.getAttribute('data-cta')); btn.type='button'; btn.style.display='none'; document.body.appendChild(btn);
  function setAnchor(p,quote){anchor.p=p;anchor.quote=quote; qBox.textContent=quote; qBox.hidden=!quote;}
  document.addEventListener('selectionchange',function(){
    var s=window.getSelection(); if(!s||s.isCollapsed||!s.rangeCount){btn.style.display='none';return;}
    var node=s.anchorNode; var elx=node&&(node.nodeType===1?node:node.parentElement); ${look ? FIND_LOOK : FIND_PLAIN}
    var r=s.getRangeAt(0).getBoundingClientRect();
    btn.style.top=(window.scrollY+r.bottom+8)+'px'; btn.style.left=Math.max(8,window.scrollX+r.left)+'px'; btn.style.display='';
    btn.onclick=function(){setAnchor(${look ? PIN_LOOK : PIN_PLAIN},String(s.toString()).replace(/\\s+/g,' ').trim().slice(0,500)); btn.style.display='none'; form.scrollIntoView({behavior:'smooth'}); form.querySelector('textarea').focus();};
  });
  form.addEventListener('submit',function(e){
    e.preventDefault();
    var fd=new FormData(form);
    var payload={sectionId:sec,paragraph:anchor.p,quote:anchor.quote,body:String(fd.get('body')||''),readerName:String(fd.get('readerName')||''),website:String(fd.get('website')||'')};
    msg.textContent=root.getAttribute('data-sending');
    fetch(base+'/comments',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      .then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j};});})
      .then(function(x){
        if(!x.ok){msg.textContent=(x.j&&x.j.error)||root.getAttribute('data-failed');return;}
        msg.textContent=root.getAttribute('data-thanks'); form.querySelector('textarea').value=''; setAnchor(null,''); load();
      }).catch(function(){msg.textContent=root.getAttribute('data-failed');});
  });
})();
`;

function shell(opts: {
  nonce: string;
  title: string;
  /** <html lang>: the book's language on the reading page, the interface's on the others. */
  lang: string;
  /** The interface language, for the page's own words. */
  ui: string;
  /** dir="rtl" on <html> for a right-to-left interface language (the pages that are all interface). */
  dir?: 'ltr' | 'rtl';
  body: string;
  script?: boolean;
  /** Extra CSS after READER_CSS (named pages, look pages). */
  extraCss?: string;
  /** Extra lines in <head> after warmth.css (the look's stylesheets). */
  head?: string;
  /** The page wears the book's look (the comment helper's look variant). */
  look?: boolean;
}): string {
  return `<!doctype html>
<html lang="${esc(opts.lang)}"${opts.dir === 'rtl' ? ' dir="rtl"' : ''}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    <title>${esc(opts.title)}</title>
    <link rel="stylesheet" href="/help/warmth.css" />
${opts.head ?? ''}    <style nonce="${opts.nonce}">${READER_CSS}${opts.extraCss ?? ''}</style>
  </head>
  <body>
${opts.body}
    <footer class="site-foot"><p class="foot-note">${escText(t(opts.ui, 'reader.footNote'))}</p><p class="foot-links"><a href="/privacy" rel="noreferrer">${escText(t(opts.ui, 'site.link.privacy'))}</a> · <a href="/terms" rel="noreferrer">${escText(t(opts.ui, 'site.link.terms'))}</a></p></footer>
${opts.script ? `    <script nonce="${opts.nonce}">${readerJs(!!opts.look)}</script>\n` : ''}  </body>
</html>
`;
}

export interface ReaderPageInput {
  nonce: string;
  token: string;
  snapshot: Snapshot;
  /** The page asked for (?c=); null when the link names none: the share's start page (BEUK:sharecontents: its
   *  Contents page when it has one, else its first page). */
  chapter: number | null;
  allowComments: boolean;
  readerNameRequired: boolean;
  /** Set on a named reading link: the reader's name and the link's
   *  created_at (ISO). Absent on the open link. */
  recipient?: { name: string; createdAt: string };
  /** The interface language (pickLang); English when absent. */
  lang?: string;
  /** BEUK:booklook — the share's stored look, when it is ready: its sections
   *  are the chapters, set in the book's own markup and stylesheet. Absent,
   *  the page is exactly the plain reading copy. */
  look?: StoredLook;
}

/* BEUK:booklook — the look page's own rules. The main element stacks below
   the comment box, pager, header and footer, so nothing in the book (even a
   position:fixed element) can paint over the comment form: those come after
   main in the page and sit on a higher layer. */
const LOOK_PAGE_CSS = `.rd-lookpage{max-width:40rem;margin:0 auto;padding:1.2rem 1.5rem 2rem;position:relative;z-index:1}
.rd-booklook [data-p].has-notes{background:linear-gradient(transparent 60%,var(--amber-soft) 60%)}
.rd-box{position:relative;z-index:2}
.rd-head,.rd-pager,.site-foot{position:relative;z-index:2}
@media (max-width:520px){.rd-lookpage{padding-left:1rem;padding-right:1rem}}
/* BEUK:sharecontents — the Contents page's entries: a tap target about 44px high without moving a line of the
   book's own layout (the padding and the negative margin cancel), a focus ring, an underline under a mouse. */
.rd-booklook a.toc-link{display:inline-block;padding:.65rem 0;margin:-.65rem 0}
.rd-booklook a.toc-link:focus-visible{outline:2px solid var(--amber);outline-offset:2px;border-radius:2px}
@media (hover:hover){.rd-booklook a.toc-link:hover .toc-label{text-decoration:underline}}
`;

/* BEUK:booklook — a named link's watermark on a look page. The engine's
   stylesheet paints opaque blocks (.insert, .log-dark, a backdrop's
   picture), and the look sits on layer 1, so the stamp (layer 0 on the plain
   page, under .rd-page's transparent text) would vanish under them. Here it
   is lifted over the book: layer 2, before the header, pager, comment box
   and footer in the page, so those (layer 2, later) still paint over it. It
   keeps pointer-events:none and its own faint ink (namedCss). */
const LOOK_STAMP_CSS = `.rd-stamp{z-index:2}
`;

/** A shown section: the plain copy's (comments always on) or the look's. */
type ShownSection = { id: string; label: string; html: string; comments: boolean; contents?: boolean };

/** A look page's label when the stored one is empty: the engine's title page
 *  or copyright page with no title of its own. The stored look does not say
 *  which page it is, so the engine's own markup tells: its copyright page is
 *  a div.copyright (index.html, the copyright section's markup); any other
 *  untitled front page is the title page. */
function frontLabel(ui: string, s: ShownSection): string {
  if (s.comments || s.label.trim()) return s.label;
  if (s.contents) return t(ui, 'reader.look.contentsPage');
  return t(ui, /class="copyright"/.test(s.html) ? 'reader.look.copyrightPage' : 'reader.look.titlePage');
}

export function renderReaderPage(input: ReaderPageInput): string {
  const { snapshot, token, nonce } = input;
  const ui = input.lang ?? 'en';
  const base = `/read/${token}`;
  const look = input.look;
  const sections: ShownSection[] = look
    ? look.sections.map((s) => ({ ...s, label: frontLabel(ui, s) }))
    : snapshot.sections.map((s) => ({ id: s.id, label: s.label, html: s.html, comments: true }));
  /* BEUK:sharecontents (V, 2026-12-09) — the book's Contents page, when the look carries one: where a new reader
     starts, and where the header's Contents link leads back to from every page. */
  const contentsAt = look ? sections.findIndex((s) => s.contents === true) : -1;
  const asked = input.chapter ?? (contentsAt >= 0 ? contentsAt : 0);
  const n = Math.min(Math.max(0, asked), Math.max(0, sections.length - 1));
  const cur = sections[n];
  const nav = sections
    .map(
      (s, i) =>
        `<li><a href="${base}?c=${i}"${i === n ? ' aria-current="page"' : ''}>${esc(s.label)}</a></li>`,
    )
    .join('');
  const resolveImage = (id: string) => `${base}/img/${encodeURIComponent(id)}`;
  // A look body passes the sanitiser again here, with its look option: the second gate.
  const safe = cur
    ? sanitizeHtml(cur.html, look ? { look: true, resolveImage } : { resolveImage })
    : `<p>${escText(t(ui, 'reader.noChapters'))}</p>`;
  /* the Contents page's entries (#c-<index>, prepareLook) become links to those pages, after the sanitiser: it keeps
     only in-page fragments, and the share shows one page at a time */
  const html = cur?.contents
    ? safe.replace(/ href="#c-(\d+)"/g, (m, i: string) => (Number(i) < sections.length ? ` href="${base}?c=${Number(i)}"` : m))
    : safe;
  const contentsWord = escText(t(ui, 'reader.contents'));
  /* BEUK:poemshare — a copy of one section (a single poem) has one page: nothing to list, nothing to turn to */
  const single = snapshot.only !== undefined && sections.length === 1;
  const contentsLink = single
    ? ''
    : contentsAt >= 0
      ? `<a class="rd-contents" href="${base}?c=${contentsAt}"${n === contentsAt ? ' aria-current="page"' : ''}>${contentsWord}</a>`
      : `<button type="button" class="rd-menu" id="rdContents" hidden aria-controls="rdNav" aria-expanded="false">${contentsWord}</button>`;
  const commentsHere = input.allowComments && (cur?.comments ?? true);
  const prev = n > 0 ? `<a href="${base}?c=${n - 1}" rel="prev">← ${esc(sections[n - 1].label)}</a>` : '<span></span>';
  const next =
    n < sections.length - 1 ? `<a href="${base}?c=${n + 1}" rel="next">${esc(sections[n + 1].label)} →</a>` : '<span></span>';
  const nameReq = input.readerNameRequired ? ' required' : '';
  const who = input.recipient;
  // A named link: the name is fixed (the server forces reader_name anyway),
  // prefilled and read-only; readonly, not disabled, so the form still sends it.
  const nameFixed = who ? ` readonly value="${esc(who.name)}"` : '';
  const form = commentsHere
    ? `<form class="rd-form" id="rdForm" autocomplete="on">
        <p class="rd-hint">${escText(t(ui, 'reader.form.hint'))}</p>
        <p class="quote" id="rdQuote" hidden></p>
        <label for="rdName">${escText(t(ui, input.readerNameRequired || who ? 'reader.form.name' : 'reader.form.nameOptional'))}</label>
        <input id="rdName" name="readerName" maxlength="60"${nameReq}${nameFixed} />
        <label for="rdBody">${escText(t(ui, 'reader.form.comment'))}</label>
        <textarea id="rdBody" name="body" rows="4" maxlength="2000" required></textarea>
        <div class="rd-hp" aria-hidden="true"><label for="rdWebsite">${escText(t(ui, 'reader.form.honeypot'))}</label><input id="rdWebsite" name="website" tabindex="-1" autocomplete="off" /></div>
        <button type="submit">${escText(t(ui, 'reader.form.send'))}</button>
        <p class="rd-msg" id="rdMsg" role="status"></p>
      </form>`
    : input.allowComments
      ? `<p class="rd-hint">${escText(t(ui, 'reader.look.noComments'))}</p>`
      : `<p class="rd-hint">${escText(t(ui, 'reader.commentsOff'))}</p>`;
  const kicker = who
    ? `<p class="rd-kicker rd-named">${stampText(`<bdi>${esc(who.name)}</bdi>`, who.createdAt)}</p>`
    : `<p class="rd-kicker">${escText(t(ui, 'reader.kicker'))}</p>`;
  const stamp = who ? '\n    <div class="rd-stamp" aria-hidden="true"></div>' : '';
  const body = `${stamp}
    <header class="rd-head">
      ${contentsLink}
      <button type="button" class="rd-full" id="rdFull" hidden aria-pressed="false" aria-keyshortcuts="F" data-enter="${escAttr(t(ui, 'reader.full.enter'))}" data-exit="${escAttr(t(ui, 'reader.full.exit'))}" data-fill="${escAttr(t(ui, 'reader.full.fill'))}" data-fill-exit="${escAttr(t(ui, 'reader.full.fillExit'))}">${escText(t(ui, 'reader.full.enter'))}</button>
      ${kicker}
      <h1 class="rd-book">${barred(snapshot.title)}</h1>
      ${snapshot.subtitle ? `<p class="rd-by"><em>${barred(snapshot.subtitle)}</em></p>` : ''}
      ${snapshot.author ? `<p class="rd-by">${tText(ui, 'reader.by', { author: snapshot.author }, barred)}</p>` : ''}
      ${single ? '' : `<details class="rd-nav" id="rdNav"><summary>${escText(t(ui, 'reader.chapters', { count: sections.length, n: sections.length }))}</summary><ol>${nav}</ol></details>`}
    </header>
    <main class="${look ? 'rd-lookpage' : 'rd-page'}" id="rdRoot"${look ? ` dir="${look.dir === 'rtl' ? 'rtl' : 'ltr'}"` : ''} data-base="${esc(base)}" data-section="${esc(cur?.id ?? '')}" data-allow="${commentsHere ? '1' : '0'}"
      data-cta="${escAttr(t(ui, 'reader.js.cta'))}" data-empty="${escAttr(t(ui, 'reader.js.empty'))}" data-anon="${escAttr(t(ui, 'reader.js.anon'))}"
      data-sending="${escAttr(t(ui, 'reader.js.sending'))}" data-thanks="${escAttr(t(ui, 'reader.js.thanks'))}" data-failed="${escAttr(t(ui, 'reader.js.failed'))}">
${look ? `<div class="rd-booklook">${html}</div>` : html}
    </main>
    ${single ? '' : `<nav class="rd-pager">${prev}${next}</nav>`}
    <section class="rd-box" aria-label="${escAttr(t(ui, 'reader.commentsAria'))}">
      <h2>${escText(t(ui, 'reader.commentsHeading'))}</h2>
      <div id="rdList"><p class="rd-hint">${escText(t(ui, 'reader.noScript'))}</p></div>
      ${form}
    </section>`;
  return shell({
    nonce,
    title: t(ui, 'reader.title', { title: single ? cur!.label : redactPlain(snapshot.title) }),
    lang: snapshot.language,
    ui,
    body,
    script: true,
    extraCss:
      (who ? namedCss(stampText(stampSvgName(who.name), who.createdAt)) : '') +
        // BEUK:tracking — the spacing of a span of words the writer spaced, on a page that holds one (a look page: the book's CSS)
        (!look && html.includes('class="trk ') ? TRACK_READER_CSS : '') +
        // a poem's stanzas (render.ts), on a page that holds one: every other reading page is as it was
        (!look && html.includes('<p class="vs"') ? '.rd-page p.vs{text-indent:0;margin:0 0 1em}\n' : '') +
        (look ? LOOK_PAGE_CSS : '') +
        (look && who ? LOOK_STAMP_CSS : '') || undefined,
    // The look's stylesheets, all same origin (style-src and font-src 'self'): every font
    // stylesheet the studio links (STUDIO_FONT_CSS, in its order: the book faces, the non-Latin
    // scripts, the display faces its chapter headings use), then the book's own.
    head: look
      ? STUDIO_FONT_CSS.map((f) => `    <link rel="stylesheet" href="/assets/fonts/${esc(f)}" />\n`).join('') +
        `    <link rel="stylesheet" href="${esc(base)}/book.css" />\n`
      : undefined,
    look: !!look,
  });
}

/** The calm page for a link that has been revoked or has expired. */
export function renderGonePage(nonce: string, reason: 'revoked' | 'expired', lang = 'en'): string {
  const line = escText(t(lang, reason === 'expired' ? 'reader.gone.expired' : 'reader.gone.revoked'));
  return shell({
    nonce,
    title: t(lang, 'reader.gone.title'),
    lang,
    ui: lang,
    dir: langDir(lang),
    body: `
    <main class="page">
      <h1>${escText(t(lang, 'reader.gone.title'))}</h1>
      <p class="lede">${line}</p>
      <p>${escText(t(lang, 'reader.gone.body'))}</p>
      <p class="rd-hint">${t(lang, 'reader.gone.referenceHtml')}</p>
    </main>`,
  });
}

export function renderNotFoundPage(nonce: string, lang = 'en'): string {
  return shell({
    nonce,
    title: t(lang, 'reader.notFound.title'),
    lang,
    ui: lang,
    dir: langDir(lang),
    body: `
    <main class="page">
      <h1>${escText(t(lang, 'reader.notFound.heading'))}</h1>
      <p class="lede">${escText(t(lang, 'reader.notFound.lede'))}</p>
    </main>`,
  });
}
