import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';

import type { Carrier } from '@/state/types';

import { carrierEmoji } from './carrier';
import { T, Waves } from './doodle';
import { usePalette } from './theme';

/** Full-screen send moment: the letter is folded, then flies (or floats) away. Calls onDone when finished. */
export function LaunchOverlay({ carrier, dest, onDone }: { carrier: Carrier; dest: string; onDone: () => void }) {
  const p = usePalette();
  const fold = useSharedValue(0);
  const fly = useSharedValue(0);
  useEffect(() => {
    fold.value = withTiming(1, { duration: 500, easing: Easing.inOut(Easing.cubic) });
    fly.value = withDelay(520, withTiming(1, { duration: 1500, easing: Easing.in(Easing.cubic) }));
    const t = setTimeout(onDone, 2300);
    return () => clearTimeout(t);
  }, [fold, fly, onDone]);

  const paper = useAnimatedStyle(() => ({
    opacity: 1 - fold.value,
    transform: [{ scaleY: 1 - fold.value * 0.85 }, { rotate: `${fold.value * -8}deg` }],
  }));
  const bottle = carrier === 'bottle';
  const flyer = useAnimatedStyle(() => ({
    opacity: fold.value,
    transform: bottle
      ? [
          { translateX: fly.value * 260 },
          { translateY: Math.sin(fly.value * Math.PI * 4) * 14 + fly.value * 40 },
          { rotate: `${Math.sin(fly.value * Math.PI * 3) * 18}deg` },
          { scale: 1 - fly.value * 0.5 },
        ]
      : [{ translateX: fly.value * 280 }, { translateY: -fly.value * 340 }, { rotate: `${-fly.value * 20}deg` }, { scale: 1.2 - fly.value * 0.8 }],
  }));

  return (
    <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut} style={[StyleSheet.absoluteFill, { backgroundColor: p.paper, zIndex: 50, alignItems: 'center', justifyContent: 'center' }]}>
      <View style={{ height: 220, width: 260, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={[{ position: 'absolute' }, paper]}>
          <Text style={{ fontSize: 96 }}>📜</Text>
        </Animated.View>
        <Animated.View style={[{ position: 'absolute' }, flyer]}>
          <Text style={{ fontSize: 80 }}>{carrierEmoji(carrier)}</Text>
        </Animated.View>
      </View>
      <Animated.View entering={FadeIn.delay(400)}>
        <T v="h1" style={{ textAlign: 'center' }}>
          Off it goes!
        </T>
        <T v="h2" soft style={{ textAlign: 'center' }}>
          Heading for {dest}…
        </T>
      </Animated.View>
      {bottle && (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0 }}>
          <Waves height={40} />
        </View>
      )}
    </Animated.View>
  );
}
