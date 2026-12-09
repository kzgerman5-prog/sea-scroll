import 'react-native-url-polyfill/auto';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

/**
 * The server. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_KEY (the publishable key, safe in apps).
 * Without them the app runs in demo mode: everything stays on this device.
 */
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY ?? '';
export const SERVER = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const supabase: SupabaseClient | null = SERVER
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
        flowType: 'pkce',
      },
    })
  : null;

// Keep the sign-in fresh only while the app is on screen (Supabase's advice for mobile).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}

/** Turns server error codes into words people understand. */
export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
  if (/contact_details/.test(m)) return 'First letters to strangers can’t include links, emails, phone numbers or social handles. Share those once you’re pen pals.';
  if (/too_many_letters/.test(m)) return 'That’s a lot of letters today! The sea needs a rest. Try again tomorrow.';
  if (/empty_letter/.test(m)) return 'Write a few words or add a photo first.';
  if (/pen_name_not_reserved/.test(m)) return 'That pen name is reserved. Try another.';
  if (/cannot_reach/.test(m)) return 'This person can’t receive letters from you.';
  if (/banned/.test(m)) return 'This account is suspended.';
  if (/not_signed_in|JWT|session/i.test(m)) return 'You were signed out. Please sign in again.';
  if (/Failed to fetch|Network request failed|network/i.test(m)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong. Please try again.';
}
