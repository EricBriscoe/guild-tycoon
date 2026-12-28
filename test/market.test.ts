import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIGNALS, SOLID, freshMarket, hear, listeningFor, pull, stepMarket } from '../src/market.ts';
import type { Market, Signal } from '../src/market.ts';
import { WORDS } from '../src/words.ts';

const KEYS = Object.keys(SIGNALS) as Signal[];
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
};
const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)];

/** A market in one state, stepped many times from there: how its froth moves without the pull back to the anchor. */
function moves(state: () => Partial<Market>, count: number, rand = dice(1)) {
  return Array.from({ length: count }, () => (stepMarket({ ...freshMarket(), ...state() }, SOLID + 40, 100, 0, rand).pe - SOLID) / 40 / pull(40));
}
const crowd = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, 6]));

test('no mood is worth more than another, on average, whatever the players do', () => {
  const everything = () => Object.fromEntries(KEYS.map((key) => [key, crowd(8)]));
  for (const mood of ['calm', 'buildup', 'mania', 'hangover', 'recovery'] as const) {
    for (const heard of [() => ({}), everything]) {
      const mean = average(moves(() => ({ mood, age: 20, base: Math.log(25), heard: heard() }), 25_000));
      assert.ok(Math.abs(mean - 1) < 0.004, `${mood}: ${mean}`);
    }
  }
});

test('knowing a signal means being right most of the time, and paying for it the rest', () => {
  const wiring = { ...Object.fromEntries(KEYS.map((key) => [key, { weight: 1 }])), heists: { dial: 'lean', weight: 1 } } as Market['wiring'];
  const pushed = moves(() => ({ wiring: { ...wiring }, heard: { heists: crowd(8) } }), 60_000);
  assert.ok(pushed.filter((move) => move > 1).length / pushed.length > 0.75);
  assert.ok(Math.abs(average(pushed) - 1) < 0.002);
});

test('a crowd counts for more than one loud player, and doing it all the time stops working', () => {
  const effect = (people: number, usual = 0) => {
    const wiring = { ...Object.fromEntries(KEYS.map((key) => [key, { weight: 1 }])), heists: { dial: 'lean', weight: 1 } } as Market['wiring'];
    return median(moves(() => ({ wiring: { ...wiring }, usual: { heists: usual }, heard: { heists: crowd(people) } }), 20_000)) - 1;
  };
  assert.ok(effect(6) > 1.8 * effect(1));
  assert.ok(effect(1) > 0.003);
  assert.ok(Math.abs(effect(6, 0.75)) < 0.003);
  const m = freshMarket();
  for (let i = 0; i < 1000; i++) hear(m, 'work', 'masher');
  stepMarket(m, 22, 100, 0, dice(1));
  assert.ok(m.usual.work! < 0.034);
  assert.deepEqual(m.heard, {}); // who did what is forgotten once it has moved the market
});

test('bubbles grow likelier to pop the longer and higher they go, but never surely', () => {
  const popped = (age: number, height: number) =>
    moves(() => ({ mood: 'mania', age, base: Math.log(40) - height, force: 1 }), 20_000).filter((move) => move < 0.8).length / 20_000;
  const [young, old, high] = [popped(1, 0.4), popped(60, 0.4), popped(60, 0.9)];
  assert.ok(young > 0.005 && young < old && old < high && high < 0.2, `${young} ${old} ${high}`);
});

test('weeks have booms and busts, odd headlines, and a P/E that stays in reach', () => {
  const highs: number[] = [], lows: number[] = [], news: string[] = [];
  for (let week = 0; week < 200; week++) {
    const rand = dice(week);
    const m = freshMarket();
    let pe = 22, high = 0, low = Infinity;
    for (let n = 0; n < 672; n++) {
      for (const key of KEYS) if (rand() < 0.1) hear(m, key, String(Math.floor(rand() * 5)));
      const step = stepMarket(m, pe, pe * 5, Math.floor(n / 4) % 24, rand);
      pe = step.pe;
      [high, low] = [Math.max(high, pe), Math.min(low, pe)];
      if (step.news) news.push(step.news);
    }
    highs.push(high);
    lows.push(low);
  }
  assert.ok(median(highs) > 35 && Math.max(...highs) < 1000);
  assert.ok(median(lows) < 16 && Math.min(...lows) > 9);
  const weekly = (pattern: RegExp) => news.filter((line) => pattern.test(line)).length / 200;
  assert.ok(weekly(/bubble pops/) > 0.5);
  assert.ok(weekly(/^(🔮|🎱|🛸|🐈‍⬛|🌕|🦆|🕰️|🐙)/u) > 0.5);
  assert.ok(weekly(/./) < 30);
  assert.ok(news.every((line) => !/[#]|undefined|NaN/.test(line)));
});

test('what a signal does differs between servers and changes at irregular times', () => {
  const wiringOf = (seed: number, ticks: number) => {
    const m = freshMarket();
    const rand = dice(seed);
    for (let n = 0; n < ticks; n++) stepMarket(m, 22, 100, 0, rand);
    return m.wiring;
  };
  assert.notDeepEqual(wiringOf(1, 1), wiringOf(2, 1));
  const [first, later] = [wiringOf(1, 1), wiringOf(1, 190)];
  const kept = KEYS.filter((key) => first[key]!.weight === later[key]!.weight).length;
  assert.ok(kept > 0 && kept < KEYS.length);
});

test('a secret word makes one odd headline that names nothing, then a new one sleeps', () => {
  assert.ok(WORDS.length > 400 && new Set(WORDS).size === WORDS.length && WORDS.every((word) => /^[a-z]+$/.test(word)));
  const rand = dice(5);
  const m = { ...freshMarket(), password: { word: 'waffle', sleep: 0, said: false } };
  assert.equal(listeningFor(m), 'waffle');
  m.password.said = true;
  const { news } = stepMarket(m, 22, 100.5, 0, rand);
  assert.match(news!, /^(🤫|🦜|📻)/u);
  assert.doesNotMatch(news!, /waffle/);
  assert.ok(m.password.sleep > 0 && !m.password.said);
  assert.equal(listeningFor(m), undefined);
});
