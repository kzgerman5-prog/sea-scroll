// Web map (MapLibre GL JS). Same props and look as the native WorldMap.tsx.
import { Map as MLMap, Marker as MLMarker, setWorkerUrl, type GeoJSONSource, type StyleSpecification as WebStyle } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';

import { seedOf, seeded } from '@/ui/sketch';

import { MARKER_EMOJI, routeGeoJSON, seaStyle, type MapMarker, type WorldMapProps } from './style';

// The map's background worker is served from public/ (copied there on install), because the
// bundler cannot follow the library's own worker address.
setWorkerUrl(`${process.env.EXPO_BASE_URL ?? ''}/maplibre-gl-worker.mjs`);

const RING: Record<string, string> = { me: '#E86A5C', ai: '#B9A6E3', person: '#F2B33D' };
const FACE = ['#F2B33D', '#8EC5D6', '#E86A5C', '#7DB36B', '#B9A6E3', '#F3C9A8', '#F6D365'];

/** A tiny doodle face as an SVG string, matching the native Avatar. */
function faceSvg(seed: string, size: number): string {
  const r = seeded(seedOf(seed));
  const color = FACE[Math.floor(r() * FACE.length)];
  const c = size / 2;
  const ey = size * (0.4 + r() * 0.06);
  const ex = size * (0.13 + r() * 0.05);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${c}" cy="${c}" r="${c - 2}" fill="${color}" stroke="#2B2420" stroke-width="1.8"/><circle cx="${c - ex}" cy="${ey}" r="${size * 0.05}" fill="#2B2420"/><circle cx="${c + ex}" cy="${ey}" r="${size * 0.05}" fill="#2B2420"/><path d="M${c - size * 0.16} ${size * 0.62} Q${c} ${size * 0.78} ${c + size * 0.16} ${size * 0.62}" stroke="#2B2420" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>`;
}

function pinElement(m: MapMarker, onClick?: () => void): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = 'display:flex;flex-direction:column;align-items:center;cursor:pointer;';
  const person = (m.kind === 'ai' || m.kind === 'person' || m.kind === 'me') && m.seed;
  const head = document.createElement('div');
  if (person) {
    head.style.cssText = `border-radius:50%;background:${RING[m.kind]};padding:2px;line-height:0;transition:transform .15s;`;
    head.innerHTML = faceSvg(m.seed!, 30);
  } else {
    head.style.cssText = `font-size:${m.kind === 'aim' ? 30 : 24}px;line-height:1;`;
    head.textContent = MARKER_EMOJI[m.kind];
  }
  el.appendChild(head);
  if (m.label) {
    const lab = document.createElement('div');
    lab.textContent = m.label;
    lab.style.cssText =
      "font-family:'PatrickHand_400Regular',cursive;font-size:12px;background:#FFFDF7;color:#2B2420;border:1.2px solid #2B2420;border-radius:8px;padding:0 5px;margin-top:1px;white-space:nowrap;";
    el.appendChild(lab);
  }
  el.onmouseenter = () => (head.style.transform = 'scale(1.15) rotate(-4deg)');
  el.onmouseleave = () => (head.style.transform = '');
  if (onClick)
    el.onclick = (e) => {
      e.stopPropagation();
      onClick();
    };
  return el;
}

export default function WorldMap({ markers = [], routes = [], flyers = [], focus, onPress, onMarkerPress, dark }: WorldMapProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const pins = useRef<Map<string, MLMarker>>(new Map());
  const flyerPins = useRef<Map<string, MLMarker>>(new Map());
  const ready = useRef(false);
  const style = useMemo(() => seaStyle(dark), [dark]);
  const lines = useMemo(() => routeGeoJSON(routes), [routes]);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const onMarkerRef = useRef(onMarkerPress);
  onMarkerRef.current = onMarkerPress;

  // Create the map once.
  useEffect(() => {
    const el = box.current!;
    const m = new MLMap({
      container: el,
      style: style as unknown as WebStyle,
      center: focus?.center ?? [10, 25],
      zoom: focus?.zoom ?? 1.4,
      attributionControl: { compact: true },
      renderWorldCopies: true,
    });
    m.on('click', (e: { lngLat: { lng: number; lat: number } }) => onPressRef.current?.([e.lngLat.lng, e.lngLat.lat]));
    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: lines });
      m.addLayer({
        id: 'route-rest',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'part'], 'rest'],
        paint: { 'line-color': ['get', 'color'], 'line-width': 2.2, 'line-dasharray': [1.5, 2], 'line-opacity': 0.7 },
        layout: { 'line-cap': 'round' },
      });
      m.addLayer({
        id: 'route-done',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'part'], 'done'],
        paint: { 'line-color': ['get', 'color'], 'line-width': 3.2 },
        layout: { 'line-cap': 'round', 'line-join': 'round' },
      });
      ready.current = true;
    });
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      ready.current = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    map.current?.setStyle(style as unknown as WebStyle, { diff: true });
  }, [style]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const apply = () => (m.getSource('routes') as GeoJSONSource | undefined)?.setData(lines);
    if (ready.current) apply();
    else m.once('load', apply);
  }, [lines]);

  // People and place pins.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const keep = new Set(markers.map((x) => x.id + x.kind + (x.label ?? '')));
    for (const [k, pin] of pins.current) {
      if (!keep.has(k)) {
        pin.remove();
        pins.current.delete(k);
      }
    }
    for (const x of markers) {
      const k = x.id + x.kind + (x.label ?? '');
      const existing = pins.current.get(k);
      if (existing) existing.setLngLat(x.lngLat);
      else
        pins.current.set(
          k,
          new MLMarker({ element: pinElement(x, () => onMarkerRef.current?.(x.id)), anchor: 'bottom' }).setLngLat(x.lngLat).addTo(m),
        );
    }
  }, [markers]);

  // Letters in flight.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const keep = new Set(flyers.map((f) => f.id));
    for (const [k, pin] of flyerPins.current) {
      if (!keep.has(k)) {
        pin.remove();
        flyerPins.current.delete(k);
      }
    }
    for (const f of flyers) {
      let pin = flyerPins.current.get(f.id);
      if (!pin) {
        const el = document.createElement('div');
        el.style.cssText = 'font-size:30px;line-height:1;filter:drop-shadow(2px 3px 0 rgba(43,36,32,.35));';
        el.textContent = f.emoji;
        pin = new MLMarker({ element: el, anchor: 'center' }).setLngLat(f.lngLat).addTo(m);
        flyerPins.current.set(f.id, pin);
      }
      pin.setLngLat(f.lngLat);
      pin.setRotation(f.emoji === '🕊️' ? 0 : f.heading - 90);
    }
  }, [flyers]);

  useEffect(() => {
    if (!focus || !map.current) return;
    map.current.flyTo({ center: focus.center, zoom: focus.zoom, duration: 1400, essential: true });
  }, [focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={{ flex: 1 }}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
    </View>
  );
}
