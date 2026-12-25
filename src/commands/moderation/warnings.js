'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { baseEmbed, errorEmbed, infoEmbed, truncate } = require('../../utils/embeds');
const { checkUserPermission } = require('../../utils/permissions');
const { getWarnings } = require('../../utils/storage');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('warnings')
    .setDescription('View recorded warnings for a member.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setContexts(InteractionContextType.Guild)
    .addUserOption((option) =>
      option
        .setName('user')
        .setDescription('The member whose warnings you want to view')
        .setRequired(true)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ModerateMembers, 'Moderate Members');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const targetUser = interaction.options.getUser('user', true);
    const warnings = getWarnings(interaction.guild.id, targetUser.id);

    if (warnings.length === 0) {
      return interaction.reply({
        embeds: [infoEmbed('Clean Record', `**${targetUser.tag}** has no recorded warnings in this server.`)],
      });
    }

    const maxDisplay = config.moderation.maxWarningsDisplay || 10;
    const shown = warnings.slice(0, maxDisplay);

    const embed = baseEmbed(config.colors.warning)
      .setTitle(`⚠️ Warnings for ${targetUser.tag}`)
      .setThumbnail(targetUser.displayAvatarURL({ size: 128 }))
      .setDescription(
        `Total warnings: **${warnings.length}**` +
          (warnings.length > maxDisplay ? ` (showing the **${maxDisplay}** most recent)` : '')
      );

    for (const entry of shown) {
      const unix = Math.floor(new Date(entry.timestamp).getTime() / 1000);
      embed.addFields({
        name: `ID: ${entry.id} • ${entry.moderatorTag}`,
        value: truncate(`${entry.reason}\n*Issued <t:${unix}:F> (<t:${unix}:R>)*`, 1024),
        inline: false,
      });
    }

    return interaction.reply({ embeds: [embed] });
  },
};
