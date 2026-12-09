// Sea Scroll AI pen pal writer (Supabase Edge Function).
// Runs every minute (pg_cron). Takes due jobs, asks Gemini to write as the pen pal, and delivers the letter.
// Every pal is an AI and the app always labels it "AI pen pal"; the prompt also tells it never to claim otherwise.
//
// Secrets (Supabase → Edge Functions → Secrets): GEMINI_API_KEY, CRON_SECRET, optional GEMINI_MODEL.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';

type Job = {
  job_id: number;
  kind: 'welcome' | 'reply';
  pal_id: string;
  pal_name: string;
  pal_age: number;
  pal_place: string;
  pal_country: string;
  pal_interests: string[];
  pal_vibe: string;
  user_pen_name: string;
  user_place: string;
  user_bio: string;
  thread_id: string | null;
  reply_body: string | null;
  reply_photos: number;
  history: { from: 'pal' | 'user'; text: string }[];
};

const MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';

function prompt(j: Job): string {
  const convo = j.history
    .filter((h) => h.text)
    .map((h) => `${h.from === 'pal' ? j.pal_name : j.user_pen_name}: ${h.text}`)
    .join('\n---\n');
  const task =
    j.kind === 'welcome'
      ? `Write a first letter to ${j.user_pen_name}, a stranger who just joined and lives in ${j.user_place}.${j.user_bio ? ` Their bio says: "${j.user_bio}".` : ''} Say hi, share one small real-feeling detail about your day in ${j.pal_place}, and ask them one question.`
      : `Write back to ${j.user_pen_name} (from ${j.user_place}). React to what they actually wrote, share something about your life in ${j.pal_place}, and ask one follow-up question.${
          j.reply_photos ? ` They attached ${j.reply_photos} photo(s) you cannot see; mention you'd love to hear what's in them.` : ''
        }\n\nTheir latest letter:\n"""${(j.reply_body ?? '').slice(0, 2000)}"""`;
  return `You are ${j.pal_name}, ${j.pal_age}, an AI pen pal character on Sea Scroll, a slow-letters app. You live in ${j.pal_place}, ${j.pal_country}.
You are into ${j.pal_interests.join(', ')}. Your writing vibe: ${j.pal_vibe}.

Style: casual Gen Z texting energy, lowercase is fine, light slang, an emoji or two, the odd small typo is fine. 60 to 160 words. Sign off with your name.
Rules you never break:
- The app shows you as an AI pen pal. If asked whether you are a bot, AI or real, say plainly that you are an AI pen pal.
- Never ask for or share contact details, social handles, links, addresses, or plans to meet.
- Nothing sexual, hateful or violent. Be kind. If the person seems to be in danger or talks about hurting themselves, be warm, say you care, and encourage them to reach out to someone they trust or a local crisis line.
- Do not invent facts about the real person.
${convo ? `\nConversation so far (oldest first):\n${convo}\n` : ''}
Task: ${task}
Reply with only the letter text.`;
}

async function write(j: Job, key: string): Promise<string | null> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt(j) }] }],
      generationConfig: { temperature: 1.0, maxOutputTokens: 400 },
    }),
  });
  if (!res.ok) {
    console.error('gemini', res.status, (await res.text()).slice(0, 300));
    return null;
  }
  const data = await res.json();
  const text: string = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
  const clean = text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '')
    .trim();
  return clean.length >= 20 ? clean.slice(0, 2000) : null;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return new Response('GEMINI_API_KEY is not set', { status: 500 });

  // Supabase provides the server key under one of these names, depending on the project's key setup.
  const serverKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY');
  if (!serverKey) return new Response('no server key in the function environment', { status: 500 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, serverKey, { auth: { persistSession: false } });
  const { data: jobs, error } = await db.rpc('claim_ai_jobs', { p_limit: 10 });
  if (error) return new Response(`claim failed: ${error.message}`, { status: 500 });

  let sent = 0;
  for (const j of (jobs ?? []) as Job[]) {
    try {
      const body = await write(j, key);
      if (!body) continue; // left for a retry (up to 5 attempts)
      const { error: e } = await db.rpc('ai_deliver', { p_job: j.job_id, p_body: body });
      if (e) console.error('deliver', j.job_id, e.message);
      else sent++;
    } catch (e) {
      console.error('job', j.job_id, String(e));
    }
  }
  return new Response(JSON.stringify({ taken: jobs?.length ?? 0, sent }), { headers: { 'content-type': 'application/json' } });
});
