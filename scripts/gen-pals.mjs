// Builds the 200 AI pen pals from the place list. Deterministic: same output every run.
// Output: src/data/pals.json (used by the app) and supabase/seed/ai_pals.sql (used by the server).
// Every pal is an AI and is labelled as one everywhere it appears.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const places = JSON.parse(fs.readFileSync(path.join(root, 'src/data/places.json'), 'utf8'));

let s = 20261209;
const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
const pick = (a) => a[Math.floor(rnd() * a.length)];

const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
function km(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Spread 200 pals around the world: always take the place farthest from those already chosen,
// with a little randomness so big regions still get several pals.
const chosen = [places.findIndex((p) => p.name === 'Lisbon')];
const minDist = places.map((p) => km(p, places[chosen[0]]));
while (chosen.length < 200) {
  let best = -1;
  let bestScore = -1;
  for (let i = 0; i < places.length; i++) {
    if (chosen.includes(i)) continue;
    const score = minDist[i] * (0.65 + rnd() * 0.7);
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  chosen.push(best);
  for (let i = 0; i < places.length; i++) minDist[i] = Math.min(minDist[i], km(places[i], places[best]));
}

const REGION = {
  anglo: ['United States', 'United Kingdom', 'Canada', 'Australia', 'New Zealand', 'Ireland'],
  latin: ['Mexico', 'Brazil', 'Argentina', 'Chile', 'Peru', 'Colombia', 'Venezuela', 'Ecuador', 'Bolivia', 'Uruguay', 'Paraguay', 'Spain', 'Portugal', 'Cuba', 'Dominican Republic', 'Guatemala', 'Honduras', 'Nicaragua', 'Costa Rica', 'Panama', 'El Salvador', 'Puerto Rico'],
  westEu: ['France', 'Germany', 'Italy', 'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Iceland', 'Luxembourg', 'Malta', 'Greece', 'Cyprus'],
  eastEu: ['Poland', 'Russia', 'Ukraine', 'Czech Republic', 'Czechia', 'Slovakia', 'Hungary', 'Romania', 'Bulgaria', 'Serbia', 'Croatia', 'Slovenia', 'Bosnia and Herzegovina', 'Belarus', 'Lithuania', 'Latvia', 'Estonia', 'Moldova', 'Albania', 'North Macedonia', 'Montenegro', 'Georgia', 'Armenia', 'Kazakhstan', 'Uzbekistan'],
  mena: ['Egypt', 'Morocco', 'Algeria', 'Tunisia', 'Libya', 'Saudi Arabia', 'United Arab Emirates', 'Qatar', 'Oman', 'Yemen', 'Jordan', 'Lebanon', 'Syria', 'Iraq', 'Kuwait', 'Bahrain', 'Turkey', 'Iran', 'Israel', 'Palestine', 'Azerbaijan'],
  southAsia: ['India', 'Sri Lanka', 'Nepal', 'Bhutan'],
  southAsiaM: ['Pakistan', 'Bangladesh', 'Maldives', 'Afghanistan'],
  eastAsia: ['China', 'Japan', 'South Korea', 'Taiwan', 'Mongolia', 'Hong Kong'],
  seAsia: ['Indonesia', 'Philippines', 'Vietnam', 'Thailand', 'Malaysia', 'Singapore', 'Myanmar', 'Cambodia', 'Laos', 'Brunei', 'Timor-Leste', 'Papua New Guinea'],
};
const NAMES = {
  anglo: ['Maya', 'Jordan', 'Ellie', 'Noah', 'Riley', 'Ava', 'Leo', 'Harper', 'Finn', 'Zoe', 'Theo', 'Isla', 'Kai', 'Ruby', 'Ezra', 'Sadie'],
  latin: ['Valentina', 'Mateo', 'Camila', 'Santi', 'Lucía', 'Thiago', 'Isa', 'Diego', 'Bruna', 'Joaquín', 'Sofía', 'Rafa', 'Marina', 'Gabo', 'Inês', 'Tomás'],
  westEu: ['Léa', 'Lukas', 'Giulia', 'Sander', 'Elin', 'Matteo', 'Clara', 'Jonas', 'Freya', 'Nico', 'Amélie', 'Emil', 'Chiara', 'Oskar', 'Sofia', 'Daan'],
  eastEu: ['Zofia', 'Artem', 'Ana', 'Mila', 'Dmitri', 'Katya', 'Luka', 'Nika', 'Petra', 'Bogdan', 'Aliya', 'Marek', 'Irina', 'Timur', 'Vesna', 'Aru'],
  mena: ['Layla', 'Omar', 'Yasmin', 'Karim', 'Noor', 'Selin', 'Amir', 'Dina', 'Yusuf', 'Rania', 'Emre', 'Salma', 'Tariq', 'Hana', 'Zayn', 'Mira'],
  southAsia: ['Aanya', 'Arjun', 'Zara', 'Rohan', 'Ishita', 'Kabir', 'Meher', 'Dev', 'Ayesha', 'Vihaan', 'Tanvi', 'Farhan', 'Nila', 'Aarav', 'Sana', 'Kiran'],
  southAsiaM: ['Ayesha', 'Hamza', 'Zara', 'Bilal', 'Mahnoor', 'Fahad', 'Sana', 'Usman', 'Nusrat', 'Rafi', 'Iqra', 'Arif', 'Hira', 'Saad', 'Tahmina', 'Zaid'],
  eastAsia: ['Aiko', 'Haruto', 'Ji-woo', 'Min-jun', 'Mei', 'Wei', 'Yuna', 'Ren', 'Seo-yeon', 'Hao', 'Sakura', 'Jun', 'Lin', 'Daichi', 'Hye-jin', 'Tian'],
  seAsia: ['Putri', 'Bayu', 'Linh', 'Minh', 'Ploy', 'Arif', 'Mika', 'Rizal', 'Thao', 'Nadia', 'Kiet', 'Dewi', 'Paolo', 'Nur', 'Bea', 'Somchai'],
  africa: ['Amara', 'Kwame', 'Zawadi', 'Tunde', 'Nia', 'Sipho', 'Ayo', 'Fatou', 'Kofi', 'Imani', 'Thabo', 'Adaeze', 'Jabari', 'Wanjiru', 'Moussa', 'Lindiwe'],
  pacific: ['Moana', 'Tama', 'Leilani', 'Sione', 'Mele', 'Koa', 'Ana', 'Tevita'],
};
const AFRICA = ['Nigeria', 'Kenya', 'Ghana', 'South Africa', 'Ethiopia', 'Tanzania', 'Uganda', 'Senegal', 'Ivory Coast', "Côte d'Ivoire", 'Cameroon', 'Angola', 'Mozambique', 'Zambia', 'Zimbabwe', 'Rwanda', 'Madagascar', 'Mali', 'Niger', 'Chad', 'Sudan', 'South Sudan', 'Somalia', 'DR Congo', 'Congo', 'Gabon', 'Namibia', 'Botswana', 'Malawi', 'Benin', 'Togo', 'Burkina Faso', 'Guinea', 'Sierra Leone', 'Liberia', 'Mauritania', 'Eritrea', 'Djibouti', 'Mauritius', 'Cape Verde', 'Gambia', 'Lesotho', 'Eswatini', 'Burundi', 'Central African Republic', 'Equatorial Guinea', 'Guinea-Bissau', 'Seychelles', 'Comoros'];
function regionOf(country) {
  for (const [r, list] of Object.entries(REGION)) if (list.includes(country)) return r;
  if (AFRICA.includes(country)) return 'africa';
  return 'pacific';
}

const INTERESTS = ['film photography', 'street food', 'football', 'anime', 'skating', 'thrifting', 'k-pop', 'astronomy', 'hiking', 'baking', 'chess', 'sketching', 'surfing', 'indie music', 'video games', 'poetry', 'cricket', 'basketball', 'plants', 'cats', 'birdwatching', 'journaling', 'cooking', 'cycling', 'fashion', 'old maps', 'learning languages', 'night markets', 'dance', 'coding', 'fishing', 'stand-up comedy', 'tea', 'coffee', 'rock climbing', 'volleyball', 'crochet', 'museums', 'rain', 'sunsets'];
const VIBES = [
  'chaotic and funny, lots of lowercase and "lmao"',
  'soft and thoughtful, writes like a diary',
  'hype energy, many exclamation marks and emojis',
  'dry humour, short sentences',
  'curious, asks lots of questions',
  'cozy and warm, talks about small daily things',
  'dramatic storyteller, everything is an adventure',
  'chill and laid back, "ngl" and "fr" a lot',
];

const pals = chosen.map((idx, n) => {
  const p = places[idx];
  const region = regionOf(p.country);
  const interests = [];
  while (interests.length < 3) {
    const i = pick(INTERESTS);
    if (!interests.includes(i)) interests.push(i);
  }
  return {
    id: `ai-${String(n + 1).padStart(3, '0')}`,
    name: pick(NAMES[region]),
    age: 18 + Math.floor(rnd() * 12),
    place: { name: p.name, country: p.country, lat: p.lat, lng: p.lng },
    interests,
    vibe: pick(VIBES),
    isAi: true,
  };
});

fs.writeFileSync(path.join(root, 'src/data/pals.json'), JSON.stringify(pals));
fs.mkdirSync(path.join(root, 'supabase/seed'), { recursive: true });
const esc = (t) => String(t).replace(/'/g, "''");
const rows = pals
  .map(
    (a) =>
      `('${a.id}','${esc(a.name)}',${a.age},'${esc(a.place.name)}','${esc(a.place.country)}',${a.place.lat},${a.place.lng},array[${a.interests.map((i) => `'${esc(i)}'`).join(',')}],'${esc(a.vibe)}')`,
  )
  .join(',\n');
fs.writeFileSync(
  path.join(root, 'supabase/seed/ai_pals.sql'),
  `-- Generated by scripts/gen-pals.mjs. The 200 AI pen pals. Every one is labelled AI in the app.\n` +
    `insert into public.ai_pals (id, name, age, place_name, country, lat, lng, interests, vibe) values\n${rows}\n` +
    `on conflict (id) do update set name = excluded.name, age = excluded.age, place_name = excluded.place_name,\n` +
    `  country = excluded.country, lat = excluded.lat, lng = excluded.lng, interests = excluded.interests, vibe = excluded.vibe;\n`,
);
const countries = new Set(pals.map((p) => p.place.country));
console.log(`${pals.length} AI pen pals in ${countries.size} countries`);

// The place list, for naming where letters land on the server.
fs.writeFileSync(
  path.join(root, 'supabase/seed/places.sql'),
  `-- Generated by scripts/gen-pals.mjs from src/data/places.json.\ntruncate public.places restart identity;\ninsert into public.places (name, country, lat, lng) values\n` +
    places.map((p) => `('${esc(p.name)}','${esc(p.country)}',${p.lat},${p.lng})`).join(',\n') +
    ';\n',
);
