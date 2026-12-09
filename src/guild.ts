import { DurableObject } from 'cloudflare:workers';
import {
  autoBuy, buyGen, buyTool, claimDrop, daily, eraName, fund, heist, newGuild, newPlayer, rally, rollDrop, settle, tick, tickStock, trade, voteAscend, work, yolo,
} from './game.ts';
import type { Guild, Player, Result } from './game.ts';
import { renderDrop, renderPanel, renderTop } from './ui.ts';
import type { Amount, TopRow, View } from './ui.ts';

export interface GameRequest {
  userId: string;
  /** Slash command name, or undefined for a component click. */
  command?: string;
  customId?: string;
  /** User picked in the heist menu. */
  target?: string;
}
export interface GameResponse {
  /** Discord interaction response. */
  response: object;
  /** Public messages to post in the channel: plain text or a full message payload. */
  announcements: (string | object)[];
}

const ACTIVE_MS = 48 * 3_600_000;
const EPHEMERAL = 64;
const CHANNEL_MESSAGE = 4;
const UPDATE_MESSAGE = 7;

/** One instance per Discord server; holds the whole guild's game state. */
export class GuildDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private g: Guild;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS guild (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS players (
        id TEXT PRIMARY KEY, run INTEGER NOT NULL, earned REAL NOT NULL, rate REAL NOT NULL,
        idx REAL NOT NULL, seen INTEGER NOT NULL, data TEXT NOT NULL
      );
    `);
    const saved = this.sql.exec<{ data: string }>('SELECT data FROM guild').toArray()[0];
    this.g = { ...newGuild(Date.now()), ...(saved && JSON.parse(saved.data)) };
  }

  interact({ userId, command, customId, target }: GameRequest): GameResponse {
    const g = this.g;
    const now = Date.now();
    const before = { era: g.era, ascensions: g.ascensions };
    tick(g, now);
    const stockNews = tickStock(g, now);

    const p = this.load(userId) ?? newPlayer(g);
    settle(g, p);
    p.seen = now;
    const who = `<@${userId}>`;

    const [kind, name, ...args] = (customId ?? 'nav:home').split(':');
    let view: View = 'home';
    let result: Result | undefined;
    if (kind === 'nav') {
      view = name as View;
    } else if (kind === 'amt') {
      view = 'build';
      p.buyAmount = parseAmount(name);
    } else if (kind === 'drop') {
      const claim = claimDrop(g, p, Number(name), userId, now);
      this.persist(userId, p);
      return {
        response: claim.claimed
          ? { type: UPDATE_MESSAGE, data: renderDrop(claim.notice) }
          : { type: CHANNEL_MESSAGE, data: { content: claim.notice, flags: EPHEMERAL } },
        announcements: this.eraNews(before),
      };
    } else if (kind === 'heist') {
      view = 'heist';
      const mark = target && target !== userId ? this.load(target) : undefined;
      if (mark) settle(g, mark);
      result = target === userId
        ? { notice: '🥷 You pat your own pockets. Nothing changes.' }
        : heist(g, p, mark, now, Math.random(), who, `<@${target}>`);
      if (mark) this.save(target!, mark);
    } else if (kind === 'act') {
      if (name === 'work') result = work(g, p, now, Math.random());
      else if (name === 'tool') result = buyTool(p);
      else if (name === 'daily') result = daily(g, p, now);
      else if (name === 'rally') result = rally(g, now, who);
      else if (name === 'yolo') result = yolo(g, p, args[0], now, Math.random(), Math.random(), who);
      else if (name === 'stonk') {
        view = 'stonks';
        result = trade(g, p, args[0], Number(args[1]));
      } else if (name === 'auto') {
        view = 'build';
        result = autoBuy(g, p);
      } else if (name === 'buy') {
        view = 'build';
        result = buyGen(g, p, Number(args[0]), parseAmount(args[1]));
      } else {
        view = 'guild';
        result = name === 'fund' ? fund(g, p, Number(args[0]), who) : voteAscend(g, userId, this.votesNeeded(now), who);
      }
    }

    settle(g, p); // resets the player straight away if their vote just ascended the guild
    const drop = rollDrop(g, userId, now, Math.random());
    this.persist(userId, p);
    const announcements = [
      ...(result?.announce ? [result.announce] : []),
      ...this.eraNews(before),
      ...(stockNews ? [stockNews] : []),
      ...(drop ? [renderDrop(drop, g.drop)] : []),
    ];

    if (command === 'top') {
      return { response: { type: CHANNEL_MESSAGE, data: renderTop(g, now, this.top()) }, announcements };
    }
    const data = renderPanel({
      view, g, p, userId, now, notice: result?.notice,
      top: view === 'top' ? this.top() : [],
      shame: view === 'top' ? this.shame() : [],
      members: view === 'guild' ? this.count('SELECT COUNT(*) AS n FROM players') : 0,
      votesNeeded: view === 'guild' ? this.votesNeeded(now) : 0,
    });
    return { response: { type: command ? CHANNEL_MESSAGE : UPDATE_MESSAGE, data }, announcements };
  }

  private eraNews(before: { era: number; ascensions: number }) {
    const g = this.g;
    return g.ascensions === before.ascensions && g.era > before.era
      ? [`🎉 The guild has entered the **${eraName(g.era)}** (Era ${g.era})! All production doubled.`]
      : [];
  }

  private saveGuild() {
    this.sql.exec('INSERT OR REPLACE INTO guild (id, data) VALUES (1, ?)', JSON.stringify(this.g));
  }

  private persist(userId: string, p: Player) {
    this.saveGuild();
    this.save(userId, p);
  }

  private load(id: string): Player | undefined {
    const saved = this.sql.exec<{ data: string }>('SELECT data FROM players WHERE id = ?', id).toArray()[0];
    return saved && { ...newPlayer(this.g), ...JSON.parse(saved.data) };
  }

  private save(id: string, p: Player) {
    this.sql.exec(
      'INSERT OR REPLACE INTO players (id, run, earned, rate, idx, seen, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, p.run, p.earned, p.rate, p.idx, p.seen, JSON.stringify(p),
    );
  }

  private count(query: string, ...bindings: number[]) {
    return this.sql.exec<{ n: number }>(query, ...bindings).one().n;
  }

  /** Half of the recently active members, at most three. */
  private votesNeeded(now: number) {
    const active = this.count('SELECT COUNT(*) AS n FROM players WHERE seen > ?', now - ACTIVE_MS);
    return Math.max(1, Math.min(3, Math.ceil(active / 2)));
  }

  private top(): TopRow[] {
    return this.sql.exec<TopRow & Record<string, SqlStorageValue>>(
      `SELECT id, earned + rate * (? - idx) AS earned, rate FROM players
       WHERE run = ? ORDER BY 2 DESC LIMIT 10`,
      this.g.idx, this.g.ascensions,
    ).toArray();
  }

  private shame(): TopRow[] {
    return this.sql.exec<TopRow & Record<string, SqlStorageValue>>(
      `SELECT id, json_extract(data, '$.yoloLost') AS earned, rate FROM players
       WHERE json_extract(data, '$.yoloLost') >= 1 ORDER BY 2 DESC LIMIT 3`,
    ).toArray();
  }
}

const parseAmount = (raw?: string): Amount => (raw === 'max' ? 'max' : raw === '10' ? 10 : 1);
