import { ScrollView, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { km } from '@/lib/geo';
import WorldMap from '@/map/WorldMap';
import { useSea } from '@/state/store';
import { Rise, Sketch, T } from '@/ui/doodle';
import { seedOf } from '@/ui/sketch';
import { usePalette } from '@/ui/theme';

const STAMP_ART = ['🌸', '🐙', '🍕', '🌙', '⭐', '🐢', '🍉', '🎧', '🌋', '🦋', '🦜', '🏔️', '🌵', '🐳', '🍜', '🎏'];

/** Your collection: a stamp for every country a letter has reached you from, and how far your words travelled. */
export default function Stamps() {
  const p = usePalette();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const me = useSea((s) => s.me)!;
  const stamps = useSea((s) => s.stamps);
  const sent = useSea((s) => s.sent);
  const threads = useSea((s) => s.threads);
  const ashore = useSea((s) => s.ashore);

  const received = threads.flatMap((t) => t.letters.filter((l) => !l.mine));
  const origins = new Map<string, { lngLat: [number, number]; name: string }>();
  for (const l of received) origins.set(l.from.place.country, { lngLat: l.from.place.lngLat, name: l.from.place.country });
  const countries = Array.from(new Set([...stamps, ...origins.keys()]));
  const travelled = sent.reduce((n, l) => n + km(me.place.lngLat, l.landed!.lngLat), 0);

  const stats = [
    { icon: '✉️', n: sent.length, label: 'sent' },
    { icon: '🐚', n: received.length + ashore.length, label: 'received' },
    { icon: '🧭', n: Math.round(travelled), label: 'km travelled' },
    { icon: '🌍', n: countries.length, label: 'countries' },
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.paper }} contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 16, gap: 16, paddingBottom: insets.bottom + 120, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
      <T v="title">Stamps</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {stats.map((s, i) => (
          <Rise key={s.label} index={i} style={{ flexGrow: 1, flexBasis: '44%' }}>
            <Sketch seed={s.label} fill={[p.sun, p.sea, p.leaf, p.lilac][i]}>
              <View style={{ padding: 12 }}>
                <Text style={{ fontSize: 22 }}>{s.icon}</Text>
                <T v="h1" color={p.onAccent}>
                  {s.n.toLocaleString()}
                </T>
                <T v="small" color={p.onAccent}>
                  {s.label}
                </T>
              </View>
            </Sketch>
          </Rise>
        ))}
      </View>

      <Sketch seed="stamp-map" fill={p.sea} style={{ height: 260 }}>
        <View style={{ flex: 1, margin: 4, borderRadius: 12, overflow: 'hidden' }}>
          <WorldMap
            dark={dark}
            focus={{ center: [10, 20], zoom: 0.6, key: 'stamps' }}
            markers={[
              { id: 'me', lngLat: me.place.lngLat, kind: 'me', seed: me.avatarSeed },
              ...Array.from(origins.entries()).map(([c, o]) => ({ id: c, lngLat: o.lngLat, kind: 'landed' as const, label: c })),
            ]}
          />
        </View>
      </Sketch>

      <T v="h2">
        {countries.length} of 195 countries {countries.length ? '🎉' : ''}
      </T>
      {countries.length === 0 ? (
        <Sketch seed="no-stamps" dashed shadow={false}>
          <T soft style={{ padding: 14 }}>
            Every country a letter reaches you from adds a stamp here. Your first one is probably already on its way.
          </T>
        </Sketch>
      ) : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {countries.map((c, i) => (
            <Rise key={c} index={i}>
              <View style={{ transform: [{ rotate: `${((seedOf(c) % 7) - 3) * 1.4}deg` }] }}>
                <Sketch seed={'st' + c} fill={p.card} radius={6} dashed>
                  <View style={{ width: 92, padding: 8, alignItems: 'center', gap: 2 }}>
                    <Text style={{ fontSize: 34 }}>{STAMP_ART[seedOf(c) % STAMP_ART.length]}</Text>
                    <T v="tiny" numberOfLines={2} style={{ textAlign: 'center' }}>
                      {c}
                    </T>
                  </View>
                </Sketch>
              </View>
            </Rise>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
