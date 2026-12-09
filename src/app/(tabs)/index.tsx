import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { heading, pointOn, route, type LngLat } from '@/lib/geo';
import { countdown, useNow } from '@/lib/useNow';
import WorldMap from '@/map/WorldMap';
import type { MapFlyer, MapMarker, MapRoute } from '@/map/style';
import { useSea } from '@/state/store';
import type { Letter } from '@/state/types';
import { carrierEmoji } from '@/ui/carrier';
import { AiBadge, Avatar, Bob, Button, Rise, Sketch, T, Waves } from '@/ui/doodle';
import { usePalette } from '@/ui/theme';

function AshoreCard({ l, index }: { l: Letter; index: number }) {
  const p = usePalette();
  return (
    <Rise index={index}>
      <Pressable onPress={() => router.push(`/letter/${l.id}`)} accessibilityRole="button" accessibilityLabel={`Letter from ${l.from.name}`}>
        <Sketch fill={l.openedAt ? p.card : p.sand} seed={l.id} style={{ width: 210, marginRight: 14 }}>
          <View style={{ padding: 12, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Bob amount={l.openedAt ? 0 : 3} duration={1200 + index * 200}>
                <Text style={{ fontSize: 30 }}>{l.openedAt ? '📜' : carrierEmoji(l.carrier)}</Text>
              </Bob>
              <View style={{ flex: 1 }}>
                <T v="h2" numberOfLines={1}>
                  {l.from.name}
                </T>
                <T v="tiny" soft numberOfLines={1}>
                  {l.from.place.name}, {l.from.place.country}
                </T>
              </View>
            </View>
            {l.from.isAi && <AiBadge small />}
            <T v="small" soft numberOfLines={2}>
              {l.openedAt ? l.body : 'Sealed. Tap to open ✉️'}
            </T>
          </View>
        </Sketch>
      </Pressable>
    </Rise>
  );
}

export default function Sea() {
  const p = usePalette();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const me = useSea((s) => s.me)!;
  const sent = useSea((s) => s.sent);
  const ashore = useSea((s) => s.ashore);
  const threads = useSea((s) => s.threads);
  const [focus, setFocus] = useState<{ center: LngLat; zoom: number; key: number }>({ center: me.place.lngLat, zoom: 1.6, key: 0 });

  const flying = sent.filter((l) => l.arriveAt > Date.now() - 1000);
  const now = useNow(80, flying.length > 0);
  const inAir = sent.filter((l) => l.arriveAt > now);

  // Routes and flyers for letters in the air, plus the last few landings.
  const paths = useMemo(() => new Map(sent.slice(0, 12).map((l) => [l.id, route(me.place.lngLat, l.landed!.lngLat)])), [sent, me.place.lngLat]);
  const routes: MapRoute[] = sent.slice(0, 6).map((l) => {
    const t = Math.min(1, (now - l.sentAt) / (l.arriveAt - l.sentAt));
    return { id: l.id, coords: paths.get(l.id)!, progress: t, color: dark ? '#F3EBDD' : '#2B2420' };
  });
  const flyers: MapFlyer[] = inAir.map((l) => {
    const pts = paths.get(l.id)!;
    const t = (now - l.sentAt) / (l.arriveAt - l.sentAt);
    const a = pointOn(pts, t);
    const b = pointOn(pts, Math.min(1, t + 0.02));
    return { id: 'fly-' + l.id, lngLat: a, emoji: carrierEmoji(l.carrier), heading: heading(a, b) };
  });
  const markers: MapMarker[] = [
    { id: 'me', lngLat: me.place.lngLat, kind: 'me', seed: me.avatarSeed, label: 'you' },
    ...threads.slice(0, 20).map((t) => ({ id: 'pal-' + t.id, lngLat: t.pal.place.lngLat, kind: t.pal.isAi ? ('ai' as const) : ('person' as const), seed: t.pal.avatarSeed, label: t.pal.name })),
    ...sent
      .filter((l) => l.arriveAt <= now)
      .slice(0, 5)
      .map((l) => ({ id: 'land-' + l.id, lngLat: l.landed!.lngLat, kind: 'landed' as const, label: l.landed!.name })),
  ];

  const unopened = ashore.filter((l) => !l.openedAt).length;

  return (
    <View style={{ flex: 1, backgroundColor: p.sea }}>
      <WorldMap
        dark={dark}
        markers={markers}
        routes={routes}
        flyers={flyers}
        focus={focus}
        onMarkerPress={(id) => {
          if (id.startsWith('pal-')) router.push(`/thread/${id.slice(4)}`);
        }}
      />

      {/* Top: title and your pen pals, like stories */}
      <View style={{ position: 'absolute', top: insets.top + 8, left: 10, right: 10, gap: 8 }} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }} pointerEvents="box-none">
          <Sketch fill={p.card} seed="brand" radius={18}>
            <View style={{ paddingHorizontal: 14, paddingVertical: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 20 }}>📜</Text>
              <T v="h1" style={{ fontSize: 26, lineHeight: 32 }}>
                Sea Scroll
              </T>
            </View>
          </Sketch>
          <Pressable onPress={() => setFocus({ center: me.place.lngLat, zoom: 3.2, key: Date.now() })} accessibilityLabel="Show my home on the map">
            <Sketch fill={p.card} seed="home-btn" radius={14}>
              <View style={{ paddingHorizontal: 10, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text>🏠</Text>
                <T v="small" numberOfLines={1}>
                  {me.place.name}
                </T>
              </View>
            </Sketch>
          </Pressable>
        </View>
        {threads.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
            {threads.map((t) => (
              <Pressable key={t.id} onPress={() => router.push(`/thread/${t.id}`)} style={{ alignItems: 'center', width: 62 }} accessibilityLabel={`Pen pal ${t.pal.name}`}>
                <Avatar seed={t.pal.avatarSeed} size={50} ring={t.unread ? p.coral : t.pal.isAi ? p.lilac : p.sun} />
                <T v="tiny" numberOfLines={1}>
                  {t.pal.isAi ? '🤖 ' : ''}
                  {t.pal.name}
                </T>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Bottom sheet: letters in the air and letters that washed up */}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 92, maxHeight: height * 0.42 }} pointerEvents="box-none">
        {inAir.map((l) => (
          <View key={l.id} style={{ alignSelf: 'center', marginBottom: 8 }}>
            <Sketch fill={p.sea} seed={'air' + l.id} radius={14}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                <Text style={{ fontSize: 18 }}>{carrierEmoji(l.carrier)}</Text>
                <T v="small" color={p.onAccent}>
                  Your letter lands near {l.landed!.name} in {countdown(l.arriveAt - now)}
                </T>
              </View>
            </Sketch>
          </View>
        ))}
        <View style={{ paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }} pointerEvents="box-none">
          <Sketch fill={p.card} seed="ashore-title" radius={12}>
            <T v="h2" style={{ paddingHorizontal: 10, paddingVertical: 2 }}>
              {unopened ? `🐚 ${unopened} washed ashore` : '🐚 Washed ashore'}
            </T>
          </Sketch>
        </View>
        {ashore.length ? (
          <FlatList
            horizontal
            data={ashore}
            keyExtractor={(l) => l.id}
            renderItem={({ item, index }) => <AshoreCard l={item} index={index} />}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 8, paddingTop: 2 }}
          />
        ) : (
          <View style={{ paddingHorizontal: 14 }}>
            <Sketch fill={p.card} seed="empty-ashore">
              <View style={{ overflow: 'hidden', borderRadius: 14 }}>
                <View style={{ padding: 14, gap: 8, flexDirection: 'row', alignItems: 'center' }}>
                  <Bob>
                    <Text style={{ fontSize: 34 }}>🍾</Text>
                  </Bob>
                  <View style={{ flex: 1 }}>
                    <T v="h2">The sea is quiet…</T>
                    <T v="small" soft>
                      Letters from strangers wash up here. Send one out and see who answers.
                    </T>
                  </View>
                </View>
                <Waves height={14} />
              </View>
            </Sketch>
            <View style={{ alignItems: 'center', marginTop: 10 }}>
              <Button label="Write to a stranger" icon="✍️" small onPress={() => router.push('/write')} />
            </View>
          </View>
        )}
      </View>
    </View>
  );
}
