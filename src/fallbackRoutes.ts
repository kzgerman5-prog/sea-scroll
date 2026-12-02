// Fallback routing for the cases the sea grid can't solve directly.
//
// Order of routing decisions (see sim.ts planLegs):
//   1. Direct sea route on the 0.5 degree grid (seaRouting.ts).
//   2. Port hopping: chain several direct sea routes through coastal ports (this file).
//   3. Pigeon fallback: if the water genuinely doesn't connect (enclosed seas, lakes,
//      islands with no sea link), a pigeon flies the letter straight there instead.
//
// Port hopping is a small Dijkstra over coastal nodes. Edges are direct sea routes,
// so every hop still follows the water. Bounded so it stays fast on phones.
import { COASTAL, type Node } from './nodes';
import { MAX_SEA_KM, seaRoute } from './seaRouting';
import { haversineKm, type LatLng } from './geo';

export interface Hop {
  path: LatLng[];
  km: number;
}

const MAX_EXPANSIONS = 12;
const NEIGHBOURS = 8;

const byId = new Map<number, Node>(COASTAL.map((n) => [n.id, n]));
const edgeCache = new Map<string, Hop | null>();

function edge(a: Node, b: Node): Hop | null {
  const key = `${a.id}>${b.id}`;
  if (edgeCache.has(key)) return edgeCache.get(key)!;
  const r = seaRoute(a, b);
  const hop = r ? { path: r.path, km: r.km } : null;
  if (edgeCache.size > 20000) edgeCache.clear();
  edgeCache.set(key, hop);
  return hop;
}

/** Sea route from origin to dest that chains through intermediate ports, or null. */
export function portHopRoute(origin: Node, dest: Node): Hop[] | null {
  if (!origin.coastal || !dest.coastal || origin.id === dest.id) return null;

  const best = new Map<number, number>([[origin.id, 0]]);
  const came = new Map<number, { from: number; hop: Hop }>();
  const done = new Set<number>();
  const open: [number, number][] = [[0, origin.id]];
  let expansions = 0;

  while (open.length > 0 && expansions < MAX_EXPANSIONS) {
    open.sort((a, b) => a[0] - b[0]);
    const [d, u] = open.shift()!;
    if (done.has(u)) continue;
    done.add(u);
    expansions++;
    if (u === dest.id) break;

    const un = byId.get(u)!;
    // Prefer ports that make progress toward the destination.
    const candidates = COASTAL.filter((v) => v.id !== u && haversineKm(un, v) <= MAX_SEA_KM)
      .sort((a, b) => haversineKm(a, dest) - haversineKm(b, dest))
      .slice(0, NEIGHBOURS);
    for (const v of candidates) {
      if (done.has(v.id)) continue;
      const hop = edge(un, v);
      if (!hop) continue;
      const nd = d + hop.km;
      if (nd < (best.get(v.id) ?? Infinity)) {
        best.set(v.id, nd);
        came.set(v.id, { from: u, hop });
        open.push([nd, v.id]);
      }
    }
  }

  if (!done.has(dest.id)) return null;
  const hops: Hop[] = [];
  for (let at = dest.id; at !== origin.id; ) {
    const step = came.get(at);
    if (!step) return null;
    hops.unshift(step.hop);
    at = step.from;
  }
  return hops;
}
