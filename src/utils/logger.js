'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { modLogEmbed } = require('./embeds');
const config = require('../../config.json');

function formatStamp() {
  return new Date().toISOString();
}

const logger = {
  info(message, ...args) {
    console.log(`[${formatStamp()}] [INFO] ${message}`, ...args);
  },
  warn(message, ...args) {
    console.warn(`[${formatStamp()}] [WARN] ${message}`, ...args);
  },
  error(message, ...args) {
    console.error(`[${formatStamp()}] [ERROR] ${message}`, ...args);
  },
};

/**
 * Resolves the configured moderation log channel inside a guild and verifies
 * that Olivia can send embeds there. Never throws so commands stay resilient.
 */
async function sendLogEmbed(guild, embed) {
  const channelId = process.env.MOD_LOG_CHANNEL_ID || config.modLogChannelId;
  if (!channelId || !guild) return false;

  try {
    let channel = guild.channels.cache.get(channelId);
    if (!channel) {
      channel = await guild.channels.fetch(channelId).catch(() => null);
    }

    if (!channel || !channel.isTextBased()) {
      logger.warn(`MOD_LOG_CHANNEL_ID (${channelId}) was not found or is not a text channel in guild ${guild.id}.`);
      return false;
    }

    const botMember = guild.members.me;
    const perms = botMember ? channel.permissionsFor(botMember) : null;
    if (
      !perms ||
      !perms.has(PermissionFlagsBits.ViewChannel) ||
      !perms.has(PermissionFlagsBits.SendMessages) ||
      !perms.has(PermissionFlagsBits.EmbedLinks)
    ) {
      logger.warn(`Missing ViewChannel/SendMessages/EmbedLinks permission in mod-log channel ${channelId}.`);
      return false;
    }

    await channel.send({ embeds: [embed] });
    return true;
  } catch (err) {
    logger.warn(`Failed to send embed to mod-log channel ${channelId}: ${err.message}`);
    return false;
  }
}

/**
 * Sends a standardized moderation log embed to MOD_LOG_CHANNEL_ID.
 */
async function logModAction(guild, payload) {
  const embed = modLogEmbed(payload);
  return sendLogEmbed(guild, embed);
}

module.exports = {
  logger,
  sendLogEmbed,
  logModAction,
};
