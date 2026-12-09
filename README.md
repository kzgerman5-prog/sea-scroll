# Sea Scroll

Write to a stranger. Let the wind decide who reads it.

A pen pal app for Android, iPhone and the web, built with React Native (Expo): one codebase, real native screens.

## What is in here

| Folder | What |
| --- | --- |
| `src/app` | The screens: welcome, sea (map), write, letter, pen pal thread, pen pals, stamps, me |
| `src/ui` | The doodle design: hand-drawn cards and buttons, avatars, waves, animations |
| `src/map` | The world map (native on phones, web on browsers), free OpenFreeMap tiles |
| `src/state` | App state, server sync, the on-device demo mode |
| `src/lib` | Encryption (end-to-end for pen pals), geography, the Supabase client |
| `supabase` | The server: database, security rules, photo storage, AI pen pal writer, tests |

## Run it

    npm install
    npx expo start          # press w for web, or scan the QR code with Expo Go

Without a `.env` file the app runs as an on-device demo. To use the live server, create `.env` with:

    EXPO_PUBLIC_SUPABASE_URL=https://hmsvmmcfyktxjbpslvfe.supabase.co
    EXPO_PUBLIC_SUPABASE_KEY=<publishable key>

## Android app

Every push to `main` on GitHub builds a native APK and publishes it at
https://github.com/kzgerman5-prog/sea-scroll/releases/latest

## Checks

    npm run typecheck
    DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres npm run test:db   # local Postgres only
