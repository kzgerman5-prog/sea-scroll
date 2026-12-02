// Generates simulated-sender letters: at least two paragraphs, typos, and some Gen Z slang.

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

const OPENERS = [
  'hey stranger,',
  'hiii!!',
  'dear whoever finds this,',
  'hello from the other side of the map,',
  'ok so this is random but',
  'to the person holding this paper,',
  'yo,',
  'hello hello',
  'dear future friend,',
  'so um',
];

const SENTENCES = [
  'the rain here finally stopped and the bakery on the corner smells like cardamom again',
  'i have been trying to learn to whistle with two fingers and my neighbours are not impressed',
  'my grandma used to write letters like this and i found her old stamps in a shoebox last week',
  'the night market was loud tonight and a man sold me a paper lantern that he swore would find its way home',
  'i have been counting ships from the pier all week and i think its eleven so far',
  'my cat knocked a whole mug of tea onto my notes and now the ink is a map of nowhere',
  'there is a dog at the bus stop who waits for the 7:40 every single morning like it owes him money',
  'the sky is doing that orange thing again and i keep stopping in the middle of the street to look at it',
  'i tried to make my mums recipe and it came out like a sad soup but i ate all of it anyway',
  'my flatmate keeps putting oat milk in my tea and i am starting to think it is a personality test',
  'i finally finished that book everyone kept recommending and i cried on the bus which was embarrassing',
  'the power went out during the storm so we played cards by a candle and i lost every single round',
  'someone left a bag of mangoes on my doorstep with no note and i have decided it was a sign',
  'i walked to the sea today with no plan and my shoes are full of sand and i do not regret it',
  'the market lady gave me an extra chilli for free and now i am scared to go back in case she expects me to pay for it',
  'i keep trying to write a poem about the ferry but every line ends up being about my bus card',
];

const QUESTIONS = [
  'what does the weather look like where you are',
  'tell me one small thing that made you smile today',
  'do you have a favourite smell',
  'what is the weirdest food you have ever liked',
  'is the sea near you or is it just a rumour',
  'who taught you to write like that',
  'what would you put in a letter if you only had one line',
];

const CLOSERS = [
  'anyway write back pls',
  'ok bye',
  'sorry this got so long lol',
  'love u stranger 💌',
  'ok byeee',
  'talk soon i hope',
  'send a pigeon back if u can',
  'no pressure but i really want to know',
];

const SLANG = ['ngl', 'lowkey', 'no cap', 'fr fr', "it's giving", 'rn', 'bestie', 'vibes', 'slay', 'idk', 'lmao', 'tbh', 'lowkey'];

function slangify(sentence: string): string {
  if (Math.random() > 0.5) return sentence;
  const words = sentence.split(' ');
  words.splice(Math.floor(Math.random() * words.length), 0, pick(SLANG));
  return words.join(' ');
}

/** Occasionally swaps two letters or drops one, like a fast typist. */
function typo(word: string): string {
  if (word.length < 4 || Math.random() > 0.08) return word;
  const i = 1 + Math.floor(Math.random() * (word.length - 2));
  if (Math.random() < 0.5) return word.slice(0, i) + word[i + 1] + word[i] + word.slice(i + 2);
  return word.slice(0, i) + word.slice(i + 1);
}

function paragraph(): string {
  const count = 2 + Math.floor(Math.random() * 2);
  const parts: string[] = [];
  for (let i = 0; i < count; i++) parts.push(slangify(pick(SENTENCES)));
  return parts.join('. ').split(' ').map(typo).join(' ') + '.';
}

/** One short line for the simulated sender's chat replies. */
export function makeChatLine(): string {
  return slangify(pick(SENTENCES)) + pick(['!', '?', ' lol', '', '']);
}

export function makeLetterText(): string {
  const paras = Array.from({ length: 2 + Math.floor(Math.random() * 2) }, paragraph);
  if (Math.random() < 0.7) paras[paras.length - 1] += ` ${pick(QUESTIONS)}?`;
  const [first, ...rest] = paras;
  return [`${pick(OPENERS)} ${first}`, ...rest, pick(CLOSERS)].join('\n\n');
}
