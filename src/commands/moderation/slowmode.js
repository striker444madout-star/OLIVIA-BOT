'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { successEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

// Discord supports slowmode delays from 0 (disabled) up to 21,600 seconds (6 hours).
const MAX_SLOWMODE_SECONDS = 21600;

function formatSlowmode(seconds) {
  if (seconds === 0) return 'Disabled';
  if (seconds < 60) return `${seconds} second(s)`;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts = [];
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (secs > 0) parts.push(`${secs}s`);
  return `${parts.join(' ')} (${seconds}s)`;
}

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('slowmode')
    .setDescription('Set slowmode delay for the current channel (0 to disable).')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((option) =>
      option
        .setName('seconds')
        .setDescription('Slowmode interval in seconds (0–21600, 0 disables slowmode)')
        .setMinValue(0)
        .setMaxValue(MAX_SLOWMODE_SECONDS)
        .setRequired(true)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ManageChannels, 'Manage Channels');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const botCheck = checkBotPermission(
      interaction,
      PermissionFlagsBits.ManageChannels,
      'Manage Channels',
      interaction.channel
    );
    if (!botCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Missing Bot Permission', botCheck.message)], flags: MessageFlags.Ephemeral });
    }

    if (!interaction.channel || typeof interaction.channel.setRateLimitPerUser !== 'function') {
      return interaction.reply({
        embeds: [errorEmbed('Unsupported Channel', 'Slowmode cannot be configured on this channel type.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const seconds = interaction.options.getInteger('seconds', true);
    const label = formatSlowmode(seconds);

    await interaction.deferReply();
    await interaction.channel.setRateLimitPerUser(
      seconds,
      `Set to ${seconds}s by ${interaction.user.tag}`
    );

    await logModAction(interaction.guild, {
      action: 'Slowmode Updated',
      target: { tag: `#${interaction.channel.name}`, id: interaction.channel.id },
      moderator: interaction.user,
      reason: `Slowmode set to **${label}**`,
      channel: interaction.channel,
      color: config.colors.info,
    });

    const message =
      seconds === 0
        ? `Slowmode has been **disabled** in <#${interaction.channel.id}>.`
        : `Slowmode in <#${interaction.channel.id}> is now set to **${label}**.`;

    return interaction.editReply({
      embeds: [successEmbed('Slowmode Updated', message)],
    });
  },
};
