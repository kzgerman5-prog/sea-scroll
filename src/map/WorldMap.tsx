// Native map for Android and iOS (MapLibre Native). The web version is WorldMap.web.tsx.
import { Camera, GeoJSONSource, Layer, Map, Marker, type CameraRef } from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Avatar, T } from '@/ui/doodle';

import { MARKER_EMOJI, routeGeoJSON, seaStyle, type MapMarker, type WorldMapProps } from './style';

function Pin({ m, onPress }: { m: MapMarker; onPress?: () => void }) {
  const person = m.kind === 'ai' || m.kind === 'person' || m.kind === 'me';
  return (
    <Pressable onPress={onPress} hitSlop={6} style={{ alignItems: 'center' }}>
      {person && m.seed ? (
        <View style={{ borderRadius: 20, backgroundColor: m.kind === 'me' ? '#E86A5C' : m.kind === 'ai' ? '#B9A6E3' : '#F2B33D', padding: 2 }}>
          <Avatar seed={m.seed} size={30} />
        </View>
      ) : (
        <Text style={{ fontSize: m.kind === 'aim' ? 30 : 24 }}>{MARKER_EMOJI[m.kind]}</Text>
      )}
      {m.label ? (
        <View style={{ backgroundColor: '#FFFDF7', borderRadius: 8, borderWidth: 1.2, borderColor: '#2B2420', paddingHorizontal: 5, marginTop: 1 }}>
          <T v="tiny" color="#2B2420">
            {m.label}
          </T>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function WorldMap({ markers = [], routes = [], flyers = [], focus, onPress, onMarkerPress, dark }: WorldMapProps) {
  const camera = useRef<CameraRef>(null);
  const style = useMemo(() => seaStyle(dark), [dark]);
  const lines = useMemo(() => routeGeoJSON(routes), [routes]);

  useEffect(() => {
    if (!focus) return;
    void camera.current?.flyTo?.({ center: focus.center, zoom: focus.zoom, duration: 1400 });
  }, [focus?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Map
      style={{ flex: 1 }}
      mapStyle={style}
      attributionPosition={{ bottom: 6, left: 8 }}
      logo={false}
      compass={false}
      onPress={(e) => onPress?.(e.nativeEvent.lngLat)}
    >
      <Camera ref={camera} initialViewState={{ center: focus?.center ?? [10, 25], zoom: focus?.zoom ?? 1.4 }} />
      <GeoJSONSource id="routes" data={lines}>
        <Layer
          id="route-rest"
          type="line"
          filter={['==', ['get', 'part'], 'rest']}
          paint={{ 'line-color': ['get', 'color'], 'line-width': 2.2, 'line-dasharray': [1.5, 2], 'line-opacity': 0.7 }}
          layout={{ 'line-cap': 'round' }}
        />
        <Layer
          id="route-done"
          type="line"
          filter={['==', ['get', 'part'], 'done']}
          paint={{ 'line-color': ['get', 'color'], 'line-width': 3.2 }}
          layout={{ 'line-cap': 'round', 'line-join': 'round' }}
        />
      </GeoJSONSource>
      {markers.map((m) => (
        <Marker key={m.id} id={m.id} lngLat={m.lngLat} anchor="bottom">
          <Pin m={m} onPress={() => onMarkerPress?.(m.id)} />
        </Marker>
      ))}
      {flyers.map((f) => (
        <Marker key={f.id} id={f.id} lngLat={f.lngLat} anchor="center">
          <View style={{ transform: [{ rotate: f.emoji === '🕊️' ? '0deg' : `${f.heading - 90}deg` }] }}>
            <Text style={{ fontSize: 30 }}>{f.emoji}</Text>
          </View>
        </Marker>
      ))}
    </Map>
  );
}
