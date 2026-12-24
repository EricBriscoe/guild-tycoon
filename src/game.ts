// Pure game rules. No I/O: everything takes state and a timestamp.
//
// Production is accounted lazily with a guild-wide index: `guild.idx` is the
// integral of the guild multiplier over time, so a player who last settled at
// `player.idx` has earned `player.rate * (guild.idx - player.idx)` since.

export interface Guild {
  era: number;
  progress: number;
  stars: number;
  /** Highest era any finished season reached. */
  record: number;
  ascensions: number;
  idx: number;
  lastTick: number;
  /** Sum of every player's base rate. */
  rate: number;
  projects: { level: number; funded: number }[];
  rallyUntil: number;
  rallyReadyAt: number;
  lifetime: number;
  /** Jackpot fed by lost YOLO bets. */
  pot: number;
  /** Id (its drop time) of the open stimulus check, or 0. */
  drop: number;
  /** Player whose activity triggered it; they can't claim it. */
  dropBy: string;
  /** Players who already grabbed the open check. */
  dropClaims: string[];
  /** When the next stimulus check is due, or 0 if unscheduled. */
  nextDrop: number;
  /** Seeds this guild's $MEME price history. */
  seed: number;
  /** `price` and `shares` ignore splits; `split` only scales what players see. `earnings` is per fiscal year. */
  stock: { price: number; tick: number; history: number[]; earnings: number; pe: number; shares: number; split: number };
  /** Coins from actions that $MEME hasn't reported as earnings yet. */
  unreported: number;
  /** Dividends paid per share so far, like `idx` for production. */
  dividendIdx: number;
  /** Raid boss everyone fights with Work, or null; it escapes at `until`. */
  boss: { name: string; affix: number; hp: number; maxHp: number; until: number; dmg: Record<string, number> } | null;
  /** When the next boss is due, or 0 if unscheduled. */
  nextBoss: number;
  /** Boss loot waiting for each fighter to collect on their next action. */
  loot: Record<string, number>;
  /** Weekly seasons: the current one's number and when it ends. */
  season: number;
  seasonEnds: number;
  /** Last season's winner, who holds the champion role. */
  champion: string;
  /** This season's rule twists, as indices into MUTATORS. */
  mutators: number[];
  /** The public news message currently being edited in place, and its lines. */
  feed: { token: string; id: string; at: number; lines: string[] };
}

export interface Player {
  /** Ascension count this player's progress belongs to. */
  run: number;
  coins: number;
  /** Coins earned this season; the season leaderboard ranks by it. */
  earned: number;
  /** Season `earned` belongs to. */
  season: number;
  /** Seasons won. */
  wins: number;
  lifetime: number;
  gens: number[];
  tool: number;
  rate: number;
  idx: number;
  lastWork: number;
  dailyDay: number;
  streak: number;
  seen: number;
  lastYolo: number;
  /** Last time one of this player's all-ins was announced. */
  lastYoloNews: number;
  yoloLost: number;
  heistReadyAt: number;
  shieldUntil: number;
  /** $MEME shares held, and the coins paid for them. */
  shares: number;
  invested: number;
  /** `guild.dividendIdx` when this player was last paid. */
  dividendIdx: number;
  /** Quantity selected on the Build tab. */
  buyAmount: 1 | 10 | 'max';
  /** Lifetime action counts behind badges; never reset. */
  stats: Partial<Record<BadgeKey, number>>;
  /** `stats` when this season started, so contests can count this season's actions. */
  base: Partial<Record<BadgeKey, number>>;
}

export interface Result {
  notice: string;
  announce?: string;
}

export const GENERATORS = [
  { name: 'Unpaid Intern', emoji: '🧑‍💻', cost: 15, rate: 0.1 },
  { name: 'Shitpost Farm', emoji: '🐸', cost: 100, rate: 1 },
  { name: 'Meme Mine', emoji: '⛏️', cost: 1_100, rate: 8 },
  { name: 'Copypasta Foundry', emoji: '🍝', cost: 12_000, rate: 47 },
  { name: 'Spaghetti Factory', emoji: '🏭', cost: 130_000, rate: 260 },
  { name: 'Hype Train', emoji: '🚂', cost: 1.4e6, rate: 1_400 },
  { name: 'Stonk Exchange', emoji: '📈', cost: 2e7, rate: 7_800 },
  { name: 'Money Printer', emoji: '🖨️', cost: 3.3e8, rate: 44_000 },
  { name: 'Bot Farm', emoji: '🤖', cost: 5.1e9, rate: 260_000 },
  { name: 'Influencer Mansion', emoji: '🤳', cost: 7.5e10, rate: 1.6e6 },
  { name: 'Meme Coin Rocket', emoji: '🚀', cost: 1e12, rate: 1e7 },
  { name: 'Simulation Server', emoji: '🖥️', cost: 1.4e13, rate: 6.5e7 },
];
const GEN_GROWTH = 1.15;
export const MILESTONE = 25;

export const PROJECTS = [
  { name: 'Guildhall', emoji: '🏛️', effect: '+25% production per level', cost: 2_000, growth: 8 },
  { name: 'Forge', emoji: '🔨', effect: 'stronger Work swings for everyone', cost: 1_000, growth: 8 },
  { name: 'Beacon', emoji: '🗼', effect: '+0.5× money printer strength per level', cost: 10_000, growth: 8 },
];

const ERAS = [
  ['🪵', 'Stick'], ['🪨', 'Stone'], ['🥉', 'Bronze'], ['⚒️', 'Iron'], ['🚂', 'Steam'], ['💡', 'Electric'],
  ['⚛️', 'Atomic'], ['💾', 'Digital'], ['🚀', 'Space'], ['🌟', 'Stellar'], ['🌌', 'Galactic'], ['🧿', 'Quantum'],
  ['🕳️', 'Singularity'], ['🌀', 'Multiverse'], ['🦍', 'Ape'], ['💎', 'Diamond'], ['🌙', 'Moon'], ['🪐', 'Saturn'],
  ['☀️', 'Dyson'], ['🧬', 'Synthetic'], ['🤖', 'Machine'], ['🧠', 'Galaxy Brain'], ['🐉', 'Mythic'], ['🏛️', 'Olympian'],
  ['⏳', 'Chrono'], ['🌈', 'Prismatic'], ['🎲', 'Probability'], ['🧊', 'Absolute Zero'], ['🔥', 'Heat Death'], ['🥚', 'Cosmic Egg'],
  ['👁️', 'Omniscient'], ['📜', 'Ascended'], ['🌊', 'Infinite'], ['🪞', 'Mirror'], ['🎭', 'Simulation'], ['🐸', 'Final Meme'],
];
const TOOLS = ['Bare Hands', 'Wooden Mallet', 'Iron Hammer', 'Steel Toolkit', 'Power Drill', 'Laser Cutter', 'Nanoforge'];
const RANKS = ['Lurker', 'Shitposter', 'Memelord', 'Degenerate', 'Whale', 'Magnate', 'Tycoon', 'Legend'];
const WORK_LINES = ['⚒️', '🐸 Posted a banger.', '⛏️ Mined some fresh memes.', '🍝 Untangled the spaghetti.', '📦 Shipped it.', '🧠 Big brain move.'];
const CRIT_LINES = ['💥 **Lucky strike!**', '🚀 **To the moon!**', '🔥 **Your meme went viral!**', '💎 **Diamond hands paid off!**'];
/** The Meme Hub's own emojis. */
const EMOJI = {
  jpow: '<:jpow:1037815325716131972>',
  nfa: '<:nfa:1128462312332861461>',
  huh: '<:huh:1103385408181645382>',
  lost: '<:lost_homie:1202836143918415972>',
};

const WORK_COOLDOWN_MS = 1_000;
/**
 * Outside boss fights a swing's power grows with rest: full after 5s, banking up to 12× over a minute.
 * Swinging once a minute earns as much as mashing, so active play doesn't mean clicking to a metronome.
 */
const WORK_REST_MS = 5_000;
const WORK_BANK_MS = 60_000;
const RALLY_MS = 15 * 60_000;
const RALLY_COOLDOWN_MS = 2 * 3_600_000;
const DAY_MS = 86_400_000;
const YOLO_COOLDOWN_MS = 10_000;
const YOLO_NEWS_COOLDOWN_MS = 10 * 60_000;
const YOLO_WIN_CHANCE = 0.47;
/** Bet fraction → chance to also hit the jackpot. */
export const YOLO_BETS: Record<string, { fraction: number; jackpot: number }> = {
  '10': { fraction: 0.1, jackpot: 0.01 },
  '50': { fraction: 0.5, jackpot: 0.025 },
  all: { fraction: 1, jackpot: 0.05 },
};
const HEIST_COOLDOWN_MS = 30 * 60_000;
const HEIST_SHIELD_MS = 3_600_000;
const HEIST_CHANCE = 0.4;
const STOCK_BASE = 100;
export const STOCK_TICK_MS = 15 * 60_000;
export const STOCK_HISTORY = 24;
/**
 * $MEME is stock in the guild itself, on fast-forward: two hours is a fiscal year.
 * Its price is the guild's earnings times a P/E that wanders around the market's average.
 */
export const YEAR_HOURS = 2;
const TICKS_PER_YEAR = (YEAR_HOURS * 3_600_000) / STOCK_TICK_MS;
const PE = 22;
const PE_REVERSION = 0.003;
const PE_NOISE = 0.048;
const CRASH_CHANCE = 0.002;
const CRASH = 0.16;
/** Share of earnings paid out as dividends: about a 1.8% yield at the average P/E. */
const PAYOUT = 0.4;
/** Yearly earnings the company is worth at listing, and never less. */
const MIN_EARNINGS = 5_000;
/** Ticks for the price to catch up with production, so nobody can front-run a new era. */
const EARNINGS_TICKS = 16;
/** Ticks over which one-off income is reported, so a daily bonus or boss can't pump the price. */
const REPORTING_TICKS = 96;
/** The stock splits 10-for-1 whenever a share reaches this. */
const SPLIT_PRICE = 1_000;
const BOSS_MIN_MS = 3 * 3_600_000;
const BOSS_SPREAD_MS = 3 * 3_600_000;
const BOSS_MS = 20 * 60_000;
/** Boss HP in seconds of the whole guild's production: two or three people swinging for five to ten minutes. */
const BOSS_HP_SECONDS = 400;
const BOSS_LOOT = 2;
/** Each boss rolls one twist; the plain one changes nothing. */
export const AFFIXES = [
  { tag: '', effect: '', dmg: 1, time: 1, loot: 1, crowd: 0, bounty: 0 },
  { tag: '🛡️ Armored', effect: 'swings do half damage, but loot is ×3', dmg: 0.5, time: 1, loot: 3, crowd: 0, bounty: 0 },
  { tag: '⏱️ Enraged', effect: 'escapes in 10 minutes, but loot is ×3', dmg: 1, time: 0.5, loot: 3, crowd: 0, bounty: 0 },
  { tag: '🐉 Swarming', effect: 'every extra fighter makes everyone hit 50% harder', dmg: 1, time: 1, loot: 1, crowd: 0.5, bounty: 0 },
  { tag: '💰 Bounty', effect: 'the finishing blow pays a bounty worth its full HP', dmg: 1, time: 1, loot: 1, crowd: 0, bounty: 1 },
];
const BOSSES = ['The Rug Puller', 'Paper-Hands Pete', 'The Margin Call', 'Gas Fee Goblin', 'The Bear Market', 'FUD Hydra', 'The Exit Scammer', 'Bag Holder Prime'];
const WEEK_MS = 7 * DAY_MS;
/** Seasons end Mondays at 00:00 UTC (Sunday evening in the Americas). The epoch was a Thursday. */
const SEASON_OFFSET_MS = 4 * DAY_MS;
const DROP_MIN_MS = 3_600_000;
const DROP_SPREAD_MS = 2 * 3_600_000;
/** How long everyone has to grab a stimulus check. */
const DROP_OPEN_MS = 10 * 60_000;
/** Seasons bank stars once the guild reaches this era. */
export const STAR_ERA = 8;
/** Each star multiplies production, compounding. */
export const STAR_BONUS = 1.07;
const STARS_PER_ERA = 5;

/** Each badge has endless tiers: tier N needs `base` × 10^(N-1) of its action. */
export const BADGES = {
  work: { emoji: '⚒️', name: 'Grinder', counts: 'Work swings', base: 100 },
  buildings: { emoji: '🏗️', name: 'Landlord', counts: 'buildings bought', base: 10 },
  dailies: { emoji: '🎁', name: 'Regular', counts: 'daily bonuses', base: 1 },
  donations: { emoji: '🤝', name: 'Philanthropist', counts: 'project donations', base: 1 },
  printers: { emoji: '🖨️', name: 'Fed Chair', counts: 'money printer runs', base: 1 },
  checks: { emoji: '💸', name: 'Stimmy Collector', counts: 'stimulus checks cashed', base: 1 },
  bosses: { emoji: '⚔️', name: 'Raider', counts: 'bosses beaten', base: 1 },
  heists: { emoji: '🥷', name: 'Cat Burglar', counts: 'successful heists', base: 1 },
  busts: { emoji: '🚨', name: 'Most Wanted', counts: 'heists gone wrong', base: 1 },
  yolos: { emoji: '🎲', name: 'Degen', counts: 'YOLO wins', base: 1 },
  rekt: { emoji: '💀', name: 'Rekt', counts: 'YOLO losses', base: 1 },
  jackpots: { emoji: '🎰', name: 'Jackpot Hunter', counts: 'jackpots hit', base: 1 },
  trades: { emoji: '📈', name: 'Day Trader', counts: 'profitable $MEME sales', base: 1 },
};
export type BadgeKey = keyof typeof BADGES;
/** Production bonus per badge tier, forever. */
export const BADGE_BONUS = 0.02;

export const badgeTier = (key: BadgeKey, count = 0) =>
  count < BADGES[key].base ? 0 : Math.floor(Math.log10(count / BADGES[key].base) + 1e-9) + 1;
export const badgeTiers = (p: Player) =>
  (Object.keys(BADGES) as BadgeKey[]).reduce((sum, key) => sum + badgeTier(key, p.stats[key]), 0);
/** What wins each season rotates weekly, so the crown isn't always the heaviest clicker's. Ties go to coins earned. */
export const CONTESTS = [
  { key: 'earned', emoji: '💰', title: 'Tycoon', goal: 'coins earned' },
  { key: 'heists', emoji: '🥷', title: 'Kingpin', goal: 'successful heists' },
  { key: 'bosses', emoji: '⚔️', title: 'Raider', goal: 'bosses beaten' },
  { key: 'checks', emoji: '💸', title: 'Hustler', goal: 'stimulus checks cashed' },
] as const;
export const contest = (season: number) => CONTESTS[(season + 2) % CONTESTS.length];
export const contestScore = (season: number, score: number) =>
  contest(season).key === 'earned' ? `${fmt(score)} 🪙 earned` : `${score} ${contest(season).goal}`;

const count = (p: Player, key: BadgeKey, n = 1) => { p.stats[key] = (p.stats[key] ?? 0) + n; };

const ROMAN: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export const roman = (n: number) => ROMAN.reduce((out, [value, numeral]) => {
  for (; n >= value; n -= value) out += numeral;
  return out;
}, '');
export const badgeName = (key: BadgeKey, tier: number) => `${BADGES[key].emoji} ${BADGES[key].name} ${roman(tier)}`;

/** Badge tiers earned since `before`. Refreshes the player's rate, since every tier boosts it. */
export function newBadges(g: Guild, p: Player, before: Player['stats'], who: string): Result | undefined {
  const earned = (Object.keys(BADGES) as BadgeKey[]).filter((key) => badgeTier(key, p.stats[key]) > badgeTier(key, before[key]));
  if (!earned.length) return;
  setRate(g, p);
  const names = earned.map((key) => badgeName(key, badgeTier(key, p.stats[key])));
  const big = earned.filter((key) => badgeTier(key, p.stats[key]) >= 3).map((key) => badgeName(key, badgeTier(key, p.stats[key])));
  return {
    notice: `🏅 New badge: **${names.join(', ')}** (+${BADGE_BONUS * 100 * earned.length}% production forever)`,
    announce: big.length ? `🏅 ${who} earned **${big.join(', ')}**.` : undefined,
  };
}

/** Weekly rule twists. Each one multiplies some of these base values. */
const BASE_MODS = { work: 1, build: 1, milestone: 1, project: 1, heist: 1, heistLoot: 1, jackpot: 1, stock: 1, drops: 1, bosses: 1, bossHp: 1, rally: 1, daily: 1 };
export type Mods = typeof BASE_MODS;
export const MUTATORS: { emoji: string; name: string; effect: string; mods: Partial<Mods> }[] = [
  { emoji: '🐂', name: 'Bull Market', effect: '$MEME pays 1.5× dividends', mods: { stock: 1.5 } },
  { emoji: '🪧', name: 'General Strike', effect: 'Work pays half, buildings earn ×1.5', mods: { work: 0.5, build: 1.5 } },
  { emoji: '💪', name: 'Hustle Culture', effect: 'Work pays ×3, buildings earn ×0.75', mods: { work: 3, build: 0.75 } },
  { emoji: '⛏️', name: 'Gold Rush', effect: 'building bonuses every 15 instead of 25', mods: { milestone: 0.6 } },
  { emoji: '🚔', name: 'Crime Wave', effect: 'heists succeed 60% of the time and steal twice as much', mods: { heist: 1.5, heistLoot: 2 } },
  { emoji: '🛡️', name: 'Neighborhood Watch', effect: 'heists succeed only 20% of the time', mods: { heist: 0.5 } },
  { emoji: '🎰', name: 'Casino Week', effect: 'triple jackpot odds on every YOLO', mods: { jackpot: 3 } },
  { emoji: '👹', name: 'Boss Rush', effect: 'bosses every 1–2 hours with half the HP', mods: { bosses: 1 / 3, bossHp: 0.5 } },
  { emoji: '🚁', name: 'Helicopter Money', effect: 'stimulus checks three times as often', mods: { drops: 1 / 3 } },
  { emoji: '🖨️', name: 'Brrr Week', effect: 'the money printer runs twice as long and recharges twice as fast', mods: { rally: 2 } },
  { emoji: '🎁', name: 'Holiday Spirit', effect: 'daily bonus ×3', mods: { daily: 3 } },
  { emoji: '🏗️', name: 'Construction Boom', effect: 'guild projects cost half', mods: { project: 0.5 } },
];

export function mods(g: Guild): Mods {
  const m = { ...BASE_MODS };
  for (const i of g.mutators) for (const [k, v] of Object.entries(MUTATORS[i].mods)) m[k as keyof Mods] *= v;
  return m;
}

/** Two mutators per season, dealt from a shuffled pool so none repeats until every one has had a week. */
export function rollMutators(seed: number, season: number) {
  const n = MUTATORS.length;
  const weeks = Math.floor(n / 2);
  const key = 1e7 + Math.floor((season - 1) / weeks) * n;
  const order = MUTATORS.map((_, i) => i).sort((a, b) => noise(seed, key + a) - noise(seed, key + b));
  const k = ((season - 1) % weeks) * 2;
  return order.slice(k, k + 2);
}

export const eraName = (era: number) => {
  const e = ERAS[era - 1];
  return e ? `${e[0]} ${e[1]} Age` : `♾️ Transcendent Age ${era - ERAS.length}`;
};
export const toolName = (level: number) =>
  TOOLS[level] ?? `${TOOLS[TOOLS.length - 1]} +${level - TOOLS.length + 1}`;
export const rankName = (lifetime: number) =>
  RANKS[Math.min(RANKS.length - 1, Math.floor(Math.log10(Math.max(1, lifetime)) / 2.5))];

export const eraGoal = (era: number) => 1_000_000 * 100 ** (era - 1);
/** Seasons bank ⭐ for getting within one era of the guild record, and more for each era past it. */
export const starFloor = (g: Guild) => Math.max(STAR_ERA, g.record - 1);
export const starsFor = (g: Guild) => (g.era < starFloor(g) ? 0 : STARS_PER_ERA * (g.era - starFloor(g) + 1));
export const rallyMult = (g: Guild) => 2 + 0.5 * g.projects[2].level;
export const rallyActive = (g: Guild, now: number) => now < g.rallyUntil;
/** Production multiplier without the money printer: lump sums use this so they can't be timed into a rally. */
export const baseMultiplier = (g: Guild) => 2 ** (g.era - 1) * (1 + 0.25 * g.projects[0].level) * STAR_BONUS ** g.stars;
export const multiplier = (g: Guild, now: number) => baseMultiplier(g) * (rallyActive(g, now) ? rallyMult(g) : 1);

export const toolCost = (level: number) => 200 * 12 ** level;
export const projectCost = (g: Guild, i: number, level: number) => PROJECTS[i].cost * PROJECTS[i].growth ** level * mods(g).project;
/** Buildings per output doubling this season. */
export const milestone = (g: Guild) => Math.round(MILESTONE * mods(g).milestone);
export const genOutput = (g: Guild, k: number, count: number) => GENERATORS[k].rate * 2 ** Math.floor(count / milestone(g)) * mods(g).build;
export const genCost = (k: number, owned: number, n: number) =>
  (GENERATORS[k].cost * GEN_GROWTH ** owned * (GEN_GROWTH ** n - 1)) / (GEN_GROWTH - 1);
export const maxAffordable = (k: number, owned: number, coins: number) =>
  Math.max(0, Math.floor(Math.log((coins * (GEN_GROWTH - 1)) / (GENERATORS[k].cost * GEN_GROWTH ** owned) + 1) / Math.log(GEN_GROWTH) + 1e-9));
export const baseRate = (g: Guild, gens: number[]) => gens.reduce((sum, count, k) => sum + count * genOutput(g, k, count), 0);
/**
 * A swing pays a flat amount plus a slice of passive income. Tool and Forge levels grow that slice
 * by a square root, so upgrades always help but clicking can't dwarf what buildings earn.
 */
export function workPower(g: Guild, p: Player, now: number) {
  const power = (p.tool + 1) * (1 + 0.25 * g.projects[1].level);
  return (3 * power + 0.5 * Math.sqrt(power) * p.rate) * multiplier(g, now) * mods(g).work;
}

const freshStock = () => ({ price: STOCK_BASE, tick: 0, history: [], earnings: 0, pe: PE, shares: 0, split: 1 });
const freshProjects = () => PROJECTS.map(() => ({ level: 0, funded: 0 }));

export function newGuild(now: number): Guild {
  return {
    era: 1, progress: 0, stars: 0, record: 0, ascensions: 0, idx: 0, lastTick: now, rate: 0,
    projects: freshProjects(), rallyUntil: 0, rallyReadyAt: 0, lifetime: 0, pot: 0,
    drop: 0, dropBy: '', dropClaims: [], nextDrop: 0, boss: null, nextBoss: 0, loot: {}, season: 1, seasonEnds: 0, champion: '', mutators: [],
    seed: Math.floor(Math.random() * 2 ** 32), stock: freshStock(), unreported: 0, dividendIdx: 0,
    feed: { token: '', id: '', at: 0, lines: [] },
  };
}

export function newPlayer(g: Guild): Player {
  return {
    run: g.ascensions, coins: 0, earned: 0, season: g.season, wins: 0, lifetime: 0, gens: GENERATORS.map(() => 0), tool: 0,
    rate: 0, idx: g.idx, lastWork: 0, dailyDay: -1, streak: 0, seen: 0,
    lastYolo: 0, lastYoloNews: 0, yoloLost: 0, heistReadyAt: 0, shieldUntil: 0, shares: 0, invested: 0, dividendIdx: g.dividendIdx, buyAmount: 1, stats: {}, base: {},
  };
}

function checkEra(g: Guild) {
  while (g.progress >= eraGoal(g.era)) {
    g.progress -= eraGoal(g.era);
    g.era++;
  }
}

/** Advance guild production to `now`, splitting the interval wherever the multiplier changes. */
export function tick(g: Guild, now: number) {
  let t = g.lastTick;
  while (t < now) {
    const mult = multiplier(g, t);
    const end = t < g.rallyUntil && g.rallyUntil < now ? g.rallyUntil : now;
    const perSec = g.rate * mult;
    const secs = (end - t) / 1000;
    const need = eraGoal(g.era) - g.progress;
    if (perSec * secs >= need) {
      const used = need / perSec;
      g.idx += mult * used;
      g.lifetime += need;
      g.progress = eraGoal(g.era);
      checkEra(g);
      t += used * 1000;
    } else {
      g.idx += mult * secs;
      g.progress += perSec * secs;
      g.lifetime += perSec * secs;
      t = end;
    }
  }
  g.lastTick = now;
}

/** Credit a player's passive income and dividends since they last settled. Call after `tick` and `tickStock`. */
export function settle(g: Guild, p: Player) {
  if (p.season !== g.season) Object.assign(p, { season: g.season, earned: 0, base: { ...p.stats } });
  if (p.run !== g.ascensions) {
    Object.assign(p, { run: g.ascensions, coins: 0, gens: GENERATORS.map(() => 0), tool: 0, rate: 0, shares: 0, invested: 0 });
  } else {
    const gain = p.rate * (g.idx - p.idx);
    p.coins += gain;
    p.earned += gain;
    p.lifetime += gain;
    const dividends = p.shares * (g.dividendIdx - p.dividendIdx);
    earn(g, p, dividends);
    g.unreported -= dividends; // the company's own payout isn't new business
  }
  p.idx = g.idx;
  p.dividendIdx = g.dividendIdx;
}

/** Coins from an action (not passive income) count toward the era too. */
function earn(g: Guild, p: Player, amount: number) {
  p.coins += amount;
  p.earned += amount;
  p.lifetime += amount;
  g.progress += amount;
  g.lifetime += amount;
  g.unreported += amount;
  checkEra(g);
}

export function work(g: Guild, p: Player, now: number, roll: number): Result {
  if (now - p.lastWork < WORK_COOLDOWN_MS) return { notice: '⏳ Catch your breath — one swing per second.' };
  const rest = g.boss ? 1 : Math.min(now - p.lastWork, WORK_BANK_MS) / WORK_REST_MS;
  p.lastWork = now;
  count(p, 'work');
  const crit = roll < 0.04;
  const amount = workPower(g, p, now) * rest * (crit ? 10 : 1);
  earn(g, p, amount);
  const lines = crit ? CRIT_LINES : WORK_LINES;
  const at = (ms: number) => `<t:${Math.ceil((now + ms) / 1000)}:R>`;
  const tag = g.boss ? '' : (rest < 1 ? ` · 😮‍💨 ${Math.round(rest * 100)}% power` : rest > 1 ? ` · 😌 rested ×${fmt(rest)}` : '') +
    ` · 🔋 full ${at(WORK_REST_MS)}, max ×${WORK_BANK_MS / WORK_REST_MS} ${at(WORK_BANK_MS)}`;
  return { notice: `${lines[Math.floor(roll * 1e6) % lines.length]} +${fmt(amount)} 🪙${tag}` };
}

export function buyTool(p: Player): Result {
  const cost = toolCost(p.tool);
  if (p.coins < cost) return { notice: `❌ You need ${fmt(cost)} 🪙 for that.` };
  p.coins -= cost;
  p.tool++;
  return { notice: `🧰 Upgraded to **${toolName(p.tool)}**.` };
}

export function buyGen(g: Guild, p: Player, k: number, amount: number | 'max'): Result {
  const gen = GENERATORS[k];
  if (!gen) return { notice: '❌ Unknown building.' };
  const n = amount === 'max' ? maxAffordable(k, p.gens[k], p.coins) : amount;
  const cost = genCost(k, p.gens[k], n);
  if (n < 1 || p.coins < cost) return { notice: `❌ You can't afford that ${gen.name} yet.` };
  p.coins -= cost;
  p.gens[k] += n;
  count(p, 'buildings', n);
  setRate(g, p);
  return { notice: `${gen.emoji} Bought **${n}× ${gen.name}** for ${fmt(cost)} 🪙.` };
}

/** A player's base rate comes from their buildings and badges. */
export function setRate(g: Guild, p: Player) {
  const rate = baseRate(g, p.gens) * (1 + BADGE_BONUS * badgeTiers(p));
  g.rate += rate - p.rate;
  p.rate = rate;
}

/** Spend down the wallet on whichever affordable building pays back fastest, repeatedly. */
export function autoBuy(g: Guild, p: Player): Result {
  const start = p.coins;
  let bought = 0;
  for (; bought < 1000; bought++) {
    let best = -1;
    let bestValue = 0;
    for (let k = 0; k < GENERATORS.length; k++) {
      const cost = genCost(k, p.gens[k], 1);
      const value = genOutput(g, k, p.gens[k]) / cost;
      if (cost <= p.coins && value > bestValue) [best, bestValue] = [k, value];
    }
    if (best < 0) break;
    buyGen(g, p, best, 1);
  }
  if (!bought) return { notice: "❌ You can't afford any building yet." };
  return { notice: `⚡ Bought **${bought}** building${bought === 1 ? '' : 's'} for ${fmt(start - p.coins)} 🪙.` };
}

export function fund(g: Guild, p: Player, i: number, who: string): Result {
  const project = g.projects[i];
  if (!project) return { notice: '❌ Unknown project.' };
  const amount = Math.min(p.coins, projectCost(g, i, project.level) - project.funded);
  if (amount < 1) return { notice: '❌ You have nothing to donate.' };
  p.coins -= amount;
  project.funded += amount;
  count(p, 'donations');
  const notice = `🤝 Donated ${fmt(amount)} 🪙 to the ${PROJECTS[i].name}.`;
  if (project.funded < projectCost(g, i, project.level)) return { notice };
  project.level++;
  project.funded = 0;
  return {
    notice,
    announce: `${PROJECTS[i].emoji} ${who} finished funding the guild **${PROJECTS[i].name}** — now level ${project.level} (${PROJECTS[i].effect}).`,
  };
}

const nextStreak = (p: Player, day: number) => (p.dailyDay === day - 1 ? p.streak + 1 : 1);

/** Half an hour of income per streak day, up to a week. */
export function dailyAmount(g: Guild, p: Player, now: number) {
  const day = Math.floor(now / DAY_MS);
  const streak = p.dailyDay === day ? p.streak : nextStreak(p, day);
  return (300 + 1800 * p.rate) * baseMultiplier(g) * Math.min(streak, 7) * mods(g).daily;
}

export function daily(g: Guild, p: Player, now: number): Result {
  const day = Math.floor(now / DAY_MS);
  if (p.dailyDay === day) return { notice: `🎁 Already claimed — next bonus <t:${(day + 1) * 86_400}:R>.` };
  p.streak = nextStreak(p, day);
  p.dailyDay = day;
  count(p, 'dailies');
  const amount = dailyAmount(g, p, now);
  earn(g, p, amount);
  return { notice: `🎁 Daily bonus: +${fmt(amount)} 🪙 (day ${p.streak} streak).` };
}

export function rally(g: Guild, p: Player, now: number, who: string): Result {
  if (now < g.rallyReadyAt) return { notice: `🖨️ The money printer is cooling down — ready again <t:${Math.ceil(g.rallyReadyAt / 1000)}:R>.` };
  const { rally } = mods(g);
  count(p, 'printers');
  g.rallyUntil = now + RALLY_MS * rally;
  g.rallyReadyAt = now + RALLY_COOLDOWN_MS / rally;
  return {
    notice: '🖨️ Money printer go brrr.',
    announce: `${EMOJI.jpow} ${who} fired up the money printer! **×${rallyMult(g)} production** for everyone, ending <t:${Math.ceil(g.rallyUntil / 1000)}:R>. Use \`/tycoon\` to cash in.`,
  };
}

export const nextSeasonEnd = (t: number) => (Math.floor((t - SEASON_OFFSET_MS) / WEEK_MS) + 1) * WEEK_MS + SEASON_OFFSET_MS;

/**
 * Close the season: crown the top earner, bank stars for the era reached and reset the guild to Era 1.
 * Bumping `ascensions` resets each player lazily on their next settle; boss fights and loot don't carry over.
 */
export function endSeason(g: Guild, now: number, podium: { id: string; score: number }[]): string {
  const stars = starsFor(g);
  const record = g.era > g.record;
  const season = g.season + 1;
  Object.assign(g, {
    stars: g.stars + stars, record: Math.max(g.record, g.era), ascensions: g.ascensions + 1, era: 1, progress: 0, rate: 0, projects: freshProjects(), stock: freshStock(), unreported: 0, boss: null, loot: {},
    season, seasonEnds: nextSeasonEnd(now), mutators: rollMutators(g.seed, season),
  });
  const [first, ...rest] = podium;
  if (first) g.champion = first.id;
  return `🏁 **Season ${season - 1} is over!** ` +
    (first ? `🏆 <@${first.id}> is the ${contest(season - 1).emoji} ${contest(season - 1).title} champion with ${contestScore(season - 1, first.score)}` + rest.map((r, i) => `, ${['🥈', '🥉'][i]} <@${r.id}>`).join('') + '. ' : '') +
    (record ? `New guild record: Era ${g.record}! ` : '') + (stars ? `The guild banked +${stars} ⭐. ` : '') +
    `**Season ${g.season}** starts now: everyone is back to zero, ends <t:${g.seasonEnds / 1000}:R>.\n` +
    `The crown goes to the ${contest(season).emoji} **${contest(season).title}**: most ${contest(season).goal}. This week: ${mutatorList(g)}`;
}

export const mutatorList = (g: Guild) => g.mutators.map((i) => `${MUTATORS[i].emoji} **${MUTATORS[i].name}** (${MUTATORS[i].effect})`).join(' · ');

/**
 * Stimulus checks appear every few hours while someone is playing. Returns the public
 * message when `userId`'s activity triggers one.
 */
export function rollDrop(g: Guild, userId: string, now: number, roll: number): string | undefined {
  if (g.drop && now >= g.drop + DROP_OPEN_MS) g.drop = 0;
  const due = g.nextDrop > 0 && now >= g.nextDrop;
  if (g.nextDrop === 0 || due) g.nextDrop = now + (DROP_MIN_MS + roll * DROP_SPREAD_MS) * mods(g).drops;
  if (!due) return;
  Object.assign(g, { drop: now, dropBy: userId, dropClaims: [] });
  return `${EMOJI.jpow} **Stimulus check!** <@${userId}>'s hustle caught the Fed's eye. Everyone else can grab one until <t:${Math.ceil((now + DROP_OPEN_MS) / 1000)}:t>.`;
}

/** Everyone but whoever triggered a stimulus check can grab it once while it's open, for ten minutes of the whole guild's production. */
export function claimDrop(g: Guild, p: Player, id: number, userId: string, now: number): Result & { claimed: boolean } {
  if (!id || g.drop !== id || now >= id + DROP_OPEN_MS) return { claimed: false, notice: '💸 Too slow — that check expired.' };
  if (g.dropBy === userId) return { claimed: false, notice: "💸 Not yours — your hustle attracted it, but it's for the rest of the guild." };
  if (g.dropClaims.includes(userId)) return { claimed: false, notice: '💸 You already cashed this one.' };
  g.dropClaims.push(userId);
  count(p, 'checks');
  const amount = Math.max(500, g.rate * 600) * baseMultiplier(g);
  earn(g, p, amount);
  return { claimed: true, notice: `${EMOJI.jpow} <@${userId}> cashed a stimulus check: **+${fmt(amount)} 🪙**` };
}

/** Spawn a raid boss every few hours of activity. */
export function rollBoss(g: Guild, now: number, roll: number): string | undefined {
  const m = mods(g);
  const due = g.nextBoss > 0 && now >= g.nextBoss && !g.boss;
  if (g.nextBoss === 0 || due) g.nextBoss = now + (BOSS_MIN_MS + roll * BOSS_SPREAD_MS) * m.bosses;
  if (!due) return;
  const hp = Math.max(1000, g.rate * BOSS_HP_SECONDS) * baseMultiplier(g) * m.bossHp;
  const name = BOSSES[Math.floor(roll * 1e6) % BOSSES.length];
  const affix = Math.floor(roll * 1e3) % AFFIXES.length;
  const { tag, effect, time } = AFFIXES[affix];
  g.boss = { name, affix, hp, maxHp: hp, until: now + BOSS_MS * time, dmg: {} };
  return `👹 **${name}** is attacking the guild!${tag && ` It's **${tag}**: ${effect}.`} **${fmt(hp)} HP**, escapes <t:${Math.ceil(g.boss.until / 1000)}:R>. ` +
    `Every **Work** swing in \`/tycoon\` hits it. Beat it together and everyone who fought gets ${BOSS_LOOT * AFFIXES[affix].loot}× their damage back as loot.`;
}

/** Work swings damage the boss; returns news when it goes down. */
export function hitBoss(g: Guild, userId: string, amount: number, now: number): string | undefined {
  const b = g.boss;
  if (!b || now >= b.until || amount <= 0) return;
  const affix = AFFIXES[b.affix];
  b.dmg[userId] ??= 0;
  const hit = Math.min(amount * affix.dmg * (1 + affix.crowd * (Object.keys(b.dmg).length - 1)), b.hp);
  b.hp -= hit;
  b.dmg[userId] += hit;
  if (b.hp > 0) return;
  g.boss = null;
  const ranked = Object.entries(b.dmg).sort((x, y) => y[1] - x[1]);
  const loot = BOSS_LOOT * affix.loot;
  for (const [id, dmg] of ranked) g.loot[id] = (g.loot[id] ?? 0) + loot * dmg;
  g.loot[userId] += affix.bounty * b.maxHp;
  const [mvp, mvpDmg] = ranked[0];
  return `⚔️ **${b.name}** is down! ${ranked.length} fighter${ranked.length > 1 ? 's' : ''} split **${fmt(loot * b.maxHp)} 🪙**. MVP <@${mvp}> with ${Math.round((100 * mvpDmg) / b.maxHp)}% of the damage.` +
    (affix.bounty ? ` <@${userId}> landed the finishing blow for a **${fmt(affix.bounty * b.maxHp)} 🪙** bounty.` : '');
}

/** A boss that outlasts its timer escapes. */
export function tickBoss(g: Guild, now: number): string | undefined {
  const b = g.boss;
  if (!b || now < b.until) return;
  g.boss = null;
  return `💨 **${b.name}** escaped with ${Math.ceil((100 * b.hp) / b.maxHp)}% HP left. ${EMOJI.lost}`;
}

export function collectLoot(g: Guild, p: Player, userId: string): string | undefined {
  const amount = g.loot[userId];
  if (!amount) return;
  delete g.loot[userId];
  count(p, 'bosses');
  earn(g, p, amount);
  return `⚔️ Boss loot collected: **+${fmt(amount)} 🪙**`;
}

/** Deterministic uniform [0, 1) noise, so price history never has to be stored or ticked in the background. */
function noise(seed: number, n: number) {
  let x = (seed ^ Math.imul(n, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}

/** Advance $MEME to `now`, one quarter per tick. Returns news when it splits or just crashed. */
export function tickStock(g: Guild, now: number): string | undefined {
  const { stock } = g;
  const target = Math.floor(now / STOCK_TICK_MS);
  const production = g.rate * baseMultiplier(g) * YEAR_HOURS * 3600; // the money printer doesn't count
  if (!stock.shares) {
    // List at the current price, however much the guild already earns.
    const earnings = Math.max(MIN_EARNINGS, production);
    Object.assign(stock, { earnings, pe: PE, shares: (earnings * PE) / stock.price, split: 1 });
  }
  if (!stock.tick) stock.tick = target - STOCK_HISTORY; // a new listing starts with a full chart
  const { split } = stock;
  let news: string | undefined;
  for (let n = Math.max(stock.tick + 1, target - 500); n <= target; n++) {
    const reported = g.unreported / REPORTING_TICKS;
    g.unreported -= reported;
    stock.earnings = Math.max(MIN_EARNINGS, stock.earnings + (production + reported * TICKS_PER_YEAR - stock.earnings) / EARNINGS_TICKS);
    const u = noise(g.seed, 2 * n);
    const crash = u < CRASH_CHANCE;
    stock.pe *= Math.exp(PE_REVERSION * Math.log(PE / stock.pe) + (crash ? -CRASH : PE_NOISE * (u + noise(g.seed, 2 * n + 1) - 1)));
    stock.price = (stock.earnings * stock.pe) / stock.shares;
    stock.history = [...stock.history, stock.price].slice(-STOCK_HISTORY);
    g.dividendIdx += (stock.earnings * PAYOUT * mods(g).stock) / TICKS_PER_YEAR / stock.shares;
    while (stock.price / stock.split >= SPLIT_PRICE) stock.split *= 10;
    if (n === target && crash) news = `📉 **$MEME just crashed** to ${fmt(stockQuote(g).price)}. ${EMOJI.lost}`;
  }
  stock.tick = target;
  if (stock.split > split) news = `✂️ **$MEME split ${fmt(stock.split / split)}-for-1!** Shares now trade at ${fmt(stockQuote(g).price)}. ${EMOJI.nfa}`;
  return news;
}

/** What a stock page shows: split-adjusted price and earnings per share, P/E, market cap and dividend yield per fiscal year. */
export function stockQuote(g: Guild) {
  const { price, earnings, pe, shares, split } = g.stock;
  return { price: price / split, eps: earnings / shares / split, pe, cap: price * shares, yield: (PAYOUT * mods(g).stock) / pe };
}

/** Buy $MEME with a share of your coins, or sell a share of your bag. */
export function trade(g: Guild, p: Player, side: string, percent: number): Result {
  const fraction = Math.min(1, Math.max(0, percent / 100));
  const { price } = g.stock;
  if (side === 'buy') {
    const spend = p.coins * fraction;
    if (spend < 1) return { notice: "📈 You're too broke to buy the dip." };
    p.coins -= spend;
    p.shares += spend / price;
    p.invested += spend;
    return { notice: `📈 Bought ${fmt(spend)} 🪙 of $MEME at ${fmt(stockQuote(g).price)}. ${EMOJI.nfa}` };
  }
  const proceeds = p.shares * fraction * price;
  if (proceeds < 1) return { notice: '📉 You have no $MEME to sell.' };
  const profit = proceeds - p.invested * fraction;
  p.shares *= 1 - fraction;
  p.invested *= 1 - fraction;
  p.coins += proceeds;
  if (profit > 0) count(p, 'trades');
  return { notice: `${profit >= 0 ? '💰' : '🧻'} Sold for ${fmt(proceeds)} 🪙 (${profit >= 0 ? '+' : '−'}${fmt(Math.abs(profit))}).` };
}

/** Double-or-nothing on a share of your coins; half of every loss feeds the guild jackpot. */
export function yolo(g: Guild, p: Player, size: string, now: number, roll: number, jackpotRoll: number, who: string): Result {
  const { fraction, jackpot } = YOLO_BETS[size] ?? YOLO_BETS['10'];
  const odds = jackpot * mods(g).jackpot;
  if (now - p.lastYolo < YOLO_COOLDOWN_MS) return { notice: `🎲 The dealer is shuffling — try again <t:${Math.ceil((p.lastYolo + YOLO_COOLDOWN_MS) / 1000)}:R>.` };
  const bet = p.coins * fraction;
  if (bet < 1) return { notice: "🎲 You're too broke to gamble." };
  p.lastYolo = now;
  const win = roll < YOLO_WIN_CHANCE;
  if (win) {
    p.coins += bet;
    count(p, 'yolos');
  } else {
    p.coins -= bet;
    count(p, 'rekt');
    p.yoloLost += bet;
    g.pot += bet / 2;
  }
  const prize = jackpotRoll < odds ? Math.min(g.pot, bet * 50) : 0;
  p.coins += prize;
  g.pot -= prize;
  if (prize >= 1) count(p, 'jackpots');

  // One public all-in story per player every ten minutes, so a hot streak doesn't flood the channel.
  const notable = fraction === 1 && bet >= eraGoal(g.era) / 1000 && now - p.lastYoloNews >= YOLO_NEWS_COOLDOWN_MS;
  if (notable) p.lastYoloNews = now;
  let notice = win ? `🎲 **Stonks!** You won ${fmt(bet)} 🪙.` : `🎲 **Rekt.** You lost ${fmt(bet)} 🪙.`;
  let announce: string | undefined;
  if (notable) {
    announce = win
      ? `🚀 ${who} went **all in** with ${fmt(bet)} 🪙 and doubled it. ${EMOJI.nfa}`
      : `💀 ${who} went **all in** with ${fmt(bet)} 🪙 and lost everything. ${EMOJI.lost}`;
  }
  if (prize >= 1) {
    notice += ` 🎰 **JACKPOT!** +${fmt(prize)} 🪙`;
    announce = `🎰 ${who} hit the **guild jackpot** for ${fmt(prize)} 🪙! ${EMOJI.nfa}`;
  }
  return { notice, announce };
}

export const heistChance = (g: Guild) => HEIST_CHANCE * mods(g).heist;

/** Rob another player: a win takes a tenth of their coins, getting caught pays them bail. */
export function heist(g: Guild, p: Player, target: Player | undefined, now: number, roll: number, who: string, victim: string): Result {
  if (now < p.heistReadyAt) return { notice: `🥷 You're laying low — next heist <t:${Math.ceil(p.heistReadyAt / 1000)}:R>.` };
  if (!target || target.run !== g.ascensions || target.coins < 100) return { notice: `🥷 ${victim} has nothing worth stealing.` };
  if (now < target.shieldUntil) return { notice: `🚨 ${victim} is on high alert until <t:${Math.ceil(target.shieldUntil / 1000)}:t>.` };
  p.heistReadyAt = now + HEIST_COOLDOWN_MS;
  const m = mods(g);
  if (roll < heistChance(g)) {
    // Capped by the robber's own means so newcomers can't empty a whale.
    const loot = Math.min(target.coins / 10, Math.max(100, p.coins, p.rate * baseMultiplier(g) * 3600)) * m.heistLoot;
    target.coins -= loot;
    target.shieldUntil = now + HEIST_SHIELD_MS;
    count(p, 'heists');
    p.coins += loot;
    return { notice: `🥷 Clean getaway: +${fmt(loot)} 🪙`, announce: `🥷 ${who} robbed ${victim} for **${fmt(loot)} 🪙** and got away with it.` };
  }
  // At least ten minutes of income, so spending down to zero first doesn't make heists free.
  const bail = Math.min(p.coins, Math.max(p.coins / 10, p.rate * baseMultiplier(g) * 600));
  p.coins -= bail;
  target.coins += bail;
  count(p, 'busts');
  return { notice: `🚨 Busted! You paid ${fmt(bail)} 🪙 bail.`, announce: `🚨 ${who} got caught robbing ${victim} and paid them ${fmt(bail)} 🪙 in bail. ${EMOJI.huh}` };
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
export function fmt(n: number): string {
  if (n < 1000) return String(n < 100 ? Math.round(n * 10) / 10 : Math.round(n));
  const tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  return Math.floor((n / 1000 ** tier) * 100) / 100 + SUFFIXES[tier];
}
