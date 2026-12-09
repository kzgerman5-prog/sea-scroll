import { Image } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { ago } from '@/lib/useNow';
import type { Letter } from '@/state/types';

import { carrierEmoji } from './carrier';
import { AiBadge, Avatar, Doodle, Sketch, T } from './doodle';
import { usePalette } from './theme';

/** One letter on paper: who, where from, the words, the photos, the stamp. */
export function LetterPaper({ l, compact, tint }: { l: Letter; compact?: boolean; tint?: string }) {
  const p = usePalette();
  const { width, height } = useWindowDimensions();
  const [full, setFull] = useState<string | null>(null);
  const handwritten = l.handwritten && l.photos.length > 0;
  const photoW = Math.min(width - 80, 520);
  return (
    <Sketch fill={tint ?? p.card} seed={l.id}>
      <View style={{ padding: compact ? 14 : 18, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar seed={l.from.avatarSeed} size={compact ? 34 : 44} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <T v="h2">{l.mine ? 'You' : l.from.name}</T>
              {l.from.isAi && !l.mine && <AiBadge small />}
            </View>
            <T v="tiny" soft>
              {carrierEmoji(l.carrier)} from {l.from.place.name}, {l.from.place.country} · {ago(l.sentAt)}
              {l.encrypted ? ' · 🔒 end-to-end' : ''}
            </T>
          </View>
          {l.stamp ? (
            <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: p.line, padding: 2, transform: [{ rotate: '6deg' }] }}>
              <Text style={{ fontSize: compact ? 20 : 26 }}>{l.stamp}</Text>
            </View>
          ) : null}
        </View>
        <Doodle width={120} color={p.inkSoft} />
        {handwritten && (
          <Pressable onPress={() => setFull(l.photos[0].uri)} accessibilityLabel="Open the handwritten letter">
            <Image
              source={{ uri: l.photos[0].uri }}
              style={{ width: photoW, maxWidth: '100%', aspectRatio: l.photos[0].width / l.photos[0].height || 0.75, borderRadius: 8, alignSelf: 'center', transform: [{ rotate: '-0.6deg' }] }}
              contentFit="cover"
            />
          </Pressable>
        )}
        {l.body ? <T style={{ fontSize: compact ? 17 : 19, lineHeight: compact ? 25 : 28 }}>{l.body}</T> : null}
        {(handwritten ? l.photos.slice(1) : l.photos).length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(handwritten ? l.photos.slice(1) : l.photos).map((ph, i) => (
              <Pressable key={ph.uri} onPress={() => setFull(ph.uri)} accessibilityLabel={`Open photo ${i + 1}`}>
                <View style={{ backgroundColor: '#fff', padding: 5, paddingBottom: 14, borderWidth: 1.5, borderColor: p.line, transform: [{ rotate: `${i % 2 ? 3 : -3}deg` }] }}>
                  <Image source={{ uri: ph.uri }} style={{ width: 110, height: 110 }} contentFit="cover" />
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <Modal visible={!!full} transparent animationType="fade" onRequestClose={() => setFull(null)}>
        <Pressable onPress={() => setFull(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.85)', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Close photo">
          {full && <Image source={{ uri: full }} style={{ width: width - 24, height: height - 120 }} contentFit="contain" />}
        </Pressable>
      </Modal>
    </Sketch>
  );
}
