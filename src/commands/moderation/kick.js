'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission, checkTargetHierarchy } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('kick')
    .setDescription('Kick a member from the server and DM them the reason.')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The member to kick')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for the kick')
        .setMaxLength(500)
        .setRequired(false)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.KickMembers, 'Kick Members');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const botCheck = checkBotPermission(interaction, PermissionFlagsBits.KickMembers, 'Kick Members');
    if (!botCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Missing Bot Permission', botCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const targetUser = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason') || 'No reason provided';

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
      return interaction.reply({
        embeds: [errorEmbed('Member Not Found', `**${targetUser.tag}** is not currently in this server.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const hierarchy = checkTargetHierarchy(interaction, targetMember, 'kick');
    if (!hierarchy.ok) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', hierarchy.message)], flags: MessageFlags.Ephemeral });
    }

    if (!targetMember.kickable) {
      return interaction.reply({
        embeds: [errorEmbed('Cannot Kick Member', `I cannot kick **${targetUser.tag}**. Check my role position and permissions.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    // Attempt to DM the member before kicking, since they may no longer share a server afterward.
    let dmSent = false;
    if (config.moderation.dmOnAction && !targetUser.bot) {
      try {
        await targetUser.send({
          embeds: [
            modActionEmbed({
              action: `You were kicked from ${interaction.guild.name}`,
              moderator: interaction.user,
              reason,
              color: config.colors.warning,
            }),
          ],
        });
        dmSent = true;
      } catch {
        dmSent = false;
      }
    }

    await targetMember.kick(`${interaction.user.tag}: ${reason}`);

    await logModAction(interaction.guild, {
      action: 'Kick',
      target: targetUser,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      extraFields: [{ name: 'DM Delivered', value: dmSent ? 'Yes' : 'No', inline: true }],
      color: config.colors.warning,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'Member Kicked',
          target: targetUser,
          moderator: interaction.user,
          reason,
          extraFields: [{ name: 'DM Sent', value: dmSent ? 'Yes' : 'No (DMs closed or blocked)', inline: true }],
          color: config.colors.success,
        }),
      ],
    });
  },
};
