// Lazily creates the Supabase client, so the library is only downloaded when the backend is on.
import type { SupabaseClient } from '@supabase/supabase-js';
import { BACKEND_ENABLED, SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

let cached: Promise<SupabaseClient> | null = null;

export function getClient(): Promise<SupabaseClient> {
  if (!BACKEND_ENABLED || !SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return Promise.reject(new Error('backend_not_configured'));
  }
  if (!cached) {
    cached = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      }),
    );
  }
  return cached;
}
