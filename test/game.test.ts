import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  autoBuy, buyGen, daily, eraGoal, fmt, fund, genCost, maxAffordable, multiplier, newGuild, newPlayer, projectCost, rally,
  claimDrop, collectLoot, endSeason, nextSeasonEnd, hitBoss, rollBoss, tickBoss, rollDrop, stockQuote, tickStock, trade, settle, starMult, starsFor, tick, work, heist, pickMarks, buyTickets, collectDraws, drawLottery, ticketCost, MUTATORS, mods, rollMutators, genOutput, newBadges, badgeTier, roman, AFFIXES, BADGES, setDrip,
} from '../src/game.ts';
import type { Guild, Player } from '../src/game.ts';
import { renderPanel } from '../src/ui.ts';

/** Repeatable rolls. */
const dice = (seed = 1234) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
};
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

function setup(coins = 0) {
  const g = newGuild(0);
  const p = newPlayer(g);
  p.coins = coins;
  return { g, p };
}

test('working earns coins and guild progress, with a cooldown', () => {
  const { g, p } = setup();
  work(g, p, 5000, 0.99);
  assert.equal(p.coins, 3);
  assert.equal(g.progress, 3);
  work(g, p, 5500, 0.99);
  assert.equal(p.coins, 3);
  // A crit one second later lands at a fifth of its power; five seconds of rest restores it.
  assert.match(work(g, p, 6000, 0).notice, /20% power · 🔋 full <t:11:R>, max ×12 <t:66:R>/);
  assert.equal(p.coins, 9);
  work(g, p, 11_000, 0.99);
  assert.equal(p.coins, 12);
  // Rest banks up to a minute: 12 full swings' worth.
  assert.match(work(g, p, 500_000, 0.99).notice, /rested ×12/);
  assert.equal(p.coins, 48);
});

test('max affordable matches the bulk cost formula', () => {
  const n = maxAffordable(0, 3, 1000);
  assert.ok(genCost(0, 3, n) <= 1000);
  assert.ok(genCost(0, 3, n + 1) > 1000);
});

test('auto-buy spends the wallet on the best-value buildings', () => {
  const { g, p } = setup(2000);
  const result = autoBuy(g, p);
  assert.match(result.notice, /Bought/);
  assert.ok(p.coins < genCost(0, p.gens[0], 1));
  assert.ok(p.gens[1] > 0 && p.gens[2] > 0);
  near(g.rate, p.rate);
  assert.match(autoBuy(g, p).notice, /can't afford/);
});

test('passive income is settled lazily and feeds the era', () => {
  const { g, p } = setup(100);
  buyGen(g, p, 1, 1);
  assert.equal(g.rate, 1);
  tick(g, 60_000);
  settle(g, p);
  near(p.coins, 60);
  near(g.progress, 60);
});

test('era advances mid-interval and doubles production from that moment', () => {
  const { g, p } = setup(1e9);
  buyGen(g, p, 1, 8); // 8/s, short of the first Landlord badge
  const coins = p.coins;
  tick(g, 200_000_000); // era 1 needs 1M → 125,000s; the remaining 75,000s run at ×2
  settle(g, p);
  assert.equal(g.era, 2);
  near(p.coins - coins, 1_000_000 + 1_200_000);
  near(g.progress, 1_200_000);
});

test('rally boosts only while active', () => {
  const { g, p } = setup(100);
  buyGen(g, p, 1, 1);
  rally(g, p, 0, 'x');
  assert.equal(multiplier(g, 0), 2);
  // Lump sums like the daily bonus ignore the printer, so they can't be timed into it.
  assert.match(daily(g, p, 0).notice, /\+2.1K 🪙/); // not 4.2K
  p.coins -= 2100;
  tick(g, 30 * 60_000); // 15 min at ×2, 15 min at ×1
  settle(g, p);
  near(p.coins, 900 * 2 + 900);
  assert.match(rally(g, p, 30 * 60_000, 'x').notice, /cooling down/);
});

test('funding a project levels it up and raises the multiplier', () => {
  const { g, p } = setup(projectCost(newGuild(0), 0, 0) + 5);
  const result = fund(g, p, 0, 'x');
  assert.ok(result.announce);
  assert.equal(g.projects[0].level, 1);
  assert.equal(p.coins, 5);
  assert.equal(multiplier(g, 0), 1.25);
});

test('daily bonus is once per day and builds a streak', () => {
  const { g, p } = setup();
  daily(g, p, 0);
  assert.equal(p.coins, 300);
  daily(g, p, 1000);
  assert.equal(p.coins, 300);
  daily(g, p, 86_400_000);
  assert.equal(p.streak, 2);
  assert.equal(p.coins, 900);
});

test('a long-idle guild catches up through many eras without hanging', () => {
  const { g, p } = setup(1e17);
  buyGen(g, p, 7, 100);
  tick(g, 365 * 86_400_000);
  assert.ok(g.era > 3);
  assert.ok(g.progress < eraGoal(g));
});

const HOUR = 3_600_000;

test('lottery tickets get pricier with each one you hold, and every coin goes to the jackpot', () => {
  const { g, p } = setup(1000);
  drawLottery(g, HOUR, 0); // schedules the first draw
  assert.equal(g.nextDraw, 4 * HOUR);
  assert.match(buyTickets(g, p, 'a', 1).notice, /1 ticket\*\* for 20 🪙/);
  buyTickets(g, p, 'a', 1);
  assert.deepEqual([p.coins, g.pot, g.tickets.a, p.stats.yolos], [955, 45, { count: 2, spent: 45 }, 2]);
  near(ticketCost(g, 2, 2), 20 * 1.25 ** 2 + 20 * 1.25 ** 3);

  buyTickets(g, p, 'a', 'max');
  assert.ok(p.coins >= 0 && p.coins < ticketCost(g, g.tickets.a.count, 1));
  near(p.coins + g.pot, 1000);
  assert.match(buyTickets(g, p, 'a', 1).notice, /too broke/);
});

test('ticket prices follow guild income, and a fortune only buys a few more tickets', () => {
  const { g, p } = setup();
  Object.assign(g, { rate: 1000, era: 5 });
  near(ticketCost(g, 0, 1), 1000 * 2 ** 4 * 10); // ten seconds of the guild's income
  const tickets = (coins: number) => {
    p.coins = coins;
    g.tickets = {};
    buyTickets(g, p, 'a', 'max');
    return g.tickets.a.count;
  };
  const hour = 1000 * 2 ** 4 * 3600;
  assert.ok(tickets(1000 * hour) < 3 * tickets(hour));
});

test('a draw picks one winner by tickets held and pays out on their next action', () => {
  const { g } = setup();
  const [a, b] = [newPlayer(g), newPlayer(g)];
  Object.assign(g, { pot: 100, nextDraw: 4 * HOUR });
  a.coins = b.coins = 1000;
  buyTickets(g, a, 'a', 1); // 20
  for (let i = 0; i < 3; i++) buyTickets(g, b, 'b', 1); // 76.25
  assert.equal(drawLottery(g, 4 * HOUR - 1, 0), undefined);
  assert.match(drawLottery(g, 4 * HOUR, 0.25)!, /<@b> won the \*\*196 🪙\*\* jackpot with 3 of 4 tickets/);
  assert.deepEqual([g.pot, g.tickets, g.nextDraw], [0, {}, 8 * HOUR]);

  assert.match(collectDraws(g, b, 'b')!, /JACKPOT.*196/);
  assert.match(collectDraws(g, a, 'a')!, /Rekt.*20 🪙/);
  assert.equal(collectDraws(g, a, 'a'), undefined);
  near(b.coins, 1000 - 76.25 + 196.25);
  assert.deepEqual([a.coins, a.lost, a.stats.rekt, b.lost, b.stats.jackpots], [980, 20, 1, 0, 1]);

  buyTickets(g, a, 'a', 1);
  buyTickets(g, b, 'b', 1);
  assert.match(drawLottery(g, 8 * HOUR, 0.49)!, /<@a> won/); // half the tickets, half the odds
});

test('a draw nobody entered rolls the jackpot over', () => {
  const { g } = setup();
  Object.assign(g, { pot: 500, nextDraw: 4 * HOUR });
  assert.equal(drawLottery(g, 9 * HOUR, 0), undefined);
  assert.deepEqual([g.pot, g.nextDraw], [500, 12 * HOUR]);
});

test('Casino Week draws every two hours', () => {
  const { g } = setup();
  g.mutators = [MUTATORS.findIndex((m) => m.name === 'Casino Week')];
  drawLottery(g, HOUR, 0);
  assert.equal(g.nextDraw, 2 * HOUR);
});

test("the jackpot, tickets and unclaimed winnings carry into a new season, cut to its prices", () => {
  const { g, p } = setup(1e15);
  Object.assign(g, { rate: 1e6, era: 9, nextDraw: 4 * HOUR });
  buyTickets(g, p, 'a', 'max');
  drawLottery(g, 4 * HOUR, 0);
  buyTickets(g, p, 'b', 1);
  g.pot = 1e15;
  endSeason(g, 4 * HOUR, []);
  const cap = 360 * ticketCost(g, 0, 1);
  assert.deepEqual([g.pot, g.draws.a.won, g.tickets.b.count], [cap, cap, 1]);
});

test('the mark away longest is easiest to rob and the rest rank behind them, whatever the week, and no message says so', () => {
  const rob = (mutators: number[], target: string, roll: number, marks = ['new', 'mid', 'old']) => {
    const { g, p } = setup(1000);
    g.mutators = mutators;
    const all: Record<string, Partial<Player>> = {
      new: { seen: 900 }, mid: { seen: 899 }, old: { seen: 100 },
      broke: { seen: 50, coins: 0 }, gone: { seen: 10, run: g.ascensions - 1 }, // can't be robbed, so they don't take a place
    };
    const others = [...marks, 'broke', 'gone'].map((id) => ({ id, player: { ...newPlayer(g), coins: 5000, ...all[id] } }));
    return heist(g, p, others.find(({ id }) => id === target)!.player, others, 1000, roll, 'a', 'b');
  };
  const week = (name: string) => [MUTATORS.findIndex((m) => m.name === name)];
  for (const [mutators, base] of [[[], 0.4], [week('Neighborhood Watch'), 0.2], [week('Crime Wave'), 0.6]] as const) {
    for (const [target, bonus] of [['new', 0], ['mid', 0.1], ['old', 0.2]] as const) {
      assert.match(rob([...mutators], target, base + bonus - 0.001).notice, /Clean getaway/);
      assert.match(rob([...mutators], target, base + bonus + 0.001).notice, /Busted/);
    }
    assert.match(rob([...mutators], 'new', base + 0.199, ['new']).notice, /Clean getaway/); // the only mark is the one away longest
    for (const roll of [0, 0.99]) assert.deepEqual(rob([...mutators], 'old', roll), rob([...mutators], 'new', roll));
  }
});

test('heists move a tenth of the loot or pay bail, with cooldown and shield', () => {
  const { g, p } = setup(1000);
  const mark = { ...newPlayer(g), coins: 5000 };
  heist(g, p, mark, [], 0, 0, 'a', 'b');
  assert.deepEqual([p.coins, mark.coins], [1500, 4500]);
  assert.match(heist(g, p, mark, [], 1000, 0, 'a', 'b').notice, /laying low/);
  const other = { ...newPlayer(g), coins: 1000 };
  assert.match(heist(g, other, mark, [], 1000, 0, 'c', 'b').notice, /high alert/);
  heist(g, p, other, [], 31 * 60_000, 0.99, 'a', 'c');
  assert.deepEqual([p.coins, other.coins], [1350, 1150]);
  assert.match(heist(g, other, undefined, [], 0, 0, 'c', 'd').notice, /nothing worth stealing/);
});

test('suggested marks are ranked by haul, nudged by grudges and the lead, and rest after being robbed', () => {
  const { g, p } = setup(1e6);
  const now = 10 * 86_400_000;
  const other = (id: string, change: Partial<Player>) => ({ id, player: { ...newPlayer(g), ...change } });
  const marks = (change: Partial<Player>, ...others: ReturnType<typeof other>[]) =>
    pickMarks(g, Object.assign(p, change), others, 'leader', now).map(({ id }) => id);
  g.idx = 100;
  const rich = other('rich', { coins: 5000 });
  const idle = other('idle', { coins: 0, rate: 60, idx: 0 }); // 6000 waiting to be collected
  assert.deepEqual(marks({}, rich, idle, other('broke', { coins: 50 }), other('old', { coins: 1e6, run: -1 }), other('shielded', { coins: 1e6, shieldUntil: now + 1 })), ['idle', 'rich']);
  assert.deepEqual(marks({}, idle, other('leader', { coins: 5000 })), ['leader', 'idle']);
  assert.deepEqual(marks({ robber: '<@rich>', robbedAt: now - 1000 }, idle, rich), ['rich', 'idle']);
  assert.deepEqual(marks({ robber: '' }, other('robbed', { coins: 20_000, robbedAt: now - 2 * 3_600_000 }), rich), ['rich', 'robbed']);
  assert.equal(marks({}, ...Array.from({ length: 9 }, (_, i) => other(String(i), { coins: 1000 }))).length, 5);
});

test('stars add 7% each and raise the goals, from low for a new guild up to a flatter curve', () => {
  const { g } = setup();
  const goals = (stars: number) => [1, 2, 8].map((era) => eraGoal({ ...g, stars, era }));
  assert.deepEqual(goals(0), [1e6, 1e8, 1e10 * 18 ** 7]);
  assert.deepEqual(goals(50), goals(500));
  near(goals(50)[0], 1e10);
  near(starMult({ ...g, stars: 50 }), 4.5);
});

test('the season under way when the rules change keeps the old ones until it ends, then says so', () => {
  const { g } = setup();
  const end = Date.UTC(2027, 0, 4);
  Object.assign(g, { stars: 50, record: 10, era: 9, seasonEnds: end });
  assert.equal(eraGoal(g), 1e22);
  near(starMult(g), 1.07 ** 50);
  const news = endSeason(g, end, []);
  assert.match(news, /\+5 ⭐[\s\S]*each ⭐ now adds 7% production \(×4\.9 in all\)/);
  near(eraGoal(g), 1e10);
  near(starMult(g), 4.85);
  assert.doesNotMatch(endSeason(g, end + 7 * 86_400_000, []), /New rules/);
});

test('stimulus checks drop on a timer and everyone else can cash one while it is open', () => {
  const { g, p } = setup();
  assert.equal(rollDrop(g, 'a', 1000, 0), undefined); // first activity only schedules
  assert.equal(rollDrop(g, 'a', 2000, 0), undefined);
  assert.ok(rollDrop(g, 'a', g.nextDrop, 0));
  const id = g.drop;
  assert.equal(claimDrop(g, p, id, 'a', id).claimed, false);
  assert.equal(claimDrop(g, p, id, 'b', id).claimed, true);
  assert.equal(claimDrop(g, p, id, 'b', id).claimed, false);
  assert.equal(claimDrop(g, p, id, 'c', id + 60_000).claimed, true);
  assert.deepEqual([p.coins, g.progress], [1000, 1000]);
  assert.equal(claimDrop(g, p, id, 'd', id + 10 * 60_000).claimed, false);
  rollDrop(g, 'a', id + 10 * 60_000, 0);
  assert.equal(g.drop, 0);
});

test('seasons deal every mutator once before any repeats, and mutators change the rules', () => {
  for (const start of [1, 7, 13]) {
    const dealt = [0, 1, 2, 3, 4, 5].flatMap((w) => rollMutators(1234, start + w));
    assert.deepEqual([...dealt].sort((a, b) => a - b), MUTATORS.map((_, i) => i));
  }
  const { g } = setup();
  const base = genOutput(g, 1, 15);
  g.mutators = [MUTATORS.findIndex((m) => m.name === 'Gold Rush'), MUTATORS.findIndex((m) => m.name === 'General Strike')];
  assert.equal(genOutput(g, 1, 15), base * 2 * 1.5);
  assert.equal(mods(g).work, 0.5);
});

/** A guild producing `rate` whose $MEME has opened, at tick 1000 + 60. */
function listed(rate: number) {
  const { g, p } = setup(1000);
  g.rate = rate;
  tickStock(g, 15 * 60_000 * 1000, dice());
  tickStock(g, 15 * 60_000 * 1060, dice());
  return { g, p };
}

test('$MEME opens only once earnings have caught up with production, so nobody buys in for nothing', () => {
  const { g, p } = setup(1000);
  tickStock(g, 15 * 60_000 * 1000, dice());
  assert.match(trade(g, p, 'buy', 100).notice, /opens once/);
  let opened: string | undefined;
  for (let n = 1; n <= 80 && !opened; n++) {
    g.rate = n < 20 ? 10 * 2 ** n : 10 * 2 ** 20; // doubling every tick, then steady
    opened = tickStock(g, 15 * 60_000 * (1000 + n), dice());
    if (n < 40) assert.equal(opened, undefined);
  }
  assert.match(opened!, /open for trading/);
  const cost = g.stock.price;
  for (let n = 81; n < 200; n++) tickStock(g, 15 * 60_000 * (1000 + n), dice(n));
  assert.ok(g.stock.price < 5 * cost);
  assert.equal(p.coins, 1000);
});

test('$MEME trades convert at the current price', () => {
  const { g, p } = listed(10);
  assert.equal(g.stock.history.length, 24);
  trade(g, p, 'buy', 50);
  near(p.shares * g.stock.price, 500);
  g.stock.price *= 2;
  trade(g, p, 'sell', 100);
  near(p.coins, 1500);
  assert.deepEqual([p.shares, p.invested], [0, 0]);
});

test('the Day Trader badge counts one profitable sale per price update', () => {
  const { g, p } = listed(10);
  p.stats.trades = 100;
  trade(g, p, 'buy', 100);
  trade(g, p, 'sell', 1);
  assert.equal(p.stats.trades, 100); // no profit, so the next sale still counts
  g.stock.price *= 2;
  for (let i = 0; i < 5; i++) trade(g, p, 'sell', 50);
  assert.equal(p.stats.trades, 101);
  g.stock.tick++;
  trade(g, p, 'sell', 50);
  assert.equal(p.stats.trades, 102);
});

test('$MEME follows guild earnings at a market-like valuation, splits, and closes for the new season', () => {
  const { g } = listed(1);
  g.rate = 1e4;
  tickStock(g, 15 * 60_000 * 1160, dice());
  const { price, eps, pe, cap, yield: dividend } = stockQuote(g);
  near(price, eps * pe);
  assert.ok(Math.abs(cap / pe / (1e4 * 7200) - 1) < 0.01); // earnings caught up with two hours of production
  assert.ok(pe > 8 && pe < 50);
  near(dividend, 0.4 / pe);
  assert.ok(g.stock.split > 1 && price < 1000);
  endSeason(g, 15 * 60_000 * 1160, []);
  assert.equal(tickStock(g, 15 * 60_000 * 1161, dice()), undefined);
  assert.equal(g.stock.shares, 0);
});

test('$MEME reports one-off income slowly, and ignores the money printer', () => {
  const after = (change: (g: Guild) => void) => {
    const { g } = listed(10);
    change(g);
    tickStock(g, 15 * 60_000 * 1061, dice());
    return g.stock.price;
  };
  const base = after(() => {});
  const lump = after((g) => { g.unreported += 10 * 3600; }); // an hour of production at once
  assert.ok(lump > base && lump < base * 1.01);
  assert.equal(after((g) => { g.rallyUntil = Infinity; }), base);
});

test('$MEME dividends count as earnings once, but not as company earnings', () => {
  const { g, p } = setup();
  p.shares = 10;
  g.dividendIdx += 5;
  settle(g, p);
  settle(g, p);
  assert.deepEqual([p.coins, p.earned, g.progress, g.unreported], [50, 50, 50, 0]);
});

test('DRIP buys at each update\'s own price, and a robber can\'t reach it', () => {
  const { g, p } = setup(1000);
  const off = newPlayer(g);
  const update = (price: number) => { // no mood roll: pin the price, and with it the dividend
    Object.assign(g.stock, { earnings: 1e6, pe: price / 1000, shares: 1e3, price });
    const before = g.dividendIdx;
    tickStock(g, (g.stock.tick + 1) * 900_000, () => 0.5);
    return { price: g.stock.price, dividend: g.dividendIdx - before };
  };
  g.stock.tick = 1;
  g.stock.shares = 1e3;
  Object.assign(p, { shares: 10, invested: 500 });
  off.shares = 10;
  setDrip(p, true);
  let shares = 10;
  let spent = 0;
  for (const price of [40_000, 12_000, 30_000]) {
    const at = update(price);
    spent += shares * at.dividend;
    shares += (shares * at.dividend) / at.price;
  }
  assert.deepEqual(pickMarks(g, off, [{ id: 'p', player: { ...p, seen: 1 } }], undefined, 0).map((m) => m.loot), [100]); // a tenth of the coins alone
  settle(g, p);
  settle(g, off);
  near(p.shares, shares);
  near(p.invested, 500 + spent);
  near(p.earned, spent);
  near(p.coins, 1000);
  near(g.progress, spent + off.earned);
  near(g.unreported, 0);
  assert.equal(off.shares, 10);
  assert.ok(off.coins > 0 && off.coins < spent);
  setDrip(p, false);
  const { dividend } = update(20_000);
  settle(g, p);
  near(p.shares, shares);
  near(p.coins, 1000 + shares * dividend);
});

test('number formatting', () => {
  assert.deepEqual([0.1, 15, 999, 1500, 1.234e6, 1e36].map(fmt), ['0.1', '15', '999', '1.5K', '1.23M', '1.00e36']);
});

test('raid boss: spawns on schedule, splits loot by damage, or escapes', () => {
  const { g, p } = setup();
  g.rate = 10;
  assert.equal(rollBoss(g, 1000, 0), undefined); // schedules the first one
  assert.ok(rollBoss(g, g.nextBoss, 0)); // 4,000 HP
  const hp = g.boss!.maxHp;
  assert.equal(hp, 4000);
  assert.equal(hitBoss(g, 'a', 3000, g.boss!.until - 1), undefined);
  assert.ok(hitBoss(g, 'b', 99_999, g.boss!.until - 1)?.includes('MVP <@a>'));
  assert.equal(g.boss, null);
  near(g.loot.a, 6000);
  near(g.loot.b, 2000); // only the damage that landed counts
  collectLoot(g, p, 'a');
  near(p.coins, 6000);
  assert.equal(g.loot.a, undefined);

  assert.ok(rollBoss(g, g.nextBoss, 0));
  hitBoss(g, 'a', 100, g.boss!.until - 1);
  assert.equal(tickBoss(g, g.boss!.until - 1), undefined);
  assert.ok(tickBoss(g, g.boss!.until)?.includes('escaped'));
  assert.equal(g.boss, null);
});

test('boss affixes: swarming rewards more fighters, bounties pay the finisher', () => {
  const { g } = setup();
  g.rate = 10;
  rollBoss(g, 1000, 0);
  rollBoss(g, g.nextBoss, 0);
  const t = g.boss!.until - 1;
  g.boss!.affix = AFFIXES.findIndex((a) => a.tag.includes('Swarming'));
  hitBoss(g, 'a', 100, t);
  hitBoss(g, 'b', 100, t);
  hitBoss(g, 'c', 100, t);
  assert.deepEqual(Object.values(g.boss!.dmg), [100, 150, 200]);
  g.boss!.affix = AFFIXES.findIndex((a) => a.tag.includes('Bounty'));
  assert.match(hitBoss(g, 'c', 1e9, t)!, /finishing blow/);
  near(g.loot.c, 2 * (200 + 3550) + 4000);
});

test('seasons end on Mondays, crown the top earner and start everyone fresh', () => {
  const sunday = Date.UTC(2026, 11, 13, 12);
  assert.equal(nextSeasonEnd(sunday), Date.UTC(2026, 11, 14));
  const { g, p } = setup(1000);
  buyGen(g, p, 0, 1);
  work(g, p, 5000, 0.99);
  g.era = 9;
  const news = endSeason(g, sunday, [{ id: 'a', score: 5 }, { id: 'b', score: 1 }]);
  assert.match(news, /Season 1 is over.*<@a> is the 💸 Hustler champion with 5 stimulus checks cashed.*🥈 <@b>.*record: Era 9.*\+10 ⭐.*Season 2[\s\S]*Tycoon/);
  assert.deepEqual([g.season, g.champion, g.era, g.record, g.stars, g.seasonEnds], [2, 'a', 1, 9, 10, Date.UTC(2026, 11, 14)]);
  settle(g, p);
  assert.deepEqual([p.season, p.earned, p.coins, p.rate], [2, 0, 0, 0]);
  // Stars start one era short of the record and grow past it.
  assert.deepEqual([7, 8, 9, 10].map((era) => starsFor({ ...g, era })), [0, 5, 10, 15]);
});

test('badges have endless tiers that each boost production', () => {
  const { g, p } = setup(1e6);
  buyGen(g, p, 1, 9);
  const rate = p.rate;
  const before = { ...p.stats };
  buyGen(g, p, 0, 1);
  const badge = newBadges(g, p, before, 'x');
  assert.match(badge!.notice, /Landlord I\*\*/);
  near(p.rate, (rate + 0.1) * 1.02);
  near(g.rate, p.rate);
  assert.deepEqual([badgeTier('work', 99), badgeTier('work', 100), badgeTier('work', 999), badgeTier('work', 1e6)], [0, 1, 1, 5]);
  assert.equal(roman(14), 'XIV');
});

test('the next badge on Home is never the daily bonus one', () => {
  const { g, p } = setup();
  for (const key of Object.keys(BADGES) as (keyof typeof BADGES)[]) p.stats[key] = BADGES[key].base;
  p.stats.dailies = 9; // the closest to its next tier
  p.stats.heists = 5;
  assert.match(JSON.stringify(renderPanel({ g, p, userId: 'x', view: 'home', now: 0, top: [], shame: [], marks: [], members: 1 })), /next: 🥷 Cat Burglar II \(5\/10/);
});
