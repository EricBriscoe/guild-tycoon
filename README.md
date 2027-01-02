# Guild Tycoon

An endless cooperative idle game for Discord servers. It runs entirely on Cloudflare Workers: Discord
sends interactions over HTTP, and each server's game lives in its own SQLite-backed Durable Object.

## How to play

- `/tycoon` opens your private workshop. `/top` posts the server leaderboard.
- **Work** for coins, upgrade your tool, and buy buildings that earn while you're away. Every 25 of a
  building doubles its output. Outside boss fights a swing's power grows with rest (full after 5
  seconds, up to 12× after a minute), so one swing a minute earns as much as mashing.
- Everything anyone earns fills the guild's **era** bar. Each new era doubles production for the whole
  server, forever, with no last era.
- Donate coins to shared **projects**: the Guildhall (production), Forge (work power) and Beacon
  (money printer strength).
- Fire up the **money printer** for a 15-minute server-wide boost, and claim a **daily bonus** that
  grows with your streak.
- Buy **lottery** tickets. Every coin goes into the jackpot, and every four hours (00:00 UTC, 04:00…)
  one ticket takes it all; if nobody bought any, it rolls over. Prices follow the guild's income and
  each ticket you hold makes your next one 25% pricier, so nobody can simply buy the draw. A season's
  last draw pays out in the new season. The season's biggest losers make the
  hall of shame.
- Invest in **$MEME**, stock in the guild itself. Its price is the guild's earnings times a market-like
  P/E, so it grows at the pace of the game, and splits 10-for-1 whenever a share hits 1,000. A fiscal
  year lasts two hours and pays about a 1.8% dividend, which counts as earnings. Turn on
  **DRIP** and your dividends buy more $MEME at every price update, even while you're away. Each
  season it lists at 100 once the guild's earnings settle, usually within a day.
- $MEME has **moods**: calm, bubbles that can pop at any moment, hangovers and recoveries. What people do
  in the game, and how busy the channel is, sways it. How is different in every server and keeps
  changing, so theories hold for a while and then cost you. The news has opinions, not all of them right.
- Pull a **heist** on another member: take a tenth of their coins, or get caught and pay them bail. Whoever
  has been away longest is the easiest to rob. The game suggests the most tempting marks, with a nod to old
  grudges, and rests whoever was just robbed.
- While people are playing, a **stimulus check** drops in the channel every few hours. For ten
  minutes every member except whoever triggered it can grab one, worth ten minutes of the whole
  guild's income.
- Every few hours a **raid boss** attacks. For 20 minutes every Work swing hits it; if the guild
  beats it in time, each fighter gets twice their damage back as loot. Bosses can roll a twist:
  Armored, Enraged, Swarming (more fighters hit harder) or Bounty (the finishing blow pays out).
- **Badges** count everything you do, from heists to daily bonuses to lost lottery draws. Each has endless
  tiers (1, 10, 100… of that action), and every tier adds 2% production forever.
- Public events are folded into a single **news** message that is edited in place, so a busy guild
  doesn't flood the channel.
- Every week is a **season**, ending Monday 00:00 UTC. What wins rotates weekly: most coins earned,
  most successful heists, most bosses beaten or most stimulus checks cashed. The winner gets the
  🏆 Tycoon Champion role, and everyone restarts at Era 1. Getting within one era of the guild's
  record era (Era 8 at first) banks stars, more for each era past it. Each star adds
  7% production forever, so the record creeps up season after season. A new server's first eras come
  quickly; goals grow with its stars until each era needs 18 times the last.
- Each season rolls two **mutators** that twist the rules for the week, such as Crime Wave (heists
  succeed more often and steal twice as much), Boss Rush or Gold Rush.

## Development

```sh
npm install
npm test            # game rules
npm run typecheck
npm run dev         # local Worker
```

Game rules live in `src/game.ts` and $MEME's moods in `src/market.ts` (pure functions), rendering in `src/ui.ts`, per-server state in
`src/guild.ts`, and the HTTP entry point in `src/index.ts`.

## Deploying

1. Put your application's public key in `wrangler.jsonc` (`DISCORD_PUBLIC_KEY`).
2. `npm run deploy`, then set the Worker URL as the **Interactions Endpoint URL** in the Discord
   developer portal.
3. Register the slash commands once, with `DISCORD_APP_ID` and `DISCORD_TOKEN` in `.dev.vars` or the
   environment: `npm run register`.
4. Give the Worker the bot token (`npx wrangler secret put DISCORD_TOKEN`) and the bot the
   **Manage Roles** permission, so it can hand out the season champion role.

To keep a server's news in one place, give the Worker a `HOME_CHANNELS` secret: JSON that maps server ids to
channel ids, such as `{"123": "456"}`. The bot needs **View Channel** and **Send Messages** there. The game still
opens anywhere, but outside that channel `/top` is private and the Home tab links to it. Servers without
one get the news wherever people play.

If the bot has **View Channel** and **Read Message History** where people play, $MEME also hears how busy
that channel is. At most every 15 minutes, while someone is playing, the Worker reads its recent messages
and keeps two things until the next price move: how many messages each person sent, without names, and
how many people reacted. Without those permissions only the game's own actions count.

With the **Message Content** intent on (Discord developer portal, Bot page), it also checks those messages
for one secret everyday word, drawn per server and replaced once someone says it. The text is looked at
in passing and dropped: it is never stored, logged or quoted, and nor is who wrote it. Without the intent
Discord sends no text and this does nothing.
