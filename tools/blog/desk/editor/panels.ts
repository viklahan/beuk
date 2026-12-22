/* The editor's side panels (tools/blogeditor.spec, slice 2): on the left, the sections, one per h2, reorderable, with
   "Add a section"; on the right, the inspector: the selected block's settings, the article's front matter, the
   sources, and the rule checks. A panel draws itself again only when what it shows has changed, and never while the
   writer is typing in it. */
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import type { Node } from '../article.js';
import {
  addSection, addToBox, around, current, kindsHere, LIST_KINDS, listKind, moveSection, pairPictures, placed, sections, selectionAt, setList,
  setTextKind, splitPair, tableAct, TEXT_KINDS, textBlock, toggleCite, type ListKind, type Section, type TableAct, type TextKind,
} from './blocks.js';
import { FONT_GROUPS, getFront, POST_FONTS } from './front.js';
import { schema } from './schema.js';
import { addSource, addSourcesSection, citations, moveSource, readSources, removeSource, setSource, sourcesAt } from './sources.js';
import { h, oneLine, tool, type Ctx, type Kid } from './ui.js';

const N = schema.nodes;

class Panel {
  private shown = '\0';
  private waiting = false;
  constructor(readonly el: HTMLElement, private key: () => string, private draw: () => Kid[]) {
    el.addEventListener('focusout', () => setTimeout(() => {
      if (this.waiting) this.refresh();
    }, 0));
  }
  refresh(): void {
    const key = this.key();
    if (key === this.shown && !this.waiting) return;
    if (this.el.contains(document.activeElement)) {
      this.waiting = key !== this.shown;
      return;
    }
    this.waiting = false;
    this.shown = key;
    this.el.replaceChildren(...this.draw().filter((k): k is globalThis.Node | string => !!k));
  }
}

const field = (label: string, input: HTMLElement, hint?: Kid) => h('label', { class: 'ed-field' }, h('span', { class: 'ed-label' }, label), input, hint ? h('span', { class: 'ed-hint' }, hint) : null);
const NAMES: Record<string, string> = {
  paragraph: 'Paragraph', heading: 'Heading', pull: 'Pull quote', quote: 'Quote', quote_paras: 'Quote', excerpt: 'Excerpt', featured: 'Featured quote', list: 'List',
  example: 'Example box', table: 'Table', picture: 'Picture', hr: 'Section break', sources: 'Sources', locked: 'Kept as written',
  code_block: 'Code block', picture_pair: 'Picture pair',
};
export function blockName(n: PMNode): string {
  if (n.type === N.paragraph) return TEXT_KINDS.find(([k]) => k === (n.attrs.cls || 'paragraph'))![1];
  if (n.type === N.heading) return n.attrs.level === 2 ? 'Heading' : 'Sub-heading';
  if (n.type === N.list) return LIST_KINDS.find(([k]) => k === listKind(n))![1];
  return NAMES[n.type.name] ?? n.type.name;
}
const plainCaption = (c: Node[] | null) => (c ?? []).map((x) => (typeof x === 'string' ? x : '')).join('');
export const words = (doc: PMNode) => doc.textBetween(0, doc.content.size, ' ', ' ').split(/\s+/).filter(Boolean).length;

export class Panels {
  private sectionsPanel: Panel;
  private block: Panel;
  private article: Panel;
  private sources: Panel;
  private checks: Panel;
  private wordsEl = h('span');
  private leadStamp = String(Date.now());

  constructor(private ctx: Ctx, left: HTMLElement, right: HTMLElement) {
    const group = (title: string, id: string) => {
      const body = h('div', { class: 'ed-panel', id: `ed-${id}` });
      right.append(h('details', { class: 'ed-group', open: true }, h('summary', {}, h('h2', {}, title)), body));
      return body;
    };
    // the sections sit in a card, as the inspector's groups and the drop form's parts do
    const secsBox = h('div', { class: 'ed-group ed-secs-box' });
    left.append(secsBox);
    this.sectionsPanel = new Panel(secsBox, () => this.sectionsKey(), () => this.drawSections());
    this.block = new Panel(group('Block', 'block'), () => this.blockKey(), () => this.drawBlock());
    this.article = new Panel(group('Article', 'article'), () => JSON.stringify([ctx.front(), this.leadStamp]), () => this.drawArticle());
    this.sources = new Panel(group('Sources', 'sources'), () => JSON.stringify([readSources(this.state.doc), [...citations(this.state.doc)]]), () => this.drawSources());
    this.checks = new Panel(group('Checks', 'checks'), () => JSON.stringify(ctx.checks()), () => this.drawChecks());
  }

  private get state(): EditorState {
    return this.ctx.view.state;
  }

  refresh(): void {
    for (const p of [this.sectionsPanel, this.block, this.article, this.sources, this.checks]) p.refresh();
    this.wordsEl.textContent = `The article has ${words(this.state.doc).toLocaleString('en-GB')} words.`;
  }

  /** The lead picture was replaced: its file name stays thumb.jpg, so the panel asks for it afresh (ctx.leadChanged). */
  leadChanged(): void {
    this.leadStamp = String(Date.now());
    this.refresh();
  }

  // ---------------------------------------------------------------- sections

  private sectionNow(): number {
    const b = current(this.state);
    const all = sections(this.state.doc);
    if (!b) return -1;
    return all.findIndex((s) => (s.start < 0 ? 0 : s.start) <= b.index && b.index < s.end);
  }
  private sectionsKey(): string {
    return JSON.stringify([sections(this.state.doc).map((s) => [s.start, s.title, s.closing]), this.sectionNow()]);
  }
  private go(s: Section): void {
    const b = placed(this.state.doc)[Math.max(0, s.start)];
    if (!b) return;
    this.ctx.view.dispatch(this.state.tr.setSelection(selectionAt(this.state.doc, b.pos)).scrollIntoView());
    this.ctx.view.focus();
  }
  private drawSections(): Kid[] {
    const all = sections(this.state.doc);
    const headed = all.filter((s) => s.start >= 0);
    const now = this.sectionNow();
    const run = (tr: Parameters<Ctx['run']>[0]) => {
      this.ctx.run(tr);
      this.ctx.view.focus();
    };
    return [
      h('h2', { class: 'ed-h' }, 'Sections'),
      h('ol', { class: 'ed-secs' }, ...all.map((s, k) => h('li', { class: k === now ? 'now' : '' },
        h('button', { type: 'button', class: 'ed-sec-go', 'aria-current': k === now ? 'true' : undefined, onclick: () => this.go(s) },
          s.title || (s.start < 0 ? 'Opening' : 'A section with no heading yet')),
        s.closing ? h('span', { class: 'ed-tag' }, 'Closing card') : null,
        s.start >= 0 ? h('span', { class: 'ed-sec-tools' },
          tool('↑', { title: 'Move the section up', 'aria-label': `Move “${s.title}” up`, disabled: s === headed[0] }, () => run(moveSection(this.state, s.start, -1))),
          tool('↓', { title: 'Move the section down', 'aria-label': `Move “${s.title}” down`, disabled: s === headed[headed.length - 1] }, () => run(moveSection(this.state, s.start, 1))),
          s.closing ? null : tool('Make this the closing section', { class: 'ed-btn link' }, () => run(moveSection(this.state, s.start, 'closing')))) : null))),
      tool('Add a section', { class: 'ed-btn wide' }, () => run(addSection(this.state))),
      h('p', { class: 'ed-hint' }, 'The last section is the closing card. A new section goes in before it.'),
    ];
  }

  // ---------------------------------------------------------------- the block

  private blockKey(): string {
    const b = current(this.state);
    const sel = this.state.selection;
    const note = sel instanceof NodeSelection && sel.node.type === N.note ? sel.from : -1;
    return JSON.stringify([b?.pos, b?.node.type.name, b && b.node.type !== N.sources ? b.node.toJSON() : null, textBlock(this.state)?.kind, note,
      around(this.state, N.list)?.node.attrs, around(this.state, N.table_cell)?.pos]);
  }
  private drawBlock(): Kid[] {
    const s = this.state;
    const b = current(s);
    if (!b) return [h('p', { class: 'ed-hint' }, 'Put the cursor in a block to see its settings.')];
    const n = b.node;
    const run = (tr: Parameters<Ctx['run']>[0]) => {
      this.ctx.run(tr);
      this.ctx.view.focus();
    };
    const out: Kid[] = [h('p', { class: 'ed-blockname' }, blockName(n))];

    const sel = s.selection;
    if (sel instanceof NodeSelection && sel.node.type === N.note) {
      const ids = (sel.node.attrs.ids as number[]).join(', ');
      out.push(h('p', {}, `A note mark: it points at source ${ids}.`), tool('Take the mark out', {}, () => run(s.tr.deleteSelection())));
    }
    const t = textBlock(s);
    if (t) {
      const kinds = kindsHere(s);
      out.push(h('fieldset', { class: 'ed-kinds' }, h('legend', {}, 'Kind'), ...TEXT_KINDS.filter(([k]) => kinds.includes(k)).map(([k, label]) =>
        h('label', {}, h('input', { type: 'radio', name: 'ed-kind', value: k, checked: t.kind === k, onchange: () => run(setTextKind(this.state, k as TextKind)) }), label))));
      if (!kinds.includes('lede')) out.push(h('p', { class: 'ed-hint' }, 'A lede opens the article: only its first paragraph can be one.'));
    }
    const list = around(s, N.list);
    if (list) {
      const kind = listKind(list.node);
      const start = h('input', { type: 'number', min: '1', max: '9999', value: list.node.attrs.start ?? '', placeholder: '1', class: 'ed-num',
        onchange: (e: Event) => run(setList(this.state, kind, (e.target as HTMLInputElement).value ? Number((e.target as HTMLInputElement).value) : null)) });
      out.push(field('List', h('select', { onchange: (e: Event) => run(setList(this.state, (e.target as HTMLSelectElement).value as ListKind, list.node.attrs.start as number | null)) },
        ...LIST_KINDS.map(([k, label]) => h('option', { value: k, selected: k === kind }, label)))));
      if (list.node.attrs.ordered) out.push(field('Starts at', start, 'Empty starts at 1.'));
      out.push(h('p', { class: 'ed-hint' }, 'Enter makes the next item; Enter on an empty last item leaves the list.'));
    }
    if (n.type === N.pull || n.type === N.quote || n.type === N.featured) {
      const cited = n.lastChild?.type === N.quote_cite;
      out.push(tool(cited ? 'Take the cite away' : 'Add a cite', {}, () => run(toggleCite(this.state))));
    }
    if (n.type === N.quote_paras || n.type === N.excerpt) out.push(h('p', { class: 'ed-hint' }, 'Enter at the end of a paragraph starts the next one in the quote.'));
    if (n.type === N.table) {
      const acts: [TableAct, string][] = [['row', 'Add a row below'], ['remove-row', 'Remove the row'], ['column', 'Add a column after'],
        ['remove-column', 'Remove the column'], ['group', 'Add a group row above'], ['caption', n.firstChild?.type === N.table_caption ? 'Take the caption away' : 'Add a caption']];
      out.push(h('div', { class: 'ed-row' }, ...acts.map(([a, words]) => tool(words, {}, () => run(tableAct(this.state, a))))));
      out.push(h('p', { class: 'ed-hint' }, 'Rows and columns change where the cursor is.'));
    }
    if (n.type === N.example) {
      out.push(h('div', { class: 'ed-row' }, tool('Add a paragraph', {}, () => run(addToBox(this.state, 'paragraph'))),
        tool('Add a label', {}, () => run(addToBox(this.state, 'label'))), tool('Add a list', {}, () => run(addToBox(this.state, 'list')))));
    }
    if (n.type === N.picture) out.push(...this.pictureFields(b.pos, n));
    if (n.type === N.picture_pair) out.push(...this.pairFields(b.pos, n));
    if (n.type === N.code_block) out.push(h('p', { class: 'ed-hint' }, 'Type or paste the code as it is: Enter starts a new line, spaces are kept, and nothing in it is made bold or a link. A long line scrolls on the page.'));
    if (n.type === N.hr) out.push(h('p', { class: 'ed-hint' }, 'The blog’s mark, between two parts of a section.'));
    if (n.type === N.sources) out.push(h('p', { class: 'ed-hint' }, 'Readers get the sources as this one line, which opens the list. Change them under Sources.'));
    if (n.type === N.locked) {
      out.push(h('p', {}, n.attrs.why as string),
        h('p', { class: 'ed-hint' }, 'The desk keeps this block exactly as it is written in post.html. It can be moved or deleted; it is never rewritten.'));
    }
    out.push(tool('Add a block after this one', { class: 'ed-btn wide', 'data-pops': '' }, () => this.ctx.palette(b.index + 1, document.getElementById('ed-block')!)));
    out.push(h('p', { class: 'ed-hint' }, 'To add a picture, drag it onto the page or paste it: it goes in after the block it lands on, or the block the cursor is in.'));
    return out;
  }

  private pictureFields(pos: number, n: PMNode): Kid[] {
    // the node as it is now: the panel is not drawn again while the writer types in it
    const set = (attrs: Record<string, unknown>) => {
      const now = this.state.doc.nodeAt(pos);
      if (now?.type === N.picture) this.ctx.run(this.state.tr.setNodeMarkup(pos, null, { ...now.attrs, ...attrs }));
    };
    const illustration = n.attrs.alt === '' && !n.attrs.caption;
    const alt = h('textarea', { rows: '3', value: n.attrs.alt, disabled: illustration, oninput: (e: Event) => set({ alt: oneLine((e.target as HTMLTextAreaElement).value) }) });
    const caption = h('input', { type: 'text', value: plainCaption(n.attrs.caption as Node[] | null), disabled: illustration,
      oninput: (e: Event) => {
        const v = oneLine((e.target as HTMLInputElement).value);
        set({ caption: v ? [v] : null });
      } });
    return [
      h('p', { class: 'ed-hint' }, `${String(n.attrs.src)}, ${String(n.attrs.width)} × ${String(n.attrs.height)} px`),
      field('Alt text', alt, 'What the picture shows, for a reader who cannot see it.'),
      h('label', { class: 'ed-check' }, h('input', { type: 'checkbox', checked: illustration, onchange: (e: Event) => {
        const on = (e.target as HTMLInputElement).checked;
        set(on ? { alt: '', caption: null } : {});
        alt.disabled = on;
        caption.disabled = on;
      } }), 'An illustration: leave the alt text empty, and no caption'),
      field('Caption', caption),
      h('p', { class: 'ed-hint' }, 'To move the picture, use ↑ and ↓ on the block’s toolbar.'),
      tool('Pair with the next picture', {}, () => {
        this.ctx.run(pairPictures(this.state));
        this.ctx.view.focus();
      }),
      h('p', { class: 'ed-hint' }, 'A pair sets this picture and the one right after it side by side, under this one’s caption. On a phone they stack.'),
    ];
  }

  /** A pair: each picture's alt text, the one caption, and the way back to two pictures. */
  private pairFields(pos: number, n: PMNode): Kid[] {
    const set = (attrs: Record<string, unknown>) => {
      const now = this.state.doc.nodeAt(pos);
      if (now?.type === N.picture_pair) this.ctx.run(this.state.tr.setNodeMarkup(pos, null, { ...now.attrs, ...attrs }));
    };
    const one = (which: 'first' | 'second') => (n.attrs[which] as Record<string, string>);
    const illustration = one('first').alt === '' && one('second').alt === '' && !n.attrs.caption;
    const altFor = (which: 'first' | 'second') => h('textarea', { rows: '3', value: one(which).alt, disabled: illustration, oninput: (e: Event) => {
      const now = this.state.doc.nodeAt(pos);
      if (now?.type === N.picture_pair) set({ [which]: { ...(now.attrs[which] as Record<string, string>), alt: oneLine((e.target as HTMLTextAreaElement).value) } });
    } });
    const alts = [altFor('first'), altFor('second')];
    const caption = h('input', { type: 'text', value: plainCaption(n.attrs.caption as Node[] | null), disabled: illustration,
      oninput: (e: Event) => {
        const v = oneLine((e.target as HTMLInputElement).value);
        set({ caption: v ? [v] : null });
      } });
    const size = (which: 'first' | 'second') => `${one(which).src}, ${one(which).width} × ${one(which).height} px`;
    return [
      h('p', { class: 'ed-hint' }, `Left: ${size('first')}. Right: ${size('second')}.`),
      field('Alt text, left', alts[0], 'What the left picture shows, for a reader who cannot see it.'),
      field('Alt text, right', alts[1], 'What the right picture shows.'),
      h('label', { class: 'ed-check' }, h('input', { type: 'checkbox', checked: illustration, onchange: (e: Event) => {
        const on = (e.target as HTMLInputElement).checked;
        const now = this.state.doc.nodeAt(pos);
        if (on && now?.type === N.picture_pair) {
          set({ first: { ...(now.attrs.first as Record<string, string>), alt: '' }, second: { ...(now.attrs.second as Record<string, string>), alt: '' }, caption: null });
        }
        for (const x of [...alts, caption]) x.disabled = on;
      } }), 'Illustrations: leave both alt texts empty, and no caption'),
      field('Caption', caption, 'One caption, under both pictures.'),
      tool('Make them two pictures again', {}, () => {
        this.ctx.run(splitPair(this.state));
        this.ctx.view.focus();
      }),
    ];
  }

  // ---------------------------------------------------------------- the article's front matter

  private drawArticle(): Kid[] {
    const f = this.ctx.front();
    const get = (k: string) => getFront(f, k);
    const set = (k: string) => (e: Event) => this.ctx.setFront(k, oneLine((e.target as HTMLInputElement).value));
    const text = (k: string, attrs: Record<string, unknown> = {}) => h('input', { type: 'text', value: get(k), oninput: set(k), ...attrs });
    const area = (k: string, rows = 3) => h('textarea', { rows: String(rows), value: get(k), oninput: set(k) });
    // V, 2026-12-12: the article's own faces, from the families the blog serves; the first entry takes the line away
    const fontMenu = (k: string) => h('select', { onchange: (e: Event) => this.ctx.setFront(k, (e.target as HTMLSelectElement).value) },
      h('option', { value: '', selected: get(k) === '' }, k === 'bodyFont' ? 'Literata (the blog\u2019s own)' : 'As the body'),
      ...FONT_GROUPS.map(([sheet, label]) => h('optgroup', { label }, ...POST_FONTS.filter((x) => x[1] === sheet).map(([name]) => h('option', { value: name, selected: name === get(k), style: `font-family:'${name}'` }, name)))));
    const out: Kid[] = [
      field('Title', text('title')),
      field('Category', text('category', { list: 'ed-categories' }), 'One of the blog’s categories, or a new one.'),
      h('datalist', { id: 'ed-categories' }, ...this.ctx.categories.map((c) => h('option', { value: c }))),
      this.ctx.published
        ? field('Published date', h('input', { type: 'date', value: get('date'), readonly: true }), 'A published article keeps its date.')
        : field('Published date', h('input', { type: 'date', value: get('date'), required: true, onchange: (e: Event) => {
          // a cleared box takes back the date the draft has now (the panel is not drawn again while the box has the
          // focus, so not the date it was drawn with): a draft has a date, always
          const box = e.target as HTMLInputElement;
          if (box.value) this.ctx.setFront('date', box.value);
          else box.value = getFront(this.ctx.front(), 'date');
        } }), 'The date the blog shows. The article goes up when its pull request is merged, whatever the date.'),
      this.address(),
      field('Standfirst', area('standfirst'), 'The sentence or two under the title.'),
      field('Read minutes', h('input', { type: 'number', min: '1', max: '99', class: 'ed-num', value: get('readMinutes'), oninput: set('readMinutes') }), this.wordsEl),
      field('How this was made', area('made', 4)),
      h('h3', { class: 'ed-sub' }, 'Fonts'),
      field('Body font', fontMenu('bodyFont'), 'The article\u2019s text. Literata unless you choose another.'),
      field('Heading font', fontMenu('headingFont'), 'The title and the headings. The body\u2019s font unless you choose another.'),
      h('h3', { class: 'ed-sub' }, 'Lead picture'),
    ];
    const has = get('thumbnailWidth') !== '';
    out.push(has
      ? h('img', { class: 'ed-lead', src: `${this.ctx.url('thumb-640.jpg')}?v=${this.leadStamp}`, alt: '' })
      : h('p', { class: 'ed-hint' }, 'No lead picture yet.'));
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      this.ctx.say('Making the lead picture…', 'busy');
      const made = await this.ctx.upload(chosen, true);
      if (typeof made === 'string') return void this.ctx.say(made, 'problem');
      this.ctx.setFront('thumbnail', 'thumb.jpg');
      this.ctx.setFront('thumbnailWidth', String(made.width));
      this.ctx.setFront('thumbnailHeight', String(made.height));
      this.ctx.say(`The lead picture is in: ${made.width} × ${made.height} px.`, 'ok');
      this.ctx.leadChanged();
    } });
    out.push(file, tool(has ? 'Replace the picture…' : 'Choose a picture…', {}, () => file.click()));
    out.push(field('Alt text', area('thumbnailAlt'), 'What the picture shows, for a reader who cannot see it.'), field('Caption', text('thumbnailCaption')));
    return out;
  }

  private address(): HTMLElement {
    if (this.ctx.published) {
      return field('Address', h('input', { type: 'text', value: this.ctx.slug, readonly: true }), 'A published article keeps its address.');
    }
    const input = h('input', { type: 'text', value: this.ctx.slug, pattern: '[a-z0-9]+(-[a-z0-9]+)*', autocomplete: 'off' });
    const move = tool('Change the address', {}, async () => {
      if (input.value === this.ctx.slug) return;
      const problem = await this.ctx.move(input.value.trim());
      if (problem) this.ctx.say(problem, 'problem');
    });
    return h('div', { class: 'ed-address' }, field('Address', input, 'beuk.studio/blog/…, in lower-case words joined by hyphens.'), move);
  }

  // ---------------------------------------------------------------- the sources

  private drawSources(): Kid[] {
    const s = this.state;
    if (!sourcesAt(s.doc)) {
      return [h('p', { class: 'ed-hint' }, 'The article has no Sources section.'),
        tool('Add the Sources section', {}, () => this.ctx.run(addSourcesSection(this.state)))];
    }
    const cites = citations(s.doc);
    const lines = readSources(s.doc);
    const count = (n: number) => {
      const k = cites.get(n) ?? 0;
      return k === 0 ? 'Not cited' : k === 1 ? 'Cited once' : `Cited ${k} times`;
    };
    return [
      h('p', { class: 'ed-hint' }, `${lines.length} ${lines.length === 1 ? 'source' : 'sources'}. Readers see them behind one line, “Sources (${lines.length})”.`),
      h('ol', { class: 'ed-sources' }, ...lines.map((l) => {
        const head = h('div', { class: 'ed-src-head' }, h('span', { class: 'ed-src-n' }, String(l.n)), h('span', { class: 'ed-hint' }, count(l.n)),
          tool('↑', { title: 'Move up', 'aria-label': `Move source ${l.n} up`, disabled: l.n === 1 }, () => this.ctx.run(moveSource(this.state, l.n, -1))),
          tool('↓', { title: 'Move down', 'aria-label': `Move source ${l.n} down`, disabled: l.n === lines.length }, () => this.ctx.run(moveSource(this.state, l.n, 1))),
          cites.get(l.n) ? null : tool('Remove', { class: 'ed-btn link' }, () => this.ctx.run(removeSource(this.state, l.n))));
        if (l.kept) {
          return h('li', {}, head, h('p', { class: 'ed-src-kept' }, l.title), h('p', { class: 'ed-hint' }, 'Kept as written: it holds markup (italics, a second link) the sources editor does not write.'));
        }
        const inputs = {
          title: h('input', { type: 'text', value: l.title }),
          href: h('input', { type: 'url', value: l.href, placeholder: 'https://' }),
          pub: h('input', { type: 'text', value: l.pub }),
          note: h('textarea', { rows: '2', value: l.note }),
        };
        const save = () => this.ctx.run(setSource(this.state, l.n, {
          title: oneLine(inputs.title.value), href: inputs.href.value.trim(), pub: oneLine(inputs.pub.value), note: oneLine(inputs.note.value),
        }));
        for (const i of Object.values(inputs)) i.addEventListener('change', save);
        return h('li', {}, head, field('Title', inputs.title), field('Link', inputs.href), field('Publisher', inputs.pub), field('Note', inputs.note));
      })),
      tool('Add a source', { class: 'ed-btn wide' }, () => this.ctx.run(addSource(this.state))),
    ];
  }

  // ---------------------------------------------------------------- the checks

  private drawChecks(): Kid[] {
    const checks = this.ctx.checks();
    const failed = checks.filter((c) => c.status === 'fail');
    // the desk's "could not run" carries no rule letter: no count of rules kept is true then
    if (checks.some((c) => c.rule === '')) {
      return [h('p', { class: 'ed-sum fail' }, 'The checks could not run.'), ...checks.map((c) => h('p', { class: 'ed-hint' }, c.says))];
    }
    return [
      h('p', { class: failed.length ? 'ed-sum fail' : 'ed-sum ok' }, failed.length
        ? `${checks.length - failed.length} of ${checks.length} rules kept. ${failed.length === 1 ? 'One needs' : `${failed.length} need`} work before publishing.`
        : `All ${checks.length} rules kept.`),
      h('ul', { class: 'ed-checks' }, ...checks.map((c) => h('li', { class: c.status },
        h('span', { class: 'ed-mark', 'aria-label': c.status === 'pass' ? 'kept' : 'not kept' }, c.status === 'pass' ? '✓' : '✗'),
        h('span', { class: 'ed-rule' }, c.rule), h('span', {}, c.says)))),
      h('p', { class: 'ed-hint' }, 'The checks run on every save.'),
    ];
  }
}
