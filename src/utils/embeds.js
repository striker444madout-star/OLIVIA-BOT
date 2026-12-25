'use strict';

const { EmbedBuilder } = require('discord.js');
const config = require('../../config.json');

/**
 * Safely truncates text to respect Discord embed field and description limits.
 */
function truncate(text, maxLength = 1024) {
  const str = String(text ?? '');
  if (str.length <= maxLength) return str;
  return `${str.slice(0, Math.max(0, maxLength - 3))}...`;
}

/**
 * Creates a base Olivia-branded embed with a consistent footer and timestamp.
 */
function baseEmbed(color = config.colors.primary) {
  return new EmbedBuilder()
    .setColor(color)
    .setTimestamp()
    .setFooter({ text: `${config.botName} • Moderation & Music` });
}

function successEmbed(title, description) {
  const embed = baseEmbed(config.colors.success).setTitle(`✅ ${title}`);
  if (description) embed.setDescription(truncate(description, 4096));
  return embed;
}

function errorEmbed(title, description) {
  const embed = baseEmbed(config.colors.error).setTitle(`❌ ${title}`);
  if (description) embed.setDescription(truncate(description, 4096));
  return embed;
}

function warningEmbed(title, description) {
  const embed = baseEmbed(config.colors.warning).setTitle(`⚠️ ${title}`);
  if (description) embed.setDescription(truncate(description, 4096));
  return embed;
}

function infoEmbed(title, description) {
  const embed = baseEmbed(config.colors.info).setTitle(`ℹ️ ${title}`);
  if (description) embed.setDescription(truncate(description, 4096));
  return embed;
}

function musicEmbed(title, description) {
  const embed = baseEmbed(config.colors.music).setTitle(title);
  if (description) embed.setDescription(truncate(description, 4096));
  return embed;
}

/**
 * Builds an embed summarizing a moderation action shown directly in the channel or via DM.
 */
function modActionEmbed({ action, target, moderator, reason, extraFields = [], color = config.colors.success }) {
  const embed = baseEmbed(color).setTitle(`🛡️ ${action}`);

  const fields = [];
  if (target) {
    fields.push({
      name: 'Target',
      value: target.tag ? `${target.tag} (\`${target.id}\`)` : String(target),
      inline: true,
    });
  }
  if (moderator) {
    fields.push({
      name: 'Moderator',
      value: moderator.tag ? `${moderator.tag} (\`${moderator.id}\`)` : String(moderator),
      inline: true,
    });
  }
  if (reason) {
    fields.push({
      name: 'Reason',
      value: truncate(reason, 1024),
      inline: false,
    });
  }

  for (const field of extraFields) {
    fields.push({
      name: truncate(field.name, 256),
      value: truncate(field.value, 1024),
      inline: Boolean(field.inline),
    });
  }

  if (fields.length > 0) {
    embed.addFields(fields.slice(0, 25));
  }

  if (target && typeof target.displayAvatarURL === 'function') {
    embed.setThumbnail(target.displayAvatarURL({ size: 128 }));
  }

  return embed;
}

/**
 * Builds a structured audit embed sent to the configured moderation log channel.
 */
function modLogEmbed({ action, target, moderator, reason, channel, extraFields = [], color = config.colors.modLog }) {
  const unixNow = Math.floor(Date.now() / 1000);
  const embed = baseEmbed(color)
    .setTitle(`📋 Mod Log • ${action}`)
    .addFields(
      {
        name: 'Action',
        value: truncate(action, 256),
        inline: true,
      },
      {
        name: 'Moderator',
        value: moderator ? `${moderator.tag}\n(\`${moderator.id}\`)` : 'System / Auto-Mod',
        inline: true,
      },
      {
        name: 'Target',
        value: target ? `${target.tag || target.username || target}\n(\`${target.id || 'N/A'}\`)` : 'N/A',
        inline: true,
      },
      {
        name: 'Reason',
        value: truncate(reason || 'No reason provided', 1024),
        inline: false,
      },
      {
        name: 'Timestamp',
        value: `<t:${unixNow}:F> (<t:${unixNow}:R>)`,
        inline: true,
      }
    );

  if (channel) {
    embed.addFields({
      name: 'Channel',
      value: `<#${channel.id}> (\`${channel.id}\`)`,
      inline: true,
    });
  }

  for (const field of extraFields) {
    embed.addFields({
      name: truncate(field.name, 256),
      value: truncate(field.value, 1024),
      inline: Boolean(field.inline),
    });
  }

  if (target && typeof target.displayAvatarURL === 'function') {
    embed.setThumbnail(target.displayAvatarURL({ size: 128 }));
  }

  return embed;
}

/**
 * Formats seconds into MM:SS, HH:MM:SS, or LIVE.
 */
function formatDuration(totalSeconds) {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(totalSeconds)) {
    return 'Unknown';
  }
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return 'LIVE';
  }

  const rounded = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  const pad = (n) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${minutes}:${pad(seconds)}`;
}

/**
 * Creates a compact visual progress bar for /nowplaying.
 */
function createProgressBar(elapsedSeconds, totalSeconds, size = 14) {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return `🔴 ${'▬'.repeat(size)} LIVE`;
  }
  const ratio = Math.min(1, Math.max(0, elapsedSeconds / totalSeconds));
  const position = Math.min(size - 1, Math.round(ratio * (size - 1)));
  const chars = [];
  for (let i = 0; i < size; i += 1) {
    chars.push(i === position ? '🔘' : '▬');
  }
  return chars.join('');
}

module.exports = {
  truncate,
  baseEmbed,
  successEmbed,
  errorEmbed,
  warningEmbed,
  infoEmbed,
  musicEmbed,
  modActionEmbed,
  modLogEmbed,
  formatDuration,
  createProgressBar,
};
