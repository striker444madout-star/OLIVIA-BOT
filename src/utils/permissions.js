'use strict';

const { PermissionFlagsBits } = require('discord.js');

/**
 * Checks whether the invoking member holds a required guild permission.
 * Returns { ok: true } or { ok: false, message }.
 */
function checkUserPermission(interaction, permission, permissionLabel) {
  if (!interaction.inGuild() || !interaction.memberPermissions) {
    return { ok: false, message: 'This command can only be used inside a server.' };
  }

  if (!interaction.memberPermissions.has(permission)) {
    return {
      ok: false,
      message: `You need the **${permissionLabel}** permission to use this command.`,
    };
  }

  return { ok: true };
}

/**
 * Checks whether the bot holds a required permission globally (or in a specific channel).
 */
function checkBotPermission(interaction, permission, permissionLabel, channel = null) {
  const botMember = interaction.guild?.members?.me;
  if (!botMember) {
    return { ok: false, message: 'Unable to verify my permissions in this server.' };
  }

  const perms = channel ? channel.permissionsFor(botMember) : botMember.permissions;
  if (!perms || !perms.has(permission)) {
    const scope = channel ? `in <#${channel.id}>` : 'in this server';
    return {
      ok: false,
      message: `I am missing the **${permissionLabel}** permission ${scope}.`,
    };
  }

  return { ok: true };
}

/**
 * Validates Discord role hierarchy before applying a moderation action to a guild member.
 */
function checkTargetHierarchy(interaction, targetMember, actionLabel) {
  const moderator = interaction.member;
  const botMember = interaction.guild.members.me;

  if (targetMember.id === interaction.user.id) {
    return { ok: false, message: `You cannot ${actionLabel} yourself.` };
  }

  if (targetMember.id === interaction.client.user.id) {
    return { ok: false, message: `I cannot ${actionLabel} myself.` };
  }

  if (targetMember.id === interaction.guild.ownerId) {
    return { ok: false, message: `You cannot ${actionLabel} the server owner.` };
  }

  // Server owner bypasses user-vs-target role hierarchy checks.
  if (interaction.user.id !== interaction.guild.ownerId) {
    if (moderator.roles.highest.position <= targetMember.roles.highest.position) {
      return {
        ok: false,
        message: `You cannot ${actionLabel} **${targetMember.user.tag}** because their highest role is equal to or higher than yours.`,
      };
    }
  }

  if (botMember.roles.highest.position <= targetMember.roles.highest.position) {
    return {
      ok: false,
      message: `I cannot ${actionLabel} **${targetMember.user.tag}** because their highest role is equal to or higher than mine. Please move my role above theirs.`,
    };
  }

  return { ok: true };
}

/**
 * Validates voice channel state and bot permissions for music commands.
 */
function checkVoiceState(interaction, { requireSameChannel = true, checkJoinPerms = false, botChannelId = null } = {}) {
  const voiceChannel = interaction.member?.voice?.channel;
  if (!voiceChannel) {
    return { ok: false, message: 'You need to join a voice channel first.' };
  }

  if (requireSameChannel && botChannelId && voiceChannel.id !== botChannelId) {
    return {
      ok: false,
      message: `I am currently connected to <#${botChannelId}>. Please join the same voice channel to control playback.`,
    };
  }

  if (checkJoinPerms) {
    const botMember = interaction.guild.members.me;
    const perms = voiceChannel.permissionsFor(botMember);

    if (!perms || !perms.has(PermissionFlagsBits.ViewChannel)) {
      return { ok: false, message: `I do not have permission to view <#${voiceChannel.id}>.` };
    }
    if (!perms.has(PermissionFlagsBits.Connect)) {
      return { ok: false, message: `I am missing the **Connect** permission in <#${voiceChannel.id}>.` };
    }
    if (!perms.has(PermissionFlagsBits.Speak)) {
      return { ok: false, message: `I am missing the **Speak** permission in <#${voiceChannel.id}>.` };
    }

    // Respect voice channel user limits unless the bot is already inside or has MoveMembers.
    const alreadyInChannel = botChannelId === voiceChannel.id;
    if (
      !alreadyInChannel &&
      voiceChannel.userLimit > 0 &&
      voiceChannel.members.size >= voiceChannel.userLimit &&
      !perms.has(PermissionFlagsBits.MoveMembers)
    ) {
      return {
        ok: false,
        message: `<#${voiceChannel.id}> is currently full (${voiceChannel.members.size}/${voiceChannel.userLimit}).`,
      };
    }
  }

  return { ok: true, voiceChannel };
}

module.exports = {
  checkUserPermission,
  checkBotPermission,
  checkTargetHierarchy,
  checkVoiceState,
};
