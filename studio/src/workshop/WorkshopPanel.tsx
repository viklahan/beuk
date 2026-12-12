import { Fragment, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import * as Y from 'yjs';
import { getMetaValue, keyOfId, sectionByKey, sectionMapHasBody } from '@book/editor/index.js';
import {
  BOOK_LANGUAGES,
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
  type ImageMood,
  type ImagePromptItem,
  type ImageUse,
  type NameGender,
  type NameItem,
  type NameKind,
  type PromptItem,
  type PromptKind,
  type PromptSuggestion,
  type SectionEpigraph,
  type TitleStyle,
} from '../../../src/generators/types.js';
import { useBook } from '../book/BookProvider';
import { watchBook } from '../book/store';
import { closureIfLoaded, loadClosure, type Closure } from '../closure/index';
import { extractNameParts, generateDeterministic, type NameExclusionSet } from '../generators/deterministic.js';
import { ERA_PRESETS, detectEraProfile } from '../generators/eras.js';
import { formatFrameAsContainer } from '../generators/frames';
import { RenameDialog, type Character } from './RenameDialog';
import { TakeBackDialog, type TakeBackAsk } from './TakeBackDialog';
import { applyBookTitleRecorded, applyChapterTitleRecorded, insertRecorded, insertStatuses, titleStatuses } from '../generators/placements';
import {
  acceptGenerated,
  readGenerated,
  removeGenerated,
  changeSectionEpigraph,
  sameEpigraph,
  saveToNotebook,
  sectionEpigraph,
  undoEpigraphChange,
  WorkshopWriteError,
  type EpigraphChange,
  type GeneratedList,
} from '../generators/model';
import { EpigraphDialog, type EpigraphAsk } from './EpigraphDialog';
import { autoSnapshot } from '../history/history';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { deskIsUntouchedSample } from '../sample/sample';
import { useToast } from '../shell/Toasts';
import { idAt } from '../structure/structure';

/* The Workshop (fourth centre tab): names, book titles, chapter names, epigraphs, document frames, writing prompts
   and image prompts from the offline generator (studio/src/generators/deterministic.ts, seeded, no network, no key).
   Candidates live in this panel only; what the writer accepts is written into the open book through
   generators/model.ts (the book's own doors on the shared Y.Doc), so it saves, syncs and exports like any other edit. */

type Group = 'naming' | 'manuscript' | 'prompts';
const GROUPS: readonly { id: Group; label: UiKey; items: readonly GenerateKind[] }[] = [
  { id: 'naming', label: 'ws.group.naming', items: ['names', 'titles', 'chapters'] },
  { id: 'manuscript', label: 'ws.group.manuscript', items: ['epigraphs', 'frames'] },
  { id: 'prompts', label: 'ws.group.prompts', items: ['prompts', 'images'] },
];
const SUB_LABEL: Readonly<Record<GenerateKind, UiKey>> = {
  names: 'ws.sub.names', titles: 'ws.sub.titles', chapters: 'ws.sub.chapters', epigraphs: 'ws.sub.epigraphs',
  frames: 'ws.sub.frames', prompts: 'ws.sub.prompts', images: 'ws.sub.images',
};
const LIST_OF: Readonly<Record<GenerateKind, GeneratedList>> = {
  names: 'names', titles: 'titles', chapters: 'chapters', epigraphs: 'epigraphs', frames: 'frames', prompts: 'prompts', images: 'imagePrompts',
};
const NAME_KINDS: readonly NameKind[] = ['person', 'place', 'ship', 'tavern', 'castle', 'organization'];
const TITLE_STYLES: readonly TitleStyle[] = ['literary', 'mystery', 'historical', 'series', 'minimal', 'gothic'];
const CHAPTER_STYLES: readonly ChapterStyle[] = ['evocative', 'numbered', 'action', 'place', 'minimal', 'classic'];
const FRAME_KINDS: readonly FrameKind[] = ['letterhead', 'telegram', 'waybill', 'stamp'];
const PROMPT_KINDS: readonly PromptKind[] = ['scene', 'conflict', 'opening', 'dialogue', 'twist', 'world', 'next-book', 'next-story'];
const IMAGE_USES: readonly ImageUse[] = ['cover', 'chapter-plate', 'scene-illustration', 'map', 'portrait', 'vignette'];
const IMAGE_MEDIA: readonly ImageMedium[] = ['woodcut', 'watercolor', 'oil-painting', 'ink-etching', 'photography', 'linocut'];
const IMAGE_MOODS: readonly ImageMood[] = ['auto', 'atmospheric', 'dramatic', 'quiet', 'luminous', 'noir'];
const BATCH = 5;
/* The story presets and the era list are generator input written in English (eras.ts reads era names such as
   "Victorian"). The writer sees them in the interface language (UI_STRINGS); when a field still holds a preset's or an
   era's words in that language, the generator is given the English it was made for, so a preset gives the same batch
   in every interface language. Text the writer typed goes to the generator as typed. */
const ERA_KEY: Readonly<Record<string, UiKey>> = {
  Modern: 'ws.eraName.modern', Victorian: 'ws.eraName.victorian', Regency: 'ws.eraName.regency', Medieval: 'ws.eraName.medieval',
  '1920s Noir': 'ws.eraName.1920sNoir', '1960s Cold War': 'ws.eraName.1960sColdWar', 'Near Future': 'ws.eraName.nearFuture',
  'Fantasy Gothic': 'ws.eraName.fantasyGothic', '1920s': 'ws.eraName.1920s', '1960s': 'ws.eraName.1960s', '1890s': 'ws.eraName.1890s',
};
const presetKey = (id: string, f: 'label' | 'genre' | 'premise'): UiKey => `ws.preset.${id}.${f}` as UiKey;
const WRITE_ERR: Readonly<Record<WorkshopWriteError['code'], UiKey>> = { noSection: 'ws.err.noSection', noText: 'ws.err.noText', notArrived: 'ws.err.notArrived', suggest: 'next.rev.suggestKeepsWords' };

/** An option's key: its list's prefix and its value (ws.nameKind + person = ws.nameKind.person), every one in the pack. */
const keyOf = (prefix: string, value: string): UiKey => `${prefix}.${value}` as UiKey;
function asBookLanguage(lang: unknown): BookLanguage {
  return typeof lang === 'string' && (BOOK_LANGUAGES as readonly string[]).includes(lang) ? (lang as BookLanguage) : 'en';
}
function nextSeed(cur: string): string {
  const m = cur.match(/^(.*?)-(\d+)$/);
  return m ? `${m[1]}-${Number(m[2]) + 1}` : `${cur.trim() || 'workshop'}-2`;
}

/* Names and titles already shown for one book, language, era and kind, so a new batch never repeats them (a viewer's
   convenience on this device, never part of the book). */
type Seen = { displays: string[]; given: string[]; surnames: string[] };
const SEEN_KEY = 'beuk_ws_seen_v1';
function readSeen(): Record<string, Seen> {
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' ? (v as Record<string, Seen>) : {};
  } catch {
    return {};
  }
}
function writeSeen(v: Record<string, Seen>): void {
  try {
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(v));
  } catch {
    /* a private window or blocked storage: the batch is still made, repeats are only not remembered */
  }
}

/** What the panel shows of the open book, read from the shared Y.Doc (never a copy it writes back). */
type View = {
  generated: GeneratedBookData;
  title: string;
  description: string;
  characters: Character[];
  active: { id: string; title: string; synopsis: string; epigraph: SectionEpigraph | null; hasText: boolean } | null;
};
function readView(ydoc: Y.Doc, activeId: string | null): View {
  const meta = getMetaValue(ydoc, 'meta') as { title?: unknown; description?: unknown } | undefined;
  const bible = getMetaValue(ydoc, 'bible') as { entries?: unknown } | undefined;
  const entries = Array.isArray(bible?.entries) ? (bible!.entries as { id?: unknown; type?: unknown; name?: unknown; aliases?: unknown }[]) : [];
  const characters = entries
    .filter((e) => e && e.type === 'character' && typeof e.id === 'string' && typeof e.name === 'string' && e.name.trim())
    .map((e) => ({ id: e.id as string, name: (e.name as string).trim(), aliases: Array.isArray(e.aliases) ? (e.aliases as unknown[]).filter((a): a is string => typeof a === 'string') : [] }));
  let active: View['active'] = null;
  const key = activeId ? keyOfId(ydoc, activeId) : null;
  const map = key === null ? null : sectionByKey(ydoc, key);
  if (activeId && map instanceof Y.Map) {
    const ep = map.get('epigraph');
    const epv = (ep instanceof Y.AbstractType ? ep.toJSON() : ep) as SectionEpigraph | undefined;
    active = {
      id: activeId,
      title: String(map.get('title') ?? ''),
      synopsis: typeof map.get('synopsis') === 'string' ? String(map.get('synopsis')) : '',
      epigraph: epv && typeof epv.text === 'string' && epv.text.trim() ? epv : null,
      hasText: sectionMapHasBody(map),
    };
  }
  return {
    generated: readGenerated(ydoc),
    title: typeof meta?.title === 'string' ? meta.title : '',
    description: typeof meta?.description === 'string' ? meta.description : '',
    characters,
    active,
  };
}

export function WorkshopPanel({ shown }: { shown: boolean }) {
  const { t } = useLocale();
  const bk = useBook();
  const toast = useToast();
  const ydoc = bk.book?.ydoc ?? null;
  const bookId = bk.book?.id ?? '';
  // 1.0's language packs (book-language names, each language's quotation marks) are the closure's
  const [c, setC] = useState<Closure | null>(() => closureIfLoaded());
  useEffect(() => {
    if (!c && shown) void loadClosure().then(setC).catch(() => undefined);
  }, [c, shown]);

  // the book as it stands: re-read on every change of the book's values, its sections and their text while the panel
  // is shown (a saved card offers "Remove from…" only while the chapter's text still holds what was inserted; the
  // chapter's own editor is not on screen beside the panel, so its typing does not reach here)
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!ydoc || !shown) return;
    return watchBook(ydoc, () => setRev((n) => n + 1));
  }, [ydoc, shown]);
  const activeId = ydoc ? idAt(ydoc, bk.active) : null;
  const view = useMemo(() => (ydoc && shown ? readView(ydoc, activeId) : null), [ydoc, shown, activeId, rev]);

  const [sub, setSub] = useState<GenerateKind>('names');
  const [lastSub, setLastSub] = useState<Record<Group, GenerateKind>>({ naming: 'names', manuscript: 'epigraphs', prompts: 'prompts' });
  const [language, setLanguage] = useState<BookLanguage>(() => asBookLanguage(bk.bookLang));
  const [nameKind, setNameKind] = useState<NameKind>('person');
  const [gender, setGender] = useState<'any' | NonNullable<NameGender>>('any');
  const [titleStyle, setTitleStyle] = useState<TitleStyle>('literary');
  const [chapterStyle, setChapterStyle] = useState<ChapterStyle>('evocative');
  const [frameKind, setFrameKind] = useState<FrameKind>('letterhead');
  const [promptKind, setPromptKind] = useState<PromptKind>('scene');
  const [imageUse, setImageUse] = useState<ImageUse>('cover');
  const [imageMedium, setImageMedium] = useState<ImageMedium>('woodcut');
  const [imageMood, setImageMood] = useState<ImageMood>('auto');
  const [genre, setGenre] = useState('');
  const [era, setEra] = useState('');
  const [premise, setPremise] = useState('');
  const [seed, setSeed] = useState('chapter-1');
  const [seen, setSeen] = useState<Record<string, Seen>>(() => readSeen());
  const [usedSeeds, setUsedSeeds] = useState<Set<string>>(() => new Set());
  const [drawer, setDrawer] = useState<'presets' | 'options' | null>(null);
  const [candidatesBySub, setCandidatesBySub] = useState<Partial<Record<GenerateKind, GeneratedItem[]>>>({});
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState<string | null>(null);
  const [takeBack, setTakeBack] = useState<TakeBackAsk | null>(null);
  const [epiAsk, setEpiAsk] = useState<EpigraphAsk | null>(null);

  useEffect(() => {
    setLanguage(asBookLanguage(bk.bookLang));
    setCandidatesBySub({});
    setUsedSeeds(new Set());
  }, [bookId, bk.bookLang]);

  const candidates = candidatesBySub[sub] ?? [];
  const setCandidates = (next: GeneratedItem[] | ((prev: GeneratedItem[]) => GeneratedItem[])) => {
    setCandidatesBySub((prev) => {
      const cur = prev[sub] ?? [];
      return { ...prev, [sub]: typeof next === 'function' ? next(cur) : next };
    });
  };

  if (!ydoc || !view || !c) return null;
  const packs = (c.api as unknown as { LANG_PACKS: Record<string, { native?: string; dq?: [string, string] }> }).LANG_PACKS;
  const langName = (code: string) => packs[code]?.native ?? code;
  const quote = (lang: string, text: string) => {
    const dq = packs[lang]?.dq ?? packs[bk.bookLang]?.dq ?? ['“', '”'];
    return dq[0] + text + dq[1];
  };
  // a field that still holds a preset's or an era's words in the interface language goes to the generator in English
  const canonical = (value: string, field: 'genre' | 'era' | 'premise'): string => {
    const v = value.trim();
    if (!v) return v;
    if (field === 'era') for (const [en, key] of Object.entries(ERA_KEY)) if (t(key) === v) return en;
    if (field !== 'era') for (const p of PROMPT_SUGGESTIONS) if (t(presetKey(p.id, field)) === v) return p[field];
    return v;
  };
  const g = view.generated;
  const accepted = new Set<string>(
    (['names', 'titles', 'chapters', 'epigraphs', 'frames', 'prompts', 'imagePrompts'] as const).flatMap((l) => (g[l] ?? []).map((x) => x.id)),
  );
  const savedCount = (k: GenerateKind): number => (g[LIST_OF[k]] ?? []).length;
  const group = GROUPS.find((x) => x.items.includes(sub)) ?? GROUPS[0]!;
  const eraProfile = detectEraProfile(canonical(era, 'era'), canonical(genre, 'genre'));
  const noRepeat = sub === 'names' || sub === 'titles';
  const scopeKey = `${bookId}|${language}|${eraProfile}|` + (sub === 'titles' ? `title:${titleStyle}` : nameKind);
  const seenCount = seen[scopeKey]?.displays.length ?? 0;
  const usesPremise = sub === 'titles' || sub === 'chapters' || sub === 'prompts' || sub === 'images';
  const eraOnBar = sub === 'names' || sub === 'epigraphs' || sub === 'frames';
  const genreOnBar = sub === 'epigraphs';

  /** Run a write against the book; a refusal (a chapter whose text has not arrived) is said, never swallowed. */
  const write = (fn: () => void, done?: string) => {
    try {
      fn();
      if (done) {
        setFlash(done);
        window.setTimeout(() => setFlash((f) => (f === done ? null : f)), 1800);
      }
    } catch (e) {
      toast(t(e instanceof WorkshopWriteError ? WRITE_ERR[e.code] : 'ws.err.unknown'), 'TriangleAlert');
    }
  };

  type Over = Partial<{ genre: string; era: string; premise: string; promptKind: PromptKind; titleStyle: TitleStyle; chapterStyle: ChapterStyle; imageUse: ImageUse; imageMedium: ImageMedium; imageMood: ImageMood }>;
  const generate = (o: Over = {}) => {
    const eGenre = canonical(o.genre ?? genre, 'genre'), eEra = canonical(o.era ?? era, 'era'), ePremise = canonical(o.premise ?? premise, 'premise');
    const ePromptKind = o.promptKind ?? promptKind, eTitleStyle = o.titleStyle ?? titleStyle, eChapterStyle = o.chapterStyle ?? chapterStyle;
    const eImageUse = o.imageUse ?? imageUse, eImageMedium = o.imageMedium ?? imageMedium, eImageMood = o.imageMood ?? imageMood;
    const profile = detectEraProfile(eEra, eGenre);
    const p = ePremise.toLowerCase();
    const roll = `${bookId}|${language}|${profile}|` + ({
      names: nameKind,
      titles: `title:${eTitleStyle}`,
      chapters: `ch:${eChapterStyle}|${p}`,
      epigraphs: `ep:${eGenre.toLowerCase()}`,
      frames: `fr:${frameKind}`,
      prompts: `pr:${ePromptKind}|${p}`,
      images: `img:${eImageUse}:${eImageMedium}:${eImageMood}|${p}`,
    } as Record<GenerateKind, string>)[sub];
    // a seed used for this setting already moves on, so Generate never deals the same batch twice
    let s = seed.trim() || 'chapter-1';
    if (usedSeeds.has(`${roll}|${s}`)) {
      s = nextSeed(s);
      setSeed(s);
    }
    const req: GenerateRequest = { kind: sub, count: BATCH, language, seed: s };
    if (eGenre) req.genre = eGenre;
    if (eEra) req.era = eEra;
    if (sub === 'names') {
      req.nameKind = nameKind;
      if (nameKind === 'person') req.gender = gender;
    } else if (sub === 'titles') req.titleStyle = eTitleStyle;
    else if (sub === 'chapters') req.chapterStyle = eChapterStyle;
    else if (sub === 'frames') req.frameKind = frameKind;
    else if (sub === 'prompts') req.promptKind = ePromptKind;
    else if (sub === 'images') {
      req.imageUse = eImageUse;
      req.imageMedium = eImageMedium;
      if (eImageMood !== 'auto') req.imageMood = eImageMood;
    }
    if (ePremise && (sub === 'titles' || sub === 'chapters' || sub === 'prompts' || sub === 'images')) req.premise = ePremise;
    const mode = sub === 'names' ? 'names' : sub === 'titles' ? 'titles' : null;
    setError(null);
    try {
      const res = generateDeterministic(req, undefined, mode ? exclusions(roll, mode) : undefined);
      setCandidates(res.items);
      setUsedSeeds((prev) => new Set(prev).add(`${roll}|${s}`));
      if (mode) remember(roll, res.items, mode);
    } catch (e) {
      // the generator's own reason is for the developer (the console); the writer is told what to do
      console.error('Workshop generator:', e);
      setError(t('ws.err.generate'));
    }
  };
  const exclusions = (key: string, mode: 'names' | 'titles'): NameExclusionSet => {
    const b = seen[key];
    const ex = { displays: new Set(b?.displays), given: new Set(b?.given), surnames: new Set(b?.surnames) } satisfies NameExclusionSet;
    if (mode === 'titles') {
      for (const it of g.titles ?? []) ex.displays.add(it.title.trim().toLowerCase());
      if (view.title.trim()) ex.displays.add(view.title.trim().toLowerCase());
      return ex;
    }
    for (const name of [...(g.names ?? []).map((n) => n.display), ...view.characters.map((c) => c.name)]) {
      const p = extractNameParts(name);
      if (p.display) ex.displays.add(p.display);
      if (p.given) ex.given.add(p.given);
      if (p.surname) ex.surnames.add(p.surname);
    }
    return ex;
  };
  const remember = (key: string, items: GeneratedItem[], mode: 'names' | 'titles') => {
    setSeen((prev) => {
      const cur = prev[key] ?? { displays: [], given: [], surnames: [] };
      const d = new Set(cur.displays), gv = new Set(cur.given), sn = new Set(cur.surnames);
      for (const it of items) {
        if (mode === 'titles' && 'title' in it) d.add(it.title.trim().toLowerCase());
        if (mode === 'names' && 'display' in it) {
          const p = extractNameParts(it.display);
          if (p.display) d.add(p.display);
          if (it.kind === 'person') {
            if (p.given) gv.add(p.given);
            if (p.surname) sn.add(p.surname);
          }
        }
      }
      const next = { ...prev, [key]: { displays: [...d], given: [...gv], surnames: [...sn] } };
      writeSeen(next);
      return next;
    });
  };
  const forgetSeen = () => {
    setSeen((prev) => {
      const next = { ...prev };
      delete next[scopeKey];
      writeSeen(next);
      return next;
    });
    setUsedSeeds(new Set());
  };
  const usePreset = (s: PromptSuggestion) => {
    // the fields show the preset in the interface language; generate() hands the generator its English (canonical)
    setGenre(t(presetKey(s.id, 'genre')));
    setEra(ERA_KEY[s.era] ? t(ERA_KEY[s.era]!) : s.era);
    setPremise(t(presetKey(s.id, 'premise')));
    setPromptKind(s.promptKind);
    if (s.titleStyle) setTitleStyle(s.titleStyle);
    setChapterStyle(s.chapterStyle);
    setImageUse(s.imageUse);
    setImageMedium(s.imageMedium);
    setDrawer(null);
    generate({ genre: s.genre, era: s.era, premise: s.premise, promptKind: s.promptKind, titleStyle: s.titleStyle, chapterStyle: s.chapterStyle, imageUse: s.imageUse, imageMedium: s.imageMedium });
  };
  const pick = (k: GenerateKind) => {
    setSub(k);
    if (k === 'names' || k === 'epigraphs' || k === 'frames') setDrawer((d) => (d === 'presets' ? null : d));
    setError(null);
  };
  const useBookContext = () => {
    const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
    const syn = clean(view.active?.synopsis ?? '');
    const desc = clean(view.description);
    const chTitle = clean(view.active?.title ?? '');
    const bkTitle = clean(view.title);
    const cast = view.characters.slice(0, 2).map((ch) => ch.name).join(' and ');
    const picked = (
      syn ||
      desc ||
      (chTitle && bkTitle ? `${chTitle} — ${bkTitle}` : chTitle || (cast && bkTitle ? `${cast} in ${bkTitle}` : bkTitle))
    ).slice(0, 190).trim();
    if (!picked) {
      toast(t('next.ws.noBookContext'), 'Info');
      return;
    }
    setPremise(picked);
  };
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      generate();
    }
  };

  const accept = (item: GeneratedItem) => write(() => acceptGenerated(ydoc, LIST_OF[sub], item as never));
  const remove = async (list: GeneratedList, id: string) => {
    // removing an accepted name: History keeps the book as it was first (1.0's autoSnapshot)
    if (list === 'names') {
      try {
        const c = closureIfLoaded() ?? (await loadClosure());
        autoSnapshot(c, ydoc, 'wsremove', deskIsUntouchedSample(c, ydoc));
      } catch (e) {
        toast(t('ws.err.unknown'), 'TriangleAlert');
        return;
      }
    }
    write(() => removeGenerated(ydoc, list, id));
  };
  const active = view.active;
  /* The chapter's epigraph, attached or removed (2026-12-11): History keeps the book as it was first (1.0's
     autoSnapshot), then the change, then a message with Undo (chop.undo) that puts the previous epigraph back only while
     the chapter still holds what this wrote (generators/model.ts undoEpigraphChange). `was`: the epigraph the writer
     saw; when the chapter no longer holds it at this moment, nothing is written and the message says so. */
  const changeEpigraph = async (sectionId: string, chapter: string, was: SectionEpigraph | null, next: SectionEpigraph | null) => {
    let rec: EpigraphChange;
    let ms: number | undefined;
    try {
      const c = closureIfLoaded() ?? (await loadClosure());
      ms = c.api.CHOP_TOAST_MS;
      if (!sameEpigraph(sectionEpigraph(ydoc, sectionId), was)) {
        toast(t('wsremove.stale'), 'TriangleAlert');
        return;
      }
      autoSnapshot(c, ydoc, 'wsepigraph', deskIsUntouchedSample(c, ydoc));
      rec = changeSectionEpigraph(ydoc, sectionId, next);
    } catch (e) {
      toast(t(e instanceof WorkshopWriteError ? WRITE_ERR[e.code] : 'ws.err.unknown'), 'TriangleAlert');
      return;
    }
    toast(t(!next ? 'wsepi.removed' : was ? 'wsepi.replaced' : 'wsepi.attached', { chapter }), next ? 'Check' : 'Eraser', {
      label: t('chop.undo'),
      ms,
      onClick: () => {
        const ok = undoEpigraphChange(rec);
        toast(ok ? t('chop.undone') : t('wsremove.undoChanged', { snap: t('history.auto.wsepigraph') }), ok ? 'Undo2' : 'History');
      },
    });
  };
  /** Attach: the same epigraph again changes nothing; a different one where there is one asks first. */
  const attachEpigraph = (e: EpigraphItem) => {
    if (!active) return;
    const chapter = active.title.trim() ? active.title.trim() : t('side.untitled');
    const next: SectionEpigraph = { text: e.text, attributedTo: e.attributedTo };
    let now: SectionEpigraph | null;
    try {
      now = sectionEpigraph(ydoc, active.id);
    } catch (err) {
      toast(t(err instanceof WorkshopWriteError ? WRITE_ERR[err.code] : 'ws.err.unknown'), 'TriangleAlert');
      return;
    }
    if (now && sameEpigraph(now, next)) {
      toast(t('wsepi.already', { chapter }), 'Info');
      return;
    }
    if (now) {
      setEpiAsk({ sectionId: active.id, chapter, now, next });
      return;
    }
    void changeEpigraph(active.id, chapter, null, next);
  };
  const imageLine = (img: ImagePromptItem) =>
    `${t(keyOf('ws.imageUse', img.use))} · ${t(keyOf('ws.imageMedium', img.medium))} · ${t('ws.aspectLabel')}: ${img.aspectRatio}`;
  const copy = async (img: ImagePromptItem) => {
    try {
      await navigator.clipboard.writeText(img.prompt);
      setFlash('copy:' + img.id);
      window.setTimeout(() => setFlash((f) => (f === 'copy:' + img.id ? null : f)), 1800);
    } catch {
      toast(t('ws.copyRefused'), 'TriangleAlert');
    }
  };

  const select = <V extends string>(label: UiKey, value: V, values: readonly V[], prefix: string, set: (v: V) => void) => (
    <select className="txt-input ws-ctl" aria-label={t(label)} value={value} onChange={(e) => set(e.target.value as V)}>
      {values.map((v) => (
        <option key={v} value={v}>
          {t(keyOf(prefix, v))}
        </option>
      ))}
    </select>
  );
  const text = (label: UiKey, value: string, set: (v: string) => void, placeholder: UiKey, opts: { list?: string; wide?: boolean; mono?: boolean } = {}) => (
    <input
      type="text"
      className={'txt-input ws-ctl' + (opts.wide ? ' ws-grow' : '') + (opts.mono ? ' ws-mono' : '')}
      aria-label={t(label)}
      list={opts.list}
      value={value}
      onChange={(e) => set(e.target.value)}
      onKeyDown={onEnter}
      placeholder={t(placeholder)}
    />
  );
  const eraInput = text('ws.era', era, setEra, 'ws.eraPlaceholder', { list: 'ws-era-presets', wide: true });
  const premiseInput = text('ws.premise', premise, setPremise, 'ws.premisePlaceholder', { wide: true });

  const body = (item: GeneratedItem, kind: GenerateKind): ReactNode => {
    switch (kind) {
      case 'names': {
        const n = item as NameItem;
        return (
          <>
            <div className="ws-title">
              {n.display}
              {n.transliteration && <span className="ws-translit"> ({n.transliteration})</span>}
            </div>
            <p className="ws-meta">{n.meaning}</p>
          </>
        );
      }
      case 'epigraphs': {
        const e = item as EpigraphItem;
        return (
          <>
            <blockquote className="ws-quote">{quote(e.language, e.text)}</blockquote>
            <p className="ws-meta">— {e.attributedTo}</p>
          </>
        );
      }
      case 'frames': {
        const f = item as FrameItem;
        return (
          <dl className="ws-fields">
            {f.fields.map((x, i) => (
              <Fragment key={i}>
                <dt>{x.label}</dt>
                <dd>{x.value}</dd>
              </Fragment>
            ))}
          </dl>
        );
      }
      case 'titles': {
        const b = item as BookTitleItem;
        return (
          <>
            <div className="ws-title">{b.title}</div>
            {b.subtitle && <p className="ws-sub">{b.subtitle}</p>}
            <p className="ws-meta">
              {t('ws.taglineLabel')}: {b.tagline}
            </p>
          </>
        );
      }
      case 'chapters': {
        const c = item as ChapterNameItem;
        return (
          <>
            <div className="ws-title">{c.title}</div>
            {c.subtitle && <p className="ws-sub">{c.subtitle}</p>}
            <p className="ws-meta">{c.note}</p>
          </>
        );
      }
      case 'prompts': {
        const p = item as PromptItem;
        return (
          <>
            <div className="ws-title">{p.title}</div>
            <p className="ws-text">{p.prompt}</p>
            <p className="ws-meta ws-it">
              {t('ws.craftHook')}: {p.hook}
            </p>
          </>
        );
      }
      case 'images': {
        const img = item as ImagePromptItem;
        const ratio = img.aspectRatio.replace(':', ' / ');
        return (
          <>
            <div className="ws-title">{img.title}</div>
            <div className="ws-tech ws-tech-img">
              <span className="ws-ratio-box" style={{ aspectRatio: ratio }} aria-hidden="true" />
              <span>{imageLine(img)}</span>
            </div>
            <p className="ws-text">{img.prompt}</p>
            <p className="ws-meta ws-it">
              {t('ws.altTextLabel')}: {img.altText}
            </p>
          </>
        );
      }
    }
  };
  const needsChapter = active ? undefined : t('ws.noActiveSection');
  /* The way back (generators/placements.ts): what this saved item wrote into the book, as the book holds it now.
     An insert still there exactly once: a "Remove from…" button per chapter; changed, there more than once, or its
     text not arrived in this tab: one line that says so, and nothing destructive; its chapter gone: nothing. An
     applied title the book still reads: a "Restore previous…" button. An item saved before this has no record and
     shows nothing. */
  const chapterName = (title: string) => (title.trim() ? title.trim() : t('side.untitled'));
  const placed = (item: GeneratedItem): { lines: ReactNode; buttons: ReactNode } => {
    const list = LIST_OF[sub];
    if (list === 'frames' || list === 'imagePrompts') {
      const st = insertStatuses(ydoc, item as { id: string; placements?: never });
      const lines = st.map((s, i) =>
        s.state === 'changed' || s.state === 'many' || s.state === 'notArrived' ? (
          <p key={'l' + i} className="ws-meta ws-placed" data-state={s.state}>
            {t(s.state === 'changed' ? 'wsremove.changed' : s.state === 'many' ? 'wsremove.many' : 'wsremove.notArrived', { chapter: chapterName(s.title) })}
          </p>
        ) : null,
      );
      const buttons = st.map((s, i) =>
        s.state === 'present' ? (
          <button
            key={'b' + i}
            type="button"
            className="tb-btn ws-btn ws-takeback"
            aria-haspopup="dialog"
            onClick={() => setTakeBack({ kind: 'insert', list, itemId: item.id, sectionId: s.sectionId, text: s.text, chapter: chapterName(s.title) })}
          >
            {t('wsremove.removeFrom', { chapter: chapterName(s.title) })}
          </button>
        ) : null,
      );
      return { lines, buttons };
    }
    if (list === 'chapters' || list === 'titles') {
      const buttons = titleStatuses(ydoc, item as { id: string; placements?: never }).map((s, i) =>
        s.state === 'applies' ? (
          <button
            key={'r' + i}
            type="button"
            className="tb-btn ws-btn ws-takeback"
            aria-haspopup="dialog"
            title={t('wsremove.goesBack', { value: s.placement.titleBefore ?? t('wsremove.none') })}
            onClick={() => setTakeBack({ kind: 'title', list, itemId: item.id, placement: s.placement })}
          >
            {t(s.placement.kind === 'bookTitle' ? 'wsremove.restoreBookTitle' : 'wsremove.restoreTitle')}
          </button>
        ) : null,
      );
      return { lines: null, buttons };
    }
    return { lines: null, buttons: null };
  };
  const savedActs = (item: GeneratedItem): ReactNode => {
    const rm = (
      <button type="button" className="ol-link" onClick={() => void remove(LIST_OF[sub], item.id)}>
        {t('ws.remove')}
      </button>
    );
    switch (sub) {
      case 'names': {
        const n = item as NameItem;
        return (
          <>
            {view.characters.length > 0 && (
              <button type="button" className="tb-btn ws-btn" onClick={() => setRenameTo(n.display)}>
                {t('ws.rename.open')}
              </button>
            )}
            {rm}
          </>
        );
      }
      case 'titles': {
        const b = item as BookTitleItem;
        return (
          <>
            <button type="button" className="tb-btn ws-btn" title={t('ws.tip.applyBookTitle')} onClick={() => write(() => applyBookTitleRecorded(ydoc, b), 'title:' + b.id)}>
              {flash === 'title:' + b.id ? t('ws.appliedBookTitle') : t('ws.applyBookTitle')}
            </button>
            <button
              type="button"
              className="tb-btn ws-btn"
              onClick={() =>
                write(
                  () => saveToNotebook(ydoc, { id: 'nb-' + b.id, title: t('ws.note.titleIdea', { title: b.title }), body: [b.title, b.subtitle, `${t('ws.taglineLabel')}: ${b.tagline}`].filter(Boolean).join('\n\n') }),
                  'nb:' + b.id,
                )
              }
            >
              {flash === 'nb:' + b.id ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
            </button>
            {rm}
          </>
        );
      }
      case 'chapters': {
        const c = item as ChapterNameItem;
        return (
          <>
            <button type="button" className="tb-btn ws-btn" disabled={!active} title={needsChapter ?? t('ws.tip.applyChapter')} onClick={() => active && write(() => applyChapterTitleRecorded(ydoc, active.id, c), 'ch:' + c.id)}>
              {flash === 'ch:' + c.id ? t('ws.appliedChapterTitle') : t('ws.applyChapterTitle')}
            </button>
            {rm}
          </>
        );
      }
      case 'epigraphs': {
        const e = item as EpigraphItem;
        return (
          <>
            <button type="button" className="tb-btn ws-btn" disabled={!active} title={needsChapter ?? t('ws.tip.attachEpigraph')} onClick={() => attachEpigraph(e)}>
              {t('ws.attachEpigraph')}
            </button>
            {rm}
          </>
        );
      }
      case 'frames': {
        const f = item as FrameItem;
        return (
          <>
            <button
              type="button"
              className="tb-btn ws-btn"
              disabled={!active || !active.hasText}
              title={needsChapter ?? t('ws.tip.insertFrame')}
              onClick={() => active && write(() => insertRecorded(ydoc, 'frames', f.id, active.id, formatFrameAsContainer(f, t(keyOf('ws.frameKind', f.kind)))), 'fr:' + f.id)}
            >
              {flash === 'fr:' + f.id ? t('ws.inserted') : t('ws.insertFrame')}
            </button>
            {rm}
          </>
        );
      }
      case 'prompts': {
        const p = item as PromptItem;
        return (
          <>
            <button
              type="button"
              className="tb-btn ws-btn"
              title={t('ws.tip.saveNotebook')}
              onClick={() => write(() => saveToNotebook(ydoc, { id: 'nb-' + p.id, title: p.title, body: `${p.prompt}\n\n${t('ws.craftHook')}: ${p.hook}` }), 'nb:' + p.id)}
            >
              {flash === 'nb:' + p.id ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
            </button>
            {rm}
          </>
        );
      }
      case 'images': {
        const img = item as ImagePromptItem;
        const brief = `${imageLine(img)}\n${img.prompt}\n${t('ws.altTextLabel')}: ${img.altText}`;
        return (
          <>
            <button type="button" className="tb-btn ws-btn" title={t('ws.tip.copyImagePrompt')} onClick={() => void copy(img)}>
              {flash === 'copy:' + img.id ? t('ws.copiedPrompt') : t('ws.copyPrompt')}
            </button>
            <button type="button" className="tb-btn ws-btn" onClick={() => write(() => saveToNotebook(ydoc, { id: 'nb-' + img.id, title: img.title, body: brief }), 'nb:' + img.id)}>
              {flash === 'nb:' + img.id ? t('ws.savedToNotebook') : t('ws.saveToNotebook')}
            </button>
            <button
              type="button"
              className="tb-btn ws-btn"
              disabled={!active || !active.hasText}
              title={needsChapter ?? t('ws.tip.insertImageBrief')}
              onClick={() => active && write(() => insertRecorded(ydoc, 'imagePrompts', img.id, active.id, `::: note ${t('ws.note.brief', { title: img.title })}\n${brief}\n:::`), 'br:' + img.id)}
            >
              {flash === 'br:' + img.id ? t('ws.inserted') : t('ws.insertImageBrief')}
            </button>
            {rm}
          </>
        );
      }
      default:
        return rm;
    }
  };
  const saved = (g[LIST_OF[sub]] ?? []) as GeneratedItem[];
  const names = g.names ?? [];

  return (
    <div className="ws-root">
      <div className="ol-head">
        <div>
          <h2>{t('ws.heading')}</h2>
          <p>{t('ws.subtitle')}</p>
        </div>
      </div>

      <div className="ws-groups" role="group" aria-label={t('ws.heading')}>
        {GROUPS.map((x) => (
          <button
            key={x.id}
            type="button"
            className="ws-group"
            aria-pressed={x.id === group.id}
            onClick={() => pick(lastSub[x.id] ?? x.items[0]!)}
          >
            {t(x.label)}
          </button>
        ))}
      </div>
      <div className="ws-subrow">
        <div className="ws-subs" role="group" aria-label={t(group.label)}>
          {group.items.map((k) => (
            <button
              key={k}
              type="button"
              className="ol-chip"
              aria-pressed={sub === k}
              onClick={() => {
                pick(k);
                setLastSub((prev) => ({ ...prev, [group.id]: k }));
              }}
            >
              {t(SUB_LABEL[k])}
              {savedCount(k) > 0 && <span className="ws-count">{savedCount(k)}</span>}
            </button>
          ))}
        </div>
        <div className="ws-toggles">
          {usesPremise && (
            <button type="button" className="ol-link" id="wsFromBook" title={t('next.ws.useBookTip')} onClick={useBookContext}>
              {t('next.ws.useBook')}
            </button>
          )}
          {usesPremise && (
            <button type="button" className="ol-link" aria-expanded={drawer === 'presets'} title={t('ws.presetsTip')} onClick={() => setDrawer((d) => (d === 'presets' ? null : 'presets'))}>
              {t('ws.presets')}
            </button>
          )}
          <button type="button" className="ol-link" aria-expanded={drawer === 'options'} onClick={() => setDrawer((d) => (d === 'options' ? null : 'options'))}>
            {t('ws.options')}
          </button>
        </div>
      </div>

      <datalist id="ws-era-presets">
        {ERA_PRESETS.map((p) => (
          <option key={p} value={ERA_KEY[p] ? t(ERA_KEY[p]!) : p} />
        ))}
      </datalist>

      {usesPremise && drawer === 'presets' && (
        <div className="ws-drawer">
          <p className="ws-hint">{t('ws.presetsHint')}</p>
          <div className="ws-presets">
            {PROMPT_SUGGESTIONS.map((s) => (
              <button key={s.id} type="button" className="ws-preset" title={t(presetKey(s.id, 'premise'))} onClick={() => usePreset(s)}>
                <b>{t(presetKey(s.id, 'label'))}</b>
                <span>{t(presetKey(s.id, 'premise'))}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {drawer === 'options' && (
        <div className="ws-drawer ws-options">
          <label title={t('ws.tip.language')}>
            <span className="field-lab">{t('ws.language')}</span>
            <select className="txt-input ws-ctl" value={language} onChange={(e) => setLanguage(e.target.value as BookLanguage)}>
              {BOOK_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {langName(code)} ({code})
                </option>
              ))}
            </select>
          </label>
          {!genreOnBar && (
            <label>
              <span className="field-lab">{t('ws.genre')}</span>
              {text('ws.genre', genre, setGenre, 'ws.genrePlaceholder')}
            </label>
          )}
          {!eraOnBar && (
            <label>
              <span className="field-lab">{t('ws.era')}</span>
              {text('ws.era', era, setEra, 'ws.eraPlaceholder', { list: 'ws-era-presets' })}
            </label>
          )}
          <label title={t('ws.tip.seedSame')}>
            <span className="field-lab">{t('ws.seed')}</span>
            {text('ws.seed', seed, setSeed, 'ws.seed', { mono: true })}
          </label>
        </div>
      )}

      <div className="ws-bar">
        {sub === 'names' && (
          <>
            {select('ws.nameKind', nameKind, NAME_KINDS, 'ws.nameKind', setNameKind)}
            {nameKind === 'person' && select('ws.gender', gender, ['any', 'f', 'm', 'n'] as const, 'ws.gender', setGender)}
            {eraInput}
          </>
        )}
        {sub === 'titles' && (
          <>
            {select('ws.titleStyle', titleStyle, TITLE_STYLES, 'ws.titleStyle', setTitleStyle)}
            {premiseInput}
          </>
        )}
        {sub === 'chapters' && (
          <>
            {select('ws.chapterStyle', chapterStyle, CHAPTER_STYLES, 'ws.chapterStyle', setChapterStyle)}
            {premiseInput}
          </>
        )}
        {sub === 'epigraphs' && (
          <>
            {text('ws.genre', genre, setGenre, 'ws.genrePlaceholder', { wide: true })}
            {eraInput}
          </>
        )}
        {sub === 'frames' && (
          <>
            {select('ws.frameKind', frameKind, FRAME_KINDS, 'ws.frameKind', setFrameKind)}
            {eraInput}
          </>
        )}
        {sub === 'prompts' && (
          <>
            {select('ws.promptKind', promptKind, PROMPT_KINDS, 'ws.promptKind', setPromptKind)}
            {premiseInput}
          </>
        )}
        {sub === 'images' && (
          <>
            {select('ws.imageUse', imageUse, IMAGE_USES, 'ws.imageUse', setImageUse)}
            {select('ws.imageMedium', imageMedium, IMAGE_MEDIA, 'ws.imageMedium', setImageMedium)}
            {select('next.ws.imageMood', imageMood, IMAGE_MOODS, 'next.ws.mood', setImageMood)}
            {premiseInput}
          </>
        )}
        <button type="button" className="tb-btn primary" onClick={() => generate()}>
          {t('ws.generate')}
        </button>
      </div>
      {noRepeat && (
        <div className="ws-note">
          <span>{seenCount > 0 ? t('ws.shownNoRepeats', { n: seenCount }) : t('ws.noRepeats')}</span>
          {seenCount > 0 && (
            <button type="button" className="ol-link" onClick={forgetSeen}>
              {t('ws.forgetShown')}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="ws-error" role="alert">
          {error}
        </p>
      )}

      <section className="ol-group" aria-labelledby="wsCandH">
        <h3 id="wsCandH">{t('ws.candidates')}</h3>
        {candidates.length === 0 ? (
          <p className="ws-empty">{t('ws.candidatesEmpty')}</p>
        ) : (
          <ul className="ws-list">
            {candidates.map((item) => {
              const isIn = accepted.has(item.id);
              return (
                <li key={item.id} className="ws-card">
                  <div className="ws-main">{body(item, sub)}</div>
                  <div className="ws-acts">
                    {sub === 'images' && (
                      <button type="button" className="tb-btn ws-btn" title={t('ws.tip.copyImagePrompt')} onClick={() => void copy(item as ImagePromptItem)}>
                        {flash === 'copy:' + item.id ? t('ws.copiedPrompt') : t('ws.copyPrompt')}
                      </button>
                    )}
                    <button type="button" className="tb-btn primary ws-btn" disabled={isIn} onClick={() => accept(item)}>
                      {isIn ? t('ws.accepted') : t('ws.accept')}
                    </button>
                    <button type="button" className="tb-btn ws-btn" onClick={() => setCandidates((prev) => prev.filter((x) => x.id !== item.id))}>
                      {t('ws.reject')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="ol-group" aria-labelledby="wsSavedH">
        <h3 id="wsSavedH">{t('ws.savedHeading')}</h3>
        {sub === 'epigraphs' && active?.epigraph && (
          <div className="ws-card ws-current">
            <div className="ws-main">
              <div className="field-lab">
                {t('ws.currentEpigraph')}
                {active.title ? ` · ${active.title}` : ''}
              </div>
              <blockquote className="ws-quote">{quote(bk.bookLang, active.epigraph.text)}</blockquote>
              {active.epigraph.attributedTo && <p className="ws-meta">— {active.epigraph.attributedTo}</p>}
            </div>
            <div className="ws-acts">
              <button
                type="button"
                className="tb-btn ws-btn"
                onClick={() => void changeEpigraph(active.id, active.title.trim() ? active.title.trim() : t('side.untitled'), active.epigraph, null)}
              >
                {t('ws.clearEpigraph')}
              </button>
            </div>
          </div>
        )}
        {saved.length === 0 ? (
          <p className="ws-empty">{t('ws.savedEmpty')}</p>
        ) : (
          <ul className="ws-list">
            {saved.map((item) => {
              const p = placed(item);
              return (
                <li key={item.id} className="ws-card">
                  <div className="ws-main">
                    {body(item, sub)}
                    {p.lines}
                  </div>
                  <div className="ws-acts">
                    {savedActs(item)}
                    {p.buttons}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {renameTo !== null && (
        <RenameDialog open onClose={() => setRenameTo(null)} ydoc={ydoc} to={renameTo} characters={view.characters} />
      )}
      <TakeBackDialog ask={takeBack} onClose={() => setTakeBack(null)} ydoc={ydoc} />
      <EpigraphDialog
        ask={epiAsk}
        onClose={() => setEpiAsk(null)}
        quote={(text) => quote(bk.bookLang, text)}
        onConfirm={(ask) => {
          setEpiAsk(null);
          void changeEpigraph(ask.sectionId, ask.chapter, ask.now, ask.next);
        }}
      />
    </div>
  );
}
