import React, { useMemo, useState } from 'react';
import type * as Y from 'yjs';
import type { BookV1 } from '../../../src/book/schema.js';
import {
  BOOK_LANGUAGES,
  BOOK_LANGUAGE_NAMES,
  PROMPT_SUGGESTIONS,
  type BookLanguage,
  type BookTitleItem,
  type ChapterNameItem,
  type ChapterStyle,
  type EpigraphItem,
  type FrameItem,
  type FrameKind,
  type GenerateKind,
  type GenerateRequest,
  type GeneratedBookData,
  type GeneratedItem,
  type ImageMedium,
  type ImagePromptItem,
  type ImageUse,
  type NameGender,
  type NameItem,
  type NameKind,
  type PromptItem,
  type PromptKind,
  type PromptSuggestion,
  type TitleStyle,
} from '../../../src/generators/types.js';
import {
  extractNameParts,
  generateDeterministic,
  type NameExclusionSet,
} from '../generators/deterministic.js';
import {
  ERA_PRESETS,
  ERA_RULESETS,
  EUROPEAN_VICTORIAN_HONORIFICS,
  detectEraProfile,
} from '../generators/eras.js';
import {
  acceptBookTitle,
  acceptChapterName,
  acceptEpigraph,
  acceptFrame,
  acceptImagePrompt,
  acceptName,
  acceptPrompt,
  applyBookTitle,
  applyChapterTitle,
  bindCharacterName,
  insertFrameIntoSection,
  insertImagePromptIntoSection,
  removeAcceptedItem,
  saveBookTitleToNotebook,
  saveImagePromptToNotebook,
  savePromptToNotebook,
  setSectionEpigraph,
} from '../generators/model.js';
import { tWorkshop, type WorkshopUiLang } from './strings.js';

export interface WorkshopPanelProps {
  ydoc: Y.Doc;
  book: BookV1;
  activeSectionId: string | null;
  uiLang?: WorkshopUiLang;
  manuscriptId?: string | null;
  isSignedIn?: boolean;
  apiBase?: string;
  onBookMutated?: (next: BookV1) => void;
}

function asBookLanguage(lang: unknown): BookLanguage {
  if (typeof lang === 'string' && (BOOK_LANGUAGES as readonly string[]).includes(lang)) {
    return lang as BookLanguage;
  }
  return 'en';
}

function nextSeed(current: string): string {
  const m = current.match(/^(.*?)-(\d+)$/);
  if (m) return `${m[1]}-${Number(m[2]) + 1}`;
  const base = current.trim() || 'workshop';
  return `${base}-2`;
}

interface SeenBucket {
  displays: string[];
  given: string[];
  surnames: string[];
}

const SEEN_STORAGE_KEY = 'beuk_ws_seen_v1';

function readSeenStore(): Record<string, SeenBucket> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage?.getItem(SEEN_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, SeenBucket>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore storage errors in restricted frames
  }
  return {};
}

function writeSeenStore(store: Record<string, SeenBucket>): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(SEEN_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // ignore storage errors
  }
}

export function WorkshopPanel({
  ydoc,
  book,
  activeSectionId,
  uiLang = 'en',
  manuscriptId = null,
  onBookMutated,
}: WorkshopPanelProps) {
  const t = (key: Parameters<typeof tWorkshop>[1], vars?: Record<string, string | number>) =>
    tWorkshop(uiLang, key, vars);

  const BATCH_COUNT = 5;
  const NAME_KINDS: readonly NameKind[] = ['person', 'place', 'ship', 'tavern', 'castle', 'organization'];
  const TOOL_GROUPS: Array<{ id: 'naming' | 'manuscript' | 'prompts'; label: string; items: readonly GenerateKind[] }> = [
    { id: 'naming', label: 'Names & Titles', items: ['names', 'titles', 'chapters'] },
    { id: 'manuscript', label: 'Manuscript', items: ['epigraphs', 'frames'] },
    { id: 'prompts', label: 'Prompts', items: ['prompts', 'images'] },
  ];

  const [subTab, setSubTab] = useState<GenerateKind>('names');
  const [lastTabByGroup, setLastTabByGroup] = useState<Record<'naming' | 'manuscript' | 'prompts', GenerateKind>>({
    naming: 'names',
    manuscript: 'epigraphs',
    prompts: 'prompts',
  });
  const [language, setLanguage] = useState<BookLanguage>(() => asBookLanguage(book.meta?.lang));
  const [nameKind, setNameKind] = useState<NameKind>('person');
  const [gender, setGender] = useState<'any' | NonNullable<NameGender>>('any');
  const [titleStyle, setTitleStyle] = useState<TitleStyle>('literary');
  const [chapterStyle, setChapterStyle] = useState<ChapterStyle>('evocative');
  const [frameKind, setFrameKind] = useState<FrameKind>('letterhead');
  const [promptKind, setPromptKind] = useState<PromptKind>('scene');
  const [imageUse, setImageUse] = useState<ImageUse>('cover');
  const [imageMedium, setImageMedium] = useState<ImageMedium>('woodcut');
  const [genre, setGenre] = useState('');
  const [era, setEra] = useState('');
  const [premise, setPremise] = useState('');
  const [seed, setSeed] = useState('chapter-1');
  const [savedNotebookIds, setSavedNotebookIds] = useState<Set<string>>(() => new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appliedTitleId, setAppliedTitleId] = useState<string | null>(null);
  const [seenStore, setSeenStore] = useState<Record<string, SeenBucket>>(() => readSeenStore());
  const [consumedSeeds, setConsumedSeeds] = useState<Set<string>>(() => new Set());
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);

  const [candidates, setCandidates] = useState<GeneratedItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const generated = (book.generated as GeneratedBookData | undefined) ?? {};
  const acceptedNames = generated.names ?? [];
  const acceptedTitles = generated.titles ?? [];
  const acceptedChapters = generated.chapters ?? [];
  const acceptedEpigraphs = generated.epigraphs ?? [];
  const acceptedFrames = generated.frames ?? [];
  const acceptedPrompts = generated.prompts ?? [];
  const acceptedImages = generated.imagePrompts ?? [];
  const bindings = generated.bindings ?? {};

  const acceptedIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const n of acceptedNames) s.add(n.id);
    for (const bt of acceptedTitles) s.add(bt.id);
    for (const c of acceptedChapters) s.add(c.id);
    for (const e of acceptedEpigraphs) s.add(e.id);
    for (const f of acceptedFrames) s.add(f.id);
    for (const p of acceptedPrompts) s.add(p.id);
    for (const im of acceptedImages) s.add(im.id);
    return s;
  }, [acceptedNames, acceptedTitles, acceptedChapters, acceptedEpigraphs, acceptedFrames, acceptedPrompts, acceptedImages]);

  const covenantCharacters = useMemo(() => {
    const entries = book.bible?.entries ?? [];
    const chars = entries.filter((e) => !e.kind || e.kind === 'character' || e.kind === 'person');
    return chars.length ? chars : entries;
  }, [book.bible?.entries]);

  const activeSection = useMemo(
    () => (activeSectionId ? book.sections.find((s) => s.id === activeSectionId) ?? null : null),
    [book.sections, activeSectionId],
  );



  function buildRequest(
    useSeed: string,
    overrides?: {
      genre?: string;
      era?: string;
      premise?: string;
      promptKind?: PromptKind;
      titleStyle?: TitleStyle;
      chapterStyle?: ChapterStyle;
      imageUse?: ImageUse;
      imageMedium?: ImageMedium;
    },
  ): GenerateRequest {
    const useGenre = (overrides?.genre ?? genre).trim();
    const useEra = (overrides?.era ?? era).trim();
    const usePremise = (overrides?.premise ?? premise).trim();
    const usePromptKind = overrides?.promptKind ?? promptKind;
    const useTitleStyle = overrides?.titleStyle ?? titleStyle;
    const useChapterStyle = overrides?.chapterStyle ?? chapterStyle;
    const useImageUse = overrides?.imageUse ?? imageUse;
    const useImageMedium = overrides?.imageMedium ?? imageMedium;
    const req: GenerateRequest = {
      kind: subTab,
      count: BATCH_COUNT,
      language,
      seed: useSeed.trim() || 'chapter-1',
    };
    if (useGenre) req.genre = useGenre;
    if (useEra) req.era = useEra;
    if (subTab === 'names') {
      req.nameKind = nameKind;
      if (nameKind === 'person') req.gender = gender;
    } else if (subTab === 'titles') {
      req.titleStyle = useTitleStyle;
      if (usePremise) req.premise = usePremise;
    } else if (subTab === 'chapters') {
      req.chapterStyle = useChapterStyle;
      if (usePremise) req.premise = usePremise;
    } else if (subTab === 'frames') {
      req.frameKind = frameKind;
    } else if (subTab === 'prompts') {
      req.promptKind = usePromptKind;
      if (usePremise) req.premise = usePremise;
    } else if (subTab === 'images') {
      req.imageUse = useImageUse;
      req.imageMedium = useImageMedium;
      if (usePremise) req.premise = usePremise;
    }
    if (manuscriptId) req.manuscriptId = manuscriptId;
    return req;
  }

  const activeEraProfile = detectEraProfile(era, genre);
  const activeRuleset = language === 'en' || language === 'en-GB' ? ERA_RULESETS[activeEraProfile] : null;
  const bookScopeId = manuscriptId || book.meta?.title || 'default';
  const isNoRepeatTab = subTab === 'names' || subTab === 'titles';
  const activeScopeKey =
    subTab === 'titles'
      ? `${bookScopeId}|${language}|${activeEraProfile}|title:${titleStyle}`
      : `${bookScopeId}|${language}|${activeEraProfile}|${nameKind}`;
  const seenCount = seenStore[activeScopeKey]?.displays?.length ?? 0;

  function buildExclusionSetForScope(scopeKey: string, mode: 'names' | 'titles'): NameExclusionSet {
    const bucket = seenStore[scopeKey];
    const displays = new Set<string>(bucket?.displays ?? []);
    const given = new Set<string>(bucket?.given ?? []);
    const surnames = new Set<string>(bucket?.surnames ?? []);
    if (mode === 'titles') {
      for (const item of acceptedTitles) {
        if (item.title) displays.add(item.title.trim().toLowerCase());
      }
      if (book.meta?.title) {
        displays.add(book.meta.title.trim().toLowerCase());
      }
      return { displays, given, surnames };
    }
    for (const item of acceptedNames) {
      const parts = extractNameParts(item.display);
      if (parts.display) displays.add(parts.display);
      if (parts.given) given.add(parts.given);
      if (parts.surname) surnames.add(parts.surname);
    }
    for (const entry of book.bible?.entries ?? []) {
      if (!entry.name) continue;
      const parts = extractNameParts(entry.name);
      if (parts.display) displays.add(parts.display);
      if (parts.given) given.add(parts.given);
      if (parts.surname) surnames.add(parts.surname);
    }
    return { displays, given, surnames };
  }

  function recordShownForScope(scopeKey: string, items: GeneratedItem[], mode: 'names' | 'titles'): void {
    if (!items.length) return;
    setSeenStore((prev) => {
      const cur = prev[scopeKey] ?? { displays: [], given: [], surnames: [] };
      const dSet = new Set(cur.displays);
      const gSet = new Set(cur.given);
      const sSet = new Set(cur.surnames);
      if (mode === 'titles') {
        for (const it of items) {
          if ('title' in it && typeof it.title === 'string') {
            const k = it.title.trim().toLowerCase();
            if (k) dSet.add(k);
          }
        }
      } else {
        const names = items.filter((it): it is NameItem => 'display' in it && typeof it.display === 'string');
        for (const item of names) {
          const parts = extractNameParts(item.display);
          if (parts.display) dSet.add(parts.display);
          if (item.kind === 'person') {
            if (parts.given) gSet.add(parts.given);
            if (parts.surname) sSet.add(parts.surname);
          }
        }
      }
      const next = {
        ...prev,
        [scopeKey]: {
          displays: Array.from(dSet),
          given: Array.from(gSet),
          surnames: Array.from(sSet),
        },
      };
      writeSeenStore(next);
      return next;
    });
  }

  function handleResetSeen() {
    setSeenStore((prev) => {
      const next = { ...prev };
      delete next[activeScopeKey];
      writeSeenStore(next);
      return next;
    });
    setConsumedSeeds(new Set());
  }

  async function runGenerate(
    overrideSeed?: string,
    overrides?: {
      genre?: string;
      era?: string;
      premise?: string;
      promptKind?: PromptKind;
      titleStyle?: TitleStyle;
      chapterStyle?: ChapterStyle;
      imageUse?: ImageUse;
      imageMedium?: ImageMedium;
    },
  ) {
    let activeSeed = (overrideSeed ?? seed).trim() || 'chapter-1';
    const effEra = overrides?.era ?? era;
    const effGenre = overrides?.genre ?? genre;
    const effPremise = (overrides?.premise ?? premise).trim().toLowerCase();
    const effTitleStyle = overrides?.titleStyle ?? titleStyle;
    const effChapterStyle = overrides?.chapterStyle ?? chapterStyle;
    const effPromptKind = overrides?.promptKind ?? promptKind;
    const effImageUse = overrides?.imageUse ?? imageUse;
    const effImageMedium = overrides?.imageMedium ?? imageMedium;
    const effEraProfile = detectEraProfile(effEra, effGenre);
    const scopeMode: 'names' | 'titles' | null = subTab === 'names' ? 'names' : subTab === 'titles' ? 'titles' : null;
    const rollKey =
      subTab === 'names'
        ? `${bookScopeId}|${language}|${effEraProfile}|${nameKind}`
        : subTab === 'titles'
          ? `${bookScopeId}|${language}|${effEraProfile}|title:${effTitleStyle}`
          : subTab === 'chapters'
            ? `${bookScopeId}|${language}|${effEraProfile}|ch:${effChapterStyle}|${effPremise}`
            : subTab === 'epigraphs'
              ? `${bookScopeId}|${language}|${effEraProfile}|ep:${effGenre.trim().toLowerCase()}`
              : subTab === 'frames'
                ? `${bookScopeId}|${language}|${effEraProfile}|fr:${frameKind}`
                : subTab === 'prompts'
                  ? `${bookScopeId}|${language}|${effEraProfile}|pr:${effPromptKind}|${effPremise}`
                  : `${bookScopeId}|${language}|${effEraProfile}|img:${effImageUse}:${effImageMedium}|${effPremise}`;

    if (overrideSeed === undefined) {
      const sig = `${rollKey}|${activeSeed}`;
      if (consumedSeeds.has(sig)) {
        activeSeed = nextSeed(activeSeed);
        setSeed(activeSeed);
      }
    }

    setErrorMsg(null);
    const req = buildRequest(activeSeed, overrides);
    const excludeSet = scopeMode ? buildExclusionSetForScope(rollKey, scopeMode) : undefined;

    try {
      const res = generateDeterministic(req, undefined, excludeSet);
      setCandidates(res.items);
      setConsumedSeeds((prev) => new Set(prev).add(`${rollKey}|${activeSeed}`));
      if (scopeMode) {
        recordShownForScope(rollKey, res.items, scopeMode);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  }

  function applySuggestion(s: PromptSuggestion) {
    setGenre(s.genre);
    setEra(s.era);
    setPremise(s.premise);
    setPromptKind(s.promptKind);
    if (s.titleStyle) setTitleStyle(s.titleStyle);
    setChapterStyle(s.chapterStyle);
    setImageUse(s.imageUse);
    setImageMedium(s.imageMedium);
    setIdeasOpen(false);
    void runGenerate(undefined, {
      genre: s.genre,
      era: s.era,
      premise: s.premise,
      promptKind: s.promptKind,
      titleStyle: s.titleStyle,
      chapterStyle: s.chapterStyle,
      imageUse: s.imageUse,
      imageMedium: s.imageMedium,
    });
  }

  function handleAccept(item: GeneratedItem) {
    let nextBook: BookV1;
    if (subTab === 'names') {
      nextBook = acceptName(ydoc, item as NameItem);
    } else if (subTab === 'titles') {
      nextBook = acceptBookTitle(ydoc, item as BookTitleItem);
    } else if (subTab === 'chapters') {
      nextBook = acceptChapterName(ydoc, item as ChapterNameItem);
    } else if (subTab === 'epigraphs') {
      nextBook = acceptEpigraph(ydoc, item as EpigraphItem);
    } else if (subTab === 'prompts') {
      nextBook = acceptPrompt(ydoc, item as PromptItem);
    } else if (subTab === 'images') {
      nextBook = acceptImagePrompt(ydoc, item as ImagePromptItem);
    } else {
      nextBook = acceptFrame(ydoc, item as FrameItem);
    }
    onBookMutated?.(nextBook);
  }

  function handleReject(id: string) {
    setCandidates((prev) => prev.filter((item) => item.id !== id));
  }

  function handleRemoveAccepted(
    category: 'names' | 'titles' | 'chapters' | 'epigraphs' | 'frames' | 'prompts' | 'imagePrompts',
    id: string,
  ) {
    const nextBook = removeAcceptedItem(ydoc, category, id);
    onBookMutated?.(nextBook);
  }

  function handleBindCharacter(characterId: string, nameItemId: string) {
    const nextBook = bindCharacterName(ydoc, characterId, nameItemId || null);
    onBookMutated?.(nextBook);
  }

  function handleApplyBookTitle(item: BookTitleItem) {
    const nextBook = applyBookTitle(ydoc, item);
    setAppliedTitleId(item.id);
    window.setTimeout(() => setAppliedTitleId((cur) => (cur === item.id ? null : cur)), 1800);
    onBookMutated?.(nextBook);
  }

  function handleSaveBookTitleToNotebook(item: BookTitleItem) {
    const nextBook = saveBookTitleToNotebook(ydoc, item);
    setSavedNotebookIds((prev) => new Set(prev).add(item.id));
    onBookMutated?.(nextBook);
  }

  function handleApplyChapterTitle(item: ChapterNameItem) {
    if (!activeSection) return;
    const nextBook = applyChapterTitle(ydoc, activeSection.id, item);
    onBookMutated?.(nextBook);
  }

  function handleAttachEpigraph(item: EpigraphItem) {
    if (!activeSection) return;
    const nextBook = setSectionEpigraph(ydoc, activeSection.id, {
      text: item.text,
      attributedTo: item.attributedTo,
    });
    onBookMutated?.(nextBook);
  }

  function handleClearEpigraph() {
    if (!activeSection) return;
    const nextBook = setSectionEpigraph(ydoc, activeSection.id, null);
    onBookMutated?.(nextBook);
  }

  function handleInsertFrame(item: FrameItem) {
    if (!activeSection) return;
    const nextBook = insertFrameIntoSection(ydoc, activeSection.id, item);
    onBookMutated?.(nextBook);
  }

  function handleSavePromptToNotebook(item: PromptItem) {
    const nextBook = savePromptToNotebook(ydoc, item);
    setSavedNotebookIds((prev) => new Set(prev).add(item.id));
    onBookMutated?.(nextBook);
  }

  function handleSaveImagePromptToNotebook(item: ImagePromptItem) {
    const nextBook = saveImagePromptToNotebook(ydoc, item);
    setSavedNotebookIds((prev) => new Set(prev).add(item.id));
    onBookMutated?.(nextBook);
  }

  function handleInsertImageBrief(item: ImagePromptItem) {
    if (!activeSection) return;
    const nextBook = insertImagePromptIntoSection(ydoc, activeSection.id, item);
    onBookMutated?.(nextBook);
  }

  async function handleCopyImagePrompt(item: ImagePromptItem) {
    try {
      await navigator.clipboard?.writeText(item.prompt);
    } catch {
      // ignore clipboard denial in restricted frames
    }
    setCopiedId(item.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1800);
  }

  const savedCounts: Record<GenerateKind, number> = {
    names: acceptedNames.length,
    titles: acceptedTitles.length,
    chapters: acceptedChapters.length,
    epigraphs: acceptedEpigraphs.length,
    frames: acceptedFrames.length,
    prompts: acceptedPrompts.length,
    images: acceptedImages.length,
  };
  const eraIsPrimary = subTab === 'names' || subTab === 'epigraphs' || subTab === 'frames';
  const genreIsPrimary = subTab === 'epigraphs';
  const usesPremise = subTab === 'titles' || subTab === 'chapters' || subTab === 'prompts' || subTab === 'images';
  const optionsSummaryParts: string[] = [];
  if (language !== 'en') optionsSummaryParts.push(language.toUpperCase());
  if (!genreIsPrimary && genre.trim()) optionsSummaryParts.push(genre.trim());
  if (!eraIsPrimary && era.trim()) optionsSummaryParts.push(era.trim());

  const handlePrimaryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runGenerate();
    }
  };

  const activeGroup = TOOL_GROUPS.find((g) => g.items.includes(subTab)) ?? TOOL_GROUPS[0]!;

  return (
    <section
      aria-label={t('ws.heading')}
      className="mx-auto max-w-4xl px-6 py-6 text-stone-900 dark:text-stone-100"
    >
      {/* Visible 3-pillar header (Names & Titles | Manuscript | Prompts) + quiet disclosure toggles */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-200 dark:border-stone-800">
        <div role="tablist" aria-label={t('ws.heading')} className="flex flex-wrap items-center gap-5">
          {TOOL_GROUPS.map((grp) => {
            const active = grp.id === activeGroup.id;
            return (
              <button
                key={grp.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  const nextTab = lastTabByGroup[grp.id] ?? grp.items[0]!;
                  setSubTab(nextTab);
                  if (nextTab === 'names' || nextTab === 'epigraphs' || nextTab === 'frames') {
                    setIdeasOpen(false);
                  }
                  setCandidates([]);
                  setErrorMsg(null);
                }}
                className={`-mb-px border-b-2 pb-2.5 pt-1 font-serif text-lg font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100'
                    : 'border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                }`}
              >
                {grp.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-4 pb-1.5">
          {usesPremise && (
            <button
              type="button"
              aria-expanded={ideasOpen}
              title="Sample story setups that fill Genre, Era & Premise"
              onClick={() => {
                setIdeasOpen((open) => {
                  const next = !open;
                  if (next) setOptionsOpen(false);
                  return next;
                });
              }}
              className={`border-b pb-0.5 text-xs font-medium whitespace-nowrap transition-colors ${
                ideasOpen
                  ? 'border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100'
                  : 'border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              Story presets
            </button>
          )}
          <button
            type="button"
            aria-expanded={optionsOpen}
            onClick={() => {
              setOptionsOpen((open) => {
                const next = !open;
                if (next) setIdeasOpen(false);
                return next;
              });
            }}
            className={`border-b pb-0.5 text-xs font-medium whitespace-nowrap transition-colors ${
              optionsOpen
                ? 'border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100'
                : 'border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
            }`}
          >
            Options
            {optionsSummaryParts.length > 0 && (
              <span className="font-normal text-stone-400"> · {optionsSummaryParts.join(' · ')}</span>
            )}
          </button>
        </div>
      </header>

      {/* Quiet 2–3 item sub-tool bar for the active pillar */}
      <div role="tablist" className="mt-3 flex flex-wrap items-center gap-4">
        {activeGroup.items.map((tId) => {
          const active = subTab === tId;
          const cnt = savedCounts[tId];
          return (
            <button
              key={tId}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSubTab(tId);
                setLastTabByGroup((prev) => ({ ...prev, [activeGroup.id]: tId }));
                if (tId === 'names' || tId === 'epigraphs' || tId === 'frames') {
                  setIdeasOpen(false);
                }
                setCandidates([]);
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 border-b pb-1 text-xs font-medium whitespace-nowrap transition-colors ${
                active
                  ? 'border-stone-900 text-stone-900 dark:border-stone-100 dark:text-stone-100'
                  : 'border-transparent text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              <span>{t(`ws.sub.${tId}`)}</span>
              {cnt > 0 && <span className="text-[11px] tabular-nums text-stone-400">{cnt}</span>}
            </button>
          );
        })}
      </div>

      <datalist id="ws-era-presets">
        {ERA_PRESETS.map((preset) => (
          <option key={preset} value={preset} />
        ))}
      </datalist>

      {/* Collapsible story presets drawer (only on premise-driven tools; closed by default) */}
      {usesPremise && ideasOpen && (
        <div className="mt-3.5 rounded-lg border border-stone-200 bg-stone-50/70 p-3 dark:border-stone-800 dark:bg-stone-900/40">
          <p className="mb-2.5 text-xs text-stone-500 dark:text-stone-400">
            Pick a sample story setup to auto-fill Genre, Era, and Premise and generate immediately.
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {PROMPT_SUGGESTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.premise}
                onClick={() => applySuggestion(s)}
                className="rounded-md border border-transparent px-2.5 py-2 text-left transition-colors hover:border-stone-200 hover:bg-white dark:hover:border-stone-700 dark:hover:bg-stone-950"
              >
                <span className="block text-xs font-semibold text-stone-900 dark:text-stone-100">{s.label}</span>
                <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                  {s.genre} · {s.era}
                </span>
                <span className="mt-0.5 line-clamp-1 block text-[11px] text-stone-400 dark:text-stone-500">
                  {s.premise}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible secondary options drawer (closed by default) */}
      {optionsOpen && (
        <div className="mt-3.5 grid grid-cols-1 gap-3 rounded-lg border border-stone-200 bg-stone-50/70 p-3.5 sm:grid-cols-2 md:grid-cols-4 dark:border-stone-800 dark:bg-stone-900/40">
          <label className="flex flex-col gap-1 text-xs" title={t('ws.tip.language')}>
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{t('ws.language')}</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as BookLanguage)}
              className="h-8 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
            >
              {BOOK_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {BOOK_LANGUAGE_NAMES[code]} ({code})
                </option>
              ))}
            </select>
          </label>

          {!genreIsPrimary && (
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{t('ws.genre')}</span>
              <input
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.genrePlaceholder')}
                className="h-8 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </label>
          )}

          {!eraIsPrimary && (
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{t('ws.era')}</span>
              <input
                type="text"
                list="ws-era-presets"
                value={era}
                onChange={(e) => setEra(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.eraPlaceholder')}
                className="h-8 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </label>
          )}

          <label className="flex flex-col gap-1 text-xs" title={t('ws.tip.seed')}>
            <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">{t('ws.seed')}</span>
            <input
              type="text"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              onKeyDown={handlePrimaryKeyDown}
              className="h-8 rounded-md border border-stone-300 bg-white px-2.5 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
            />
          </label>
        </div>
      )}

      {/* Streamlined single-row primary command bar + ONE Generate button (no count dropdown, no Reroll) */}
      <div className="mt-4">
        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'names' && (
            <>
              <select
                aria-label={t('ws.nameKind')}
                value={nameKind}
                onChange={(e) => setNameKind(e.target.value as NameKind)}
                className="h-9 w-auto shrink-0 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                {NAME_KINDS.map((nk) => (
                  <option key={nk} value={nk}>
                    {t(`ws.nameKind.${nk}`)}
                  </option>
                ))}
              </select>
              {nameKind === 'person' && (
                <select
                  aria-label={t('ws.gender')}
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'any' | NonNullable<NameGender>)}
                  className="h-9 w-auto shrink-0 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
                >
                  <option value="any">{t('ws.gender.any')}</option>
                  <option value="f">{t('ws.gender.f')}</option>
                  <option value="m">{t('ws.gender.m')}</option>
                  <option value="n">{t('ws.gender.n')}</option>
                </select>
              )}
              <input
                type="text"
                list="ws-era-presets"
                aria-label={t('ws.era')}
                value={era}
                onChange={(e) => setEra(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.eraPlaceholder')}
                className="h-9 min-w-[160px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'titles' && (
            <>
              <select
                aria-label={t('ws.titleStyle')}
                value={titleStyle}
                onChange={(e) => setTitleStyle(e.target.value as TitleStyle)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="literary">{t('ws.titleStyle.literary')}</option>
                <option value="mystery">{t('ws.titleStyle.mystery')}</option>
                <option value="historical">{t('ws.titleStyle.historical')}</option>
                <option value="series">{t('ws.titleStyle.series')}</option>
                <option value="minimal">{t('ws.titleStyle.minimal')}</option>
                <option value="gothic">{t('ws.titleStyle.gothic')}</option>
              </select>
              <input
                type="text"
                aria-label={t('ws.premise')}
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.premisePlaceholder')}
                className="h-9 min-w-[180px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'chapters' && (
            <>
              <select
                aria-label={t('ws.chapterStyle')}
                value={chapterStyle}
                onChange={(e) => setChapterStyle(e.target.value as ChapterStyle)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="evocative">{t('ws.chapterStyle.evocative')}</option>
                <option value="numbered">{t('ws.chapterStyle.numbered')}</option>
                <option value="action">{t('ws.chapterStyle.action')}</option>
                <option value="place">{t('ws.chapterStyle.place')}</option>
                <option value="minimal">{t('ws.chapterStyle.minimal')}</option>
                <option value="classic">{t('ws.chapterStyle.classic')}</option>
              </select>
              <input
                type="text"
                aria-label={t('ws.premise')}
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.premisePlaceholder')}
                className="h-9 min-w-[180px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'epigraphs' && (
            <>
              <input
                type="text"
                aria-label={t('ws.genre')}
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.genrePlaceholder')}
                className="h-9 min-w-[160px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
              <input
                type="text"
                list="ws-era-presets"
                aria-label={t('ws.era')}
                value={era}
                onChange={(e) => setEra(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.eraPlaceholder')}
                className="h-9 w-40 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'frames' && (
            <>
              <select
                aria-label={t('ws.frameKind')}
                value={frameKind}
                onChange={(e) => setFrameKind(e.target.value as FrameKind)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="letterhead">{t('ws.frameKind.letterhead')}</option>
                <option value="telegram">{t('ws.frameKind.telegram')}</option>
                <option value="waybill">{t('ws.frameKind.waybill')}</option>
                <option value="stamp">{t('ws.frameKind.stamp')}</option>
              </select>
              <input
                type="text"
                list="ws-era-presets"
                aria-label={t('ws.era')}
                value={era}
                onChange={(e) => setEra(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.eraPlaceholder')}
                className="h-9 min-w-[160px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'prompts' && (
            <>
              <select
                aria-label={t('ws.promptKind')}
                value={promptKind}
                onChange={(e) => setPromptKind(e.target.value as PromptKind)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="scene">{t('ws.promptKind.scene')}</option>
                <option value="conflict">{t('ws.promptKind.conflict')}</option>
                <option value="opening">{t('ws.promptKind.opening')}</option>
                <option value="dialogue">{t('ws.promptKind.dialogue')}</option>
                <option value="twist">{t('ws.promptKind.twist')}</option>
                <option value="world">{t('ws.promptKind.world')}</option>
                <option value="next-book">{t('ws.promptKind.next-book')}</option>
                <option value="next-story">{t('ws.promptKind.next-story')}</option>
              </select>
              <input
                type="text"
                aria-label={t('ws.premise')}
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.premisePlaceholder')}
                className="h-9 min-w-[180px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          {subTab === 'images' && (
            <>
              <select
                aria-label={t('ws.imageUse')}
                value={imageUse}
                onChange={(e) => setImageUse(e.target.value as ImageUse)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="cover">{t('ws.imageUse.cover')}</option>
                <option value="chapter-plate">{t('ws.imageUse.chapter-plate')}</option>
                <option value="scene-illustration">{t('ws.imageUse.scene-illustration')}</option>
                <option value="map">{t('ws.imageUse.map')}</option>
                <option value="portrait">{t('ws.imageUse.portrait')}</option>
                <option value="vignette">{t('ws.imageUse.vignette')}</option>
              </select>
              <select
                aria-label={t('ws.imageMedium')}
                value={imageMedium}
                onChange={(e) => setImageMedium(e.target.value as ImageMedium)}
                className="h-9 rounded-md border border-stone-300 bg-white px-2.5 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                <option value="woodcut">{t('ws.imageMedium.woodcut')}</option>
                <option value="watercolor">{t('ws.imageMedium.watercolor')}</option>
                <option value="oil-painting">{t('ws.imageMedium.oil-painting')}</option>
                <option value="ink-etching">{t('ws.imageMedium.ink-etching')}</option>
                <option value="photography">{t('ws.imageMedium.photography')}</option>
                <option value="linocut">{t('ws.imageMedium.linocut')}</option>
              </select>
              <input
                type="text"
                aria-label={t('ws.premise')}
                value={premise}
                onChange={(e) => setPremise(e.target.value)}
                onKeyDown={handlePrimaryKeyDown}
                placeholder={t('ws.premisePlaceholder')}
                className="h-9 min-w-[180px] flex-1 rounded-md border border-stone-300 bg-white px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
            </>
          )}

          <button
            type="button"
            onClick={() => void runGenerate()}
            className="h-9 shrink-0 rounded-md border border-stone-900 bg-stone-900 px-4 text-xs font-medium whitespace-nowrap text-white hover:bg-stone-800 dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-stone-200"
          >
            {t('ws.generate')}
          </button>
        </div>

        {isNoRepeatTab && (
          <div className="mt-2 flex items-center justify-between gap-3 text-[11.5px] text-stone-500 dark:text-stone-400">
            <span>
              {activeRuleset
                ? activeRuleset.label
                : `${BOOK_LANGUAGE_NAMES[language]}${activeEraProfile === 'victorian' && EUROPEAN_VICTORIAN_HONORIFICS[language] ? ' · Victorian' : ''}`}
              {seenCount > 0 ? ` · ${seenCount} shown (no repeats)` : ' · No repeats'}
            </span>
            {seenCount > 0 && (
              <button
                type="button"
                onClick={handleResetSeen}
                className="text-[11.5px] text-stone-500 underline-offset-2 hover:text-stone-900 hover:underline dark:text-stone-400 dark:hover:text-stone-100"
              >
                Reset history
              </button>
            )}
          </div>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="mt-4 border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Candidates list */}
      <div className="mt-6">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
          {t('ws.candidates')}
        </h2>
        {candidates.length === 0 ? (
          <p className="mt-3 text-sm text-stone-500 dark:text-stone-400">{t('ws.candidatesEmpty')}</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {candidates.map((item) => {
              const isAccepted = acceptedIdSet.has(item.id);
              return (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                >
                  <div className="min-w-0 flex-1">
                    {subTab === 'names' && (() => {
                      const n = item as NameItem;
                      return (
                        <>
                          <div className="font-serif text-base font-medium">
                            {n.display}
                            {n.transliteration && (
                              <span className="ms-2 font-sans text-xs text-stone-500">
                                ({n.transliteration})
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-stone-600 dark:text-stone-400">{n.meaning}</p>
                        </>
                      );
                    })()}
                    {subTab === 'epigraphs' && (() => {
                      const e = item as EpigraphItem;
                      return (
                        <>
                          <blockquote className="font-serif text-sm italic">“{e.text}”</blockquote>
                          <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">— {e.attributedTo}</p>
                        </>
                      );
                    })()}
                    {subTab === 'frames' && (() => {
                      const f = item as FrameItem;
                      return (
                        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                          {f.fields.map((field, i) => (
                            <React.Fragment key={i}>
                              <dt className="font-semibold text-stone-600 dark:text-stone-400">{field.label}</dt>
                              <dd className="text-stone-900 dark:text-stone-100">{field.value}</dd>
                            </React.Fragment>
                          ))}
                        </dl>
                      );
                    })()}
                    {subTab === 'titles' && (() => {
                      const bt = item as BookTitleItem;
                      return (
                        <>
                          <div className="font-serif text-base font-medium">{bt.title}</div>
                          {bt.subtitle && (
                            <p className="mt-0.5 text-xs italic text-stone-700 dark:text-stone-300">{bt.subtitle}</p>
                          )}
                          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                            {t('ws.taglineLabel')}: {bt.tagline}
                          </p>
                        </>
                      );
                    })()}
                    {subTab === 'chapters' && (() => {
                      const ch = item as ChapterNameItem;
                      return (
                        <>
                          <div className="font-serif text-base font-medium">{ch.title}</div>
                          {ch.subtitle && (
                            <p className="mt-0.5 text-xs italic text-stone-700 dark:text-stone-300">{ch.subtitle}</p>
                          )}
                          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{ch.note}</p>
                        </>
                      );
                    })()}
                    {subTab === 'prompts' && (() => {
                      const p = item as PromptItem;
                      return (
                        <>
                          <div className="font-serif text-base font-medium">{p.title}</div>
                          <p className="mt-1 text-xs leading-relaxed text-stone-800 dark:text-stone-200">{p.prompt}</p>
                          <p className="mt-1.5 text-xs italic text-stone-500 dark:text-stone-400">
                            {t('ws.craftHook')}: {p.hook}
                          </p>
                        </>
                      );
                    })()}
                    {subTab === 'images' && (() => {
                      const img = item as ImagePromptItem;
                      return (
                        <>
                          <div className="font-serif text-base font-medium">{img.title}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                            {t(`ws.imageUse.${img.use}`)} · {t(`ws.imageMedium.${img.medium}`)} · {t('ws.aspectLabel')}: {img.aspectRatio}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-stone-800 dark:text-stone-200">{img.prompt}</p>
                          <p className="mt-1 text-xs italic text-stone-500 dark:text-stone-400">
                            {t('ws.altTextLabel')}: {img.altText}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isAccepted}
                      onClick={() => handleAccept(item)}
                      className="border border-stone-900 bg-stone-900 px-3 py-1 text-xs text-white disabled:opacity-40 dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900"
                    >
                      {isAccepted ? t('ws.accepted') : t('ws.accept')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(item.id)}
                      className="border border-stone-300 px-2.5 py-1 text-xs text-stone-600 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-400"
                    >
                      {t('ws.reject')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Accepted shelf stored in book.generated */}
      <div className="mt-8 border-t border-stone-200 pt-6 dark:border-stone-800">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
          {t('ws.savedHeading')}
        </h2>

        {subTab === 'names' && (
          <div className="mt-3 space-y-4">
            {covenantCharacters.length > 0 && acceptedNames.length > 0 && (
              <div className="border border-stone-200 bg-stone-50/60 p-3.5 dark:border-stone-800 dark:bg-stone-900/40">
                <h3 className="text-xs font-medium text-stone-700 dark:text-stone-300">
                  {t('ws.bindCharacter')}
                </h3>
                <div className="mt-2.5 space-y-2">
                  {covenantCharacters.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium">{entry.name}</span>
                      <select
                        aria-label={`${t('ws.bindCharacter')}: ${entry.name}`}
                        value={bindings[entry.id] ?? ''}
                        onChange={(e) => handleBindCharacter(entry.id, e.target.value)}
                        className="border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-950"
                      >
                        <option value="">{t('ws.bindNone')}</option>
                        {acceptedNames.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.display}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {acceptedNames.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2">
                {acceptedNames.map((n) => (
                  <li
                    key={n.id}
                    className="flex items-center justify-between gap-3 border border-stone-200 px-3.5 py-2.5 text-sm dark:border-stone-800"
                  >
                    <div>
                      <span className="font-serif font-medium">{n.display}</span>
                      {n.transliteration && (
                        <span className="ms-2 text-xs text-stone-500">({n.transliteration})</span>
                      )}
                      <span className="ms-2 text-xs text-stone-500">— {n.meaning}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAccepted('names', n.id)}
                      className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                    >
                      {t('ws.remove')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {subTab === 'titles' && (
          <div className="mt-3 space-y-2.5">
            {acceptedTitles.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedTitles.map((bt) => {
                  const savedNb = savedNotebookIds.has(bt.id);
                  return (
                    <li
                      key={bt.id}
                      className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-serif text-base font-medium">{bt.title}</div>
                        {bt.subtitle && (
                          <p className="mt-0.5 text-xs italic text-stone-700 dark:text-stone-300">{bt.subtitle}</p>
                        )}
                        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                          {t('ws.taglineLabel')}: {bt.tagline}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          title={t('ws.tip.applyBookTitle')}
                          onClick={() => handleApplyBookTitle(bt)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-600"
                        >
                          {appliedTitleId === bt.id ? t('ws.appliedBookTitle') : t('ws.applyBookTitle')}
                        </button>
                        <button
                          type="button"
                          title={t('ws.tip.saveNotebook')}
                          onClick={() => handleSaveBookTitleToNotebook(bt)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-600"
                        >
                          {savedNb ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAccepted('titles', bt.id)}
                          className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                        >
                          {t('ws.remove')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {subTab === 'epigraphs' && (
          <div className="mt-3 space-y-4">
            {activeSection?.epigraph && (
              <div className="flex items-start justify-between gap-3 border border-stone-300 bg-stone-50/70 p-3.5 text-xs dark:border-stone-700 dark:bg-stone-900/50">
                <div>
                  <div className="font-medium text-stone-600 dark:text-stone-400">
                    {t('ws.currentEpigraph')} ({activeSection.title})
                  </div>
                  <p className="mt-1 font-serif text-sm italic">“{activeSection.epigraph.text}”</p>
                  {activeSection.epigraph.attributedTo && (
                    <p className="mt-0.5 text-stone-600 dark:text-stone-400">
                      — {activeSection.epigraph.attributedTo}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleClearEpigraph}
                  className="shrink-0 border border-stone-300 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-700"
                >
                  {t('ws.clearEpigraph')}
                </button>
              </div>
            )}

            {acceptedEpigraphs.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedEpigraphs.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                  >
                    <div>
                      <blockquote className="font-serif text-sm italic">“{e.text}”</blockquote>
                      <p className="mt-1 text-xs text-stone-600 dark:text-stone-400">— {e.attributedTo}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={!activeSection}
                        title={activeSection ? undefined : t('ws.noActiveSection')}
                        onClick={() => handleAttachEpigraph(e)}
                        className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-stone-600"
                      >
                        {t('ws.attachEpigraph')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAccepted('epigraphs', e.id)}
                        className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                      >
                        {t('ws.remove')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {subTab === 'frames' && (
          <div className="mt-3 space-y-2.5">
            {acceptedFrames.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedFrames.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                  >
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                      {f.fields.map((field, i) => (
                        <React.Fragment key={i}>
                          <dt className="font-semibold text-stone-600 dark:text-stone-400">{field.label}</dt>
                          <dd>{field.value}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={!activeSection}
                        title={activeSection ? undefined : t('ws.noActiveSection')}
                        onClick={() => handleInsertFrame(f)}
                        className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-stone-600"
                      >
                        {t('ws.insertFrame')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAccepted('frames', f.id)}
                        className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                      >
                        {t('ws.remove')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {subTab === 'chapters' && (
          <div className="mt-3 space-y-2.5">
            {acceptedChapters.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedChapters.map((ch) => (
                  <li
                    key={ch.id}
                    className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-serif text-base font-medium">{ch.title}</div>
                      {ch.subtitle && (
                        <p className="mt-0.5 text-xs italic text-stone-700 dark:text-stone-300">{ch.subtitle}</p>
                      )}
                      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{ch.note}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={!activeSection}
                        title={activeSection ? t('ws.tip.applyChapter') : t('ws.noActiveSection')}
                        onClick={() => handleApplyChapterTitle(ch)}
                        className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-stone-600"
                      >
                        {t('ws.applyChapterTitle')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAccepted('chapters', ch.id)}
                        className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                      >
                        {t('ws.remove')}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {subTab === 'prompts' && (
          <div className="mt-3 space-y-2.5">
            {acceptedPrompts.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedPrompts.map((p) => {
                  const savedNb = savedNotebookIds.has(p.id);
                  return (
                    <li
                      key={p.id}
                      className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-serif text-base font-medium">{p.title}</div>
                        <p className="mt-1 text-xs leading-relaxed text-stone-800 dark:text-stone-200">{p.prompt}</p>
                        <p className="mt-1 text-xs italic text-stone-500 dark:text-stone-400">
                          {t('ws.craftHook')}: {p.hook}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          title={t('ws.tip.saveNotebook')}
                          onClick={() => handleSavePromptToNotebook(p)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-600"
                        >
                          {savedNb ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAccepted('prompts', p.id)}
                          className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                        >
                          {t('ws.remove')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {subTab === 'images' && (
          <div className="mt-3 space-y-2.5">
            {acceptedImages.length === 0 ? (
              <p className="text-sm text-stone-500 dark:text-stone-400">{t('ws.savedEmpty')}</p>
            ) : (
              <ul className="space-y-2.5">
                {acceptedImages.map((img) => {
                  const savedNb = savedNotebookIds.has(img.id);
                  return (
                    <li
                      key={img.id}
                      className="flex items-start justify-between gap-4 border border-stone-200 p-3.5 dark:border-stone-800"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-serif text-base font-medium">{img.title}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-stone-500 dark:text-stone-400">
                          {t(`ws.imageUse.${img.use}`)} · {t(`ws.imageMedium.${img.medium}`)} · {t('ws.aspectLabel')}: {img.aspectRatio}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-stone-800 dark:text-stone-200">{img.prompt}</p>
                        <p className="mt-1 text-xs italic text-stone-500 dark:text-stone-400">
                          {t('ws.altTextLabel')}: {img.altText}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          title={t('ws.tip.copyImagePrompt')}
                          onClick={() => void handleCopyImagePrompt(img)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-600"
                        >
                          {copiedId === img.id ? t('ws.copiedPrompt') : t('ws.copyPrompt')}
                        </button>
                        <button
                          type="button"
                          title={t('ws.tip.saveNotebook')}
                          onClick={() => handleSaveImagePromptToNotebook(img)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 dark:border-stone-600"
                        >
                          {savedNb ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
                        </button>
                        <button
                          type="button"
                          disabled={!activeSection}
                          title={activeSection ? t('ws.tip.insertImageBrief') : t('ws.noActiveSection')}
                          onClick={() => handleInsertImageBrief(img)}
                          className="border border-stone-400 px-2.5 py-1 text-xs hover:bg-stone-100 disabled:opacity-40 dark:border-stone-600"
                        >
                          {t('ws.insertImageBrief')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveAccepted('imagePrompts', img.id)}
                          className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100"
                        >
                          {t('ws.remove')}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
