// Typed calls to the Supabase schema in supabase/migrations. Every write goes through an RPC
// that checks the rules on the server; the client's own checks are only for quick feedback.
import type { Session, User } from '@supabase/supabase-js';
import { getClient } from './client';
import { legsToWire, type LetterRow, type WireLeg } from './wire';
import type { Leg, Transport } from '../sim';

export interface DbNode {
  id: number;
  label: string;
  country: string;
  lat: number;
  lng: number;
  coastal: boolean;
}

export type ClaimReason =
  | 'unavailable'
  | 'not_signed_in'
  | 'own_letter'
  | 'already_kept'
  | 'already_claimed'
  | 'not_in_flight'
  | 'not_passing_region'
  | 'not_found'
  | 'unknown';

export type ClaimResult =
  | { ok: true; body: string; drawing: string | null; tripSeconds: number }
  | { ok: false; reason: ClaimReason };

export type ReplyReason =
  | 'rate_limited'
  | 'bad_route'
  | 'window_exceeded'
  | 'wrong_destination'
  | 'wrong_origin'
  | 'not_received'
  | 'bad_departure'
  | 'not_signed_in'
  | 'unknown';

export interface InboxRow {
  inbox_id: string;
  letter_id: string;
  mode: 'kept' | 'copy';
  trip_seconds: number;
  received_at: string;
  sender_name: string;
  origin_node: number;
  region_node: number | null;
  body: string;
  drawing: string | null;
  chain: number;
  transport: Transport;
}

export interface ChatRow {
  id: string;
  is_mine: boolean;
  body: string;
  created_at: string;
}

const LETTER_ERRORS = [
  'unavailable', 'not_signed_in', 'own_letter', 'already_kept', 'already_claimed', 'not_in_flight', 'not_passing_region', 'not_found',
] as const;
const REPLY_ERRORS = [
  'rate_limited', 'bad_route', 'window_exceeded', 'wrong_destination', 'wrong_origin', 'not_received', 'bad_departure', 'not_signed_in',
] as const;
export const SEND_ERRORS = ['rate_limited', 'bad_route', 'bad_departure', 'same_node', 'not_signed_in'] as const;

/** Postgres errors arrive as messages that contain our reason codes. Map them to a known code. */
function reasonFrom<T extends string>(message: string, known: readonly T[], fallback: T | 'unknown'): T | 'unknown' {
  return known.find((k) => message.includes(k)) ?? fallback;
}

export async function onAuthChange(cb: (user: User | null) => void): Promise<() => void> {
  const sb = await getClient();
  const { data } = sb.auth.onAuthStateChange((_event, session: Session | null) => cb(session?.user ?? null));
  return () => data.subscription.unsubscribe();
}

export async function signInWithGoogle(): Promise<void> {
  const sb = await getClient();
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      // Come back to this page, and ask Google to show the account chooser (useful on shared devices).
      redirectTo: `${window.location.origin}${window.location.pathname}`,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

/**
 * Sends a one-time sign-in link to this email. Opening the link in this same browser signs you in
 * (the link carries a code that only this browser can exchange). A new email gets an account the first time.
 */
export async function signInWithEmail(email: string): Promise<void> {
  const sb = await getClient();
  // In the installed app the page address is the phone's own (https://localhost), which an email link cannot open.
  // There the link points at the app's own address instead, and Android opens the app (see listenForAppSignIn).
  const { Capacitor } = await import('@capacitor/core');
  const emailRedirectTo = Capacitor.isNativePlatform()
    ? APP_SIGNIN_URL
    : `${window.location.origin}${window.location.pathname}`;
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo, shouldCreateUser: true } });
  if (error) throw error;
}

/** The address the sign-in email sends the Android app back to. Must be on Supabase's redirect allow-list. */
export const APP_SIGNIN_URL = 'com.gzmedia.seascroll://login';

/**
 * In the installed app: when the sign-in link opens the app, finish signing in.
 * The link carries ?code=..., which only this app can exchange (it holds the matching secret from the request).
 * Calls onError with a readable reason if the link was expired or already used.
 */
export async function listenForAppSignIn(onError: (message: string) => void): Promise<void> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return;
  const { App } = await import('@capacitor/app');
  await App.addListener('appUrlOpen', async ({ url }) => {
    if (!url.startsWith(APP_SIGNIN_URL)) return;
    const parsed = new URL(url.replace(/#/, '?').replace(/\?(.*)\?/, '?$1&'));
    const code = parsed.searchParams.get('code');
    const problem = parsed.searchParams.get('error_description') ?? parsed.searchParams.get('error');
    if (problem) {
      onError(problem.replace(/\+/g, ' '));
      return;
    }
    if (!code) return;
    const sb = await getClient();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) onError(error.message);
  });
}

/** Signs in with the 6-digit code from the sign-in email (needs an email template that shows {{ .Token }}). */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const sb = await getClient();
  const { error } = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) throw error;
}

/**
 * A failed sign-in comes back to the address bar as ?error=...&error_description=...
 * This reads that message once and removes it from the address bar.
 */
export function takeAuthError(): string | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const message = search.get('error_description') ?? hash.get('error_description') ?? search.get('error') ?? hash.get('error');
  if (!message) return null;
  for (const key of ['error', 'error_description', 'error_code']) {
    search.delete(key);
    hash.delete(key);
  }
  const query = search.toString();
  const fragment = hash.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${fragment ? `#${fragment}` : ''}`);
  return message.replace(/\+/g, ' ');
}

export async function signOut(): Promise<void> {
  const sb = await getClient();
  await sb.auth.signOut();
}

export async function listNodes(): Promise<DbNode[]> {
  const sb = await getClient();
  const { data, error } = await sb.from('nodes').select('id,label,country,lat,lng,coastal').order('id');
  if (error) throw error;
  return data as DbNode[];
}

/** Your profile holds only a display name and your region node. Never your exact position. */
export async function saveProfile(displayName: string, nodeId: number | null): Promise<void> {
  const sb = await getClient();
  const { data: s } = await sb.auth.getSession();
  const uid = s.session?.user.id;
  if (!uid) throw new Error('not_signed_in');
  const { error } = await sb.from('profiles').upsert(
    { id: uid, display_name: displayName.slice(0, 40) || 'Anonymous', node_id: nodeId },
    { onConflict: 'id' },
  );
  if (error) throw error;
}

/** Letters in the air plus your recent ones, from the list_letters() RPC. */
export async function listLetters(): Promise<LetterRow[]> {
  const sb = await getClient();
  const { data, error } = await sb.rpc('list_letters');
  if (error) throw error;
  return data as LetterRow[];
}

export async function createLetter(input: {
  originId: number;
  destId: number;
  legs: Leg[];
  departAt: number;
  arriveAt: number;
  body: string;
  drawing: string | null;
  chain: number;
}): Promise<string> {
  const sb = await getClient();
  const wire: WireLeg[] = legsToWire(input.legs);
  const { data, error } = await sb.rpc('create_letter', {
    p_origin: input.originId,
    p_dest: input.destId,
    p_legs: wire,
    p_depart: new Date(input.departAt).toISOString(),
    p_arrive: new Date(input.arriveAt).toISOString(),
    p_body: input.body,
    p_drawing: input.drawing,
    p_chain: input.chain,
  });
  if (error) throw new Error(reasonFrom(error.message, SEND_ERRORS, 'unknown'));
  return data as string;
}

export async function claimLetter(letterId: string, mode: 'kept' | 'copy', regionNodeId: number): Promise<ClaimResult> {
  const sb = await getClient();
  const { data, error } = await sb.rpc('claim_letter', { p_letter: letterId, p_mode: mode, p_region: regionNodeId });
  if (error) return { ok: false, reason: reasonFrom(error.message, LETTER_ERRORS, 'unknown') as ClaimReason };
  const row = Array.isArray(data) ? data[0] : data;
  return { ok: true, body: row?.body ?? '', drawing: row?.drawing ?? null, tripSeconds: row?.trip_seconds ?? 0 };
}

export interface BodyRow {
  letter_id: string;
  body: string;
  drawing: string | null;
}

/** The text of letters you sent yourself. Row security only returns your own. */
export async function bodiesFor(letterIds: string[]): Promise<BodyRow[]> {
  if (letterIds.length === 0) return [];
  const sb = await getClient();
  const { data, error } = await sb.from('letter_bodies').select('letter_id,body,drawing').in('letter_id', letterIds);
  if (error) throw error;
  return data as BodyRow[];
}

export async function fetchInbox(): Promise<InboxRow[]> {
  const sb = await getClient();
  const { data, error } = await sb.rpc('fetch_inbox');
  if (error) throw error;
  return data as InboxRow[];
}

export async function sendReply(input: {
  inReplyTo: string;
  originId: number;
  destId: number;
  legs: Leg[];
  departAt: number;
  arriveAt: number;
  body: string;
  drawing: string | null;
}): Promise<string> {
  const sb = await getClient();
  const { data, error } = await sb.rpc('send_reply', {
    p_in_reply_to: input.inReplyTo,
    p_origin: input.originId,
    p_dest: input.destId,
    p_legs: legsToWire(input.legs),
    p_depart: new Date(input.departAt).toISOString(),
    p_arrive: new Date(input.arriveAt).toISOString(),
    p_body: input.body,
    p_drawing: input.drawing,
  });
  if (error) throw new Error(reasonFrom(error.message, REPLY_ERRORS, 'unknown'));
  return data as string;
}

export async function sendChatMessage(letterId: string, body: string): Promise<void> {
  const sb = await getClient();
  const { error } = await sb.rpc('send_chat_message', { p_letter: letterId, p_body: body.slice(0, 500) });
  if (error) throw error;
}

export async function listChat(letterId: string): Promise<ChatRow[]> {
  const sb = await getClient();
  const { data, error } = await sb.rpc('list_chat', { p_letter: letterId });
  if (error) throw error;
  return data as ChatRow[];
}

export async function reportLetter(letterId: string, reason: string): Promise<void> {
  const sb = await getClient();
  const { error } = await sb.rpc('report_letter', { p_letter: letterId, p_reason: reason.slice(0, 500) });
  if (error) throw error;
}
