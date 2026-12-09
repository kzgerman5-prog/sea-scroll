import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { friendlyError, SERVER } from '@/lib/supabase';
import { nearestPlace, placeLabel, searchPlaces } from '@/state/people';
import * as server from '@/state/server';
import { useSea } from '@/state/store';
import type { Place } from '@/state/types';
import { Avatar, Button, Card, Sketch, T } from '@/ui/doodle';
import { SeaScene } from '@/ui/SeaScene';
import { fonts, usePalette } from '@/ui/theme';

const uid = () => 'me-' + Math.random().toString(36).slice(2, 10);

export default function Welcome() {
  const p = usePalette();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const signIn = useSea((s) => s.signIn);
  const [step, setStep] = useState<'start' | 'profile'>('start');
  const [guest, setGuest] = useState(true);
  const [name, setName] = useState('');
  const [q, setQ] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState('');
  const [seed] = useState(uid());
  const [busy, setBusy] = useState(false);
  const resume = useSea((s) => s.resume);

  // Coming back from Google on the web, or reopening the app while signed in but without a profile yet.
  useEffect(() => {
    if (!SERVER) return;
    void (async () => {
      const user = await server.currentUser().catch(() => null);
      if (!user) return;
      if (await resume().catch(() => false)) router.replace('/');
      else {
        setGuest(user.guest);
        setStep('profile');
      }
    })();
  }, [resume]);

  const startGoogle = async () => {
    setNote('');
    if (!SERVER) {
      setGuest(false);
      setStep('profile');
      return;
    }
    setBusy(true);
    try {
      const id = await server.signInWithGoogle();
      if (!id) return; // web: the page goes to Google and comes back here
      if (await resume()) router.replace('/');
      else {
        setGuest(false);
        setStep('profile');
      }
    } catch (e) {
      setNote(/provider is not enabled|Unsupported provider/i.test(String(e)) ? 'Google sign-in is not switched on yet. Use guest for now.' : friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const startGuest = async () => {
    setNote('');
    if (SERVER) {
      setBusy(true);
      try {
        await server.signInAsGuest();
      } catch (e) {
        setNote(friendlyError(e));
        return;
      } finally {
        setBusy(false);
      }
    }
    setGuest(true);
    setStep('profile');
  };

  const locate = async () => {
    setLocating(true);
    setNote('');
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setNote('No problem. Search for your town instead.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
      // Only the nearest town is kept, never your exact position.
      const near = nearestPlace([pos.coords.longitude, pos.coords.latitude]);
      setPlace(near);
      setQ(placeLabel(near));
    } catch {
      setNote('Could not find you. Search for your town instead.');
    } finally {
      setLocating(false);
    }
  };

  const finish = async () => {
    if (!place) return setNote('Pick your home town so letters know where to find you.');
    const pen = name.trim() || 'Wanderer';
    if (pen.length < 2 || /postmaster|seascroll|sea scroll|admin|moderator|official|\bai\b/i.test(pen)) return setNote('That name is reserved. Try another.');
    setBusy(true);
    try {
      await signIn({ id: seed, name: pen, avatarSeed: seed, place, isAi: false, guest, joinedAt: Date.now() });
      router.replace('/');
    } catch (e) {
      setNote(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const sceneW = Math.min(width, 560);
  const results = place && q === placeLabel(place) ? [] : searchPlaces(q, 5);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24, alignItems: 'center' }} keyboardShouldPersistTaps="handled">
        <SeaScene width={sceneW} height={step === 'start' ? 280 : 170} />
        <View style={{ width: '100%', maxWidth: 520, paddingHorizontal: 20, gap: 16, marginTop: 12 }}>
          {step === 'start' ? (
            <>
              <Animated.View entering={FadeInDown.duration(600)} style={{ alignItems: 'center', gap: 4 }}>
                <T v="title" style={{ fontSize: 54, lineHeight: 60 }}>
                  Sea Scroll
                </T>
                <T v="h2" soft style={{ textAlign: 'center' }}>
                  Write to a stranger. Let the wind decide who reads it.
                </T>
              </Animated.View>
              <Animated.View entering={FadeInUp.delay(250).duration(600)} style={{ gap: 14, marginTop: 8 }}>
                <Button label={busy ? 'One moment…' : 'Continue with Google'} icon="🟢" kind="ghost" disabled={busy} onPress={startGoogle} />
                <Button label="Just look around (guest)" icon="🧭" kind="sea" disabled={busy} onPress={startGuest} />
                {note ? (
                  <Sketch fill={p.sand} seed={note} shadow={false}>
                    <T style={{ padding: 10 }}>{note}</T>
                  </Sketch>
                ) : null}
                <T v="small" soft style={{ textAlign: 'center' }}>
                  Guests can write and read. Sign in with Google to keep your pen pals on every device.
                </T>
              </Animated.View>
            </>
          ) : (
            <Animated.View entering={FadeInDown.duration(450)} style={{ gap: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Avatar seed={seed} size={64} />
                <View style={{ flex: 1 }}>
                  <T v="h1">Who's writing?</T>
                  <T v="small" soft>
                    Strangers only see your pen name and your town.
                  </T>
                </View>
              </View>
              <Card seed="pen-name">
                <T v="small" soft>
                  Pen name
                </T>
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Moonlit Otter"
                  placeholderTextColor={p.inkSoft}
                  maxLength={24}
                  style={{ fontFamily: fonts.hand, fontSize: 22, color: p.ink, paddingVertical: 4 }}
                  accessibilityLabel="Pen name"
                />
              </Card>
              <Card seed="home-town">
                <T v="small" soft>
                  Home town (letters find you here)
                </T>
                <TextInput
                  value={q}
                  onChangeText={(t) => {
                    setQ(t);
                    setPlace(null);
                  }}
                  placeholder="Search a city…"
                  placeholderTextColor={p.inkSoft}
                  style={{ fontFamily: fonts.hand, fontSize: 22, color: p.ink, paddingVertical: 4 }}
                  accessibilityLabel="Home town"
                />
                {results.map((r) => (
                  <Pressable
                    key={placeLabel(r)}
                    onPress={() => {
                      setPlace(r);
                      setQ(placeLabel(r));
                    }}
                    style={({ pressed }) => ({ paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}
                  >
                    <T>📍 {placeLabel(r)}</T>
                  </Pressable>
                ))}
                <Button label={locating ? 'Finding you…' : 'Use my location'} icon="📍" small kind="ghost" onPress={locate} disabled={locating} />
              </Card>
              {note ? (
                <Sketch fill={p.sand} seed={note} shadow={false}>
                  <T style={{ padding: 10 }}>{note}</T>
                </Sketch>
              ) : null}
              <Button label={busy ? 'Setting sail…' : 'Set sail'} icon="⛵" onPress={finish} disabled={busy} />
              <Pressable onPress={() => setStep('start')}>
                <T soft style={{ textAlign: 'center' }}>
                  ← back
                </T>
              </Pressable>
            </Animated.View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
