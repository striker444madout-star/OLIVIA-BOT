'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { successEmbed, errorEmbed, warningEmbed } = require('../../utils/embeds');
const { checkUserPermission, checkBotPermission } = require('../../utils/permissions');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('Bulk delete 1–100 recent messages in the current channel.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((option) =>
      option
        .setName('amount')
        .setDescription('Number of messages to delete (1–100)')
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ManageMessages, 'Manage Messages');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const botCheck = checkBotPermission(
      interaction,
      PermissionFlagsBits.ManageMessages,
      'Manage Messages',
      interaction.channel
    );
    if (!botCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Missing Bot Permission', botCheck.message)], flags: MessageFlags.Ephemeral });
    }

    if (!interaction.channel || typeof interaction.channel.bulkDelete !== 'function') {
      return interaction.reply({
        embeds: [errorEmbed('Unsupported Channel', 'Bulk message deletion is not supported in this channel type.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const amount = interaction.options.getInteger('amount', true);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    // filterOld = true skips messages older than 14 days instead of throwing DiscordAPIError 50034.
    const deleted = await interaction.channel.bulkDelete(amount, true);

    if (deleted.size === 0) {
      return interaction.editReply({
        embeds: [
          warningEmbed(
            'No Messages Deleted',
            'No eligible messages were found. Discord does not allow bulk-deleting messages older than 14 days.'
          ),
        ],
      });
    }

    const skipped = amount - deleted.size;
    const summary =
      skipped > 0
        ? `Deleted **${deleted.size}** message(s) in <#${interaction.channel.id}>. (${skipped} skipped because they were older than 14 days or unavailable.)`
        : `Deleted **${deleted.size}** message(s) in <#${interaction.channel.id}>.`;

    await logModAction(interaction.guild, {
      action: 'Clear Messages',
      target: { tag: `#${interaction.channel.name}`, id: interaction.channel.id },
      moderator: interaction.user,
      reason: `Bulk cleared ${deleted.size} message(s) (requested: ${amount})`,
      channel: interaction.channel,
      extraFields: [{ name: 'Deleted Count', value: `${deleted.size}`, inline: true }],
      color: config.colors.info,
    });

    return interaction.editReply({
      embeds: [successEmbed('Messages Cleared', summary)],
    });
  },
};
