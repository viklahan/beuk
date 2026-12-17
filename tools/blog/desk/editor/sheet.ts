/* The sheet (tools/blogeditor.spec, slice 2): the article in the centre as blog.css sets it, the post page's own
   markup (article.post, its head, the lead picture, div.post-body); the toolbar over the selected block; the "+"
   insert points between blocks; the "Add a block" palette; and the picture dialog. */
import { NodeSelection } from 'prosemirror-state';
import {
  around, closingIndex, current, deleteBlock, insertBlock, isSources, kindsHere, LIST_KINDS, listKind, moveBlock, PALETTE, placed, sections,
  setList, setTextKind, TEXT_KINDS, textBlock, whyNot, type Entry, type ListKind, type TextKind,
} from './blocks.js';
import { flatten } from './convert.js';
import { fontStyle, getFront } from './front.js';
import { active, BOLD, CODE, ITALIC, linkRange, setLink, SUP, toggleOf } from './marks.js';
import { blockName } from './panels.js';
import { schema } from './schema.js';
import { addSourcesSection, citeSource, readSources } from './sources.js';
import { closePopover, h, oneLine, popover, tool, type Ctx } from './ui.js';

const N = schema.nodes;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** src/blog/render.ts longDate: "7 December 2026". */
const longDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? '?'} ${m[1]}` : iso;
};

export class Sheet {
  /** The editor mounts here: the post page's div.post-body. */
  readonly body = h('div', { class: 'post-body' });
  private post = h('article', { class: 'post' });
  private kick = h('p', { class: 'post-kick' });
  private title = h('h1', { contenteditable: 'plaintext-only', 'data-empty': 'Title', spellcheck: 'true' });
  private stand = h('p', { class: 'post-stand', contenteditable: 'plaintext-only', 'data-empty': 'Standfirst: the sentence or two under the title', spellcheck: 'true' });
  private meta = h('p', { class: 'post-meta' });
  private lead = h('figure', { class: 'post-pic' });
  private bar = h('div', { class: 'ed-toolbar', role: 'toolbar', 'aria-label': 'The block' });
  private inserts = h('div', { class: 'ed-inserts' });
  private barKey = '';
  private focused = false;
  private ctx!: Ctx;
  private leadStamp = String(Date.now());

  constructor(private root: HTMLElement) {
    this.post.append(h('header', { class: 'post-head' }, this.kick, this.title, this.stand, this.meta), this.lead, this.body);
    root.append(this.post, this.bar, this.inserts);
    for (const [el, key] of [[this.title, 'title'], [this.stand, 'standfirst']] as const) {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') e.preventDefault(); // a front value is one line
      });
      el.addEventListener('input', () => this.ctx.setFront(key, oneLine(el.textContent ?? '')));
    }
    // pictures change the blocks' heights as they load; the window changes the sheet's width
    root.addEventListener('load', () => this.layout(), true);
    window.addEventListener('resize', () => this.layout());
    root.addEventListener('scroll', () => this.place());
    // the toolbar is there while the writer is in the article (or in the toolbar itself), so it covers nothing otherwise
    const inside = (el: EventTarget | null) => el instanceof globalThis.Node && (this.body.contains(el) || this.bar.contains(el));
    root.addEventListener('focusin', () => this.showBar());
    root.addEventListener('focusout', (e) => {
      if (!inside(e.relatedTarget) && !document.querySelector('.ed-pop')) {
        this.focused = false;
        this.bar.hidden = true;
      }
    });
  }

  attach(ctx: Ctx): void {
    this.ctx = ctx;
  }

  private showBar(): void {
    if (!this.body.contains(document.activeElement) && !this.bar.contains(document.activeElement)) return;
    this.focused = true;
    this.barKey = '';
    this.drawBar();
  }

  /** The head and the lead picture, from the front matter (not under the writer's cursor). */
  drawHead(): void {
    const f = this.ctx.front();
    const get = (k: string) => getFront(f, k);
    if (document.activeElement !== this.title) this.title.textContent = get('title');
    if (document.activeElement !== this.stand) this.stand.textContent = get('standfirst');
    this.post.style.cssText = fontStyle(get('bodyFont'), get('headingFont')); // the article's own faces, as the blog sets them
    this.kick.textContent = get('category') || 'Category';
    this.kick.classList.toggle('ed-empty', !get('category'));
    this.meta.textContent = `The Beuk Blog · ${get('category') || '…'} · ${get('date') ? longDate(get('date')) : '…'} · ${get('readMinutes') || '…'} min read`;
    const width = get('thumbnailWidth');
    const height = get('thumbnailHeight');
    this.lead.className = `post-pic${Number(height) > Number(width) ? ' tall' : ''}`;
    this.lead.replaceChildren(width
      ? h('img', { src: `${this.ctx.url(get('thumbnail') || 'thumb.jpg')}?v=${this.leadStamp}`, width, height, alt: get('thumbnailAlt') })
      : h('div', { class: 'ed-nolead' }, 'No lead picture yet: choose one under Article, on the right.'),
    ...(get('thumbnailCaption') ? [h('figcaption', {}, get('thumbnailCaption'))] : []));
  }

  leadChanged(): void {
    this.leadStamp = String(Date.now());
    this.drawHead();
  }

  /** After every change: the toolbar's contents and place, and the insert points. */
  update(): void {
    this.drawBar();
    this.layout();
  }

  // ---------------------------------------------------------------- the toolbar

  private drawBar(): void {
    const s = this.ctx.view.state;
    const b = current(s);
    const t = textBlock(s);
    const list = around(s, N.list);
    const inline = s.selection.$from.parent.inlineContent;
    const key = JSON.stringify([b?.pos, b?.node.type.name, b?.node.attrs.cls, b?.node.attrs.level, t?.kind, list?.node.attrs, inline,
      [BOLD, ITALIC, CODE, SUP].map((m) => active(s, m)), !!linkRange(s), s.selection.empty]);
    if (key === this.barKey) return this.place();
    this.barKey = key;
    if (!b || !this.focused) {
      this.bar.hidden = true;
      return;
    }
    this.bar.hidden = false;
    const run = (tr: Parameters<Ctx['run']>[0]) => {
      this.ctx.run(tr);
      this.ctx.view.focus();
    };
    const mark = (words: string, label: string, types: typeof BOLD, extra: Record<string, unknown> = {}) =>
      tool(words, { 'aria-label': label, title: label, 'aria-pressed': String(active(s, types)), disabled: !inline, ...extra }, () => {
        toggleOf(types)(this.ctx.view.state, this.ctx.view.dispatch);
        this.ctx.view.focus();
      });

    let type: HTMLElement;
    if (t) {
      const kinds = kindsHere(s);
      type = h('select', { 'aria-label': 'Block type', onchange: (e: Event) => run(setTextKind(this.ctx.view.state, (e.target as HTMLSelectElement).value as TextKind)) },
        ...TEXT_KINDS.filter(([k]) => kinds.includes(k)).map(([k, label]) => h('option', { value: k, selected: k === t.kind }, label)));
    } else if (list) {
      type = h('select', { 'aria-label': 'Block type', onchange: (e: Event) => run(setList(this.ctx.view.state, (e.target as HTMLSelectElement).value as ListKind, list.node.attrs.start as number | null)) },
        ...LIST_KINDS.map(([k, label]) => h('option', { value: k, selected: k === listKind(list.node) }, label)));
    } else {
      type = h('span', { class: 'ed-type' }, blockName(b.node));
    }
    const link = tool('Link', { 'aria-label': 'Link', title: 'Link', 'aria-pressed': String(!!linkRange(s)), disabled: !inline, 'data-pops': '' }, () => this.linkPop(link));
    const cite = tool('Cite', { 'aria-label': 'Cite a source', title: 'Cite a source', disabled: !inline, 'data-pops': '' }, () => this.citePop(cite));
    this.bar.replaceChildren(type,
      h('span', { class: 'ed-sep' }),
      mark('B', 'Bold', BOLD, { class: 'ed-btn b' }), mark('I', 'Italic', ITALIC, { class: 'ed-btn i' }), link,
      mark('</>', 'Inline code', CODE, { class: 'ed-btn code' }), mark('x²', 'Superscript', SUP), cite,
      h('span', { class: 'ed-sep' }),
      tool('↑', { 'aria-label': 'Move the block up', title: 'Move the block up', disabled: isSources(b.node) }, () => run(moveBlock(this.ctx.view.state, -1))),
      tool('↓', { 'aria-label': 'Move the block down', title: 'Move the block down', disabled: isSources(b.node) }, () => run(moveBlock(this.ctx.view.state, 1))),
      tool('Delete', { 'aria-label': 'Delete the block', title: 'Delete the block', class: 'ed-btn danger', disabled: isSources(b.node) }, () => run(deleteBlock(this.ctx.view.state))));
    this.place();
  }

  /** The toolbar just above the block the cursor is in. */
  private place(): void {
    const b = current(this.ctx.view.state);
    const dom = b && (this.ctx.view.nodeDOM(b.pos) as HTMLElement | null);
    if (!dom || this.bar.hidden || !dom.getBoundingClientRect) return;
    const box = this.root.getBoundingClientRect();
    const r = dom.getBoundingClientRect();
    const body = this.body.getBoundingClientRect();
    this.bar.style.top = `${Math.max(0, r.top - box.top + this.root.scrollTop - this.bar.offsetHeight - 8)}px`;
    this.bar.style.left = `${body.left - box.left}px`;
  }

  private linkPop(anchor: HTMLElement): void {
    const s = this.ctx.view.state;
    const input = h('input', { type: 'url', value: linkRange(s)?.href ?? '', placeholder: 'https://… or /blog/…', 'aria-label': 'The link' });
    const set = (href: string) => {
      if (this.ctx.run(setLink(this.ctx.view.state, href))) closePopover();
      this.ctx.view.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        set(input.value);
      }
    });
    popover(anchor, h('div', { class: 'ed-linkpop' }, h('p', { class: 'ed-pop-title' }, 'Link'), input,
      h('div', { class: 'ed-row' }, tool('Set the link', {}, () => set(input.value)), linkRange(s) ? tool('Take the link away', { class: 'ed-btn link' }, () => set('')) : null)));
  }

  private citePop(anchor: HTMLElement): void {
    const lines = readSources(this.ctx.view.state.doc);
    popover(anchor, h('div', { class: 'ed-citepop' }, h('p', { class: 'ed-pop-title' }, 'Cite a source'),
      lines.length
        ? h('ol', { class: 'ed-citelist' }, ...lines.map((l) => h('li', {}, tool(`${l.n}. ${l.title || 'A source with no title yet'}`, { class: 'ed-btn pick' }, () => {
          if (this.ctx.run(citeSource(this.ctx.view.state, l.n))) closePopover();
          this.ctx.view.focus();
        }))))
        : h('p', { class: 'ed-hint' }, 'The article has no sources yet: add them under Sources, on the right.')));
  }

  // ---------------------------------------------------------------- "+" between blocks

  private layoutQueued = false;
  layout(): void {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => {
      this.layoutQueued = false;
      this.drawInserts();
      this.place();
    });
  }

  private drawInserts(): void {
    const view = this.ctx.view;
    const box = this.root.getBoundingClientRect();
    const body = this.body.getBoundingClientRect();
    const blocks = placed(view.state.doc).filter((b) => !isSources(b.node));
    const tops: number[] = [];
    for (const b of blocks) {
      const dom = view.nodeDOM(b.pos) as HTMLElement | null;
      if (dom?.getBoundingClientRect) tops.push(dom.getBoundingClientRect().top);
    }
    const last = blocks.length ? (view.nodeDOM(blocks[blocks.length - 1].pos) as HTMLElement | null) : null;
    const end = last?.getBoundingClientRect ? last.getBoundingClientRect().bottom : body.top;
    const ys = [...tops, end + 6];
    this.inserts.replaceChildren(...ys.map((y, i) => tool('+', {
      class: 'ed-plus', 'data-pops': '', 'aria-label': i < blocks.length ? `Add a block before block ${i + 1}` : 'Add a block at the end',
      title: 'Add a block here', style: `top:${y - box.top + this.root.scrollTop - 13}px;left:${body.left - box.left - 34}px`,
    }, () => {
      const btn = this.inserts.children[i] as HTMLElement;
      this.palette(i, btn);
    })));
  }

  // ---------------------------------------------------------------- the palette

  palette(index: number, anchor: HTMLElement): void {
    const s = this.ctx.view.state;
    const groups = [...new Set(PALETTE.map((e) => e.group))];
    const choose = (e: Entry) => {
      closePopover();
      const now = this.ctx.view.state;
      if (e.special === 'picture') return this.picture(index);
      if (e.special === 'sources') this.ctx.run(addSourcesSection(now));
      else this.ctx.run(insertBlock(now, index, e.make!()));
      this.ctx.view.focus();
    };
    popover(anchor, h('div', { class: 'ed-palette' }, h('p', { class: 'ed-pop-title' }, 'Add a block'),
      ...groups.map((g) => h('div', { class: 'ed-pal-group' }, h('h3', {}, g), h('div', { class: 'ed-pal-items' },
        ...PALETTE.filter((e) => e.group === g).map((e) => {
          const why = whyNot(e, s, index);
          return h('button', { type: 'button', class: 'ed-pal', disabled: !!why, onclick: () => choose(e) }, e.name, why ? h('span', { class: 'ed-why' }, why) : null);
        }))))));
  }

  // ---------------------------------------------------------------- pictures

  /** A picture: chosen (or dropped), made by the importer's write_pictures, then its alt text, caption and place. */
  picture(index: number, file?: File): void {
    if (!file) {
      const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
      input.addEventListener('change', () => {
        input.remove();
        if (input.files?.[0]) this.picture(index, input.files[0]);
      });
      document.body.append(input);
      input.click();
      return;
    }
    this.ctx.say('Making the picture: at most 1600 px on its long side, and its 640 px copy…', 'busy');
    void this.ctx.upload(file, false).then((made) => {
      if (typeof made === 'string') return this.ctx.say(made, 'problem');
      this.ctx.say(`${made.file} is made, ${made.width} × ${made.height} px. Now its alt text, caption and place.`, 'ok');
      this.pictureDialog(index, made);
    });
  }

  private pictureDialog(index: number, made: { file: string; width: number; height: number }): void {
    const s = this.ctx.view.state;
    const entry = PALETTE.find((e) => e.special === 'picture')!;
    const hereWhy = whyNot(entry, s, index);
    const flat = flatten(s.doc);
    const closing = closingIndex(flat);
    // a headed section before the closing one: the opening has no heading, and the blog's test needs one above a picture
    // On a page that placed its own pictures, one closes each section, right above its break: a section that has its
    // closing picture already takes no second (the first would no longer close it).
    const closed = (x: { end: number }) => flat[flat[x.end - 1]?.type === N.hr ? x.end - 2 : x.end - 1]?.type === N.picture;
    const secs = sections(s.doc).filter((x) => x.start >= 0 && !x.closing && (closing < 0 || x.start < closing) && !(this.ctx.pagePlaced && closed(x)));
    const alt = h('textarea', { rows: '3', required: true });
    const caption = h('input', { type: 'text' });
    const illustration = h('input', { type: 'checkbox', onchange: () => {
      alt.disabled = illustration.checked;
      caption.disabled = illustration.checked;
    } });
    const here = h('input', { type: 'radio', name: 'ed-where', value: 'here', checked: !hereWhy, disabled: !!hereWhy });
    const inSection = h('input', { type: 'radio', name: 'ed-where', value: 'section', checked: !!hereWhy && secs.length > 0, disabled: !secs.length });
    const which = h('select', { disabled: !secs.length, onfocus: () => (inSection.checked = true) }, ...secs.map((x, k) => h('option', { value: String(k) }, x.title || 'A section with no heading yet')));
    const problem = h('p', { class: 'ed-problem', role: 'alert' });
    const dialog = h('dialog', { class: 'ed-dialog', 'aria-label': 'The picture' });
    const done = () => {
      dialog.close();
      dialog.remove();
      this.ctx.view.focus();
    };
    const put = () => {
      if (!illustration.checked && !alt.value.trim()) {
        problem.textContent = 'Write the alt text, or tick “An illustration”.';
        return;
      }
      if (!here.checked && !inSection.checked) {
        problem.textContent = this.ctx.pagePlaced
          ? 'Each section of this page already ends with its picture: a second one there would stand between it and the break. Cancel, or choose another place in the article and add the picture there (its files stay in the draft’s folder).'
          : 'There is no section to put it in yet. Add a section with a heading, then add the picture again (its files stay in the draft’s folder).';
        return;
      }
      let at = index;
      if (inSection.checked) {
        const sec = secs[Number(which.value)];
        const now = flatten(this.ctx.view.state.doc);
        if (this.ctx.pagePlaced) {
          // the place rule l asks of a page that placed its own pictures: closing the section, right above its break
          at = now[sec.end - 1]?.type === N.hr ? sec.end - 1 : sec.end;
        } else {
          // after the section's first paragraph: the place rule l asks for (after words, never after a label)
          const first = now.findIndex((n, i) => i > sec.start && i < sec.end && n.type === N.paragraph && n.attrs.cls !== 'label');
          at = first >= 0 ? first + 1 : sec.start + 1;
        }
      }
      const cap = oneLine(caption.value);
      const node = N.picture.create({
        src: made.file, width: String(made.width), height: String(made.height),
        alt: illustration.checked ? '' : oneLine(alt.value), caption: illustration.checked || !cap ? null : [cap],
      });
      const tr = insertBlock(this.ctx.view.state, at, node);
      const pos = placed(tr.doc).find((b) => b.node === node)?.pos;
      if (pos !== undefined) tr.setSelection(NodeSelection.create(tr.doc, pos));
      this.ctx.run(tr);
      done();
    };
    dialog.append(
      h('h2', {}, 'The picture'),
      h('img', { class: 'ed-dialog-pic', src: this.ctx.url(made.file.replace(/\.jpg$/, '-640.jpg')), alt: '' }),
      h('p', { class: 'ed-hint' }, `${made.file}, ${made.width} × ${made.height} px, and its 640 px copy, in the draft’s folder.`),
      h('label', { class: 'ed-field' }, h('span', { class: 'ed-label' }, 'Alt text'), alt, h('span', { class: 'ed-hint' }, 'What the picture shows, for a reader who cannot see it.')),
      h('label', { class: 'ed-check' }, illustration, 'An illustration: leave the alt text empty, and no caption'),
      h('label', { class: 'ed-field' }, h('span', { class: 'ed-label' }, 'Caption'), caption),
      h('fieldset', { class: 'ed-where' }, h('legend', {}, 'Where it goes'),
        h('label', { class: 'ed-check' }, here, hereWhy ? `Here: ${hereWhy}` : 'Here, where you chose'),
        h('label', { class: 'ed-check' }, inSection, this.ctx.pagePlaced ? 'At the end of' : 'After the first paragraph of', which)),
      problem,
      h('div', { class: 'ed-row' }, h('button', { type: 'button', class: 'btn', onclick: put }, 'Put the picture in'),
        h('button', { type: 'button', class: 'btn quiet', onclick: () => {
          this.ctx.say(`The picture was not put in. Its files, ${made.file} and its 640 px copy, stay in the draft’s folder, unused.`, 'ok');
          done();
        } }, 'Cancel')));
    // Escape closes the dialog as Cancel does
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      (dialog.querySelector('.btn.quiet') as HTMLButtonElement).click();
    });
    document.body.append(dialog);
    dialog.showModal();
    alt.focus();
  }
}
