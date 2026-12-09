import type { GameResponse } from './guild.ts';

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

/** Post public follow-ups once Discord has registered the interaction response. */
async function announce(appId: string, token: string, announcements: (string | object)[]) {
  await scheduler.wait(1000);
  for (const message of announcements) {
    const res = await fetch(`https://discord.com/api/v10/webhooks/${appId}/${token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(typeof message === 'string' ? { content: message, allowed_mentions: { parse: [] } } : message),
    });
    if (!res.ok) console.warn('announcement failed', res.status, await res.text());
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (request.method !== 'POST') return new Response('Guild Tycoon is running. Use /tycoon in your Discord server.');
    const body = await request.text();
    if (!(await verify(request, body, env.DISCORD_PUBLIC_KEY))) return new Response('Bad signature', { status: 401 });

    const interaction = JSON.parse(body);
    if (interaction.type === PING) return Response.json({ type: PING });
    if (!interaction.guild_id) {
      return Response.json({ type: 4, data: { content: 'Guild Tycoon is played in servers.', flags: EPHEMERAL } });
    }

    const guild = env.GUILD.get(env.GUILD.idFromName(interaction.guild_id));
    const { response, announcements }: GameResponse = await guild.interact({
      userId: interaction.member.user.id,
      command: interaction.type === COMPONENT ? undefined : interaction.data.name,
      customId: interaction.data.custom_id,
      target: interaction.data.values?.[0],
    });
    // Usage log for tuning: which actions people actually use. No user ids.
    console.log(JSON.stringify({ action: interaction.data.custom_id ?? `/${interaction.data.name}`, announced: announcements.map((a) => (typeof a === 'string' ? a.slice(0, 12) : 'drop')) }));
    if (announcements.length) ctx.waitUntil(announce(interaction.application_id, interaction.token, announcements));
    return Response.json(response);
  },
} satisfies ExportedHandler<Env>;
