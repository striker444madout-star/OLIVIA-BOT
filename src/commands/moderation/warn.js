'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { modActionEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission } = require('../../utils/permissions');
const { addWarning } = require('../../utils/storage');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('warn')
    .setDescription('Issue and record a formal warning for a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The member to warn')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('reason')
        .setDescription('Reason for the warning')
        .setMaxLength(500)
        .setRequired(true)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ModerateMembers, 'Moderate Members');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const targetUser = interaction.options.getUser('user', true);
    const reason = interaction.options.getString('reason', true).trim();

    if (targetUser.id === interaction.user.id) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'You cannot warn yourself.')], flags: MessageFlags.Ephemeral });
    }
    if (targetUser.bot) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'You cannot warn bots.')], flags: MessageFlags.Ephemeral });
    }
    if (targetUser.id === interaction.guild.ownerId) {
      return interaction.reply({ embeds: [errorEmbed('Action Blocked', 'You cannot warn the server owner.')], flags: MessageFlags.Ephemeral });
    }

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);
    if (
      targetMember &&
      interaction.user.id !== interaction.guild.ownerId &&
      interaction.member.roles.highest.position <= targetMember.roles.highest.position
    ) {
      return interaction.reply({
        embeds: [
          errorEmbed(
            'Action Blocked',
            `You cannot warn **${targetUser.tag}** because their highest role is equal to or higher than yours.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    const { warning, total } = await addWarning(interaction.guild.id, targetUser.id, {
      moderatorId: interaction.user.id,
      moderatorTag: interaction.user.tag,
      reason,
    });

    let dmSent = false;
    if (config.moderation.dmOnAction) {
      try {
        await targetUser.send({
          embeds: [
            modActionEmbed({
              action: `You received a warning in ${interaction.guild.name}`,
              moderator: interaction.user,
              reason,
              extraFields: [
                { name: 'Warning ID', value: `\`${warning.id}\``, inline: true },
                { name: 'Total Warnings', value: `${total}`, inline: true },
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
      action: 'Warning Issued',
      target: targetUser,
      moderator: interaction.user,
      reason,
      channel: interaction.channel,
      extraFields: [
        { name: 'Warning ID', value: `\`${warning.id}\``, inline: true },
        { name: 'Total Warnings', value: `${total}`, inline: true },
        { name: 'DM Delivered', value: dmSent ? 'Yes' : 'No', inline: true },
      ],
      color: config.colors.warning,
    });

    return interaction.editReply({
      embeds: [
        modActionEmbed({
          action: 'Member Warned',
          target: targetUser,
          moderator: interaction.user,
          reason,
          extraFields: [
            { name: 'Warning ID', value: `\`${warning.id}\``, inline: true },
            { name: 'Total Warnings', value: `${total}`, inline: true },
            { name: 'DM Sent', value: dmSent ? 'Yes' : 'No (DMs closed or blocked)', inline: true },
          ],
          color: config.colors.warning,
        }),
      ],
    });
  },
};
