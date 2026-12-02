// Live surface wind from Open-Meteo (free, no API key). Visual layer only: deliveries use fixed speed ranges.
export interface WindPoint {
  lat: number;
  lng: number;
  /** km/h */
  speed: number;
  /** Direction the wind blows FROM, degrees clockwise from north. */
  fromDeg: number;
}

const CACHE_KEY = 'sea-scroll-wind-v1';
const TTL_MS = 30 * 60 * 1000;

const LATS = [-50, -25, 0, 25, 50];
const LNGS = [-135, -90, -45, 0, 45, 90, 135, 180];

function samplePoints(): { lat: number; lng: number }[] {
  const out: { lat: number; lng: number }[] = [];
  for (const lat of LATS) for (const lng of LNGS) out.push({ lat, lng });
  return out;
}

function readCache(): WindPoint[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
    if (raw && Date.now() - raw.at < TTL_MS && Array.isArray(raw.points)) return raw.points;
  } catch {
    // ignore unreadable cache
  }
  return null;
}

function writeCache(points: WindPoint[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), points }));
  } catch {
    // storage may be blocked; that's fine
  }
}

export async function fetchWind(signal?: AbortSignal): Promise<WindPoint[]> {
  const cached = readCache();
  if (cached) return cached;

  const pts = samplePoints();
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${pts.map((p) => p.lat).join(',')}` +
    `&longitude=${pts.map((p) => p.lng).join(',')}` +
    '&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=kmh';

  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`wind request failed: ${res.status}`);
  const body = await res.json();
  const rows: any[] = Array.isArray(body) ? body : [body];

  const points: WindPoint[] = [];
  rows.forEach((row, k) => {
    const c = row?.current;
    if (!c || typeof c.wind_speed_10m !== 'number' || typeof c.wind_direction_10m !== 'number') return;
    points.push({ lat: pts[k].lat, lng: pts[k].lng, speed: c.wind_speed_10m, fromDeg: c.wind_direction_10m });
  });
  writeCache(points);
  return points;
}
