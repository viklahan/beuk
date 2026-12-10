import type * as Y from 'yjs';
import { exportBook } from '@book/editor/index.js';
import { backupFilename, backupJson, slug } from '../book/backup';
import { stateFromBook, type Closure, type Note, type ResearchFile } from '../closure/index';
import { buildOutlineMarkdown, type JsZipCtor, type OutlineTranslator } from './outlineExport';

export type ArchiveEntry = {
  path: string;
  content: string | Uint8Array;
};

type Rec = Record<string, unknown>;

function safeSegment(raw: string, fallback: string, ext = ''): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const base = cleaned || fallback;
  return ext ? `${base}${ext}` : base;
}

function uniquePath(used: Set<string>, dir: string, base: string, ext: string): string {
  const prefix = dir ? `${dir}/` : '';
  let candidate = `${prefix}${base}${ext}`;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${prefix}${base}-${n}${ext}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function decodeBase64Bytes(raw: string): Uint8Array {
  const comma = raw.indexOf(',');
  const b64 = (raw.startsWith('data:') && comma >= 0 ? raw.slice(comma + 1) : raw).replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function formatNoteMarkdown(note: Note): string {
  const lines: string[] = [];
  const title = (note.title || '').trim() || note.id;
  lines.push(`# ${title}`);
  const meta: string[] = [];
  if (note.folder) meta.push(`Folder: ${note.folder}`);
  if (note.url) meta.push(`URL: ${note.url}`);
  if (note.snippet) meta.push('Snippet: yes');
  if (meta.length) {
    lines.push('');
    lines.push(meta.join('  \n'));
  }
  const body = String(note.body || '');
  if (body.trim()) {
    lines.push('');
    lines.push(body);
  }
  return lines.join('\n').trimEnd() + '\n';
}

function splitNameExt(filename: string): { base: string; ext: string } {
  const trimmed = filename.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot > 0 && dot < trimmed.length - 1) {
    const ext = trimmed.slice(dot).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    return { base: trimmed.slice(0, dot), ext };
  }
  return { base: trimmed, ext: '' };
}

/** Build every file entry for the Project Archive (.zip) without mutating the book or closure state. */
export function buildProjectArchiveEntries(
  c: Closure,
  book: Rec,
  t: OutlineTranslator,
  now: Date = new Date(),
  /** The book file's text as Beuk's own save writes it (buildProjectArchiveBlob passes backupExportText's); without
   *  it, the unstamped backup Beuk's save itself falls back to. */
  bookText?: string,
): ArchiveEntry[] {
  const prev = c.getState();
  try {
    const st = stateFromBook(c, book);
    c.setState(st);
    st.bible = c.api.bibleNormalize(book.bible);
    st.outline = c.api.olNormalize(book.outline, st.sections);
    const rs = c.api.rsNormalize(book.research);
    st.research = rs;
    const fileIds = new Set(rs.files.map((f) => f.id));
    const nb = c.api.nbNormalize(book.notebook, st.sections, fileIds);
    st.notebook = nb;

    const meta = (st.meta || {}) as Rec;
    const title = String(meta.title || '').trim() || t('misc.untitledBook');
    const entries: ArchiveEntry[] = [];
    const used = new Set<string>();

    // 1. The book file, exactly as Beuk's own save writes it (round-trippable via parseBackup)
    const bookPath = backupFilename(meta.title, now);
    used.add(bookPath.toLowerCase());
    entries.push({ path: bookPath, content: bookText ?? backupJson(book, now) });

    // 2. Readable Markdown outline
    used.add('outline.md');
    entries.push({ path: 'outline.md', content: buildOutlineMarkdown(c, book, t) });

    // 3. Covenant Story Bible (omitted if empty)
    const bibleDoc = c.api.bibleExportDoc();
    const bibleEntries = Array.isArray(bibleDoc.entries) ? bibleDoc.entries : [];
    const bibleFields = bibleDoc.fields && typeof bibleDoc.fields === 'object' ? Object.keys(bibleDoc.fields as Rec) : [];
    if (bibleEntries.length > 0 || bibleFields.length > 0) {
      used.add('story-bible.json');
      entries.push({ path: 'story-bible.json', content: JSON.stringify(bibleDoc, null, 2) + '\n' });
    }

    // 4. Notebook notes as Markdown files (omit notes/ completely if empty)
    if (nb.notes.length > 0) {
      for (const note of nb.notes) {
        const base = safeSegment(note.title || '', note.id || 'note');
        const path = uniquePath(used, 'notes', base, '.md');
        entries.push({ path, content: formatNoteMarkdown(note) });
      }
    }

    // 5. Research files as raw bytes (omit research/ completely if empty or unresolved ref)
    const validResearch: { file: ResearchFile; bytes: Uint8Array }[] = [];
    for (const rf of rs.files) {
      if (!rf.data || c.api.rsIsRef(rf.data)) continue;
      validResearch.push({ file: rf, bytes: decodeBase64Bytes(rf.data) });
    }
    if (validResearch.length > 0) {
      for (const { file, bytes } of validResearch) {
        const { base, ext } = splitNameExt(file.name || file.id);
        const safeBase = safeSegment(base, file.id || 'file');
        const path = uniquePath(used, 'research', safeBase, ext);
        entries.push({ path, content: bytes });
      }
    }

    // 6. README.txt listing book, export date, restore hint, and every file in the archive
    const filePaths = [...entries.map((e) => e.path), 'README.txt'];
    const readmeLines = [
      t('oe.readmeTitle'),
      '='.repeat(t('oe.readmeTitle').length),
      '',
      `${t('oe.readmeBook')}: ${title}`,
      `${t('oe.readmeExported')}: ${now.toISOString()}`,
      '',
      t('oe.readmeRestore'),
      '',
      `${t('oe.readmeFiles')}:`,
      ...filePaths.map((p) => `- ${p}`),
      '',
    ];
    entries.push({ path: 'README.txt', content: readmeLines.join('\n') });

    return entries;
  } finally {
    c.setState(prev);
  }
}

export function projectArchiveFilename(title: unknown, now: Date = new Date()): string {
  const stamp =
    now.getFullYear() +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0');
  const ti = String(title || '').trim();
  return `${(ti && slug(ti)) || 'book'}-archive-${stamp}.zip`;
}

/** Build the Project Archive `.zip` Blob from the open Y.Doc (or plain book object). */
export async function buildProjectArchiveBlob(
  c: Closure,
  source: Y.Doc | Rec,
  t: OutlineTranslator,
  opts?: { now?: Date; JSZipCtor?: JsZipCtor },
): Promise<Blob> {
  const book: Rec = typeof (source as Y.Doc).getMap === 'function' ? (exportBook(source as Y.Doc) as unknown as Rec) : (source as Rec);
  const ctor = opts?.JSZipCtor ?? (globalThis as unknown as { JSZip?: JsZipCtor }).JSZip;
  if (!ctor) throw new Error('JSZip is not loaded');
  const zip = new ctor();
  /* Beuk's own save (BookProvider's backup: backupExportText, unlocked), and when stamping fails the same fallback it
     takes, so the archive's book file is the file the writer's own save would have given them. */
  const bookText = await Promise.resolve()
    .then(() => c.api.backupExportText(book, ''))
    .then((x: unknown) => (typeof x === 'string' ? x : backupJson(book, opts?.now)), () => backupJson(book, opts?.now));
  for (const entry of buildProjectArchiveEntries(c, book, t, opts?.now, bookText)) {
    const segs = entry.path.split('/');
    let folder = zip;
    for (let i = 0; i < segs.length - 1; i++) folder = folder.folder(segs[i]!);
    folder.file(segs[segs.length - 1]!, entry.content);
  }
  return (await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' })) as Blob;
}
