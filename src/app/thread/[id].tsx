import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fmtKm, km } from '@/lib/geo';
import { useSea } from '@/state/store';
import { AiBadge, Avatar, Button, IconButton, Rise, Sketch, T, Waves } from '@/ui/doodle';
import { LetterPaper } from '@/ui/LetterPaper';
import { usePalette } from '@/ui/theme';

/** A pen pal conversation: letters stacked like a pile of mail, yours on the right. */
export default function ThreadScreen() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useSea((s) => s.threads.find((x) => x.id === id));
  const me = useSea((s) => s.me)!;
  const readThread = useSea((s) => s.readThread);

  useEffect(() => {
    if (t?.unread) readThread(t.id);
  }, [t?.unread, t?.id, readThread]);

  if (!t) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: p.paper }}>
        <T v="h2">This conversation is gone.</T>
        <Button label="Back" small onPress={() => router.back()} />
      </View>
    );
  }
  const lastFromPal = [...t.letters].reverse().find((l) => !l.mine);
  const letters = [...t.letters].sort((a, b) => a.sentAt - b.sentAt);

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 12, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: p.paper }}>
        <IconButton icon="⬅️" label="Back" onPress={() => router.back()} size={40} />
        <Avatar seed={t.pal.avatarSeed} size={44} ring={t.pal.isAi ? p.lilac : p.sun} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <T v="h2" numberOfLines={1}>
              {t.pal.name}
            </T>
            {t.pal.isAi && <AiBadge small />}
          </View>
          <T v="tiny" soft numberOfLines={1}>
            {t.pal.place.name}, {t.pal.place.country} · {fmtKm(km(me.place.lngLat, t.pal.place.lngLat))} away{t.pal.isAi ? '' : ' · 🔒 end-to-end'}
          </T>
        </View>
      </View>
      <Waves height={12} />
      <FlatList
        data={letters}
        keyExtractor={(l) => l.id}
        contentContainerStyle={{ padding: 14, gap: 18, paddingBottom: insets.bottom + 110, maxWidth: 680, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={
          t.pal.isAi ? (
            <Sketch fill={p.lilac} seed="ai-note" shadow={false} dashed>
              <View style={{ padding: 10, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Text style={{ fontSize: 20 }}>🤖</Text>
                <T v="small" color="#2B2420" style={{ flex: 1 }}>
                  {t.pal.name} is an AI pen pal. Their letters are written by AI, and they keep the sea lively while more people join. They read what you write so they can answer, so these letters are not end-to-end encrypted.
                </T>
              </View>
            </Sketch>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <Rise index={index} style={{ alignSelf: item.mine ? 'flex-end' : 'flex-start', width: '88%', transform: [{ rotate: `${item.mine ? 0.8 : -0.8}deg` }] }}>
            <LetterPaper l={item} compact tint={item.mine ? p.sand : p.card} />
          </Rise>
        )}
      />
      {lastFromPal && (
        <View style={{ position: 'absolute', left: 14, right: 14, bottom: insets.bottom + 14, alignItems: 'center' }}>
          <Button label={`Write to ${t.pal.name}`} icon="✍️" onPress={() => router.push(`/write?replyTo=${lastFromPal.id}`)} style={{ width: '100%', maxWidth: 520 }} />
        </View>
      )}
    </View>
  );
}
