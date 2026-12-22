import { useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { escKey } from '@book/editor/index.js';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { editorText } from './insert';
import {
  measurePoemCadence,
  POEM_BGS,
  poemAlign,
  poemBg,
  poemCan,
  poemGap,
  poemKeep,
  poemOn,
  setPoemAlign,
  setPoemBg,
  setPoemGap,
  setPoemKeep,
  setPoemOn,
  type PoemAlign,
  type PoemBg,
  type PoemCadence,
  type PoemGap,
} from './poem';
import { PoemShareDialog } from './PoemShare';
import { isAgoraExportAllowed, useAgoraState } from '../agora/state';

/* BEUK:poemmode — Poem Mode on the writer's desk (the rules are in poem.ts):

   - PoemButton: the P in the insert toolbar. An ordinary toggle button:
     aria-pressed says whether the open chapter is a poem, the tooltip and
     the accessible name are "Poem Mode". It writes the section's `mode`
     and nothing else.
   - PoemStrip: the quiet strip under the toolbar while the chapter is a
     poem. Its first row: the label; how the lines are set, Centred / Left /
     Right (the desk's own .seg control: buttons, each with aria-pressed, as
     the outline's view switch is; named with the cover maker's own words,
     creator.alignCenter, creator.alignLeft, creator.alignRight); the space
     between stanzas, Tight / Standard / Airy; and Keep stanzas whole (a
     toggle, aria-pressed). Its second row: the poem's page, Plain and six
     light paper colours (round swatches, each a button with its name as
     its accessible name and tooltip), and the count of lines and stanzas,
     with the syllables of the line the caret is on where the line is in
     Latin letters (an estimate). The count is plain text, not a live
     region: it changes with every key, and a screen reader would read it
     out at each one.
     In a right-to-left book the lines of a "left" poem range at the right,
     where its lines begin (the book's stylesheet mirrors, as it does for a
     verse block), so there "left" is named Right and "right" is named Left;
     what is stored is the same.

     Share poem opens the poem's own dialog (PoemShare.tsx): its card as a
     picture, and a reading link to this one page.

   Both show only what the section stores (usePoem re-reads it when the
   section changes, here or in another tab), so they can never disagree
   with the page beside them. */

export type Poem = {
  can: boolean;
  on: boolean;
  align: PoemAlign;
  gap: PoemGap;
  keep: boolean;
  bg: PoemBg;
};

const KEYS = ['kind', 'type', 'mode', 'verseAlign', 'stanzaGap', 'stanzaKeep', 'poemBg'].map(escKey);
const readPoem = (section: Y.Map<unknown> | null): Poem => ({
  can: poemCan(section),
  on: poemOn(section),
  align: poemAlign(section),
  gap: poemGap(section),
  keep: poemKeep(section),
  bg: poemBg(section),
});
const same = (a: Poem, b: Poem): boolean =>
  a.can === b.can &&
  a.on === b.on &&
  a.align === b.align &&
  a.gap === b.gap &&
  a.keep === b.keep &&
  a.bg === b.bg;

/** The open section's Poem Mode, as stored; re-read when any poem field changes. */
export function usePoem(section: Y.Map<unknown> | null): Poem {
  const [p, setP] = useState<Poem>(() => readPoem(section));
  useEffect(() => {
    const sync = () =>
      setP((cur) => {
        const next = readPoem(section);
        return same(cur, next) ? cur : next;
      });
    sync();
    if (!section) return;
    const on = (e: Y.YMapEvent<unknown>) => {
      if (KEYS.some((k) => e.keysChanged.has(k))) sync();
    };
    section.observe(on);
    return () => section.unobserve(on);
  }, [section]);
  return p;
}

/** The page's classes for a poem (poem.css), with their leading space; none for prose. */
export const poemClasses = (p: Poem): string =>
  p.on ? ' ms-poem ms-poem-' + p.align + (p.gap !== 'normal' ? ' ms-poem-gap-' + p.gap : '') + (p.bg ? ' ms-poem-bg ms-poem-bg-' + p.bg : '') : '';

const EMPTY_CADENCE: PoemCadence = { lines: 0, stanzas: 0, activeLine: 0, activeSyllables: 0, showSyllables: false };
const sameCadence = (a: PoemCadence, b: PoemCadence) =>
  a.lines === b.lines && a.stanzas === b.stanzas && a.activeLine === b.activeLine && a.activeSyllables === b.activeSyllables && a.showSyllables === b.showSyllables;

function usePoemCadence(editor: Editor | null, enabled: boolean): PoemCadence {
  const [cadence, setCadence] = useState<PoemCadence>(EMPTY_CADENCE);
  useEffect(() => {
    if (!enabled || !editor || editor.isDestroyed) {
      setCadence(EMPTY_CADENCE);
      return;
    }
    const update = () => {
      if (editor.isDestroyed) return;
      const snap = editorText(editor);
      const next = measurePoemCadence(snap.text, snap.start);
      setCadence((cur) => (sameCadence(cur, next) ? cur : next));
    };
    update();
    editor.on('update', update);
    editor.on('selectionUpdate', update);
    return () => {
      editor.off('update', update);
      editor.off('selectionUpdate', update);
    };
  }, [editor, enabled]);
  return cadence;
}

const BG_LABEL: Record<PoemBg, UiKey> = {
  '': 'poem.bgPlain',
  parchment: 'poem.bgParchment',
  moonlight: 'poem.bgMoonlight',
  blossom: 'poem.bgBlossom',
  sage: 'poem.bgSage',
  dusk: 'poem.bgDusk',
  linen: 'poem.bgLinen',
};

const BG_CHOICES: readonly PoemBg[] = ['', ...POEM_BGS];

/** The P button. Rendered only for a chapter that can be a poem (a body chapter; never a Part, never front or back
 *  matter). */
export function PoemButton({ ydoc, section, poem }: { ydoc: Y.Doc; section: Y.Map<unknown>; poem: Poem }) {
  const { t } = useLocale();
  return (
    <button
      type="button"
      className="tool-btn poem-btn"
      id="btnPoemMode"
      aria-pressed={poem.on ? 'true' : 'false'}
      aria-label={t('poem.mode')}
      title={t('poem.mode')}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => setPoemOn(ydoc, section, !poem.on)}
    >
      <span className="poem-p" aria-hidden="true">
        P
      </span>
    </button>
  );
}

/** The quiet poetry desk strip under the toolbar, only while the chapter is a poem. */
export function PoemStrip({
  ydoc,
  section,
  poem,
  editor = null,
  dir = 'ltr',
}: {
  ydoc: Y.Doc;
  section: Y.Map<unknown>;
  poem: Poem;
  editor?: Editor | null;
  dir?: 'ltr' | 'rtl';
}) {
  const { t, lang } = useLocale();
  const cadence = usePoemCadence(editor, poem.on);
  const [sharing, setSharing] = useState(false);
  // a circle's book leaves the studio only by its owner or a co-author (the Export button's own rule)
  const maySend = isAgoraExportAllowed(useAgoraState().activeBook);
  if (!poem.on) return null;

  const fmt = (n: number) => new Intl.NumberFormat(lang).format(n);
  const alignChoice = (a: PoemAlign, label: string) => (
    <button
      type="button"
      data-poem-align={a}
      className={poem.align === a ? 'active' : ''}
      aria-pressed={poem.align === a ? 'true' : 'false'}
      onClick={() => setPoemAlign(ydoc, section, a)}
    >
      {label}
    </button>
  );
  const gapChoice = (g: PoemGap, label: string) => (
    <button
      type="button"
      data-poem-gap={g}
      className={poem.gap === g ? 'active' : ''}
      aria-pressed={poem.gap === g ? 'true' : 'false'}
      onClick={() => setPoemGap(ydoc, section, g)}
    >
      {label}
    </button>
  );

  return (
    <div className="poem-strip" id="poemStrip">
      <div className="poem-strip-row">
        <span className="poem-strip-lab" id="poemStripLab">
          {t('poem.mode')}
        </span>
        <div className="seg" id="segPoemAlign" role="group" aria-label={t('poem.alignAria')}>
          {alignChoice('center', t('creator.alignCenter'))}
          {alignChoice('left', t(dir === 'rtl' ? 'creator.alignRight' : 'creator.alignLeft'))}
          {alignChoice('right', t(dir === 'rtl' ? 'creator.alignLeft' : 'creator.alignRight'))}
        </div>
        <div className="seg poem-seg-gap" id="segPoemGap" role="group" aria-label={t('poem.gapAria')}>
          {gapChoice('tight', t('poem.gapTight'))}
          {gapChoice('normal', t('poem.gapStandard'))}
          {gapChoice('airy', t('poem.gapAiry'))}
        </div>
        <button
          type="button"
          id="btnPoemKeep"
          className={'poem-keep-btn' + (poem.keep ? ' active' : '')}
          aria-pressed={poem.keep ? 'true' : 'false'}
          data-tip="poem.keepTip"
          onClick={() => setPoemKeep(ydoc, section, !poem.keep)}
        >
          {t('poem.keepWhole')}
        </button>
        {maySend && (
          <button type="button" id="btnPoemShare" className="poem-keep-btn poem-share-btn" aria-haspopup="dialog" onClick={() => setSharing(true)}>
            {t('poem.share')}
          </button>
        )}
      </div>
      <div className="poem-strip-row poem-strip-sub">
        <div className="poem-bg-group" id="segPoemBg" role="group" aria-label={t('poem.bgAria')}>
          <span className="poem-sub-lab">{t('poem.bgLabel')}</span>
          <div className="poem-swatches">
            {BG_CHOICES.map((bg) => {
              const active = poem.bg === bg;
              const key = BG_LABEL[bg];
              const name = t(key);
              return (
                <button
                  key={bg || 'plain'}
                  type="button"
                  data-poem-bg={bg}
                  className={'poem-swatch poem-sw-' + (bg || 'plain') + (active ? ' active' : '')}
                  aria-pressed={active ? 'true' : 'false'}
                  aria-label={name}
                  title={name}
                  onClick={() => setPoemBg(ydoc, section, bg)}
                />
              );
            })}
          </div>
        </div>
        <div className="poem-cadence" id="poemCadence">
          <span>{t('poem.countLines', { count: cadence.lines, n: fmt(cadence.lines) })}</span>
          <span className="poem-dot" aria-hidden="true">
            ·
          </span>
          <span>{t('poem.countStanzas', { count: cadence.stanzas, n: fmt(cadence.stanzas) })}</span>
          {cadence.showSyllables && (
            <>
              <span className="poem-dot" aria-hidden="true">
                ·
              </span>
              <span>{t('poem.lineSyllables', { line: fmt(cadence.activeLine), count: cadence.activeSyllables, syl: fmt(cadence.activeSyllables) })}</span>
            </>
          )}
        </div>
      </div>
      {sharing && maySend && <PoemShareDialog ydoc={ydoc} section={section} onClose={() => setSharing(false)} />}
    </div>
  );
}
