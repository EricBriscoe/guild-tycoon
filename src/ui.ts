// Discord Components V2 rendering for the game panel.
import {
  AFFIXES, BADGES, contest, BADGE_BONUS, MUTATORS, STAR_PERCENT, badgeName, badgeTier, badgeTiers, starFloor, dailyAmount, GENERATORS, PROJECTS, STOCK_HISTORY, STOCK_TICK_MS, eraGoal, eraName, fmt, genCost, genOutput, maxAffordable,
  heistChance, milestone, mods, multiplier, mutatorList, oldRules, projectCost, rallyActive, rallyMult, rankName, rulesNotice, starsFor, stockQuote, ticketCost, ticketsSold, maxTickets, toolCost, toolName, workPower, YEAR_HOURS,
} from './game.ts';
import type { BadgeKey, Guild, Mark, Player } from './game.ts';

export type View = 'home' | 'build' | 'guild' | 'top' | 'heist' | 'stonks';
export type Amount = Player['buyAmount'];
export interface TopRow { id: string; score: number; earned: number; rate: number; wins: number }
export interface Panel {
  view: View;
  g: Guild;
  p: Player;
  userId: string;
  now: number;
  notice?: string;
  top: TopRow[];
  /** This season's biggest gambling losers. */
  shame: TopRow[];
  /** Suggested heist targets, best first. */
  marks: Mark[];
  members: number;
  /** Link to the server's home channel, when the panel is open somewhere else. */
  home?: string;
}

const EPHEMERAL = 64;
const COMPONENTS_V2 = 32768;
const ACCENT = 0xf2b33d;
const Style = { Primary: 1, Secondary: 2, Success: 3, Danger: 4 };

const text = (content: string) => ({ type: 10, content });
const separator = { type: 14 };
const row = (...components: object[]) => ({ type: 1, components });
const button = (custom_id: string, label: string, style: number, disabled = false) =>
  ({ type: 2, custom_id, label, style, disabled });
const section = (content: string, accessory: object) => ({ type: 9, components: [text(content)], accessory });
const bar = (fraction: number, width = 16) => {
  const filled = Math.max(0, Math.min(width, Math.floor(fraction * width)));
  return `\`${'█'.repeat(filled)}${'░'.repeat(width - filled)}\``;
};

const duration = (seconds: number) =>
  seconds < 3600 ? `${Math.ceil(seconds / 60)}m`
    : seconds < 86_400 ? `${Math.round(seconds / 3600)}h`
      : seconds < 99 * 86_400 ? `${Math.round(seconds / 86_400)}d` : '99d+';

function header({ g, now }: Panel) {
  const goal = eraGoal(g);
  const perSec = g.rate * multiplier(g, now);
  const eta = perSec > 0 ? ` · next era in ~${duration((goal - g.progress) / perSec)}` : '';
  const rallyLine = rallyActive(g, now) ? ` · 🖨️ Printer ×${rallyMult(g)} ends <t:${Math.ceil(g.rallyUntil / 1000)}:R>` : '';
  return text(
    `## 🏰 Guild Tycoon — ${eraName(g.era)}\n` +
    `Era ${g.era} ${bar(g.progress / goal)} ${fmt(g.progress)} / ${fmt(goal)} 🪙\n` +
    `-# ⭐ ${g.stars} stars${g.record ? ` · 🏔️ record Era ${g.record}` : ''} · ×${fmt(multiplier(g, now))} production${eta}${rallyLine}\n` +
    `-# 🏁 Season ${g.season}: ${contest(g.season).emoji} ${contest(g.season).title} week, ends <t:${g.seasonEnds / 1000}:R> · ${g.mutators.map((i) => MUTATORS[i].emoji + ' ' + MUTATORS[i].name).join(' · ')}`,
  );
}

const BADGE_KEYS = Object.keys(BADGES) as BadgeKey[];
const crown = (g: Guild) => `${contest(g.season).emoji} ${contest(g.season).title}: most ${contest(g.season).goal}`;

const badge = ({ key, tier, need, have }: ReturnType<typeof nextBadge>) =>
  `${badgeName(key, tier)} (${fmt(have)}/${fmt(need)} ${BADGES[key].counts})`;

/** A badge this player hasn't started, so they try something new; otherwise the tier they're closest to. Never dailies, which nobody can hurry along. */
function nextBadge(p: Player) {
  const goals = BADGE_KEYS.filter((key) => key !== 'dailies').map((key) => {
    const tier = badgeTier(key, p.stats[key]) + 1;
    const need = BADGES[key].base * 10 ** (tier - 1);
    return { key, tier, need, have: p.stats[key] ?? 0 };
  });
  const score = ({ tier, have, need }: (typeof goals)[number]) => (tier === 1 ? 1 : 0) + have / need;
  return goals.reduce((best, goal) => (score(goal) > score(best) ? goal : best));
}

function home({ g, p, userId, now }: Panel) {
  const day = Math.floor(now / 86_400_000);
  const cost = toolCost(p.tool);
  const boss = g.boss && now < g.boss.until ? g.boss : null;
  const held = g.tickets[userId]?.count ?? 0;
  const most = maxTickets(g, held, p.coins);
  return [
    ...(boss ? [text(
      `👹 **${boss.name}** ${AFFIXES[boss.affix].tag} ${bar(boss.hp / boss.maxHp, 12)} ${fmt(boss.hp)} HP · escapes <t:${Math.ceil(boss.until / 1000)}:R>\n` +
      (AFFIXES[boss.affix].effect && `-# ${AFFIXES[boss.affix].effect}\n`) +
      `-# Your damage ${fmt(boss.dmg[userId] ?? 0)} · ${Object.keys(boss.dmg).length} fighting`,
    )] : []),
    ...(p.lifetime ? [] : [text(
      '👋 **Welcome!** Claim your **daily bonus**, spend it in **Build**, and **Work** for more. Each era doubles everyone\'s income.',
    )]),
    text(
      `**${rankName(p.lifetime)}**\n` +
      `🪙 **${fmt(p.coins)}** · +${fmt(p.rate * multiplier(g, now))}/s · ⚒️ ${fmt(workPower(g, p, now))} per swing\n` +
      `-# 🎰 Jackpot ${fmt(g.pot)} 🪙, drawn <t:${g.nextDraw / 1000}:R>${g.nextDraw >= g.seasonEnds ? ` and paid in Season ${g.season + 1} coins` : ''} · 🎟️ ${held} of ${ticketsSold(g)} tickets\n` +
      `-# 📈 $MEME ${g.stock.shares ? fmt(stockQuote(g).price) : 'not open yet'}\n` +
      `-# 🏅 ${badgeTiers(p)} (+${Math.round(badgeTiers(p) * BADGE_BONUS * 100)}% production) · next: ${badge(nextBadge(p))}`,
    ),
    section(
      `🧰 **${toolName(p.tool)}** (Lv ${p.tool})\n-# Next: ${toolName(p.tool + 1)}`,
      button('act:tool', `Upgrade · ${fmt(cost)}`, Style.Secondary, p.coins < cost),
    ),
    row(
      button('act:work', boss ? '⚔️ Attack' : '⚒️ Work', Style.Success),
      button('act:daily', p.dailyDay === day ? '🎁 Claimed' : `🎁 Daily +${fmt(dailyAmount(g, p, now))}`, Style.Primary, p.dailyDay === day),
      button('act:rally', '🖨️ Money printer', Style.Danger, now < g.rallyReadyAt),
    ),
    row(
      button('act:ticket:1', `🎟️ Ticket · ${fmt(ticketCost(g, held, 1))}`, Style.Secondary, most < 1),
      button('act:ticket:10', `🎟️ ×10 · ${fmt(ticketCost(g, held, 10))}`, Style.Secondary, most < 10),
      button('act:ticket:max', `💀 All in${most ? ` ×${most}` : ''}`, Style.Danger, most < 1),
      button('nav:heist', '🥷 Heist', Style.Secondary),
    ),
  ];
}

function build({ g, p, now }: Panel) {
  const amount = p.buyAmount;
  const mult = multiplier(g, now);
  const every = milestone(g);
  return [
    text(`**Build** · 🪙 **${fmt(p.coins)}** · +${fmt(p.rate * mult)}/s`),
    // Show the eight highest buildings in reach; Buy best still covers the ones scrolled off.
    ...GENERATORS.map((gen, k) => ({ gen, k })).filter(({ k }) => k <= p.gens.findLastIndex((n) => n > 0) + 2).slice(-8).map(({ gen, k }) => {
      const owned = p.gens[k];
      const n = amount === 'max' ? Math.max(1, maxAffordable(k, owned, p.coins)) : amount;
      const cost = genCost(k, owned, n);
      return section(
        `${gen.emoji} **${gen.name}** ×${owned}\n-# +${fmt(genOutput(g, k, owned) * mult)}/s each · ×2 at ${(Math.floor(owned / every) + 1) * every}`,
        button(`act:buy:${k}:${amount}`, `Buy ${n} · ${fmt(cost)}`, Style.Secondary, p.coins < cost),
      );
    }),
    row(...([1, 10, 'max'] as const).map((a) =>
      button(`amt:${a}`, a === 'max' ? 'Max' : `×${a}`, a === amount ? Style.Primary : Style.Secondary, a === amount)),
      button('act:auto', '⚡ Buy best', Style.Success, p.coins < Math.min(...GENERATORS.map((_, k) => genCost(k, p.gens[k], 1)))),
    ),
  ];
}

function guild({ g, p, members }: Panel) {
  const stars = starsFor(g);
  return [
    text(`**Guild projects** · 🪙 **${fmt(p.coins)}**`),
    ...PROJECTS.map((project, i) => {
      const { level, funded } = g.projects[i];
      const cost = projectCost(g, i, level);
      const give = Math.min(p.coins, cost - funded);
      return section(
        `${project.emoji} **${project.name}** Lv ${level} — ${project.effect}\n${bar(funded / cost, 12)} ${fmt(funded)} / ${fmt(cost)}`,
        button(`act:fund:${i}`, `Donate ${fmt(Math.floor(give))}`, Style.Secondary, give < 1),
      );
    }),
    separator,
    text(
      `**Season ${g.season}** · ${crown(g)} wins the 🏆 Tycoon Champion role\n` +
      `⭐ from Era ${starFloor(g)} up, each ${oldRules(g) ? '×1.07' : `+${STAR_PERCENT}%`} production forever: **+${stars}** so far\n` +
      (oldRules(g) ? `📣 ${rulesNotice(g)}\n` : '') +
      `${mutatorList(g)}\n-# Coins, buildings and projects reset each season.`,
    ),
    text(`-# 👥 ${members} member${members === 1 ? "" : "s"} · 🏁 ${g.season - 1} season${g.season === 2 ? '' : 's'} played · 🪙 ${fmt(g.lifetime)} earned all-time`),
  ];
}

function stonks({ g, p }: Panel) {
  if (!g.stock.shares) return [text("**📈 $MEME** isn't open yet. It lists each season once the guild's earnings settle, usually within a day.")];
  const { price, history } = g.stock;
  const previous = history.at(-2) ?? price;
  const low = Math.min(...history);
  const span = Math.max(...history) - low || 1;
  const chart = history.map((h) => '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(((h - low) / span) * 8))]).join('');
  const quote = stockQuote(g);
  const bag = p.shares * price;
  const change = (now: number, then: number) => `${now >= then ? '+' : '−'}${Math.abs((now / then - 1) * 100).toFixed(1)}%`;
  return [
    text(
      `**📈 $MEME** — **${fmt(quote.price)}** (${change(price, previous)})\n\`${chart}\` ${(STOCK_HISTORY * STOCK_TICK_MS) / 3_600_000}h\n` +
      `Market cap **${fmt(quote.cap)}** · EPS **${fmt(quote.eps)}** · P/E **${quote.pe.toFixed(1)}** · Dividend yield **${(quote.yield * 100).toFixed(1)}%**`,
    ),
    section(
      `Wallet 🪙 **${fmt(p.coins)}** · Bag 🪙 **${fmt(bag)}**` +
      (p.invested >= 1 ? ` (${change(bag, p.invested)})` : '') +
      `\n-# 💵 +${fmt((bag * quote.yield) / YEAR_HOURS)}/h dividends, ${p.drip ? 'buying more $MEME' : 'paid to your wallet'}\n-# 👂 $MEME reacts to the game, to how busy this channel is, and now and then to a word. It keeps no messages.`,
      button(`act:drip:${p.drip ? 'off' : 'on'}`, `♻️ DRIP: ${p.drip ? 'on' : 'off'}`, p.drip ? Style.Primary : Style.Secondary),
    ),
    row(
      button('act:stonk:buy:25', 'Buy 25%', Style.Success, p.coins < 4),
      button('act:stonk:buy:100', 'Buy all', Style.Success, p.coins < 1),
      button('act:stonk:sell:50', 'Sell 50%', Style.Danger, bag < 2),
      button('act:stonk:sell:100', 'Sell all', Style.Danger, bag < 1),
    ),
  ];
}

function heist({ g, p, now, marks }: Panel) {
  const resting = now < p.heistReadyAt;
  return [
    text(
      `**🥷 Heist** · 🪙 **${fmt(p.coins)}**\n` +
      `${Math.round(heistChance(g) * 100)}% chance to take up to ${10 * mods(g).heistLoot}% of their coins. Get caught and you pay them 10% of yours, or ten minutes of income if that's more. Whoever has been away longest is the easiest to rob.` +
      (resting ? `\n-# Laying low until <t:${Math.ceil(p.heistReadyAt / 1000)}:t>` : ''),
    ),
    ...marks.map(({ id, loot, grudge, leader }) => section(
      [`<@${id}> · **${fmt(loot)} 🪙** at stake`, grudge && `😈 robbed you <t:${Math.floor(p.robbedAt / 1000)}:R>`, leader && '👑 leading the season'].filter(Boolean).join(' · '),
      button(`heist:${id}`, '🥷 Rob', Style.Danger, resting),
    )),
    row({ type: 5, custom_id: 'heist', placeholder: marks.length ? 'Or pick somebody else' : 'Pick your mark', disabled: resting }),
  ];
}

/** Right-aligns a column in inline code so rows line up in Discord's monospace font. */
const column = (cells: string[]) => cells.map((s) => `\`${s.padStart(Math.max(...cells.map((c) => c.length)))}\``);
const RANKS = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

export function leaderboard(g: Guild, top: TopRow[], mult: number) {
  if (!top.length) return '*Nobody yet this season.*';
  const earnedOnly = contest(g.season).key === 'earned';
  const score = column(top.map((r) => String(r.score)));
  const earned = column(top.map((r) => fmt(r.earned)));
  const rate = column(top.map((r) => `+${fmt(r.rate * mult)}/s`));
  return top
    .map((r, i) => `${RANKS[i]} ${earnedOnly ? '' : `${score[i]} · `}${earned[i]} 🪙 ${rate[i]} <@${r.id}>${r.wins ? ` 🏆×${r.wins}` : ''}`)
    .join('\n');
}

const VIEWS: Record<View, (panel: Panel) => object[]> = {
  home, build, guild, heist, stonks,
  top: ({ top, shame, g, p, now }) => [
    text(`**Season ${g.season}: ${crown(g)}**\n${leaderboard(g, top, multiplier(g, now))}`),
    separator,
    text(
      `**🏅 Your badges** · +${BADGE_BONUS * 100}% production per tier\n` +
      (BADGE_KEYS.filter((key) => badgeTier(key, p.stats[key])).map((key) => badgeName(key, badgeTier(key, p.stats[key]))).join(' · ') || '*None yet.*') +
      `\n-# Next: ${badge(nextBadge(p))}`,
    ),
    ...(shame.length ? [separator, text(`**💀 Hall of shame** — most lost gambling this season\n${column(shame.map((r) => fmt(r.earned))).map((lost, i) => `${lost} 🪙 <@${shame[i].id}>`).join('\n')}`)] : []),
  ],
};
const NAV: [View, string][] = [['home', '🏠 Home'], ['build', '🏗️ Build'], ['stonks', '📈 Stonks'], ['guild', '🏰 Guild'], ['top', '🏆 Top']];

/** Message payload for the ephemeral game panel. */
export function renderPanel(panel: Panel) {
  return {
    flags: EPHEMERAL | COMPONENTS_V2,
    components: [
      {
        type: 17,
        accent_color: ACCENT,
        components: [
          header(panel),
          ...(panel.notice ? [text(`> ${panel.notice}`)] : []),
          separator,
          ...VIEWS[panel.view](panel),
          ...(panel.home && panel.view === 'home' ? [section(
            "-# The news and the other players are in the game's own channel. No access? Add it in <id:customize>.",
            { type: 2, style: 5, url: panel.home, label: '📍 Go there' },
          )] : []),
        ],
      },
      row(...NAV.map(([view, label]) =>
        // Flag an unclaimed daily bonus on the Home tab so players who live on Build don't miss it.
        button(`nav:${view}`, view === 'home' && panel.p.dailyDay !== Math.floor(panel.now / 86_400_000) ? `${label} 🎁` : label,
          view === panel.view ? Style.Primary : Style.Secondary))),
    ],
  };
}

/** The public news message: recent guild events, plus a Grab button while a stimulus check is unclaimed. */
export function renderFeed(lines: string[], dropId: number) {
  return {
    flags: COMPONENTS_V2,
    allowed_mentions: { parse: [] },
    components: [{
      type: 17,
      accent_color: ACCENT,
      components: [
        text(`**📰 Guild Tycoon news**\n${lines.join('\n')}`),
        ...(dropId ? [row(button(`drop:${dropId}`, '💸 Grab the stimulus check', Style.Success))] : []),
      ],
    }],
  };
}

/** Message payload for `/top`, private outside the home channel. */
export function renderTop(g: Guild, now: number, top: TopRow[], quiet: boolean) {
  const goal = eraGoal(g);
  return {
    flags: quiet ? EPHEMERAL | COMPONENTS_V2 : COMPONENTS_V2,
    allowed_mentions: { parse: [] },
    components: [{
      type: 17,
      accent_color: ACCENT,
      components: [text(
        `## 🏆 Guild Tycoon — ${eraName(g.era)}\n` +
        `Era ${g.era} ${bar(g.progress / goal)} ${fmt(g.progress)} / ${fmt(goal)} 🪙 · ⭐ ${g.stars}\n` +
        `🏁 Season ${g.season}: ${crown(g)} · ends <t:${g.seasonEnds / 1000}:R>\n\n` +
        leaderboard(g, top, multiplier(g, now)),
      )],
    }],
  };
}
