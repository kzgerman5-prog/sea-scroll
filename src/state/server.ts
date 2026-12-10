/**
 * Talking to the Sea Scroll server (Supabase). Used when the app has server settings; otherwise the
 * app runs its on-device demo (see store.ts).
 */
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { createKeys, decodeBase64, encodeBase64, loadKeys, makeBackup, open, openPhoto, restoreBackup, seal, sealPhoto, type Keys } from '@/lib/e2e';
import type { LngLat } from '@/lib/geo';
import { supabase } from '@/lib/supabase';

import { AI_PALS } from './people';
import type { Carrier, Letter, Me, Person, Photo, Place, Thread } from './types';

const db = () => {
  if (!supabase) throw new Error('No server configured');
  return supabase;
};

// ---------- Sign-in ----------

export async function signInAsGuest(): Promise<string> {
  const { data, error } = await db().auth.signInAnonymously();
  if (error) throw error;
  return data.user!.id;
}

/** Google sign-in. On phones it opens a secure browser sheet and comes back to the app. */
export async function signInWithGoogle(): Promise<string | null> {
  if (Platform.OS === 'web') {
    const { error } = await db().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}${process.env.EXPO_BASE_URL ?? ''}/welcome` } });
    if (error) throw error;
    return null; // the page navigates to Google and comes back signed in
  }
  const redirectTo = 'seascroll://auth';
  const { data, error } = await db().auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
  if (error) throw error;
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return null;
  const code = new URL(res.url).searchParams.get('code');
  if (!code) throw new Error(new URL(res.url).searchParams.get('error_description') ?? 'Google sign-in was cancelled');
  const { data: s, error: e2 } = await db().auth.exchangeCodeForSession(code);
  if (e2) throw e2;
  return s.user.id;
}

export async function currentUser(): Promise<{ id: string; guest: boolean; email?: string } | null> {
  const { data } = await db().auth.getSession();
  const u = data.session?.user;
  return u ? { id: u.id, guest: !!u.is_anonymous, email: u.email ?? undefined } : null;
}

export async function signOutServer(): Promise<void> {
  await db().auth.signOut();
}

// ---------- Profile and keys ----------

type ProfileRow = { id: string; pen_name: string; avatar_seed: string; bio: string; place_name: string; lat: number; lng: number; public_key: string | null; is_guest: boolean };

function splitPlace(label: string): { name: string; country: string } {
  const i = label.lastIndexOf(', ');
  return i > 0 ? { name: label.slice(0, i), country: label.slice(i + 2) } : { name: label, country: '' };
}

function personFromProfile(p: ProfileRow): Person {
  const pl = splitPlace(p.place_name);
  return { id: p.id, name: p.pen_name, avatarSeed: p.avatar_seed, bio: p.bio, isAi: false, place: { ...pl, lngLat: [p.lng, p.lat] } };
}

export async function getMyProfile(uid: string): Promise<ProfileRow | null> {
  const { data } = await db().from('profiles').select('id, pen_name, avatar_seed, bio, place_name, lat, lng, public_key, is_guest').eq('id', uid).maybeSingle();
  return (data as ProfileRow) ?? null;
}

export async function saveProfile(me: Pick<Me, 'name' | 'avatarSeed' | 'bio' | 'place'>, publicKey?: string, keyBackup?: string) {
  const { error } = await db().rpc('save_profile', {
    p_pen_name: me.name,
    p_avatar_seed: me.avatarSeed,
    p_bio: me.bio ?? '',
    p_place_name: `${me.place.name}, ${me.place.country}`,
    p_lat: me.place.lngLat[1],
    p_lng: me.place.lngLat[0],
    p_public_key: publicKey ?? null,
    p_key_backup: keyBackup ?? null,
  });
  if (error) throw error;
}

export function meFromProfile(p: ProfileRow, guest: boolean): Me {
  return { ...personFromProfile(p), guest, joinedAt: Date.now() };
}

/**
 * The key pair for this account on this device. If there is none yet: restore it from the backup when the
 * caller has the password, otherwise make a new one (older pen pal letters then stay locked on this device).
 */
export async function ensureKeys(uid: string, serverPublicKey: string | null): Promise<{ keys: Keys; locked: boolean }> {
  const local = await loadKeys(uid);
  if (local && (!serverPublicKey || local.publicKey === serverPublicKey)) return { keys: local, locked: false };
  if (local) return { keys: local, locked: true };
  const created = await createKeys(uid);
  return { keys: created, locked: !!serverPublicKey };
}

export async function hasBackup(): Promise<boolean> {
  const { data } = await db().rpc('my_key_backup');
  return typeof data === 'string' && data.length > 0;
}

export async function setBackupPassword(uid: string, me: Me, keys: Keys, password: string) {
  const backup = await makeBackup(keys, password, uid);
  await saveProfile(me, keys.publicKey, backup);
}

export async function restoreWithPassword(uid: string, password: string): Promise<Keys | null> {
  const { data } = await db().rpc('my_key_backup');
  if (typeof data !== 'string' || !data) return null;
  return restoreBackup(data, password, uid);
}

// ---------- Photos ----------

const rid = () => Crypto.randomUUID().replace(/-/g, '');

/** Shrinks a photo (max 1600 px) and returns its JPEG bytes. */
async function photoBytes(uri: string): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const ref = await ImageManipulator.manipulate(uri).resize({ width: 1600 }).renderAsync();
  const out = await ref.saveAsync({ compress: 0.72, format: SaveFormat.JPEG, base64: true });
  return { bytes: decodeBase64(out.base64!), width: out.width, height: out.height };
}

type StoredPhoto = { path: string; w: number; h: number };

async function uploadPhotos(uid: string, photos: Photo[], encrypt: boolean): Promise<{ stored: StoredPhoto[]; keys: string[] }> {
  const stored: StoredPhoto[] = [];
  const keys: string[] = [];
  for (const ph of photos) {
    const { bytes, width, height } = await photoBytes(ph.uri);
    // Sealed photos are stored as base64 text, which every platform can download and read reliably.
    let data: ArrayBuffer | string = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    let ext = 'jpg';
    if (encrypt) {
      const s = sealPhoto(bytes);
      data = encodeBase64(s.data);
      keys.push(s.key);
      ext = 'bin';
    }
    const path = `${uid}/${rid()}.${ext}`;
    const { error } = await db().storage.from('letters').upload(path, data, { contentType: encrypt ? 'application/octet-stream' : 'image/jpeg', upsert: false });
    if (error) throw error;
    stored.push({ path, w: width, h: height });
  }
  return { stored, keys };
}

// ---------- Sending ----------

export interface OutDraft {
  body: string;
  photos: Photo[];
  handwritten: boolean;
  carrier: Carrier;
  stamp?: string;
}

export async function sendLetter(uid: string, d: OutDraft, aim: LngLat) {
  const { stored } = await uploadPhotos(uid, d.photos, false);
  const { data, error } = await db().rpc('send_letter', {
    p_body: d.body,
    p_photos: stored,
    p_handwritten: d.handwritten,
    p_carrier: d.carrier,
    p_stamp: d.stamp ?? null,
    p_aim_lat: aim[1],
    p_aim_lng: aim[0],
  });
  if (error) throw error;
  return data as { id: string; land_lat: number; land_lng: number; land_place: string; arrive_at: string };
}

/** Writing back. To a person: sealed end-to-end. To an AI pen pal: plain text (the AI has to read it). */
export async function replyLetter(uid: string, to: Letter, d: OutDraft, keys: Keys | null) {
  const toAi = to.from.isAi;
  const theirKey = toAi ? null : (to.from as Person).publicKey;
  if (!toAi && (!theirKey || !keys)) throw new Error('Your pen pal has no encryption key yet. Try again in a moment.');
  const { stored, keys: photoKeys } = await uploadPhotos(uid, d.photos, !toAi);
  let body: string | null = d.body;
  let cipher: string | null = null;
  let nonce: string | null = null;
  if (!toAi) {
    ({ cipher, nonce } = seal({ body: d.body, photoKeys }, theirKey!, keys!));
    body = null;
  }
  const { data, error } = await db().rpc('reply_letter', {
    p_to: to.id,
    p_body: body,
    p_cipher: cipher,
    p_nonce: nonce,
    p_photos: stored,
    p_handwritten: d.handwritten,
    p_carrier: d.carrier,
    p_stamp: d.stamp ?? null,
  });
  if (error) throw error;
  return data as { id: string; thread_id: string };
}

export const openLetter = async (id: string) => void (await db().rpc('open_letter', { p_id: id }));
export const tossLetter = async (id: string) => {
  const { error } = await db().rpc('toss_letter', { p_id: id });
  if (error) throw error;
};
export const reportLetter = async (id: string, reason: string) => {
  const { error } = await db().rpc('report_letter', { p_id: id, p_reason: reason });
  if (error) throw error;
};
export const blockUser = async (id: string) => {
  const { error } = await db().rpc('block_user', { p_user: id });
  if (error) throw error;
};
export const deleteMyData = async () => {
  const { error } = await db().rpc('delete_my_data');
  if (error) throw error;
};
export const touch = async () => void (await db().rpc('touch'));

// ---------- Reading everything ----------

type LetterRow = {
  id: string;
  sender_id: string | null;
  sender_ai: string | null;
  thread_id: string | null;
  reply_to: string | null;
  body: string | null;
  cipher: string | null;
  nonce: string | null;
  photos: StoredPhoto[];
  handwritten: boolean;
  carrier: Carrier;
  stamp: string | null;
  aim_lat: number | null;
  aim_lng: number | null;
  land_lat: number;
  land_lng: number;
  land_place: string;
  sent_at: string;
  arrive_at: string;
  opened_at: string | null;
  status: string;
};
type ThreadRow = { id: string; user_a: string; user_b: string | null; pal_ai: string | null; last_at: string };

const photoCache = new Map<string, string>();

/** Signed links for plain photos; decrypted pictures for sealed ones. */
async function resolvePhotos(rows: LetterRow[], keysByLetter: Map<string, string[]>): Promise<Map<string, Photo[]>> {
  const out = new Map<string, Photo[]>();
  const plainPaths = rows.flatMap((r) => (keysByLetter.has(r.id) ? [] : r.photos.map((p) => p.path))).filter((p) => !photoCache.has(p));
  if (plainPaths.length) {
    const { data } = await db().storage.from('letters').createSignedUrls(plainPaths, 60 * 60 * 6);
    for (const s of data ?? []) if (s.signedUrl && s.path) photoCache.set(s.path, s.signedUrl);
  }
  for (const r of rows) {
    const ks = keysByLetter.get(r.id);
    const list: Photo[] = [];
    for (let i = 0; i < r.photos.length; i++) {
      const p = r.photos[i];
      if (ks) {
        if (!photoCache.has(p.path) && ks[i]) {
          const { data: signed } = await db().storage.from('letters').createSignedUrl(p.path, 300);
          if (signed?.signedUrl) {
            const text = await (await fetch(signed.signedUrl)).text();
            const plain = openPhoto(decodeBase64(text.trim()), ks[i]);
            if (plain) photoCache.set(p.path, `data:image/jpeg;base64,${encodeBase64(plain)}`);
          }
        }
      }
      const uri = photoCache.get(p.path);
      if (uri) list.push({ uri, width: p.w, height: p.h });
    }
    out.set(r.id, list);
  }
  return out;
}

export interface Snapshot {
  sent: Letter[];
  ashore: Letter[];
  threads: Thread[];
  me: Me | null;
}

const toPlace = (label: string, lng: number, lat: number): Place => ({ ...splitPlace(label), lngLat: [lng, lat] });

/** Loads everything the signed-in person can see and turns it into the app's letters and threads. */
export async function loadAll(uid: string, guest: boolean, keys: Keys | null, readAt: Record<string, number>): Promise<Snapshot> {
  const [{ data: letterRows, error: e1 }, { data: threadRows, error: e2 }] = await Promise.all([
    db()
      .from('letters')
      .select('id, sender_id, sender_ai, thread_id, reply_to, body, cipher, nonce, photos, handwritten, carrier, stamp, aim_lat, aim_lng, land_lat, land_lng, land_place, sent_at, arrive_at, opened_at, status')
      .order('sent_at', { ascending: false })
      .limit(400),
    db().from('threads').select('id, user_a, user_b, pal_ai, last_at').order('last_at', { ascending: false }),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const rows = (letterRows ?? []) as LetterRow[];
  const threads = (threadRows ?? []) as ThreadRow[];

  // Everyone we need a profile for: you, the people who wrote to you, and your pen pals.
  const ids = new Set<string>([uid]);
  for (const r of rows) if (r.sender_id) ids.add(r.sender_id);
  for (const t of threads) {
    ids.add(t.user_a);
    if (t.user_b) ids.add(t.user_b);
  }
  const { data: profileRows } = await db().from('profiles').select('id, pen_name, avatar_seed, bio, place_name, lat, lng, public_key, is_guest').in('id', Array.from(ids));
  const profiles = new Map<string, ProfileRow>(((profileRows ?? []) as ProfileRow[]).map((p) => [p.id, p]));
  const meRow = profiles.get(uid);
  const me = meRow ? meFromProfile(meRow, guest) : null;

  const palOf = (aiId: string) => AI_PALS.find((a) => a.id === aiId);
  const personOf = (id: string): Person => {
    const p = profiles.get(id);
    return p
      ? { ...personFromProfile(p), publicKey: p.public_key ?? undefined }
      : { id, name: 'Someone', avatarSeed: id, isAi: false, place: { name: 'somewhere', country: '', lngLat: [0, 0] } };
  };
  const otherInThread = new Map<string, Person>();
  for (const t of threads) {
    const other = t.pal_ai ? palOf(t.pal_ai) : personOf(t.user_a === uid ? t.user_b! : t.user_a);
    if (other) otherInThread.set(t.id, other);
  }

  // Open sealed letters (only possible on a device holding the key).
  const keysByLetter = new Map<string, string[]>();
  const bodies = new Map<string, { body: string; locked: boolean }>();
  for (const r of rows) {
    if (r.cipher && r.nonce) {
      const other = r.thread_id ? otherInThread.get(r.thread_id) : undefined;
      const opened = open(r.cipher, r.nonce, other?.publicKey, keys);
      if (opened) {
        bodies.set(r.id, { body: opened.body, locked: false });
        keysByLetter.set(r.id, opened.photoKeys);
      } else bodies.set(r.id, { body: '', locked: true });
    } else bodies.set(r.id, { body: r.body ?? '', locked: false });
  }
  const photos = await resolvePhotos(rows, keysByLetter);

  const toLetter = (r: LetterRow): Letter => {
    const mine = r.sender_id === uid;
    const from: Person = r.sender_ai ? (palOf(r.sender_ai) ?? personOf('?')) : mine && me ? me : personOf(r.sender_id!);
    const b = bodies.get(r.id)!;
    return {
      id: r.id,
      from,
      to: r.thread_id ? (mine ? otherInThread.get(r.thread_id) : me ?? undefined) : undefined,
      body: b.locked ? '🔒 This letter was sealed with a key that is not on this device. Restore your key backup in Me → Privacy to read it.' : b.body,
      photos: photos.get(r.id) ?? [],
      handwritten: r.handwritten,
      carrier: r.carrier,
      aim: [r.aim_lng ?? r.land_lng, r.aim_lat ?? r.land_lat],
      landed: toPlace(r.land_place, r.land_lng, r.land_lat),
      sentAt: Date.parse(r.sent_at),
      arriveAt: Date.parse(r.arrive_at),
      openedAt: r.opened_at ? Date.parse(r.opened_at) : undefined,
      threadId: r.thread_id ?? undefined,
      mine,
      encrypted: !!r.cipher,
      stamp: r.stamp ?? undefined,
    };
  };
  const letters = rows.map(toLetter);

  const builtThreads: Thread[] = threads
    .map((t) => {
      const pal = otherInThread.get(t.id);
      if (!pal) return null;
      const ls = letters.filter((l) => l.threadId === t.id).sort((a, b) => a.sentAt - b.sentAt);
      if (ls.length === 0) return null;
      const seen = readAt[t.id] ?? 0;
      return {
        id: t.id,
        pal,
        letters: ls,
        lastAt: Math.max(...ls.map((l) => l.sentAt)),
        unread: ls.filter((l) => !l.mine && l.arriveAt > seen && l.arriveAt <= Date.now()).length,
      } satisfies Thread;
    })
    .filter((t): t is Thread => !!t);

  return {
    me,
    sent: letters.filter((l) => l.mine),
    ashore: letters.filter((l) => !l.mine && !l.threadId),
    threads: builtThreads,
  };
}
