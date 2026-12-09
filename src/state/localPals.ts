/**
 * Offline stand-in for AI pen pal writing, used until the server (Gemini) answers.
 * The letters are short and casual, and they are always marked as AI in the app.
 */
import { seeded, seedOf } from '@/ui/sketch';

import type { Person } from './types';

const OPENERS = [
  'heyyy stranger 👋',
  'okay so a random letter just landed on me and it was YOURS',
  'hi hi! the sea dropped your letter right by me',
  'hello from {place} 🌊',
  'ok this app is so cute omg. hi!!',
  'hey there, pen pal',
];
const MIDDLES = [
  "today in {place} it's been {weather}, and i spent way too long on {i1} ngl",
  'quick fact about me: i am obsessed with {i1} and lowkey getting into {i2}',
  "i've been thinking about {i1} all week fr. do you have a thing like that?",
  '{place} is {weather} rn. perfect excuse to do some {i1}',
  'random but i tried {i2} for the first time this month and i am hooked',
];
const QUESTIONS = [
  "what's the view like from your window right now?",
  'what song are you playing on repeat?',
  'what do people eat for breakfast where you are?',
  'tell me one weird thing about your city 👀',
  'what are you looking forward to this week?',
];
const CLOSERS = ['write back soon!', 'ok bye (but write back)', 'sending this back over the sea ✨', 'talk soon, pen pal', "can't wait to hear from you"];
const WEATHER = ['super sunny', 'raining nonstop', 'kinda cloudy', 'freezing', 'so humid', 'windy af'];

function fill(t: string, pal: Person, r: () => number): string {
  const i = pal.interests ?? ['music', 'food'];
  return t
    .replace('{place}', pal.place.name)
    .replace('{i1}', i[0])
    .replace('{i2}', i[1] ?? i[0])
    .replace('{weather}', WEATHER[Math.floor(r() * WEATHER.length)]);
}

export function localPalLetter(pal: Person, salt: string, replyTo?: string): string {
  const r = seeded(seedOf(pal.id + salt));
  const pick = (a: string[]) => fill(a[Math.floor(r() * a.length)], pal, r);
  const thanks = replyTo ? 'thank u for writing back!! ' : '';
  const mid = pick(MIDDLES);
  return `${pick(OPENERS)}\n\n${thanks}${mid}${/[?!.]$/.test(mid) ? '' : '.'} ${pick(QUESTIONS)}\n\n${pick(CLOSERS)}\n— ${pal.name}`;
}
