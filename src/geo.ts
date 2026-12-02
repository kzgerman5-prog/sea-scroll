export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_KM = 6371;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

export function normLng(lng: number): number {
  return ((lng + 540) % 360) - 180;
}

export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point reached by travelling `distKm` from `from` on a given compass bearing. */
export function destination(from: LatLng, bearingDeg: number, distKm: number): LatLng {
  const delta = distKm / EARTH_KM;
  const theta = toRad(bearingDeg);
  const phi1 = toRad(from.lat);
  const lambda1 = toRad(from.lng);
  const phi2 = Math.asin(
    Math.sin(phi1) * Math.cos(delta) + Math.cos(phi1) * Math.sin(delta) * Math.cos(theta),
  );
  const lambda2 =
    lambda1 +
    Math.atan2(
      Math.sin(theta) * Math.sin(delta) * Math.cos(phi1),
      Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2),
    );
  return { lat: toDeg(phi2), lng: normLng(toDeg(lambda2)) };
}

/**
 * Point along a gently curved path from a to b (f in 0..1).
 * `bulgeKm` bows the path to one side, like a current pushing it off the straight line.
 * Longitude is returned unwrapped so routes don't jump across the antimeridian;
 * call normLng() before displaying a marker.
 */
export function pathPoint(a: LatLng, b: LatLng, f: number, bulgeKm: number): LatLng {
  let dLng = b.lng - a.lng;
  if (dLng > 180) dLng -= 360;
  else if (dLng < -180) dLng += 360;
  const bLng = a.lng + dLng;

  const dLat = b.lat - a.lat;
  const len = Math.hypot(dLat, dLng) || 1;
  const k = bulgeKm / 111;
  const cLat = (a.lat + b.lat) / 2 + (-dLng / len) * k;
  const cLng = a.lng + dLng / 2 + (dLat / len) * k;

  const u = 1 - f;
  return {
    lat: u * u * a.lat + 2 * u * f * cLat + f * f * b.lat,
    lng: u * u * a.lng + 2 * u * f * cLng + f * f * bLng,
  };
}
