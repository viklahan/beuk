import { useMemo, useState } from 'react';
import type * as Y from 'yjs';
import { closureIfLoaded, loadClosure } from '../closure/index';
import { arrivingRefusal } from '../book/notArrived';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { deskIsUntouchedSample } from '../sample/sample';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useDismissToasts, useToast } from '../shell/Toasts';
import { applyPlan, ReplaceError, undoApplied, type Applied, type Place, type Plan } from './book';
import type { DashNote } from './dash';

/* BEUK:findreplace — the preview before a replace over several chapters (Replace in all chapters…, and the em-dash
   preset in either scope). Per chapter: its name, how many places, a box that ticks or unticks all of them; per place:
   the words around it, what is there now and what it becomes, its own box, and why it starts unticked when it does
   (dash.ts notes; a change that would alter the formatting is shown and cannot be ticked). Nothing is written until
   the writer presses Replace (n). Then book.ts applyPlan: History's snapshot, one Yjs transaction per chapter, and one
   message with Undo that gives every chapter back exactly (or names those changed since). */

const NOTE: Readonly<Record<DashNote, UiKey>> = {
  lineStart: 'fr.noteLineStart',
  lineEnd: 'fr.noteLineEnd',
  quote: 'fr.noteQuote',
  open: 'fr.noteOpen',
  double: 'fr.noteDouble',
  format: 'fr.noteFormat',
  punct: 'fr.notePunct',
  digits: 'fr.noteDigits',
};
const TAG = 'findreplace';
const show = (s: string) => s.replace(/\s+/g, ' ');
/** What changes, its spaces drawn as a dot each (a struck-through space would read as a hyphen). */
const marked = (s: string) =>
  Array.from(s).map((ch, i) =>
    /\s/u.test(ch) ? (
      <span key={i} className="fr-sp">
        {'·'}
      </span>
    ) : (
      ch
    ),
  );

export function ReplacePreview({ ydoc, plan, title, what, emptyTo, onClose }: { ydoc: Y.Doc; plan: Plan; title: UiKey; what: string | null; emptyTo: boolean; onClose: () => void }) {
  const { t } = useLocale();
  const toast = useToast();
  const dismiss = useDismissToasts();
  const all = useMemo(() => plan.chapters.flatMap((c) => c.places), [plan]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(all.filter((p) => p.on).map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const can = (p: Place) => !p.unsafe;
  const set = (ids: string[], on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const n = all.filter((p) => chosen.has(p.id) && can(p)).length;
  const waiting = plan.notArrived.length > 0 ? arrivingRefusal(ydoc, t) : null;

  const run = async () => {
    const why = arrivingRefusal(ydoc, t);
    if (why) {
      onClose();
      toast(why, 'Info');
      return;
    }
    setBusy(true);
    let rec: Applied;
    const c = closureIfLoaded() ?? (await loadClosure());
    try {
      rec = applyPlan(c, ydoc, plan, chosen, deskIsUntouchedSample(c, ydoc));
    } catch (e) {
      setBusy(false);
      onClose();
      if (e instanceof ReplaceError && e.code === 'suggest') toast(t('next.rev.suggestKeepsWords'), 'Info');
      else if (e instanceof ReplaceError && e.code === 'stale') toast(t('fr.stale'), 'TriangleAlert');
      else if (e instanceof ReplaceError && e.code === 'notArrived') toast(arrivingRefusal(ydoc, t) ?? t('fr.stale'), 'Info');
      else if (e instanceof ReplaceError && e.code === 'unsafe') toast(t('fr.failed', { error: t('fr.unsafe') }), 'TriangleAlert');
      else toast(t('fr.failed', { error: e instanceof Error && e.message ? e.message : String(e) }), 'TriangleAlert');
      return;
    }
    setBusy(false);
    onClose();
    const total = rec.changes.reduce((a, x) => a + x.n, 0);
    dismiss(TAG);
    toast(t('fr.done', { n: total, chapters: rec.changes.length }), 'Replace', {
      label: t('chop.undo'),
      ms: c.api.CHOP_TOAST_MS,
      tag: TAG,
      onClick: () => {
        let r: ReturnType<typeof undoApplied>;
        try {
          r = undoApplied(c, rec);
        } catch (e) {
          if (e instanceof ReplaceError && e.code === 'suggest') return void toast(t('next.rev.suggestKeepsWords'), 'Info');
          toast(t('fr.failed', { error: e instanceof Error && e.message ? e.message : String(e) }), 'TriangleAlert');
          return;
        }
        if (!r) return;
        if (!r.changedSince.length) toast(t('chop.undone'), 'Undo2');
        else toast(t('chop.undoChanged', { name: r.changedSince.join(', '), snap: t('history.auto.replace') }), 'History');
      },
    });
  };

  return (
    <Dialog open onClose={onClose} id="modalReplace" z={70} labelledBy="frPvH" className="wide fr-preview">
      <h2 id="frPvH">{t(title)}</h2>
      <p className="m-sub">{t('fr.pvIntro')}</p>
      {what && <p className="fr-what">{what}</p>}
      {emptyTo && <p className="fr-warn">{t('fr.pvEmpty')}</p>}
      {plan.leftOut > 0 && <p className="fr-meta">{t('fr.leftOut', { n: plan.leftOut })}</p>}
      {waiting && <p className="ws-error">{waiting}</p>}
      {all.length === 0 && !waiting && <p className="ws-empty">{t('fr.pvNone')}</p>}
      {all.length > 0 && (
        <>
          <div className="ws-rename-bulk">
            <button type="button" className="ol-link" onClick={() => set(all.filter(can).map((p) => p.id), true)}>
              {t('ws.rename.all')}
            </button>
            <button type="button" className="ol-link" onClick={() => set(all.map((p) => p.id), false)}>
              {t('ws.rename.noneSel')}
            </button>
          </div>
          <div className="fr-chapters">
            {plan.chapters.map((ch) => {
              const mine = ch.places.filter(can);
              const ticked = mine.filter((p) => chosen.has(p.id)).length;
              const name = ch.title || t('side.untitled');
              return (
                <section className="fr-chapter" key={ch.key} data-key={ch.key}>
                  <label className="fr-ch-head">
                    <input
                      type="checkbox"
                      checked={ticked > 0 && ticked === mine.length}
                      ref={(el) => {
                        if (el) el.indeterminate = ticked > 0 && ticked < mine.length;
                      }}
                      disabled={!mine.length}
                      onChange={(e) => set(mine.map((p) => p.id), e.target.checked)}
                    />
                    <span className="fr-ch-name">{name}</span>
                    <span className="fr-ch-n">{ch.places.length}</span>
                  </label>
                  <ul className="ws-occ fr-occ">
                    {ch.places.map((p) => (
                      <li key={p.id} className={p.unsafe ? 'is-off' : undefined}>
                        <label>
                          <input type="checkbox" checked={chosen.has(p.id) && can(p)} disabled={!can(p)} onChange={(e) => set([p.id], e.target.checked)} />
                          <span className="ws-occ-ctx fr-ctx" dir="auto">
                            {show(p.before)}
                            <del>{marked(p.found)}</del>
                            <ins>{marked(p.to)}</ins>
                            {show(p.after)}
                          </span>
                          {(p.unsafe || p.note) && <span className="fr-note">{t(p.unsafe ? 'fr.unsafe' : NOTE[p.note!])}</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('ws.rename.cancel')}
        </button>
        <button type="button" className="tb-btn primary" id="btnDoReplace" disabled={busy || !!waiting || n === 0} onClick={() => void run()}>
          <Icon name="ReplaceAll" />
          {t('fr.pvGo', { n })}
        </button>
      </div>
    </Dialog>
  );
}
