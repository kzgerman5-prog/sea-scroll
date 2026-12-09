import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { findLetter, useSea } from '@/state/store';
import { carrierEmoji } from '@/ui/carrier';
import { Button, IconButton, Sketch, T, tap } from '@/ui/doodle';
import { LetterPaper } from '@/ui/LetterPaper';
import { usePalette } from '@/ui/theme';

/** A letter that washed up: it arrives sealed, you tap the seal, and it unrolls. */
export default function OpenLetter() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const l = useSea((s) => findLetter(s, id));
  const open = useSea((s) => s.open);
  const toss = useSea((s) => s.toss);
  const report = useSea((s) => s.report);
  const block = useSea((s) => s.block);
  const [sealed, setSealed] = useState(!!l && !l.openedAt && !l.mine);
  const [reported, setReported] = useState(false);
  useEffect(() => {
    useSea.getState().clearJustLanded();
  }, []);

  const unroll = useSharedValue(sealed ? 0 : 1);
  const seal = useSharedValue(1);
  useEffect(() => {
    if (!sealed) unroll.value = withTiming(1, { duration: 1 });
  }, [sealed, unroll]);

  const breakSeal = () => {
    tap('success');
    seal.value = withTiming(0, { duration: 260 });
    unroll.value = withDelay(180, withSpring(1, { damping: 14, stiffness: 90 }));
    setSealed(false);
    if (l) open(l.id);
  };

  const paperAnim = useAnimatedStyle(() => ({
    opacity: unroll.value,
    transform: [{ scaleY: 0.2 + unroll.value * 0.8 }, { translateY: (1 - unroll.value) * -80 }, { rotate: `${(1 - unroll.value) * -4}deg` }],
  }));
  const sealAnim = useAnimatedStyle(() => ({ opacity: seal.value, transform: [{ scale: 0.6 + seal.value * 0.4 }, { rotate: `${(1 - seal.value) * 90}deg` }] }));

  if (!l) {
    return (
      <View style={{ flex: 1, backgroundColor: 'rgba(43,36,32,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Sketch seed="gone">
          <View style={{ padding: 20, gap: 12, alignItems: 'center' }}>
            <T v="h2">This letter drifted away.</T>
            <Button label="Back" onPress={() => router.back()} small />
          </View>
        </Sketch>
      </View>
    );
  }

  return (
    <Animated.View entering={FadeIn.duration(200)} style={{ flex: 1, backgroundColor: 'rgba(43,36,32,0.62)' }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: insets.bottom + 30, paddingHorizontal: 14, gap: 16, maxWidth: 640, width: '100%', alignSelf: 'center', flexGrow: 1 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <IconButton icon="✖️" label="Close" onPress={() => router.back()} size={40} />
        </View>

        {sealed ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, minHeight: 420 }}>
            <Text style={{ fontSize: 64 }}>{carrierEmoji(l.carrier)}</Text>
            <T v="h1" color="#FBF5E8" style={{ textAlign: 'center' }}>
              A letter from {l.from.place.name}
            </T>
            <Pressable onPress={breakSeal} accessibilityRole="button" accessibilityLabel="Break the seal and read">
              <Animated.View style={[{ alignItems: 'center', gap: 8 }, sealAnim]}>
                <Sketch fill={p.sand} seed={'env' + l.id} style={{ width: 240, height: 150 }}>
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: p.coral, borderWidth: 2.5, borderColor: p.line, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ fontSize: 28 }}>{l.stamp ?? '🌊'}</Text>
                    </View>
                  </View>
                </Sketch>
                <T v="h2" color="#FBF5E8">
                  Tap the seal to open
                </T>
              </Animated.View>
            </Pressable>
          </View>
        ) : (
          <>
            <Animated.View style={paperAnim}>
              <LetterPaper l={l} />
            </Animated.View>
            {!l.mine && (
              <Animated.View entering={FadeIn.delay(500)} style={{ gap: 12 }}>
                <Button label={`Write back to ${l.from.name}`} icon="✍️" onPress={() => router.replace(`/write?replyTo=${l.id}`)} />
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <Button
                    label="Back to the sea"
                    icon="🌊"
                    kind="sea"
                    small
                    style={{ flex: 1 }}
                    onPress={() => {
                      void toss(l.id).catch(() => undefined);
                      router.back();
                    }}
                  />
                  <Button
                    label={reported ? 'Reported' : 'Report'}
                    icon="🚩"
                    kind="ghost"
                    small
                    style={{ flex: 1 }}
                    disabled={reported}
                    onPress={() => {
                      setReported(true);
                      tap('warn');
                      void report(l.id, 'reported from the letter screen').catch(() => undefined);
                      setTimeout(() => router.back(), 700);
                    }}
                  />
                </View>
                {!l.from.isAi && (
                  <Pressable
                    onPress={() => {
                      void block(l.from.id).catch(() => undefined);
                      router.back();
                    }}
                    accessibilityRole="button"
                  >
                    <T v="small" color="#FBF5E8" style={{ textAlign: 'center', textDecorationLine: 'underline' }}>
                      Block {l.from.name} (you will never get letters from them again)
                    </T>
                  </Pressable>
                )}
                <T v="tiny" color="#FBF5E8" style={{ textAlign: 'center' }}>
                  “Back to the sea” lets it float on to someone else. Replying makes you pen pals.
                </T>
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>
    </Animated.View>
  );
}
