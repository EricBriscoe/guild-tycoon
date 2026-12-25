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
  return { open, edit, player };
}
const act = (guild: Guild, userId: string, customId: string, rest: Partial<GameRequest> = {}) =>
  JSON.stringify(guild.interact({ userId, customId, token: 't', ...rest }));

test('the hall of shame ranks the three biggest losers, biggest first', () => {
  const { open, edit } = setup();
  const guild = open();
  const losses = { small: 1e12, big: 5e18, middle: 3e15, tiny: 10, clean: 0 };
  for (const [id, yoloLost] of Object.entries(losses)) {
    act(guild, id, 'nav:home');
    edit('players', id, { yoloLost });
  }
  const shame = act(guild, 'clean', 'nav:top').split('Hall of shame')[1];
  assert.deepEqual([...shame.matchAll(/<@(\w+)>/g)].map((m) => m[1]), ['big', 'middle', 'small']);
});

test('YOLO losses add up and survive a new season', () => {
  const { open, edit, player } = setup();
  act(open(), 'a', 'nav:home');
  const { random } = Math;
  Math.random = () => 0.99; // every bet loses
  try {
    edit('players', 'a', { coins: 1000 });
    act(open(), 'a', 'act:yolo:50');
    edit('players', 'a', { lastYolo: 0 });
    act(open(), 'a', 'act:yolo:all');
    assert.deepEqual([player('a').coins, player('a').yoloLost], [0, 1000]);
    edit('guild', 1, { seasonEnds: 1, era: 9 });
    act(open(), 'a', 'nav:home');
  } finally {
    Math.random = random;
  }
  assert.deepEqual([player('a').season, player('a').yoloLost, player('a').stats.rekt], [2, 1000, 2]);
});
