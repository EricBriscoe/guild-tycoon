import { DurableObject } from 'cloudflare:workers';
import {
  autoBuy, buyGen, buyTickets, buyTool, claimDrop, collectDraws, collectLoot, contest, daily, drawLottery, newBadges, endSeason, hitBoss, nextSeasonEnd, oldRules, rollBoss, rollMutators, tickBoss, eraName, fmt, fund, gossip, heist, newGuild, newPlayer, pickMarks, rally, rollDrop, rulesNotice, setDrip, settle, starMult, tick, tickStock, trade, work,
} from './game.ts';
import type { Guild, Player, Result } from './game.ts';
import { listeningFor } from './market.ts';
import { renderFeed, renderPanel, renderTop } from './ui.ts';
import type { Amount, TopRow, View } from './ui.ts';

export interface GameRequest {
  userId: string;
  /** Slash command name, or undefined for a component click. */
  command?: string;
  customId?: string;
  /** User picked in the heist menu, for a mark who isn't on the list. */
  target?: string;
  /** This interaction's token, used to post or later edit the news message. */
  token: string;
  /** Message the clicked component belongs to. */
  messageId?: string;
  /** Link to the server's home channel, when this is happening somewhere else. */
  home?: string;
}
/** A news update for the Worker to deliver once the interaction response is out. */
export interface Publish {
  /** Existing news message to edit; when absent or gone, post a new one. */
  edit?: { token: string; id: string };
  body: object;
}
/** Move the champion role from last season's winner to the new one. */
export interface Crown {
  winner?: string;
  previous?: string;
}
export interface GameResponse {
  /** Discord interaction response. */
  response: object;
  publish?: Publish;
  crown?: Crown;
  /** Read the channel's recent activity, listening for a word if there is one, and report it to `hearChannel`. */
  listen?: { word?: string };
}

/** A new guild's first season runs at least this long. */
const FIRST_SEASON_MS = 2 * 86_400_000;
const AWAY_MS = 3_600_000;
const EPHEMERAL = 64;
/** Interaction tokens can edit their messages for 15 minutes; rotate a little before that. */
const FEED_MS = 13 * 60_000;
const FEED_LINES = 10;
const CHANNEL_MESSAGE = 4;
const UPDATE_MESSAGE = 7;
/** The market's dice, which nobody can predict from earlier rolls. */
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** What happened since a returning player last played. */
function welcomeBack(g: Guild, p: Player, away: { coins: number; run: number; seen: number }, now: number) {
  if (!away.seen || now - away.seen < AWAY_MS) return;
  if (p.run !== away.run) return `🏁 Season ${g.season} started. ×${fmt(starMult(g))} production from ⭐.`;
  return `💤 +${fmt(p.coins - away.coins)} 🪙 since <t:${Math.floor(away.seen / 1000)}:R>.`;
}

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

  interact({ userId, command, customId, target, token, messageId, home }: GameRequest): GameResponse {
    const g = this.g;
    const now = Date.now();
    const before = { era: g.era, ascensions: g.ascensions };
    tick(g, now);
    const previous = g.champion;
    const seasonNews = this.endSeason(now);
    const crown = seasonNews ? { winner: g.champion || undefined, previous: previous !== g.champion ? previous || undefined : undefined } : undefined;
    const drawNews = drawLottery(g, now, Math.random());
    const stockNews = tickStock(g, now, secureRandom);
    const listen = g.market.listened < g.stock.tick ? { word: listeningFor(g.market) } : undefined;
    g.market.listened = g.stock.tick;
    const escaped = tickBoss(g, now);

    const p = this.load(userId) ?? newPlayer(g);
    const away = { coins: p.coins, run: p.run, seen: p.seen };
    settle(g, p);
    const past = { stats: { ...p.stats }, shares: p.shares };
    const loot = collectLoot(g, p, userId);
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
      gossip(g, p, userId, past);
      newBadges(g, p, past.stats, who); // the panel isn't open here, so only the rate changes
      let response: object = { type: CHANNEL_MESSAGE, data: { content: claim.notice, flags: EPHEMERAL } };
      if (claim.claimed) {
        // The button may sit on the live news message or on an older one that has since rotated out.
        const live = messageId === g.feed.id;
        if (live) g.feed.lines = [...g.feed.lines, claim.notice].slice(-FEED_LINES);
        response = { type: UPDATE_MESSAGE, data: renderFeed(live ? g.feed.lines : [claim.notice], 0) };
      }
      const publish = this.publish([seasonNews, drawNews, ...this.eraNews(before), stockNews].filter((line) => line !== undefined), false, token, now);
      this.persist(userId, p);
      return { response, publish, crown, listen };
    } else if (kind === 'heist') {
      view = 'heist';
      target ??= name;
      const mark = target !== userId ? this.load(target) : undefined;
      if (mark) settle(g, mark);
      result = target === userId
        ? { notice: "🥷 You can't rob yourself." }
        : heist(g, p, mark, this.rivals(userId), now, Math.random(), who, `<@${target}>`);
      if (mark) this.save(target, mark);
    } else if (kind === 'act') {
      if (name === 'work') {
        const before = p.coins;
        result = work(g, p, now, Math.random());
        result.announce = hitBoss(g, userId, p.coins - before, now);
      }
      else if (name === 'tool') result = buyTool(p);
      else if (name === 'daily') result = daily(g, p, now);
      else if (name === 'rally') result = rally(g, p, now, who);
      else if (name === 'ticket') result = buyTickets(g, p, userId, parseAmount(args[0]));
      else if (name === 'stonk') {
        view = 'stonks';
        result = trade(g, p, args[0], Number(args[1]));
      } else if (name === 'drip') {
        view = 'stonks';
        result = setDrip(p, args[0] === 'on');
      } else if (name === 'auto') {
        view = 'build';
        result = autoBuy(g, p);
      } else if (name === 'buy') {
        view = 'build';
        result = buyGen(g, p, Number(args[0]), parseAmount(args[1]));
      } else {
        view = 'guild';
        result = fund(g, p, Number(args[0]), who);
      }
    }

    const draws = command === 'top' ? undefined : collectDraws(g, p, userId); // wait for a panel to show the result on
    gossip(g, p, userId, past);
    const badge = newBadges(g, p, past.stats, who);
    const drop = rollDrop(g, userId, now, Math.random());
    const boss = rollBoss(g, now, Math.random());
    const heads = oldRules(g) && !g.rulesTold ? `📣 ${rulesNotice(g)}` : undefined;
    if (heads) g.rulesTold = true;
    const news = [seasonNews, heads, drawNews, result?.announce, badge?.announce, ...this.eraNews(before), stockNews, escaped, drop, boss].filter((line) => line !== undefined);
    const publish = this.publish(news, drop !== undefined || boss !== undefined || seasonNews !== undefined, token, now);
    this.persist(userId, p);

    if (command === 'top') {
      return { response: { type: CHANNEL_MESSAGE, data: renderTop(g, now, this.top(), home !== undefined) }, publish, crown, listen };
    }
    const data = renderPanel({
      view, g, p, userId, now, home, notice: [loot, draws, result?.notice ?? welcomeBack(g, p, away, now), badge?.notice].filter(Boolean).join('\n> ') || undefined,
      top: view === 'top' ? this.top() : [],
      shame: view === 'top' ? this.shame() : [],
      marks: view === 'heist' ? pickMarks(g, p, this.rivals(userId), this.top()[0]?.id, now) : [],
      members: view === 'guild' ? this.count('SELECT COUNT(*) AS n FROM players') : 0,
    });
    return { response: { type: command ? CHANNEL_MESSAGE : UPDATE_MESSAGE, data }, publish, crown, listen };
  }

  /** Close the season once its week is up, crediting the champion's win. */
  private endSeason(now: number) {
    const g = this.g;
    if (!g.seasonEnds) g.seasonEnds = nextSeasonEnd(now + FIRST_SEASON_MS);
    if (!g.mutators.length) g.mutators = rollMutators(g.seed, g.season);
    if (now < g.seasonEnds) return;
    const podium = this.top().slice(0, 3);
    const champion = podium[0] && this.load(podium[0].id);
    if (champion) {
      champion.wins++;
      this.save(podium[0].id, champion);
    }
    return endSeason(g, now, podium);
  }

  /** Snapshot for keeping an eye on the live game. */
  stats() {
    const { feed, ...g } = this.g;
    const players = this.sql.exec<{ data: string }>('SELECT data FROM players ORDER BY seen DESC').toArray()
      .map(({ data }) => {
        const { coins, earned, lifetime, rate, tool, gens, streak, seen, run, season, wins, lost, shares, drip, stats } = JSON.parse(data);
        return { coins, earned, lifetime, rate, tool, gens, streak, seen, run, season, wins, lost, shares, drip, stats };
      });
    return { g, players };
  }

  /** Called by the Worker with how much each (unnamed) person said lately, how many people reacted, and the word if it was said. */
  hearChannel(messages: number[], reactors: number, word?: string) {
    const { heard, password } = this.g.market;
    Object.assign(heard, { chatter: messages, reactions: Array(reactors).fill(1) });
    if (password && word === password.word) password.said = true;
    this.saveGuild();
  }

  /** Called by the Worker after it posts a new news message. */
  setFeed(token: string, id: string) {
    Object.assign(this.g.feed, { token, id });
    this.saveGuild();
  }

  /**
   * Fold news into one public message that is edited in place, so a busy guild doesn't flood the
   * channel. A new message starts when the old one can no longer be edited or a stimulus check
   * drops (so the Grab button lands at the bottom of the channel).
   */
  private publish(news: string[], startFresh: boolean, token: string, now: number): Publish | undefined {
    if (!news.length) return;
    const g = this.g;
    const posting = !g.feed.id && now - g.feed.at < 10_000; // a new message is still on its way to Discord
    if (startFresh || (!posting && (!g.feed.id || now - g.feed.at > FEED_MS))) {
      g.feed = { token, id: '', at: now, lines: news };
      return { body: renderFeed(news, g.drop) };
    }
    g.feed.lines = [...g.feed.lines, ...news].slice(-FEED_LINES);
    if (posting) return; // these lines ride along with the next edit
    return { edit: { token: g.feed.token, id: g.feed.id }, body: renderFeed(g.feed.lines, g.drop) };
  }

  private eraNews(before: { era: number; ascensions: number }) {
    const g = this.g;
    return g.ascensions === before.ascensions && g.era > before.era
      ? [`🎉 **${eraName(g.era)}** (Era ${g.era}): production doubled!` + (g.record && g.era > g.record ? ' 🏔️ **New guild record!**' : '')]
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
    if (!saved) return;
    const fresh = newPlayer(this.g);
    const p: Player = { ...fresh, ...JSON.parse(saved.data) };
    p.gens = fresh.gens.map((_, k) => p.gens[k] ?? 0); // saved before newer buildings existed
    return p;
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

  /** This season's contest leaders. Coins earned count passive income not yet collected, and break ties. */
  private top(): TopRow[] {
    const { key } = contest(this.g.season);
    const score = key === 'earned' ? 'earned'
      : `COALESCE(json_extract(data, '$.stats.${key}'), 0) - COALESCE(json_extract(data, '$.base.${key}'), 0)`;
    return this.sql.exec<TopRow & Record<string, SqlStorageValue>>(
      `SELECT id, ${score} AS score, earned, rate, wins FROM (
         SELECT id, data, earned + IIF(run = ?2, rate * (?1 - idx), 0) AS earned, IIF(run = ?2, rate, 0) AS rate,
           COALESCE(json_extract(data, '$.wins'), 0) AS wins
         FROM players WHERE json_extract(data, '$.season') = ?3
       ) ORDER BY score DESC, earned DESC LIMIT 10`,
      this.g.idx, this.g.ascensions, this.g.season,
    ).toArray();
  }

  /** Everyone else playing this season. */
  private rivals(userId: string) {
    return this.sql.exec<{ id: string }>('SELECT id FROM players WHERE run = ? AND id != ?', this.g.ascensions, userId).toArray()
      .map(({ id }) => ({ id, player: this.load(id)! }));
  }

  private shame(): TopRow[] {
    return this.sql.exec<TopRow & Record<string, SqlStorageValue>>(
      `SELECT id, 0 AS score, json_extract(data, '$.lost') AS earned, rate, 0 AS wins FROM players
       WHERE json_extract(data, '$.season') = ? AND json_extract(data, '$.lost') >= 1 ORDER BY json_extract(data, '$.lost') DESC LIMIT 3`,
      this.g.season,
    ).toArray();
  }
}

const parseAmount = (raw?: string): Amount => (raw === 'max' ? 'max' : raw === '10' ? 10 : 1);
