import { useLayoutEffect, useRef, useState } from 'react';
import { closureIfLoaded } from '../closure/index';
import { fmtNum } from '../history/HistoryDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { setStatusOpen, sidePrefs } from './sidePrefs';
import { currentBuildLabel } from './buildLabel';
import { PAGE_WORDS, statsDesk, useStats } from './stats';

/* BEUK:sidebar — 1.0's statistics disclosure in the side dock
   (client/index.html #sideStatus: #btnSideStatus with its one-line
   summary, #sideStatusBody with the four cells, the note and the progress
   bars; renderSideStatusSummary, statsCells, renderProgress). Open or
   closed is the device's own (beuk.sidebar.v1 statusOpen, closed by
   default). Wave 3a adds the streak row and the goal lines (1.0's
   renderStreak / renderGoalLines draw them). Left out: the shelf line
   (#syncRow, wave 7). */

export function SideStatus() {
  const { t, lang } = useLocale();
  const stats = useStats();
  const [open, setOpen] = useState(() => sidePrefs().statusOpen);
  const n = (v: number) => fmtNum(v, lang);
  const words = stats?.words ?? 0;
  const pages = stats?.pages ?? 0;
  const desk = statsDesk(); // 1.0's statsPagesNote: which count the pages are
  const mins = stats?.minutes ?? 0;
  const time = mins >= 60 ? t('stats.readingH', { h: Math.floor(mins / 60), m: mins % 60 }) : t('stats.readingM', { m: mins });
  const summary = t('side.statsSummary', {
    words: t('side.statsWords', { n: n(words), count: words }),
    pages: t('side.statsPages', { n: n(pages), count: pages }),
    time,
  });
  const build = currentBuildLabel(lang); // V 2026-12-02: the Beuk version, small, under the stats line
  const streakEl = useRef<HTMLSpanElement>(null);
  const linesEl = useRef<HTMLDivElement>(null);
  // 1.0's updateStats: renderStreak and renderGoalLines after every settled count (and on a language change)
  useLayoutEffect(() => {
    const c = closureIfLoaded();
    if (!c || !stats) return;
    c.api.renderStreak();
    c.api.renderGoalLines();
  }, [stats, lang]);
  const toggle = () => {
    setStatusOpen(!open);
    setOpen(!open);
  };
  const bar = (k: 'front' | 'body' | 'back', label: 'side.groupFront' | 'side.groupBody' | 'side.groupBack', id: string) => {
    const pct = stats?.progress[k] ?? null;
    return (
      <div className="prog-row">
        <span>{t(label)}</span>
        <span className="prog-track">
          <span className="prog-fill" id={'prog' + id} style={{ display: 'block', width: (pct ?? 0) + '%' }} />
        </span>
        <span className="prog-pct" id={'prog' + id + 'Pct'}>
          {(pct ?? 0) + '%'}
        </span>
      </div>
    );
  };
  return (
    <div className="side-status" id="sideStatus">
      <button className="side-status-head" id="btnSideStatus" type="button" aria-expanded={open ? 'true' : 'false'} aria-controls="sideStatusBody" onClick={toggle}>
        <span className="sr-only">{t('side.statsAria')}</span>
        <span className="side-status-sum" id="sideStatusSummary">
          {summary}
        </span>
        <Icon name="ChevronUp" className="side-status-chev" />
      </button>
      {build ? (
        <p className="side-build" id="sideBuild">
          {/* the date in its own direction (<bdi>): an Arabic month between numbers otherwise reorders the year */}
          {build.split(' · ')[0]}
          {build.includes(' · ') ? (
            <>
              {' · '}
              <bdi>{build.split(' · ')[1]}</bdi>
            </>
          ) : null}
        </p>
      ) : null}
      <div className="side-status-body" id="sideStatusBody" hidden={!open}>
        <div className="stat-grid">
          <div className="stat-cell">
            <div className="stat-num" id="statWords">{n(words)}</div>
            <div className="stat-lab">{t('stats.words')}</div>
          </div>
          <div className="stat-cell">
            <div className="stat-num" id="statChars">{n(stats?.chars ?? 0)}</div>
            <div className="stat-lab">{t('stats.characters')}</div>
          </div>
          <div className="stat-cell">
            <div className="stat-num" id="statPages">{n(pages)}</div>
            <div className="stat-lab">{t('stats.pages')}</div>
          </div>
          <div className="stat-cell">
            <div className="stat-num" id="statTime">{time}</div>
            <div className="stat-lab">{t('stats.readingTime')}</div>
          </div>
        </div>
        {/* no reading desk until wave 4: always 1.0's words-per-page note */}
        <p id="statsNote" className="stats-note">
          {stats ? (desk.ready ? t('stats.pagesNoteDesk', { device: desk.device, b: n(stats.readWpm) }) : t('stats.pagesNote', { a: n(PAGE_WORDS), b: n(stats.readWpm) })) : ''}
        </p>
        {/* wave 3a: 1.0's streak row and goal lines; 1.0's renderStreak / renderGoalLines fill them (React leaves their insides alone) */}
        <div className="streak-row">
          <Icon name="Flame" />
          <span id="streakText" ref={streakEl} />
        </div>
        <div className="goal-lines" id="goalLines" style={{ display: 'none' }} ref={linesEl} />
        <div className="prog-block" id="progressBlock">
          {bar('front', 'side.groupFront', 'Front')}
          {bar('body', 'side.groupBody', 'Body')}
          {bar('back', 'side.groupBack', 'Back')}
        </div>
      </div>
    </div>
  );
}
