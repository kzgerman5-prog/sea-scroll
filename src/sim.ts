import { destination, haversineKm, pathPoint, type LatLng } from './geo';
import { COASTAL, NODES, type Node } from './nodes';
import { MAX_SEA_KM, pathKm, seaRoute } from './seaRouting';
import { portHopRoute } from './fallbackRoutes';
import { makeLetterText } from './text';

export type Transport = 'pigeon' | 'scroll';
export type Status = 'travelling' | 'arrived' | 'stopped';

/** One stage of a journey. Every leg has a polyline, so position is always "along the path". */
export interface Leg {
  transport: Transport;
  speedKmh: number;
  start: number;
  end: number;
  km: number;
  path: LatLng[];
  /** Cumulative distance (km) at each path point. */
  cum: number[];
}

export interface Letter {
  id: string;
  owner: 'me' | 'other';
  senderName: string;
  text: string;
  legs: Leg[];
  originId: number;
  originName: string;
  origin: LatLng;
  destId: number;
  destName: string;
  dest: LatLng;
  departAt: number;
  arriveAt: number;
  /** Set when someone keeps the letter, which stops its travel. */
  stoppedAt?: number;
  /** Set when you took a copy; the original keeps travelling and you can't copy it again. */
  copiedByMe?: boolean;
  /** Handwritten letter as a PNG data URL (drawing pad). */
  drawing?: string;
  /** How many times the letter has been re-released (0 = original). */
  chain?: number;
}

export interface InboxItem {
  id: string;
  text: string;
  fromOwner: 'me' | 'other';
  fromName: string;
  originId: number;
  /** Node the letter was claimed from. Replies start there. */
  regionId?: number;
  transport: Transport;
  /** How long the letter took to reach you (hours). Replies get one third of this. */
  tripHours: number;
  mode: 'kept' | 'copy';
  drawing?: string;
  chain: number;
}

export interface PlannedLeg {
  transport: Transport;
  speedKmh: number;
  path: LatLng[];
  km: number;
}

export const H = 3_600_000;
export const RADIUS_KM = 900;
export const MAX_HOURS = 168;
export const SPEED_STEPS = [1, 60, 600, 3600];
export const SIM_SENDER = 'Simulated sender (prototype)';

const SPEED: Record<Transport, [number, number]> = { pigeon: [60, 80], scroll: [4, 9] };
export const MID_SPEED: Record<Transport, number> = { pigeon: 70, scroll: 6.5 };

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const uid = () => Math.random().toString(36).slice(2, 10);
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

// ---- nodes ----

const reachCache = new Map<number, Node[]>();
/** Coastal nodes a sea scroll could reach from this node within the 7-day cap. */
function reachableCoast(origin: Node): Node[] {
  let list = reachCache.get(origin.id);
  if (!list) {
    list = COASTAL.filter((n) => n.id !== origin.id && haversineKm(origin, n) <= MAX_SEA_KM);
    reachCache.set(origin.id, list);
  }
  return list;
}

/** The k coastal nodes closest to a point, nearest first. */
function nearestCoastal(p: LatLng, k: number): Node[] {
  return [...COASTAL].sort((a, b) => haversineKm(p, a) - haversineKm(p, b)).slice(0, k);
}

// ---- legs ----

/** Curved flight path (gentle bow, like wind pushing a bird off a straight line). */
function pigeonPath(a: LatLng, b: LatLng, bulgeKm: number): LatLng[] {
  const path: LatLng[] = [];
  for (let k = 0; k <= 24; k++) path.push(pathPoint(a, b, k / 24, bulgeKm));
  return path;
}

function legOf(transport: Transport, path: LatLng[], fixed: boolean): PlannedLeg {
  return {
    transport,
    speedKmh: fixed ? MID_SPEED[transport] : rand(SPEED[transport][0], SPEED[transport][1]),
    path,
    km: pathKm(path),
  };
}

function pigeonLeg(a: LatLng, b: LatLng, fixed: boolean): PlannedLeg {
  return legOf('pigeon', pigeonPath(a, b, fixed ? 0 : rand(-300, 300)), fixed);
}

function seaLeg(a: Node, b: Node, fixed: boolean): PlannedLeg | null {
  const route = seaRoute(a, b);
  return route ? legOf('scroll', route.path, fixed) : null;
}

/**
 * Sea legs from a to b: a direct sea route if one exists, otherwise a chain of
 * sea routes through ports. Null if the water doesn't connect at all.
 */
function seaLegs(a: Node, b: Node, fixed: boolean): PlannedLeg[] | null {
  const direct = seaLeg(a, b, fixed);
  if (direct) return [direct];
  const hops = portHopRoute(a, b);
  return hops ? hops.map((h) => legOf('scroll', h.path, fixed)) : null;
}

/**
 * Route rules:
 * - Sea scroll only starts and ends at coastal nodes, and follows the water.
 *   If there's no direct sea route, it hops through ports.
 * - A pigeon flies an inland letter to a coast, then it becomes a sea scroll.
 * - Exceptions: if the water doesn't connect at all, the pigeon flies the whole way.
 * - A pigeon flies the whole way if the destination is inland.
 * Returns null only for sea-scroll-only requests that can't be routed.
 */
export function planLegs(origin: Node, dest: Node, mode: Transport, fixed: boolean): PlannedLeg[] | null {
  if (origin.id === dest.id) return null;
  if (mode === 'scroll') {
    if (!origin.coastal || !dest.coastal) return null;
    return seaLegs(origin, dest, fixed);
  }
  if (!dest.coastal) return [pigeonLeg(origin, dest, fixed)];
  if (origin.coastal) {
    return seaLegs(origin, dest, fixed) ?? [pigeonLeg(origin, dest, fixed)];
  }
  // Inland origin: fly to the nearest coast that has a direct sea route to the destination.
  for (const coast of nearestCoastal(origin, 12)) {
    if (coast.id === dest.id) return [pigeonLeg(origin, dest, fixed)];
    const s = seaLeg(coast, dest, fixed);
    if (s) return [pigeonLeg(origin, coast, fixed), s];
  }
  return [pigeonLeg(origin, dest, fixed)];
}

export function totalHours(legs: { km: number; speedKmh: number }[]): number {
  return legs.reduce((sum, l) => sum + l.km / l.speedKmh, 0);
}

export function buildLetter(o: {
  owner: Letter['owner'];
  senderName: string;
  text: string;
  origin: Node;
  dest: Node;
  legs: PlannedLeg[];
  departAt: number;
  drawing?: string;
  chain?: number;
}): Letter {
  let t = o.departAt;
  const legs: Leg[] = o.legs.map((p) => {
    const start = t;
    const end = t + (p.km / p.speedKmh) * H;
    t = end;
    const cum = [0];
    for (let k = 1; k < p.path.length; k++) {
      const a = p.path[k - 1];
      const b = p.path[k];
      cum.push(cum[k - 1] + haversineKm(a, b));
    }
    return { transport: p.transport, speedKmh: p.speedKmh, start, end, km: p.km, path: p.path, cum };
  });
  return {
    id: uid(),
    owner: o.owner,
    senderName: o.senderName,
    text: o.text,
    legs,
    originId: o.origin.id,
    originName: o.origin.label,
    origin: { lat: o.origin.lat, lng: o.origin.lng },
    destId: o.dest.id,
    destName: o.dest.label,
    dest: { lat: o.dest.lat, lng: o.dest.lng },
    departAt: o.departAt,
    arriveAt: t,
    drawing: o.drawing,
    chain: o.chain ?? 0,
  };
}

function pickDest(origin: Node, mode: Transport): Node {
  const pool = mode === 'scroll' ? reachableCoast(origin) : NODES;
  if (pool.length === 0) return origin;
  let d: Node;
  do {
    d = pick(pool);
  } while (d.id === origin.id && pool.length > 1);
  return d;
}

/** A letter you send: random destination that fits within the 7-day cap. */
export function sendLetter(o: {
  owner: Letter['owner'];
  senderName: string;
  text: string;
  origin: Node;
  mode: Transport;
  departAt: number;
  drawing?: string;
  chain?: number;
}): Letter | null {
  for (let i = 0; i < 24; i++) {
    const dest = pickDest(o.origin, o.mode);
    const legs = planLegs(o.origin, dest, o.mode, false);
    if (!legs) continue;
    const hrs = totalHours(legs);
    if (hrs >= 0.5 && hrs <= MAX_HOURS) {
      return buildLetter({
        owner: o.owner,
        senderName: o.senderName,
        text: o.text,
        origin: o.origin,
        dest,
        legs,
        departAt: o.departAt,
        drawing: o.drawing,
        chain: o.chain,
      });
    }
  }
  return null;
}

function minDistanceToLetter(l: Letter, p: LatLng): number {
  let best = Infinity;
  for (const leg of l.legs) for (const q of leg.path) best = Math.min(best, haversineKm(q, p));
  return best;
}

/**
 * A letter from a simulated sender. Tries several candidate routes and keeps the one
 * that passes closest to the reader, so some letters can be redeemed in the prototype.
 */
export function makeIncoming(mine: Node, departAt: number): Letter {
  let best: { letter: Letter; d: number } | null = null;
  for (let k = 0; k < 12; k++) {
    const origin = pick(NODES);
    const mode: Transport = origin.coastal && Math.random() < 0.5 ? 'scroll' : 'pigeon';
    const dest = pickDest(origin, mode);
    const legs = planLegs(origin, dest, mode, false);
    if (!legs) continue;
    const hrs = totalHours(legs);
    if (hrs < 0.5 || hrs > MAX_HOURS) continue;
    const letter = buildLetter({
      owner: 'other',
      senderName: SIM_SENDER,
      text: makeLetterText(),
      origin,
      dest,
      legs,
      departAt,
    });
    const d = minDistanceToLetter(letter, mine);
    if (!best || d < best.d) best = { letter, d };
  }
  if (best) return best.letter;
  return sendLetter({ owner: 'other', senderName: SIM_SENDER, text: makeLetterText(), origin: mine, mode: 'pigeon', departAt }) as Letter;
}

function shiftLetter(l: Letter, delta: number): Letter {
  return {
    ...l,
    departAt: l.departAt + delta,
    arriveAt: l.arriveAt + delta,
    legs: l.legs.map((g) => ({ ...g, start: g.start + delta, end: g.end + delta })),
  };
}

/** A few letters already in the air when the app opens. */
export function seedLetters(now: number, mine: Node): Letter[] {
  return Array.from({ length: 6 }, () => {
    const l = makeIncoming(mine, now);
    return shiftLetter(l, -Math.random() * 0.9 * (l.arriveAt - l.departAt));
  });
}

// ---- positions ----

function clampTime(l: Letter, t: number): number {
  return l.stoppedAt !== undefined ? Math.min(t, l.stoppedAt) : t;
}

export function statusOf(l: Letter, t: number): Status {
  if (l.stoppedAt !== undefined && t >= l.stoppedAt) return 'stopped';
  return t >= l.arriveAt ? 'arrived' : 'travelling';
}

export function progressOf(l: Letter, t: number): number {
  const span = l.arriveAt - l.departAt;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (clampTime(l, t) - l.departAt) / span));
}

function legAt(l: Letter, t: number): Leg {
  const tt = clampTime(l, t);
  for (const leg of l.legs) if (tt <= leg.end) return leg;
  return l.legs[l.legs.length - 1];
}

export function transportAt(l: Letter, t: number): Transport {
  return legAt(l, t).transport;
}

/** Point a fraction f (0..1) of the way along a leg's path, by distance. */
export function pointAlong(leg: Leg, f: number): LatLng {
  const target = Math.min(1, Math.max(0, f)) * leg.km;
  const cum = leg.cum;
  let k = 1;
  while (k < cum.length - 1 && cum[k] < target) k++;
  const span = cum[k] - cum[k - 1];
  const u = span > 0 ? (target - cum[k - 1]) / span : 0;
  const a = leg.path[k - 1];
  const b = leg.path[k];
  return { lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u };
}

export function positionOf(l: Letter, t: number): LatLng {
  const tt = clampTime(l, t);
  if (tt <= l.legs[0].start) return l.legs[0].path[0];
  const leg = legAt(l, t);
  const span = leg.end - leg.start;
  const f = span > 0 ? (tt - leg.start) / span : 1;
  return pointAlong(leg, f);
}

export function legCoords(leg: Leg): [number, number][] {
  return leg.path.map((p) => [p.lng, p.lat]);
}

export function fmtDuration(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 48) return `${h} h ${rm} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

export const fmtHours = (h: number) => fmtDuration(h * H);

