import { DurableObject } from 'cloudflare:workers';
import {
  buyGen, buyTool, daily, eraName, fund, newGuild, newPlayer, rally, settle, tick, voteAscend, work,
} from './game.ts';
import type { Guild, Player, Result } from './game.ts';
import { renderPanel, renderTop } from './ui.ts';
import type { Amount, TopRow, View } from './ui.ts';

export interface GameRequest {
  userId: string;
  /** Slash command name, or undefined for a component click. */
  command?: string;
  customId?: string;
}
export interface GameResponse {
  /** Discord interaction response. */
  response: object;
  /** Public messages to post in the channel. */
  announcements: string[];
}

const ACTIVE_MS = 48 * 3_600_000;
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
    this.g = saved ? JSON.parse(saved.data) : newGuild(Date.now());
  }

  interact({ userId, command, customId }: GameRequest): GameResponse {
    const g = this.g;
    const now = Date.now();
    const before = { era: g.era, ascensions: g.ascensions };
    tick(g, now);

    const saved = this.sql.exec<{ data: string }>('SELECT data FROM players WHERE id = ?', userId).toArray()[0];
    const p: Player = saved ? JSON.parse(saved.data) : newPlayer(g);
    settle(g, p, now);

    const [kind, name, ...args] = (customId ?? 'nav:home:1').split(':');
    let view: View = 'home';
    let amount: Amount = 1;
    let result: Result | undefined;
    if (kind === 'nav') {
      view = name as View;
      amount = parseAmount(args[0]);
    } else if (kind === 'amt') {
      view = 'build';
      amount = parseAmount(name);
    } else if (kind === 'act') {
      const who = `<@${userId}>`;
      if (name === 'work') result = work(g, p, now, Math.random());
      else if (name === 'tool') result = buyTool(p);
      else if (name === 'daily') result = daily(g, p, now);
      else if (name === 'rally') result = rally(g, now, who);
      else if (name === 'buy') {
        view = 'build';
        amount = parseAmount(args[1]);
        result = buyGen(g, p, Number(args[0]), amount);
      } else {
        view = 'guild';
        result = name === 'fund' ? fund(g, p, Number(args[0]), who) : voteAscend(g, userId, this.votesNeeded(now), who);
      }
    }

    this.sql.exec('INSERT OR REPLACE INTO guild (id, data) VALUES (1, ?)', JSON.stringify(g));
    this.sql.exec(
      'INSERT OR REPLACE INTO players (id, run, earned, rate, idx, seen, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
      userId, p.run, p.earned, p.rate, p.idx, p.seen, JSON.stringify(p),
    );

    const announcements = result?.announce ? [result.announce] : [];
    if (g.ascensions === before.ascensions && g.era > before.era) {
      announcements.push(`🎉 The guild has entered the **${eraName(g.era)}** (Era ${g.era})! All production doubled.`);
    }

    if (command === 'top') {
      return { response: { type: CHANNEL_MESSAGE, data: renderTop(g, now, this.top()) }, announcements };
    }
    const data = renderPanel({
      view, amount, g, p, userId, now, notice: result?.notice,
      top: view === 'top' ? this.top() : [],
      members: view === 'guild' ? this.count('SELECT COUNT(*) AS n FROM players') : 0,
      votesNeeded: view === 'guild' ? this.votesNeeded(now) : 0,
    });
    return { response: { type: command ? CHANNEL_MESSAGE : UPDATE_MESSAGE, data }, announcements };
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
}

const parseAmount = (raw?: string): Amount => (raw === 'max' ? 'max' : raw === '10' ? 10 : 1);
