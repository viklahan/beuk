import type * as Y from 'yjs';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useAllArrived } from './hooks';
import { arrivingWhat } from './notArrived';

/** R35a: the quiet note a display shows while a chapter's text has not arrived in this tab — "arriving" (what is
 *  shown is the book less those chapters) or "partial" (a count made without them). Nothing once all is here; it
 *  follows the arrival (useAllArrived). */
export function ArrivingNote({ ydoc, kind = 'arriving' }: { ydoc: Y.Doc | null; kind?: 'arriving' | 'partial' }) {
  const { t, lang, dir } = useLocale();
  const all = useAllArrived(ydoc);
  if (all) return null;
  const what = arrivingWhat(ydoc, t);
  if (what === null) return null;
  return (
    <p className="ms-note arriving-note" role="status" data-arriving={kind} lang={lang} dir={dir}>
      <Icon name="Info" />
      <span>{t(kind === 'partial' ? 'next.partial' : 'next.arriving', { what })}</span>
    </p>
  );
}
