// Pure game rules. No I/O: everything takes state and a timestamp.
//
// Production is accounted lazily with a guild-wide index: `guild.idx` is the
// integral of the guild multiplier over time, so a player who last settled at
// `player.idx` has earned `player.rate * (guild.idx - player.idx)` since.

export interface Guild {
  era: number;
  progress: number;
  stars: number;
  ascensions: number;
  idx: number;
  lastTick: number;
  /** Sum of every player's base rate. */
  rate: number;
  projects: { level: number; funded: number }[];
  rallyUntil: number;
  rallyReadyAt: number;
  votes: string[];
  lifetime: number;
}

export interface Player {
  /** Ascension count this player's progress belongs to. */
  run: number;
  coins: number;
  earned: number;
  lifetime: number;
  gens: number[];
  tool: number;
  rate: number;
  idx: number;
  lastWork: number;
  dailyDay: number;
  streak: number;
  seen: number;
}

export interface Result {
  notice: string;
  announce?: string;
}

export const GENERATORS = [
  { name: 'Apprentice', emoji: '🧑‍🔧', cost: 15, rate: 0.1 },
  { name: 'Lumber Camp', emoji: '🪓', cost: 100, rate: 1 },
  { name: 'Mine', emoji: '⛏️', cost: 1_100, rate: 8 },
  { name: 'Foundry', emoji: '🔥', cost: 12_000, rate: 47 },
  { name: 'Factory', emoji: '🏭', cost: 130_000, rate: 260 },
  { name: 'Railway', emoji: '🚂', cost: 1.4e6, rate: 1_400 },
  { name: 'Airship Fleet', emoji: '🎈', cost: 2e7, rate: 7_800 },
  { name: 'Arcane Engine', emoji: '🔮', cost: 3.3e8, rate: 44_000 },
];
const GEN_GROWTH = 1.15;
export const MILESTONE = 25;

export const PROJECTS = [
  { name: 'Guildhall', emoji: '🏛️', effect: '+25% production per level', cost: 2_000, growth: 5 },
  { name: 'Forge', emoji: '🔨', effect: '+100% work power per level', cost: 1_000, growth: 5 },
  { name: 'Beacon', emoji: '🗼', effect: '+0.5× rally strength per level', cost: 10_000, growth: 6 },
];

const ERAS = [
  ['🪵', 'Stick'], ['🪨', 'Stone'], ['🥉', 'Bronze'], ['⚒️', 'Iron'], ['🚂', 'Steam'], ['💡', 'Electric'],
  ['⚛️', 'Atomic'], ['💾', 'Digital'], ['🚀', 'Space'], ['🌟', 'Stellar'], ['🌌', 'Galactic'], ['🧿', 'Quantum'],
];
const TOOLS = ['Bare Hands', 'Wooden Mallet', 'Iron Hammer', 'Steel Toolkit', 'Power Drill', 'Laser Cutter', 'Nanoforge'];
const RANKS = ['Newcomer', 'Apprentice', 'Journeyman', 'Artisan', 'Master', 'Magnate', 'Tycoon', 'Legend'];

const WORK_COOLDOWN_MS = 1_000;
const RALLY_MS = 15 * 60_000;
const RALLY_COOLDOWN_MS = 2 * 3_600_000;
const DAY_MS = 86_400_000;
export const ASCEND_ERA = 5;

export const eraName = (era: number) => {
  const e = ERAS[era - 1];
  return e ? `${e[0]} ${e[1]} Age` : `♾️ Transcendent Age ${era - ERAS.length}`;
};
export const toolName = (level: number) =>
  TOOLS[level] ?? `${TOOLS[TOOLS.length - 1]} +${level - TOOLS.length + 1}`;
export const rankName = (lifetime: number) =>
  RANKS[Math.min(RANKS.length - 1, Math.floor(Math.log10(Math.max(1, lifetime)) / 2.5))];

export const eraGoal = (era: number) => 5_000 * 6 ** (era - 1);
export const starsFor = (era: number) => (era < ASCEND_ERA ? 0 : (era - ASCEND_ERA + 1) ** 2);
export const rallyMult = (g: Guild) => 2 + 0.5 * g.projects[2].level;
export const rallyActive = (g: Guild, now: number) => now < g.rallyUntil;
export const multiplier = (g: Guild, now: number) =>
  2 ** (g.era - 1) * (1 + 0.25 * g.projects[0].level) * (1 + 0.1 * g.stars) * (rallyActive(g, now) ? rallyMult(g) : 1);

export const toolCost = (level: number) => 200 * 12 ** level;
export const projectCost = (i: number, level: number) => PROJECTS[i].cost * PROJECTS[i].growth ** level;
export const genOutput = (k: number, count: number) => GENERATORS[k].rate * 2 ** Math.floor(count / MILESTONE);
export const genCost = (k: number, owned: number, n: number) =>
  (GENERATORS[k].cost * GEN_GROWTH ** owned * (GEN_GROWTH ** n - 1)) / (GEN_GROWTH - 1);
export const maxAffordable = (k: number, owned: number, coins: number) =>
  Math.max(0, Math.floor(Math.log((coins * (GEN_GROWTH - 1)) / (GENERATORS[k].cost * GEN_GROWTH ** owned) + 1) / Math.log(GEN_GROWTH) + 1e-9));
export const baseRate = (gens: number[]) => gens.reduce((sum, count, k) => sum + count * genOutput(k, count), 0);
export const workPower = (g: Guild, p: Player, now: number) =>
  (1 + 0.5 * p.rate) * (p.tool + 1) * (1 + g.projects[1].level) * multiplier(g, now);

const freshProjects = () => PROJECTS.map(() => ({ level: 0, funded: 0 }));

export function newGuild(now: number): Guild {
  return {
    era: 1, progress: 0, stars: 0, ascensions: 0, idx: 0, lastTick: now, rate: 0,
    projects: freshProjects(), rallyUntil: 0, rallyReadyAt: 0, votes: [], lifetime: 0,
  };
}

export function newPlayer(g: Guild): Player {
  return {
    run: g.ascensions, coins: 0, earned: 0, lifetime: 0, gens: GENERATORS.map(() => 0), tool: 0,
    rate: 0, idx: g.idx, lastWork: 0, dailyDay: -1, streak: 0, seen: 0,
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

/** Credit a player's passive income since they last settled. Call after `tick`. */
export function settle(g: Guild, p: Player, now: number) {
  if (p.run !== g.ascensions) {
    Object.assign(p, { run: g.ascensions, coins: 0, earned: 0, gens: GENERATORS.map(() => 0), tool: 0, rate: 0 });
  } else {
    const gain = p.rate * (g.idx - p.idx);
    p.coins += gain;
    p.earned += gain;
    p.lifetime += gain;
  }
  p.idx = g.idx;
  p.seen = now;
}

/** Coins from an action (not passive income) count toward the era too. */
function earn(g: Guild, p: Player, amount: number) {
  p.coins += amount;
  p.earned += amount;
  p.lifetime += amount;
  g.progress += amount;
  g.lifetime += amount;
  checkEra(g);
}

export function work(g: Guild, p: Player, now: number, roll: number): Result {
  if (now - p.lastWork < WORK_COOLDOWN_MS) return { notice: '⏳ Catch your breath — one swing per second.' };
  p.lastWork = now;
  const crit = roll < 0.04;
  const amount = workPower(g, p, now) * (crit ? 10 : 1);
  earn(g, p, amount);
  return { notice: crit ? `💥 **Lucky strike!** +${fmt(amount)} 🪙` : `⚒️ +${fmt(amount)} 🪙` };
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
  const rate = baseRate(p.gens);
  g.rate += rate - p.rate;
  p.rate = rate;
  return { notice: `${gen.emoji} Bought **${n}× ${gen.name}** for ${fmt(cost)} 🪙.` };
}

export function fund(g: Guild, p: Player, i: number, who: string): Result {
  const project = g.projects[i];
  if (!project) return { notice: '❌ Unknown project.' };
  const amount = Math.min(p.coins, projectCost(i, project.level) - project.funded);
  if (amount < 1) return { notice: '❌ You have nothing to donate.' };
  p.coins -= amount;
  project.funded += amount;
  const notice = `🤝 Donated ${fmt(amount)} 🪙 to the ${PROJECTS[i].name}.`;
  if (project.funded < projectCost(i, project.level)) return { notice };
  project.level++;
  project.funded = 0;
  return {
    notice,
    announce: `${PROJECTS[i].emoji} ${who} finished funding the guild **${PROJECTS[i].name}** — now level ${project.level} (${PROJECTS[i].effect}).`,
  };
}

export function daily(g: Guild, p: Player, now: number): Result {
  const day = Math.floor(now / DAY_MS);
  if (p.dailyDay === day) return { notice: `🎁 Already claimed — next bonus <t:${(day + 1) * 86_400}:R>.` };
  p.streak = p.dailyDay === day - 1 ? p.streak + 1 : 1;
  p.dailyDay = day;
  const amount = (300 + 900 * p.rate) * multiplier(g, now) * Math.min(p.streak, 7);
  earn(g, p, amount);
  return { notice: `🎁 Daily bonus: +${fmt(amount)} 🪙 (day ${p.streak} streak).` };
}

export function rally(g: Guild, now: number, who: string): Result {
  if (now < g.rallyReadyAt) return { notice: `📣 The guild is still recovering — rally again <t:${Math.ceil(g.rallyReadyAt / 1000)}:R>.` };
  g.rallyUntil = now + RALLY_MS;
  g.rallyReadyAt = now + RALLY_COOLDOWN_MS;
  return {
    notice: '📣 You rallied the guild!',
    announce: `📣 ${who} rallied the guild! **×${rallyMult(g)} production** for everyone, ending <t:${Math.ceil(g.rallyUntil / 1000)}:R>. Use \`/tycoon\` to cash in.`,
  };
}

/** Toggle a vote; the guild ascends once `needed` members agree. */
export function voteAscend(g: Guild, userId: string, needed: number, who: string): Result {
  const stars = starsFor(g.era);
  if (!stars) return { notice: `❌ Ascension unlocks at Era ${ASCEND_ERA}.` };
  if (g.votes.includes(userId)) {
    g.votes = g.votes.filter((id) => id !== userId);
    return { notice: '🗳️ Vote withdrawn.' };
  }
  g.votes.push(userId);
  if (g.votes.length < needed) return { notice: `🗳️ Vote cast (${g.votes.length}/${needed}).`, announce: `🗳️ ${who} voted to **ascend** the guild (${g.votes.length}/${needed}) for +${stars} ⭐. Vote in \`/tycoon\` → Guild.` };
  const era = g.era;
  Object.assign(g, {
    stars: g.stars + stars, ascensions: g.ascensions + 1, era: 1, progress: 0, rate: 0,
    projects: freshProjects(), votes: [],
  });
  return {
    notice: `🌠 The guild ascended! +${stars} ⭐`,
    announce: `🌠 **The guild has ascended** from the ${eraName(era)}! +${stars} ⭐ (now ${g.stars} — +${g.stars * 10}% production forever). Everyone starts fresh in the ${eraName(1)}.`,
  };
}

const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
export function fmt(n: number): string {
  if (n < 1000) return String(n < 100 ? Math.round(n * 10) / 10 : Math.round(n));
  const tier = Math.floor(Math.log10(n) / 3);
  if (tier >= SUFFIXES.length) return n.toExponential(2).replace('+', '');
  return Math.floor((n / 1000 ** tier) * 100) / 100 + SUFFIXES[tier];
}
