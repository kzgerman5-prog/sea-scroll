import * as Haptics from 'expo-haptics';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { seedOf, seeded, sketchCircle, sketchRect, wavePath } from './sketch';
import { fonts, usePalette } from './theme';

/** A light tap on the phone for presses that matter. Does nothing on the web. */
export function tap(kind: 'light' | 'success' | 'warn' = 'light') {
  if (Platform.OS === 'web') return;
  if (kind === 'success') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  else if (kind === 'warn') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

// ---------- Text ----------

type Variant = 'title' | 'h1' | 'h2' | 'body' | 'small' | 'tiny';
const sizes: Record<Variant, TextStyle> = {
  title: { fontFamily: fonts.title, fontSize: 40, lineHeight: 46 },
  h1: { fontFamily: fonts.title, fontSize: 30, lineHeight: 36 },
  h2: { fontFamily: fonts.hand, fontSize: 22, lineHeight: 28 },
  body: { fontFamily: fonts.hand, fontSize: 18, lineHeight: 25 },
  small: { fontFamily: fonts.hand, fontSize: 15, lineHeight: 20 },
  tiny: { fontFamily: fonts.hand, fontSize: 12, lineHeight: 15 },
};

export function T({
  v = 'body',
  soft,
  color,
  style,
  ...rest
}: TextProps & { v?: Variant; soft?: boolean; color?: string }) {
  const p = usePalette();
  return <Text {...rest} style={[sizes[v], { color: color ?? (soft ? p.inkSoft : p.ink) }, style]} />;
}

// ---------- Sketched box (card, button, input frame) ----------

/**
 * Draws a hand-drawn outline and fill behind its children, sized to fit.
 * `shadow` adds the offset ink shadow that makes cards look stuck on paper.
 */
export const Sketch = memo(function Sketch({
  children,
  fill,
  stroke,
  seed,
  radius = 16,
  shadow = true,
  strokeWidth = 2.2,
  style,
  dashed,
}: {
  children?: ReactNode;
  fill?: string;
  stroke?: string;
  seed?: number | string;
  radius?: number;
  shadow?: boolean;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
  dashed?: boolean;
}) {
  const p = usePalette();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const s = typeof seed === 'string' ? seedOf(seed) : (seed ?? 42);
  const shape = useMemo(
    () => (size.w > 0 ? sketchRect(size.w, size.h, s, radius) : null),
    [size.w, size.h, s, radius],
  );
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 0.5 || Math.abs(height - size.h) > 0.5) setSize({ w: width, h: height });
  };
  return (
    <View onLayout={onLayout} style={[{ position: 'relative' }, style]}>
      {shape && (
        <Svg
          width={size.w + 6}
          height={size.h + 6}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          {shadow && <Path d={shape.fill} fill={p.shadow} transform="translate(4 5)" opacity={0.92} />}
          <Path d={shape.fill} fill={fill ?? p.card} />
          {shape.outline.map((d, i) => (
            <Path
              key={i}
              d={d}
              fill="none"
              stroke={stroke ?? p.line}
              strokeWidth={i === 0 ? strokeWidth : strokeWidth * 0.55}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={dashed ? '7 6' : undefined}
              opacity={i === 0 ? 1 : 0.6}
            />
          ))}
        </Svg>
      )}
      {children}
    </View>
  );
});

export function Card({
  children,
  style,
  seed,
  fill,
  dashed,
  shadow = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  seed?: number | string;
  fill?: string;
  dashed?: boolean;
  shadow?: boolean;
}) {
  return (
    <Sketch seed={seed} fill={fill} dashed={dashed} shadow={shadow}>
      <View style={[{ padding: 16, gap: 8 }, style]}>{children}</View>
    </Sketch>
  );
}

// ---------- Button with a springy press ----------

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  style,
  small,
  seed,
}: {
  label: string;
  onPress?: () => void;
  kind?: 'primary' | 'ghost' | 'sea' | 'danger' | 'ai';
  icon?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  seed?: number | string;
}) {
  const p = usePalette();
  const press = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({
    transform: [
      { translateX: press.value * 3 },
      { translateY: press.value * 3 },
      { rotate: `${press.value * -1}deg` },
    ],
  }));
  const fill = {
    primary: p.sun,
    ghost: p.card,
    sea: p.sea,
    danger: p.coral,
    ai: p.lilac,
  }[kind];
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPressIn={() => {
        press.value = withTiming(1, { duration: 70 });
      }}
      onPressOut={() => {
        press.value = withSpring(0, { damping: 9, stiffness: 260 });
      }}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={[{ opacity: disabled ? 0.5 : 1 }, style]}
    >
      <Animated.View style={anim}>
        <Sketch fill={fill} seed={seed ?? label} radius={small ? 12 : 16} shadow={!disabled}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingVertical: small ? 6 : 11,
              paddingHorizontal: small ? 12 : 18,
            }}
          >
            {icon ? <Text style={{ fontSize: small ? 16 : 20 }}>{icon}</Text> : null}
            <T v={small ? 'small' : 'h2'} color={kind === 'ghost' ? p.ink : p.onAccent}>
              {label}
            </T>
          </View>
        </Sketch>
      </Animated.View>
    </Pressable>
  );
}

/** A small round icon button (close, back, settings). */
export function IconButton({ icon, onPress, label, size = 44 }: { icon: string; onPress: () => void; label: string; size?: number }) {
  const p = usePalette();
  const shape = useMemo(() => sketchCircle(size, seedOf(label)), [size, label]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => ({ width: size, height: size, transform: [{ scale: pressed ? 0.92 : 1 }] })}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Path d={shape.fill} fill={p.card} />
        {shape.outline.map((d, i) => (
          <Path key={i} d={d} fill="none" stroke={p.line} strokeWidth={i ? 1.2 : 2} />
        ))}
      </Svg>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: size * 0.45 }}>{icon}</Text>
      </View>
    </Pressable>
  );
}

// ---------- Avatar: a little doodle face made from a seed ----------

const FACE_COLORS = ['#F2B33D', '#8EC5D6', '#E86A5C', '#7DB36B', '#B9A6E3', '#F3C9A8', '#F6D365'];

export const Avatar = memo(function Avatar({ seed, size = 48, ring }: { seed: string; size?: number; ring?: string }) {
  const p = usePalette();
  const rnd = seeded(seedOf(seed));
  const color = FACE_COLORS[Math.floor(rnd() * FACE_COLORS.length)];
  const eyeY = size * (0.4 + rnd() * 0.06);
  const eyeDx = size * (0.13 + rnd() * 0.05);
  const smile = rnd();
  const hair = Math.floor(rnd() * 4);
  const shape = sketchCircle(size, seedOf(seed) + 3);
  const c = size / 2;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        {ring && <Circle cx={c} cy={c} r={c - 0.5} fill="none" stroke={ring} strokeWidth={3} />}
        <Path d={shape.fill} fill={color} />
        {shape.outline.map((d, i) => (
          <Path key={i} d={d} fill="none" stroke={p.line} strokeWidth={i ? 1 : 1.8} />
        ))}
        {hair === 1 && <Path d={`M${c - c * 0.6} ${c * 0.55} Q${c} ${c * 0.05} ${c + c * 0.6} ${c * 0.55}`} stroke={p.line} strokeWidth={2} fill="none" />}
        {hair === 2 && <Path d={`M${c - 6} ${c * 0.35} l4 -8 l4 8 l4 -8 l4 8`} stroke={p.line} strokeWidth={1.6} fill="none" />}
        {hair === 3 && <Circle cx={c} cy={size * 0.12} r={size * 0.07} fill={p.line} />}
        <Circle cx={c - eyeDx} cy={eyeY} r={size * 0.045} fill={p.line} />
        <Circle cx={c + eyeDx} cy={eyeY} r={size * 0.045} fill={p.line} />
        <Path
          d={
            smile > 0.3
              ? `M${c - size * 0.16} ${size * 0.62} Q${c} ${size * (0.74 + smile * 0.06)} ${c + size * 0.16} ${size * 0.62}`
              : `M${c - size * 0.1} ${size * 0.66} L${c + size * 0.1} ${size * 0.66}`
          }
          stroke={p.line}
          strokeWidth={1.8}
          strokeLinecap="round"
          fill="none"
        />
        <Circle cx={c - eyeDx - 4} cy={eyeY + size * 0.14} r={size * 0.05} fill="#E86A5C" opacity={0.35} />
        <Circle cx={c + eyeDx + 4} cy={eyeY + size * 0.14} r={size * 0.05} fill="#E86A5C" opacity={0.35} />
      </Svg>
    </View>
  );
});

// ---------- Badges and chips ----------

/** The label every AI pen pal carries. Never hidden. */
export function AiBadge({ small }: { small?: boolean }) {
  const p = usePalette();
  return (
    <View
      accessibilityLabel="AI pen pal"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: p.lilac,
        borderColor: p.line,
        borderWidth: 1.5,
        borderRadius: 10,
        paddingHorizontal: small ? 5 : 8,
        paddingVertical: small ? 0 : 2,
        alignSelf: 'flex-start',
        transform: [{ rotate: '-2deg' }],
      }}
    >
      <Text style={{ fontSize: small ? 10 : 12 }}>🤖</Text>
      <T v="tiny" color="#2B2420">
        AI pen pal
      </T>
    </View>
  );
}

export function Chip({ label, on, onPress, icon }: { label: string; on?: boolean; onPress?: () => void; icon?: string }) {
  const p = usePalette();
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on }}
    >
      <Sketch fill={on ? p.sea : p.card} seed={label + (on ? 1 : 0)} radius={12} shadow={on}>
        <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 6, alignItems: 'center' }}>
          {icon ? <Text style={{ fontSize: 15 }}>{icon}</Text> : null}
          <T v="small" color={on ? p.onAccent : p.ink}>
            {label}
          </T>
        </View>
      </Sketch>
    </Pressable>
  );
}

// ---------- Moving things ----------

/** A strip of sea that keeps rolling. Used under headers and on empty pages. */
export function Waves({ height = 18, color, speed = 5000 }: { height?: number; color?: string; speed?: number }) {
  const p = usePalette();
  const x = useSharedValue(0);
  const waveLen = 40;
  useEffect(() => {
    x.value = withRepeat(withTiming(-waveLen, { duration: speed, easing: Easing.linear }), -1, false);
  }, [x, speed]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const [w, setW] = useState(0);
  const d = wavePath(w + waveLen * 2, height, waveLen, height * 0.28);
  return (
    <View style={{ height, overflow: 'hidden' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Animated.View style={[{ width: w + waveLen * 2 }, anim]}>
          <Svg width={w + waveLen * 2} height={height}>
            <Path d={`${d} V${height} H0 Z`} fill={color ?? p.sea} />
            <Path d={d} fill="none" stroke={p.line} strokeWidth={1.8} />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/** Gently bobs its child up and down, like something floating. */
export function Bob({ children, amount = 5, duration = 1600, delay = 0 }: { children: ReactNode; amount?: number; duration?: number; delay?: number }) {
  const y = useSharedValue(0);
  useEffect(() => {
    const t = setTimeout(() => {
      y.value = withRepeat(
        withSequence(
          withTiming(-amount, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(amount * 0.4, { duration, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
    }, delay);
    return () => clearTimeout(t);
  }, [y, amount, duration, delay]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { rotate: `${y.value * 0.8}deg` }] }));
  return <Animated.View style={anim}>{children}</Animated.View>;
}

/** Content that rises in when it first appears. `index` staggers items in a list. */
export function Rise({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withTiming(1, { duration: 420 + Math.min(index, 8) * 60, easing: Easing.out(Easing.back(1.4)) });
  }, [v, index]);
  const anim = useAnimatedStyle(() => ({
    opacity: v.value,
    transform: [{ translateY: (1 - v.value) * 18 }, { rotate: `${(1 - v.value) * -1.5}deg` }],
  }));
  return <Animated.View style={[anim, style]}>{children}</Animated.View>;
}

/** A dashed divider that looks drawn with a pen. */
export function Doodle({ width = 120, color }: { width?: number; color?: string }) {
  const p = usePalette();
  return (
    <Svg width={width} height={10}>
      <Path d={`M2 5 Q${width / 4} 0 ${width / 2} 5 T${width - 2} 5`} stroke={color ?? p.line} strokeWidth={2} fill="none" strokeLinecap="round" />
    </Svg>
  );
}
