import { CaveatBrush_400Regular } from '@expo-google-fonts/caveat-brush';
import { PatrickHand_400Regular } from '@expo-google-fonts/patrick-hand';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Platform, useColorScheme, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SERVER } from '@/lib/supabase';
import { findLetter, useSea } from '@/state/store';
import { ArrivalToast } from '@/ui/ArrivalToast';
import { usePalette } from '@/ui/theme';

void SplashScreen.preventAutoHideAsync();

// Web only: hide the browser's square focus box on text fields; the hand-drawn frame shows focus instead.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const css = document.createElement('style');
  css.textContent = 'input:focus, textarea:focus { outline: none; } body { overscroll-behavior: none; }';
  document.head.appendChild(css);
}

export default function Root() {
  const [fontsLoaded] = useFonts({ PatrickHand_400Regular, CaveatBrush_400Regular });
  const [hydrated, setHydrated] = useState(useSea.persist.hasHydrated());
  const p = usePalette();
  const dark = useColorScheme() === 'dark';

  useEffect(() => {
    if (hydrated) return;
    return useSea.persist.onFinishHydration(() => setHydrated(true));
  }, [hydrated]);

  useEffect(() => {
    if (fontsLoaded && hydrated) void SplashScreen.hideAsync();
  }, [fontsLoaded, hydrated]);

  // The sea's clock. Demo: letters land and pen pals write back on time, on this device.
  // Server: pick up the session, then check for new letters every 12 seconds while the app is open.
  useEffect(() => {
    if (!SERVER) {
      const t = setInterval(() => useSea.getState().tick(), 1000);
      return () => clearInterval(t);
    }
    if (!hydrated) return;
    void useSea.getState().resume().catch(() => undefined);
    const sync = () => {
      if (AppState.currentState === 'active') void useSea.getState().sync().catch(() => undefined);
    };
    const t = setInterval(sync, 12_000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && sync());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [hydrated]);

  const justLanded = useSea((s) => s.justLanded);
  const landed = useSea((s) => (s.justLanded ? findLetter(s, s.justLanded) : undefined));

  if (!fontsLoaded || !hydrated) return <View style={{ flex: 1, backgroundColor: p.paper }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: p.paper }, animation: 'fade_from_bottom' }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="write" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="letter/[id]" options={{ presentation: 'transparentModal', animation: 'fade' }} />
          <Stack.Screen name="thread/[id]" options={{ animation: 'slide_from_right' }} />
        </Stack>
        {justLanded && landed && (
          <ArrivalToast
            letter={landed}
            onOpen={() => {
              useSea.getState().clearJustLanded();
              router.push(landed.threadId ? `/thread/${landed.threadId}` : `/letter/${landed.id}`);
            }}
            onClose={() => useSea.getState().clearJustLanded()}
          />
        )}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
