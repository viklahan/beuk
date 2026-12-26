/**
 * Isolated AI Studio live preview scaffolding (repository root).
 * V can delete this single file cleanly without affecting any Beuk code.
 *
 * Exposes:
 *   GET  /aris-preview             — Interactive Aris workbench running real studio/src/houseEditor rules
 *   POST /aris-preview/api/analyze — Executes read(), pick(), and buildFilterCut() from studio/src/houseEditor/rules.ts
 *   GET  /aris-preview/samples/1   — Part 5 Sample 1 (Editorial Letter)
 *   GET  /aris-preview/samples/2   — Part 5 Sample 2 (Studio Specimen)
 *   GET  /aris-preview/samples/3   — Part 5 Sample 3 (Field Manual)
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Express, Request, Response } from 'express';
import {
  type AlwaysDismissal,
  type CovenantCharacter,
  type MetaHouseEditor,
  type SectionInput,
  shouldOfferNeverFirst,
} from './studio/src/houseEditor/store.ts';
import {
  FILTER_WORDS,
  buildFilterCut,
  pick,
  read,
} from './studio/src/houseEditor/rules.ts';
import {
  buildBeatCuesAndCadence,
  buildChapterChecklist,
  buildSceneBlueprint,
  lookupSurroundingsPalette,
} from './studio/src/houseEditor/scaffolds.ts';
import { runPlantedCorpusBenchmark } from './studio/src/houseEditor/benchmark.ts';
import { isManifestActive, type HouseEditorModelManifest } from './studio/src/houseEditor/model/manifest.ts';

interface AnalyzeBody {
  lang?: string;
  sections: SectionInput[];
  characters: CovenantCharacter[];
  meta?: MetaHouseEditor;
  alwaysDismissed?: AlwaysDismissal[];
  sec?: string | null;
}

const SAMPLE_BOOK = {
  lang: 'en',
  characters: [
    { id: 'c_mara', name: 'Mara', aliases: ['Mara Voss'] },
    { id: 'c_tomas', name: 'Tomas', aliases: ['Tomas Hald'] },
    { id: 'c_clara', name: 'Clara', aliases: [] },
    { id: 'c_henrik', name: 'Henrik', aliases: [] },
  ] as CovenantCharacter[],
  sections: [
    {
      id: 'ch1',
      title: 'Chapter 1: The Quay',
      sceneCards: [{ at: 0, tags: ['harbour', 'arrival'], pov: 'c_mara' }],
      content: [
        'Tuesday, 14 October 1923',
        '',
        'The rain fell hard against the timber quay. Mara was twenty-four years old when she took over the customs ledger. Mara saw that her hand was not steady. Tomas handed his brass knife to Clara beside the salt barrels.',
        '',
        '"I do not trust the harbor clerk," Tomas said. "Do not speak of the ledger yet."',
        '',
        'Mara broke her left wrist when the gangplank slipped. Henrik walked down the stones and spoke with Tomas about the tide. Mara hid the silver whistle under the floorboards.',
        '',
        '***',
        '',
        'Snow drifted over the slate roofs. Night had fallen over the harbour before anyone lit the lamps. Later that same evening, the sun was high overhead as Mara crossed the square.',
      ].join('\n'),
    },
    {
      id: 'ch2',
      title: 'Chapter 2: The Ledger',
      sceneCards: [{ at: 0, tags: ['chase', 'quay'], pov: 'c_mara' }],
      content: [
        '11 October 1923',
        '',
        'The wind blew cold down the lane. [TK check ferry timetable] Clara waited by the door with Mara. Tomas walked 40 miles in two hours along the coast road and switched on the fluorescent tube above the bench. Tomas thought Mara was hiding the key.',
        '',
        '"I won\'t open that cellar," Tomas said, though he had never liked shortening words.',
        '',
        'Mara lifted the heavy iron trunk with both hands. Tomas drew the brass knife from his belt and cut the rope.',
        '',
        'Henrik shook hands for the first time with Tomas by the customs gate.',
        '',
        'Timeline: move this exchange before the harbour storm.',
      ].join('\n'),
    },
    {
      id: 'ch3',
      title: 'Chapter 3: The Ferry',
      sceneCards: [{ at: 0, tags: ['departure'] }],
      content: [
        'Mara walked along the seawall past the old customs house carrying the damp brown leather satchel in silence while the harbour bells tolled slowly.',
        '',
        'Mara walked along the seawall past the old customs house carrying the damp brown leather satchel in silence while the harbour bells tolled quietly.',
        '',
        'Henrik walked across the pier and called out to Clara.',
        '',
        'Clara remembered Henrik laughing years earlier on the pier. Henrik had said the ferry ran at dawn.',
      ].join('\n'),
    },
  ] as SectionInput[],
  meta: {
    dismissed: [],
    secrets: [
      {
        id: 'sec_ledger',
        name: 'The hidden ledger',
        words: ['ledger'],
        knowers: [
          { id: 'k1', who: 'c_tomas', name: 'Tomas', learns: { sec: 'ch2', quote: 'Clara waited by the door' } },
        ],
      },
    ],
    injuries: [
      {
        id: 'inj_mara',
        who: 'c_mara',
        name: 'Mara',
        part: 'wrist',
        from: { sec: 'ch1', quote: 'Mara broke her left wrist' },
        until: null,
      },
    ],
    objects: [
      {
        id: 'obj_knife',
        name: 'brass knife',
        words: ['knife', 'brass knife'],
        forbiddenWords: [],
        who: 'c_tomas',
        whoName: 'Tomas',
        from: { sec: 'ch1', quote: 'Tomas handed his brass knife to Clara' },
        until: null,
      },
    ],
    gone: [
      {
        id: 'gone_henrik',
        who: 'c_henrik',
        name: 'Henrik',
        from: { sec: 'ch2', quote: 'Henrik shook hands for the first time' },
        until: null,
      },
    ],
    voiceNotes: [
      {
        id: 'vn_tomas',
        who: 'c_tomas',
        name: 'Tomas',
        contractions: 'never',
        neverSays: ['cellar'],
      },
    ],
    setups: [
      {
        id: 'st_whistle',
        name: 'Silver whistle',
        words: ['whistle'],
        plantedAt: { sec: 'ch1', quote: 'silver whistle' },
        resolvedAt: null,
      },
    ],
    settings: {
      eraYear: 1923,
      packs: {
        anachronisms: false,
        pov: false,
        setups: false,
        sensitivity: false,
      },
      experimentalMetrics: false,
    },
  } as MetaHouseEditor,
};

function renderWorkbenchHtml(manifestActive: boolean): string {
  const initialJson = JSON.stringify(SAMPLE_BOOK).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Aris Live Workbench — AI Studio Preview</title>
<style>
  :root {
    --bg: #f6f1e8;
    --card: #fffdf9;
    --panel: #efe7db;
    --ink: #1e1610;
    --muted: #65584b;
    --rule: #ddd2c3;
    --accent: #a64d32;
    --serif: 'Iowan Old Style', 'Palatino Linotype', Georgia, serif;
    --sans: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    --mono: ui-monospace, 'SFMono-Regular', Menlo, monospace;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); line-height: 1.5; }
  header {
    border-bottom: 1px solid var(--rule);
    background: var(--card);
    padding: 14px 24px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  header h1 { margin: 0; font-family: var(--serif); font-size: 1.3rem; font-weight: 500; }
  header p { margin: 2px 0 0; font-size: 0.82rem; color: var(--muted); }
  .sample-links { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .sample-links a {
    border: 1px solid var(--rule);
    background: var(--bg);
    color: var(--ink);
    text-decoration: none;
    padding: 5px 10px;
    border-radius: 3px;
    font-size: 0.8rem;
  }
  .sample-links a:hover { border-color: var(--accent); color: var(--accent); }
  .grid {
    max-width: 1280px;
    margin: 0 auto;
    padding: 22px 24px 60px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
    gap: 24px;
    align-items: start;
  }
  @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  .pane {
    border: 1px solid var(--rule);
    background: var(--card);
    border-radius: 6px;
    overflow: hidden;
  }
  .pane-head {
    background: var(--panel);
    border-bottom: 1px solid var(--rule);
    padding: 10px 16px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    font-size: 0.84rem;
  }
  .pane-body { padding: 16px; }
  .ch-tabs { display: flex; gap: 6px; margin-bottom: 12px; flex-wrap: wrap; }
  .tab {
    border: 1px solid var(--rule);
    background: var(--bg);
    color: var(--ink);
    padding: 5px 10px;
    border-radius: 3px;
    font-size: 0.8rem;
    cursor: pointer;
  }
  .tab.on { background: var(--accent); border-color: var(--accent); color: #fffdf9; }
  textarea {
    width: 100%;
    min-height: 330px;
    font-family: var(--serif);
    font-size: 0.96rem;
    line-height: 1.65;
    padding: 14px;
    border: 1px solid var(--rule);
    border-radius: 4px;
    background: var(--bg);
    color: var(--ink);
    resize: vertical;
  }
  .meta-note {
    margin-top: 12px;
    padding: 10px 12px;
    background: var(--panel);
    border: 1px solid var(--rule);
    border-radius: 4px;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .card {
    border: 1px solid var(--rule);
    background: var(--bg);
    border-radius: 4px;
    padding: 13px 15px;
    margin-bottom: 12px;
  }
  .card-meta {
    display: flex;
    justify-content: space-between;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin-bottom: 5px;
  }
  .kind { color: var(--accent); font-weight: 600; }
  .card h3 { margin: 0 0 4px; font-family: var(--serif); font-size: 1rem; font-weight: 500; }
  .card p { margin: 0 0 8px; font-size: 0.86rem; color: var(--muted); }
  blockquote {
    margin: 0 0 8px;
    padding: 7px 10px;
    border-left: 2px solid var(--rule);
    background: var(--card);
    font-family: var(--serif);
    font-size: 0.89rem;
  }
  details { font-size: 0.78rem; color: var(--muted); margin-bottom: 9px; }
  details code { display: block; margin-top: 4px; font-family: var(--mono); font-size: 0.74rem; }
  .actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .btn {
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    padding: 5px 9px;
    border-radius: 3px;
    font-size: 0.78rem;
    cursor: pointer;
  }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #fffdf9; }
  .btn-hi { border-color: var(--accent); color: var(--accent); font-weight: 600; }
  .reason-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    margin-bottom: 12px;
    background: var(--panel);
    border: 1px solid var(--rule);
    border-radius: 4px;
    font-size: 0.82rem;
  }
  .suggestion-box {
    margin-top: 12px;
    padding: 10px 12px;
    border: 1px solid var(--accent);
    background: #fff8f4;
    border-radius: 4px;
    font-size: 0.83rem;
  }
  table { width: 100%; border-collapse: collapse; font-size: 0.82rem; margin-bottom: 14px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--rule); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<header>
  <div>
    <h1>Aris — Live Rules Workbench (AI Studio Preview)</h1>
    <p>No key, no outside AI. Running live <code>studio/src/houseEditor/rules.ts</code> · Model manifest: ${manifestActive ? 'active' : 'empty (all trained checks OFF)'}</p>
  </div>
  <nav class="sample-links">
    <a href="/aris-preview/samples/1" target="_blank" rel="noopener">Sample 1: Editorial Letter</a>
    <a href="/aris-preview/samples/2" target="_blank" rel="noopener">Sample 2: Studio Specimen</a>
    <a href="/aris-preview/samples/3" target="_blank" rel="noopener">Sample 3: Field Manual</a>
    <a href="/?home">Back to Beuk</a>
  </nav>
</header>

<main class="grid">
  <section class="pane">
    <div class="pane-head">
      <strong>Editable sample novel (Covenant: Mara, Tomas, Clara, Henrik)</strong>
      <label style="font-size:0.78rem;cursor:pointer">
        <input type="checkbox" id="readOnlyToggle" /> Agora read-only viewer
      </label>
    </div>
    <div class="pane-body">
      <div class="ch-tabs" id="chTabs"></div>
      <textarea id="chapterEditor"></textarea>
      <div class="meta-note">
        <strong>Active writer marks:</strong> Secret (<em>The hidden ledger</em>) · Injury (<em>Mara's wrist</em>) · Object (<em>brass knife</em>) · Gone (<em>Henrik</em>) · Voice note (<em>Tomas</em>) · Setup (<em>silver whistle</em>).
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:10px;align-items:center">
          <strong>Opt-in Phase 3 packs (OFF by default):</strong>
          <label style="cursor:pointer"><input type="checkbox" data-pack="anachronisms" /> Anachronisms (era 1923)</label>
          <label style="cursor:pointer"><input type="checkbox" data-pack="pov" /> POV slips</label>
          <label style="cursor:pointer"><input type="checkbox" data-pack="setups" /> Marked setups</label>
          <label style="cursor:pointer"><input type="checkbox" data-pack="sensitivity" /> Sensitivity terms</label>
          <label style="cursor:pointer"><input type="checkbox" id="expMetricsToggle" /> Phase 5 experimental counts</label>
        </div>
        <div id="provenanceLine" style="margin-top:6px;font-family:var(--mono);font-size:0.72rem;color:var(--muted)"></div>
      </div>
      <div id="suggestLog"></div>
    </div>
  </section>

  <section class="pane">
    <div class="pane-head">
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="tab on" data-panel="flags" id="tabFlags">Questions</button>
        <button class="tab" data-panel="counts" id="tabCounts">Counts</button>
        <button class="tab" data-panel="scaffolds" id="tabScaffolds">Scaffolds</button>
        <button class="tab" data-panel="putaway" id="tabPutaway">Put away</button>
      </div>
      <span id="flagBudget" style="font-size:0.78rem;color:var(--muted)">Ten things at most</span>
    </div>
    <div class="pane-body" id="rightPane">Loading…</div>
  </section>
</main>

<script>
  const ALWAYS_KEY = 'beuk.houseEditor.always.v1';
  const ALWAYS_KINDS = new Set(['repeat', 'opener', 'filter', 'beat']);
  const state = ${initialJson};
  let activeSec = state.sections[0].id;
  let activePanel = 'flags';
  let readOnly = false;
  let pendingReason = null;
  let lastResult = null;
  const suggestions = [];

  function readAlways() {
    try {
      const raw = localStorage.getItem(ALWAYS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  function writeAlways(list) {
    try { localStorage.setItem(ALWAYS_KEY, JSON.stringify(list)); } catch {}
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function renderChapters() {
    const tabs = document.getElementById('chTabs');
    tabs.innerHTML = state.sections.map(s =>
      '<button type="button" class="tab ' + (s.id === activeSec ? 'on' : '') + '" data-sec="' + esc(s.id) + '">' + esc(s.title) + '</button>'
    ).join('');
    tabs.querySelectorAll('button').forEach(b => {
      b.onclick = () => {
        activeSec = b.dataset.sec;
        syncEditor();
      };
    });
    const cur = state.sections.find(s => s.id === activeSec);
    const ed = document.getElementById('chapterEditor');
    ed.value = cur ? cur.content : '';
    ed.readOnly = readOnly;
  }

  function syncEditor() {
    renderChapters();
    analyze();
  }

  async function analyze() {
    const resp = await fetch('/aris-preview/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lang: state.lang,
        sections: state.sections,
        characters: state.characters,
        meta: state.meta,
        alwaysDismissed: readAlways(),
      }),
    });
    lastResult = await resp.json();
    renderRight();
  }

  function renderSuggestions() {
    const el = document.getElementById('suggestLog');
    if (!suggestions.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="suggestion-box"><strong>Suggest-mode cuts recorded (chapter text untouched):</strong><ul>' +
      suggestions.map(s => '<li><code>' + esc(s.before) + '</code> → <strong>' + esc(s.after) + '</strong> <span style="color:var(--muted)">(' + esc(s.note) + ')</span></li>').join('') +
      '</ul></div>';
  }

  function renderRight() {
    const pane = document.getElementById('rightPane');
    if (!lastResult) return;
    const always = readAlways();
    document.getElementById('tabFlags').textContent = 'Questions (' + lastResult.picked.length + ')';
    document.getElementById('tabPutaway').textContent = 'Put away (' + (state.meta.dismissed.length + always.length) + ')';

    if (activePanel === 'flags') {
      let html = '';
      if (!readOnly && pendingReason) {
        html += '<div class="reason-bar"><span>Why leave it? (optional)</span><div class="actions">' +
          '<button class="btn" data-reason="meant">I meant it</button>' +
          '<button class="btn" data-reason="voice">It is the character&#39;s voice</button>' +
          '<button class="btn" data-reason="fixed">Fixed elsewhere</button>' +
          '<button class="btn" data-reason="skip">No note</button></div></div>';
      }
      if (!lastResult.picked.length) {
        html += '<p style="color:var(--muted)">Nothing to ask about here.</p>';
      } else {
        html += lastResult.picked.map(item => {
          const f = item.flag;
          const cov = (f.basis.covenant || []).map(c => (c.name || c.id) + ' (' + c.fingerprint + ')').join(', ');
          const basisLine = 'Rule ' + f.basis.rule + (cov ? ' · Covenant: ' + cov : '');
          const acts = [];
          if (!readOnly && item.cutPlan) {
            acts.push('<button class="btn btn-primary" data-cut="' + esc(f.id) + '">Suggest the cut</button>');
          }
          if (!readOnly) {
            if (item.offerNeverFirst) {
              acts.push('<button class="btn btn-hi" data-dis="book" data-id="' + esc(f.id) + '">Never in this book</button>');
              acts.push('<button class="btn" data-dis="passage" data-id="' + esc(f.id) + '">Leave this one</button>');
            } else {
              acts.push('<button class="btn" data-dis="passage" data-id="' + esc(f.id) + '">Leave this one</button>');
              acts.push('<button class="btn" data-dis="book" data-id="' + esc(f.id) + '">Never in this book</button>');
            }
            if (ALWAYS_KINDS.has(f.kind)) {
              acts.push('<button class="btn" data-dis="always" data-id="' + esc(f.id) + '">In all my books, on this device</button>');
            }
          }
          const secondQuote = f.secondPassage
            ? '<blockquote><strong>' + esc(f.secondPassage.secTitle) + ':</strong> ' + esc(f.secondPassage.quote) + '</blockquote>'
            : '';
          return '<div class="card">' +
            '<div class="card-meta"><span class="kind">' + esc(f.kind) + '</span><span>' + esc(f.secTitle) + '</span></div>' +
            '<h3>' + esc(f.title) + '</h3>' +
            '<p>' + esc(f.detail) + '</p>' +
            '<blockquote>' + esc(f.quote) + '</blockquote>' +
            secondQuote +
            '<details><summary>Why this?</summary><code>' + esc(basisLine) + '</code></details>' +
            '<div class="actions">' + acts.join('') + '</div></div>';
        }).join('');
      }
      pane.innerHTML = html;

      pane.querySelectorAll('[data-reason]').forEach(b => {
        b.onclick = () => {
          const r = b.dataset.reason;
          if (r !== 'skip' && pendingReason) {
            if (pendingReason.scope === 'always') {
              const list = readAlways().map(a => a.id === pendingReason.id ? { ...a, reason: r } : a);
              writeAlways(list);
            } else {
              state.meta.dismissed = state.meta.dismissed.map(d => d.id === pendingReason.id ? { ...d, reason: r } : d);
            }
          }
          pendingReason = null;
          analyze();
        };
      });
      pane.querySelectorAll('[data-cut]').forEach(b => {
        b.onclick = () => {
          const item = lastResult.picked.find(x => x.flag.id === b.dataset.cut);
          if (item && item.cutPlan) {
            suggestions.push(item.cutPlan);
            renderSuggestions();
            b.disabled = true;
            b.textContent = 'Suggested';
          }
        };
      });
      pane.querySelectorAll('[data-dis]').forEach(b => {
        b.onclick = () => {
          const scope = b.dataset.dis;
          const item = lastResult.picked.find(x => x.flag.id === b.dataset.id);
          if (!item) return;
          const f = item.flag;
          const id = 'd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
          if (scope === 'always') {
            const list = readAlways();
            list.push({ id, kind: f.kind, key: f.key, basis: f.basis, at: new Date().toISOString() });
            writeAlways(list);
            pendingReason = { scope: 'always', id };
          } else {
            state.meta.dismissed.push({
              id, kind: f.kind, key: f.key,
              sec: scope === 'passage' ? f.sec : undefined,
              quote: scope === 'passage' ? f.quote : undefined,
              basis: f.basis, at: new Date().toISOString(),
            });
            pendingReason = { scope: 'book', id };
          }
          analyze();
        };
      });
      return;
    }

    if (lastResult.provenance) {
      const pEl = document.getElementById('provenanceLine');
      if (pEl) {
        pEl.textContent =
          'Provenance: engine ' + lastResult.provenance.engineVersion +
          ' · ruleset ' + lastResult.provenance.rulesetHash +
          ' · manuscript ' + lastResult.provenance.manuscriptHash +
          ' · packs [' + lastResult.provenance.activePacks.join(', ') + ']';
      }
    }

    if (activePanel === 'counts') {
      const pacingRows = lastResult.pacing.map(r =>
        '<tr><td>' + esc(r.secTitle) + '</td><td class="num">' + r.sceneNumber + '</td><td class="num">' + r.words + '</td><td class="num">' + Math.round(r.dialogueShare * 100) + '%</td><td class="num">' + (r.avgSentenceWords ?? 0) + ' (±' + (r.sentenceLengthStdDev ?? 0) + ')</td><td>' + esc(r.tags.join(', ')) + '</td></tr>'
      ).join('');
      const sensesRows = (lastResult.senses || []).map(r =>
        '<tr><td>' + esc(r.secTitle) + '</td><td class="num">' + r.sceneNumber + '</td><td class="num">' + r.sight + '</td><td class="num">' + r.sound + '</td><td class="num">' + r.smell + '</td><td class="num">' + r.taste + '</td><td class="num">' + r.touch + '</td><td class="num"><strong>' + r.touchedSenses + '/5</strong></td></tr>'
      ).join('');
      const presHead = state.sections.map(s => '<th class="num">' + esc(s.title.split(':')[0]) + '</th>').join('');
      const presRows = lastResult.presence.map(r =>
        '<tr><td><strong>' + esc(r.name) + '</strong></td>' +
        state.sections.map(s => '<td class="num">' + (r.bySection[s.id] || '·') + '</td>').join('') +
        '<td class="num"><strong>' + r.total + '</strong></td></tr>'
      ).join('');
      const filtRows = lastResult.filters.map(f => '<tr><td>' + esc(f.word) + '</td><td class="num">' + f.count + '</td></tr>').join('');
      const expBlock = lastResult.experimentalMetrics
        ? '<h3>' + esc(lastResult.experimentalMetrics.label) + '</h3><p style="font-size:0.78rem;color:var(--muted)">' + esc(lastResult.experimentalMetrics.note) + '</p><table><thead><tr><th>Character</th><th>Metric</th><th class="num">Sample</th><th class="num">Value</th><th>Formula</th></tr></thead><tbody>' +
          lastResult.experimentalMetrics.items.map(it =>
            '<tr><td>' + esc(it.characterName || '') + '</td><td>' + esc(it.name) + '</td><td class="num">' + it.sampleSize + '</td><td class="num">' + it.value + '</td><td><code>' + esc(it.formula) + '</code></td></tr>'
          ).join('') + '</tbody></table>'
        : '';

      pane.innerHTML =
        '<h3>Scene pacing &amp; sentence spread</h3><table><thead><tr><th>Chapter</th><th class="num">Scene</th><th class="num">Words</th><th class="num">Dialogue</th><th class="num">Avg sent</th><th>Tags</th></tr></thead><tbody>' + pacingRows + '</tbody></table>' +
        '<h3>Senses (counts only, never a fault)</h3><table><thead><tr><th>Chapter</th><th class="num">Scene</th><th class="num">Sight</th><th class="num">Sound</th><th class="num">Smell</th><th class="num">Taste</th><th class="num">Touch</th><th class="num">Touched</th></tr></thead><tbody>' + sensesRows + '</tbody></table>' +
        '<h3>Who is where</h3><table><thead><tr><th>Character</th>' + presHead + '<th class="num">Total</th></tr></thead><tbody>' + presRows + '</tbody></table>' +
        '<h3>Filter counts</h3><p style="font-size:0.76rem;color:var(--muted)">Tracked list: ' + esc((lastResult.filterWords || []).join(', ')) + '</p><table><thead><tr><th>Word</th><th class="num">Times</th></tr></thead><tbody>' + filtRows + '</tbody></table>' +
        expBlock;
      return;
    }

    if (activePanel === 'scaffolds') {
      const sc = lastResult.scaffolds;
      if (!sc) { pane.innerHTML = '<p>No scaffolds loaded.</p>'; return; }
      const pal = sc.palette;
      const cad = sc.cadence;
      const chk = sc.checklist.map(c =>
        '<div class="card"><label style="cursor:pointer"><input type="checkbox" /> <strong>' + esc(c.label) + ':</strong> ' + esc(c.question) + '</label></div>'
      ).join('');
      pane.innerHTML =
        '<p style="font-size:0.8rem;color:var(--muted)">Writer-requested forms &amp; concrete cues only — zero generated prose, never raised unprompted.</p>' +
        '<h3>Cadence bank (from your manuscript)</h3><div class="card">Sentences: <strong>' + cad.totalSentences + '</strong> · Median length: <strong>' + cad.medianSentenceWords + ' words</strong> · Short (&le;8w): ' + Math.round(cad.shortShare * 100) + '% · Medium (9–20w): ' + Math.round(cad.mediumShare * 100) + '% · Long (21+w): ' + Math.round(cad.longShare * 100) + '%</div>' +
        '<h3>Surroundings palette (Harbour · Winter · Night · Fog)</h3><div class="card"><strong>Sight:</strong> ' + esc(pal.cues.sight.join(', ')) + '<br/><strong>Sound:</strong> ' + esc(pal.cues.sound.join(', ')) + '<br/><strong>Smell:</strong> ' + esc(pal.cues.smell.join(', ')) + '<br/><strong>Touch:</strong> ' + esc(pal.cues.touch.join(', ')) + '<br/><strong>Objects:</strong> ' + esc(pal.cues.objects.join(', ')) + '</div>' +
        '<h3>Chapter checklist</h3>' + chk;
      return;
    }

    if (activePanel === 'putaway') {
      const bookItems = state.meta.dismissed.map(d =>
        '<div class="card"><strong>' + esc(d.kind) + '</strong> · ' + esc(d.key) + (d.reason ? ' · <em>' + esc(d.reason) + '</em>' : '') +
        (!readOnly ? ' <button class="btn" data-back-book="' + esc(d.id) + '" style="float:right">Bring back</button>' : '') + '</div>'
      ).join('') || '<p style="color:var(--muted)">Nothing put away in this book.</p>';
      const devItems = always.map(a =>
        '<div class="card"><strong>' + esc(a.kind) + '</strong> · ' + esc(a.key) + (a.reason ? ' · <em>' + esc(a.reason) + '</em>' : '') +
        (!readOnly ? ' <button class="btn" data-back-dev="' + esc(a.id) + '" style="float:right">Bring back</button>' : '') + '</div>'
      ).join('') || '<p style="color:var(--muted)">Nothing put away on this device.</p>';

      pane.innerHTML = '<h3>This book</h3>' + bookItems + '<h3>All my books, on this device</h3>' + devItems;
      pane.querySelectorAll('[data-back-book]').forEach(b => {
        b.onclick = () => {
          state.meta.dismissed = state.meta.dismissed.filter(d => d.id !== b.dataset.backBook);
          analyze();
        };
      });
      pane.querySelectorAll('[data-back-dev]').forEach(b => {
        b.onclick = () => {
          writeAlways(readAlways().filter(a => a.id !== b.dataset.backDev));
          analyze();
        };
      });
    }
  }

  document.getElementById('chapterEditor').addEventListener('input', (e) => {
    const cur = state.sections.find(s => s.id === activeSec);
    if (cur) cur.content = e.target.value;
    analyze();
  });
  document.getElementById('readOnlyToggle').addEventListener('change', (e) => {
    readOnly = e.target.checked;
    renderChapters();
    renderRight();
  });
  document.querySelectorAll('[data-pack]').forEach(cb => {
    cb.addEventListener('change', () => {
      state.meta.settings = state.meta.settings || { eraYear: 1923, packs: {} };
      state.meta.settings.packs = state.meta.settings.packs || {};
      state.meta.settings.packs[cb.dataset.pack] = cb.checked;
      analyze();
    });
  });
  document.getElementById('expMetricsToggle').addEventListener('change', (e) => {
    state.meta.settings = state.meta.settings || { eraYear: 1923, packs: {} };
    state.meta.settings.experimentalMetrics = e.target.checked;
    analyze();
  });
  document.querySelectorAll('[data-panel]').forEach(b => {
    b.onclick = () => {
      activePanel = b.dataset.panel;
      document.querySelectorAll('[data-panel]').forEach(x => x.classList.toggle('on', x === b));
      renderRight();
    };
  });

  syncEditor();
</script>
</body>
</html>`;
}

export function mountAiStudioPreview(app: Express, repoRoot: string): void {
  const manifestPath = path.join(repoRoot, 'studio', 'scripts', 'house-editor-model.manifest.json');
  let manifestActive = false;
  try {
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as HouseEditorModelManifest;
      manifestActive = isManifestActive(m);
    }
  } catch {
    manifestActive = false;
  }

  app.get(['/aris-preview', '/aris-preview/'], (_req: Request, res: Response) => {
    res.type('html').send(renderWorkbenchHtml(manifestActive));
  });

  app.post('/aris-preview/api/analyze', (req: Request, res: Response) => {
    const body = (req.body || {}) as AnalyzeBody;
    const sections = Array.isArray(body.sections) ? body.sections : [];
    const characters = Array.isArray(body.characters) ? body.characters : [];
    const meta = body.meta;
    const alwaysDismissed = Array.isArray(body.alwaysDismissed) ? body.alwaysDismissed : [];

    const out = read({
      lang: body.lang ?? 'en',
      sections,
      characters,
      meta,
    });
    const dismissed = meta?.dismissed ?? [];
    const pickedFlags = pick(out.flags, dismissed, body.sec ?? undefined, alwaysDismissed);
    const secMap = new Map(sections.map((s) => [s.id, s.content]));

    const picked = pickedFlags.map((flag) => ({
      flag,
      offerNeverFirst: shouldOfferNeverFirst(dismissed, flag.kind, flag.key),
      cutPlan: buildFilterCut(flag, secMap.get(flag.sec) ?? ''),
    }));

    res.json({
      picked,
      totalFlags: out.flags.length,
      filters: out.filters,
      filterWords: FILTER_WORDS,
      voices: out.voices,
      lost: out.lost,
      pacing: out.pacing,
      presence: out.presence,
      senses: out.senses ?? [],
      provenance: out.provenance,
      experimentalMetrics: out.experimentalMetrics,
      scaffolds: {
        blueprint: buildSceneBlueprint({ characters, meta }),
        palette: lookupSurroundingsPalette({
          setting: 'harbour',
          season: 'winter',
          timeOfDay: 'night',
          weather: 'fog',
        }),
        cadence: buildBeatCuesAndCadence(sections),
        checklist: buildChapterChecklist(),
      },
      manifestActive,
    });
  });

  app.get('/aris-preview/api/benchmark', (_req: Request, res: Response) => {
    res.json(runPlantedCorpusBenchmark());
  });

  const sampleFiles: Record<string, string> = {
    '1': '01-editorial-letter.html',
    '2': '02-studio-specimen.html',
    '3': '03-field-manual.html',
  };

  app.get('/aris-preview/samples/:num', (req: Request, res: Response) => {
    const file = sampleFiles[String(req.params.num)];
    if (!file) return res.status(404).send('Unknown sample');
    const full = path.join(repoRoot, 'aris-page-samples', file);
    if (!fs.existsSync(full)) return res.status(404).send('Sample file not found');
    res.sendFile(full);
  });
}
