// Converts between the simulation's Letter/Leg shapes and the database's JSON shapes.
// Database legs: { transport, speedKmh, km, start, end, points: [lat, lng, fraction][] }
// where fraction is the share of the leg's distance covered at that point (0 at start, 1 at end).
import type { Leg, Letter, Transport } from '../sim';
import type { LatLng } from '../geo';

export type WirePoint = [number, number, number];

export interface WireLeg {
  transport: Transport;
  speedKmh: number;
  km: number;
  start: string;
  end: string;
  points: WirePoint[];
}

/** Paths cross the dateline unwrapped (lng can pass 180); the database expects -180..180. */
export function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

export function legsToWire(legs: Leg[]): WireLeg[] {
  return legs.map((leg) => ({
    transport: leg.transport,
    speedKmh: leg.speedKmh,
    km: leg.km,
    start: new Date(leg.start).toISOString(),
    end: new Date(leg.end).toISOString(),
    points: leg.path.map((p, i) => {
      const frac = leg.km > 0 ? leg.cum[i] / leg.km : i === leg.path.length - 1 ? 1 : 0;
      return [p.lat, wrapLng(p.lng), Math.min(1, Math.max(0, frac))] as WirePoint;
    }),
  }));
}

export function wireToLegs(legs: WireLeg[]): Leg[] {
  return legs.map((w) => ({
    transport: w.transport,
    speedKmh: w.speedKmh,
    km: w.km,
    start: Date.parse(w.start),
    end: Date.parse(w.end),
    path: w.points.map(([lat, lng]) => ({ lat, lng }) as LatLng),
    cum: w.points.map(([, , f]) => f * w.km),
  }));
}

/** A row from the list_letters() RPC. sender ids never reach the client. */
export interface LetterRow {
  id: string;
  sender_name: string;
  origin_node: number;
  dest_node: number;
  legs: WireLeg[];
  depart_at: string;
  arrive_at: string;
  stopped_at: string | null;
  chain: number;
  in_reply_to: string | null;
  has_drawing: boolean;
  is_mine: boolean;
}

interface NodeLike {
  id: number;
  label: string;
  lat: number;
  lng: number;
}

/**
 * Builds a simulation Letter from a row. Other people's letters have no text or drawing here:
 * the body is only released by claim_letter(), when the letter is kept or copied.
 */
export function rowToLetter(row: LetterRow, nodes: Map<number, NodeLike>, claimed: Set<string>): Letter | null {
  const o = nodes.get(row.origin_node);
  const d = nodes.get(row.dest_node);
  if (!o || !d) return null;
  return {
    id: row.id,
    owner: row.is_mine ? 'me' : 'other',
    senderName: row.is_mine ? 'You' : row.sender_name,
    text: '',
    legs: wireToLegs(row.legs),
    originId: o.id,
    originName: o.label,
    origin: { lat: o.lat, lng: o.lng },
    destId: d.id,
    destName: d.label,
    dest: { lat: d.lat, lng: d.lng },
    departAt: Date.parse(row.depart_at),
    arriveAt: Date.parse(row.arrive_at),
    stoppedAt: row.stopped_at ? Date.parse(row.stopped_at) : undefined,
    copiedByMe: !row.is_mine && claimed.has(row.id),
    chain: row.chain,
  };
}
