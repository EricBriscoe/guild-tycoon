import type { Crown, GameResponse, GuildDO, Publish } from './guild.ts';

export { GuildDO } from './guild.ts';

const PING = 1;
const COMPONENT = 3;
const EPHEMERAL = 64;

const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));

async function verify(request: Request, body: string, publicKey: string) {
  const signature = request.headers.get('x-signature-ed25519');
  const timestamp = request.headers.get('x-signature-timestamp');
  if (!signature || !timestamp) return false;
  const key = await crypto.subtle.importKey('raw', hex(publicKey), 'Ed25519', false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, hex(signature), new TextEncoder().encode(timestamp + body));
}

/**
 * Deliver a news update once Discord has registered the interaction response: edit the live message, else post a new one.
 * It goes to the server's home channel if it has one, as the bot; otherwise wherever this interaction happened.
 */
async function deliver(guild: DurableObjectStub<GuildDO>, appId: string, token: string, { edit, body }: Publish, home: string | undefined, botToken: string) {
  await scheduler.wait(1000);
  const post = home ? `channels/${home}/messages` : `webhooks/${appId}/${token}?wait=true`;
  const send = (path: string, method: string) =>
    fetch(`https://discord.com/api/v10/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(home && { authorization: `Bot ${botToken}` }) },
      body: JSON.stringify(body),
    });
  if (edit) {
    const res = await send(home ? `${post}/${edit.id}` : `webhooks/${appId}/${edit.token}/messages/${edit.id}`, 'PATCH');
    if (res.ok) return;
    console.warn('news edit failed', res.status, await res.text());
    // Only a missing message or expired token needs a new message. Anything else (such as a rate
    // limit during a burst) is skipped: the lines stay in the feed and appear with the next edit.
    if (res.status !== 404 && res.status !== 401) return;
  }
  let res = await send(post, 'POST');
  // Discord occasionally hasn't registered the interaction yet ("Unknown Webhook"); try once more.
  if (res.status === 404) res = await scheduler.wait(3000).then(() => send(post, 'POST'));
  if (!res.ok) return console.warn('news not posted', res.status, await res.text());
  await guild.setFeed(token, ((await res.json()) as { id: string }).id);
}

const CHAMPION_ROLE = '🏆 Tycoon Champion';

/** Hand the champion role to the season's winner, creating the role the first time. Needs Manage Roles. */
async function crown(guildId: string, botToken: string, { winner, previous }: Crown) {
  const api = (path: string, method = 'GET', body?: object) =>
    fetch(`https://discord.com/api/v10/guilds/${guildId}/${path}`, {
      method,
      headers: { authorization: `Bot ${botToken}`, 'content-type': 'application/json', 'x-audit-log-reason': 'Guild Tycoon season champion' },
      body: body && JSON.stringify(body),
    });
  const roles = (await (await api('roles')).json()) as { id: string; name: string }[];
  let role = roles.find((r) => r.name === CHAMPION_ROLE);
  if (!role) {
    const res = await api('roles', 'POST', { name: CHAMPION_ROLE, color: 0xf2b33d, hoist: true });
    if (!res.ok) return console.warn('champion role not created', res.status, await res.text());
    role = (await res.json()) as { id: string; name: string };
  }
  for (const [id, method] of [[previous, 'DELETE'], [winner, 'PUT']] as const) {
    if (!id) continue;
    const res = await api(`members/${id}/roles/${role.id}`, method);
    if (!res.ok) console.warn('champion role not updated', method, res.status, await res.text());
  }
}

/** What reading a channel's history takes: View Channel and Read Message History. */
const CAN_READ = (1n << 10n) | (1n << 16n);
const LISTEN_MS = 15 * 60_000;
/** Longer messages, and more than a few from one person, don't count for the word, so reciting lists is no use. */
const WORD_LENGTH = 200;
const WORD_MESSAGES = 5;

/**
 * Let $MEME hear how busy the channel is, and whether anyone said the word it's waiting for. Only that
 * leaves this function: no text, no names. Discord sends empty text unless the bot has Message Content.
 */
async function eavesdrop(guild: DurableObjectStub<GuildDO>, botToken: string, channelId: string, word?: string) {
  const after = BigInt(Date.now() - LISTEN_MS - 1_420_070_400_000) << 22n; // a message id from back then
  const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages?limit=100&after=${after}`, {
    headers: { authorization: `Bot ${botToken}` },
  });
  if (!res.ok) return console.warn('channel not read', res.status);
  const messages = (await res.json()) as { author: { id: string; bot?: boolean }; content: string; reactions?: { count: number }[] }[];
  const said = new Map<string, number>();
  let found = false;
  for (const { author, content } of messages) {
    if (author.bot) continue;
    const count = (said.get(author.id) ?? 0) + 1;
    said.set(author.id, count);
    if (word && count <= WORD_MESSAGES && content.length <= WORD_LENGTH) found ||= content.toLowerCase().split(/[^a-z]+/).includes(word);
  }
  // Each emoji counts a person once, so the most-used one is how many people reacted at least.
  const reactors = Math.max(0, ...messages.flatMap(({ reactions = [] }) => reactions.map(({ count }) => count)));
  await guild.hearChannel([...said.values()], reactors, found ? word : undefined);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/stats') {
      if (request.headers.get('authorization') !== `Bot ${env.DISCORD_TOKEN}`) return new Response('Unauthorized', { status: 401 });
      return Response.json(await env.GUILD.get(env.GUILD.idFromName(url.searchParams.get('guild') ?? '')).stats());
    }
    if (request.method !== 'POST') return new Response('Guild Tycoon is running. Use /tycoon in your Discord server.');
    const body = await request.text();
    if (!(await verify(request, body, env.DISCORD_PUBLIC_KEY))) return new Response('Bad signature', { status: 401 });

    const interaction = JSON.parse(body);
    if (interaction.type === PING) return Response.json({ type: PING });
    if (!interaction.guild_id) {
      return Response.json({ type: 4, data: { content: 'Guild Tycoon is played in servers.', flags: EPHEMERAL } });
    }

    const guild = env.GUILD.get(env.GUILD.idFromName(interaction.guild_id));
    const home: string | undefined = JSON.parse(env.HOME_CHANNELS || '{}')[interaction.guild_id];
    const { response, publish, crown: champion, listen }: GameResponse = await guild.interact({
      userId: interaction.member.user.id,
      command: interaction.type === COMPONENT ? undefined : interaction.data.name,
      customId: interaction.data.custom_id,
      target: interaction.data.values?.[0],
      token: interaction.token,
      messageId: interaction.message?.id,
      home: home && home !== interaction.channel_id ? `https://discord.com/channels/${interaction.guild_id}/${home}` : undefined,
    });
    // Usage log for tuning: which actions people actually use. No user ids.
    console.log(JSON.stringify({ action: interaction.data.custom_id?.replace(/^heist:.*/, 'heist') ?? `/${interaction.data.name}`, news: publish ? (publish.edit ? 'edit' : 'post') : undefined }));
    if (publish) ctx.waitUntil(deliver(guild, interaction.application_id, interaction.token, publish, home, env.DISCORD_TOKEN));
    if (champion) ctx.waitUntil(crown(interaction.guild_id, env.DISCORD_TOKEN, champion));
    if (listen) {
      if ((BigInt(interaction.app_permissions) & CAN_READ) === CAN_READ) ctx.waitUntil(eavesdrop(guild, env.DISCORD_TOKEN, interaction.channel_id, listen.word));
      else console.warn('channel not readable', interaction.app_permissions);
    }
    return Response.json(response);
  },
} satisfies ExportedHandler<Env>;
