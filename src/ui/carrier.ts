import type { Carrier } from '@/state/types';

export const CARRIERS: { key: Carrier; emoji: string; label: string; blurb: string }[] = [
  { key: 'pigeon', emoji: '🕊️', label: 'Pigeon', blurb: 'Flies straight-ish. Classic.' },
  { key: 'bottle', emoji: '🍾', label: 'Bottle', blurb: 'Rides the waves. Drifts more.' },
  { key: 'paper-plane', emoji: '✈️', label: 'Paper plane', blurb: 'Fast and a bit chaotic.' },
];

export function carrierEmoji(c: Carrier): string {
  return CARRIERS.find((x) => x.key === c)?.emoji ?? '🕊️';
}
