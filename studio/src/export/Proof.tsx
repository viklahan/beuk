import { useState } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { BookViewer } from '../viewer/BookViewer';
import type { ViewMode } from '../viewer/types';

/* The proof (V, 2026-11-23: "Don't we need to show a complete book from start to end before exporting"): at the top of
   the export screen, under its title, the whole book is offered before any export. An OFFER, never a gate: nothing on
   the screen waits on it, nothing is disabled by it.

   Both buttons open the book viewer (src/viewer/, 2026-11-29; the prototype V accepted on 2026-11-28 is its bar):
   - "Read the whole book on screen" opens it as an e-book: the standalone page's own sections (1.0's
     buildStandaloneHtml), paginated in a 6-inch reader that slides from page to page;
   - "Turn the print pages" opens it as print: 1.0's own Print Interior View pages (buildPrintViewModel, pivPageEl) as
     facing spreads in their case, the cover closed first, the pages turned by a corner fold that follows the pointer.
   One switch inside goes from one to the other and keeps the place. 1.0's Print Interior View itself is unchanged and
   stays where it was, in the print section (#btnOpenSpreads). */

export function ExportProof(_props: { onBack?: () => void }) {
  const { t } = useLocale();
  const [open, setOpen] = useState<ViewMode | null>(null);
  return (
    <>
      <div className="exp-proof-txt">
        <h3>
          <Icon name="Eye" />
          {t('proof.h')}
        </h3>
        <p>{t('proof.sub')}</p>
      </div>
      <div className="fmt-actions">
        <button className="tb-btn" id="btnProofRead" type="button" onClick={() => setOpen('ebook')}>
          <Icon name="ScrollText" />
          {t('proof.read')}
        </button>
        <button className="tb-btn" id="btnProofPrint" type="button" onClick={() => setOpen('print')}>
          <Icon name="BookOpen" />
          {t('proof.print')}
        </button>
      </div>
      <BookViewer open={open !== null} mode={open ?? 'print'} onClose={() => setOpen(null)} />
    </>
  );
}
