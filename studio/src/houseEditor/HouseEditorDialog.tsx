/**
 * The house editor room: Flags, Marks & Voice (Secrets, Injuries, Objects, Gone, Voice notes),
 * Counts (Filters, Voices, Pacing, Presence), Put away, and optional dormant local model panel
 * (renders nothing when the manifest is empty).
 *
 * All UI copy reaches the screen solely through literal `ared.*` string keys.
 */

import React, { useMemo, useState } from 'react';
import {
  ALWAYS_KINDS,
  INJURY_PARTS,
  type AlwaysDismissal,
  type ContractionPreference,
  type CovenantCharacter,
  type DismissReason,
  type Dismissal,
  type Flag,
  type FlagBasis,
  type GoneMark,
  type InjuryMark,
  type InjuryPart,
  type Kind,
  type MetaHouseEditor,
  type ObjectMark,
  type ReadOutput,
  type SecretMark,
  type SectionInput,
  type VoiceNote,
  addAlwaysDismissed,
  normalizeHouseEditor,
  readAlwaysDismissed,
  removeAlwaysDismissed,
  shouldOfferNeverFirst,
} from './store.ts';
import { buildFilterCut, pick } from './rules.ts';
import { hashText } from './text.ts';

export type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export interface ModelPanelState {
  /** Must be false whenever manifest is empty; when false, nothing renders about a model. */
  available: boolean;
  downloaded: boolean;
  downloading: boolean;
  running: boolean;
  paused: boolean;
  sizeLabel: string;
  credit: string;
  progressDone: number;
  progressTotal: number;
  error?: string;
  onDownload?: () => void;
  onRemove?: () => void;
  onStart?: () => void;
  onPause?: () => void;
  onResume?: () => void;
}

export interface HouseEditorDialogProps {
  open: boolean;
  onClose: () => void;
  readOnly?: boolean;
  t: TranslateFn;
  sections: SectionInput[];
  activeSectionId?: string;
  characters: CovenantCharacter[];
  meta?: MetaHouseEditor;
  reading: ReadOutput;
  onUpdateMeta: (next: MetaHouseEditor | undefined) => void;
  onJumpTo?: (sec: string, s: number, e: number) => void;
  onSuggestCut?: (flag: Flag) => void;
  modelPanel?: ModelPanelState;
}

/** Literal string key table for kinds (never concatenate keys dynamically). */
const KIND_LABEL_KEY: Record<Kind, string> = {
  leftover: 'ared.kind.leftover',
  secret: 'ared.kind.secret',
  hardRule: 'ared.kind.hardRule',
  object: 'ared.kind.object',
  injury: 'ared.kind.injury',
  gone: 'ared.kind.gone',
  position: 'ared.kind.position',
  met: 'ared.kind.met',
  clock: 'ared.kind.clock',
  travel: 'ared.kind.travel',
  age: 'ared.kind.age',
  pov: 'ared.kind.pov',
  setup: 'ared.kind.setup',
  anachronism: 'ared.kind.anachronism',
  sensitivity: 'ared.kind.sensitivity',
  doubled: 'ared.kind.doubled',
  voice: 'ared.kind.voice',
  opening: 'ared.kind.opening',
  beat: 'ared.kind.beat',
  described: 'ared.kind.described',
  opener: 'ared.kind.opener',
  repeat: 'ared.kind.repeat',
  pacing: 'ared.kind.pacing',
  filter: 'ared.kind.filter',
};

/** Literal string key table for dismissal reasons. */
const REASON_LABEL_KEY: Record<DismissReason, string> = {
  meant: 'ared.reason.meant',
  voice: 'ared.reason.voice',
  fixed: 'ared.reason.fixed',
};

/** Literal string key table for injury body parts. */
const PART_LABEL_KEY: Record<InjuryPart, string> = {
  hand: 'ared.part.hand',
  wrist: 'ared.part.wrist',
  arm: 'ared.part.arm',
  shoulder: 'ared.part.shoulder',
  foot: 'ared.part.foot',
  ankle: 'ared.part.ankle',
  leg: 'ared.part.leg',
  knee: 'ared.part.knee',
};

type TabId = 'flags' | 'marks' | 'counts' | 'putaway';

function formatBasisPlain(basis: FlagBasis, t: TranslateFn): string {
  const parts: string[] = [t('ared.why.rule', { rule: basis.rule })];
  if (basis.covenant && basis.covenant.length > 0) {
    const names = basis.covenant
      .map((c) => `${c.name ?? c.id} (${c.fingerprint})`)
      .join(', ');
    parts.push(t('ared.why.covenant', { entries: names }));
  }
  if (basis.modelRevision) {
    parts.push(t('ared.why.model', { rev: basis.modelRevision }));
  }
  return parts.join(' · ');
}

export const HouseEditorDialog: React.FC<HouseEditorDialogProps> = ({
  open,
  onClose,
  readOnly = false,
  t,
  sections,
  activeSectionId,
  characters,
  meta,
  reading,
  onUpdateMeta,
  onJumpTo,
  onSuggestCut,
  modelPanel,
}) => {
  const [tab, setTab] = useState<TabId>('flags');
  const [scopeCurrentSec, setScopeCurrentSec] = useState<boolean>(false);
  const [alwaysList, setAlwaysList] = useState<AlwaysDismissal[]>(() => readAlwaysDismissed());
  const [pendingReason, setPendingReason] = useState<{
    scope: 'book' | 'always';
    id: string;
    label: string;
  } | null>(null);
  const [suggestedIds, setSuggestedIds] = useState<Record<string, boolean>>({});

  // Marks form state (only used when !readOnly)
  const [injuryWho, setInjuryWho] = useState<string>(characters[0]?.id ?? '');
  const [injuryPart, setInjuryPart] = useState<InjuryPart>('hand');
  const [injuryFromSec, setInjuryFromSec] = useState<string>(activeSectionId ?? sections[0]?.id ?? '');
  const [injuryFromQuote, setInjuryFromQuote] = useState<string>('');
  const [injuryUntilSec, setInjuryUntilSec] = useState<string>('');

  const [objName, setObjName] = useState<string>('');
  const [objWords, setObjWords] = useState<string>('');
  const [objForbidden, setObjForbidden] = useState<string>('');
  const [objWho, setObjWho] = useState<string>(characters[0]?.id ?? '');
  const [objFromSec, setObjFromSec] = useState<string>(activeSectionId ?? sections[0]?.id ?? '');
  const [objFromQuote, setObjFromQuote] = useState<string>('');

  const [goneWho, setGoneWho] = useState<string>(characters[0]?.id ?? '');
  const [goneFromSec, setGoneFromSec] = useState<string>(activeSectionId ?? sections[0]?.id ?? '');
  const [goneFromQuote, setGoneFromQuote] = useState<string>('');

  const [voiceWho, setVoiceWho] = useState<string>(characters[0]?.id ?? '');
  const [voicePref, setVoicePref] = useState<ContractionPreference>('either');
  const [voiceNever, setVoiceNever] = useState<string>('');

  const currentMeta: MetaHouseEditor = useMemo(
    () => ({
      dismissed: meta?.dismissed ?? [],
      secrets: meta?.secrets ?? [],
      injuries: meta?.injuries ?? [],
      objects: meta?.objects ?? [],
      gone: meta?.gone ?? [],
      voiceNotes: meta?.voiceNotes ?? [],
    }),
    [meta],
  );

  const visibleFlags = useMemo(
    () =>
      pick(
        reading.flags,
        currentMeta.dismissed,
        scopeCurrentSec ? activeSectionId : undefined,
        alwaysList,
      ),
    [reading.flags, currentMeta.dismissed, scopeCurrentSec, activeSectionId, alwaysList],
  );

  const sectionContentById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sections) map.set(s.id, s.content);
    return map;
  }, [sections]);

  if (!open) return null;

  const commitMeta = (next: MetaHouseEditor) => {
    if (readOnly) return;
    onUpdateMeta(normalizeHouseEditor(next));
  };

  const dismissFlag = (flag: Flag, scope: 'passage' | 'book' | 'always') => {
    if (readOnly) return;
    const nowIso = new Date().toISOString();

    if (scope === 'always' && ALWAYS_KINDS.has(flag.kind)) {
      const id = `always_${flag.kind}_${Date.now()}`;
      const next = addAlwaysDismissed({
        id,
        kind: flag.kind as AlwaysDismissal['kind'],
        key: flag.key,
        basis: flag.basis,
        at: nowIso,
      });
      setAlwaysList(next);
      setPendingReason({ scope: 'always', id, label: flag.title });
      return;
    }

    const id = `dis_${flag.kind}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: Dismissal = {
      id,
      kind: flag.kind,
      key: flag.key,
      sec: scope === 'passage' ? flag.sec : undefined,
      quote: scope === 'passage' ? flag.quote : undefined,
      passageHash: scope === 'passage' ? hashText(flag.quote.trim()) : undefined,
      basis: flag.basis,
      at: nowIso,
    };
    commitMeta({
      ...currentMeta,
      dismissed: [...currentMeta.dismissed, entry],
    });
    setPendingReason({ scope: 'book', id, label: flag.title });
  };

  const attachReason = (reason: DismissReason) => {
    if (!pendingReason || readOnly) return;
    if (pendingReason.scope === 'always') {
      const updated = alwaysList.map((a) =>
        a.id === pendingReason.id ? { ...a, reason } : a,
      );
      setAlwaysList(updated);
      // Persist updated reason via remove/re-add or direct helper
      const hit = updated.find((a) => a.id === pendingReason.id);
      if (hit) {
        addAlwaysDismissed(hit);
      }
    } else {
      commitMeta({
        ...currentMeta,
        dismissed: currentMeta.dismissed.map((d) =>
          d.id === pendingReason.id ? { ...d, reason } : d,
        ),
      });
    }
    setPendingReason(null);
  };

  const bringBackBookDismissal = (id: string) => {
    if (readOnly) return;
    commitMeta({
      ...currentMeta,
      dismissed: currentMeta.dismissed.filter((d) => d.id !== id),
    });
  };

  const bringBackAlways = (id: string) => {
    if (readOnly) return;
    setAlwaysList(removeAlwaysDismissed(id));
  };

  const handleSuggestCut = (flag: Flag) => {
    if (readOnly || !onSuggestCut) return;
    onSuggestCut(flag);
    setSuggestedIds((prev) => ({ ...prev, [flag.id]: true }));
  };

  const addInjury = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const ch = characters.find((c) => c.id === injuryWho);
    if (!ch || !injuryFromSec) return;
    const nextMark: InjuryMark = {
      id: `inj_${Date.now()}`,
      who: ch.id,
      name: ch.name,
      part: injuryPart,
      from: { sec: injuryFromSec, quote: injuryFromQuote.trim() || undefined },
      until: injuryUntilSec ? { sec: injuryUntilSec } : null,
    };
    commitMeta({
      ...currentMeta,
      injuries: [...(currentMeta.injuries ?? []), nextMark],
    });
    setInjuryFromQuote('');
  };

  const removeInjury = (id: string) => {
    if (readOnly) return;
    commitMeta({
      ...currentMeta,
      injuries: (currentMeta.injuries ?? []).filter((m) => m.id !== id),
    });
  };

  const addObjectMark = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const ch = characters.find((c) => c.id === objWho);
    const words = objWords
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    if (!ch || !objName.trim() || words.length === 0 || !objFromSec) return;
    const forbidden = objForbidden
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    const nextMark: ObjectMark = {
      id: `obj_${Date.now()}`,
      name: objName.trim(),
      words,
      forbiddenWords: forbidden.length ? forbidden : undefined,
      who: ch.id,
      whoName: ch.name,
      from: { sec: objFromSec, quote: objFromQuote.trim() || undefined },
      until: null,
    };
    commitMeta({
      ...currentMeta,
      objects: [...(currentMeta.objects ?? []), nextMark],
    });
    setObjName('');
    setObjWords('');
    setObjForbidden('');
    setObjFromQuote('');
  };

  const removeObjectMark = (id: string) => {
    if (readOnly) return;
    commitMeta({
      ...currentMeta,
      objects: (currentMeta.objects ?? []).filter((m) => m.id !== id),
    });
  };

  const addGoneMark = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const ch = characters.find((c) => c.id === goneWho);
    if (!ch || !goneFromSec) return;
    const nextMark: GoneMark = {
      id: `gone_${Date.now()}`,
      who: ch.id,
      name: ch.name,
      from: { sec: goneFromSec, quote: goneFromQuote.trim() || undefined },
      until: null,
    };
    commitMeta({
      ...currentMeta,
      gone: [...(currentMeta.gone ?? []), nextMark],
    });
    setGoneFromQuote('');
  };

  const removeGoneMark = (id: string) => {
    if (readOnly) return;
    commitMeta({
      ...currentMeta,
      gone: (currentMeta.gone ?? []).filter((m) => m.id !== id),
    });
  };

  const saveVoiceNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const ch = characters.find((c) => c.id === voiceWho);
    if (!ch) return;
    const neverSays = voiceNever
      .split(',')
      .map((w) => w.trim())
      .filter(Boolean);
    const others = (currentMeta.voiceNotes ?? []).filter((n) => n.who !== ch.id);
    const nextNote: VoiceNote = {
      id: `vn_${ch.id}`,
      who: ch.id,
      name: ch.name,
      contractions: voicePref,
      neverSays,
    };
    commitMeta({
      ...currentMeta,
      voiceNotes: [...others, nextNote],
    });
    setVoiceNever('');
  };

  const removeVoiceNote = (id: string) => {
    if (readOnly) return;
    commitMeta({
      ...currentMeta,
      voiceNotes: (currentMeta.voiceNotes ?? []).filter((n) => n.id !== id),
    });
  };

  return (
    <div className="he-backdrop" role="dialog" aria-modal="true" aria-label={t('ared.title')}>
      <div className="he-dialog">
        <header className="he-header">
          <div>
            <h2 className="he-title">{t('ared.title')}</h2>
            <p className="he-subtitle">{t('ared.subtitle')}</p>
          </div>
          <button type="button" className="he-close" onClick={onClose} aria-label={t('ared.close')}>
            ×
          </button>
        </header>

        <nav className="he-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'flags'}
            className={`he-tab ${tab === 'flags' ? 'is-active' : ''}`}
            onClick={() => setTab('flags')}
          >
            {t('ared.tab.flags')} ({visibleFlags.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'marks'}
            className={`he-tab ${tab === 'marks' ? 'is-active' : ''}`}
            onClick={() => setTab('marks')}
          >
            {t('ared.tab.marks')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'counts'}
            className={`he-tab ${tab === 'counts' ? 'is-active' : ''}`}
            onClick={() => setTab('counts')}
          >
            {t('ared.tab.counts')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'putaway'}
            className={`he-tab ${tab === 'putaway' ? 'is-active' : ''}`}
            onClick={() => setTab('putaway')}
          >
            {t('ared.tab.putaway')} ({currentMeta.dismissed.length + alwaysList.length})
          </button>
        </nav>

        <div className="he-body">
          {/* Dormant model bar: renders NOTHING AT ALL when manifest is empty */}
          {modelPanel && modelPanel.available && (
            <section className="he-model-bar" aria-label={t('ared.model.heading')}>
              <div className="he-model-row">
                <div>
                  <strong>{t('ared.model.heading')}</strong>
                  <span className="he-muted"> · {modelPanel.sizeLabel}</span>
                </div>
                <div className="he-model-actions">
                  {!modelPanel.downloaded && !modelPanel.downloading && (
                    <button type="button" className="he-btn he-btn-primary" onClick={modelPanel.onDownload}>
                      {t('ared.model.download')}
                    </button>
                  )}
                  {modelPanel.downloaded && !modelPanel.running && (
                    <button type="button" className="he-btn he-btn-primary" onClick={modelPanel.onStart}>
                      {t('ared.model.read')}
                    </button>
                  )}
                  {modelPanel.running && !modelPanel.paused && (
                    <button type="button" className="he-btn" onClick={modelPanel.onPause}>
                      {t('ared.model.stop')}
                    </button>
                  )}
                  {modelPanel.running && modelPanel.paused && (
                    <button type="button" className="he-btn he-btn-primary" onClick={modelPanel.onResume}>
                      {t('ared.model.resume')}
                    </button>
                  )}
                  {modelPanel.downloaded && (
                    <button type="button" className="he-btn he-btn-ghost" onClick={modelPanel.onRemove}>
                      {t('ared.model.remove')}
                    </button>
                  )}
                </div>
              </div>
              {modelPanel.running && (
                <p className="he-model-progress">
                  {t('ared.model.progress', {
                    done: modelPanel.progressDone,
                    total: modelPanel.progressTotal,
                  })}
                </p>
              )}
              {modelPanel.credit && <p className="he-model-credit">{modelPanel.credit}</p>}
              {modelPanel.error && <p className="he-error">{modelPanel.error}</p>}
            </section>
          )}

          {tab === 'flags' && (
            <div className="he-section">
              {activeSectionId && (
                <div className="he-scope-row">
                  <label className="he-check-label">
                    <input
                      type="checkbox"
                      checked={scopeCurrentSec}
                      onChange={(e) => setScopeCurrentSec(e.target.checked)}
                    />
                    {t('ared.scope.chapter')}
                  </label>
                </div>
              )}

              {/* Optional one-tap reason bar after a one-tap dismissal (Part 1.1) */}
              {!readOnly && pendingReason && (
                <div className="he-reason-bar" role="status">
                  <span>{t('ared.reason.prompt')}</span>
                  <div className="he-reason-actions">
                    <button type="button" className="he-btn he-btn-sm" onClick={() => attachReason('meant')}>
                      {t(REASON_LABEL_KEY.meant)}
                    </button>
                    <button type="button" className="he-btn he-btn-sm" onClick={() => attachReason('voice')}>
                      {t(REASON_LABEL_KEY.voice)}
                    </button>
                    <button type="button" className="he-btn he-btn-sm" onClick={() => attachReason('fixed')}>
                      {t(REASON_LABEL_KEY.fixed)}
                    </button>
                    <button
                      type="button"
                      className="he-btn he-btn-ghost he-btn-sm"
                      onClick={() => setPendingReason(null)}
                    >
                      {t('ared.reason.skip')}
                    </button>
                  </div>
                </div>
              )}

              {visibleFlags.length === 0 ? (
                <p className="he-empty">{t('ared.empty')}</p>
              ) : (
                <ul className="he-flag-list">
                  {visibleFlags.map((flag) => {
                    const offerNeverFirst = shouldOfferNeverFirst(
                      currentMeta.dismissed,
                      flag.kind,
                      flag.key,
                    );
                    const secContent = sectionContentById.get(flag.sec) ?? '';
                    const cutPlan =
                      !readOnly && onSuggestCut
                        ? buildFilterCut(flag, secContent)
                        : null;
                    const alreadySuggested = Boolean(suggestedIds[flag.id]);

                    return (
                      <li key={flag.id} className="he-flag-card">
                        <div className="he-flag-meta">
                          <span className="he-kind">{t(KIND_LABEL_KEY[flag.kind])}</span>
                          <span className="he-place">{flag.secTitle}</span>
                        </div>
                        <h3 className="he-flag-title">{flag.title}</h3>
                        <p className="he-flag-detail">{flag.detail}</p>
                        <blockquote className="he-quote">{flag.quote}</blockquote>
                        {flag.secondPassage && (
                          <blockquote className="he-quote he-quote-second">
                            <strong>{flag.secondPassage.secTitle}:</strong> {flag.secondPassage.quote}
                          </blockquote>
                        )}

                        {/* Part 1.4: Closed "Why this?" audit trail disclosure */}
                        <details className="he-why">
                          <summary>{t('ared.why.summary')}</summary>
                          <p className="he-why-body">{formatBasisPlain(flag.basis, t)}</p>
                        </details>

                        <div className="he-flag-actions">
                          {onJumpTo && (
                            <button
                              type="button"
                              className="he-btn he-btn-ghost"
                              onClick={() => onJumpTo(flag.sec, flag.s, flag.e)}
                            >
                              {t('ared.action.go')}
                            </button>
                          )}
                          {onJumpTo && flag.secondPassage && (
                            <button
                              type="button"
                              className="he-btn he-btn-ghost"
                              onClick={() =>
                                onJumpTo(
                                  flag.secondPassage!.sec,
                                  flag.secondPassage!.s,
                                  flag.secondPassage!.e,
                                )
                              }
                            >
                              {t('ared.action.goEarlier')}
                            </button>
                          )}

                          {/* Part 1.5: Suggest the cut (hidden when readOnly or ineligible) */}
                          {!readOnly && cutPlan && (
                            <button
                              type="button"
                              className="he-btn he-btn-primary"
                              disabled={alreadySuggested}
                              onClick={() => handleSuggestCut(flag)}
                            >
                              {alreadySuggested ? t('ared.action.suggested') : t('ared.action.suggestCut')}
                            </button>
                          )}

                          {/* Part 1.1, 1.2, 1.3: Dismissal controls (hidden when readOnly) */}
                          {!readOnly && (
                            <>
                              {offerNeverFirst ? (
                                <>
                                  <button
                                    type="button"
                                    className="he-btn he-btn-secondary"
                                    onClick={() => dismissFlag(flag, 'book')}
                                  >
                                    {t('ared.action.neverBook')}
                                  </button>
                                  <button
                                    type="button"
                                    className="he-btn"
                                    onClick={() => dismissFlag(flag, 'passage')}
                                  >
                                    {t('ared.action.leaveOne')}
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="he-btn"
                                    onClick={() => dismissFlag(flag, 'passage')}
                                  >
                                    {t('ared.action.leaveOne')}
                                  </button>
                                  <button
                                    type="button"
                                    className="he-btn"
                                    onClick={() => dismissFlag(flag, 'book')}
                                  >
                                    {t('ared.action.neverBook')}
                                  </button>
                                </>
                              )}

                              {ALWAYS_KINDS.has(flag.kind) && (
                                <button
                                  type="button"
                                  className="he-btn he-btn-ghost"
                                  onClick={() => dismissFlag(flag, 'always')}
                                >
                                  {t('ared.action.alwaysDevice')}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {tab === 'marks' && (
            <div className="he-section he-marks-grid">
              {/* Voice notes (Part 1.6) */}
              <section className="he-mark-group">
                <h3>{t('ared.marks.voice')}</h3>
                {(currentMeta.voiceNotes ?? []).length === 0 ? (
                  <p className="he-muted">{t('ared.marks.empty')}</p>
                ) : (
                  <ul className="he-simple-list">
                    {(currentMeta.voiceNotes ?? []).map((vn) => (
                      <li key={vn.id}>
                        <span>
                          <strong>{vn.name}</strong> · {vn.contractions}
                          {vn.neverSays.length > 0 ? ` · never says: ${vn.neverSays.join(', ')}` : ''}
                        </span>
                        {!readOnly && (
                          <button type="button" className="he-btn he-btn-ghost he-btn-sm" onClick={() => removeVoiceNote(vn.id)}>
                            {t('ared.action.remove')}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!readOnly && characters.length > 0 && (
                  <form className="he-inline-form" onSubmit={saveVoiceNote}>
                    <select value={voiceWho} onChange={(e) => setVoiceWho(e.target.value)}>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select
                      value={voicePref}
                      onChange={(e) => setVoicePref(e.target.value as ContractionPreference)}
                    >
                      <option value="either">{t('ared.voice.either')}</option>
                      <option value="always">{t('ared.voice.always')}</option>
                      <option value="never">{t('ared.voice.never')}</option>
                    </select>
                    <input
                      type="text"
                      value={voiceNever}
                      onChange={(e) => setVoiceNever(e.target.value)}
                      placeholder={t('ared.voice.neverSaysPlaceholder')}
                    />
                    <button type="submit" className="he-btn">{t('ared.action.save')}</button>
                  </form>
                )}
              </section>

              {/* Injuries (Part 1.7) */}
              <section className="he-mark-group">
                <h3>{t('ared.marks.injuries')}</h3>
                {(currentMeta.injuries ?? []).length === 0 ? (
                  <p className="he-muted">{t('ared.marks.empty')}</p>
                ) : (
                  <ul className="he-simple-list">
                    {(currentMeta.injuries ?? []).map((inj) => (
                      <li key={inj.id}>
                        <span>
                          <strong>{inj.name}</strong> · {t(PART_LABEL_KEY[inj.part])}
                        </span>
                        {!readOnly && (
                          <button type="button" className="he-btn he-btn-ghost he-btn-sm" onClick={() => removeInjury(inj.id)}>
                            {t('ared.action.remove')}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!readOnly && characters.length > 0 && (
                  <form className="he-inline-form" onSubmit={addInjury}>
                    <select value={injuryWho} onChange={(e) => setInjuryWho(e.target.value)}>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select
                      value={injuryPart}
                      onChange={(e) => setInjuryPart(e.target.value as InjuryPart)}
                    >
                      {INJURY_PARTS.map((p) => (
                        <option key={p} value={p}>{t(PART_LABEL_KEY[p])}</option>
                      ))}
                    </select>
                    <select value={injuryFromSec} onChange={(e) => setInjuryFromSec(e.target.value)}>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={injuryFromQuote}
                      onChange={(e) => setInjuryFromQuote(e.target.value)}
                      placeholder={t('ared.marks.quotePlaceholder')}
                    />
                    <select value={injuryUntilSec} onChange={(e) => setInjuryUntilSec(e.target.value)}>
                      <option value="">{t('ared.marks.neverHealed')}</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                    <button type="submit" className="he-btn">{t('ared.action.add')}</button>
                  </form>
                )}
              </section>

              {/* Objects (Part 1.7) */}
              <section className="he-mark-group">
                <h3>{t('ared.marks.objects')}</h3>
                {(currentMeta.objects ?? []).length === 0 ? (
                  <p className="he-muted">{t('ared.marks.empty')}</p>
                ) : (
                  <ul className="he-simple-list">
                    {(currentMeta.objects ?? []).map((obj) => (
                      <li key={obj.id}>
                        <span>
                          <strong>{obj.name}</strong> ({obj.words.join(', ')}) · {obj.whoName}
                        </span>
                        {!readOnly && (
                          <button type="button" className="he-btn he-btn-ghost he-btn-sm" onClick={() => removeObjectMark(obj.id)}>
                            {t('ared.action.remove')}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!readOnly && characters.length > 0 && (
                  <form className="he-inline-form" onSubmit={addObjectMark}>
                    <input
                      type="text"
                      value={objName}
                      onChange={(e) => setObjName(e.target.value)}
                      placeholder={t('ared.marks.objectName')}
                    />
                    <input
                      type="text"
                      value={objWords}
                      onChange={(e) => setObjWords(e.target.value)}
                      placeholder={t('ared.marks.objectWords')}
                    />
                    <input
                      type="text"
                      value={objForbidden}
                      onChange={(e) => setObjForbidden(e.target.value)}
                      placeholder={t('ared.marks.objectForbidden')}
                    />
                    <select value={objWho} onChange={(e) => setObjWho(e.target.value)}>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select value={objFromSec} onChange={(e) => setObjFromSec(e.target.value)}>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={objFromQuote}
                      onChange={(e) => setObjFromQuote(e.target.value)}
                      placeholder={t('ared.marks.quotePlaceholder')}
                    />
                    <button type="submit" className="he-btn">{t('ared.action.add')}</button>
                  </form>
                )}
              </section>

              {/* Someone who is gone (Part 1.13) */}
              <section className="he-mark-group">
                <h3>{t('ared.marks.gone')}</h3>
                {(currentMeta.gone ?? []).length === 0 ? (
                  <p className="he-muted">{t('ared.marks.empty')}</p>
                ) : (
                  <ul className="he-simple-list">
                    {(currentMeta.gone ?? []).map((g) => (
                      <li key={g.id}>
                        <span><strong>{g.name}</strong></span>
                        {!readOnly && (
                          <button type="button" className="he-btn he-btn-ghost he-btn-sm" onClick={() => removeGoneMark(g.id)}>
                            {t('ared.action.remove')}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {!readOnly && characters.length > 0 && (
                  <form className="he-inline-form" onSubmit={addGoneMark}>
                    <select value={goneWho} onChange={(e) => setGoneWho(e.target.value)}>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                    <select value={goneFromSec} onChange={(e) => setGoneFromSec(e.target.value)}>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>{s.title}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={goneFromQuote}
                      onChange={(e) => setGoneFromQuote(e.target.value)}
                      placeholder={t('ared.marks.quotePlaceholder')}
                    />
                    <button type="submit" className="he-btn">{t('ared.action.add')}</button>
                  </form>
                )}
              </section>
            </div>
          )}

          {tab === 'counts' && (
            <div className="he-section he-counts-stack">
              {/* Filter counts */}
              <section>
                <h3>{t('ared.counts.filters')}</h3>
                <table className="he-table">
                  <thead>
                    <tr>
                      <th>{t('ared.counts.word')}</th>
                      <th>{t('ared.counts.times')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reading.filters.map((f) => (
                      <tr key={f.word}>
                        <td>{f.word}</td>
                        <td className="he-num">{f.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Part 1.10: Scene pacing counts */}
              <section>
                <h3>{t('ared.counts.pacing')}</h3>
                <table className="he-table">
                  <thead>
                    <tr>
                      <th>{t('ared.counts.chapter')}</th>
                      <th>{t('ared.counts.scene')}</th>
                      <th>{t('ared.counts.words')}</th>
                      <th>{t('ared.counts.dialogue')}</th>
                      <th>{t('ared.counts.tags')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reading.pacing.map((row) => (
                      <tr key={`${row.sec}_${row.sceneNumber}`}>
                        <td>{row.secTitle}</td>
                        <td className="he-num">{row.sceneNumber}</td>
                        <td className="he-num">{row.words}</td>
                        <td className="he-num">{Math.round(row.dialogueShare * 100)}%</td>
                        <td>{row.tags.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Part 1.17: Who is where */}
              <section>
                <h3>{t('ared.counts.presence')}</h3>
                <div className="he-table-scroll">
                  <table className="he-table">
                    <thead>
                      <tr>
                        <th>{t('ared.counts.character')}</th>
                        {sections.map((s) => (
                          <th key={s.id}>{s.title}</th>
                        ))}
                        <th>{t('ared.counts.total')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reading.presence.map((row) => (
                        <tr key={row.who || row.name}>
                          <td><strong>{row.name}</strong></td>
                          {sections.map((s) => {
                            const n = row.bySection[s.id] ?? 0;
                            return (
                              <td key={s.id} className={`he-num ${n === 0 ? 'he-zero' : ''}`}>
                                {n === 0 ? '·' : n}
                              </td>
                            );
                          })}
                          <td className="he-num"><strong>{row.total}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {tab === 'putaway' && (
            <div className="he-section">
              <h3>{t('ared.putaway.thisBook')}</h3>
              {currentMeta.dismissed.length === 0 ? (
                <p className="he-muted">{t('ared.putaway.none')}</p>
              ) : (
                <ul className="he-simple-list">
                  {currentMeta.dismissed.map((d) => (
                    <li key={d.id}>
                      <div>
                        <strong>{t(KIND_LABEL_KEY[d.kind])}</strong> · {d.key}
                        {d.reason && <span className="he-muted"> · {t(REASON_LABEL_KEY[d.reason])}</span>}
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          className="he-btn he-btn-sm"
                          onClick={() => bringBackBookDismissal(d.id)}
                        >
                          {t('ared.action.bringBack')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <h3>{t('ared.putaway.allBooks')}</h3>
              {alwaysList.length === 0 ? (
                <p className="he-muted">{t('ared.putaway.none')}</p>
              ) : (
                <ul className="he-simple-list">
                  {alwaysList.map((a) => (
                    <li key={a.id}>
                      <div>
                        <strong>{t(KIND_LABEL_KEY[a.kind])}</strong> · {a.key}
                        {a.reason && <span className="he-muted"> · {t(REASON_LABEL_KEY[a.reason])}</span>}
                      </div>
                      {!readOnly && (
                        <button
                          type="button"
                          className="he-btn he-btn-sm"
                          onClick={() => bringBackAlways(a.id)}
                        >
                          {t('ared.action.bringBack')}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
