import { useState } from 'react';
import type * as Y from 'yjs';
import type { BookTitlePlacement, ChapterTitlePlacement } from '../../../src/generators/types.js';
import { closureIfLoaded, loadClosure } from '../closure/index';
import { insertStatuses, removeInsert, restorePreview, restoreTitle, TakeBackError, undoTakeBack, type TakeBack } from '../generators/placements';
import { readGenerated } from '../generators/model';
import { autoSnapshot } from '../history/history';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { deskIsUntouchedSample } from '../sample/sample';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { suggestModeActive } from '../revision/gate';

/* The way back from what the Workshop wrote into the book (V, 2026-12-02), as "Remove from every chapter" does it
   (chapters/EveryChapter.tsx): a question first that shows exactly what will be taken out or put back; then History's
   snapshot, the change, and a message with Undo (chop.undo) for as long as 1.0's own Undo messages stay. The work is
   generators/placements.ts; this is its window. Nothing is written until the writer confirms, and the book is read
   again at that moment: if it no longer holds what the window showed, nothing is written and the message says so. */

export type TakeBackAsk =
  | { kind: 'insert'; list: 'frames' | 'imagePrompts'; itemId: string; sectionId: string; text: string; chapter: string }
  | { kind: 'title'; list: 'chapters' | 'titles'; itemId: string; placement: ChapterTitlePlacement | BookTitlePlacement };

const ERR: Readonly<Record<TakeBackError['code'], UiKey>> = { stale: 'wsremove.stale', noItem: 'wsremove.stale', gone: 'ws.err.noSection', notArrived: 'ws.err.notArrived', suggest: 'next.rev.suggestKeepsWords' };

export function TakeBackDialog({ ask, onClose, ydoc }: { ask: TakeBackAsk | null; onClose: () => void; ydoc: Y.Doc }) {
  const { t } = useLocale();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!ask) return null;
  const quoted = (v: string | null) => (v === null ? t('wsremove.none') : v);
  const snap = t('history.auto.wstakeback');
  const book = ask.kind === 'title' && ask.placement.kind === 'bookTitle';
  const rows = ask.kind === 'title' ? restorePreview(ydoc, ask.placement) : [];

  /** Whether the book still holds what this window shows (read at the moment the writer confirms). */
  const stillHolds = (): boolean => {
    if (ask.kind === 'title') return restorePreview(ydoc, ask.placement).length > 0;
    const item = ((readGenerated(ydoc)[ask.list] ?? []) as { id: string }[]).find((x) => x.id === ask.itemId);
    return !!item && insertStatuses(ydoc, item).some((s) => s.sectionId === ask.sectionId && s.text === ask.text && s.state === 'present');
  };
  const run = async () => {
    setBusy(true);
    let rec: TakeBack;
    let ms: number | undefined;
    try {
      const c = closureIfLoaded() ?? (await loadClosure());
      ms = c.api.CHOP_TOAST_MS;
      if (ask.kind === 'insert' && suggestModeActive()) throw new TakeBackError('suggest'); // BEUK:suggest, before the snapshot
      if (!stillHolds()) throw new TakeBackError('stale'); // before the snapshot: a refusal leaves History as it was
      // History keeps the book as it was first (1.0's autoSnapshot), then the change is one step
      autoSnapshot(c, ydoc, 'wstakeback', deskIsUntouchedSample(c, ydoc));
      rec = ask.kind === 'insert' ? removeInsert(ydoc, ask.list, ask.itemId, ask.sectionId, ask.text) : restoreTitle(ydoc, ask.list, ask.itemId, ask.placement);
    } catch (e) {
      setBusy(false);
      onClose();
      toast(t(e instanceof TakeBackError ? ERR[e.code] : 'ws.err.unknown'), 'TriangleAlert');
      return;
    }
    setBusy(false);
    onClose();
    const done = ask.kind === 'insert' ? t('wsremove.removed', { chapter: ask.chapter }) : t(book ? 'wsremove.restoredBook' : 'wsremove.restored');
    toast(done, ask.kind === 'insert' ? 'Eraser' : 'Check', {
      label: t('chop.undo'),
      ms,
      onClick: () => {
        if (rec.kind === 'insert' && suggestModeActive()) return void toast(t('next.rev.suggestKeepsWords'), 'Info');
        const ok = undoTakeBack(rec);
        toast(ok ? t('chop.undone') : t('wsremove.undoChanged', { snap }), ok ? 'Undo2' : 'History');
      },
    });
  };

  const heading = ask.kind === 'insert' ? t('wsremove.removeAsk', { chapter: ask.chapter }) : t(book ? 'wsremove.restoreBookAsk' : 'wsremove.restoreAsk');
  return (
    <Dialog open onClose={onClose} id="modalWsTakeBack" z={70} labelledBy="wsTakeBackH" describedBy="wsTakeBackWhat" modalStyle={{ maxWidth: 560 }}>
      <h2>
        <Icon name={ask.kind === 'insert' ? 'Eraser' : 'Undo2'} />
        <span id="wsTakeBackH">{heading}</span>
      </h2>
      <div id="wsTakeBackWhat">
        {ask.kind === 'insert' ? (
          <>
            <p className="m-sub">{t('wsremove.removeScope')}</p>
            <pre className="ws-take-block">{ask.text}</pre>
          </>
        ) : (
          <dl className="ws-take-rows">
            {rows.map((r) => (
              <div key={r.field}>
                <dt>{t(r.field === 'title' ? 'covermk.elTitle' : 'covermk.elSubtitle')}</dt>
                <dd>
                  <span className="ws-take-now">{t('wsremove.isNow', { value: quoted(r.before) })}</span>
                  <span className="ws-take-back">{t('wsremove.goesBack', { value: quoted(r.after) })}</span>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <p className="everych-warn">{t('everych.back', { snap })}</p>
      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('ws.rename.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnWsTakeBack" disabled={busy} onClick={() => void run()}>
          {ask.kind === 'insert' ? t('ws.remove') : t('wsremove.restore')}
        </button>
      </div>
    </Dialog>
  );
}
