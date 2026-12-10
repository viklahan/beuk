import { useMemo, useRef, useState, type CSSProperties } from 'react';
import type * as Y from 'yjs';
import type { Closure, SceneCard } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import { boardState } from '../outline/board';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { runOnBook } from '../structure/structure';

/* BEUK:scenecards — compact modal dialog opened from the editor SceneBar
   for the scene following the active scene break (`at = breakAt + 1`).
   Matches SceneDialog's modal cadence: nothing writes to the book until
   Save card or Clear card; Cancel, Escape, and backdrop leave the book
   untouched. Tags share the book's outline.tags registry via olSetSceneCard. */

type Props = { c: Closure; ydoc: Y.Doc; sectionId: unknown; at: number; onClose: () => void };
type T = (key: string, params?: Record<string, unknown>) => string;
const cssVars = (v: Record<string, string>) => v as unknown as CSSProperties;

export function SceneCardDialog({ c, ydoc, sectionId, at, onClose }: Props) {
  const { t } = useLocale();
  const tt = t as unknown as T;
  const toast = useToast();
  const tagInputRef = useRef<HTMLInputElement>(null);

  const initial = useMemo(() => {
    const st = boardState(c, ydoc);
    c.setState(st);
    const ob = c.api.olBook();
    const sec = st.sections.find((s) => s.id === sectionId);
    const cards = sec ? c.api.normalizeSceneCards(sec.sceneCards) : [];
    const card: SceneCard | null = cards.find((x) => x.at === at) ?? null;
    return { card, bookTags: ob.tags };
  }, [c, ydoc, sectionId, at]);

  const [title, setTitle] = useState(initial.card?.title ?? '');
  const [synopsis, setSynopsis] = useState(initial.card?.synopsis ?? '');
  const [status, setStatus] = useState(initial.card?.status ?? '');
  const [pov, setPov] = useState(initial.card?.pov ?? '');
  const [tags, setTags] = useState<string[]>(initial.card?.tags ? initial.card.tags.slice() : []);
  const [tagDraft, setTagDraft] = useState('');

  const statuses = c.api.OL_STATUSES;
  const colourOf = (name: string): number => {
    const k = c.api.olTagKey(name);
    const found = initial.bookTags.find((x) => c.api.olTagKey(x.name) === k);
    return found ? found.colour : 0;
  };

  const addLocalTag = (raw: string) => {
    const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!cleaned) return;
    const key = c.api.olTagKey(cleaned);
    if (!key) return;
    setTags((prev) => {
      if (prev.length >= 30 || prev.some((x) => c.api.olTagKey(x) === key)) return prev;
      return prev.concat([cleaned]);
    });
    setTagDraft('');
  };

  const removeLocalTag = (name: string) => {
    const key = c.api.olTagKey(name);
    setTags((prev) => prev.filter((x) => c.api.olTagKey(x) !== key));
    tagInputRef.current?.focus();
  };

  const save = () => {
    const finalTags = tags.slice();
    const extra = tagDraft.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (extra) {
      const k = c.api.olTagKey(extra);
      if (k && finalTags.length < 30 && !finalTags.some((x) => c.api.olTagKey(x) === k)) {
        finalTags.push(extra);
      }
    }
    const draft: Partial<SceneCard> = {
      title,
      synopsis,
      status: statuses.includes(status) ? (status as SceneCard['status']) : undefined,
      pov,
      tags: finalTags,
    };
    const normalized = c.api.normalizeSceneCard({ at, ...draft });
    runOnBook(
      c,
      ydoc,
      (st) => {
        const sec = st.sections.find((s) => s.id === sectionId);
        if (sec) c.api.olSetSceneCard(sec, at, draft);
      },
      { outline: true },
    );
    onClose();
    toast(normalized ? t('sc.saved') : t('sc.cleared'), normalized ? 'Check' : 'Trash2');
  };

  const clear = () => {
    runOnBook(
      c,
      ydoc,
      (st) => {
        const sec = st.sections.find((s) => s.id === sectionId);
        if (sec) c.api.olSetSceneCard(sec, at, null);
      },
      { outline: true },
    );
    onClose();
    toast(t('sc.cleared'), 'Trash2');
  };

  const hasContent = Boolean(initial.card || title.trim() || synopsis.trim() || status || pov.trim() || tags.length || tagDraft.trim());
  const sceneNumLabel = tt('sc.sceneNum', { n: c.api.fmtNum(at + 1) });

  return (
    <Dialog open onClose={onClose} id="modalSceneCard" z={67} labelledBy="sceneCardH">
      <h2 id="sceneCardH">
        <Icon name="StickyNote" />
        <span>{tt('sc.dialogTitle', { n: c.api.fmtNum(at + 1) })}</span>
      </h2>
      <p className="m-sub">{t('sc.dialogSub')}</p>
      <div className="form-grid" style={{ marginTop: 14 }}>
        <div className="full">
          <label className="field-lab" htmlFor="scDlgTitle">
            {t('sc.titleLabel')}
          </label>
          <input
            className="txt-input"
            id="scDlgTitle"
            type="text"
            dir="auto"
            maxLength={120}
            placeholder={t('sc.titlePh')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <label className="field-lab" htmlFor="scDlgStatus">
            {t('sc.statusLabel')}
          </label>
          <select
            className="txt-input"
            id="scDlgStatus"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {['', ...statuses].map((v) => (
              <option key={v} value={v}>
                {c.api.olStatusLabel(v)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-lab" htmlFor="scDlgPov">
            {t('sc.povLabel')}
          </label>
          <input
            className="txt-input"
            id="scDlgPov"
            type="text"
            dir="auto"
            maxLength={80}
            placeholder={t('sc.povPh')}
            value={pov}
            onChange={(e) => setPov(e.target.value)}
          />
        </div>
        <div className="full">
          <label className="field-lab" htmlFor="scDlgSyn">
            {t('sc.synLabel')}
          </label>
          <textarea
            className="txt-input sc-dlg-syn"
            id="scDlgSyn"
            dir="auto"
            rows={4}
            maxLength={4000}
            placeholder={t('sc.synPh')}
            value={synopsis}
            onChange={(e) => setSynopsis(e.target.value)}
          />
        </div>
        <div className="full">
          <label className="field-lab" htmlFor="scDlgTagIn">
            {t('sc.tagsLabel')}
          </label>
          <div className="ol-tags sc-dlg-tags">
            {tags.map((tg) => (
              <span className="ol-tag" key={tg} style={cssVars({ '--ol-tc': 'var(--ol-c' + colourOf(tg) + ')' })}>
                {tg}
                <button
                  type="button"
                  className="ol-mini ol-tagx"
                  data-scdlgtagx={tg}
                  aria-label={tt('sc.tagRemove', { tag: tg, scene: sceneNumLabel })}
                  onClick={() => removeLocalTag(tg)}
                >
                  <Icon name="X" />
                </button>
              </span>
            ))}
            <input
              ref={tagInputRef}
              className="ol-tagin"
              id="scDlgTagIn"
              type="text"
              list="scDialogTagList"
              maxLength={40}
              autoComplete="off"
              placeholder={t('ol.tagAdd')}
              aria-label={tt('sc.tagAddFor', { scene: sceneNumLabel })}
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ',') && tagDraft.trim()) {
                  e.preventDefault();
                  addLocalTag(tagDraft);
                }
              }}
              onInput={(e) => {
                const it = (e.nativeEvent as InputEvent).inputType;
                const val = e.currentTarget.value;
                if ((!it || it === 'insertReplacementText') && val.trim()) addLocalTag(val);
              }}
            />
          </div>
          <datalist id="scDialogTagList">
            {initial.bookTags.map((tg) => (
              <option key={tg.name} value={tg.name} />
            ))}
          </datalist>
        </div>
      </div>
      <div className="modal-actions">
        <button
          className="tb-btn"
          id="btnSceneCardClear"
          type="button"
          style={hasContent ? { marginInlineEnd: 'auto' } : { display: 'none', marginInlineEnd: 'auto' }}
          onClick={clear}
        >
          <Icon name="Trash2" />
          <span>{t('sc.clearCard')}</span>
        </button>
        <button className="tb-btn" id="btnCloseSceneCard" type="button" onClick={onClose}>
          {t('scene.cancel')}
        </button>
        <button className="tb-btn primary" id="btnSaveSceneCard" type="button" onClick={save}>
          <Icon name="Check" />
          <span>{t('sc.save')}</span>
        </button>
      </div>
    </Dialog>
  );
}
