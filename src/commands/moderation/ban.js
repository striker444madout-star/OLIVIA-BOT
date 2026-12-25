'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission, checkTargetHierarchy } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('ban')
    .setDescription('Ban a member from the server with optional message history deletion.')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The user to ban')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for the ban')
        .setMaxLength(500)
        .setRequired(false)
    )
    .addIntegerOption((option) =>
      option
        .setName('delete_days')
        .setDescription('Days of message history to delete (0–7)')
        .setMinValue(0)
        .setMaxValue(7)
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

    const targetUser = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const deleteDays = interaction.options.getInteger('delete_days') ?? 0;

    if (targetUser.id === interaction.user.id) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'You cannot ban yourself.')], flags: MessageFlags.Ephemeral });
    }
    if (targetUser.id === interaction.client.user.id) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'I cannot ban myself.')], flags: MessageFlags.Ephemeral });
    }
    if (targetUser.id === interaction.guild.ownerId) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'You cannot ban the server owner.')], flags: MessageFlags.Ephemeral });
    }

    // If the user is currently in the guild, enforce full role hierarchy and bannable checks.
    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (targetMember) {
      const hierarchy = checkTargetHierarchy(interaction, targetMember, 'ban');
      if (!hierarchy.ok) {
        return interaction.reply({ embeds: [errorEmbed('Action Blocked', hierarchy.message)], flags: MessageFlags.Ephemeral });
      }

      if (!targetMember.bannable) {
        return interaction.reply({
          embeds: [errorEmbed('Cannot Ban Member', `I cannot ban **${targetUser.tag}**. Check my role position and permissions.`)],
          flags: MessageFlags.Ephemeral,
        });
      }
    }

    await interaction.deferReply();

    let dmSent = false;
    if (targetMember && config.moderation.dmOnAction && !targetUser.bot) {
      try {
        await targetUser.send({
          embeds: [
            modActionEmbed({
              action: `You were banned from ${interaction.guild.name}`,
              moderator: interaction.user,
              reason,
              color: config.colors.error,
            }),
          ],
        });
        dmSent = true;
      } catch {
        dmSent = false;
      }
    }

    await interaction.guild.members.ban(targetUser.id, {
      deleteMessageSeconds: deleteDays * 24 * 60 * 60,
      reason: `${interaction.user.tag}: ${reason}`,
    });

    await logModAction(interaction.guild, {
      action: 'Ban',
      target: targetUser,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      extraFields: [
        { name: 'Messages Deleted', value: `${deleteDays} day(s)`, inline: true },
        { name: 'DM Delivered', value: dmSent ? 'Yes' : 'No', inline: true },
      ],
      color: config.colors.error,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'User Banned',
          target: targetUser,
          moderator: interaction.user,
          reason,
          extraFields: [
            { name: 'Message History Deleted', value: `${deleteDays} day(s)`, inline: true },
            { name: 'DM Sent', value: targetMember ? (dmSent ? 'Yes' : 'No (DMs closed or blocked)') : 'N/A (not in server)', inline: true },
          ],
          color: config.colors.error,
        }),
      ],
    });
  },
};
