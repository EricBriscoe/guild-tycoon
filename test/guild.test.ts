import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { GameRequest, GuildDO as Guild } from '../src/guild.ts';

// Run the real Durable Object on Node: stub the Workers base class and back its storage with SQLite.
registerHooks({
  resolve: (specifier, context, next) => specifier === 'cloudflare:workers'
    ? { url: 'data:text/javascript,export class DurableObject {}', shortCircuit: true }
    : next(specifier, context),
});
const { GuildDO } = await import('../src/guild.ts');

function setup() {
  const db = new DatabaseSync(':memory:');
  const exec = (query: string, ...bindings: (string | number)[]) => {
    if (query.includes('CREATE TABLE')) return db.exec(query);
    const statement = db.prepare(query);
    statement.setReadBigInts(true); // like Workers, return integers past 2^53 as doubles instead of throwing
    const rows = statement.all(...bindings).map((row) =>
      Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'bigint' ? Number(v) : v])));
    return { toArray: () => rows, one: () => rows[0] };
  };
  const open = (): Guild => new GuildDO({ storage: { sql: { exec } } } as never, {} as never);
  const edit = (table: string, id: string | number, change: object) =>
    db.prepare(`UPDATE ${table} SET data = json_patch(data, ?) WHERE id = ?`).run(JSON.stringify(change), id);
  const player = (id: string) => JSON.parse(db.prepare('SELECT data FROM players WHERE id = ?').get(id)!.data as string);
  return { open, edit, player, db };
}
const act = (guild: Guild, userId: string, customId: string, rest: Partial<GameRequest> = {}) =>
  JSON.stringify(guild.interact({ userId, customId, token: 't', ...rest }));

test("the hall of shame ranks this season's three biggest losers, biggest first", () => {
  const { open, edit } = setup();
  const guild = open();
  const losses = { small: 1e12, big: 5e18, middle: 3e15, tiny: 10, clean: 0 };
  for (const [id, lost] of Object.entries(losses)) {
    act(guild, id, 'nav:home');
    edit('players', id, { lost });
  }
  act(guild, 'before', 'nav:home');
  edit('players', 'before', { lost: 9e18, season: 0 }); // hasn't played since last season
  const shame = act(guild, 'clean', 'nav:top').split('Hall of shame')[1];
  assert.deepEqual([...shame.matchAll(/<@(\w+)>/g)].map((m) => m[1]), ['big', 'middle', 'small']);
});

test('a draw that comes due while the guild is idle runs on the next visit, before anything else', (t) => {
  const { open, edit, player } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 16, 1) });
  for (const id of ['a', 'b', 'c']) act(open(), id, 'nav:home');
  edit('players', 'a', { coins: 1000 });
  assert.match(act(open(), 'a', 'act:ticket:1'), /Jackpot 20 🪙.*1 of 1 tickets/);

  t.mock.timers.setTime(Date.UTC(2026, 11, 16, 23));
  edit('players', 'b', { coins: 1000 });
  const late = act(open(), 'b', 'act:ticket:1'); // too late for the 04:00 draw
  assert.match(late, /<@a> won the \*\*20 🪙\*\* jackpot with 1 of 1 tickets/);
  assert.match(late, new RegExp(`Jackpot 20 🪙, drawn <t:${Date.UTC(2026, 11, 17) / 1000}:R>`));
  assert.equal(player('a').coins, 980);

  // Grabbing a check doesn't open the panel, so the news of the win waits for one that does.
  act(open(), 'a', 'drop:1');
  assert.equal(player('a').coins, 980);
  assert.match(act(open(), 'a', 'nav:home'), /JACKPOT.*New badge.*Jackpot Hunter I/);
  assert.equal(player('a').coins, 1000);
  assert.doesNotMatch(act(open(), 'a', 'nav:home'), /JACKPOT/);
});

test("a season's last draw pays out in the new season", (t) => {
  const { open, edit, player } = setup();
  const end = Date.UTC(2026, 11, 21);
  t.mock.timers.enable({ apis: ['Date'], now: end - 3_600_000 });
  act(open(), 'a', 'nav:home');
  edit('players', 'a', { coins: 1e6 });
  edit('guild', 1, { seasonEnds: end });
  assert.match(act(open(), 'a', 'act:ticket:max'), /paid in Season 2 coins/);
  t.mock.timers.setTime(end);
  act(open(), 'a', 'nav:home');
  assert.deepEqual([player('a').season, player('a').coins], [2, 7200]);
});

test('the hall of shame starts empty each season, even with old losses still to collect', (t) => {
  const { open, edit, player } = setup();
  const end = Date.UTC(2026, 11, 21);
  t.mock.timers.enable({ apis: ['Date'], now: end - 3_600_000 });
  t.mock.method(Math, 'random', () => 0); // the first ticket holder wins
  for (const id of ['a', 'b']) {
    act(open(), id, 'nav:home');
    edit('players', id, { coins: 1e6, lost: 5e5 });
  }
  edit('guild', 1, { seasonEnds: end });
  for (const id of ['a', 'b']) act(open(), id, 'act:ticket:max');
  assert.match(act(open(), 'b', 'nav:top'), /Hall of shame/);
  t.mock.timers.setTime(end);
  const panel = act(open(), 'b', 'nav:top');
  assert.match(panel, /> 🎟️ \*\*Rekt\.\*\*\\n/);
  assert.doesNotMatch(panel, /Hall of shame/);
  assert.deepEqual([player('b').season, player('b').lost, player('b').stats.rekt], [2, 0, 1]);
});

test('a guild saved in the YOLO days keeps its jackpot, badges and coins, and starts the hall of shame afresh', (t) => {
  const { open, edit, player, db } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 26, 1) });
  act(open(), 'a', 'nav:home');
  const old = { coins: 5e6, lastYolo: 1, lastYoloNews: 1, yoloLost: 1.1e20, stats: { yolos: 12, rekt: 17, jackpots: 1 } };
  edit('players', 'a', old);
  edit('guild', 1, { pot: 750, tickets: null, draws: null, nextDraw: null }); // json_patch drops null keys
  assert.equal(JSON.parse(db.prepare('SELECT data FROM guild').get()!.data as string).tickets, undefined);

  const panel = act(open(), 'a', 'nav:top');
  assert.match(panel, /Degen II · 💀 Rekt II · 🎰 Jackpot Hunter I/);
  assert.doesNotMatch(panel, /Hall of shame/);
  assert.match(act(open(), 'a', 'nav:home'), /Jackpot 750 🪙/);
  const { coins, yoloLost, stats } = player('a');
  assert.deepEqual([coins, yoloLost, stats], [5e6, 1.1e20, old.stats]);
});

test('a jackpot left over from an old season is cut to an hour of guild income', (t) => {
  const { open, edit } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 28, 1) });
  act(open(), 'a', 'nav:home');
  edit('guild', 1, { pot: 1e19, nextDraw: null });
  assert.match(act(open(), 'a', 'nav:home'), /Jackpot 7.2K 🪙/);
});
