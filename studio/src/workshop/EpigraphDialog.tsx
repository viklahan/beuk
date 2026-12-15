import type { SectionEpigraph } from '../../../src/generators/types.js';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';

/* The question before the Workshop replaces a chapter's epigraph (2026-12-11): "Attach to current chapter" on a chapter
   that already has a DIFFERENT epigraph. It shows the one there and the one coming, and says that History keeps the
   book first and Undo follows (the take-back window's words, TakeBackDialog.tsx). Nothing is written until the writer
   confirms; the panel does the write (WorkshopPanel.tsx changeEpigraph), and reads the chapter again at that moment. */

export type EpigraphAsk = { sectionId: string; chapter: string; now: SectionEpigraph; next: SectionEpigraph };

export function EpigraphDialog({ ask, onClose, onConfirm, quote }: { ask: EpigraphAsk | null; onClose: () => void; onConfirm: (ask: EpigraphAsk) => void; quote: (text: string) => string }) {
  const { t } = useLocale();
  if (!ask) return null;
  const said = (e: SectionEpigraph) => quote(e.text.trim()) + (e.attributedTo.trim() ? ' — ' + e.attributedTo.trim() : '');
  return (
    <Dialog open onClose={onClose} id="modalWsEpigraph" z={70} labelledBy="wsEpigraphH" describedBy="wsEpigraphWhat" modalStyle={{ maxWidth: 560 }}>
      <h2>
        <Icon name="Quote" />
        <span id="wsEpigraphH">{t('wsepi.replaceAsk', { chapter: ask.chapter })}</span>
      </h2>
      <div id="wsEpigraphWhat">
        <p className="m-sub">{t('wsepi.replaceScope')}</p>
        <dl className="ws-take-rows">
          <div>
            <dd>
              <span className="ws-take-now">{t('wsremove.isNow', { value: said(ask.now) })}</span>
              <span className="ws-take-back">{t('wsepi.becomes', { value: said(ask.next) })}</span>
            </dd>
          </div>
        </dl>
      </div>
      <p className="everych-warn">{t('everych.back', { snap: t('history.auto.wsepigraph') })}</p>
      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('ws.rename.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnWsEpigraph" onClick={() => onConfirm(ask)}>
          {t('wsepi.replace')}
        </button>
      </div>
    </Dialog>
  );
}
