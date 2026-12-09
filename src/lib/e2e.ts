/**
 * End-to-end encryption for pen pal letters (people only; AI pen pals must read what you write).
 *
 * Each account has a key pair. The secret key stays on the device (the phone's secure storage, or the
 * browser's storage on the web). The public key goes in your profile. A letter to a pen pal is sealed with
 * nacl.box(your secret key, their public key): only the two of you can open it, the server cannot.
 * Photos in pen pal letters are encrypted with a fresh key each, and those keys travel inside the sealed letter.
 *
 * To read old pen pal letters on a new device, you can set a backup password: the secret key is stored on the
 * server only after being locked with a key made from that password (scrypt), which the server never sees.
 */
import { scryptAsync } from '@noble/hashes/scrypt.js';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import nacl from 'tweetnacl';
import { decodeBase64, decodeUTF8, encodeBase64, encodeUTF8 } from 'tweetnacl-util';

// On phones, tweetnacl needs a source of secure random numbers.
if (Platform.OS !== 'web') {
  nacl.setPRNG((out: Uint8Array, n: number) => {
    out.set(Crypto.getRandomBytes(n));
  });
}

const storeKey = (uid: string) => `ss_sk_${uid.replace(/[^A-Za-z0-9_.-]/g, '')}`;

async function readSecret(uid: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(storeKey(uid)) ?? null;
    return await SecureStore.getItemAsync(storeKey(uid));
  } catch {
    return null;
  }
}

async function writeSecret(uid: string, sk: string): Promise<void> {
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(storeKey(uid), sk);
  else await SecureStore.setItemAsync(storeKey(uid), sk, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
}

export async function forgetKeys(uid: string): Promise<void> {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.removeItem(storeKey(uid));
    else await SecureStore.deleteItemAsync(storeKey(uid));
  } catch {
    // Already gone.
  }
}

export interface Keys {
  publicKey: string;
  secretKey: Uint8Array;
}

/** The key pair on this device, if there is one. */
export async function loadKeys(uid: string): Promise<Keys | null> {
  const sk = await readSecret(uid);
  if (!sk) return null;
  const kp = nacl.box.keyPair.fromSecretKey(decodeBase64(sk));
  return { publicKey: encodeBase64(kp.publicKey), secretKey: kp.secretKey };
}

export async function createKeys(uid: string): Promise<Keys> {
  const kp = nacl.box.keyPair();
  await writeSecret(uid, encodeBase64(kp.secretKey));
  return { publicKey: encodeBase64(kp.publicKey), secretKey: kp.secretKey };
}

/** What a pen pal letter carries inside its sealed envelope. */
export interface SealedPayload {
  body: string;
  /** One key per photo, in the same order as the letter's photos. */
  photoKeys: string[];
}

export function seal(payload: SealedPayload, theirPublicKey: string, mine: Keys): { cipher: string; nonce: string } {
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const box = nacl.box(decodeUTF8(JSON.stringify(payload)), nonce, decodeBase64(theirPublicKey), mine.secretKey);
  return { cipher: encodeBase64(box), nonce: encodeBase64(nonce) };
}

/** Opens a pen pal letter. Works for letters you sent and letters you received. Null if it cannot be opened here. */
export function open(cipher: string, nonce: string, otherPublicKey: string | null | undefined, mine: Keys | null): SealedPayload | null {
  if (!otherPublicKey || !mine) return null;
  try {
    const out = nacl.box.open(decodeBase64(cipher), decodeBase64(nonce), decodeBase64(otherPublicKey), mine.secretKey);
    if (!out) return null;
    const p = JSON.parse(encodeUTF8(out));
    return { body: String(p.body ?? ''), photoKeys: Array.isArray(p.photoKeys) ? p.photoKeys.map(String) : [] };
  } catch {
    return null;
  }
}

/** Encrypts photo bytes with a fresh key. The key goes inside the sealed letter, never to the server in the clear. */
export function sealPhoto(bytes: Uint8Array): { data: Uint8Array; key: string } {
  const key = nacl.randomBytes(nacl.secretbox.keyLength);
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(bytes, nonce, key);
  const data = new Uint8Array(nonce.length + box.length);
  data.set(nonce);
  data.set(box, nonce.length);
  return { data, key: encodeBase64(key) };
}

export function openPhoto(data: Uint8Array, key: string): Uint8Array | null {
  try {
    const nonce = data.slice(0, nacl.secretbox.nonceLength);
    return nacl.secretbox.open(data.slice(nacl.secretbox.nonceLength), nonce, decodeBase64(key));
  } catch {
    return null;
  }
}

// ---------- Backup password ----------

async function passwordKey(password: string, uid: string): Promise<Uint8Array> {
  return scryptAsync(password.normalize('NFKC'), `seascroll:${uid}`, { N: 2 ** 15, r: 8, p: 1, dkLen: 32 });
}

/** Locks the secret key with a password, for storing on the server. */
export async function makeBackup(keys: Keys, password: string, uid: string): Promise<string> {
  const k = await passwordKey(password, uid);
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  return `v1.${encodeBase64(nonce)}.${encodeBase64(nacl.secretbox(keys.secretKey, nonce, k))}`;
}

/** Unlocks a backup with the password and saves the key on this device. Null if the password is wrong. */
export async function restoreBackup(backup: string, password: string, uid: string): Promise<Keys | null> {
  const [v, n, c] = backup.split('.');
  if (v !== 'v1' || !n || !c) return null;
  const k = await passwordKey(password, uid);
  const sk = nacl.secretbox.open(decodeBase64(c), decodeBase64(n), k);
  if (!sk) return null;
  await writeSecret(uid, encodeBase64(sk));
  const kp = nacl.box.keyPair.fromSecretKey(sk);
  return { publicKey: encodeBase64(kp.publicKey), secretKey: kp.secretKey };
}

export { decodeBase64, encodeBase64 };
