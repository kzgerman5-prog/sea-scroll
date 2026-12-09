import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { friendlyError, SERVER } from '@/lib/supabase';
import { placeLabel, searchPlaces } from '@/state/people';
import * as server from '@/state/server';
import { getDeviceKeys, useSea } from '@/state/store';
import { Avatar, Button, Card, Sketch, T, Waves } from '@/ui/doodle';
import { fonts, usePalette } from '@/ui/theme';

export default function MeScreen() {
  const p = usePalette();
  const insets = useSafeAreaInsets();
  const me = useSea((s) => s.me)!;
  const updateMe = useSea((s) => s.updateMe);
  const signOut = useSea((s) => s.signOut);
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio ?? '');
  const [q, setQ] = useState('');
  const [saved, setSaved] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const keysLocked = useSea((s) => s.keysLocked);
  const setKeys = useSea((s) => s.setKeys);
  const deleteAccount = useSea((s) => s.deleteAccount);
  const [pw, setPw] = useState('');
  const [keyNote, setKeyNote] = useState('');
  const [working, setWorking] = useState(false);

  const saveBackup = async () => {
    const keys = getDeviceKeys();
    if (!keys || pw.length < 8) return setKeyNote('Use at least 8 characters.');
    setWorking(true);
    try {
      await server.setBackupPassword(me.id, me, keys, pw);
      setPw('');
      setKeyNote('Backup saved. Use this password on a new phone to read your pen pal letters there.');
    } catch (e) {
      setKeyNote(friendlyError(e));
    } finally {
      setWorking(false);
    }
  };

  const restore = async () => {
    setWorking(true);
    try {
      const keys = await server.restoreWithPassword(me.id, pw);
      if (!keys) return setKeyNote('That password did not unlock your backup.');
      setKeys(keys);
      setPw('');
      setKeyNote('Unlocked. Your pen pal letters can be read on this device now.');
    } catch (e) {
      setKeyNote(friendlyError(e));
    } finally {
      setWorking(false);
    }
  };
  const results = searchPlaces(q, 5);

  const save = () => {
    const pen = name.trim();
    if (pen.length < 2 || /postmaster|seascroll|sea scroll|admin|\bai\b/i.test(pen)) return;
    void updateMe({ name: pen, bio: bio.trim().slice(0, 140) })
      .then(() => {
        setSaved(true);
        setTimeout(() => setSaved(false), 1600);
      })
      .catch(() => undefined);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.paper }} contentContainerStyle={{ paddingTop: insets.top + 10, paddingHorizontal: 16, gap: 16, paddingBottom: insets.bottom + 120, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Pressable onPress={() => void updateMe({ avatarSeed: Math.random().toString(36).slice(2) }).catch(() => undefined)} accessibilityLabel="Draw me a new face">
          <Avatar seed={me.avatarSeed} size={110} ring={p.sun} />
        </Pressable>
        <T v="tiny" soft>
          tap your face for a new doodle
        </T>
        <T v="title">{me.name}</T>
        <T soft>
          🏠 {me.place.name}, {me.place.country} · {me.guest ? 'guest' : 'Google account'}
        </T>
      </View>
      <Waves height={16} />

      <Card seed="edit-profile">
        <T v="small" soft>
          Pen name
        </T>
        <TextInput value={name} onChangeText={setName} maxLength={24} style={{ fontFamily: fonts.hand, fontSize: 22, color: p.ink }} accessibilityLabel="Pen name" />
        <T v="small" soft>
          About you (strangers see this)
        </T>
        <TextInput
          value={bio}
          onChangeText={setBio}
          maxLength={140}
          multiline
          placeholder="likes rain, bad puns and long walks to the fridge"
          placeholderTextColor={p.inkSoft}
          style={{ fontFamily: fonts.hand, fontSize: 18, color: p.ink, minHeight: 50 }}
          accessibilityLabel="About you"
        />
        <Button label={saved ? 'Saved ✓' : 'Save'} small onPress={save} style={{ alignSelf: 'flex-start' }} />
      </Card>

      <Card seed="move-home">
        <T v="small" soft>
          Move home (letters find you here)
        </T>
        <TextInput value={q} onChangeText={setQ} placeholder="Search a city…" placeholderTextColor={p.inkSoft} style={{ fontFamily: fonts.hand, fontSize: 20, color: p.ink }} accessibilityLabel="New home town" />
        {results.map((r) => (
          <Pressable
            key={placeLabel(r)}
            onPress={() => {
              void updateMe({ place: r }).catch(() => undefined);
              setQ('');
            }}
          >
            <T style={{ paddingVertical: 4 }}>📍 {placeLabel(r)}</T>
          </Pressable>
        ))}
      </Card>

      <Card seed="about-ai" fill={p.lilac}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Text style={{ fontSize: 22 }}>🤖</Text>
          <T v="h2" color="#2B2420">
            About AI pen pals
          </T>
        </View>
        <T v="small" color="#2B2420">
          200 AI pen pals live in towns around the world so the sea is never empty. They always carry an “AI pen pal” badge. Real people never do.
        </T>
      </Card>

      <Card seed="privacy">
        <T v="h2">🔒 Privacy</T>
        <T v="small" soft>
          Strangers see your pen name, doodle face and town, never your exact location or email. Once you become pen pals with a person, your letters and photos are end-to-end encrypted: only the two of you can read them.
        </T>
        {SERVER && !me.guest && (
          <View style={{ gap: 8, marginTop: 6 }}>
            <T v="small">
              {keysLocked
                ? '🔑 Some pen pal letters were sealed on another device. Enter your backup password to read them here.'
                : '🔑 Backup password: lets you read your pen pal letters on a new phone. We cannot see it or reset it.'}
            </T>
            <TextInput
              value={pw}
              onChangeText={setPw}
              secureTextEntry
              placeholder="Backup password"
              placeholderTextColor={p.inkSoft}
              style={{ fontFamily: fonts.hand, fontSize: 18, color: p.ink, borderBottomWidth: 1.5, borderColor: p.line, paddingVertical: 4 }}
              accessibilityLabel="Backup password"
            />
            <Button
              label={working ? 'Working…' : keysLocked ? 'Unlock my letters' : 'Save backup password'}
              small
              disabled={working || !pw}
              onPress={keysLocked ? restore : saveBackup}
              style={{ alignSelf: 'flex-start' }}
            />
            {keyNote ? <T v="small" soft>{keyNote}</T> : null}
          </View>
        )}
      </Card>

      {confirmOut ? (
        <Sketch fill={p.sand} seed="confirm-out">
          <View style={{ padding: 14, gap: 10 }}>
            <T>{me.guest ? 'Guest letters live only on this device. Signing out deletes them. Sure?' : 'Sign out on this device?'}</T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button
                label="Sign out"
                kind="danger"
                small
                onPress={() => {
                  void signOut().finally(() => router.replace('/welcome'));
                }}
              />
              <Button label="Stay" kind="ghost" small onPress={() => setConfirmOut(false)} />
            </View>
          </View>
        </Sketch>
      ) : (
        <Button label="Sign out" icon="👋" kind="ghost" onPress={() => setConfirmOut(true)} />
      )}
      {confirmDelete ? (
        <Sketch fill={p.coral} seed="confirm-delete">
          <View style={{ padding: 14, gap: 10 }}>
            <T color="#2B2420">Delete your account, letters and pen pals for good? This cannot be undone.</T>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button
                label="Delete everything"
                kind="ghost"
                small
                onPress={() => {
                  void deleteAccount()
                    .then(() => router.replace('/welcome'))
                    .catch(() => undefined);
                }}
              />
              <Button label="Keep it" small onPress={() => setConfirmDelete(false)} />
            </View>
          </View>
        </Sketch>
      ) : (
        <Pressable onPress={() => setConfirmDelete(true)} accessibilityRole="button">
          <T v="small" soft style={{ textAlign: 'center', textDecorationLine: 'underline' }}>
            Delete my account
          </T>
        </Pressable>
      )}
    </ScrollView>
  );
}
