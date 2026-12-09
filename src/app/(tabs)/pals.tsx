import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ago } from '@/lib/useNow';
import { useSea } from '@/state/store';
import { AiBadge, Avatar, Bob, Button, Rise, Sketch, T, Waves } from '@/ui/doodle';
import { fonts, usePalette } from '@/ui/theme';

export default function Pals() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const all = useSea((s) => s.threads);
  const threads = useMemo(() => [...all].sort((a, b) => b.lastAt - a.lastAt), [all]);
  const [q, setQ] = useState('');
  const shown = threads.filter((t) => !q.trim() || `${t.pal.name} ${t.pal.place.name} ${t.pal.place.country}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <View style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, gap: 10 }}>
        <T v="title">Pen pals</T>
        {threads.length > 0 && (
          <Sketch seed="pal-search" radius={14} shadow={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
              <Text>🔎</Text>
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search pen pals or places"
                placeholderTextColor={p.inkSoft}
                style={{ flex: 1, fontFamily: fonts.hand, fontSize: 18, color: p.ink, paddingVertical: 8 }}
                accessibilityLabel="Search pen pals"
              />
            </View>
          </Sketch>
        )}
      </View>
      <FlatList
        data={shown}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 120, maxWidth: 680, width: '100%', alignSelf: 'center' }}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', gap: 14, marginTop: 30 }}>
            <Bob amount={6}>
              <Text style={{ fontSize: 64 }}>💌</Text>
            </Bob>
            <T v="h2" style={{ textAlign: 'center' }}>
              No pen pals yet
            </T>
            <T soft style={{ textAlign: 'center', maxWidth: 320 }}>
              Write back to a letter that washes up, or send one out. When someone answers, they show up here.
            </T>
            <Button label="Write a letter" icon="✍️" onPress={() => router.push('/write')} />
            <View style={{ width: '100%', marginTop: 10 }}>
              <Waves height={22} />
            </View>
          </View>
        }
        renderItem={({ item: t, index }) => {
          const last = t.letters[t.letters.length - 1];
          return (
            <Rise index={index}>
              <Pressable onPress={() => router.push(`/thread/${t.id}`)} accessibilityRole="button" accessibilityLabel={`Open letters with ${t.pal.name}`}>
                <Sketch seed={t.id} fill={t.unread ? p.sand : p.card}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
                    <Avatar seed={t.pal.avatarSeed} size={52} ring={t.unread ? p.coral : undefined} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <T v="h2" numberOfLines={1} style={{ flexShrink: 1 }}>
                          {t.pal.name}
                        </T>
                        {t.pal.isAi && <AiBadge small />}
                      </View>
                      <T v="small" soft numberOfLines={1}>
                        📍 {t.pal.place.name}, {t.pal.place.country}
                      </T>
                      <T v="small" numberOfLines={1}>
                        {last.mine ? 'You: ' : ''}
                        {last.handwritten ? '✍️ handwritten letter' : last.body || '📷 photo'}
                      </T>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <T v="tiny" soft>
                        {ago(t.lastAt)}
                      </T>
                      {t.unread ? (
                        <View style={{ backgroundColor: p.coral, borderRadius: 10, minWidth: 20, paddingHorizontal: 5, borderWidth: 1.5, borderColor: p.line, alignItems: 'center' }}>
                          <T v="tiny" color="#fff">
                            {t.unread}
                          </T>
                        </View>
                      ) : (
                        <Text style={{ fontSize: 12 }}>{t.pal.isAi ? '🤖' : '🔒'}</Text>
                      )}
                    </View>
                  </View>
                </Sketch>
              </Pressable>
            </Rise>
          );
        }}
      />
    </View>
  );
}
