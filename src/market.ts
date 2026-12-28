// $MEME's moods: how its P/E drifts between calm, bubbles and hangovers, and what the server does to it.
//
// Every move is a fair gamble. A boom climbs just fast enough to pay for its chance of popping, and a
// slump sinks just enough to pay for its rallies. So moods and signals change how the price moves, not
// what it's worth on average, and even a player who knew them all could only trade on the pull back to
// ANCHOR. Rolls come from the caller at the moment they matter: nothing stored gives the future away.
import type { BadgeKey } from './game.ts';
import { WORDS } from './words.ts';

/** What the market listens to, as the tabloids put it. What each one does is drawn per server and redrawn at random. */
export const SIGNALS: Record<BadgeKey | 'buys' | 'sells' | 'chatter' | 'reactions', string> = {
  work: 'unpaid overtime', buildings: 'reckless construction', dailies: 'free money', donations: 'suspicious charity',
  printers: 'the money printer', checks: 'stimulus checks', bosses: 'boss fights', heists: 'organized crime',
  busts: 'incompetent burglars', yolos: 'lottery fever', rekt: 'sore losers', jackpots: 'a jackpot winner',
  trades: 'profit takers', buys: 'people buying $MEME', sells: 'paper hands', chatter: 'all the talking', reactions: 'emoji reactions',
};
export type Signal = keyof typeof SIGNALS;
const KEYS = Object.keys(SIGNALS) as Signal[];

type Mood = 'calm' | 'buildup' | 'mania' | 'hangover' | 'recovery';
/** `lean` tilts the next move, `odds` favors booms over busts, `swing` changes how wild it all is. */
type Dial = 'lean' | 'odds' | 'swing';
/** A surprise waiting for a lucky price, two signals at once, or a signal at one hour of the day. */
type Omen = { sleep: number } & ({ number: number } | { signals: [Signal, Signal] } | { signals: [Signal]; hour: number });

export interface Market {
  mood: Mood;
  /** Ticks since the mood began, the log froth it began at, and how violent it is. */
  age: number;
  base: number;
  force: number;
  wiring: Partial<Record<Signal, { dial?: Dial; weight: number }>>;
  /** How often each player did each thing since the last tick. The channel's own signals carry counts without names. */
  heard: Partial<Record<Signal, Record<string, number>>>;
  /** How loud each signal has been lately; only more than that moves the market. */
  usual: Partial<Record<Signal, number>>;
  omens: Omen[];
  /** An omen that waits for someone in the channel to say a word. Only whether it was said is kept. */
  password?: { word: string; sleep: number; said: boolean };
  /** Tick the channel was last read in. */
  listened: number;
}
type Rand = () => number;

/** The part of the P/E that's solid. Moods only move the froth above it, so a slump never makes dividends a steal. */
export const SOLID = 9;
/** The froth drifts back to this. It's more than the listing P/E has, to make up for the bigger swings. */
const ANCHOR = 20;
const REVERSION = 0.003;
/** Chance per tick that a signal's effect, or an omen, is redrawn: two days on average. */
const REWIRE = 1 / 192;
/** One player alone moves a signal a third of the way at most; it takes a crowd to go further. */
const CROWD = 2;
const HABIT = 0.1;
const OMENS = 3;
const LUCKY = [42, 67, 69, 111, 123, 222, 234, 314, 333, 404, 420, 444, 555, 666, 777, 888, 911];
const MANIA_HEIGHT = 0.35;
/** Chances that the press reports a change of mood, and gets it wrong. */
const PRESS = 0.6;
const WRONG = 0.25;

export const freshMarket = (): Market => ({ mood: 'calm', age: 0, base: 0, force: 1, wiring: {}, heard: {}, usual: {}, omens: [], listened: 0 });

export function hear(m: Market, signal: Signal, who: string) {
  const heard = (m.heard[signal] ??= {});
  heard[who] = (heard[who] ?? 0) + 1;
}

/** The word to listen for in the channel, if the market is waiting on one. */
export const listeningFor = ({ password }: Market) => (password && !password.sleep ? password.word : undefined);

const pick = <T>(from: readonly T[], rand: Rand) => from[Math.floor(rand() * from.length)];
const clamp = (x: number) => Math.max(-1, Math.min(1, x));

/** Jumps by `jump` (in logs) with chance `chance`, and otherwise drifts the other way by just enough to be fair. */
const gamble = (chance: number, jump: number, roll: number) =>
  roll < chance ? Math.exp(jump) : (1 - chance * Math.exp(jump)) / (1 - chance);
/** A small random move either way that averages to no change. */
const jitter = (size: number, rand: Rand) => Math.exp(size * (rand() + rand() - 1)) / (Math.sinh(size / 2) / (size / 2)) ** 2;

/** How far the froth is drawn back to its anchor in a tick: the only move that isn't a fair gamble. */
export const pull = (froth: number) => (ANCHOR / froth) ** REVERSION;

function wire(rand: Rand) {
  const dial = pick<Dial | undefined>([undefined, undefined, undefined, 'lean', 'lean', 'lean', 'odds', 'odds', 'swing'], rand);
  return { dial, weight: (0.6 + 0.9 * rand()) * (rand() < 0.5 ? -1 : 1) };
}

/** Omens sleep for a while first, so they can't be farmed. */
const nap = (rand: Rand) => Math.floor(500 * rand());
const drawPassword = (rand: Rand) => ({ word: pick(WORDS, rand), sleep: nap(rand), said: false });
function drawOmen(rand: Rand): Omen {
  const sleep = nap(rand);
  const kind = rand();
  if (kind < 0.3) return { sleep, number: pick(LUCKY, rand) };
  const signal = pick(KEYS, rand);
  if (kind < 0.7) return { sleep, signals: [signal, pick(KEYS.filter((key) => key !== signal), rand)] };
  return { sleep, signals: [signal], hour: Math.floor(24 * rand()) };
}

function enter(m: Market, mood: Mood, froth: number, rand: Rand) {
  // A mania keeps climbing from where its build-up began.
  Object.assign(m, mood === 'mania' ? { mood } : { mood, age: 0, base: Math.log(froth), force: 0.5 + 1.2 * rand() });
}

/** Move the P/E one tick on. `price` is what players see, for omens; news comes without it. */
export function stepMarket(m: Market, pe: number, price: number, hour: number, rand: Rand): { pe: number; news?: string } {
  const dials = { lean: 0, odds: 0, swing: 0 };
  let cause: Signal | undefined;
  let loudest = 0;
  for (const key of KEYS) {
    if (!m.wiring[key] || rand() < REWIRE) m.wiring[key] = wire(rand);
    const { dial, weight } = m.wiring[key];
    const people = Object.values(m.heard[key] ?? {}).reduce((sum, n) => sum + 1 - 2 ** -n, 0);
    const usual = m.usual[key] ?? 0;
    const loud = people / (people + CROWD);
    m.usual[key] = usual + (loud - usual) * HABIT;
    if (!dial || loud <= usual) continue;
    const effect = weight * (loud - usual);
    dials[dial] += effect;
    if (Math.abs(effect) > loudest) [cause, loudest] = [key, Math.abs(effect)];
  }
  const lean = clamp(dials.lean);
  const odds = clamp(dials.odds);
  const swing = 2 ** clamp(dials.swing);

  const before = m.mood;
  const froth = Math.max(0.5, pe - SOLID);
  const height = Math.max(0, Math.log(froth) - m.base);
  const roll = rand();
  let move = 1;
  let popped = false;
  m.age++;
  if (m.mood === 'calm') {
    if (roll < 0.05 * (1 + Math.abs(odds))) enter(m, rand() < 0.65 + 0.35 * odds ? 'buildup' : 'hangover', froth, rand);
  } else if (m.mood === 'buildup' || m.mood === 'mania') {
    // Likelier to pop the longer and higher it goes, which also makes the climb steeper.
    const chance = Math.min(0.12, m.force * (0.004 + 0.0008 * m.age + 0.05 * height) * Math.exp(-odds));
    move = gamble(chance, -(0.25 + 0.65 * height) * (0.6 + 0.8 * rand()), roll);
    popped = roll < chance;
    if (popped) enter(m, rand() < 0.2 + height ? 'hangover' : 'calm', froth * move, rand);
    else if (rand() < 0.25 * (height - 0.6)) enter(m, 'hangover', froth, rand); // sometimes the air just leaks out
    else if (height > MANIA_HEIGHT) enter(m, 'mania', froth, rand);
  } else if (m.mood === 'hangover') {
    const chance = 0.06 * m.force;
    move = gamble(chance, 0.08 + 0.2 * rand(), roll);
    if (roll < chance ? rand() < 0.5 + 0.3 * odds : rand() < 0.02) enter(m, rand() < 0.7 ? 'recovery' : 'calm', froth, rand);
  } else {
    const chance = 0.04 * m.force;
    move = gamble(chance, -0.06 - 0.12 * rand(), roll);
    if (roll < chance) enter(m, 'hangover', froth, rand);
    else if (rand() < 0.03) enter(m, rand() < 0.4 + 0.3 * odds ? 'buildup' : 'calm', froth, rand);
  }

  const after = froth * pull(froth) * move * gamble(0.1, -0.3 * lean, rand()) *
    jitter({ calm: 0.045, buildup: 0.05, mania: 0.1, hangover: 0.08, recovery: 0.05 }[before] * swing, rand);

  const omen = tickOmens(m, price, hour, rand);
  if (omen) enter(m, pick(['buildup', 'hangover', 'recovery', m.mood], rand), after, rand);
  m.heard = {};
  const next = SOLID + after;

  if (popped) return { pe: next, news: `💥 **${height > MANIA_HEIGHT ? '$MEME bubble pops' : '$MEME stumbles'}**, down ${Math.round((1 - next / pe) * 100)}% in minutes.${blame(cause, rand)}` };
  if (omen) return { pe: next, news: omen };
  if (m.mood === before || rand() > PRESS) return { pe: next };
  return { pe: next, news: pick(HEADLINES[rand() < WRONG ? pick(MOOD_NAMES, rand) : m.mood], rand) + blame(cause, rand) };
}

function tickOmens(m: Market, price: number, hour: number, rand: Rand): string | undefined {
  while (m.omens.length < OMENS) m.omens.push(drawOmen(rand));
  let news: string | undefined;
  m.omens = m.omens.map((omen) => {
    if (omen.sleep) return { ...omen, sleep: omen.sleep - 1 };
    if (rand() < REWIRE) return drawOmen(rand);
    if (news) return omen;
    if ('number' in omen) {
      if (Math.floor(price) !== omen.number) return omen;
      news = pick(LUCKY_LINES, rand).replaceAll('#', String(omen.number));
    } else {
      if (!omen.signals.every((s) => m.heard[s]) || ('hour' in omen && omen.hour !== hour)) return omen;
      news = pick(OMEN_LINES, rand).replaceAll('#', omen.signals.map((s) => SIGNALS[s]).join(' and '));
    }
    return drawOmen(rand);
  });
  m.password ??= drawPassword(rand);
  if (m.password.sleep) m.password.sleep--;
  else if (m.password.said || rand() < REWIRE) {
    if (m.password.said) news ??= pick(PASSWORD_LINES, rand);
    m.password = drawPassword(rand);
  }
  return news;
}

/** The tabloids name a culprit: about half the time the loudest one, otherwise anyone. */
const blame = (cause: Signal | undefined, rand: Rand) =>
  rand() < 0.4 ? '' : ` Analysts ${pick(['blame', 'credit', 'point to', 'suspect'], rand)} ${SIGNALS[cause && rand() < 0.5 ? cause : pick(KEYS, rand)]}.`;

const HEADLINES: Record<Mood, string[]> = {
  calm: [
    '😴 **$MEME does nothing.** Experts baffled.',
    '🥱 **$MEME trader takes up knitting.**',
    '🧘 **Volatility cancelled,** say people who have been wrong before.',
  ],
  buildup: [
    "📈 **$MEME is 'just getting started',** says man holding $MEME.",
    '👀 **Smart money is circling $MEME.** Dumb money too.',
    '🗞️ **Analyst raises $MEME target,** declines to show the math.',
    '🐂 **Bulls spotted near $MEME.** Fences inadequate.',
  ],
  mania: [
    '🚀 **$MEME CANNOT GO DOWN,** says barber.',
    '🦷 **Dentist quits to trade $MEME.** Patients mid-filling.',
    '🏎️ **Waiting list for yellow supercars hits nine years** as $MEME soars.',
    '🧠 **"This time is different,"** says everyone, again.',
  ],
  hangover: [
    '🐻 **$MEME holders ask to speak to a manager.**',
    "🧻 **$MEME 'fundamentally fine',** says sweating man.",
    '🪦 **Former $MEME millionaire back at the fryer.**',
    '📉 **"I was always in it for the technology,"** say $MEME holders.',
  ],
  recovery: [
    '🌱 **Green shoots at $MEME.** May be mold.',
    '🩹 **$MEME out of intensive care,** asks for its phone.',
    '🕯️ **Chart wizard sees a cup, a handle and his late grandfather.**',
  ],
};
const MOOD_NAMES = Object.keys(HEADLINES) as Mood[];
const LUCKY_LINES = [
  '🔮 **$MEME touches #.** Numerologists refuse to elaborate.',
  '🎱 **$MEME hits # and somebody, somewhere, says "nice".**',
  '🛸 **# on the ticker,** # on the clock, # geese on the lawn.',
];
const OMEN_LINES = [
  '🐈‍⬛ **A black cat walks across the trading floor** right after #.',
  '🌕 **The moon looks bigger than usual.** Locals cite #.',
  '🦆 **All the ducks left the pond at once.** Witnesses mention #.',
  '🕰️ **Every clock in the guild stops.** Investigators look into #.',
  '🐙 **Octopus that called the last crash picks a new box** after #.',
];
const PASSWORD_LINES = [
  '🤫 **Somebody said the magic word.** Nobody will say which.',
  '🦜 **Trading floor parrot repeats something it overheard.** Brokers go pale.',
  '📻 **Strange broadcast interrupts the market report.** It was one word.',
];
