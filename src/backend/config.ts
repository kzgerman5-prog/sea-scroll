// Backend settings come from Vite env vars. With none set, the app runs as the local prototype.
// Create .env.local with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to switch the backend on.
export const SUPABASE_URL: string | undefined = import.meta.env.VITE_SUPABASE_URL || undefined;
export const SUPABASE_ANON_KEY: string | undefined = import.meta.env.VITE_SUPABASE_ANON_KEY || undefined;
export const BACKEND_ENABLED = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
// Email-link sign-in always works. Set VITE_GOOGLE_SIGNIN=on once the Google provider is set up in Supabase.
export const GOOGLE_SIGNIN = BACKEND_ENABLED && import.meta.env.VITE_GOOGLE_SIGNIN === 'on';
// The code box shows only when the sign-in email includes the code ({{ .Token }}), which needs custom SMTP in Supabase.
export const EMAIL_CODE = BACKEND_ENABLED && import.meta.env.VITE_EMAIL_CODE === 'on';
