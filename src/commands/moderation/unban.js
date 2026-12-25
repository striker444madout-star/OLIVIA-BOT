'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

const SNOWFLAKE_REGEX = /^\d{17,20}$/;

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('unban')
    .setDescription('Unban a user from the server using their Discord user ID.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName('user_id')
        .setDescription('The Discord user ID to unban')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for the unban')
        .setMaxLength(500)
        .setRequired(false)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.BanMembers, 'Ban Members');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const botCheck = checkBotPermission(interaction, PermissionFlagsBits.BanMembers, 'Ban Members');
    if (!botCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Missing Bot Permission', botCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const userId = interaction.options.getString('user_id', true).trim();
    const reason = interaction.options.getString('reason') || 'No reason provided';

    if (!SNOWFLAKE_REGEX.test(userId)) {
      return interaction.reply({
        embeds: [errorEmbed('Invalid User ID', `\`${userId}\` is not a valid Discord user ID (17–20 digits).`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    const banEntry = await interaction.guild.bans.fetch(userId).catch(() => null);
    if (!banEntry) {
      return interaction.editReply({
        embeds: [errorEmbed('Not Banned', `No active ban was found for user ID \`${userId}\`.`)],
      });
    }

    await interaction.guild.members.unban(userId, `${interaction.user.tag}: ${reason}`);

    await logModAction(interaction.guild, {
      action: 'Unban',
      target: banEntry.user,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      color: config.colors.success,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'User Unbanned',
          target: banEntry.user,
          moderator: interaction.user,
          reason,
          color: config.colors.success,
        }),
      ],
    });
  },
};
