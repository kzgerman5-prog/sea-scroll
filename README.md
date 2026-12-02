# Sea Scroll

Slow letters that travel by pigeon over land and by sea scroll over water. A letter takes at most 7 days. Anyone in
a place the letter passes can keep it (it stops) or take a copy (it goes on). Replies must travel within a third of the
time the reply's writer took to receive the letter.

## Status

| Part | State |
| --- | --- |
| Prototype (no account, all on your device) | Works: write, send, claim, reply, chat, sent list, reports, wind overlay |
| Pages | Four pages with their own addresses: `/sky` (map and letters), `/write`, `/inbox`, `/sent`. Back and forward work, and deep links load directly |
| Sea routing on a 0.5° land/sea grid | Works. Straits, Suez, Panama, the Bosphorus and similar are carved in. Exceptions: port hopping, then a pigeon |
| Backend (Supabase) | Written and tested against Postgres 16 (109 checks: rules, rate limits, moderation, and 60 planner letters accepted and 5 tampered letters refused). Not yet run against a live project |
| Google sign-in | Wired in. When the backend is configured, the app requires sign-in before anything else, and shows Google's reason if sign-in fails. Needs your Google OAuth client and Supabase settings (see `supabase/README.md`) |
| Postmaster (labelled AI letters) | Written and tested locally: the script plans real routes, writes the text with Gemini, and stores the letter. Labelled "Sea Scroll Postmaster (AI)" everywhere. Runs on your computer (`npm run postmaster`). Not yet run against a live project. See `supabase/README.md` |
| Native Android and iOS | Not started. The web app is a PWA and installs to a home screen. Store builds need Android Studio and Xcode |
| Push notifications | Not started. Needs keys and a subscription flow |

## Run it

You need Node.js 18 or newer.

    npm install
    npm run dev          # http://localhost:5173

Prototype mode works with no setup. To use the backend, copy `.env.example` to `.env.local` and fill it in
(see `supabase/README.md`).

## Deploy

See `DEPLOY.md` for the Supabase, Google and Vercel steps.

## Build and check

    npm run build        # type-check, then build the web app (dist/). The map library is its own file
    npm run gen:seed     # regenerate the node list migration from src/nodes.ts
    npm run gen:planner  # regenerate the planner test cases from the app's own planner
    npm run test:db      # apply migrations to a local Postgres and run the rule checks

## How it is put together

- `src/nodes.ts`: 578 places (cities and ports), each marked coastal or not.
- `src/seaRouting.ts` with `src/data/sea-grid.json`: a 0.5° land/sea grid and A* search. Route geometry follows the water.
- `src/fallbackRoutes.ts`: port hopping over coastal places, for routes the grid cannot connect directly.
- `src/sim.ts`: planning. Pigeons fly great circles to the coast when needed, then hand over to sea scrolls.
  The planner decides whether a letter can reach its destination within 7 days.
- `src/wind.ts`: live wind from Open-Meteo for the overlay (no key needed; visual only).
- `src/App.tsx`: the pages and their routes. The header and the map are shared. The map shows on Sky only.
- `vercel.json`: sends every page address to the app, so a direct link to `/write` works after deploy.
- `src/backend/`: the Supabase client, typed calls and the mapping between app letters and database rows.
- `scripts/postmaster.mjs`: the labelled AI sender. It uses the app's planner and Gemini, and runs on your computer with
  a secret key kept in `.env.postmaster`. See `supabase/README.md`.
- `supabase/`: schema, seed, and the rule tests.

## Honest limits

- Speeds are fixed ranges, not wind or currents. The wind overlay is for looking at, not for timing.
- Coordinates are approximate. The grid is 0.5°, so narrow channels can be off by a few kilometres.
- Routes are planned on the device. The server checks that a route is possible (speeds, timing, distance, end points),
  but not that a sea leg stays on water, and a determined user could still craft a plausible route. Move planning to the server before launch.
- Reports hide a letter at three reports, but nobody reviews them yet. A moderation queue still needs building.
- Nothing here has been run against a live Supabase project, and nothing has been tested on a real phone.
