// The Sea Scroll Postmaster: a labelled AI sender.
// Each run plans one real letter with the app's own planner, writes its text with Gemini, and stores it through
// the postmaster_send() database function using the service key.
//
// The service key and Gemini key live in .env.postmaster on the machine that runs this script (copy
// .env.postmaster.example). They must never go in a VITE_ variable or anywhere the browser can load.
//
// Run once:      npm run postmaster
// Keep running:  npm run postmaster -- --loop     (one letter every POSTMASTER_EVERY_MIN minutes)
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Must match supabase/migrations/0003_postmaster.sql.
export const POSTMASTER_EMAIL = 'postmaster@sea-scroll.invalid';
export const POSTMASTER_NAME = 'Sea Scroll Postmaster (AI)';
const SIGN_OFF = `— ${POSTMASTER_NAME}`;
const HOUR_MS = 3_600_000;

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile(join(root, '.env.postmaster'));

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const PER_DAY = Number(process.env.POSTMASTER_PER_DAY || 10);
const EVERY_MIN = Number(process.env.POSTMASTER_EVERY_MIN || 30);

const SYSTEM = [
  'You write one short letter for Sea Scroll, a slow-travel letter app where letters move by pigeon over land and by sea scroll over water.',
  'You are the Sea Scroll Postmaster, an AI. Never say or imply that you are a human, and never invent a personal life story, family, job or address.',
  'Write in relaxed GenZ-style English (a little slang is fine, and keep it readable). Talk about the place the letter leaves from, using one general and real detail such as food, weather, the sea, a landmark or local life. Keep it to 60 to 120 words.',
  'Do not include links, email addresses, phone numbers, handles or names of real people, and do not ask for personal information.',
  'Do not add a sign-off. The app adds it.',
].join(' ');

function requireConfig() {
  const missing = [
    ['SUPABASE_URL', SUPABASE_URL],
    ['SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY],
    ['GEMINI_API_KEY', GEMINI_KEY],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    console.error(`Missing in .env.postmaster: ${missing.join(', ')}. Copy .env.postmaster.example and fill it in.`);
    process.exit(1);
  }
}

/** Bundles the app's own planner (the same one the tests use) so Postmaster routes are real sea routes. */
async function loadPlanner() {
  const outfile = join(mkdtempSync(join(tmpdir(), 'sea-postmaster-')), 'planner.mjs');
  const entry = `
    export { NODES } from './src/nodes';
    export { sendLetter } from './src/sim';
    export { legsToWire } from './src/backend/wire';
  `;
  await build({
    stdin: { contents: entry, resolveDir: root, sourcefile: 'planner-entry.ts', loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'warning',
  });
  return import(pathToFileURL(outfile).href);
}

async function sb(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

/** Finds the Postmaster account, or creates it. Its password is random and thrown away, so nobody can sign in as it. */
async function postmasterId() {
  const page = await sb('/auth/v1/admin/users?page=1&per_page=1000');
  const users = Array.isArray(page) ? page : (page?.users ?? []);
  const found = users.find((u) => u.email === POSTMASTER_EMAIL);
  if (found) return found.id;
  const created = await sb('/auth/v1/admin/users', {
    method: 'POST',
    body: {
      email: POSTMASTER_EMAIL,
      password: randomBytes(32).toString('hex'),
      email_confirm: true,
      user_metadata: { postmaster: true },
    },
  });
  console.log('Created the Postmaster account.');
  return created.id;
}

/** Checks the model's text and adds the sign-off. Throws if the letter should not be sent. */
export function finishBody(raw) {
  const body = raw.replace(/[\s—–-]*Sea Scroll Postmaster \(AI\)\s*$/i, '').trim();
  if (body.length < 40) throw new Error('Gemini returned too little text');
  if (body.length > 900) throw new Error('Gemini returned too much text');
  if (/https?:\/\/|www\.|@|\d{7,}/i.test(body)) throw new Error('letter had a link, handle or long number, so it was dropped');
  return `${body}\n\n${SIGN_OFF}`;
}

async function writeLetter(letter) {
  const modes = [...new Set(letter.legs.map((l) => l.transport))]
    .map((t) => (t === 'pigeon' ? 'pigeon over land' : 'sea scroll over water'))
    .join(', then ');
  const hours = Math.round((letter.arriveAt - letter.departAt) / HOUR_MS);
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [
          {
            role: 'user',
            parts: [{ text: `Leaving ${letter.originName} for ${letter.destName}. Travel: ${modes}, about ${hours} hours. Write the letter.` }],
          },
        ],
        generationConfig: { temperature: 0.9, maxOutputTokens: 400 },
      }),
    },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini failed (${res.status}): ${String(data.error?.message ?? '').slice(0, 300)}`);
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('').trim();
  return finishBody(text);
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function runOnce(planner, pm) {
  const since = new Date(Date.now() - 24 * HOUR_MS).toISOString();
  const sent = await sb(`/rest/v1/letters?select=id&sender_id=eq.${pm}&created_at=gte.${encodeURIComponent(since)}`);
  if (sent.length >= PER_DAY) {
    console.log(`Daily cap reached (${sent.length}/${PER_DAY}). Skipping this run.`);
    return;
  }
  const mode = pick(['pigeon', 'scroll']);
  const letter = planner.sendLetter({
    owner: 'other',
    senderName: POSTMASTER_NAME,
    text: '',
    origin: pick(planner.NODES),
    mode,
    departAt: Date.now(),
  });
  if (!letter) {
    console.log('No route from that place this time.');
    return;
  }
  const text = await writeLetter(letter);
  const id = await sb('/rest/v1/rpc/postmaster_send', {
    method: 'POST',
    body: {
      p_sender: pm,
      p_origin: letter.originId,
      p_dest: letter.destId,
      p_legs: planner.legsToWire(letter.legs),
      p_depart: new Date(letter.departAt).toISOString(),
      p_arrive: new Date(letter.arriveAt).toISOString(),
      p_body: text,
    },
  });
  console.log(`Sent ${id}: ${letter.originName} to ${letter.destName} by ${mode}.`);
}

async function main() {
  requireConfig();
  const loop = process.argv.includes('--loop');
  const planner = await loadPlanner();
  const pm = await postmasterId();
  const tick = () => runOnce(planner, pm).catch((e) => console.error(`Skipped this run: ${e.message}`));
  await tick();
  if (loop) setInterval(tick, EVERY_MIN * 60_000);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();
