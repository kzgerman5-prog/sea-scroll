import { useEffect } from 'react';
import { Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { Bob, Waves } from './doodle';
import { usePalette } from './theme';

/** A pigeon that crosses the scene again and again, flapping. */
function Flyer({ top, duration, delay, size = 30, emoji = '🕊️', width }: { top: number; duration: number; delay: number; size?: number; emoji?: string; width: number }) {
  const x = useSharedValue(-60);
  const flap = useSharedValue(0);
  useEffect(() => {
    x.value = withDelay(delay, withRepeat(withTiming(width + 60, { duration, easing: Easing.linear }), -1, false));
    flap.value = withRepeat(withSequence(withTiming(1, { duration: 260 }), withTiming(0, { duration: 260 })), -1, false);
  }, [x, flap, duration, delay, width]);
  const anim = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: -flap.value * 5 + Math.sin(x.value / 40) * 6 }, { scaleY: 1 - flap.value * 0.12 }],
  }));
  return (
    <Animated.View style={[{ position: 'absolute', top, left: 0 }, anim]}>
      <Text style={{ fontSize: size }}>{emoji}</Text>
    </Animated.View>
  );
}

/** A drifting cloud. */
function Cloud({ top, duration, delay, scale, width }: { top: number; duration: number; delay: number; scale: number; width: number }) {
  const p = usePalette();
  const x = useSharedValue(width * Math.random());
  useEffect(() => {
    x.value = withDelay(delay, withRepeat(withSequence(withTiming(width + 80, { duration, easing: Easing.linear }), withTiming(-120, { duration: 0 })), -1, false));
  }, [x, duration, delay, width]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { scale }] }));
  return (
    <Animated.View style={[{ position: 'absolute', top, left: 0 }, anim]}>
      <Svg width={90} height={40}>
        <Path d="M12 32 Q2 32 6 22 Q4 12 18 14 Q24 2 40 8 Q54 0 62 12 Q80 10 80 24 Q88 34 74 34 Z" fill={p.card} stroke={p.line} strokeWidth={2} strokeLinejoin="round" />
      </Svg>
    </Animated.View>
  );
}

/** The welcome picture: sun, clouds, pigeons, and a bottle bobbing on rolling waves. */
export function SeaScene({ width, height = 260 }: { width: number; height?: number }) {
  const p = usePalette();
  const spin = useSharedValue(0);
  useEffect(() => {
    spin.value = withRepeat(withTiming(360, { duration: 24000, easing: Easing.linear }), -1, false);
  }, [spin]);
  const sun = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));
  return (
    <View style={{ width, height, overflow: 'hidden' }}>
      <Animated.View style={[{ position: 'absolute', right: 26, top: 14 }, sun]}>
        <Svg width={64} height={64}>
          {Array.from({ length: 10 }).map((_, i) => {
            const a = (i / 10) * Math.PI * 2;
            return <Path key={i} d={`M${32 + Math.cos(a) * 20} ${32 + Math.sin(a) * 20} L${32 + Math.cos(a) * 29} ${32 + Math.sin(a) * 29}`} stroke={p.line} strokeWidth={2.2} strokeLinecap="round" />;
          })}
          <Circle cx={32} cy={32} r={15} fill={p.sun} stroke={p.line} strokeWidth={2.2} />
        </Svg>
      </Animated.View>
      <Cloud top={30} duration={38000} delay={0} scale={1} width={width} />
      <Cloud top={78} duration={52000} delay={4000} scale={0.7} width={width} />
      <Flyer top={60} duration={9000} delay={0} width={width} />
      <Flyer top={110} duration={13000} delay={3500} size={22} width={width} />
      <Flyer top={40} duration={17000} delay={7000} size={18} emoji="✉️" width={width} />
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0 }}>
        <View style={{ position: 'absolute', bottom: 34, left: width * 0.42 }}>
          <Bob amount={6} duration={1300}>
            <Text style={{ fontSize: 44, transform: [{ rotate: '-24deg' }] }}>🍾</Text>
          </Bob>
        </View>
        <Waves height={30} speed={4200} />
        <View style={{ height: 30, backgroundColor: p.sea, marginTop: -2 }}>
          <Waves height={20} speed={6500} color={p.seaDeep} />
        </View>
      </View>
    </View>
  );
}
