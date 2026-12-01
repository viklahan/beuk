// DIAGNOSTIC ONLY (never merged): take a V8 heap snapshot over CDP and diff two of them by (type, name).
import { writeFileSync } from 'node:fs';

export async function takeSnap(cdp, file) {
  const chunks = [];
  const on = (e) => chunks.push(e.chunk);
  cdp.on('HeapProfiler.addHeapSnapshotChunk', on);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  cdp.off('HeapProfiler.addHeapSnapshotChunk', on);
  const text = chunks.join('');
  if (file) writeFileSync(file, text);
  return parse(JSON.parse(text));
}

function parse(s) {
  const m = s.snapshot.meta;
  const nf = m.node_fields, ef = m.edge_fields;
  const NF = nf.length, EF = ef.length;
  const iType = nf.indexOf('type'), iName = nf.indexOf('name'), iId = nf.indexOf('id'), iSize = nf.indexOf('self_size'), iEc = nf.indexOf('edge_count');
  const eType = ef.indexOf('type'), eName = ef.indexOf('name_or_index'), eTo = ef.indexOf('to_node');
  const nodeTypes = m.node_types[0], edgeTypes = m.edge_types[0];
  const N = s.nodes.length / NF;
  const firstEdge = new Uint32Array(N + 1);
  for (let i = 0, e = 0; i < N; i++) { firstEdge[i] = e; e += s.nodes[i * NF + iEc] * EF; firstEdge[i + 1] = e; }
  return { s, NF, EF, iType, iName, iId, iSize, eType, eName, eTo, nodeTypes, edgeTypes, N, firstEdge };
}

const key = (p, i) => p.nodeTypes[p.s.nodes[i * p.NF + p.iType]] + ':' + String(p.s.strings[p.s.nodes[i * p.NF + p.iName]]).slice(0, 90);

export function aggregate(p) {
  const agg = new Map();
  const ids = new Set();
  for (let i = 0; i < p.N; i++) {
    const k = key(p, i);
    let a = agg.get(k);
    if (!a) agg.set(k, (a = { count: 0, size: 0 }));
    a.count++;
    a.size += p.s.nodes[i * p.NF + p.iSize];
    ids.add(p.s.nodes[i * p.NF + p.iId]);
  }
  return { agg, ids };
}

export function diff(A, B, top = 30) {
  const rows = [];
  for (const [k, b] of B.agg) {
    const a = A.agg.get(k) || { count: 0, size: 0 };
    if (b.count !== a.count || b.size !== a.size) rows.push({ k, dc: b.count - a.count, ds: b.size - a.size });
  }
  for (const [k, a] of A.agg) if (!B.agg.has(k)) rows.push({ k, dc: -a.count, ds: -a.size });
  const bySize = rows.slice().sort((x, y) => y.ds - x.ds).slice(0, top);
  const byCount = rows.slice().sort((x, y) => y.dc - x.dc).slice(0, top);
  return { bySize, byCount, total: rows.reduce((t, r) => t + r.ds, 0) };
}

/** For nodes of `k` that are new in B (id not in A): a retainer path (strong edges) towards a GC root. */
export function retainers(p, Aids, k, howMany = 2, depth = 14) {
  // reverse edges
  const N = p.N;
  const revCount = new Uint32Array(N + 1);
  const E = p.s.edges;
  for (let i = 0; i < N; i++) for (let e = p.firstEdge[i]; e < p.firstEdge[i + 1]; e += p.EF) revCount[E[e + p.eTo] / p.NF]++;
  const revStart = new Uint32Array(N + 1);
  for (let i = 0; i < N; i++) revStart[i + 1] = revStart[i] + revCount[i];
  const revFrom = new Uint32Array(revStart[N]), revEdge = new Uint32Array(revStart[N]);
  const fill = revStart.slice();
  for (let i = 0; i < N; i++) for (let e = p.firstEdge[i]; e < p.firstEdge[i + 1]; e += p.EF) { const t = E[e + p.eTo] / p.NF; revFrom[fill[t]] = i; revEdge[fill[t]] = e; fill[t]++; }
  const out = [];
  for (let i = 0; i < N && out.length < howMany; i++) {
    if (key(p, i) !== k || Aids.has(p.s.nodes[i * p.NF + p.iId])) continue;
    const path = [key(p, i)];
    const seen = new Set([i]);
    let cur = i;
    for (let d = 0; d < depth; d++) {
      let pick = -1, pickEdge = -1;
      for (let r = revStart[cur]; r < revStart[cur + 1]; r++) {
        const et = p.edgeTypes[E[revEdge[r] + p.eType]];
        if (et === 'weak' || seen.has(revFrom[r])) continue;
        pick = revFrom[r]; pickEdge = revEdge[r];
        if (et !== 'shortcut') break;
      }
      if (pick < 0) break;
      const et = p.edgeTypes[E[pickEdge + p.eType]];
      const en = et === 'element' || et === 'hidden' ? E[pickEdge + p.eName] : p.s.strings[E[pickEdge + p.eName]];
      path.push(`<-[${et} ${String(en).slice(0, 40)}]- ${key(p, pick)}`);
      seen.add(pick);
      cur = pick;
    }
    out.push(path.join(' '));
  }
  return out;
}

/** Totals per node type, plus a few code kinds by name. */
export function typeTotals(p) {
  const t = new Map();
  for (let i = 0; i < p.N; i++) {
    const ty = p.nodeTypes[p.s.nodes[i * p.NF + p.iType]];
    let k = ty;
    if (ty === 'code') {
      const nm = String(p.s.strings[p.s.nodes[i * p.NF + p.iName]]);
      if (/BytecodeArray|InstructionStream|FeedbackVector|UncompiledData|Code$/.test(nm)) k = 'code:' + nm.replace('system / ', '');
    }
    t.set(k, (t.get(k) || 0) + p.s.nodes[i * p.NF + p.iSize]);
  }
  return t;
}
export function typeTotalsLine(t) {
  return [...t.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${(v / 1048576).toFixed(2)}`).join(' ');
}
