'use strict';

const { Events, PermissionFlagsBits } = require('discord.js');
const { warningEmbed, truncate } = require('../utils/embeds');
const { getAutomodSettings } = require('../utils/storage');
const { logModAction, logger } = require('../utils/logger');
const config = require('../../config.json');

// Matches Discord invite URLs (discord.gg, discord.com/invite, discordapp.com/invite, etc.).
const INVITE_REGEX = /(?:https?:\/\/)?(?:www\.)?(?:discord\.(?:gg|io|me|li)|discordapp\.com\/invite|discord\.com\/invite|dsc\.gg|invite\.gg)\/([a-zA-Z0-9-]+)/gi;

// Per-user sliding-window trackers keyed by `${guildId}:${userId}`.
const messageHistory = new Map();
const lastNoticeTime = new Map();
const NOTICE_COOLDOWN_MS = 8000;
const PRUNE_INTERVAL_MS = 5 * 60 * 1000;

// Periodically prune stale spam-tracking entries to prevent unbounded memory growth.
const pruneTimer = setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, entry] of messageHistory.entries()) {
    const recentTimestamps = entry.timestamps.filter((t) => t > cutoff);
    const recentDupes = entry.recent.filter((item) => item.time > cutoff);
    if (recentTimestamps.length === 0 && recentDupes.length === 0) {
      messageHistory.delete(key);
    } else {
      entry.timestamps = recentTimestamps;
      entry.recent = recentDupes;
    }
  }
  for (const [key, ts] of lastNoticeTime.entries()) {
    if (ts < cutoff) lastNoticeTime.delete(key);
  }
}, PRUNE_INTERVAL_MS);
pruneTimer.unref?.();

function findDisallowedInvite(content, allowedCodes = []) {
  if (!content) return null;
  const allowSet = new Set(allowedCodes.map((code) => String(code).toLowerCase()));
  INVITE_REGEX.lastIndex = 0;

  let match;
  while ((match = INVITE_REGEX.exec(content)) !== null) {
    const code = match[1]?.toLowerCase();
    if (code && !allowSet.has(code)) {
      return match[0];
    }
  }
  return null;
}

function checkSpamViolation(key, content, settings, now) {
  let entry = messageHistory.get(key);
  if (!entry) {
    entry = { timestamps: [], recent: [] };
    messageHistory.set(key, entry);
  }

  // 1. Rapid-fire rate limit spam check.
  entry.timestamps = entry.timestamps.filter((t) => now - t < settings.spamWindowMs);
  entry.timestamps.push(now);
  if (entry.timestamps.length >= settings.spamMaxMessages) {
    return `Sending messages too quickly (${entry.timestamps.length} msgs in ${Math.round(settings.spamWindowMs / 1000)}s)`;
  }

  // 2. Repeated duplicate text check.
  const normalized = content.trim().toLowerCase();
  if (normalized.length >= 2) {
    entry.recent = entry.recent.filter((item) => now - item.time < settings.duplicateWindowMs);
    entry.recent.push({ content: normalized, time: now });
    const duplicates = entry.recent.filter((item) => item.content === normalized).length;
    if (duplicates >= settings.duplicateMaxRepeats) {
      return `Repeated duplicate message (${duplicates}x within ${Math.round(settings.duplicateWindowMs / 1000)}s)`;
    }
  }

  return null;
}

async function handleViolation(message, { action, reason, noticeText, settings }) {
  const botMember = message.guild.members.me;
  const perms = botMember ? message.channel.permissionsFor(botMember) : null;

  if (message.deletable && perms?.has(PermissionFlagsBits.ManageMessages)) {
    await message.delete().catch((err) => {
      logger.warn(`Auto-Mod could not delete message ${message.id}: ${err.message}`);
    });
  }

  // Throttle channel warning notices per user so Olivia never floods during spam bursts.
  const noticeKey = `${message.guild.id}:${message.author.id}:${action}`;
  const now = Date.now();
  const prevNotice = lastNoticeTime.get(noticeKey) || 0;
  if (
    now - prevNotice >= NOTICE_COOLDOWN_MS &&
    perms?.has(PermissionFlagsBits.SendMessages) &&
    perms?.has(PermissionFlagsBits.EmbedLinks)
  ) {
    lastNoticeTime.set(noticeKey, now);
    const notice = await message.channel
      .send({
        content: `${message.author}`,
        embeds: [warningEmbed('Auto-Mod', noticeText)],
      })
      .catch(() => null);

    if (notice && settings.noticeDeleteMs > 0) {
      const timer = setTimeout(() => {
        notice.delete().catch(() => {});
      }, settings.noticeDeleteMs);
      timer.unref?.();
    }
  }

  await logModAction(message.guild, {
    action: `Auto-Mod • ${action}`,
    target: message.author,
    moderator: null,
    reason,
    channel: message.channel,
    extraFields: [
      {
        name: 'Message Content',
        value: truncate(message.content || '*[No text content]*', 1024),
        inline: false,
      },
    ],
    color: config.colors.warning,
  });
}

module.exports = {
  name: Events.MessageCreate,
  async execute(message) {
    // Ignore bots, webhooks, DMs, and system messages.
    if (!message.guild || message.author.bot || message.webhookId || message.system) {
      return;
    }

    const settings = getAutomodSettings(message.guild.id);
    if (!settings.enabled) return;

    // Exempt moderators and administrators from Auto-Mod rules.
    const member = message.member;
    if (
      member &&
      (member.permissions.has(PermissionFlagsBits.ManageMessages) ||
        member.permissions.has(PermissionFlagsBits.Administrator))
    ) {
      return;
    }

    // Filter 1: Unauthorized Discord invite links.
    if (settings.blockInvites) {
      const invite = findDisallowedInvite(message.content, settings.allowedInviteCodes);
      if (invite) {
        await handleViolation(message, {
          action: 'Invite Link Blocked',
          reason: `Posted a Discord invite link (\`${invite}\`).`,
          noticeText: 'Discord invite links are not allowed in this server.',
          settings,
        });
        return;
      }
    }

    // Filter 2: Rate-based and duplicate message spam.
    if (settings.blockSpam) {
      const key = `${message.guild.id}:${message.author.id}`;
      const spamReason = checkSpamViolation(key, message.content || '', settings, Date.now());
      if (spamReason) {
        await handleViolation(message, {
          action: 'Spam Blocked',
          reason: spamReason,
          noticeText: 'Please slow down and avoid spamming messages.',
          settings,
        });
      }
    }
  },
};
