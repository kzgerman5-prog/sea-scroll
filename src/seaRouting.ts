// Sea routing on a pre-rasterised 0.5 degree sea/land grid (see scripts/gen-sea-grid.mjs).
// A* finds a path through open water, then line-of-sight smoothing removes zigzags.
import grid from './data/sea-grid.json';
import { haversineKm, type LatLng } from './geo';

const RES = grid.res;
const ROWS = grid.rows;
const COLS = grid.cols;
/** Longest straight-line distance a sea scroll could cover in 7 days at its top speed (with a small margin). */
export const MAX_SEA_KM = 1600;

function decodeSea(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(ROWS * COLS);
  for (let idx = 0; idx < ROWS * COLS; idx++) {
    out[idx] = (bin.charCodeAt(idx >> 3) >> (idx & 7)) & 1;
  }
  return out;
}

const SEA = decodeSea(grid.bits);

// Straits narrower than one 0.5 degree cell would be closed by the grid. These corridors keep them open.
const STRAIT_CORRIDORS: [number, number][][] = [
  [[36.0, -6.4], [35.95, -5.6], [35.9, -5.0], [36.0, -4.5]], // Gibraltar
  [[31.26, 32.31], [30.6, 32.33], [30.0, 32.55], [29.95, 32.6]], // Suez Canal
  [[41.2, 29.1], [40.95, 28.9], [40.6, 27.6], [40.2, 26.4], [40.0, 26.0]], // Bosphorus and Dardanelles
  [[9.38, -79.92], [9.2, -79.7], [8.9, -79.5]], // Panama Canal
  [[12.8, 43.2], [12.5, 43.4]], // Bab-el-Mandeb
  [[51.0, 1.6], [50.9, 0.8], [50.6, -0.9]], // Dover Strait
];
for (const line of STRAIT_CORRIDORS) {
  for (let k = 1; k < line.length; k++) {
    const [lat1, lng1] = line[k - 1];
    const [lat2, lng2] = line[k];
    const steps = Math.ceil(Math.max(Math.abs(lat2 - lat1), Math.abs(lng2 - lng1)) / (RES / 4));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const lat = lat1 + (lat2 - lat1) * f;
      const lng = lng1 + (lng2 - lng1) * f;
      const i = Math.min(ROWS - 1, Math.max(0, Math.floor((lat + 90) / RES)));
      const j = Math.floor((((lng + 180) % 360) + 360) % 360 / RES);
      SEA[i * COLS + j] = 1;
    }
  }
}
const wrapCol = (j: number) => ((j % COLS) + COLS) % COLS;

/**
 * Connected-water labels (8-connectivity, wrapping at the dateline). Two cells can only be
 * joined by a sea route if they share a label, so impossible searches are rejected instantly.
 */
const COMP = (() => {
  const label = new Int32Array(ROWS * COLS).fill(-1);
  const stack: number[] = [];
  let next = 0;
  for (let start = 0; start < ROWS * COLS; start++) {
    if (SEA[start] !== 1 || label[start] !== -1) continue;
    label[start] = next;
    stack.push(start);
    while (stack.length) {
      const n = stack.pop()!;
      const i = Math.floor(n / COLS);
      const j = n % COLS;
      for (let di = -1; di <= 1; di++) {
        const ni = i + di;
        if (ni < 0 || ni >= ROWS) continue;
        for (let dj = -1; dj <= 1; dj++) {
          if (di === 0 && dj === 0) continue;
          const m = ni * COLS + wrapCol(j + dj);
          if (SEA[m] === 1 && label[m] === -1) {
            label[m] = next;
            stack.push(m);
          }
        }
      }
    }
    next++;
  }
  return label;
})();

const CELL_LAT = Float64Array.from({ length: ROWS }, (_, i) => -90 + RES * (i + 0.5));
const CELL_LNG = Float64Array.from({ length: COLS }, (_, j) => -180 + RES * (j + 0.5));

const toRad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance from plain numbers (avoids allocations in the search loop). */
function kmBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const isSeaCell = (i: number, j: number) => i >= 0 && i < ROWS && SEA[i * COLS + wrapCol(j)] === 1;

function cellOf(p: LatLng): { i: number; j: number } {
  const i = Math.min(ROWS - 1, Math.max(0, Math.floor((p.lat + 90) / RES)));
  const lng = (((p.lng + 180) % 360) + 360) % 360;
  const j = Math.min(COLS - 1, Math.floor(lng / RES));
  return { i, j };
}

export function isSeaPoint(p: LatLng): boolean {
  const { i, j } = cellOf(p);
  return isSeaCell(i, j);
}

/** Nearest sea cell to a point (ports and coastal cities sit on the boundary, so search outward). */
function snapToSea(p: LatLng): { i: number; j: number } | null {
  const c = cellOf(p);
  if (isSeaCell(c.i, c.j)) return c;
  for (let r = 1; r <= 8; r++) {
    let best: { i: number; j: number } | null = null;
    let bestKm = Infinity;
    for (let di = -r; di <= r; di++) {
      for (let dj = -r; dj <= r; dj++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = c.i + di;
        const j = wrapCol(c.j + dj);
        if (!isSeaCell(i, j)) continue;
        const km = kmBetween(p.lat, p.lng, CELL_LAT[i], CELL_LNG[j]);
        if (km < bestKm) {
          bestKm = km;
          best = { i, j };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

// Binary min-heap keyed by f-score.
class MinHeap {
  private f: number[] = [];
  private n: number[] = [];
  get size() {
    return this.f.length;
  }
  push(node: number, score: number) {
    this.f.push(score);
    this.n.push(node);
    let k = this.f.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (this.f[p] <= this.f[k]) break;
      this.swap(p, k);
      k = p;
    }
  }
  pop(): number {
    const top = this.n[0];
    const lastF = this.f.pop()!;
    const lastN = this.n.pop()!;
    if (this.f.length > 0) {
      this.f[0] = lastF;
      this.n[0] = lastN;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < this.f.length && this.f[l] < this.f[m]) m = l;
        if (r < this.f.length && this.f[r] < this.f[m]) m = r;
        if (m === k) break;
        this.swap(k, m);
        k = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    [this.f[a], this.f[b]] = [this.f[b], this.f[a]];
    [this.n[a], this.n[b]] = [this.n[b], this.n[a]];
  }
}

const DIRS: [number, number][] = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];
const MAX_EXPANSIONS = 400000;

/** A* over sea cells. Returns the cell sequence or null. */
function astar(start: { i: number; j: number }, goal: { i: number; j: number }): { i: number; j: number }[] | null {
  const N = ROWS * COLS;
  const g = new Float64Array(N).fill(Infinity);
  const parent = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const s = start.i * COLS + start.j;
  const t = goal.i * COLS + goal.j;
  const gLat = CELL_LAT[goal.i];
  const gLng = CELL_LNG[goal.j];
  const heap = new MinHeap();
  g[s] = 0;
  heap.push(s, kmBetween(CELL_LAT[start.i], CELL_LNG[start.j], gLat, gLng));
  let expansions = 0;
  while (heap.size > 0) {
    const n = heap.pop();
    if (closed[n]) continue;
    if (n === t) {
      const cells: { i: number; j: number }[] = [];
      for (let k = t; k !== -1; k = parent[k]) cells.push({ i: Math.floor(k / COLS), j: k % COLS });
      return cells.reverse();
    }
    closed[n] = 1;
    if (++expansions > MAX_EXPANSIONS) return null;
    const i = Math.floor(n / COLS);
    const j = n % COLS;
    const nLat = CELL_LAT[i];
    const nLng = CELL_LNG[j];
    for (const [di, dj] of DIRS) {
      const ni = i + di;
      if (ni < 0 || ni >= ROWS) continue;
      const nj = wrapCol(j + dj);
      const m = ni * COLS + nj;
      if (SEA[m] !== 1 || closed[m]) continue;
      const ng = g[n] + kmBetween(nLat, nLng, CELL_LAT[ni], CELL_LNG[nj]);
      if (ng < g[m]) {
        g[m] = ng;
        parent[m] = n;
        heap.push(m, ng + kmBetween(CELL_LAT[ni], CELL_LNG[nj], gLat, gLng));
      }
    }
  }
  return null;
}

/** Keeps longitudes continuous so a route crossing the dateline draws correctly. */
function unwrapLng(points: LatLng[], startLng: number): LatLng[] {
  let prev = startLng;
  return points.map((p) => {
    let lng = p.lng;
    while (lng - prev > 180) lng -= 360;
    while (lng - prev < -180) lng += 360;
    prev = lng;
    return { lat: p.lat, lng };
  });
}

/** Drops intermediate points wherever the straight line stays over open water. */
function smooth(points: LatLng[]): LatLng[] {
  if (points.length <= 2) return points;
  const visible = (p: LatLng, q: LatLng) => {
    const steps = Math.max(2, Math.ceil(kmBetween(p.lat, p.lng, q.lat, q.lng) / 20));
    for (let s = 1; s < steps; s++) {
      const f = s / steps;
      if (!isSeaPoint({ lat: p.lat + (q.lat - p.lat) * f, lng: p.lng + (q.lng - p.lng) * f })) return false;
    }
    return true;
  };
  const out: LatLng[] = [points[0]];
  let a = 0;
  while (a < points.length - 1) {
    let b = Math.min(points.length - 1, a + 200);
    while (b > a + 1 && !visible(points[a], points[b])) b--;
    out.push(points[b]);
    a = b;
  }
  return out;
}

export function pathKm(path: LatLng[]): number {
  let km = 0;
  for (let k = 1; k < path.length; k++) km += kmBetween(path[k - 1].lat, path[k - 1].lng, path[k].lat, path[k].lng);
  return km;
}

const cache = new Map<string, { path: LatLng[]; km: number } | null>();

/**
 * Shortest sea route between two points, or null if none exists within reach.
 * The route starts and ends exactly at the given points.
 */
export function seaRoute(a: LatLng, b: LatLng): { path: LatLng[]; km: number } | null {
  if (kmBetween(a.lat, a.lng, b.lat, b.lng) > MAX_SEA_KM) return null;
  const key = `${a.lat.toFixed(3)},${a.lng.toFixed(3)}|${b.lat.toFixed(3)},${b.lng.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key)!;

  let result: { path: LatLng[]; km: number } | null = null;
  const sa = snapToSea(a);
  const sb = snapToSea(b);
  if (sa && sb && COMP[sa.i * COLS + sa.j] === COMP[sb.i * COLS + sb.j]) {
    const cells = sa.i === sb.i && sa.j === sb.j ? [sa] : astar(sa, sb);
    if (cells) {
      const core = unwrapLng(
        cells.map((c) => ({ lat: CELL_LAT[c.i], lng: CELL_LNG[c.j] })),
        a.lng,
      );
      const smoothed = smooth(core);
      const last = smoothed[smoothed.length - 1];
      let bLng = b.lng;
      while (bLng - last.lng > 180) bLng -= 360;
      while (bLng - last.lng < -180) bLng += 360;
      const path = [{ lat: a.lat, lng: a.lng }, ...smoothed, { lat: b.lat, lng: bLng }];
      result = { path, km: pathKm(path) };
    }
  }
  if (cache.size > 5000) cache.clear();
  cache.set(key, result);
  return result;
}
