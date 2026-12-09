import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { Keys } from '@/lib/e2e';
import { drift, km, tripSeconds, type LngLat } from '@/lib/geo';
import { SERVER } from '@/lib/supabase';

import { localPalLetter } from './localPals';
import { AI_PALS, nearestPlace, palsNear } from './people';
import * as server from './server';
import type { Carrier, Letter, Me, Person, Photo, Thread } from './types';

/** Demo mode only: something that happens later (a letter lands, a pen pal writes back). */
type Pending =
  | { kind: 'land'; at: number; letterId: string }
  | { kind: 'palWrites'; at: number; palId: string; threadId?: string; replyTo?: string };

export interface Draft {
  body: string;
  photos: Photo[];
  handwritten: boolean;
  carrier: Carrier;
  aim: LngLat;
  stamp?: string;
}

interface State {
  me: Me | null;
  sent: Letter[];
  ashore: Letter[];
  threads: Thread[];
  pending: Pending[];
  stamps: string[];
  justLanded: string | null;
  /** Thread id → when you last read it (for unread counts). */
  readAt: Record<string, number>;
  /** Letters already announced, so each arrival pops up once. */
  seen: string[];
  /** True when old pen pal letters are sealed with a key this device does not have. */
  keysLocked: boolean;
  lastSync: number;

  signIn: (me: Me) => Promise<void>;
  signOut: () => Promise<void>;
  updateMe: (patch: Partial<Pick<Me, 'name' | 'place' | 'bio' | 'avatarSeed'>>) => Promise<void>;
  send: (d: Draft) => Promise<Letter>;
  reply: (to: Letter, d: Omit<Draft, 'aim'>) => Promise<void>;
  open: (id: string) => void;
  toss: (id: string) => Promise<void>;
  report: (id: string, reason: string) => Promise<void>;
  block: (personId: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  readThread: (id: string) => void;
  clearJustLanded: () => void;
  /** Demo: runs due events. Server: nothing (sync does the work). */
  tick: (now?: number) => void;
  /** Server: fetches everything and announces new arrivals. */
  sync: () => Promise<void>;
  /** Server: after sign-in, loads the profile and this device's keys. Returns false if the profile is new. */
  resume: () => Promise<boolean>;
  setKeys: (k: Keys) => void;
}

/** This device's encryption keys (never persisted in app state). */
let deviceKeys: Keys | null = null;
export const getDeviceKeys = () => deviceKeys;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function upsertThread(threads: Thread[], pal: Person, letter: Letter, unread: boolean): Thread[] {
  const id = letter.threadId!;
  const existing = threads.find((t) => t.id === id);
  if (existing) {
    return threads.map((t) =>
      t.id === id
        ? { ...t, letters: [...t.letters.filter((l) => l.id !== letter.id), letter], lastAt: letter.sentAt, unread: t.unread + (unread ? 1 : 0) }
        : t,
    );
  }
  return [{ id, pal, letters: [letter], lastAt: letter.sentAt, unread: unread ? 1 : 0 }, ...threads];
}

const EMPTY = { me: null, sent: [], ashore: [], threads: [], pending: [], stamps: [], justLanded: null, readAt: {}, seen: [], keysLocked: false, lastSync: 0 };

export const useSea = create<State>()(
  persist(
    (set, get) => ({
      ...EMPTY,

      signIn: async (me) => {
        if (SERVER) {
          const user = await server.currentUser();
          if (!user) throw new Error('not_signed_in');
          const row = await server.getMyProfile(user.id);
          const { keys, locked } = await server.ensureKeys(user.id, row?.public_key ?? null);
          deviceKeys = keys;
          await server.saveProfile(me, locked ? undefined : keys.publicKey);
          set({ me: { ...me, id: user.id, guest: user.guest }, keysLocked: locked });
          await get().sync();
          return;
        }
        // Demo: two AI pen pals write first, so a new account is never an empty sea.
        const now = Date.now();
        const near = palsNear(me.place.lngLat, 12);
        const first = near[Math.floor(Math.random() * near.length)];
        const far = AI_PALS[Math.floor(Math.random() * AI_PALS.length)];
        set({
          me,
          pending: [
            { kind: 'palWrites', at: now + 8_000, palId: first.id },
            { kind: 'palWrites', at: now + 45_000, palId: far.id },
          ],
        });
      },

      resume: async () => {
        if (!SERVER) return !!get().me;
        const user = await server.currentUser();
        if (!user) {
          set({ ...EMPTY });
          return false;
        }
        const row = await server.getMyProfile(user.id);
        if (!row) return false;
        const { keys, locked } = await server.ensureKeys(user.id, row.public_key);
        deviceKeys = keys;
        if (!row.public_key) await server.saveProfile(server.meFromProfile(row, user.guest), keys.publicKey);
        set({ me: server.meFromProfile(row, user.guest), keysLocked: locked });
        await get().sync();
        return true;
      },

      setKeys: (k) => {
        deviceKeys = k;
        set({ keysLocked: false });
        void get().sync();
      },

      sync: async () => {
        if (!SERVER) return;
        const me = get().me;
        if (!me) return;
        const snap = await server.loadAll(me.id, me.guest, deviceKeys, get().readAt);
        const now = Date.now();
        const arrived = [...snap.ashore, ...snap.threads.flatMap((t) => t.letters)].filter((l) => !l.mine && l.arriveAt <= now);
        const seen = new Set(get().seen);
        const fresh = get().lastSync ? arrived.filter((l) => !seen.has(l.id)).sort((a, b) => b.arriveAt - a.arriveAt) : [];
        arrived.forEach((l) => seen.add(l.id));
        const stamps = Array.from(new Set([...get().stamps, ...arrived.map((l) => l.from.place.country).filter(Boolean)]));
        set({
          me: snap.me ? { ...snap.me, guest: me.guest } : me,
          sent: snap.sent,
          ashore: snap.ashore,
          threads: snap.threads,
          stamps,
          seen: Array.from(seen).slice(-2000),
          justLanded: fresh[0]?.id ?? get().justLanded,
          lastSync: now,
        });
      },

      signOut: async () => {
        if (SERVER) await server.signOutServer().catch(() => undefined);
        deviceKeys = null;
        set({ ...EMPTY });
      },

      deleteAccount: async () => {
        if (SERVER) await server.deleteMyData();
        await get().signOut();
      },

      updateMe: async (patch) => {
        const me = get().me;
        if (!me) return;
        const next = { ...me, ...patch };
        if (SERVER) await server.saveProfile(next);
        set({ me: next });
      },

      send: async (d) => {
        const me = get().me!;
        const now = Date.now();
        if (SERVER) {
          const r = await server.sendLetter(me.id, d, d.aim);
          const letter: Letter = {
            id: r.id,
            from: me,
            body: d.body,
            photos: d.photos,
            handwritten: d.handwritten,
            carrier: d.carrier,
            aim: d.aim,
            landed: { ...nearestPlace([r.land_lng, r.land_lat]), lngLat: [r.land_lng, r.land_lat] },
            sentAt: now,
            arriveAt: Date.parse(r.arrive_at),
            mine: true,
            stamp: d.stamp,
          };
          set((s) => ({ sent: [letter, ...s.sent] }));
          void get().sync();
          return letter;
        }
        const landAt = drift(me.place.lngLat, d.aim);
        const to = palsNear(landAt, 3)[Math.floor(Math.random() * 3)];
        const letter: Letter = {
          id: uid(),
          from: me,
          to,
          body: d.body,
          photos: d.photos,
          handwritten: d.handwritten,
          carrier: d.carrier,
          aim: d.aim,
          landed: { ...nearestPlace(landAt), lngLat: landAt },
          sentAt: now,
          arriveAt: now + tripSeconds(me.place.lngLat, landAt) * 1000,
          mine: true,
          stamp: d.stamp,
        };
        set((s) => ({
          sent: [letter, ...s.sent],
          pending: [
            ...s.pending,
            { kind: 'land', at: letter.arriveAt, letterId: letter.id },
            { kind: 'palWrites', at: letter.arriveAt + 20_000 + Math.random() * 40_000, palId: to.id, replyTo: letter.id },
          ],
        }));
        return letter;
      },

      reply: async (to, d) => {
        const me = get().me!;
        if (SERVER) {
          await server.replyLetter(me.id, to, d, deviceKeys);
          await get().sync();
          return;
        }
        const now = Date.now();
        const threadId = to.threadId ?? `t-${to.from.id}`;
        const letter: Letter = {
          id: uid(),
          from: me,
          to: to.from,
          body: d.body,
          photos: d.photos,
          handwritten: d.handwritten,
          carrier: d.carrier,
          aim: to.from.place.lngLat,
          landed: to.from.place,
          sentAt: now,
          arriveAt: now + tripSeconds(me.place.lngLat, to.from.place.lngLat) * 1000,
          threadId,
          mine: true,
          encrypted: !to.from.isAi,
          stamp: d.stamp,
        };
        set((s) => {
          let threads = s.threads;
          if (!threads.some((t) => t.id === threadId)) threads = upsertThread(threads, to.from, { ...to, threadId }, false);
          threads = upsertThread(threads, to.from, letter, false);
          return {
            threads,
            ashore: s.ashore.filter((l) => l.id !== to.id),
            pending: to.from.isAi
              ? [...s.pending, { kind: 'palWrites', at: letter.arriveAt + 25_000 + Math.random() * 45_000, palId: to.from.id, threadId, replyTo: letter.id }]
              : s.pending,
          };
        });
      },

      open: (id) => {
        set((s) => ({
          ashore: s.ashore.map((l) => (l.id === id && !l.openedAt ? { ...l, openedAt: Date.now() } : l)),
          stamps: (() => {
            const l = s.ashore.find((x) => x.id === id);
            const key = l ? l.from.place.country : '';
            return key && !s.stamps.includes(key) ? [...s.stamps, key] : s.stamps;
          })(),
        }));
        if (SERVER) void server.openLetter(id).catch(() => undefined);
      },

      toss: async (id) => {
        set((s) => ({ ashore: s.ashore.filter((l) => l.id !== id) }));
        if (SERVER) await server.tossLetter(id);
      },

      report: async (id, reason) => {
        set((s) => ({ ashore: s.ashore.filter((l) => l.id !== id) }));
        if (SERVER) await server.reportLetter(id, reason);
      },

      block: async (personId) => {
        if (SERVER) await server.blockUser(personId);
        set((s) => ({
          ashore: s.ashore.filter((l) => l.from.id !== personId),
          threads: s.threads.filter((t) => t.pal.id !== personId),
        }));
      },

      readThread: (id) =>
        set((s) => ({ threads: s.threads.map((t) => (t.id === id ? { ...t, unread: 0 } : t)), readAt: { ...s.readAt, [id]: Date.now() } })),

      clearJustLanded: () => set({ justLanded: null }),

      tick: (now = Date.now()) => {
        if (SERVER) return;
        const s = get();
        if (!s.me) return;
        const due = s.pending.filter((p) => p.at <= now);
        if (due.length === 0) return;
        let { ashore, threads, justLanded } = s;
        const sent = s.sent;
        for (const p of due) {
          if (p.kind !== 'palWrites') continue;
          const pal = AI_PALS.find((a) => a.id === p.palId);
          if (!pal) continue;
          const letter: Letter = {
            id: uid(),
            from: pal,
            to: s.me,
            body: localPalLetter(pal, p.replyTo ?? String(p.at), p.replyTo),
            photos: [],
            handwritten: false,
            carrier: km(pal.place.lngLat, s.me.place.lngLat) > 3000 ? 'bottle' : 'pigeon',
            aim: s.me.place.lngLat,
            landed: s.me.place,
            sentAt: now - 30_000,
            arriveAt: now,
            mine: false,
            threadId: p.threadId ?? (p.replyTo ? `t-${pal.id}` : undefined),
          };
          if (letter.threadId) {
            if (p.replyTo && !p.threadId) {
              const mineFirst = sent.find((l) => l.id === p.replyTo);
              if (mineFirst && !threads.some((t) => t.id === letter.threadId)) {
                threads = upsertThread(threads, pal, { ...mineFirst, threadId: letter.threadId }, false);
              }
            }
            threads = upsertThread(threads, pal, letter, true);
          } else {
            ashore = [letter, ...ashore];
          }
          justLanded = letter.id;
        }
        set({ ashore, threads, justLanded, pending: s.pending.filter((p) => p.at > now) });
      },
    }),
    {
      name: SERVER ? 'seascroll-server-v1' : 'seascroll-demo-v1',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      // On the server version, letters are cached for a fast start but refreshed on every sync.
      partialize: (s) => ({
        me: s.me,
        sent: s.sent,
        ashore: s.ashore,
        threads: s.threads,
        pending: s.pending,
        stamps: s.stamps,
        readAt: s.readAt,
        seen: s.seen,
        lastSync: s.lastSync,
      }),
    },
  ),
);

/** Finds a letter anywhere: washed ashore, sent, or inside a thread. */
export function findLetter(s: Pick<State, 'ashore' | 'sent' | 'threads'>, id: string): Letter | undefined {
  return s.ashore.find((l) => l.id === id) ?? s.sent.find((l) => l.id === id) ?? s.threads.flatMap((t) => t.letters).find((l) => l.id === id);
}
