/* The editor's small DOM kit and the one object its parts share. No framework: the desk is one page on one machine. */
import type { Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { FrontLine } from '../article.js';

export type Kid = globalThis.Node | string | null | undefined | false;
const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'open', 'selected']);

/** An element: attributes (on* are listeners; value, checked, disabled… are properties) and children. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (PROPS.has(k)) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

/** A button that keeps the editor's selection where it is (it takes no focus on mousedown). */
export function tool(words: string, attrs: Record<string, unknown>, act: () => void): HTMLButtonElement {
  // A tool keeps the focus where it is (the article's cursor stays put). A field of the panels that has it is left
  // first, so its change is saved under what it belongs to before the tool moves things: a source's title, typed and
  // then "Move down", was saved under the source that took its number.
  const first = () => {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a.matches('input, textarea, select') && a.closest('#ed-inspector, #ed-sections')) a.blur();
    act();
  };
  return h('button', { type: 'button', class: 'ed-btn', onmousedown: (e: Event) => e.preventDefault(), onclick: first, ...attrs }, words);
}

export interface Check {
  rule: string;
  status: 'pass' | 'fail';
  says: string;
}

/** What the sheet, the panels and the dialogs share. */
export interface Ctx {
  slug: string;
  published: boolean;
  /** The page placed its own pictures (the blog test's PAGE_PLACED): each closes its section, right above its break. */
  pagePlaced: boolean;
  categories: string[];
  view: EditorView;
  front(): FrontLine[];
  setFront(key: string, value: string): void;
  checks(): Check[];
  /** A transaction dispatched, or a refusal said in the status line. */
  run(tr: Transaction | string | null | undefined): boolean;
  say(words: string, kind?: 'ok' | 'problem' | 'busy'): void;
  /** One of the draft's files, as the desk serves it. */
  url(file: string): string;
  upload(file: Blob, lead: boolean): Promise<{ file: string; width: number; height: number } | string>;
  move(to: string): Promise<string | null>;
  /** "Add a block" at this place among the article's blocks. */
  palette(index: number, anchor: HTMLElement): void;
  /** A picture: chosen (or dropped) and placed at this index, or where the writer says. */
  picture(index: number, file?: File): void;
  /** The lead picture was replaced: its name stays thumb.jpg, so the sheet and the panel ask for it afresh. */
  leadChanged(): void;
}

/** One line of a front value: a value is one line of post.html, so a line break becomes a space. */
export const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ');

/** A popover by an element; closed by Escape, a click outside, or the next popover. */
let open: HTMLElement | null = null;
export function popover(anchor: HTMLElement, body: HTMLElement): HTMLElement {
  closePopover();
  const pop = h('div', { class: 'ed-pop', role: 'dialog' }, body);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8));
  const below = r.bottom + 6 + pop.offsetHeight < window.innerHeight;
  pop.style.left = `${left + window.scrollX}px`;
  pop.style.top = `${(below ? r.bottom + 6 : Math.max(8, r.top - 6 - pop.offsetHeight)) + window.scrollY}px`;
  open = pop;
  setTimeout(() => (pop.querySelector('input, select, button:not([disabled])') as HTMLElement | null)?.focus(), 0);
  return pop;
}
export function closePopover(): void {
  open?.remove();
  open = null;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && open) closePopover();
});
document.addEventListener('mousedown', (e) => {
  if (open && !open.contains(e.target as globalThis.Node) && !(e.target as Element).closest?.('[data-pops]')) closePopover();
});
