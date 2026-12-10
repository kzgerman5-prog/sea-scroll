import type { StyleSpecification } from '@maplibre/maplibre-react-native';

import type { LngLat } from '@/lib/geo';

import indiaBorder from './data/india-border.json';
import indiaZone from './data/india-zone.json';

/**
 * A hand-drawn looking world map built from OpenFreeMap's free vector tiles (no key, no billing).
 * Paper-coloured land, flat blue sea, dashed country borders, and only the bigger labels.
 */
export function seaStyle(dark: boolean): StyleSpecification {
  const c = dark
    ? { land: '#2A2621', sea: '#1F4553', coast: '#F3EBDD', border: '#BBAE9C', label: '#F3EBDD', halo: '#1C1A17', park: '#2F3A2B' }
    : { land: '#FBF3E1', sea: '#A9D3E0', coast: '#2B2420', border: '#8A7B6C', label: '#2B2420', halo: '#FBF5E8', park: '#E4EDCF' };
  return {
    version: 8,
    name: 'Sea Scroll',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      // India's official boundary (Survey of India, via DataMeet). Drawn instead of the map's own
      // lines along India's edge, as Indian law requires for maps shown in India.
      indiaZone: { type: 'geojson', data: indiaZone as GeoJSON.Feature },
      india: {
        type: 'geojson',
        data: indiaBorder as GeoJSON.Feature,
        attribution: '<a href="https://github.com/datameet/maps">India boundary © DataMeet</a> (CC BY 4.0)',
      },
    },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': c.land } },
      // Country borders come first, so the India layers below can cover them.
      {
        id: 'borders',
        type: 'line',
        source: 'omt',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: { 'line-color': c.border, 'line-width': 1.3 },
      },
      // India, as Indian law requires: a land-coloured cover over India's official territory (widened
      // ~12 km) hides the map's own lines there, including the Line of Control and the Line of Actual
      // Control. India's official boundary is then drawn on top. Water is drawn after, so lakes show.
      { id: 'india-cover', type: 'fill', source: 'indiaZone', paint: { 'fill-color': c.land } },
      {
        id: 'parks',
        type: 'fill',
        source: 'omt',
        'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass']]],
        paint: { 'fill-color': c.park, 'fill-opacity': 0.6 },
      },
      { id: 'sea', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.sea } },
      // Drawn under the coastline so it only shows on land.
      { id: 'india-border', type: 'line', source: 'india', paint: { 'line-color': c.border, 'line-width': 1.3 } },
      {
        id: 'coast',
        type: 'line',
        source: 'omt',
        'source-layer': 'water',
        paint: { 'line-color': c.coast, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.6, 6, 1.6], 'line-opacity': 0.75 },
      },
      {
        id: 'countries',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        filter: ['==', ['get', 'class'], 'country'],
        maxzoom: 6,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 5, 14],
          'text-transform': 'uppercase',
          'text-letter-spacing': 0.15,
        },
        paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.5, 'text-opacity': 0.7 },
      },
      {
        id: 'cities',
        type: 'symbol',
        source: 'omt',
        'source-layer': 'place',
        filter: ['in', ['get', 'class'], ['literal', ['city']]],
        minzoom: 4,
        layout: {
          'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': 12,
        },
        paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.5 },
      },
    ],
  };
}

export type MarkerKind = 'me' | 'ai' | 'person' | 'aim' | 'landed';

export interface MapMarker {
  id: string;
  lngLat: LngLat;
  kind: MarkerKind;
  /** Short text under the pin (a name or city). */
  label?: string;
  /** Doodle face seed for people. */
  seed?: string;
}

export interface MapRoute {
  id: string;
  coords: LngLat[];
  /** How much of the route is done (0 to 1). The done part is solid, the rest dashed. */
  progress: number;
  color?: string;
}

export interface MapFlyer {
  id: string;
  lngLat: LngLat;
  emoji: string;
  /** Degrees, 0 = north. */
  heading: number;
}

export interface WorldMapProps {
  markers?: MapMarker[];
  routes?: MapRoute[];
  flyers?: MapFlyer[];
  /** Where the camera should go. Changing `key` re-runs the move. */
  focus?: { center: LngLat; zoom: number; key: string | number };
  onPress?: (lngLat: LngLat) => void;
  onMarkerPress?: (id: string) => void;
  dark: boolean;
}

export const MARKER_EMOJI: Record<MarkerKind, string> = {
  me: '🏠',
  ai: '🤖',
  person: '🙂',
  aim: '🎯',
  landed: '📍',
};

/** GeoJSON for a route split into the travelled part and the rest. */
export function routeGeoJSON(routes: MapRoute[]) {
  const features: GeoJSON.Feature[] = [];
  for (const r of routes) {
    const cut = Math.max(1, Math.round(r.progress * (r.coords.length - 1)));
    features.push({
      type: 'Feature',
      properties: { part: 'rest', color: r.color ?? '#2B2420' },
      geometry: { type: 'LineString', coordinates: r.coords.slice(Math.max(0, cut - 1)) },
    });
    if (r.progress > 0) {
      features.push({
        type: 'Feature',
        properties: { part: 'done', color: r.color ?? '#2B2420' },
        geometry: { type: 'LineString', coordinates: r.coords.slice(0, cut + 1) },
      });
    }
  }
  return { type: 'FeatureCollection' as const, features };
}
