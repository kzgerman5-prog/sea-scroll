import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, useColorScheme, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line } from 'react-native-svg';

import { hasContactDetails } from '@/lib/contact';
import { fmtKm, km, type LngLat } from '@/lib/geo';
import { friendlyError } from '@/lib/supabase';
import WorldMap from '@/map/WorldMap';
import { nearestPlace, PLACES } from '@/state/people';
import { findLetter, useSea } from '@/state/store';
import type { Carrier, Photo } from '@/state/types';
import { CARRIERS } from '@/ui/carrier';
import { AiBadge, Avatar, Button, Chip, IconButton, Sketch, T, tap } from '@/ui/doodle';
import { LaunchOverlay } from '@/ui/LaunchOverlay';
import { fonts, usePalette } from '@/ui/theme';

const STAMPS = ['🌸', '🐙', '🍕', '🌙', '⭐', '🐢', '🍉', '🎧', '🌋', '🦋'];
const MAX_CHARS = 3000;
const MAX_PHOTOS = 4;

/** Notebook lines behind the writing area. */
function Lines({ count, color }: { count: number; color: string }) {
  return (
    <Svg width="100%" height={count * 30} style={{ position: 'absolute', top: 8, left: 0, right: 0 }} pointerEvents="none">
      {Array.from({ length: count }).map((_, i) => (
        <Line key={i} x1="0" x2="100%" y1={(i + 1) * 30} y2={(i + 1) * 30} stroke={color} strokeWidth={1} opacity={0.35} />
      ))}
    </Svg>
  );
}

export default function Write() {
  const p = usePalette();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const { replyTo } = useLocalSearchParams<{ replyTo?: string }>();
  const me = useSea((s) => s.me)!;
  const original = useSea((s) => (replyTo ? findLetter(s, replyTo) : undefined));
  const send = useSea((s) => s.send);
  const reply = useSea((s) => s.reply);

  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [handwritten, setHandwritten] = useState(false);
  const [carrier, setCarrier] = useState<Carrier>('pigeon');
  const [stamp, setStamp] = useState(STAMPS[0]);
  const [aim, setAim] = useState<LngLat | null>(null);
  const [aimKey, setAimKey] = useState(0);
  const [note, setNote] = useState('');
  const [launch, setLaunch] = useState<string | null>(null);

  const addPhotos = async (camera: boolean) => {
    setNote('');
    const room = MAX_PHOTOS - photos.length;
    if (room <= 0) return setNote(`Up to ${MAX_PHOTOS} photos per letter.`);
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return setNote('Camera access is off. You can still pick photos from your gallery.');
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.75, allowsMultipleSelection: !camera, selectionLimit: room, exif: false };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (res.canceled) return;
      setPhotos((cur) => [...cur, ...res.assets.slice(0, room).map((a) => ({ uri: a.uri, width: a.width, height: a.height }))]);
      tap();
    } catch {
      setNote('Could not open photos. Try again.');
    }
  };

  const surprise = () => {
    const pl = PLACES[Math.floor(Math.random() * PLACES.length)];
    setAim(pl.lngLat);
    setAimKey((k) => k + 1);
    tap();
  };

  const canSend = body.trim().length >= 3 || photos.length > 0;

  const [sending, setSending] = useState(false);
  const go = async () => {
    if (!canSend) return setNote('Write a few words or add a photo first.');
    if (!original && !aim) return setNote('Tap the map to aim your letter, or press “Surprise me”.');
    if (!original && hasContactDetails(body)) {
      return setNote('First letters to strangers can’t include links, emails, phone numbers or social handles. Share those once you’re pen pals.');
    }
    const draft = { body: body.trim().slice(0, MAX_CHARS), photos, handwritten: handwritten && photos.length > 0, carrier, stamp };
    setSending(true);
    setNote('');
    try {
      if (original) {
        await reply(original, draft);
        setLaunch(`${original.from.name} in ${original.from.place.name}`);
      } else {
        const l = await send({ ...draft, aim: aim! });
        setLaunch(`somewhere near ${l.landed!.name}`);
      }
    } catch (e) {
      setNote(friendlyError(e));
    } finally {
      setSending(false);
    }
  };

  const done = useCallback(() => {
    router.dismissTo(original?.threadId ? `/thread/${original.threadId}` : '/');
  }, [original?.threadId]);

  const aimPlace = aim ? nearestPlace(aim) : null;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: p.paper }}>
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="✖️" label="Close" onPress={() => router.back()} size={40} />
        <View style={{ flex: 1 }}>
          <T v="h1" style={{ fontSize: 26 }}>
            {original ? `Reply to ${original.from.name}` : 'A letter to a stranger'}
          </T>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, gap: 16, paddingBottom: insets.bottom + 40, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        {original && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Avatar seed={original.from.avatarSeed} size={30} />
            <T soft style={{ flex: 1 }}>
              {original.from.isAi
                ? `Goes back to ${original.from.place.name}. AI pen pals read your letter to write back, so this one is not end-to-end encrypted.`
                : `Goes back to ${original.from.place.name}. Sealed end-to-end 🔒 only the two of you can read it.`}
            </T>
            {original.from.isAi && <AiBadge small />}
          </View>
        )}

        {/* The paper */}
        <Sketch fill={p.card} seed="paper" style={{ minHeight: 260 }}>
          <View style={{ padding: 16, paddingTop: 8, overflow: 'hidden' }}>
            <Lines count={10} color={p.seaDeep} />
            <TextInput
              value={body}
              onChangeText={(t) => setBody(t.slice(0, MAX_CHARS))}
              multiline
              placeholder={original ? 'Write back…' : 'Dear stranger,\n\n'}
              placeholderTextColor={p.inkSoft}
              style={{ fontFamily: fonts.hand, fontSize: 20, lineHeight: 30, color: p.ink, minHeight: 240, textAlignVertical: 'top', paddingTop: 6 }}
              accessibilityLabel="Your letter"
            />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 30 }}>{stamp}</Text>
              <T v="tiny" soft>
                {body.length}/{MAX_CHARS} · from {me.name}, {me.place.name}
              </T>
            </View>
          </View>
        </Sketch>

        {/* Photos */}
        <View style={{ gap: 8 }}>
          <T v="h2">Photos</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {photos.map((ph, i) => (
              <Animated.View key={ph.uri} entering={ZoomIn.springify()}>
                <Sketch seed={ph.uri} fill={p.card} radius={10} style={{ padding: 5, transform: [{ rotate: `${(i % 2 ? 2 : -2) * 1.2}deg` }] }}>
                  <Image source={{ uri: ph.uri }} style={{ width: 88, height: 88, borderRadius: 6 }} contentFit="cover" accessibilityLabel={`Photo ${i + 1}`} />
                  <Pressable
                    onPress={() => setPhotos((cur) => cur.filter((x) => x.uri !== ph.uri))}
                    accessibilityLabel="Remove photo"
                    style={{ position: 'absolute', top: -8, right: -8, backgroundColor: p.coral, borderRadius: 12, width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: p.line }}
                  >
                    <Text style={{ fontSize: 11 }}>✖️</Text>
                  </Pressable>
                </Sketch>
              </Animated.View>
            ))}
            {photos.length < MAX_PHOTOS && (
              <>
                <Button label="Camera" icon="📷" small kind="ghost" onPress={() => addPhotos(true)} />
                <Button label="Gallery" icon="🖼️" small kind="ghost" onPress={() => addPhotos(false)} />
              </>
            )}
          </View>
          {photos.length > 0 && (
            <Chip
              label={handwritten ? 'The first photo IS my letter (handwritten)' : 'Is the first photo a handwritten letter?'}
              icon={handwritten ? '✅' : '✍️'}
              on={handwritten}
              onPress={() => setHandwritten((h) => !h)}
            />
          )}
        </View>

        {/* Aim on the map */}
        {!original && (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T v="h2">Aim it</T>
              <Chip label="Surprise me" icon="🎲" onPress={surprise} />
            </View>
            <Sketch seed="aim-map" fill={p.sea} style={{ height: 240 }}>
              <View style={{ flex: 1, margin: 4, borderRadius: 12, overflow: 'hidden' }}>
                <WorldMap
                  dark={dark}
                  focus={aim ? { center: aim, zoom: 2.2, key: aimKey } : { center: me.place.lngLat, zoom: 0.8, key: 'start' }}
                  markers={[
                    { id: 'me', lngLat: me.place.lngLat, kind: 'me', seed: me.avatarSeed },
                    ...(aim ? [{ id: 'aim', lngLat: aim, kind: 'aim' as const }] : []),
                  ]}
                  routes={aim ? [{ id: 'aim', coords: [me.place.lngLat, aim], progress: 0 }] : []}
                  onPress={(ll) => {
                    setAim(ll);
                    tap();
                  }}
                />
              </View>
            </Sketch>
            <T soft>
              {aimPlace
                ? `🎯 Aiming near ${aimPlace.name}, ${aimPlace.country} (${fmtKm(km(me.place.lngLat, aim!))}). The wind might carry it somewhere else.`
                : 'Tap anywhere on the map. Your letter heads there, but nothing is guaranteed.'}
            </T>
          </View>
        )}

        {/* Carrier and stamp */}
        <View style={{ gap: 8 }}>
          <T v="h2">Send it by</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {CARRIERS.map((c) => (
              <Chip key={c.key} label={c.label} icon={c.emoji} on={carrier === c.key} onPress={() => setCarrier(c.key)} />
            ))}
          </View>
          <T v="small" soft>
            {CARRIERS.find((c) => c.key === carrier)!.blurb}
          </T>
        </View>
        <View style={{ gap: 8 }}>
          <T v="h2">Stamp</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {STAMPS.map((s) => (
              <Pressable key={s} onPress={() => setStamp(s)} accessibilityLabel={`Stamp ${s}`} accessibilityState={{ selected: stamp === s }}>
                <Sketch seed={'stamp' + s} fill={stamp === s ? p.sun : p.card} radius={8} dashed shadow={stamp === s}>
                  <Text style={{ fontSize: 28, padding: 8 }}>{s}</Text>
                </Sketch>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {note ? (
          <Animated.View entering={FadeIn}>
            <Sketch fill={p.sand} seed={note} shadow={false}>
              <T style={{ padding: 10 }}>{note}</T>
            </Sketch>
          </Animated.View>
        ) : null}

        <Button
          label={sending ? 'Folding it up…' : original ? 'Send it back' : 'Send it off'}
          icon={CARRIERS.find((c) => c.key === carrier)!.emoji}
          onPress={go}
          disabled={!canSend || sending}
        />
        <T v="tiny" soft style={{ textAlign: 'center' }}>
          Be kind. Letters with hate, threats or personal details get reported and removed.
        </T>
      </ScrollView>
      {launch && <LaunchOverlay carrier={carrier} dest={launch} onDone={done} />}
    </KeyboardAvoidingView>
  );
}
