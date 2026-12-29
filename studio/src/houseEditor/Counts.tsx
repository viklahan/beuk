import { useMemo, useState } from 'react';
import type * as Y from 'yjs';
import type { Closure } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import { insightsState } from '../insights/insights';
import { read, reads, type Report } from './rules';
import { bookFor, sceneCounts, told, type SceneCountRow } from './store';
import type { T } from './Tell';

/* What Beuk's own editor counts: the filter words, how each speaker talks, the scenes, who is where. Numbers live in
   Story Insights with Beuk's others. Reading a long book takes a moment, so it is read when the section is opened. */

export function HouseCounts({ c, ydoc }: { c: Closure; ydoc: Y.Doc }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const got = useMemo(() => {
    if (!open) return null;
    const state = insightsState(c, ydoc);
    const input = bookFor(c, state, told(ydoc));
    return { report: read(input), scenes: sceneCounts(c, state), chapters: input.sections.map(({ id, label }) => ({ id, label })) };
  }, [open, c, ydoc]);
  if (reads(c.api.bookLang()) !== 'all') return null;
  return (
    <details className="ared-part" id="houseCounts" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('ared.counts')}</summary>
      {got && <Tables t={t as T} report={got.report} scenes={got.scenes} chapters={got.chapters} fmt={c.api.fmtNum} />}
    </details>
  );
}

function Tables({
  t,
  report,
  scenes,
  chapters,
  fmt,
}: {
  t: T;
  report: Report;
  scenes: SceneCountRow[];
  chapters: { id: string; label: string }[];
  fmt: (n: number) => string;
}) {
  if (!report.filters.length && !report.voices.length && !scenes.length && !report.presence.length) return <p className="ins-empty">{t('ared.noCounts')}</p>;
  return (
    <>
      {report.filters.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cFilters')}</h3>
          <ul className="ared-chips">
            {report.filters.map((f) => <li key={f.verb}>{f.verb} <b>{fmt(f.count)}</b></li>)}
          </ul>
        </>
      )}
      {report.voices.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cVoices')}</h3>
          <p className="ins-sub">{t('ared.cVoicesSub')}</p>
          <table className="ared-table">
            <thead>
              <tr><th scope="col">{t('ared.colName')}</th><th scope="col">{t('ared.colLines')}</th><th scope="col">{t('ared.colSent')}</th><th scope="col">{t('ared.colShort')}</th></tr>
            </thead>
            <tbody>
              {report.voices.slice(0, 12).map((v) => (
                <tr key={v.key}><th scope="row">{v.name}</th><td>{fmt(v.lines)}</td><td>{fmt(Math.round(v.sentence))}</td><td>{v.contracted === null ? '–' : fmt(Math.round(v.contracted * 100)) + '%'}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {scenes.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cScenes')}</h3>
          <table className="ared-table" id="houseScenesTable">
            <thead>
              <tr>
                <th scope="col">{t('ared.colScene')}</th>
                <th scope="col">{t('ared.colWords')}</th>
                <th scope="col">{t('ared.colDlg')}</th>
                <th scope="col">{t('ared.colTags')}</th>
              </tr>
            </thead>
            <tbody>
              {scenes.map((sc) => (
                <tr key={sc.secId + ':' + sc.at}>
                  <th scope="row">{sc.label}{sc.title ? ' — ' + sc.title : ''}</th>
                  <td>{fmt(sc.words)}</td>
                  <td>{sc.words ? fmt(Math.round(sc.share * 100)) + '%' : '–'}</td>
                  <td>{sc.tags.length ? sc.tags.join(', ') : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {report.presence.length > 0 && chapters.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cWhere')}</h3>
          <p className="ins-sub">{t('ared.cWhereSub')}</p>
          <div className="ared-scroll">
            <table className="ared-table ared-where" id="houseWhereTable">
              <thead>
                <tr>
                  <th scope="col">{t('ared.colChar')}</th>
                  {chapters.map((ch, idx) => (
                    <th key={ch.id} scope="col" title={ch.label}>{fmt(idx + 1)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.presence.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.name}</th>
                    {row.counts.map((n, idx) => (
                      <td key={chapters[idx]?.id ?? idx}>{n > 0 ? fmt(n) : '–'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
