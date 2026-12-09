import { Redirect, router } from 'expo-router';
import { TabList, TabSlot, Tabs, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import React, { forwardRef, useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { useSea } from '@/state/store';
import { Sketch, T, tap } from '@/ui/doodle';
import { seedOf, sketchCircle } from '@/ui/sketch';
import { usePalette } from '@/ui/theme';

type TabProps = TabTriggerSlotProps & { icon: string; label: string; badge?: number };

const TabButton = forwardRef<React.ComponentRef<typeof Pressable>, TabProps>(function TabButton({ icon, label, badge, isFocused, onPress, ...rest }, ref) {
  const p = usePalette();
  const hop = useSharedValue(0);
  useEffect(() => {
    if (isFocused) hop.value = withSequence(withTiming(-7, { duration: 140 }), withSpring(0, { damping: 6, stiffness: 220 }));
  }, [isFocused, hop]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }, { rotate: `${hop.value * 1.2}deg` }] }));
  return (
    <Pressable
      ref={ref}
      {...rest}
      onPress={(e) => {
        tap();
        onPress?.(e);
      }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }}
      style={{ flex: 1, alignItems: 'center', paddingVertical: 4 }}
    >
      <Animated.View style={[{ alignItems: 'center' }, anim]}>
        <View style={{ paddingHorizontal: 14, paddingVertical: 2, borderRadius: 14, backgroundColor: isFocused ? p.sea : 'transparent', borderWidth: isFocused ? 2 : 0, borderColor: p.line }}>
          <Text style={{ fontSize: 22 }}>{icon}</Text>
        </View>
        <T v="tiny" color={isFocused ? p.ink : p.inkSoft} style={{ marginTop: 2, fontSize: 13 }}>
          {label}
        </T>
      </Animated.View>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: p.coral, borderColor: p.line }]}>
          <T v="tiny" color="#fff">
            {badge > 9 ? '9+' : badge}
          </T>
        </View>
      ) : null}
    </Pressable>
  );
});

/** The big round pen button in the middle of the tab bar. */
function WriteButton() {
  const p = usePalette();
  const shape = useMemo(() => sketchCircle(66, seedOf('write')), []);
  const s = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }, { rotate: `${(1 - s.value) * 40}deg` }] }));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Write a letter"
      onPressIn={() => (s.value = withTiming(0.88, { duration: 80 }))}
      onPressOut={() => (s.value = withSpring(1, { damping: 5, stiffness: 260 }))}
      onPress={() => {
        tap('success');
        router.push('/write');
      }}
      style={{ marginTop: -30, width: 78, alignItems: 'center' }}
    >
      <Animated.View style={[{ width: 66, height: 66 }, anim]}>
        <Svg width={70} height={70} style={StyleSheet.absoluteFill}>
          <Path d={shape.fill} fill={p.shadow} transform="translate(3 4)" />
          <Path d={shape.fill} fill={p.sun} />
          {shape.outline.map((d, i) => (
            <Path key={i} d={d} fill="none" stroke={p.line} strokeWidth={i ? 1.2 : 2.4} />
          ))}
        </Svg>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 30 }}>✍️</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

export default function TabsLayout() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const me = useSea((s) => s.me);
  const ashore = useSea((s) => s.ashore.filter((l) => !l.openedAt).length);
  const unread = useSea((s) => s.threads.reduce((n, t) => n + t.unread, 0));
  if (!me) return <Redirect href="/welcome" />;

  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <View style={{ position: 'absolute', left: 10, right: 10, bottom: insets.bottom + 8, alignItems: 'center' }}>
          <Sketch fill={p.card} seed="tabbar" radius={24} style={{ width: '100%', maxWidth: 560 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 6, paddingVertical: 6 }}>
              <TabTrigger name="sea" href="/" asChild>
                <TabButton icon="🌊" label="Sea" badge={ashore} />
              </TabTrigger>
              <TabTrigger name="pals" href="/pals" asChild>
                <TabButton icon="💌" label="Pen pals" badge={unread} />
              </TabTrigger>
              <WriteButton />
              <TabTrigger name="stamps" href="/stamps" asChild>
                <TabButton icon="🗺️" label="Stamps" />
              </TabTrigger>
              <TabTrigger name="me" href="/me" asChild>
                <TabButton icon="🙂" label="Me" />
              </TabTrigger>
            </View>
          </Sketch>
        </View>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -4,
    right: '18%',
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});
