'use strict';

require('dotenv').config({ quiet: true });

const fs = require('node:fs');
const path = require('node:path');
const { REST, Routes } = require('discord.js');
const { logger } = require('./utils/logger');

const isGlobal = process.argv.includes('--global');
const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token || !clientId) {
  logger.error('Missing DISCORD_TOKEN or CLIENT_ID in your .env file.');
  process.exit(1);
}

/**
 * Recursively collects all slash command definitions from src/commands/.
 */
function loadCommandPayload(dir) {
  const payload = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      payload.push(...loadCommandPayload(fullPath));
    } else if (entry.name.endsWith('.js')) {
      const command = require(fullPath);
      if (command?.data && typeof command.data.toJSON === 'function') {
        payload.push(command.data.toJSON());
      } else {
        logger.warn(`Skipping ${fullPath}: missing valid SlashCommandBuilder "data" export.`);
      }
    }
  }

  return payload;
}

async function deploy() {
  const commandsDir = path.join(__dirname, 'commands');
  const commands = loadCommandPayload(commandsDir);

  const rest = new REST({ version: '10' }).setToken(token);

  if (!isGlobal && guildId) {
    logger.info(`Deploying ${commands.length} slash command(s) to guild ${guildId}...`);
    const result = await rest.put(Routes.applicationGuildCommands(clientId, guildId), {
      body: commands,
    });
    logger.info(`Successfully registered ${result.length} guild slash command(s) (updates instantly).`);
  } else {
    logger.info(`Deploying ${commands.length} slash command(s) globally...`);
    const result = await rest.put(Routes.applicationCommands(clientId), {
      body: commands,
    });
    logger.info(
      `Successfully registered ${result.length} global slash command(s). Global commands can take up to 1 hour to propagate.`
    );
  }
}

deploy().catch((err) => {
  logger.error('Failed to deploy slash commands:', err);
  process.exit(1);
});
