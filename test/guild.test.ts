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
const { default: worker } = await import('../src/index.ts');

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

test('$MEME bought before it had moods keeps its value, and moves on from there', (t) => {
  const { open, edit, player, db } = setup();
  const now = Date.UTC(2026, 11, 30, 12);
  t.mock.timers.enable({ apis: ['Date'], now });
  act(open(), 'a', 'nav:home');
  edit('players', 'a', { shares: 7, invested: 900 });
  const tick = now / 900_000;
  edit('guild', 1, { market: null, stock: { price: 340, tick, history: [340], earnings: 1e6, pe: 34, shares: 1e5, split: 10 } });
  assert.match(act(open(), 'a', 'nav:stonks'), /Bag 🪙 \*\*2\.38K\*\*/);
  t.mock.timers.setTime(now + 900_000);
  act(open(), 'a', 'nav:stonks');
  const { stock } = JSON.parse(db.prepare('SELECT data FROM guild').get()!.data as string);
  assert.ok(stock.price > 200 && stock.price < 450);
  assert.deepEqual([player('a').shares, stock.shares, stock.split], [7, 1e5, 10]);
});

test('actions reach the market without giving its plans away on screen', (t) => {
  const { open, edit, db } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 30, 12) });
  act(open(), 'a', 'nav:home');
  assert.match(act(open(), 'a', 'nav:stonks'), /isn't open yet/);
  edit('players', 'a', { coins: 1e4 });
  edit('guild', 1, { stock: { shares: 1100, earnings: 5000 } });
  const screens = ['act:work', 'act:work', 'act:daily', 'act:stonk:buy:25', 'nav:stonks'].map((id) => {
    t.mock.timers.tick(2000);
    return act(open(), 'a', id);
  });
  const { market } = JSON.parse(db.prepare('SELECT data FROM guild').get()!.data as string);
  assert.deepEqual(market.heard, { work: { a: 2 }, dailies: { a: 1 }, buys: { a: 1 } });
  assert.doesNotMatch(screens.join(), /wiring|omens|password|"lean"|hangover/);
});

test('the DRIP button pays out first, then reinvests from there on without stirring the market', (t) => {
  const { open, edit, player, db } = setup();
  const now = Date.UTC(2026, 11, 30, 12);
  t.mock.timers.enable({ apis: ['Date'], now });
  act(open(), 'a', 'nav:home');
  edit('players', 'a', { shares: 7, dripIdx: null, drip: null }); // saved before DRIP existed
  edit('guild', 1, { drip: null, stock: { shares: 1e5, earnings: 1e8, pe: 22, price: 22_000, tick: now / 900_000 } });
  assert.match(act(open(), 'a', 'nav:stonks'), /paid to your wallet.*DRIP: off/);
  t.mock.timers.setTime(now + 900_000);
  assert.match(act(open(), 'a', 'act:drip:on'), /buying more \$MEME.*DRIP: on/);
  const { coins, shares } = player('a');
  assert.ok(coins > 0);
  assert.equal(shares, 7);
  t.mock.timers.setTime(now + 1_800_000);
  act(open(), 'a', 'nav:stonks');
  assert.equal(player('a').coins, coins);
  assert.ok(player('a').shares > 7);
  assert.deepEqual(JSON.parse(db.prepare('SELECT data FROM guild').get()!.data as string).market.heard, {});
});

test('the Worker reads the channel once per tick, where it may, and keeps only counts and whether the word was said', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 30, 12) });
  const { open, edit, db } = setup();
  const keys = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']) as CryptoKeyPair;
  const publicKey = Buffer.from(await crypto.subtle.exportKey('raw', keys.publicKey) as ArrayBuffer).toString('hex');
  const reads: string[] = [];
  let text = 'secret plans';
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, { method = 'GET', headers }: { method?: string; headers: Record<string, string> }) => {
    if (method !== 'GET') {
      sent.push(`${method} ${url.replace('https://discord.com/api/v10/', '')} ${headers.authorization ?? 'no token'}`);
      return Response.json({ id: 'news' });
    }
    reads.push(url);
    const said = (id: string, extra = {}) => ({ author: { id }, content: text, ...extra });
    return Response.json([said('ann'), said('ann'), said('bob', { reactions: [{ count: 3 }, { count: 1 }] }), said('robot', { author: { id: 'robot', bot: true } })]);
  });
  (globalThis as { scheduler?: object }).scheduler = { wait: async () => {} };
  const visit = async (app_permissions: bigint, HOME_CHANNELS?: string, name = 'tycoon', channel_id = '55') => {
    const body = JSON.stringify({
      type: 2, guild_id: '1', channel_id, app_permissions: String(app_permissions), token: 't', application_id: '9',
      member: { user: { id: 'ann' } }, data: { name },
    });
    const signature = Buffer.from(await crypto.subtle.sign('Ed25519', keys.privateKey, new TextEncoder().encode(`0${body}`))).toString('hex');
    const pending: Promise<unknown>[] = [];
    const guild = open();
    const res = await worker.fetch!(
      new Request('https://game', { method: 'POST', body, headers: { 'x-signature-ed25519': signature, 'x-signature-timestamp': '0' } }) as never,
      { DISCORD_PUBLIC_KEY: publicKey, DISCORD_TOKEN: 'x', HOME_CHANNELS, GUILD: { idFromName: () => 0, get: () => guild } } as never,
      { waitUntil: (p: Promise<unknown>) => pending.push(p) } as never,
    );
    assert.equal(res.status, 200);
    await Promise.all(pending);
    return res.text();
  };
  const both = (1n << 10n) | (1n << 16n);
  await visit(both);
  await visit(both);
  assert.equal(reads.length, 1);
  assert.match(reads[0], /channels\/55\/messages\?limit=100&after=\d{18,}$/);
  const saved = db.prepare('SELECT data FROM guild').get()!.data as string;
  assert.deepEqual(JSON.parse(saved).market.heard, { chatter: [2, 1], reactions: [1, 1, 1] });
  assert.doesNotMatch(saved, /secret|bob/);

  const password = () => JSON.parse(db.prepare('SELECT data FROM guild').get()!.data as string).market.password;
  const say = async (content: string) => {
    text = content;
    edit('guild', 1, { market: { password: { word: 'waffle', sleep: 0, said: false }, listened: 0 } });
    await visit(both);
    return password().said;
  };
  assert.equal(await say(''), false); // no Message Content
  assert.equal(await say('waffles? wafflemaker'), false);
  assert.equal(await say('waffle '.repeat(40)), false);
  assert.equal(await say('My kingdom for a WAFFLE!'), true);
  assert.doesNotMatch(db.prepare('SELECT data FROM guild').get()!.data as string, /kingdom|bob/);
  reads.length = 1;
  t.mock.timers.tick(900_000);
  await visit(1n << 10n); // may not read history here
  assert.equal(reads.length, 1);

  // With a home channel, everything public goes there as the bot, and other channels only get a private pointer.
  const home = '{"1":"77"}';
  const news = async (...where: [string?, string?, string?]) => {
    edit('guild', 1, { feed: { at: 0, id: '' }, drop: 0, nextDrop: 0, boss: null, nextBoss: 1 }); // a boss is due
    sent.length = 0;
    return visit(0n, ...where);
  };
  assert.doesNotMatch(await news(), /Go there/);
  assert.deepEqual(sent, ['POST webhooks/9/t?wait=true no token']);
  assert.match(await news(home), /discord\.com\/channels\/1\/77.*Go there/);
  assert.deepEqual(sent, ['POST channels/77/messages Bot x']);
  assert.doesNotMatch(await news(home, 'tycoon', '77'), /Go there/);
  assert.deepEqual(sent, ['POST channels/77/messages Bot x']);
  assert.doesNotMatch(await news('{"2":"77"}'), /Go there/); // another server's home
  assert.equal(JSON.parse(await visit(0n, home, 'top')).data.flags & 64, 64);
  assert.equal(JSON.parse(await visit(0n, home, 'top', '77')).data.flags & 64, 0);
  assert.equal(JSON.parse(await visit(0n, undefined, 'top')).data.flags & 64, 0);
  reads.length = 0;
  t.mock.timers.tick(900_000);
  await visit(both, home);
  assert.match(reads.join(), /channels\/55\/messages\?/); // $MEME still hears the chat where people play
});

test('the heist tab suggests marks to rob with one press, and remembers who did it', (t) => {
  const { open, edit, player } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 16, 1) });
  t.mock.method(Math, 'random', () => 0.1);
  for (const id of ['1', '2', '3']) act(open(), id, 'nav:home');
  edit('guild', 1, { mutators: [], boss: null });
  edit('players', '1', { coins: 1000 });
  edit('players', '2', { coins: 5000 });
  const rows = (panel: string) => [...panel.matchAll(/"custom_id":"heist:(\w+)"/g)].map((m) => m[1]);
  const tab = act(open(), '1', 'nav:heist');
  assert.deepEqual(rows(tab), ['2']); // not themselves, nor anyone with nothing to take
  assert.match(tab, /<@2> · \*\*500 🪙\*\* at stake/);
  const after = act(open(), '1', 'heist:2');
  assert.match(after, /Clean getaway: \+500/);
  assert.deepEqual([player('1').coins, player('2').coins, player('2').robber], [1500, 4500, '<@1>']);
  assert.deepEqual(rows(after), []); // on high alert now
  t.mock.timers.tick(60_000);
  assert.match(act(open(), '2', 'nav:heist'), /<@1> · .*robbed you <t:/);
  const { seen } = player('1');
  t.mock.method(Math, 'random', () => 0.59); // 40%, plus 20 for the one away longest
  assert.match(act(open(), '3', 'heist', { target: '1' }), /Clean getaway: \+100/); // the picker still works
  assert.equal(player('1').seen, seen); // being robbed isn't playing
});

test('players hear once in the news, and on the Guild tab, that the rules change next season', (t) => {
  const { open, edit } = setup();
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 29) });
  act(open(), 'a', 'nav:home');
  edit('guild', 1, { season: 3, stars: 50, seasonEnds: Date.UTC(2027, 0, 4), rulesTold: false, feed: { at: 0 } });
  assert.match(act(open(), 'a', 'nav:home'), /"publish".*From Season 4, eras take longer.*50 ⭐ will give ×4\.5, not ×29\.5/);
  assert.doesNotMatch(act(open(), 'a', 'nav:home'), /"publish"/);
  assert.match(act(open(), 'a', 'nav:guild'), /each ×1\.07 production.*📣 \*\*From Season 4/);
  t.mock.timers.setTime(Date.UTC(2027, 0, 4, 1));
  const after = act(open(), 'a', 'nav:guild');
  assert.match(after, /each \+7% production/);
  assert.doesNotMatch(after, /From Season/);
  assert.match(after, /New rules: each ⭐ now adds 7%/);
});
