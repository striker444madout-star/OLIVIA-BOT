'use strict';

require('dotenv').config({ quiet: true });

const fs = require('node:fs');
const path = require('node:path');
const { Client, Collection, GatewayIntentBits } = require('discord.js');
const { MusicManager } = require('./utils/musicManager');
const { logger } = require('./utils/logger');
const config = require('../config.json');

const token = process.env.DISCORD_TOKEN;
if (!token) {
  logger.error('DISCORD_TOKEN is missing! Copy .env.example to .env and fill in your bot token.');
  process.exit(1);
}

// Initialize Olivia with the required Gateway Intents for moderation, auto-mod, and voice playback.
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

client.commands = new Collection();
client.music = new MusicManager();

/**
 * Recursively loads all slash command modules from src/commands/.
 */
function loadCommands(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      loadCommands(fullPath);
    } else if (entry.name.endsWith('.js')) {
      const command = require(fullPath);
      if (command?.data?.name && typeof command.execute === 'function') {
        client.commands.set(command.data.name, command);
      } else {
        logger.warn(`Command at ${fullPath} is missing required "data" or "execute" exports.`);
      }
    }
  }
}

/**
 * Dynamically registers all event handler modules from src/events/.
 */
function loadEvents(dir) {
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.js'));
  for (const file of files) {
    const event = require(path.join(dir, file));
    if (!event?.name || typeof event.execute !== 'function') {
      logger.warn(`Event file ${file} is missing required "name" or "execute" exports.`);
      continue;
    }

    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => {
        Promise.resolve(event.execute(...args)).catch((err) => {
          logger.error(`Unhandled error in event "${event.name}":`, err);
        });
      });
    }
  }
}

loadCommands(path.join(__dirname, 'commands'));
loadEvents(path.join(__dirname, 'events'));

// Guard against transient network/process rejections so Olivia stays online.
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception:', err);
});

client.on('error', (err) => {
  logger.error('Discord client error:', err);
});

// Cleanly stop active audio streams and destroy the Discord session on shutdown.
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`Received ${signal}. Shutting down ${config.botName} gracefully...`);
  try {
    client.music.destroyAll();
    client.destroy();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

client.login(token).catch((err) => {
  logger.error(`Failed to log in to Discord: ${err.message}`);
  process.exit(1);
});
