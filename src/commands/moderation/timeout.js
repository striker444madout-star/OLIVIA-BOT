'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission, checkTargetHierarchy } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

// Discord caps member timeouts at 28 days (40,320 minutes).
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('timeout')
    .setDescription('Temporarily mute/timeout a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The member to timeout')
        .setRequired(true)
    )
    .addIntegerOption((option) =>
      option
        .setName('duration_minutes')
        .setDescription('Timeout duration in minutes (1–40320)')
        .setMinValue(1)
        .setMaxValue(MAX_TIMEOUT_MINUTES)
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for the timeout')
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
    const durationMinutes = interaction.options.getInteger('duration_minutes', true);
    const reason = interaction.options.getString('reason') || 'No reason provided';

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (!targetMember) {
      return interaction.reply({
        embeds: [errorEmbed('Member Not Found', `**${targetUser.tag}** is not currently in this server.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const hierarchy = checkTargetHierarchy(interaction, targetMember, 'timeout');
    if (!hierarchy.ok) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', hierarchy.message)], flags: MessageFlags.Ephemeral });
    }

    if (!targetMember.moderatable) {
      return interaction.reply({
        embeds: [errorEmbed('Cannot Timeout Member', `I cannot timeout **${targetUser.tag}**. Members with Administrator permission cannot be timed out.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const durationMs = durationMinutes * 60 * 1000;
    const expiresAtUnix = Math.floor((Date.now() + durationMs) / 1000);

    await interaction.deferReply();
    await targetMember.timeout(durationMs, `${interaction.user.tag}: ${reason}`);

    let dmSent = false;
    if (config.moderation.dmOnAction && !targetUser.bot) {
      try {
        await targetUser.send({
          embeds: [
            modActionEmbed({
              action: `You were timed out in ${interaction.guild.name}`,
              moderator: interaction.user,
              reason,
              extraFields: [
                { name: 'Duration', value: `${durationMinutes} minute(s)`, inline: true },
                { name: 'Expires', value: `<t:${expiresAtUnix}:F>`, inline: true },
              ],
              color: config.colors.warning,
            }),
          ],
        });
        dmSent = true;
      } catch {
        dmSent = false;
      }
    }

    await logModAction(interaction.guild, {
      action: 'Timeout',
      target: targetUser,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      extraFields: [
        { name: 'Duration', value: `${durationMinutes} minute(s)`, inline: true },
        { name: 'Expires', value: `<t:${expiresAtUnix}:R>`, inline: true },
        { name: 'DM Delivered', value: dmSent ? 'Yes' : 'No', inline: true },
      ],
      color: config.colors.warning,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'Member Timed Out',
          target: targetUser,
          moderator: interaction.user,
          reason,
          extraFields: [
            { name: 'Duration', value: `${durationMinutes} minute(s)`, inline: true },
            { name: 'Expires', value: `<t:${expiresAtUnix}:F> (<t:${expiresAtUnix}:R>)`, inline: true },
          ],
          color: config.colors.warning,
        }),
      ],
    });
  },
};
