'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed, infoEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission, checkTargetHierarchy } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('untimeout')
    .setDescription('Remove an active timeout from a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The member to remove the timeout from')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for removing the timeout')
        .setMaxLength(500)
        .setRequired(false)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ModerateMembers, 'Moderate Members');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const botCheck = checkBotPermission(interaction, PermissionFlagsBits.ModerateMembers, 'Moderate Members');
    if (!botCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Missing Bot Permission', botCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const targetUser = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'Timeout removed manually';

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
      return interaction.reply({
        embeds: [errorEmbed('Member Not Found', `**${targetUser.tag}** is not currently in this server.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const hierarchy = checkTargetHierarchy(interaction, targetMember, 'remove a timeout from');
    if (!hierarchy.ok) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', hierarchy.message)], flags: MessageFlags.Ephemeral });
    }

    if (!targetMember.isCommunicationDisabled()) {
      return interaction.reply({
        embeds: [infoEmbed('No Active Timeout', `**${targetUser.tag}** is not currently timed out.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();
    await targetMember.timeout(null, `${interaction.user.tag}: ${reason}`);

    await logModAction(interaction.guild, {
      action: 'Untimeout',
      target: targetUser,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      color: config.colors.success,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'Timeout Removed',
          target: targetUser,
          moderator: interaction.user,
          reason,
          color: config.colors.success,
        }),
      ],
    });
  },
};
