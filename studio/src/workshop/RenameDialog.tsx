import { useEffect, useMemo, useState } from 'react';
import * as Y from 'yjs';
import { sectionByKey } from '@book/editor/index.js';
import { closureIfLoaded, loadClosure } from '../closure/index';
import { RenameError, applyRename, casesFound, characterTerms, findOccurrences, undoRename, type Occurrence, type RenameRecord } from '../generators/rename';
import { autoSnapshot } from '../history/history';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { deskIsUntouchedSample } from '../sample/sample';
import { Dialog } from '../shell/Dialog';
import { useToast } from '../shell/Toasts';
import { suggestModeActive } from '../revision/gate';

/* "Rename in the manuscript" (V's ruling, 2026-12-01): an accepted name replaces a Covenant character's name and
   aliases in the book's own text, from a list the writer sees and confirms. Each place is listed with its context and
   a tick box (all ticked to start; "Will you…" can be unticked); the cases found are shown; nothing is written until
   Rename. Then: History's snapshot, the chosen places in one step, a toast with Undo. generators/rename.ts does the
   work; this is its window. */

export type Character = { id: string; name: string; aliases: string[] };
const ERR: Readonly<Record<RenameError['code'], UiKey>> = {
  stale: 'ws.rename.stale',
  notArrived: 'ws.rename.notArrived',
  noSection: 'ws.rename.stale',
  empty: 'ws.rename.stale',
  suggest: 'next.rev.suggestKeepsWords',
};

export function RenameDialog({ open, onClose, ydoc, to, characters }: { open: boolean; onClose: () => void; ydoc: Y.Doc; to: string; characters: Character[] }) {
  const { t } = useLocale();
  const toast = useToast();
  const [entryId, setEntryId] = useState<string>(characters[0]?.id ?? '');
  const [alsoEntry, setAlsoEntry] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const entry = characters.find((c) => c.id === entryId) ?? null;
  // the search: made when the window opens or the character changes, never again behind the writer's back
  const search = useMemo(() => (open && entry ? findOccurrences(ydoc, characterTerms(entry)) : null), [open, entry, ydoc]);
  useEffect(() => {
    setChosen(new Set(search ? search.occurrences.map((o) => o.id) : []));
  }, [search]);
  useEffect(() => {
    if (open && !characters.some((c) => c.id === entryId)) setEntryId(characters[0]?.id ?? '');
  }, [open, characters, entryId]);

  const where = (o: Occurrence): string => {
    const map = sectionByKey(ydoc, o.key);
    const title = map instanceof Y.Map && typeof map.get('title') === 'string' && (map.get('title') as string).trim() ? (map.get('title') as string).trim() : o.sectionId;
    return o.field === 'title' ? t('ws.rename.inTitle', { section: title }) : o.field === 'subtitle' ? t('ws.rename.inSubtitle', { section: title }) : title;
  };
  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const run = async () => {
    if (!search || !entry) return;
    if (suggestModeActive()) {
      // BEUK:suggest: asked before History's snapshot, so a refusal leaves History as it was
      toast(t('next.rev.suggestKeepsWords'), 'Info');
      return;
    }
    setBusy(true);
    let rec: RenameRecord;
    try {
      // History keeps the book as it was before (1.0's autoSnapshot), then the rename is one step
      const c = closureIfLoaded() ?? (await loadClosure());
      autoSnapshot(c, ydoc, 'wsrename', deskIsUntouchedSample(c, ydoc));
      rec = applyRename(ydoc, search, chosen, to, alsoEntry ? entry.id : null);
    } catch (e) {
      setBusy(false);
      toast(t(e instanceof RenameError ? ERR[e.code] : 'ws.err.unknown'), 'TriangleAlert');
      return;
    }
    setBusy(false);
    onClose();
    const n = search.occurrences.filter((o) => chosen.has(o.id)).length;
    toast(t('ws.rename.done', { n }), 'Check', {
      label: t('chop.undo'),
      onClick: () => {
        if (suggestModeActive()) return void toast(t('next.rev.suggestKeepsWords'), 'Info');
        const r = undoRename(ydoc, rec);
        toast(r.changedSince.length ? t('ws.rename.undoChanged', { n: r.changedSince.length }) : t('chop.undone'), 'Undo2');
      },
    });
  };

  const occ = search?.occurrences ?? [];
  const cases = casesFound(occ);
  return (
    <Dialog open={open} onClose={onClose} id="modalWsRename" z={70} labelledBy="wsRenameH" className="wide ws-rename">
      <h2 id="wsRenameH">{t('ws.rename.title')}</h2>
      <p className="m-sub">{t('ws.rename.intro')}</p>
      <div className="ws-rename-head">
        <label>
          <span className="field-lab">{t('ws.rename.character')}</span>
          <select className="txt-input ws-ctl" value={entryId} onChange={(e) => setEntryId(e.target.value)}>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <p className="ws-meta">{t('ws.rename.to', { name: to })}</p>
        {entry && <p className="ws-meta">{t('ws.rename.terms', { list: characterTerms(entry).join(', ') })}</p>}
        {cases.length > 0 && <p className="ws-meta">{t('ws.rename.cases', { list: cases.map((c) => `${c.found} ×${c.n}`).join(', ') })}</p>}
      </div>
      {search && search.notArrived.length > 0 && <p className="ws-error">{t('ws.rename.notArrived')}</p>}
      {search && occ.length === 0 && search.notArrived.length === 0 && <p className="ws-empty">{t('ws.rename.none')}</p>}
      {occ.length > 0 && (
        <>
          <div className="ws-rename-bulk">
            <button type="button" className="ol-link" onClick={() => setChosen(new Set(occ.map((o) => o.id)))}>
              {t('ws.rename.all')}
            </button>
            <button type="button" className="ol-link" onClick={() => setChosen(new Set())}>
              {t('ws.rename.noneSel')}
            </button>
          </div>
          <ul className="ws-occ" aria-labelledby="wsRenameH">
            {occ.map((o) => (
              <li key={o.id}>
                <label>
                  <input type="checkbox" checked={chosen.has(o.id)} onChange={() => toggle(o.id)} />
                  <span className="ws-occ-where">{where(o)}</span>
                  <span className="ws-occ-ctx">
                    {o.before.length ? '…' + o.before.replace(/\s+/g, ' ') : ''}
                    <mark>{o.found}</mark>
                    {o.after.length ? o.after.replace(/\s+/g, ' ') + '…' : ''}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {entry && (
        <label className="ws-rename-entry">
          <input type="checkbox" checked={alsoEntry} onChange={(e) => setAlsoEntry(e.target.checked)} />
          <span>{t('ws.rename.entry', { name: to })}</span>
        </label>
      )}
      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('ws.rename.cancel')}
        </button>
        <button
          type="button"
          className="tb-btn primary"
          disabled={busy || !search || search.notArrived.length > 0 || (chosen.size === 0 && !alsoEntry)}
          onClick={() => void run()}
        >
          {t('ws.rename.go', { n: chosen.size })}
        </button>
      </div>
    </Dialog>
  );
}
