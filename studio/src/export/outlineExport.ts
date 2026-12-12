import type { Closure, OlField, OlThread, SceneCard, State } from '../closure/index';
import { stateFromBook } from '../closure/index';

export type OutlineTranslator = (key: string, params?: Record<string, unknown>) => string;

export type OutlineSceneCardItem = {
  at: number;
  title: string;
  synopsis: string;
  status: string;
  pov: string;
  tags: string[];
};

export type OutlineSectionItem = {
  id: string;
  type: string;
  isPart: boolean;
  heading: string;
  excluded: boolean;
  status: string;
  pov: string;
  tags: string[];
  words: number;
  synopsis: string;
  custom: { name: string; value: string }[];
  threads: { id: string; name: string; note: string }[];
  sceneCards: OutlineSceneCardItem[];
};

export type OutlineThreadSummary = {
  id: string;
  name: string;
  summary: string;
  entries: string[];
  notes: { sectionHeading: string; note: string }[];
};

export type OutlineDoc = {
  title: string;
  subtitle: string;
  author: string;
  sections: OutlineSectionItem[];
  threads: OutlineThreadSummary[];
};

const PLAIN_LOOK = { indent: false, firstLine: 0, after: 160 };
const DOCX_PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

type Rec = Record<string, unknown>;

function hydrateForOutline(c: Closure, book: Rec): State {
  const prev = c.getState();
  const st = stateFromBook(c, book);
  c.setState(st);
  st.bible = c.api.bibleNormalize(book.bible);
  st.outline = c.api.olNormalize(book.outline, st.sections);
  void prev;
  return st;
}

function sectionHasOutlineMeta(s: Rec, cards: SceneCard[]): boolean {
  if (String(s.synopsis || '').trim()) return true;
  if (String(s.status || '').trim()) return true;
  if (String(s.pov || '').trim()) return true;
  if (Array.isArray(s.tags) && s.tags.length > 0) return true;
  if (s.custom && typeof s.custom === 'object' && Object.values(s.custom as Rec).some((v) => String(v ?? '').trim())) return true;
  if (s.threads && typeof s.threads === 'object' && Object.values(s.threads as Rec).some((v) => String(v ?? '').trim())) return true;
  if (cards.length > 0) return true;
  return false;
}

function sectionHeading(c: Closure, s: Rec): string {
  if (s.type === 'part') {
    const num = c.api.olNumLabel(s);
    const ti = String(s.title || '').trim();
    if (num && ti) return `${num} — ${ti}`;
    return ti || num || c.api.olName(s);
  }
  return c.api.olName(s);
}

/** Build the structured outline model shared by both Markdown and Word (.docx) exports.
 *  Pure read: restores `c`'s previous state before returning and never writes the book. */
export function buildOutlineDoc(c: Closure, book: Rec, t: OutlineTranslator): OutlineDoc {
  const prev = c.getState();
  try {
    const st = hydrateForOutline(c, book);
    const meta = (st.meta || {}) as Rec;
    const title = String(meta.title || '').trim() || t('misc.untitledBook');
    const subtitle = String(meta.subtitle || '').trim();
    const author = String(meta.author || '').trim();

    const ol = c.api.olBook();
    const fields: OlField[] = Array.isArray(ol.fields) ? ol.fields : [];
    const threads: OlThread[] = Array.isArray(ol.threads) ? ol.threads : [];

    const entryNameById = new Map<string, string>();
    const rawBible = st.bible as { entries?: { id?: string; name?: string }[] } | null;
    if (rawBible && Array.isArray(rawBible.entries)) {
      for (const e of rawBible.entries) {
        if (e && typeof e.id === 'string' && typeof e.name === 'string' && e.name.trim()) {
          entryNameById.set(e.id, e.name.trim());
        }
      }
    }

    const autoTypes = new Set(c.api.AUTO_TYPES || []);
    const sections: OutlineSectionItem[] = [];
    const threadNotes = new Map<string, { sectionHeading: string; note: string }[]>();
    for (const th of threads) threadNotes.set(th.id, []);

    for (const sec of st.sections) {
      const type = String(sec.type || 'chapter');
      const kind = String(sec.kind || 'body');
      const cards = c.api.normalizeSceneCards(sec.sceneCards);
      const hasMeta = sectionHasOutlineMeta(sec, cards);

      // Include every body section (parts, chapters, included or excluded) plus any non-auto or annotated matter section.
      if (kind !== 'body' && autoTypes.has(type) && !hasMeta) continue;

      const isPart = type === 'part';
      const heading = sectionHeading(c, sec);
      const excluded = sec.included === false;
      const rawStatus = String(sec.status || '').trim();
      const status = rawStatus && c.api.OL_STATUSES.includes(rawStatus) ? c.api.olStatusLabel(rawStatus) : '';
      const pov = String(sec.pov || '').trim();
      const tags = Array.isArray(sec.tags) ? sec.tags.map((x) => String(x || '').trim()).filter(Boolean) : [];
      const words = isPart ? 0 : c.api.sectionWords(sec);
      const synopsis = String(sec.synopsis || '').trim();

      const customMap = (sec.custom && typeof sec.custom === 'object' ? (sec.custom as Rec) : {});
      const custom: { name: string; value: string }[] = [];
      for (const f of fields) {
        const val = String(customMap[f.id] ?? '').trim();
        if (val) custom.push({ name: f.name, value: val });
      }

      const thMap = (sec.threads && typeof sec.threads === 'object' ? (sec.threads as Rec) : {});
      const secThreads: { id: string; name: string; note: string }[] = [];
      for (const th of threads) {
        const note = String(thMap[th.id] ?? '').trim();
        if (note) {
          secThreads.push({ id: th.id, name: th.name, note });
          threadNotes.get(th.id)?.push({ sectionHeading: heading, note });
        }
      }

      const sceneCards: OutlineSceneCardItem[] = cards.map((card) => {
        const cs = card.status && c.api.OL_STATUSES.includes(card.status) ? c.api.olStatusLabel(card.status) : '';
        return {
          at: card.at,
          title: (card.title || '').trim(),
          synopsis: (card.synopsis || '').trim(),
          status: cs,
          pov: (card.pov || '').trim(),
          tags: Array.isArray(card.tags) ? card.tags.filter(Boolean) : [],
        };
      });

      sections.push({
        id: String(sec.id || ''),
        type,
        isPart,
        heading,
        excluded,
        status,
        pov,
        tags,
        words,
        synopsis,
        custom,
        threads: secThreads,
        sceneCards,
      });
    }

    const threadSummaries: OutlineThreadSummary[] = threads.map((th) => ({
      id: th.id,
      name: th.name,
      summary: (th.summary || '').trim(),
      entries: Array.isArray(th.entries)
        ? th.entries.map((id) => entryNameById.get(id)).filter((n): n is string => Boolean(n))
        : [],
      notes: threadNotes.get(th.id) ?? [],
    }));

    return { title, subtitle, author, sections, threads: threadSummaries };
  } finally {
    c.setState(prev);
  }
}

/** Build a clean, readable Markdown outline of the book. */
export function buildOutlineMarkdown(c: Closure, book: Rec, t: OutlineTranslator): string {
  const doc = buildOutlineDoc(c, book, t);
  const out: string[] = [];

  out.push(`# ${doc.title}`);
  if (doc.subtitle) out.push(`*${doc.subtitle}*`);
  if (doc.author) out.push(doc.author);
  out.push('');

  for (const s of doc.sections) {
    if (s.isPart) {
      out.push(`## ${s.heading}${s.excluded ? ` [${t('oe.excluded')}]` : ''}`);
      if (s.synopsis) {
        out.push('');
        out.push(s.synopsis);
      }
      out.push('');
      continue;
    }

    out.push(`### ${s.heading}${s.excluded ? ` [${t('oe.excluded')}]` : ''}`);

    const metaBits: string[] = [];
    if (s.status) metaBits.push(`**${t('oe.status')}:** ${s.status}`);
    if (s.pov) metaBits.push(`**${t('oe.pov')}:** ${s.pov}`);
    if (s.tags.length) metaBits.push(`**${t('oe.tags')}:** ${s.tags.join(', ')}`);
    metaBits.push(`**${t('oe.words')}:** ${c.api.fmtNum(s.words)}`);
    out.push(metaBits.join(' | '));

    if (s.synopsis) {
      out.push('');
      out.push(s.synopsis);
    }

    if (s.custom.length) {
      out.push('');
      for (const cf of s.custom) {
        out.push(`- **${cf.name}:** ${cf.value}`);
      }
    }

    if (s.threads.length) {
      out.push('');
      out.push(`**${t('oe.threads')}:**`);
      for (const tn of s.threads) {
        out.push(`- **${tn.name}:** ${tn.note}`);
      }
    }

    if (s.sceneCards.length) {
      out.push('');
      out.push(`#### ${t('oe.sceneCards')}`);
      for (const sc of s.sceneCards) {
        const label = sc.title ? `${t('oe.sceneLabel', { n: sc.at + 1 })} — ${sc.title}` : t('oe.sceneLabel', { n: sc.at + 1 });
        const bits: string[] = [];
        if (sc.status) bits.push(`${t('oe.status')}: ${sc.status}`);
        if (sc.pov) bits.push(`${t('oe.pov')}: ${sc.pov}`);
        if (sc.tags.length) bits.push(`${t('oe.tags')}: ${sc.tags.join(', ')}`);
        const suffix = bits.length ? ` (${bits.join(' · ')})` : '';
        out.push(`- **${label}**${suffix}${sc.synopsis ? `: ${sc.synopsis}` : ''}`);
      }
    }

    out.push('');
  }

  if (doc.threads.length) {
    out.push('---');
    out.push('');
    out.push(`## ${t('oe.threadsOverview')}`);
    out.push('');
    for (const th of doc.threads) {
      out.push(`### ${th.name}`);
      if (th.summary) {
        out.push('');
        out.push(th.summary);
      }
      if (th.entries.length) {
        out.push('');
        out.push(`**${t('oe.involvedEntries')}:** ${th.entries.join(', ')}`);
      }
      if (th.notes.length) {
        out.push('');
        for (const n of th.notes) {
          out.push(`- **${n.sectionHeading}:** ${n.note}`);
        }
      }
      out.push('');
    }
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Build the Word (.docx) package file list for the outline, reusing Beuk's existing Word writer. */
export function buildOutlineDocxFiles(c: Closure, book: Rec, t: OutlineTranslator): { path: string; content: string }[] {
  const doc = buildOutlineDoc(c, book, t);
  const prev = c.getState();
  try {
    const st = hydrateForOutline(c, book);
    void st;
    const { docxPara, docxRun } = c.api;
    const parts: string[] = [];

    parts.push(docxPara(doc.title, 'Title'));
    if (doc.subtitle) parts.push(docxPara(doc.subtitle, 'Subtitle'));
    if (doc.author) parts.push(docxPara(doc.author, 'Normal'));

    const labeledLine = (label: string, val: string): string =>
      docxPara('', 'Normal', { rawRuns: docxRun(`${label}: `, { b: true }) + docxRun(val, {}) });

    for (const s of doc.sections) {
      const headingText = s.heading + (s.excluded ? ` [${t('oe.excluded')}]` : '');
      if (s.isPart) {
        parts.push(docxPara(headingText, 'Heading1'));
        if (s.synopsis) parts.push(docxPara(s.synopsis, 'Normal'));
        continue;
      }

      parts.push(docxPara(headingText, 'Heading2'));

      const metaRuns: string[] = [];
      const addMeta = (label: string, val: string) => {
        if (metaRuns.length) metaRuns.push(docxRun('  ·  ', {}));
        metaRuns.push(docxRun(`${label}: `, { b: true }) + docxRun(val, {}));
      };
      if (s.status) addMeta(t('oe.status'), s.status);
      if (s.pov) addMeta(t('oe.pov'), s.pov);
      if (s.tags.length) addMeta(t('oe.tags'), s.tags.join(', '));
      addMeta(t('oe.words'), c.api.fmtNum(s.words));
      parts.push(docxPara('', 'Caption', { rawRuns: metaRuns.join('') }));

      if (s.synopsis) {
        for (const para of s.synopsis.split(/\n+/)) {
          const line = para.trim();
          if (line) parts.push(docxPara(line, 'Normal'));
        }
      }

      for (const cf of s.custom) {
        parts.push(labeledLine(cf.name, cf.value));
      }

      if (s.threads.length) {
        parts.push(docxPara(t('oe.threads'), 'Heading4'));
        for (const tn of s.threads) {
          parts.push(labeledLine(tn.name, tn.note));
        }
      }

      if (s.sceneCards.length) {
        parts.push(docxPara(t('oe.sceneCards'), 'Heading4'));
        for (const sc of s.sceneCards) {
          const label = sc.title ? `${t('oe.sceneLabel', { n: sc.at + 1 })} — ${sc.title}` : t('oe.sceneLabel', { n: sc.at + 1 });
          const bits: string[] = [];
          if (sc.status) bits.push(`${t('oe.status')}: ${sc.status}`);
          if (sc.pov) bits.push(`${t('oe.pov')}: ${sc.pov}`);
          if (sc.tags.length) bits.push(`${t('oe.tags')}: ${sc.tags.join(', ')}`);
          const runs =
            docxRun(label, { b: true }) +
            (bits.length ? docxRun(` (${bits.join(' · ')})`, { i: true }) : '') +
            (sc.synopsis ? docxRun(` — ${sc.synopsis}`, {}) : '');
          parts.push(docxPara('', 'Normal', { rawRuns: runs }));
        }
      }
    }

    if (doc.threads.length) {
      parts.push(DOCX_PAGE_BREAK);
      parts.push(docxPara(t('oe.threadsOverview'), 'Heading1'));
      for (const th of doc.threads) {
        parts.push(docxPara(th.name, 'Heading2'));
        if (th.summary) parts.push(docxPara(th.summary, 'Normal'));
        if (th.entries.length) parts.push(labeledLine(t('oe.involvedEntries'), th.entries.join(', ')));
        for (const n of th.notes) {
          parts.push(labeledLine(n.sectionHeading, n.note));
        }
      }
    }

    const docXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>\n' +
      parts.join('\n') +
      '\n<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440" w:header="720" w:footer="720"/></w:sectPr></w:body></w:document>';

    return c.api.buildDocxFiles(PLAIN_LOOK, docXml).map((f) => ({ path: f.path, content: String(f.content) }));
  } finally {
    c.setState(prev);
  }
}

export interface JsZipLike {
  folder: (name: string) => JsZipLike;
  file: (name: string, data: string | Uint8Array) => unknown;
  generateAsync: (opts: { type: 'blob' | 'uint8array'; mimeType?: string }) => Promise<Blob | Uint8Array>;
}
export type JsZipCtor = new () => JsZipLike;

function resolveJsZip(provided?: JsZipCtor): JsZipCtor {
  const ctor = provided ?? (globalThis as unknown as { JSZip?: JsZipCtor }).JSZip;
  if (!ctor) throw new Error('JSZip is not loaded');
  return ctor;
}

/** Package the Word outline files into a downloadable `.docx` Blob. */
export async function buildOutlineDocxBlob(
  c: Closure,
  book: Rec,
  t: OutlineTranslator,
  JSZipCtor?: JsZipCtor,
): Promise<Blob> {
  const JSZip = resolveJsZip(JSZipCtor);
  const zip = new JSZip();
  for (const f of buildOutlineDocxFiles(c, book, t)) {
    const segs = f.path.split('/');
    let folder = zip;
    for (let i = 0; i < segs.length - 1; i++) folder = folder.folder(segs[i]!);
    folder.file(segs[segs.length - 1]!, f.content);
  }
  return (await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })) as Blob;
}
