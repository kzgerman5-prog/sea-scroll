# Deploying Sea Scroll

You do these steps in your own accounts. Nothing here needs your passwords sent to anyone.
Do not paste passwords or keys into chat.

You need: a Google account, a Supabase account (supabase.com), a Vercel account (vercel.com), Node.js.

## 1. Supabase (login and database)

1. supabase.com → New project. Note the **Project URL** and the **anon public key** (Project Settings → API).
2. SQL Editor: run `supabase/migrations/0001_init.sql`, then `supabase/migrations/0002_seed_nodes.sql` (each once, in order).
3. Authentication → Providers → Google: turn it on. You will paste the Google Client ID and Secret from step 2.
4. Authentication → URL Configuration:
   - **Site URL**: your Vercel address, for example `https://sea-scroll.vercel.app`
   - **Redirect URLs**: `https://sea-scroll.vercel.app/**` and `http://localhost:5173/**`
   The `/**` matters: sign-in returns you to the page you started from (`/sky`, `/write`, `/inbox`, `/sent`).

## 2. Google (sign-in)

1. console.cloud.google.com → create a project.
2. APIs & Services → OAuth consent screen: user type External, app name "Sea Scroll", your email. While the
   screen is in "Testing", add your Gmail under Test users (otherwise Google refuses the sign-in).
3. APIs & Services → Credentials → Create credentials → OAuth client ID → **Web application**.
   Under Authorised redirect URIs add: `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (the project ref is in your Supabase Project URL).
4. Copy the **Client ID** and **Client secret** into Supabase (step 1.3).

## 3. Vercel (hosting)

The easiest way: double-click `deploy.bat` in the project folder. It does steps 1 and 2 below for you, asks for the two values, and deploys.

1. In the project folder, log in once: `npx vercel login` (it opens a browser to sign in).
2. Deploy: `npx vercel`. Answer the questions: new project, framework Vite, build command `npm run build`,
   output directory `dist`. Vercel shows a preview address.
3. Vercel dashboard → your project → Settings → Environment Variables. Add for Production and Preview:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon public key
4. These values are built into the app, so redeploy after adding them: `npx vercel --prod`.
5. Use the production address (`https://<name>.vercel.app`) as the Site URL in step 1.4.

`vercel.json` in the project makes direct links such as `/write` work after deploy.

## 4. Check it works

1. Open the Vercel address. The sign-in card appears on every page.
2. Click **Sign in with Google**. Choose your account. You should land back on the same page, signed in.
3. Send a letter, then check it appears under Sent.
4. On a phone, open the address and use "Add to Home Screen".

## If something goes wrong

- **"Google sign-in did not work: …"** on the page: the message comes from Google or Supabase. The usual causes are
  the Gmail not added as a test user, the redirect URI in step 2.3 being wrong, or the address missing from the
  Redirect URLs in step 1.4.
- **"The backend is not reachable"**: the two environment variables are missing in Vercel, or you did not
  redeploy after adding them.
- **Sign-in works but letters do not load**: the migrations in step 1.2 did not both run.

## Notes

- The anon key is designed to be public. The database rules protect the data.
- Never put a `service_role` key in the app, in `.env.local`, or in Vercel's variables for the browser.
