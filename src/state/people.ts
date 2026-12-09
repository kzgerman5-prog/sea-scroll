import palsJson from '@/data/pals.json';
import placesJson from '@/data/places.json';
import { km, type LngLat } from '@/lib/geo';

import type { Person, Place } from './types';

type RawPal = {
  id: string;
  name: string;
  age: number;
  place: { name: string; country: string; lat: number; lng: number };
  interests: string[];
  vibe: string;
};

export const PLACES: Place[] = (placesJson as { name: string; country: string; lat: number; lng: number }[]).map((p) => ({
  name: p.name,
  country: p.country,
  lngLat: [p.lng, p.lat],
}));

/** The 200 AI pen pals. Every one has isAi: true and is shown with an AI badge. */
export const AI_PALS: (Person & { age: number; vibe: string })[] = (palsJson as RawPal[]).map((a) => ({
  id: a.id,
  name: a.name,
  age: a.age,
  avatarSeed: a.id,
  isAi: true,
  vibe: a.vibe,
  interests: a.interests,
  bio: `${a.age} · into ${a.interests.slice(0, 2).join(' & ')}`,
  place: { name: a.place.name, country: a.place.country, lngLat: [a.place.lng, a.place.lat] },
}));

export function nearestPlace(p: LngLat): Place {
  let best = PLACES[0];
  let bestD = Infinity;
  for (const pl of PLACES) {
    const d = km(p, pl.lngLat);
    if (d < bestD) {
      bestD = d;
      best = pl;
    }
  }
  return best;
}

/** The AI pen pals nearest to a point, closest first. */
export function palsNear(p: LngLat, count = 5): Person[] {
  return [...AI_PALS].sort((a, b) => km(p, a.place.lngLat) - km(p, b.place.lngLat)).slice(0, count);
}

export function placeLabel(pl: Place): string {
  return `${pl.name}, ${pl.country}`;
}

export function searchPlaces(q: string, limit = 8): Place[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return PLACES.filter((p) => p.name.toLowerCase().startsWith(s) || p.country.toLowerCase().startsWith(s))
    .concat(PLACES.filter((p) => p.name.toLowerCase().includes(s) && !p.name.toLowerCase().startsWith(s)))
    .slice(0, limit);
}
