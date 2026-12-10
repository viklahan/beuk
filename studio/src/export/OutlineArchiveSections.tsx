import { useState } from 'react';
import { exportBook } from '@book/editor/index.js';
import { useBook } from '../book/BookProvider';
import { downloadText, slug } from '../book/backup';
import { loadClosure } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { loadJszip } from './ExportModal';
import { buildOutlineDocxBlob, buildOutlineMarkdown } from './outlineExport';
import { buildProjectArchiveBlob, projectArchiveFilename } from './projectArchive';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function OutlineExportSection() {
  const { t } = useLocale();
  const tt = t as (k: string, p?: Record<string, unknown>) => string;
  const { book } = useBook();
  const toast = useToast();
  const [busy, setBusy] = useState<'md' | 'docx' | null>(null);

  const onMarkdown = async () => {
    if (!book || busy) return;
    setBusy('md');
    try {
      const c = await loadClosure();
      const raw = exportBook(book.ydoc) as unknown as Record<string, unknown>;
      const md = buildOutlineMarkdown(c, raw, tt);
      const title = (raw.meta as Record<string, unknown> | undefined)?.title;
      downloadText(md, `${slug(title || 'book')}-outline.md`, 'text/markdown;charset=utf-8');
      toast(t('oe.mdDone'), 'Check');
    } finally {
      setBusy(null);
    }
  };

  const onDocx = async () => {
    if (!book || busy) return;
    setBusy('docx');
    try {
      await loadJszip();
      if (!(window as unknown as { JSZip?: unknown }).JSZip) {
        toast(t('toast.jszipLoading'), 'Info');
        return;
      }
      const c = await loadClosure();
      const raw = exportBook(book.ydoc) as unknown as Record<string, unknown>;
      const blob = await buildOutlineDocxBlob(c, raw, tt);
      const title = (raw.meta as Record<string, unknown> | undefined)?.title;
      triggerBlobDownload(blob, `${slug(title || 'book')}-outline.docx`);
      toast(t('oe.docxDone'), 'Check');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <h3>{t('oe.outlineH')}</h3>
      <p className="fmt-desc">{t('oe.outlineDesc')}</p>
      <div className="fmt-actions">
        <button className="tb-btn" id="btnOutlineMd" type="button" disabled={busy !== null} onClick={() => void onMarkdown()}>
          <Icon name="FileText" />
          {t('oe.downloadMd')}
        </button>
        <button className="tb-btn" id="btnOutlineDocx" type="button" disabled={busy !== null} onClick={() => void onDocx()}>
          <Icon name="FileType2" />
          {t('oe.downloadDocx')}
        </button>
      </div>
    </>
  );
}

export function ProjectArchiveSection() {
  const { t } = useLocale();
  const tt = t as (k: string, p?: Record<string, unknown>) => string;
  const { book } = useBook();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const onDownload = async () => {
    if (!book || busy) return;
    setBusy(true);
    try {
      await loadJszip();
      if (!(window as unknown as { JSZip?: unknown }).JSZip) {
        toast(t('toast.jszipLoading'), 'Info');
        return;
      }
      const c = await loadClosure();
      const raw = exportBook(book.ydoc) as unknown as Record<string, unknown>;
      const now = new Date();
      const blob = await buildProjectArchiveBlob(c, raw, tt, { now });
      const title = (raw.meta as Record<string, unknown> | undefined)?.title;
      triggerBlobDownload(blob, projectArchiveFilename(title, now));
      toast(t('oe.zipDone'), 'Check');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h3>{t('oe.archiveH')}</h3>
      <p className="fmt-desc">{t('oe.archiveDesc')}</p>
      <div className="fmt-actions">
        <button className="tb-btn" id="btnProjectArchiveZip" type="button" disabled={busy} onClick={() => void onDownload()}>
          <Icon name="Archive" />
          {t('oe.downloadZip')}
        </button>
      </div>
    </>
  );
}
