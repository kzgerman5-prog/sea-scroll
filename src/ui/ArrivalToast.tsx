import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { Easing, FadeOutUp, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Letter } from '@/state/types';

import { AiBadge, Avatar, Bob, Sketch, T, tap } from './doodle';
import { usePalette } from './theme';

/** Drops in from the top when a letter washes up: who, from where, and a tap to open it. */
export function ArrivalToast({ letter, onOpen, onClose }: { letter: Letter; onOpen: () => void; onClose: () => void }) {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(-160);
  const wiggle = useSharedValue(0);

  useEffect(() => {
    tap('success');
    y.value = withSpring(0, { damping: 12, stiffness: 140 });
    wiggle.value = withSequence(
      withTiming(1, { duration: 120 }),
      withTiming(-1, { duration: 120 }),
      withTiming(0.6, { duration: 120 }),
      withTiming(0, { duration: 160, easing: Easing.out(Easing.quad) }),
    );
    const t = setTimeout(onClose, 7000);
    return () => clearTimeout(t);
  }, [letter.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: `${wiggle.value * 2.5}deg` }] }));
  const how = letter.threadId ? 'wrote back' : letter.carrier === 'bottle' ? 'washed up' : 'flew in';

  return (
    <Animated.View
      exiting={FadeOutUp}
      style={[{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, zIndex: 100, alignItems: 'center' }, anim]}
    >
      <Pressable onPress={onOpen} style={{ width: '100%', maxWidth: 520 }} accessibilityRole="button" accessibilityLabel="Open the new letter">
        <Sketch fill={p.sea} seed={letter.id}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
            <Bob amount={3}>
              <Text style={{ fontSize: 34 }}>{letter.carrier === 'bottle' ? '🍾' : letter.carrier === 'paper-plane' ? '✈️' : '🕊️'}</Text>
            </Bob>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Avatar seed={letter.from.avatarSeed} size={22} />
                <T v="h2" color={p.onAccent} numberOfLines={1} style={{ flexShrink: 1 }}>
                  {letter.from.name} {how}!
                </T>
                {letter.from.isAi && <AiBadge small />}
              </View>
              <T v="small" color={p.onAccent}>
                From {letter.from.place.name}, {letter.from.place.country} · tap to open
              </T>
            </View>
          </View>
        </Sketch>
      </Pressable>
    </Animated.View>
  );
}
