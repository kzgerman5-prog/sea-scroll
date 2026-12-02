# Sea Scroll backend (Supabase)

This folder is the database for Sea Scroll. The rules are tested against a local Postgres 16 (see "Tests").
Nothing here has been run against a live Supabase project yet. That needs your project and your Google OAuth client.

## What is in here

| File | What it does |
| --- | --- |
| `migrations/0001_init.sql` | Tables, row security, geometry and route checks, rate limits, moderation, and every RPC the app calls |
| `migrations/0002_seed_nodes.sql` | The 578 places, generated from `src/nodes.ts` (regenerate with `npm run gen:seed`) |
| `migrations/0003_postmaster.sql` | The labelled AI sender: `postmaster_send()` (service key only) and the rule that nobody can take the Postmaster's name |
| `migrations/0004_no_postmaster_replies.sql` | Replaces `send_reply()` so that replies to Postmaster letters are refused |
| `tests/postmaster.sql` | Postmaster checks: the name rule, who can call `postmaster_send()`, and route checks |
| `tests/00_local_stub.sql` | Local only. Installs a stand-in `auth.uid()` and roles, and only when they are missing |
| `tests/helpers.sql` | Test helpers: consistent pigeon legs, "run as user", "expect this error" |
| `tests/rules.sql` | Privacy, claims, replies, chat, reports, moderation, profiles, rate limits, the 7-day limit |
| `tests/generated/planner_cases.sql` | Generated from the app's own planner (`npm run gen:planner`). Not committed |

## Rules the database enforces

Letters and replies

- A letter is created only through `create_letter()` and a reply only through `send_reply()`. Both check that the
  departure time is within two minutes of now, that origin and destination differ, and that the whole trip is at most 7 days.
- Every route is checked by `check_route()`. It does not prove a sea leg is on water, but it refuses routes that could not
  be travelled: speeds outside the allowed ranges, a leg whose length or duration disagrees with its end points, legs that
  do not join up, a pigeon detour far longer than the direct distance, and end points that are not the place's coordinates.
- Senders are limited to 40 letters and replies per day (`check_letter_rate()`).

Claiming

- A letter's text and drawing are private. They are released only by `claim_letter()`, which checks that the letter is in
  the air, is not hidden, is not already kept or copied, is not yours, and is within 900 km of the claimer's region right now.
- A letter that three or more people have reported is hidden from lists and cannot be claimed (`report_letter()`).

Replies and chat

- A reply goes back to the sender's origin, starts from the region where the letter was received, and must arrive within a
  third of the trip the replier took to receive it.
- Chat is only between the sender and the keeper, and only after a keep (`send_chat_message()`, `list_chat()`).
  Each person can send at most 30 chat messages a minute.

Privacy

- Sender ids and the keeper's id are never sent to clients. `list_letters()` returns `is_mine` instead.
- Your own letters' text is readable only by you, through `letter_bodies`. Other people never see it.
- Profiles hold a display name and a region node, never a position. Other users cannot read your profile.

## Setup on a Supabase project

1. Create a project at supabase.com. Note the project URL and the anon key (Project Settings → API).
2. Authentication → Providers → Google: turn it on and add a Google OAuth client ID and secret.
   In Google Cloud Console, add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorised redirect URI.
3. Authentication → URL Configuration: set the Site URL to your web app's address, and add it to the redirect allow-list
   with a wildcard, for example `https://your-app.vercel.app/**` and `http://localhost:5173/**` for local work.
   The app returns you to the page you signed in from (`/sky`, `/write`, `/inbox` or `/sent`), so every page
   address must match. A sign-in is refused if the address is not on this list.
4. Apply the migrations in order. Either:
   - SQL editor: paste `0001_init.sql`, then `0002_seed_nodes.sql`, then `0003_postmaster.sql`, then `0004_no_postmaster_replies.sql`,
     and run each once (0004 replaces one function, so it is safe to run on a project that already has the others); or
   - Supabase CLI: `supabase link`, then `supabase db push` (rename the files to CLI timestamps first if the CLI asks).
5. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Restart `npm run dev`.

How the app behaves once these are set: it asks you to sign in with Google before anything else. Until you sign in you
see the sign-in card, and you cannot send, receive or keep letters. Signing in turns on live letters. If Google refuses
the sign-in, the app shows Google's reason. Without these settings the app runs as the prototype, on this device only.

## Tests

Run against a local Postgres only (never production; the test writes fixture rows with fixed ids):

    DATABASE_URL=postgresql://postgres:postgres@localhost:54322/postgres npm run test:db

With the Supabase CLI, `supabase start` prints a local `DATABASE_URL`. The script regenerates the planner cases, applies the
stub, migration and seed, then runs `rules.sql` and `planner_cases.sql`. It stops at the first failing check and prints the output.

The planner test takes the app's own route planner, builds 60 letters, and checks the server accepts each one. It then
alters 5 of them (speed, distance, timing, end point, origin) and checks the server refuses each one.

Latest run: 117 checks passed, 0 failed.

## Postmaster (labelled AI letters)

The Postmaster is the one sender that is an AI. Its letters are always labelled "Sea Scroll Postmaster (AI)" and carry
that sign-off. They are never written to look human. Nobody else can use that name.

- `scripts/postmaster.mjs` plans a real route with the app's own planner, writes the text with Gemini, and stores the
  letter with `postmaster_send()`. It runs on your computer, not in the app, so the service key never reaches a browser.
- Setup: copy `.env.postmaster.example` to `.env.postmaster`, fill in the Supabase URL, the secret key and a Gemini API key
  (Google AI Studio). Then run `npm run postmaster` once, or `npm run postmaster -- --loop` to keep it running.
- It creates the Postmaster account the first time it runs. The account's password is random and thrown away.
- Limits: it only sends while the script is running, so it is not a 24/7 service yet. It stops at `POSTMASTER_PER_DAY`
  letters (default 10). A letter with a link, an email address or a long number is dropped, not sent.
- Replies to Postmaster letters are refused (`migrations/0004_no_postmaster_replies.sql`), because nobody reads them.
- Before any public launch, move the Postmaster to a Supabase Edge Function with a scheduled trigger.

## Not done yet (needs your accounts or more work)

- Push notifications for arrivals and replies (needs a web push key pair and a service worker subscription flow).
- Server-side sea routes. Route checks confirm timing, distance and end points, but not that a sea leg stays on water.
  Before a public launch, move route planning into an Edge Function so a client cannot fake a sea route.
- Reports are counted and hide a letter at three reports, but nobody reviews them yet. A moderation queue is still to build.
- Tests against a live project, load testing, and a backup and restore plan.
- Native Android and iOS builds (needs Android Studio and Xcode on your machine).
