import type { LngLat } from '@/lib/geo';

export interface Place {
  name: string;
  country: string;
  lngLat: LngLat;
}

export interface Person {
  id: string;
  name: string;
  avatarSeed: string;
  place: Place;
  /** True for the 200 AI pen pals. Shown with an "AI pen pal" badge everywhere. */
  isAi: boolean;
  bio?: string;
  interests?: string[];
  /** For end-to-end encrypted pen pal letters (people only). */
  publicKey?: string;
}

/** A photo on a letter. `uri` is a local file, a data URL, or a signed storage URL. */
export interface Photo {
  uri: string;
  width: number;
  height: number;
}

export type Carrier = 'pigeon' | 'bottle' | 'paper-plane';

export interface Letter {
  id: string;
  from: Person;
  to?: Person;
  body: string;
  /** Photos of a handwritten page, or pictures added to a typed letter. */
  photos: Photo[];
  /** True when the first photo IS the letter (a photographed handwritten page). */
  handwritten: boolean;
  carrier: Carrier;
  /** Where the sender aimed. The letter lands near here, not exactly. */
  aim: LngLat;
  /** Where it actually landed. */
  landed?: Place;
  sentAt: number;
  arriveAt: number;
  /** Set once the reader opens it. */
  openedAt?: number;
  threadId?: string;
  mine: boolean;
  /** Pen pal thread letters are end-to-end encrypted; first letters to strangers are not (nobody to encrypt for yet). */
  encrypted?: boolean;
  stamp?: string;
}

export interface Thread {
  id: string;
  pal: Person;
  letters: Letter[];
  lastAt: number;
  unread: number;
}

export interface Me extends Person {
  guest: boolean;
  email?: string;
  joinedAt: number;
}
