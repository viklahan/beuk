import type { FrameItem, FrameKind, GeneratedBookData, NameItem, SectionEpigraph } from '../../generators/types.js';

/**
 * Pure book-export helpers for Generators:
 * - Resolves Covenant character-id -> NameItem bindings consistently across
 *   every section without mutating the source book.
 * - Formats accepted document frames into Beuk's existing `::: insert` container
 *   syntax (rendered in Preview, EPUB, Print PDF, Standalone HTML, and Word)
 *   and plain labelled lines for TXT / Markdown fallback.
 * - Renders plain-text and Markdown exports including section epigraphs and
 *   frame fallbacks.
 */

export interface BindingPair {
  characterId: string;
  from: string;
  to: string;
}

const FRAME_KIND_TITLES: Readonly<Record<FrameKind, string>> = {
  letterhead: 'Letterhead',
  telegram: 'Telegram',
  waybill: 'Waybill',
  stamp: 'Official Stamp',
};

export function frameTitle(kind: FrameKind): string {
  return FRAME_KIND_TITLES[kind];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface BookLike {
  meta?: { title?: string; subtitle?: string; author?: string; publisher?: string };
  bible?: { entries?: Array<{ id?: string; type?: string; name?: string; aliases?: string[] }> };
  generated?: GeneratedBookData;
  sections?: Array<{
    id?: string;
    kind?: string;
    type?: string;
    title?: string;
    subtitle?: string;
    number?: string;
    content?: string;
    included?: boolean;
    epigraph?: SectionEpigraph;
  }>;
}

/** Collect active character-name replacement pairs, sorted longest-first. */
export function resolveBindingPairs(book: BookLike): BindingPair[] {
  const bindings = book.generated?.bindings;
  const names = book.generated?.names;
  const entries = book.bible?.entries;
  if (!bindings || !names?.length || !entries?.length) return [];

  const nameById = new Map<string, NameItem>();
  for (const n of names) nameById.set(n.id, n);

  const pairs: BindingPair[] = [];
  for (const [charId, nameId] of Object.entries(bindings)) {
    const entry = entries.find((e) => e.id === charId);
    const nameItem = nameById.get(nameId);
    if (!entry || !nameItem) continue;
    const from = typeof entry.name === 'string' ? entry.name.trim() : '';
    const to = nameItem.display.trim();
    if (!from || !to || from === to) continue;
    pairs.push({ characterId: charId, from, to });
  }

  return pairs.sort((a, b) => b.from.length - a.from.length);
}

/**
 * Replace bound character names in `text` using Unicode word boundaries so
 * names in Latin, Cyrillic, Arabic, Devanagari, CJK, etc. replace cleanly
 * without clobbering substrings inside longer words.
 */
export function applyNameBindings(text: string, pairs: readonly BindingPair[]): string {
  if (!text || pairs.length === 0) return text;
  let out = text;
  for (const { from, to } of pairs) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(from)}(?![\\p{L}\\p{N}_])`, 'gu');
    out = out.replace(re, () => to);
  }
  return out;
}

/**
 * Return a copy of `book` with all bound Covenant character names resolved across
 * every section's title, subtitle, epigraph, and content. If the book has no
 * active bindings, returns `book` untouched.
 */
export function resolveBookForExport<T extends BookLike>(book: T): T {
  const pairs = resolveBindingPairs(book);
  if (pairs.length === 0) return book;
  const copy = structuredClone(book);
  if (Array.isArray(copy.sections)) {
    for (const s of copy.sections) {
      if (typeof s.title === 'string') s.title = applyNameBindings(s.title, pairs);
      if (typeof s.subtitle === 'string') s.subtitle = applyNameBindings(s.subtitle, pairs);
      if (typeof s.content === 'string') s.content = applyNameBindings(s.content, pairs);
      if (s.epigraph) {
        s.epigraph = {
          text: applyNameBindings(s.epigraph.text, pairs),
          attributedTo: applyNameBindings(s.epigraph.attributedTo, pairs),
        };
      }
    }
  }
  return copy;
}

/**
 * Format a `FrameItem` using Beuk's existing `::: insert` container machinery
 * (`CONTAINER_KINDS.insert` in `client/index.html`), so Preview, EPUB, Print
 * PDF, Standalone HTML, and Word render it without a parallel container engine.
 */
export function formatFrameAsContainer(frame: FrameItem): string {
  const title = frameTitle(frame.kind);
  const lines = frame.fields.map((f) => `${f.label}: ${f.value}`);
  return `::: insert ${title}\n${lines.join('\n')}\n:::`;
}

/** Plain labelled-lines fallback for TXT and plain Markdown consumers. */
export function formatFrameAsLabelledLines(frame: FrameItem): string {
  const title = frameTitle(frame.kind);
  const lines = frame.fields.map((f) => `${f.label}: ${f.value}`);
  return `${title}\n${lines.join('\n')}`;
}

/** Convert container fences (such as `::: insert ...`) into clean labelled lines for TXT/Markdown fallback. */
export function containersToPlainLines(raw: string): string {
  const lines = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const line of lines) {
    const open = /^:::\s+([a-z][a-z-]*)(?:\s+(.*))?$/.exec(line.trim());
    if (!inFence && open) {
      inFence = true;
      const arg = (open[2] || '').trim();
      if (arg) out.push(arg);
      continue;
    }
    if (inFence && line.trim() === ':::') {
      inFence = false;
      continue;
    }
    out.push(line);
  }
  return out.join('\n').trim();
}

/** Render a single section to plain text (`.txt`), including epigraph as a plain quoted line and frames as labelled lines. */
export function renderSectionPlainText(section: NonNullable<BookLike['sections']>[number]): string {
  const parts: string[] = [];
  const heading =
    section.type === 'chapter'
      ? `${section.number ? `Chapter ${section.number}: ` : ''}${section.title || 'Untitled Chapter'}`
      : section.type === 'part' && section.number
        ? `Part ${section.number}${section.title ? `: ${section.title}` : ''}`
        : section.title || '';
  if (heading) parts.push(heading);
  if (section.subtitle) parts.push(section.subtitle);
  if (section.epigraph?.text) {
    parts.push(
      `“${section.epigraph.text}”${section.epigraph.attributedTo ? ` — ${section.epigraph.attributedTo}` : ''}`,
    );
  }
  const body = containersToPlainLines(section.content || '');
  if (body) parts.push(body);
  return parts.join('\n\n');
}

/** Render an entire book to plain text (`.txt`) after resolving any bound character names. */
export function renderBookPlainText(book: BookLike): string {
  const resolved = resolveBookForExport(book);
  const chunks: string[] = [];
  if (resolved.meta?.title) chunks.push(resolved.meta.title);
  if (resolved.meta?.author) chunks.push(resolved.meta.author);
  const secs = (resolved.sections ?? []).filter((s) => s.included !== false && s.type !== 'cover');
  for (const s of secs) {
    const text = renderSectionPlainText(s);
    if (text) chunks.push(text);
  }
  return chunks.join('\n\n\n') + '\n';
}

/** Render a single section to Markdown (`.md`) with epigraph quoted and frames as labelled lines. */
export function renderSectionMarkdown(section: NonNullable<BookLike['sections']>[number]): string {
  const parts: string[] = [];
  const heading =
    section.type === 'chapter'
      ? `## ${section.number ? `Chapter ${section.number}: ` : ''}${section.title || 'Untitled'}`
      : section.type === 'part'
        ? `# ${section.number ? `Part ${section.number}: ` : ''}${section.title || 'Part'}`
        : `## ${section.title || ''}`;
  if (heading.trim()) parts.push(heading);
  if (section.subtitle) parts.push(`*${section.subtitle}*`);
  if (section.epigraph?.text) {
    const quoted = section.epigraph.text.replace(/\n/g, '\n> ');
    const attr = section.epigraph.attributedTo ? `\n> — ${section.epigraph.attributedTo}` : '';
    parts.push(`> ${quoted}${attr}`);
  }
  const body = containersToPlainLines(section.content || '');
  if (body) parts.push(body);
  return parts.join('\n\n');
}

/** Render an entire book to Markdown (`.md`) after resolving any bound character names. */
export function renderBookMarkdown(book: BookLike): string {
  const resolved = resolveBookForExport(book);
  const secs = (resolved.sections ?? []).filter((s) => s.included !== false && s.type !== 'cover');
  return secs.map(renderSectionMarkdown).filter(Boolean).join('\n\n') + '\n';
}
