import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buyGen, daily, eraGoal, fmt, fund, genCost, maxAffordable, multiplier, newGuild, newPlayer, projectCost, rally,
  settle, starsFor, tick, voteAscend, work,
} from '../src/game.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);

function setup(coins = 0) {
  const g = newGuild(0);
  const p = newPlayer(g);
  p.coins = coins;
  return { g, p };
}

test('working earns coins and guild progress, with a cooldown', () => {
  const { g, p } = setup();
  work(g, p, 5000, 1);
  assert.equal(p.coins, 1);
  assert.equal(g.progress, 1);
  work(g, p, 5500, 1);
  assert.equal(p.coins, 1);
  work(g, p, 6000, 0);
  assert.equal(p.coins, 11);
});

test('max affordable matches the bulk cost formula', () => {
  const n = maxAffordable(0, 3, 1000);
  assert.ok(genCost(0, 3, n) <= 1000);
  assert.ok(genCost(0, 3, n + 1) > 1000);
});

test('passive income is settled lazily and feeds the era', () => {
  const { g, p } = setup(100);
  buyGen(g, p, 1, 1);
  assert.equal(g.rate, 1);
  tick(g, 60_000);
  settle(g, p, 60_000);
  near(p.coins, 60);
  near(g.progress, 60);
});

test('era advances mid-interval and doubles production from that moment', () => {
  const { g, p } = setup(1e9);
  buyGen(g, p, 1, 10); // 10/s
  const coins = p.coins;
  tick(g, 1_000_000); // era 1 needs 5,000 → 500s; the remaining 500s run at ×2
  settle(g, p, 1_000_000);
  assert.equal(g.era, 2);
  near(p.coins - coins, 5_000 + 10_000);
  near(g.progress, 10_000);
});

test('rally boosts only while active', () => {
  const { g, p } = setup(100);
  buyGen(g, p, 1, 1);
  rally(g, 0, 'x');
  assert.equal(multiplier(g, 0), 2);
  tick(g, 30 * 60_000); // 15 min at ×2, 15 min at ×1
  settle(g, p, 30 * 60_000);
  near(p.coins, 900 * 2 + 900);
  assert.match(rally(g, 30 * 60_000, 'x').notice, /recovering/);
});

test('funding a project levels it up and raises the multiplier', () => {
  const { g, p } = setup(projectCost(0, 0) + 5);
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

test('ascension needs enough votes, grants stars and resets players lazily', () => {
  const { g, p } = setup(1000);
  buyGen(g, p, 0, 1);
  assert.match(voteAscend(g, 'a', 2, 'a').notice, /unlocks/);
  g.era = 6;
  voteAscend(g, 'a', 2, 'a');
  assert.equal(g.ascensions, 0);
  voteAscend(g, 'b', 2, 'b');
  assert.equal(g.ascensions, 1);
  assert.equal(g.stars, starsFor(6));
  assert.deepEqual([g.era, g.rate, g.votes.length], [1, 0, 0]);
  tick(g, 10_000);
  settle(g, p, 10_000);
  assert.deepEqual([p.coins, p.rate, p.gens[0]], [0, 0, 0]);
  near(multiplier(g, 10_000), 1 + 0.1 * g.stars);
});

test('a long-idle guild catches up through many eras without hanging', () => {
  const { g, p } = setup(1e17);
  buyGen(g, p, 7, 100);
  tick(g, 365 * 86_400_000);
  assert.ok(g.era > 5);
  assert.ok(g.progress < eraGoal(g.era));
});

test('number formatting', () => {
  assert.deepEqual([0.1, 15, 999, 1500, 1.234e6, 1e36].map(fmt), ['0.1', '15', '999', '1.5K', '1.23M', '1.00e36']);
});
