// Registers the global slash commands: DISCORD_APP_ID=… DISCORD_TOKEN=… npm run register
const { DISCORD_APP_ID, DISCORD_TOKEN } = process.env;
if (!DISCORD_APP_ID || !DISCORD_TOKEN) throw new Error('Set DISCORD_APP_ID and DISCORD_TOKEN.');

const guildOnly = { type: 1, contexts: [0], integration_types: [0] };
const commands = [
  { ...guildOnly, name: 'tycoon', description: 'Open your Guild Tycoon workshop' },
  { ...guildOnly, name: 'top', description: "Show this server's top contributors" },
];

const res = await fetch(`https://discord.com/api/v10/applications/${DISCORD_APP_ID}/commands`, {
  method: 'PUT',
  headers: { authorization: `Bot ${DISCORD_TOKEN}`, 'content-type': 'application/json' },
  body: JSON.stringify(commands),
});
if (!res.ok) throw new Error(`Discord returned ${res.status}: ${await res.text()}`);
console.log(`Registered ${commands.length} commands.`);
