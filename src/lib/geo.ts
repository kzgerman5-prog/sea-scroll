/** Positions are [longitude, latitude], the order map libraries use. */
export type LngLat = [number, number];

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function km(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A point part-way along the great circle from a to b (t from 0 to 1). */
export function along(a: LngLat, b: LngLat, t: number): LngLat {
  const [lng1, lat1] = [rad(a[0]), rad(a[1])];
  const [lng2, lat2] = [rad(b[0]), rad(b[1])];
  const d = km(a, b) / R;
  if (d < 1e-9) return a;
  const A = Math.sin((1 - t) * d) / Math.sin(d);
  const B = Math.sin(t * d) / Math.sin(d);
  const x = A * Math.cos(lat1) * Math.cos(lng1) + B * Math.cos(lat2) * Math.cos(lng2);
  const y = A * Math.cos(lat1) * Math.sin(lng1) + B * Math.cos(lat2) * Math.sin(lng2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);
  return [deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))];
}

/**
 * The route a letter takes: a great circle that bows a little to one side,
 * so it reads as a hand-drawn flight path. Points never jump across the date line.
 */
export function route(a: LngLat, b: LngLat, steps = 64, bow = 0.08): LngLat[] {
  const pts: LngLat[] = [];
  const dist = km(a, b);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [lng, lat] = along(a, b, t);
    const lift = Math.sin(Math.PI * t) * bow * Math.min(dist, 9000) / 111;
    pts.push([lng, lat + lift]);
  }
  for (let i = 1; i < pts.length; i++) {
    while (pts[i][0] - pts[i - 1][0] > 180) pts[i][0] -= 360;
    while (pts[i][0] - pts[i - 1][0] < -180) pts[i][0] += 360;
  }
  return pts;
}

/** The point at fraction t along a list of route points. */
export function pointOn(pts: LngLat[], t: number): LngLat {
  if (pts.length === 0) return [0, 0];
  const x = Math.max(0, Math.min(1, t)) * (pts.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = pts[i];
  const b = pts[Math.min(i + 1, pts.length - 1)];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Heading in degrees from one point to the next (0 = north), for turning the pigeon or bottle. */
export function heading(a: LngLat, b: LngLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Where a letter actually lands when aimed at a spot. The wind pushes it off course:
 * the longer the trip, the further it can drift (up to about 900 km). Not guaranteed, on purpose.
 */
export function drift(from: LngLat, aim: LngLat, rnd: () => number = Math.random): LngLat {
  const dist = km(from, aim);
  const maxKm = Math.min(900, 80 + dist * 0.12);
  const r = maxKm * Math.sqrt(rnd());
  const a = rnd() * Math.PI * 2;
  const dLat = (r * Math.cos(a)) / 111;
  const dLng = (r * Math.sin(a)) / (111 * Math.max(0.2, Math.cos(rad(aim[1]))));
  return [((aim[0] + dLng + 540) % 360) - 180, Math.max(-80, Math.min(80, aim[1] + dLat))];
}

/** How long the trip takes, in seconds: quick, but longer trips take a little longer to watch. */
export function tripSeconds(a: LngLat, b: LngLat): number {
  return Math.round(Math.min(150, 25 + km(a, b) / 120));
}

export function fmtKm(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k km` : `${Math.round(n)} km`;
}
