/**
 * Client-side Signature Vectorizer & TrueType (.ttf) Font Forge.
 *
 * Turns either a drawn set of ink strokes or an uploaded photo/scan/SVG into a
 * crisp, standards-compliant TrueType (.ttf) single-glyph font mapped to:
 *   - U+E090 (Private Use Area glyph used by Beuk signature blocks & Title Page)
 *   - U+0053 ('S') and U+0073 ('s') for convenient testing in external apps & Cover Maker
 *   - U+0020 (space)
 *
 * Runs 100% on-device in pure TypeScript with zero network or external library calls.
 */

export const SIG_GLYPH_CODE = 0xe090;
export const SIG_GLYPH_CHAR = String.fromCharCode(SIG_GLYPH_CODE);

export interface InkPoint {
  x: number;
  y: number;
  /** Stroke radius in canvas pixels. */
  r: number;
}

export type InkStroke = InkPoint[];

export interface TraceOptions {
  /** Luminance threshold 0..255 (pixels darker than this count as ink). Ignored if autoThreshold is true. */
  threshold?: number;
  /** When true, automatically computes Otsu threshold from the image histogram. */
  autoThreshold?: boolean;
  /** Remove tiny isolated dust specks. */
  despeckle?: boolean;
  /** Deskew angle in degrees (-15..+15). */
  rotationDeg?: number;
  /** Curve smoothness 0 (crisp raw ink) to 1 (flowing calligraphy). Default 0.55. */
  smoothness?: number;
  /** Target font family name (will be sanitized to safe ASCII). */
  familyName: string;
}

export interface ForgedSignatureFont {
  /** Valid binary TrueType (.ttf) font bytes. */
  ttfBytes: Uint8Array;
  /** Canonical base64 of the .ttf bytes. */
  ttfBase64: string;
  /** Sanitized font family name embedded in the `name` table. */
  family: string;
  /** Width / height aspect ratio of the signature glyph. */
  aspectRatio: number;
  /** Number of vector contours in the forged glyph. */
  contourCount: number;
  /** Total control points across all contours. */
  pointCount: number;
  /** Suggested Otsu threshold computed from the source image (useful to seed the UI slider). */
  computedThreshold: number;
  /** Clean SVG path `d` attribute (Y-down, viewBox 0 0 width height) for fallback previews / Word export. */
  svgPath: string;
  svgWidth: number;
  svgHeight: number;
}

interface Pt {
  x: number;
  y: number;
}

interface TtfPoint {
  x: number;
  y: number;
  onCurve: boolean;
}

const MAX_RASTER_W = 960;
const MAX_RASTER_H = 380;
const UPEM = 1000;
const GLYPH_TARGET_H = 720;
const GLYPH_BASELINE_MIN_Y = -90;

/** Sanitize a human signature name into a safe CSS & TrueType font family name. */
export function sanitizeSignatureFamily(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  return cleaned || 'Author Signature';
}

/** Sanitize untrusted SVG markup before rasterizing onto an offscreen canvas. */
export function sanitizeSvgForRaster(svgText: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') {
    throw new Error('Invalid SVG file');
  }
  const blocked = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'image', 'use']);
  const walk = (el: Element): void => {
    for (const child of Array.from(el.children)) {
      if (blocked.has(child.tagName.toLowerCase())) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim();
        if (name.startsWith('on') || /javascript:|data:text\/html/i.test(val) || ((name === 'href' || name === 'xlink:href') && !val.startsWith('#'))) {
          child.removeAttribute(attr.name);
        } else if (name === 'style' && /url\s*\(\s*['"]?\s*(?:https?:|\/\/|data:)/i.test(val)) {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };
  for (const attr of Array.from(root.attributes)) {
    if (attr.name.toLowerCase().startsWith('on')) root.removeAttribute(attr.name);
  }
  walk(root);
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(root);
}

/** Load an uploaded File (PNG/JPG/WebP/SVG) into an HTMLImageElement safely. */
export async function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image is too large (max 12 MB).');
  }
  const isSvg = file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');
  let blob: Blob = file;
  if (isSvg) {
    const raw = await file.text();
    const clean = sanitizeSvgForRaster(raw);
    blob = new Blob([clean], { type: 'image/svg+xml;charset=utf-8' });
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image.'));
      el.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Rasterize an HTMLImageElement onto a bounded offscreen canvas (white paper backdrop + optional rotation). */
export function rasterizeImage(img: HTMLImageElement, rotationDeg = 0): ImageData {
  const nw = Math.max(1, img.naturalWidth || img.width || 600);
  const nh = Math.max(1, img.naturalHeight || img.height || 240);
  const scale = Math.min(1, MAX_RASTER_W / nw, MAX_RASTER_H / nh);
  const drawW = Math.max(16, Math.round(nw * scale));
  const drawH = Math.max(16, Math.round(nh * scale));
  const rad = (Math.max(-15, Math.min(15, rotationDeg)) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const w = Math.min(MAX_RASTER_W, Math.ceil(drawW * cos + drawH * sin) + 16);
  const h = Math.min(MAX_RASTER_H, Math.ceil(drawW * sin + drawH * cos) + 16);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  if (rad !== 0) ctx.rotate(rad);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
  return ctx.getImageData(0, 0, w, h);
}

/** Rasterize drawn strokes onto a crisp high-resolution offscreen canvas for tracing. */
export function rasterizeStrokes(strokes: InkStroke[], sourceWidth: number, sourceHeight: number): ImageData {
  const scale = Math.min(MAX_RASTER_W / Math.max(1, sourceWidth), MAX_RASTER_H / Math.max(1, sourceHeight), 2);
  const w = Math.max(64, Math.min(MAX_RASTER_W, Math.round(sourceWidth * scale)));
  const h = Math.max(64, Math.min(MAX_RASTER_H, Math.round(sourceHeight * scale)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#000000';

  for (const stroke of strokes) {
    if (!stroke.length) continue;
    if (stroke.length === 1) {
      const p = stroke[0]!;
      ctx.beginPath();
      ctx.arc(p.x * scale, p.y * scale, Math.max(1.2, p.r * scale), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    for (let i = 1; i < stroke.length; i++) {
      const a = stroke[i - 1]!;
      const b = stroke[i]!;
      const ax = a.x * scale;
      const ay = a.y * scale;
      const bx = b.x * scale;
      const by = b.y * scale;
      const dist = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(dist / 1.1));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = ax + (bx - ax) * t;
        const y = ay + (by - ay) * t;
        const r = Math.max(1.1, (a.r + (b.r - a.r) * t) * scale);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  return ctx.getImageData(0, 0, w, h);
}

/** Compute Otsu threshold (0..255) separating dark ink from lighter paper background. */
export function computeOtsuThreshold(luma: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < luma.length; i++) hist[luma[i]!]++;
  const total = luma.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i]!;
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let best = 165;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]!;
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t]!;
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const diff = mB - mF;
    const between = wB * wF * diff * diff;
    if (between > maxVar) {
      maxVar = between;
      best = t;
    }
  }
  // Nudge slightly darker on very pale scans so paper grain stays clean.
  return Math.max(40, Math.min(230, best));
}

/** Remove tiny disconnected speckles from a binary ink mask using BFS connected components. */
function despeckleMask(mask: Uint8Array, w: number, h: number): void {
  const visited = new Uint8Array(w * h);
  let totalInk = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) totalInk++;
  if (totalInk < 30) return;

  const minPixels = Math.max(6, Math.min(40, Math.floor(totalInk * 0.0012)));
  const queue = new Int32Array(w * h);
  const comp: number[] = [];

  for (let idx = 0; idx < mask.length; idx++) {
    if (!mask[idx] || visited[idx]) continue;
    comp.length = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    visited[idx] = 1;
    while (head < tail) {
      const cur = queue[head++]!;
      comp.push(cur);
      const x = cur % w;
      const y = (cur - x) / w;
      if (x > 0) {
        const n = cur - 1;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (x + 1 < w) {
        const n = cur + 1;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y > 0) {
        const n = cur - w;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
      if (y + 1 < h) {
        const n = cur + w;
        if (mask[n] && !visited[n]) { visited[n] = 1; queue[tail++] = n; }
      }
    }
    if (comp.length < minPixels) {
      for (let i = 0; i < comp.length; i++) mask[comp[i]!] = 0;
    }
  }
}

/**
 * Trace exact pixel-boundary contours from a binary ink mask.
 * Every boundary edge is oriented with ink on its RIGHT in Y-down coordinates:
 *   - Outer contours trace clockwise in Y-up TrueType coordinates.
 *   - Interior holes trace counter-clockwise in Y-up TrueType coordinates.
 * Handles saddle vertices cleanly via right-turn preference.
 */
function traceBinaryMask(mask: Uint8Array, w: number, h: number): Pt[][] {
  // Directions: 0=right (+x), 1=down (+y), 2=left (-x), 3=up (-y)
  const dx = [1, 0, -1, 0];
  const dy = [0, 1, 0, -1];
  const gw = w + 1;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? mask[y * w + x]! : 0);

  // Store outgoing edges per grid vertex as a 4-bit mask of directions.
  const outEdges = new Uint8Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      if (!at(x, y - 1)) outEdges[y * gw + x]! |= 1 << 0; // top edge -> right
      if (!at(x + 1, y)) outEdges[y * gw + (x + 1)]! |= 1 << 1; // right edge -> down
      if (!at(x, y + 1)) outEdges[(y + 1) * gw + (x + 1)]! |= 1 << 2; // bottom edge -> left
      if (!at(x - 1, y)) outEdges[(y + 1) * gw + x]! |= 1 << 3; // left edge -> up
    }
  }

  const loops: Pt[][] = [];
  for (let gy = 0; gy <= h; gy++) {
    for (let gx = 0; gx <= w; gx++) {
      let bits = outEdges[gy * gw + gx]!;
      while (bits) {
        // Pick first available outgoing direction
        let dir = 0;
        while ((bits & (1 << dir)) === 0) dir++;
        const pts: Pt[] = [];
        let cx = gx;
        let cy = gy;
        let curDir = dir;

        // Follow directed half-edges until we return to start
        let safety = (w + 1) * (h + 1) * 4;
        while (safety-- > 0) {
          const vIdx = cy * gw + cx;
          if ((outEdges[vIdx]! & (1 << curDir)) === 0) break;
          outEdges[vIdx]! &= ~(1 << curDir);
          pts.push({ x: cx, y: cy });
          cx += dx[curDir]!;
          cy += dy[curDir]!;

          const nextBits = outEdges[cy * gw + cx]!;
          if (!nextBits) break;
          // At a saddle vertex, turning right (curDir+1) keeps each component tightly bounded.
          const order = [(curDir + 1) & 3, curDir, (curDir + 3) & 3, (curDir + 2) & 3];
          let picked = -1;
          for (const nd of order) {
            if (nextBits & (1 << nd)) {
              picked = nd;
              break;
            }
          }
          if (picked < 0) break;
          curDir = picked;
          if (cx === gx && cy === gy && curDir === dir) break;
        }

        if (pts.length >= 4) {
          loops.push(collapseCollinear(pts));
        }
        bits = outEdges[gy * gw + gx]!;
      }
    }
  }
  return loops;
}

/** Collapse consecutive collinear grid vertices along a closed polygon. */
function collapseCollinear(pts: Pt[]): Pt[] {
  const n = pts.length;
  if (n <= 3) return pts;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const cur = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    if (cross !== 0) out.push(cur);
  }
  return out;
}

/** Gentle closed-polygon corner-cutting (Chaikin) to remove pixel staircases. */
function smoothClosedPolygon(pts: Pt[], iterations: number): Pt[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    if (cur.length > 1800) break;
    const next: Pt[] = [];
    const n = cur.length;
    for (let i = 0; i < n; i++) {
      const a = cur[i]!;
      const b = cur[(i + 1) % n]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      // Preserve long straight segments without unnecessary subdivision
      if (len < 0.35) {
        next.push(a);
        continue;
      }
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    cur = next;
  }
  return cur;
}

/** Closed-polygon Ramer–Douglas–Peucker simplification. */
function simplifyClosedPolygon(pts: Pt[], epsilon: number): Pt[] {
  const n = pts.length;
  if (n <= 4 || epsilon <= 0) return pts;

  // Split at the two farthest vertices so closed-loop simplification has no seam bias.
  let idxA = 0;
  let idxB = Math.floor(n / 2);
  let maxDist = -1;
  const p0 = pts[0]!;
  for (let i = 1; i < n; i++) {
    const d = (pts[i]!.x - p0.x) ** 2 + (pts[i]!.y - p0.y) ** 2;
    if (d > maxDist) {
      maxDist = d;
      idxA = i;
    }
  }
  maxDist = -1;
  const pA = pts[idxA]!;
  for (let i = 0; i < n; i++) {
    const d = (pts[i]!.x - pA.x) ** 2 + (pts[i]!.y - pA.y) ** 2;
    if (d > maxDist) {
      maxDist = d;
      idxB = i;
    }
  }
  if (idxA === idxB) return pts;

  const arc1: Pt[] = [];
  for (let i = idxA; ; i = (i + 1) % n) {
    arc1.push(pts[i]!);
    if (i === idxB) break;
  }
  const arc2: Pt[] = [];
  for (let i = idxB; ; i = (i + 1) % n) {
    arc2.push(pts[i]!);
    if (i === idxA) break;
  }

  const s1 = rdpOpen(arc1, epsilon);
  const s2 = rdpOpen(arc2, epsilon);
  const merged = s1.slice(0, -1).concat(s2.slice(0, -1));
  return merged.length >= 3 ? merged : pts.slice(0, 3);
}

function rdpOpen(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const lenSq = dx * dx + dy * dy;
  let maxD = -1;
  let split = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    let dSq: number;
    if (lenSq === 0) {
      dSq = (p.x - first.x) ** 2 + (p.y - first.y) ** 2;
    } else {
      const t = Math.max(0, Math.min(1, ((p.x - first.x) * dx + (p.y - first.y) * dy) / lenSq));
      const px = first.x + t * dx;
      const py = first.y + t * dy;
      dSq = (p.x - px) ** 2 + (p.y - py) ** 2;
    }
    if (dSq > maxD) {
      maxD = dSq;
      split = i;
    }
  }
  if (maxD > eps * eps) {
    const left = rdpOpen(pts.slice(0, split + 1), eps);
    const right = rdpOpen(pts.slice(split), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

/**
 * Convert a simplified Y-up TrueType polygon into TrueType quadratic B-spline points:
 *   - Acute corners (sharp pen tips/flicks) stay ON-curve.
 *   - Smooth flowing bends become OFF-curve control points (TrueType implies C1 midpoints).
 */
function polygonToTtfContour(pts: Pt[], sharpAngleCos: number): TtfPoint[] {
  const n = pts.length;
  const out: TtfPoint[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const cur = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const v1x = prev.x - cur.x;
    const v1y = prev.y - cur.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    let onCurve = true;
    if (l1 > 0.001 && l2 > 0.001) {
      const cosAngle = (v1x * v2x + v1y * v2y) / (l1 * l2);
      // cosAngle close to -1 means nearly straight (180 deg) -> smooth off-curve control point.
      // cosAngle > sharpAngleCos means acute corner -> crisp on-curve point.
      onCurve = cosAngle > sharpAngleCos;
    }
    const rx = Math.round(cur.x);
    const ry = Math.round(cur.y);
    const last = out[out.length - 1];
    if (!last || last.x !== rx || last.y !== ry) {
      out.push({ x: rx, y: ry, onCurve });
    }
  }
  // Remove duplicate closing point matching first point
  while (out.length > 2 && out[0]!.x === out[out.length - 1]!.x && out[0]!.y === out[out.length - 1]!.y) {
    out.pop();
  }
  return out;
}

/** Build an SVG `d` path string from TrueType quadratic contours (flipped back to Y-down SVG space). */
function ttfContoursToSvgPath(contours: TtfPoint[][], yMax: number, xMin: number): string {
  const parts: string[] = [];
  const sx = (x: number) => +(x - xMin).toFixed(1);
  const sy = (y: number) => +(yMax - y).toFixed(1);

  for (const c of contours) {
    const n = c.length;
    if (n < 2) continue;
    // Find starting on-curve point (or synthesize midpoint between last and first)
    let startIdx = c.findIndex((p) => p.onCurve);
    let startX: number;
    let startY: number;
    if (startIdx >= 0) {
      startX = c[startIdx]!.x;
      startY = c[startIdx]!.y;
    } else {
      startIdx = 0;
      startX = (c[n - 1]!.x + c[0]!.x) / 2;
      startY = (c[n - 1]!.y + c[0]!.y) / 2;
    }
    parts.push(`M${sx(startX)} ${sy(startY)}`);
    const stepStart = c[startIdx]!.onCurve ? 1 : 0;
    for (let step = stepStart; step < n; step++) {
      const cur = c[(startIdx + step) % n]!;
      const next = c[(startIdx + step + 1) % n]!;
      if (cur.onCurve) {
        parts.push(`L${sx(cur.x)} ${sy(cur.y)}`);
      } else if (next.onCurve) {
        parts.push(`Q${sx(cur.x)} ${sy(cur.y)} ${sx(next.x)} ${sy(next.y)}`);
        step++;
      } else {
        const mx = (cur.x + next.x) / 2;
        const my = (cur.y + next.y) / 2;
        parts.push(`Q${sx(cur.x)} ${sy(cur.y)} ${sx(mx)} ${sy(my)}`);
      }
    }
    if (!c[startIdx]!.onCurve) {
      const last = c[(startIdx + n - 1) % n]!;
      if (!last.onCurve) {
        parts.push(`Q${sx(last.x)} ${sy(last.y)} ${sx(startX)} ${sy(startY)}`);
      }
    }
    parts.push('Z');
  }
  return parts.join('');
}

/** Main entry: trace an ImageData buffer and assemble a valid TrueType (.ttf) signature font. */
export function forgeSignatureFontFromImageData(imgData: ImageData, opts: TraceOptions): ForgedSignatureFont {
  const { width: w, height: h, data } = imgData;
  const luma = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    const a = data[p + 3]! / 255;
    // Composite against white paper if transparent
    const r = data[p]! * a + 255 * (1 - a);
    const g = data[p + 1]! * a + 255 * (1 - a);
    const b = data[p + 2]! * a + 255 * (1 - a);
    luma[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }

  const computedThreshold = computeOtsuThreshold(luma);
  const threshold = opts.autoThreshold ? computedThreshold : Math.max(10, Math.min(248, Math.round(opts.threshold ?? computedThreshold)));

  const mask = new Uint8Array(w * h);
  for (let i = 0; i < luma.length; i++) {
    mask[i] = luma[i]! < threshold ? 1 : 0;
  }

  if (opts.despeckle !== false) {
    despeckleMask(mask, w, h);
  }

  // Tight crop bounding box around remaining ink
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) {
    throw new Error('No signature ink detected. Try adjusting the ink contrast slider or drawing on the pad.');
  }

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const cropped = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    const srcOff = (minY + y) * w + minX;
    cropped.set(mask.subarray(srcOff, srcOff + cw), y * cw);
  }

  const rawLoops = traceBinaryMask(cropped, cw, ch);
  const smoothness = Math.max(0, Math.min(1, opts.smoothness ?? 0.55));
  const chaikinIters = smoothness < 0.2 ? 1 : smoothness < 0.7 ? 2 : 3;
  // Scale RDP tolerance proportionally to signature size & smoothness
  const diag = Math.hypot(cw, ch);
  const rdpEps = Math.max(0.45, (0.55 + smoothness * 1.65) * Math.max(0.7, diag / 420));
  const sharpAngleCos = -0.35 + (1 - smoothness) * 0.25; // ~110 deg at default smoothness

  const aspectRatio = Math.max(0.4, Math.min(8, cw / Math.max(1, ch)));
  const scale = GLYPH_TARGET_H / Math.max(1, ch);
  const lsb = 35;

  const contours: TtfPoint[][] = [];
  let totalPoints = 0;
  for (const loop of rawLoops) {
    const smoothed = smoothClosedPolygon(loop, chaikinIters);
    const simplified = simplifyClosedPolygon(smoothed, rdpEps);
    if (simplified.length < 3) continue;
    // Map to TrueType Y-up UPEM coordinates
    const yUp = simplified.map((p) => ({
      x: lsb + p.x * scale,
      y: GLYPH_BASELINE_MIN_Y + (ch - p.y) * scale,
    }));
    const ttfContour = polygonToTtfContour(yUp, sharpAngleCos);
    if (ttfContour.length >= 3) {
      contours.push(ttfContour);
      totalPoints += ttfContour.length;
    }
  }

  if (!contours.length) {
    throw new Error('Signature outline was too faint to trace. Try raising ink contrast.');
  }

  // Compute glyph bounding box
  let gxMin = Infinity;
  let gyMin = Infinity;
  let gxMax = -Infinity;
  let gyMax = -Infinity;
  for (const c of contours) {
    for (const p of c) {
      if (p.x < gxMin) gxMin = p.x;
      if (p.y < gyMin) gyMin = p.y;
      if (p.x > gxMax) gxMax = p.x;
      if (p.y > gyMax) gyMax = p.y;
    }
  }
  const advanceWidth = Math.min(9000, Math.max(250, Math.round(gxMax + lsb)));
  const family = sanitizeSignatureFamily(opts.familyName);
  const ttfBytes = assembleTrueTypeFont({
    family,
    contours,
    xMin: Math.round(gxMin),
    yMin: Math.round(gyMin),
    xMax: Math.round(gxMax),
    yMax: Math.round(gyMax),
    advanceWidth,
  });

  const ttfBase64 = uint8ToBase64(ttfBytes);
  const svgW = Math.max(1, Math.round(gxMax - gxMin));
  const svgH = Math.max(1, Math.round(gyMax - gyMin));
  const svgPath = ttfContoursToSvgPath(contours, gyMax, gxMin);

  return {
    ttfBytes,
    ttfBase64,
    family,
    aspectRatio: svgW / svgH,
    contourCount: contours.length,
    pointCount: totalPoints,
    computedThreshold,
    svgPath,
    svgWidth: svgW,
    svgHeight: svgH,
  };
}

/** Copy a Uint8Array view into a standalone ArrayBuffer (safe for FontFace, Blob, WebCrypto). */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  return ab;
}

/** Verify that a compiled .ttf loads cleanly in the browser's FontFace engine. */
export async function verifyTtfLoads(ttfBytes: Uint8Array, probeFamily: string): Promise<boolean> {
  if (typeof FontFace === 'undefined') return true;
  try {
    const face = new FontFace(probeFamily, toArrayBuffer(ttfBytes));
    await face.load();
    return face.status === 'loaded';
  } catch {
    return false;
  }
}

/* BEUK:signatures (port) — the drop's canvas renderer for Word (renderSignaturePngBase64) is not taken: nothing
   called it, and Word's picture is drawn by the engine (client/index.html signaturePng), the same bytes everywhere. */

/* ============================================================================
 * Standards-Compliant TrueType (.ttf) Binary Assembler
 * ============================================================================ */

class BinWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initialCapacity = 4096) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    if (this.pos + extra <= this.buf.length) return;
    let nextCap = this.buf.length * 2;
    while (nextCap < this.pos + extra) nextCap *= 2;
    const next = new Uint8Array(nextCap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  get length(): number {
    return this.pos;
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }

  i16(v: number): void {
    this.ensure(2);
    this.view.setInt16(this.pos, Math.max(-32768, Math.min(32767, Math.round(v))), false);
    this.pos += 2;
  }

  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.pos, v & 0xffff, false);
    this.pos += 2;
  }

  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, false);
    this.pos += 4;
  }

  fixed(v: number): void {
    this.u32(Math.round(v * 65536) >>> 0);
  }

  tag(s: string): void {
    this.ensure(4);
    for (let i = 0; i < 4; i++) this.buf[this.pos++] = (s.charCodeAt(i) || 0x20) & 0xff;
  }

  bytes(arr: Uint8Array): void {
    this.ensure(arr.length);
    this.buf.set(arr, this.pos);
    this.pos += arr.length;
  }

  pad4(): void {
    while (this.pos % 4 !== 0) this.u8(0);
  }

  toBytes(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

function tableChecksum(bytes: Uint8Array): number {
  const paddedLen = (bytes.length + 3) & ~3;
  let sum = 0;
  for (let i = 0; i < paddedLen; i += 4) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const b3 = bytes[i + 3] ?? 0;
    const word = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
    sum = (sum + word) >>> 0;
  }
  return sum;
}

function encodeSimpleGlyph(contours: TtfPoint[][], xMin: number, yMin: number, xMax: number, yMax: number): Uint8Array {
  const w = new BinWriter(512);
  w.i16(contours.length);
  w.i16(xMin);
  w.i16(yMin);
  w.i16(xMax);
  w.i16(yMax);

  const allPts: TtfPoint[] = [];
  for (const c of contours) {
    for (const p of c) allPts.push(p);
    w.u16(allPts.length - 1);
  }

  // instructionLength = 0
  w.u16(0);

  const flags: number[] = [];
  const xDeltas: number[] = [];
  const yDeltas: number[] = [];
  let prevX = 0;
  let prevY = 0;

  for (const p of allPts) {
    const dx = Math.round(p.x) - prevX;
    const dy = Math.round(p.y) - prevY;
    prevX += dx;
    prevY += dy;

    let flag = p.onCurve ? 0x01 : 0x00;
    if (dx === 0) {
      flag |= 0x10; // x-is-same
    } else if (dx >= -255 && dx <= 255) {
      flag |= 0x02; // x-short
      if (dx > 0) flag |= 0x10; // positive short
      xDeltas.push(Math.abs(dx));
    } else {
      xDeltas.push(dx);
    }

    if (dy === 0) {
      flag |= 0x20; // y-is-same
    } else if (dy >= -255 && dy <= 255) {
      flag |= 0x04; // y-short
      if (dy > 0) flag |= 0x20; // positive short
      yDeltas.push(Math.abs(dy));
    } else {
      yDeltas.push(dy);
    }
    flags.push(flag);
  }

  for (const f of flags) w.u8(f);

  let xi = 0;
  for (const f of flags) {
    if (f & 0x02) {
      w.u8(xDeltas[xi++]!);
    } else if (!(f & 0x10)) {
      w.i16(xDeltas[xi++]!);
    }
  }

  let yi = 0;
  for (const f of flags) {
    if (f & 0x04) {
      w.u8(yDeltas[yi++]!);
    } else if (!(f & 0x20)) {
      w.i16(yDeltas[yi++]!);
    }
  }

  w.pad4();
  return w.toBytes();
}

function buildNotdefGlyph(): Uint8Array {
  // Simple rectangular box (outer CW + inner hole CCW)
  const outer: TtfPoint[] = [
    { x: 50, y: 0, onCurve: true },
    { x: 50, y: 650, onCurve: true },
    { x: 450, y: 650, onCurve: true },
    { x: 450, y: 0, onCurve: true },
  ];
  const inner: TtfPoint[] = [
    { x: 100, y: 50, onCurve: true },
    { x: 400, y: 50, onCurve: true },
    { x: 400, y: 600, onCurve: true },
    { x: 100, y: 600, onCurve: true },
  ];
  return encodeSimpleGlyph([outer, inner], 50, 0, 450, 650);
}

function buildCmapTable(): Uint8Array {
  // Segments (sorted by endCode):
  //   0x0020..0x0020 -> glyph 1 (space)
  //   0x0053..0x0053 -> glyph 2 ('S')
  //   0x0073..0x0073 -> glyph 2 ('s')
  //   0xE090..0xE090 -> glyph 2 (Beuk signature PUA glyph)
  //   0xFFFF..0xFFFF -> glyph 0 (sentinel)
  const segments = [
    { start: 0x0020, end: 0x0020, gid: 1 },
    { start: 0x0053, end: 0x0053, gid: 2 },
    { start: 0x0073, end: 0x0073, gid: 2 },
    { start: SIG_GLYPH_CODE, end: SIG_GLYPH_CODE, gid: 2 },
    { start: 0xffff, end: 0xffff, gid: 0 },
  ];

  const segCount = segments.length;
  const segCountX2 = segCount * 2;
  let searchRange = 2;
  let entrySelector = 0;
  while (searchRange * 2 <= segCountX2) {
    searchRange *= 2;
    entrySelector++;
  }
  const rangeShift = segCountX2 - searchRange;

  const sub = new BinWriter(128);
  sub.u16(4); // format 4
  sub.u16(16 + segCount * 8); // length
  sub.u16(0); // language
  sub.u16(segCountX2);
  sub.u16(searchRange);
  sub.u16(entrySelector);
  sub.u16(rangeShift);
  for (const s of segments) sub.u16(s.end);
  sub.u16(0); // reservedPad
  for (const s of segments) sub.u16(s.start);
  for (const s of segments) sub.i16(((s.gid - s.start) << 16) >> 16);
  for (let i = 0; i < segCount; i++) sub.u16(0); // idRangeOffset
  const subBytes = sub.toBytes();

  // cmap header with 2 encoding records (Unicode BMP + Windows Unicode BMP) pointing to the same Format 4 subtable
  const w = new BinWriter(160);
  w.u16(0); // version
  w.u16(2); // numTables
  const subOffset = 4 + 2 * 8;
  // Record 1: Platform 0 (Unicode), Encoding 3 (BMP)
  w.u16(0);
  w.u16(3);
  w.u32(subOffset);
  // Record 2: Platform 3 (Windows), Encoding 1 (Unicode BMP)
  w.u16(3);
  w.u16(1);
  w.u32(subOffset);
  w.bytes(subBytes);
  return w.toBytes();
}

function buildNameTable(family: string): Uint8Array {
  const psName = family.replace(/[^A-Za-z0-9]/g, '').slice(0, 40) || 'AuthorSignature';
  const records: Array<{ id: number; text: string }> = [
    { id: 1, text: family }, // Font Family
    { id: 2, text: 'Regular' }, // Font Subfamily
    { id: 3, text: `BeukSignature-${psName}-1.0` }, // Unique ID
    { id: 4, text: family }, // Full Font Name
    { id: 5, text: 'Version 1.000' }, // Version
    { id: 6, text: `${psName}-Regular` }, // PostScript Name
  ];

  // Emit both Mac (platform 1, encoding 0, lang 0) and Windows (platform 3, encoding 1, lang 0x0409)
  type Entry = { platform: number; encoding: number; lang: number; id: number; data: Uint8Array };
  const entries: Entry[] = [];
  for (const r of records) {
    const mac = new Uint8Array(r.text.length);
    for (let i = 0; i < r.text.length; i++) mac[i] = r.text.charCodeAt(i) & 0x7f;
    entries.push({ platform: 1, encoding: 0, lang: 0, id: r.id, data: mac });
  }
  for (const r of records) {
    const win = new Uint8Array(r.text.length * 2);
    for (let i = 0; i < r.text.length; i++) {
      const code = r.text.charCodeAt(i);
      win[i * 2] = (code >> 8) & 0xff;
      win[i * 2 + 1] = code & 0xff;
    }
    entries.push({ platform: 3, encoding: 1, lang: 0x0409, id: r.id, data: win });
  }

  const w = new BinWriter(512);
  w.u16(0); // format
  w.u16(entries.length);
  w.u16(6 + entries.length * 12); // stringOffset
  let strOffset = 0;
  for (const e of entries) {
    w.u16(e.platform);
    w.u16(e.encoding);
    w.u16(e.lang);
    w.u16(e.id);
    w.u16(e.data.length);
    w.u16(strOffset);
    strOffset += e.data.length;
  }
  for (const e of entries) w.bytes(e.data);
  return w.toBytes();
}

function assembleTrueTypeFont(params: {
  family: string;
  contours: TtfPoint[][];
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  advanceWidth: number;
}): Uint8Array {
  const { family, contours, xMin, yMin, xMax, yMax, advanceWidth } = params;
  const g0 = buildNotdefGlyph();
  const g1 = new Uint8Array(0); // space
  const g2 = encodeSimpleGlyph(contours, xMin, yMin, xMax, yMax);

  // glyf & loca (long 32-bit offsets)
  const glyfW = new BinWriter(g0.length + g2.length + 16);
  const off0 = 0;
  glyfW.bytes(g0);
  const off1 = glyfW.length;
  glyfW.bytes(g1);
  const off2 = glyfW.length;
  glyfW.bytes(g2);
  const off3 = glyfW.length;
  const glyfTable = glyfW.toBytes();

  const locaW = new BinWriter(16);
  locaW.u32(off0);
  locaW.u32(off1);
  locaW.u32(off2);
  locaW.u32(off3);
  const locaTable = locaW.toBytes();

  const allXMin = Math.min(50, xMin);
  const allYMin = Math.min(0, yMin);
  const allXMax = Math.max(450, xMax);
  const allYMax = Math.max(650, yMax);
  const ascender = Math.max(800, allYMax);
  const descender = Math.min(-200, allYMin);

  // head (54 bytes)
  const headW = new BinWriter(54);
  headW.fixed(1.0); // major.minor
  headW.fixed(1.0); // fontRevision
  headW.u32(0); // checkSumAdjustment (patched after assembly)
  headW.u32(0x5f0f3cf5); // magicNumber
  headW.u16(0x000b); // flags (baseline at y=0, lsb at x=0, instructions may depend on point size)
  headW.u16(UPEM);
  // created & modified (8 bytes each, mac epoch)
  headW.u32(0); headW.u32(0);
  headW.u32(0); headW.u32(0);
  headW.i16(allXMin);
  headW.i16(allYMin);
  headW.i16(allXMax);
  headW.i16(allYMax);
  headW.u16(0); // macStyle (Regular)
  headW.u16(8); // lowestRecPPEM
  headW.i16(2); // fontDirectionHint
  headW.i16(1); // indexToLocFormat = 1 (long 32-bit offsets)
  headW.i16(0); // glyphDataFormat
  const headTable = headW.toBytes();

  // hhea (36 bytes)
  const maxAdv = Math.max(500, advanceWidth);
  const hheaW = new BinWriter(36);
  hheaW.fixed(1.0);
  hheaW.i16(ascender);
  hheaW.i16(descender);
  hheaW.i16(0); // lineGap
  hheaW.u16(maxAdv);
  hheaW.i16(Math.min(0, xMin)); // minLeftSideBearing
  hheaW.i16(0); // minRightSideBearing
  hheaW.i16(allXMax); // xMaxExtent
  hheaW.i16(1); // caretSlopeRise
  hheaW.i16(0); // caretSlopeRun
  hheaW.i16(0); // caretOffset
  hheaW.i16(0); hheaW.i16(0); hheaW.i16(0); hheaW.i16(0); // reserved
  hheaW.i16(0); // metricDataFormat
  hheaW.u16(3); // numberOfHMetrics
  const hheaTable = hheaW.toBytes();

  // hmtx (3 glyphs)
  const hmtxW = new BinWriter(12);
  hmtxW.u16(500); hmtxW.i16(50); // .notdef
  hmtxW.u16(250); hmtxW.i16(0); // space
  hmtxW.u16(advanceWidth); hmtxW.i16(xMin); // signature
  const hmtxTable = hmtxW.toBytes();

  // maxp v1.0 (32 bytes)
  const sigPoints = contours.reduce((acc, c) => acc + c.length, 0);
  const maxpW = new BinWriter(32);
  maxpW.fixed(1.0);
  maxpW.u16(3); // numGlyphs
  maxpW.u16(Math.max(8, sigPoints)); // maxPoints
  maxpW.u16(Math.max(2, contours.length)); // maxContours
  maxpW.u16(0); // maxCompositePoints
  maxpW.u16(0); // maxCompositeContours
  maxpW.u16(2); // maxZones
  maxpW.u16(0); // maxTwilightPoints
  maxpW.u16(0); // maxStorage
  maxpW.u16(0); // maxFunctionDefs
  maxpW.u16(0); // maxInstructionDefs
  maxpW.u16(0); // maxStackElements
  maxpW.u16(0); // maxSizeOfInstructions
  maxpW.u16(0); // maxComponentElements
  maxpW.u16(0); // maxComponentDepth
  const maxpTable = maxpW.toBytes();

  // OS/2 v4 (96 bytes)
  const os2W = new BinWriter(96);
  os2W.u16(4); // version
  os2W.i16(Math.round((500 + 250 + advanceWidth) / 3)); // xAvgCharWidth
  os2W.u16(400); // usWeightClass
  os2W.u16(5); // usWidthClass
  os2W.u16(0); // fsType (installable embedding)
  os2W.i16(650); os2W.i16(600); os2W.i16(0); os2W.i16(75); // subscript
  os2W.i16(650); os2W.i16(600); os2W.i16(0); os2W.i16(350); // superscript
  os2W.i16(50); os2W.i16(300); // strikeout
  os2W.i16(0); // sFamilyClass
  for (let i = 0; i < 10; i++) os2W.u8(0); // panose
  os2W.u32(0x00000001); os2W.u32(0); os2W.u32(0); os2W.u32(0); // ulUnicodeRange1..4
  os2W.tag('BEUK'); // achVendID
  os2W.u16(0x0040); // fsSelection = REGULAR
  os2W.u16(0x0020); // usFirstCharIndex
  os2W.u16(SIG_GLYPH_CODE); // usLastCharIndex
  os2W.i16(ascender); // sTypoAscender
  os2W.i16(descender); // sTypoDescender
  os2W.i16(0); // sTypoLineGap
  os2W.u16(Math.max(0, ascender)); // usWinAscent
  os2W.u16(Math.max(0, -descender)); // usWinDescent
  os2W.u32(0x00000001); os2W.u32(0); // ulCodePageRange1..2
  os2W.i16(500); // sxHeight
  os2W.i16(700); // sCapHeight
  os2W.u16(0); // usDefaultChar
  os2W.u16(0x0020); // usBreakChar
  os2W.u16(1); // usMaxContext
  const os2Table = os2W.toBytes();

  // post v3.0 (32 bytes)
  const postW = new BinWriter(32);
  postW.fixed(3.0);
  postW.fixed(0); // italicAngle
  postW.i16(-100); // underlinePosition
  postW.i16(50); // underlineThickness
  postW.u32(0); // isFixedPitch
  postW.u32(0); postW.u32(0); postW.u32(0); postW.u32(0); // memory usage
  const postTable = postW.toBytes();

  const cmapTable = buildCmapTable();
  const nameTable = buildNameTable(family);

  // Tables sorted strictly alphabetically by 4-char tag
  const tables: Array<{ tag: string; data: Uint8Array }> = [
    { tag: 'OS/2', data: os2Table },
    { tag: 'cmap', data: cmapTable },
    { tag: 'glyf', data: glyfTable },
    { tag: 'head', data: headTable },
    { tag: 'hhea', data: hheaTable },
    { tag: 'hmtx', data: hmtxTable },
    { tag: 'loca', data: locaTable },
    { tag: 'maxp', data: maxpTable },
    { tag: 'name', data: nameTable },
    { tag: 'post', data: postTable },
  ];

  const numTables = tables.length;
  let searchRange = 16;
  let entrySelector = 0;
  while (searchRange * 2 <= numTables * 16) {
    searchRange *= 2;
    entrySelector++;
  }
  const rangeShift = numTables * 16 - searchRange;

  const headerSize = 12 + numTables * 16;
  let offset = headerSize;
  const records = tables.map((t) => {
    const rec = {
      tag: t.tag,
      data: t.data,
      checksum: tableChecksum(t.data),
      offset,
      length: t.data.length,
    };
    offset += (t.data.length + 3) & ~3;
    return rec;
  });

  const out = new BinWriter(offset);
  out.u32(0x00010000); // sfntVersion (TrueType)
  out.u16(numTables);
  out.u16(searchRange);
  out.u16(entrySelector);
  out.u16(rangeShift);

  let headOffset = 0;
  for (const r of records) {
    out.tag(r.tag);
    out.u32(r.checksum);
    out.u32(r.offset);
    out.u32(r.length);
    if (r.tag === 'head') headOffset = r.offset;
  }

  for (const r of records) {
    out.bytes(r.data);
    out.pad4();
  }

  const fontBytes = out.toBytes();
  // Patch head.checkSumAdjustment at headOffset + 8
  const fullSum = tableChecksum(fontBytes);
  const adjust = (0xb1b0afba - fullSum) >>> 0;
  new DataView(fontBytes.buffer, fontBytes.byteOffset).setUint32(headOffset + 8, adjust, false);
  return fontBytes;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
