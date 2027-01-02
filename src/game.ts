// Pure game rules. No I/O: everything takes state and a timestamp.
//
// Production is accounted lazily with a guild-wide index: `guild.idx` is the
// integral of the guild multiplier over time, so a player who last settled at
// `player.idx` has earned `player.rate * (guild.idx - player.idx)` since.
import { freshMarket, hear, stepMarket } from './market.ts';
import type { Market } from './market.ts';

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
  /** Lottery jackpot: the price of every ticket sold since someone last won. */
  pot: number;
  /** Tickets in the next draw, by player. */
  tickets: Record<string, { count: number; spent: number }>;
  /** When the next draw is due, or 0 if unscheduled. */
  nextDraw: number;
  /** Draw results waiting for each ticket holder's next action, like `loot`. */
  draws: Record<string, { wins: number; won: number; losses: number; lost: number }>;
  /** Id (its drop time) of the open stimulus check, or 0. */
  drop: number;
  /** Player whose activity triggered it; they can't claim it. */
  dropBy: string;
  /** Players who already grabbed the open check. */
  dropClaims: string[];
  /** When the next stimulus check is due, or 0 if unscheduled. */
  nextDrop: number;
  /** Seeds this guild's mutator rotation. */
  seed: number;
  /** `price` and `shares` ignore splits; `split` only scales what players see. `earnings` is per fiscal year. */
  stock: { price: number; tick: number; history: number[]; earnings: number; pe: number; shares: number; split: number };
  /** Hidden from players: what moves the P/E next. */
  market: Market;
  /** Coins from actions that $MEME hasn't reported as earnings yet. */
  unreported: number;
  /** Dividends paid per share so far, like `idx` for production. */
  dividendIdx: number;
  /** What one share has become with its dividends reinvested at each price update, and the coins that took. */
  drip: { shares: number; spent: number };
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
  /** The news has said the rules are about to change. Remove with `oldRules`. */
  rulesTold?: boolean;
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
  /** Coins lost on lottery tickets this season; the hall of shame ranks by it. */
  lost: number;
  heistReadyAt: number;
  shieldUntil: number;
  /** Mention of whoever last robbed this player, and when. */
  robber: string;
  robbedAt: number;
  /** $MEME shares held, and the coins paid for them. */
  shares: number;
  invested: number;
  /** Price update of the last sale that counted toward the badge, so splitting one sale into many doesn't. */
  soldTick: number;
  /** `guild.dividendIdx` and `guild.drip` when this player was last paid. */
  dividendIdx: number;
  dripIdx: Guild['drip'];
  /** Dividends buy more $MEME instead of landing in the wallet. */
  drip: boolean;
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
  { name: 'Forge', emoji: '🔨', effect: 'stronger Work swings', cost: 1_000, growth: 8 },
  { name: 'Beacon', emoji: '🗼', effect: '+0.5× money printer per level', cost: 10_000, growth: 8 },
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
/** Draws land on multiples of this in UTC, so one always coincides with the end of a season. */
const DRAW_MS = 4 * 3_600_000;
/** The first ticket costs this many seconds of the whole guild's income, and never less than a few swings. */
const TICKET_SECONDS = 10;
const MIN_TICKET = 20;
/** Each ticket you hold makes the next one pricier, so ten times the coins buys only about ten more. */
const TICKET_GROWTH = 1.25;
const HEIST_COOLDOWN_MS = 30 * 60_000;
const HEIST_SHIELD_MS = 3_600_000;
const HEIST_CHANCE = 0.4;
/** Extra odds against whichever mark has been away longest. */
const HEIST_AWAY_BONUS = 0.2;
const MARKS = 5;
/** A robbed mark sinks down the list, climbing back over this long so the same person isn't robbed all day. */
const MARK_REST_MS = 86_400_000;
const GRUDGE_MS = 3 * 86_400_000;
const STOCK_BASE = 100;
export const STOCK_TICK_MS = 15 * 60_000;
export const STOCK_HISTORY = 24;
/**
 * $MEME is stock in the guild itself, on fast-forward: two hours is a fiscal year.
 * Its price is the guild's earnings times a P/E that follows the market's moods.
 */
export const YEAR_HOURS = 2;
const TICKS_PER_YEAR = (YEAR_HOURS * 3_600_000) / STOCK_TICK_MS;
const PE = 22;
/** Share of earnings paid out as dividends: about a 1.8% yield at the average P/E. */
const PAYOUT = 0.4;
/** Yearly earnings the company is worth, and never less. */
const MIN_EARNINGS = 5_000;
/** $MEME lists once reported earnings reach this share of production: until then growth would make every buyer rich. */
const SETTLED = 0.85;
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
  { tag: '🛡️ Armored', effect: 'half damage, loot ×3', dmg: 0.5, time: 1, loot: 3, crowd: 0, bounty: 0 },
  { tag: '⏱️ Enraged', effect: 'escapes in 10 minutes, loot ×3', dmg: 1, time: 0.5, loot: 3, crowd: 0, bounty: 0 },
  { tag: '🐉 Swarming', effect: 'everyone hits 50% harder per extra fighter', dmg: 1, time: 1, loot: 1, crowd: 0.5, bounty: 0 },
  { tag: '💰 Bounty', effect: 'the finishing blow pays its full HP', dmg: 1, time: 1, loot: 1, crowd: 0, bounty: 1 },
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
/** Production each star adds, in percent. */
export const STAR_PERCENT = 7;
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
  yolos: { emoji: '🎟️', name: 'Degen', counts: 'lottery tickets bought', base: 1 }, // the key predates the lottery
  rekt: { emoji: '💀', name: 'Rekt', counts: 'lottery draws lost', base: 1 },
  jackpots: { emoji: '🎰', name: 'Jackpot Hunter', counts: 'jackpots won', base: 1 },
  trades: { emoji: '📈', name: 'Day Trader', counts: 'profitable $MEME sales, one per price update', base: 1 },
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
    notice: `🏅 New badge: **${names.join(', ')}** (+${BADGE_BONUS * 100 * earned.length}% production)`,
    announce: big.length ? `🏅 ${who} earned **${big.join(', ')}**.` : undefined,
  };
}

/** Weekly rule twists. Each one multiplies some of these base values. */
const BASE_MODS = { work: 1, build: 1, milestone: 1, project: 1, heist: 1, heistLoot: 1, draws: 1, stock: 1, drops: 1, bosses: 1, bossHp: 1, rally: 1, daily: 1 };
export type Mods = typeof BASE_MODS;
export const MUTATORS: { emoji: string; name: string; effect: string; mods: Partial<Mods> }[] = [
  { emoji: '🐂', name: 'Bull Market', effect: '$MEME pays 1.5× dividends', mods: { stock: 1.5 } },
  { emoji: '🪧', name: 'General Strike', effect: 'Work pays half, buildings earn ×1.5', mods: { work: 0.5, build: 1.5 } },
  { emoji: '💪', name: 'Hustle Culture', effect: 'Work pays ×3, buildings earn ×0.75', mods: { work: 3, build: 0.75 } },
  { emoji: '⛏️', name: 'Gold Rush', effect: 'buildings double every 15 instead of 25', mods: { milestone: 0.6 } },
  { emoji: '🚔', name: 'Crime Wave', effect: 'heist odds start at 60%, for double loot', mods: { heist: 1.5, heistLoot: 2 } },
  { emoji: '🛡️', name: 'Neighborhood Watch', effect: 'heist odds start at 20%', mods: { heist: 0.5 } },
  { emoji: '🎰', name: 'Casino Week', effect: 'lottery draws twice as often', mods: { draws: 0.5 } },
  { emoji: '👹', name: 'Boss Rush', effect: 'bosses every 1–2 hours, half HP', mods: { bosses: 1 / 3, bossHp: 0.5 } },
  { emoji: '🚁', name: 'Helicopter Money', effect: 'stimulus checks three times as often', mods: { drops: 1 / 3 } },
  { emoji: '🖨️', name: 'Brrr Week', effect: 'money printer runs twice as long, recharges twice as fast', mods: { rally: 2 } },
  { emoji: '🎁', name: 'Holiday Spirit', effect: 'daily bonus ×3', mods: { daily: 3 } },
  { emoji: '🏗️', name: 'Construction Boom', effect: 'projects cost half', mods: { project: 0.5 } },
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

/** Seasons ending by now still play by the old rules: 1.07× per star, compounding, and 100× per era. Remove once they have. */
const OLD_RULES_END = Date.UTC(2027, 0, 4);
export const oldRules = (g: Guild) => g.seasonEnds > 0 && g.seasonEnds <= OLD_RULES_END;
export const starMult = (g: Guild, old = oldRules(g)) => (old ? 1.07 ** g.stars : 1 + (STAR_PERCENT / 100) * g.stars);
export const rulesNotice = (g: Guild) =>
  `**From Season ${g.season + 1}, eras take longer.** Each ⭐ will add ${STAR_PERCENT}% production instead of multiplying it by 1.07, ` +
  `so ${g.stars} ⭐ will give ×${fmt(starMult(g, false))}, not ×${fmt(starMult(g))}. Stars and records stay, and this season plays on as it is.`;
/**
 * Goals start low for a new guild and rise with its stars, up to a curve where a week of play is
 * spread over the eras instead of the opening burst clearing most of them.
 */
export const eraGoal = (g: Guild) =>
  oldRules(g) ? 1e6 * 100 ** (g.era - 1) : Math.min(1e6 * 1.26 ** g.stars * 100 ** (g.era - 1), 1e10 * 18 ** (g.era - 1));
/** Seasons bank ⭐ for getting within one era of the guild record, and more for each era past it. */
export const starFloor = (g: Guild) => Math.max(STAR_ERA, g.record - 1);
export const starsFor = (g: Guild) => (g.era < starFloor(g) ? 0 : STARS_PER_ERA * (g.era - starFloor(g) + 1));
export const rallyMult = (g: Guild) => 2 + 0.5 * g.projects[2].level;
export const rallyActive = (g: Guild, now: number) => now < g.rallyUntil;
/** Production multiplier without the money printer: lump sums use this so they can't be timed into a rally. */
export const baseMultiplier = (g: Guild) => 2 ** (g.era - 1) * (1 + 0.25 * g.projects[0].level) * starMult(g);
export const multiplier = (g: Guild, now: number) => baseMultiplier(g) * (rallyActive(g, now) ? rallyMult(g) : 1);

export const toolCost = (level: number) => 200 * 12 ** level;
export const projectCost = (g: Guild, i: number, level: number) => PROJECTS[i].cost * PROJECTS[i].growth ** level * mods(g).project;
/** Buildings per output doubling this season. */
export const milestone = (g: Guild) => Math.round(MILESTONE * mods(g).milestone);
export const genOutput = (g: Guild, k: number, count: number) => GENERATORS[k].rate * 2 ** Math.floor(count / milestone(g)) * mods(g).build;
/** Price of the next `n` things when each costs `growth` times the last. */
const bulkCost = (first: number, growth: number, n: number) => (first * (growth ** n - 1)) / (growth - 1);
const bulkMax = (first: number, growth: number, coins: number) =>
  Math.max(0, Math.floor(Math.log((coins * (growth - 1)) / first + 1) / Math.log(growth) + 1e-9));
export const genCost = (k: number, owned: number, n: number) => bulkCost(GENERATORS[k].cost * GEN_GROWTH ** owned, GEN_GROWTH, n);
export const maxAffordable = (k: number, owned: number, coins: number) => bulkMax(GENERATORS[k].cost * GEN_GROWTH ** owned, GEN_GROWTH, coins);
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
const freshDrip = () => ({ shares: 1, spent: 0 });
const freshProjects = () => PROJECTS.map(() => ({ level: 0, funded: 0 }));

export function newGuild(now: number): Guild {
  return {
    era: 1, progress: 0, stars: 0, record: 0, ascensions: 0, idx: 0, lastTick: now, rate: 0,
    projects: freshProjects(), rallyUntil: 0, rallyReadyAt: 0, lifetime: 0, pot: 0, tickets: {}, nextDraw: 0, draws: {},
    drop: 0, dropBy: '', dropClaims: [], nextDrop: 0, boss: null, nextBoss: 0, loot: {}, season: 1, seasonEnds: 0, champion: '', mutators: [],
    seed: Math.floor(Math.random() * 2 ** 32), stock: freshStock(), market: freshMarket(), unreported: 0, dividendIdx: 0, drip: freshDrip(),
    feed: { token: '', id: '', at: 0, lines: [] },
  };
}

export function newPlayer(g: Guild): Player {
  return {
    run: g.ascensions, coins: 0, earned: 0, season: g.season, wins: 0, lifetime: 0, gens: GENERATORS.map(() => 0), tool: 0,
    rate: 0, idx: g.idx, lastWork: 0, dailyDay: -1, streak: 0, seen: 0,
    lost: 0, heistReadyAt: 0, shieldUntil: 0, robber: '', robbedAt: 0, shares: 0, invested: 0, soldTick: 0, dividendIdx: g.dividendIdx, dripIdx: { ...g.drip }, drip: false, buyAmount: 1, stats: {}, base: {},
  };
}

function checkEra(g: Guild) {
  while (g.progress >= eraGoal(g)) {
    g.progress -= eraGoal(g);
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
    const need = eraGoal(g) - g.progress;
    if (perSec * secs >= need) {
      const used = need / perSec;
      g.idx += mult * used;
      g.lifetime += need;
      g.progress = eraGoal(g);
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
  if (p.season !== g.season) Object.assign(p, { season: g.season, earned: 0, lost: 0, base: { ...p.stats } });
  if (p.run !== g.ascensions) {
    Object.assign(p, { run: g.ascensions, coins: 0, gens: GENERATORS.map(() => 0), tool: 0, rate: 0, shares: 0, invested: 0 });
  } else {
    const gain = p.rate * (g.idx - p.idx);
    p.coins += gain;
    p.earned += gain;
    p.lifetime += gain;
    const dividends = unpaid(g, p);
    const { coins } = p;
    earn(g, p, dividends);
    g.unreported -= dividends; // the company's own payout isn't new business
    if (p.drip) {
      p.coins = coins;
      p.invested += dividends;
      p.shares *= g.drip.shares / p.dripIdx.shares;
    }
  }
  p.idx = g.idx;
  p.dividendIdx = g.dividendIdx;
  p.dripIdx = { ...g.drip };
}

/** Dividends since a player last settled. */
const unpaid = (g: Guild, p: Player) =>
  p.shares * (p.drip ? (g.drip.spent - p.dripIdx.spent) / p.dripIdx.shares : g.dividendIdx - p.dividendIdx);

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
  if (now - p.lastWork < WORK_COOLDOWN_MS) return { notice: '⏳ One swing per second.' };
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
  if (p.coins < cost) return { notice: `❌ You need ${fmt(cost)} 🪙.` };
  p.coins -= cost;
  p.tool++;
  return { notice: `🧰 Upgraded to **${toolName(p.tool)}**.` };
}

export function buyGen(g: Guild, p: Player, k: number, amount: number | 'max'): Result {
  const gen = GENERATORS[k];
  if (!gen) return { notice: '❌ Unknown building.' };
  const n = amount === 'max' ? maxAffordable(k, p.gens[k], p.coins) : amount;
  const cost = genCost(k, p.gens[k], n);
  if (n < 1 || p.coins < cost) return { notice: `❌ You can't afford that ${gen.name}.` };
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
  if (!bought) return { notice: "❌ You can't afford any building." };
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
    announce: `${PROJECTS[i].emoji} ${who} upgraded the **${PROJECTS[i].name}** to level ${project.level} (${PROJECTS[i].effect}).`,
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
  if (p.dailyDay === day) return { notice: `🎁 Next bonus <t:${(day + 1) * 86_400}:R>.` };
  p.streak = nextStreak(p, day);
  p.dailyDay = day;
  count(p, 'dailies');
  const amount = dailyAmount(g, p, now);
  earn(g, p, amount);
  return { notice: `🎁 Daily bonus: +${fmt(amount)} 🪙 (day ${p.streak} streak).` };
}

export function rally(g: Guild, p: Player, now: number, who: string): Result {
  if (now < g.rallyReadyAt) return { notice: `🖨️ The money printer is cooling down, ready <t:${Math.ceil(g.rallyReadyAt / 1000)}:R>.` };
  const { rally } = mods(g);
  count(p, 'printers');
  g.rallyUntil = now + RALLY_MS * rally;
  g.rallyReadyAt = now + RALLY_COOLDOWN_MS / rally;
  return {
    notice: '🖨️ Money printer go brrr.',
    announce: `${EMOJI.jpow} ${who} fired up the money printer: **×${rallyMult(g)} production**, ends <t:${Math.ceil(g.rallyUntil / 1000)}:R>.`,
  };
}

export const nextSeasonEnd = (t: number) => (Math.floor((t - SEASON_OFFSET_MS) / WEEK_MS) + 1) * WEEK_MS + SEASON_OFFSET_MS;

/**
 * Close the season: crown the top earner, bank stars for the era reached and reset the guild to Era 1.
 * Bumping `ascensions` resets each player lazily on their next settle; boss fights and loot don't carry over,
 * but the lottery does, so call this before `drawLottery` and the season's last draw pays out in the new one.
 */
export function endSeason(g: Guild, now: number, podium: { id: string; score: number }[]): string {
  const stars = starsFor(g);
  const record = g.era > g.record;
  const changed = oldRules(g);
  const season = g.season + 1;
  Object.assign(g, {
    stars: g.stars + stars, record: Math.max(g.record, g.era), ascensions: g.ascensions + 1, era: 1, progress: 0, rate: 0, projects: freshProjects(), stock: freshStock(), market: freshMarket(), drip: freshDrip(), unreported: 0, boss: null, loot: {},
    season, seasonEnds: nextSeasonEnd(now), mutators: rollMutators(g.seed, season),
  });
  g.pot = carryOver(g, g.pot);
  for (const draw of Object.values(g.draws)) Object.assign(draw, { won: carryOver(g, draw.won), lost: 0 });
  for (const held of Object.values(g.tickets)) held.spent = 0; // old coins don't count toward the new hall of shame
  const [first, ...rest] = podium;
  if (first) g.champion = first.id;
  return `🏁 **Season ${season - 1} is over!** ` +
    (first ? `🏆 <@${first.id}> is the ${contest(season - 1).emoji} ${contest(season - 1).title} champion with ${contestScore(season - 1, first.score)}` + rest.map((r, i) => `, ${['🥈', '🥉'][i]} <@${r.id}>`).join('') + '. ' : '') +
    (record ? `New guild record: Era ${g.record}! ` : '') + (stars ? `+${stars} ⭐. ` : '') +
    `**Season ${g.season}** starts from zero, ends <t:${g.seasonEnds / 1000}:R>.\n` +
    `${contest(season).emoji} **${contest(season).title}** week: most ${contest(season).goal} wins. ${mutatorList(g)}` +
    (changed ? `\n📣 New rules: each ⭐ now adds ${STAR_PERCENT}% production (×${fmt(starMult(g))} in all) and eras take longer.` : '');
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
  return `${EMOJI.jpow} **Stimulus check!** Everyone but <@${userId}> can grab one until <t:${Math.ceil((now + DROP_OPEN_MS) / 1000)}:t>.`;
}

/** Everyone but whoever triggered a stimulus check can grab it once while it's open, for ten minutes of the whole guild's production. */
export function claimDrop(g: Guild, p: Player, id: number, userId: string, now: number): Result & { claimed: boolean } {
  if (!id || g.drop !== id || now >= id + DROP_OPEN_MS) return { claimed: false, notice: '💸 That check expired.' };
  if (g.dropBy === userId) return { claimed: false, notice: "💸 You triggered this one, so it's for everyone else." };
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
  return `👹 **${name}** is attacking!${tag && ` **${tag}**: ${effect}.`} **${fmt(hp)} HP**, escapes <t:${Math.ceil(g.boss.until / 1000)}:R>. ` +
    `**Work** hits it. Beat it and every fighter gets ${BOSS_LOOT * AFFIXES[affix].loot}× their damage as loot.`;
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
  return `⚔️ **${b.name}** is down! ${ranked.length} fighter${ranked.length > 1 ? 's' : ''} split **${fmt(loot * b.maxHp)} 🪙**. MVP <@${mvp}> (${Math.round((100 * mvpDmg) / b.maxHp)}%).` +
    (affix.bounty ? ` <@${userId}> landed the finishing blow: **+${fmt(affix.bounty * b.maxHp)} 🪙**.` : '');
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
  return `⚔️ Boss loot: **+${fmt(amount)} 🪙**`;
}

/** Deterministic uniform [0, 1) noise. */
function noise(seed: number, n: number) {
  let x = (seed ^ Math.imul(n, 0x9e3779b1)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}

/** Advance $MEME to `now`. Returns news when its mood changes or it splits. */
export function tickStock(g: Guild, now: number, rand: () => number): string | undefined {
  const { stock } = g;
  const target = Math.floor(now / STOCK_TICK_MS);
  const production = g.rate * baseMultiplier(g) * YEAR_HOURS * 3600; // the money printer doesn't count
  if (!stock.tick) stock.tick = target;
  const { split } = stock;
  let news: string | undefined;
  for (let n = Math.max(stock.tick + 1, target - 500); n <= target; n++) {
    const reported = g.unreported / REPORTING_TICKS;
    g.unreported -= reported;
    stock.earnings = Math.max(MIN_EARNINGS, stock.earnings + (production + reported * TICKS_PER_YEAR - stock.earnings) / EARNINGS_TICKS);
    if (!stock.shares) {
      g.market.heard = {};
      if (production < MIN_EARNINGS || stock.earnings < SETTLED * production) continue;
      stock.shares = (stock.earnings * PE) / stock.price;
      news = `🔔 **$MEME is open for trading** at ${fmt(stock.price)}.`;
    }
    const step = stepMarket(g.market, stock.pe, stock.price / stock.split, new Date(n * STOCK_TICK_MS).getUTCHours(), rand);
    stock.pe = step.pe;
    stock.price = (stock.earnings * stock.pe) / stock.shares;
    stock.history = [...stock.history, stock.price].slice(-STOCK_HISTORY);
    const dividend = (stock.earnings * PAYOUT * mods(g).stock) / TICKS_PER_YEAR / stock.shares;
    g.dividendIdx += dividend;
    g.drip.spent += g.drip.shares * dividend;
    g.drip.shares *= 1 + dividend / stock.price;
    while (stock.price / stock.split >= SPLIT_PRICE) stock.split *= 10;
    if (step.news) news = `${step.news} Now ${fmt(stockQuote(g).price)}.`;
  }
  stock.tick = target;
  const splitNews = stock.split > split ? `✂️ **$MEME split ${fmt(stock.split / split)}-for-1**, now ${fmt(stockQuote(g).price)}.` : undefined;
  return [news, splitNews].filter(Boolean).join('\n') || undefined;
}

/** Let the market hear what a player just did, given their stats and shares from before. */
export function gossip(g: Guild, p: Player, userId: string, before: Pick<Player, 'stats' | 'shares'>) {
  for (const key of Object.keys(BADGES) as BadgeKey[]) {
    if ((p.stats[key] ?? 0) > (before.stats[key] ?? 0)) hear(g.market, key, userId);
  }
  if (p.shares !== before.shares) hear(g.market, p.shares > before.shares ? 'buys' : 'sells', userId);
}

/** What a stock page shows: split-adjusted price and earnings per share, P/E, market cap and dividend yield per fiscal year. */
export function stockQuote(g: Guild) {
  const { price, earnings, pe, shares, split } = g.stock;
  return { price: price / split, eps: earnings / shares / split, pe, cap: price * shares, yield: (PAYOUT * mods(g).stock) / pe };
}

/** Buy $MEME with a share of your coins, or sell a share of your bag. */
export function trade(g: Guild, p: Player, side: string, percent: number): Result {
  if (!g.stock.shares) return { notice: '📈 $MEME opens once the guild\'s earnings settle.' };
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
  if (profit > 0 && p.soldTick !== g.stock.tick) {
    p.soldTick = g.stock.tick;
    count(p, 'trades');
  }
  return { notice: `${profit >= 0 ? '💰' : '🧻'} Sold for ${fmt(proceeds)} 🪙 (${profit >= 0 ? '+' : '−'}${fmt(Math.abs(profit))}).` };
}

/** Choose where dividends go from now on. Call after `settle`, so earlier ones are already paid. */
export function setDrip(p: Player, on: boolean): Result {
  p.drip = on;
  return { notice: on ? '♻️ DRIP on: your dividends now buy more $MEME, even while you\'re away.' : '💵 DRIP off: your dividends now go to your wallet.' };
}

const nextTicket = (g: Guild, owned: number) => Math.max(MIN_TICKET, g.rate * TICKET_SECONDS) * baseMultiplier(g) * TICKET_GROWTH ** owned;
export const ticketCost = (g: Guild, owned: number, n: number) => bulkCost(nextTicket(g, owned), TICKET_GROWTH, n);
export const maxTickets = (g: Guild, owned: number, coins: number) => bulkMax(nextTicket(g, owned), TICKET_GROWTH, coins);
/** Coins from richer times are worth at most an hour of the guild's income now. */
const carryOver = (g: Guild, coins: number) => Math.min(coins, (nextTicket(g, 0) * 3600) / TICKET_SECONDS);

export function buyTickets(g: Guild, p: Player, userId: string, amount: number | 'max'): Result {
  const held = g.tickets[userId] ?? { count: 0, spent: 0 };
  const n = amount === 'max' ? maxTickets(g, held.count, p.coins) : amount;
  const cost = ticketCost(g, held.count, n);
  if (n < 1 || p.coins < cost) return { notice: "🎟️ You're too broke to gamble." };
  p.coins -= cost;
  g.pot += cost;
  g.tickets[userId] = { count: held.count + n, spent: held.spent + cost };
  count(p, 'yolos', n);
  return { notice: `🎟️ Bought **${n} ticket${n === 1 ? '' : 's'}** for ${fmt(cost)} 🪙.` };
}

/** Once a draw is due, one ticket takes the whole jackpot. With no tickets sold it rolls over. */
export function drawLottery(g: Guild, now: number, roll: number): string | undefined {
  if (now < g.nextDraw) return;
  if (!g.nextDraw) g.pot = carryOver(g, g.pot); // first draw since YOLO, whose jackpot may date from an older season
  const interval = DRAW_MS * mods(g).draws;
  g.nextDraw = (Math.floor(now / interval) + 1) * interval;
  const holders = Object.entries(g.tickets);
  if (!holders.length) return;
  const sold = ticketsSold(g);
  let pick = roll * sold;
  const [winner, { count: held }] = holders.find(([, { count }]) => (pick -= count) < 0)!;
  for (const [id, { spent }] of holders) {
    const draw = (g.draws[id] ??= { wins: 0, won: 0, losses: 0, lost: 0 });
    if (id === winner) {
      draw.wins++;
      draw.won += g.pot;
    } else {
      draw.losses++;
      draw.lost += spent;
    }
  }
  const news = `🎰 <@${winner}> won the **${fmt(g.pot)} 🪙** jackpot with ${held} of ${sold} tickets. ${EMOJI.nfa}`;
  Object.assign(g, { pot: 0, tickets: {} });
  return news;
}

export const ticketsSold = (g: Guild) => Object.values(g.tickets).reduce((sum, { count }) => sum + count, 0);

/** Pay out and count the draws a player had tickets in since they last played. */
export function collectDraws(g: Guild, p: Player, userId: string): string | undefined {
  const draw = g.draws[userId];
  if (!draw) return;
  delete g.draws[userId];
  p.coins += draw.won;
  p.lost += draw.lost;
  count(p, 'jackpots', draw.wins);
  count(p, 'rekt', draw.losses);
  return [
    draw.wins && `🎰 **JACKPOT!** +${fmt(draw.won)} 🪙`,
    draw.losses && `🎟️ **Rekt.**${draw.lost ? ` Your losing tickets cost ${fmt(draw.lost)} 🪙.` : ''}`,
  ].filter(Boolean).join(' ');
}

/** Odds against whoever played last. What being away adds stays out of every message, so nobody's habits show. */
export const heistChance = (g: Guild) => HEIST_CHANCE * mods(g).heist;

export interface Rival { id: string; player: Player }

/** The coins a player would have once settled. */
const wallet = (g: Guild, o: Player) => o.coins + o.rate * (g.idx - o.idx) + (o.drip ? 0 : unpaid(g, o));
const worthRobbing = (g: Guild, o: Player) => o.run === g.ascensions && wallet(g, o) >= 100;

/** Spread evenly by who played last, not by hours, so one long absence doesn't make everyone else safe. */
function awayBonus(g: Guild, target: Player, others: Rival[]) {
  const marks = others.filter(({ player }) => worthRobbing(g, player));
  const fresher = marks.filter(({ player }) => player.seen > target.seen).length;
  return HEIST_AWAY_BONUS * (marks.length > 1 ? fresher / (marks.length - 1) : 1);
}

/** What robbing someone who holds `coins` pays, capped by the robber's own means so newcomers can't empty a whale. */
const haul = (g: Guild, p: Player, coins: number) =>
  Math.min(coins / 10, Math.max(100, p.coins, p.rate * baseMultiplier(g) * 3600)) * mods(g).heistLoot;

export interface Mark { id: string; loot: number; grudge: boolean; leader: boolean }

/** The most tempting players to rob right now, best first: the biggest haul, with a nudge for grudges and the season's leader. */
export function pickMarks(g: Guild, p: Player, others: Rival[], leader: string | undefined, now: number): Mark[] {
  return others
    .map(({ id, player: o }) => {
      const mark = { id, loot: haul(g, p, wallet(g, o)), grudge: p.robber === `<@${id}>` && now - p.robbedAt < GRUDGE_MS, leader: id === leader };
      const rested = Math.min(1, (now - o.robbedAt) / MARK_REST_MS);
      return { mark, open: worthRobbing(g, o) && now >= o.shieldUntil, appeal: mark.loot * rested * (mark.grudge ? 1.5 : 1) * (mark.leader ? 1.25 : 1) };
    })
    .filter(({ open }) => open)
    .sort((a, b) => b.appeal - a.appeal)
    .slice(0, MARKS)
    .map(({ mark }) => mark);
}

/** Rob another player: a win takes a tenth of their coins, getting caught pays them bail. */
export function heist(g: Guild, p: Player, target: Player | undefined, others: Rival[], now: number, roll: number, who: string, victim: string): Result {
  if (now < p.heistReadyAt) return { notice: `🥷 You're laying low, next heist <t:${Math.ceil(p.heistReadyAt / 1000)}:R>.` };
  if (!target || !worthRobbing(g, target)) return { notice: `🥷 ${victim} has nothing worth stealing.` };
  if (now < target.shieldUntil) return { notice: `🚨 ${victim} is on high alert until <t:${Math.ceil(target.shieldUntil / 1000)}:t>.` };
  p.heistReadyAt = now + HEIST_COOLDOWN_MS;
  if (roll < heistChance(g) + awayBonus(g, target, others)) {
    const loot = haul(g, p, target.coins);
    target.coins -= loot;
    Object.assign(target, { shieldUntil: now + HEIST_SHIELD_MS, robber: who, robbedAt: now });
    count(p, 'heists');
    p.coins += loot;
    return { notice: `🥷 Clean getaway: +${fmt(loot)} 🪙`, announce: `🥷 ${who} robbed ${victim} for **${fmt(loot)} 🪙**.` };
  }
  // At least ten minutes of income, so spending down to zero first doesn't make heists free.
  const bail = Math.min(p.coins, Math.max(p.coins / 10, p.rate * baseMultiplier(g) * 600));
  p.coins -= bail;
  target.coins += bail;
  count(p, 'busts');
  return { notice: `🚨 Busted! You paid ${fmt(bail)} 🪙 bail.`, announce: `🚨 ${who} got caught robbing ${victim} and paid ${fmt(bail)} 🪙 bail. ${EMOJI.huh}` };
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
export function fmt(n: number): string {
  if (n < 1000) return String(n < 100 ? Math.round(n * 10) / 10 : Math.round(n));
  const tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  return Math.floor((n / 1000 ** tier) * 100) / 100 + SUFFIXES[tier];
}
