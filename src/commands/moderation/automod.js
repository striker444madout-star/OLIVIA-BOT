'use strict';

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, InteractionContextType } = require('discord.js');
const { baseEmbed, successEmbed, errorEmbed } = require('../../utils/embeds');
const { checkUserPermission } = require('../../utils/permissions');
const { getAutomodSettings, updateAutomodSettings } = require('../../utils/storage');
const { logModAction } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'moderation',
  data: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('View or configure Olivia Auto-Mod filters for this server.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('Show current Auto-Mod configuration.')
    )
    .addSubcommand((sub) =>
      sub
        .setName('toggle')
        .setDescription('Enable or disable Auto-Mod for this server.')
        .addBooleanOption((opt) =>
          opt.setName('enabled').setDescription('Turn Auto-Mod on or off').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('invites')
        .setDescription('Toggle blocking of Discord invite links.')
        .addBooleanOption((opt) =>
          opt.setName('block').setDescription('Block external Discord invite links').setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('spam')
        .setDescription('Configure the anti-spam filter.')
        .addBooleanOption((opt) =>
          opt.setName('block').setDescription('Enable or disable spam detection').setRequired(true)
        )
        .addIntegerOption((opt) =>
          opt
            .setName('max_messages')
            .setDescription('Max messages allowed within the spam window (3–20)')
            .setMinValue(3)
            .setMaxValue(20)
            .setRequired(false)
        )
        .addIntegerOption((opt) =>
          opt
            .setName('window_seconds')
            .setDescription('Spam detection window in seconds (2–30)')
            .setMinValue(2)
            .setMaxValue(30)
            .setRequired(false)
        )
    ),

  async execute(interaction) {
    const userCheck = checkUserPermission(interaction, PermissionFlagsBits.ManageGuild, 'Manage Server');
    if (!userCheck.ok) {
      return interaction.reply({ embeds: [errorEmbed('Permission Denied', userCheck.message)], flags: MessageFlags.Ephemeral });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    if (sub === 'status') {
      const settings = getAutomodSettings(guildId);
      const embed = baseEmbed(config.colors.info)
        .setTitle('🤖 Auto-Mod Configuration')
        .addFields(
          { name: 'Master Switch', value: settings.enabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
          { name: 'Invite Filter', value: settings.blockInvites ? '🟢 Blocking invites' : '⚪ Off', inline: true },
          { name: 'Spam Filter', value: settings.blockSpam ? '🟢 Active' : '⚪ Off', inline: true },
          {
            name: 'Spam Threshold',
            value: `${settings.spamMaxMessages} messages / ${Math.round(settings.spamWindowMs / 1000)}s`,
            inline: true,
          },
          {
            name: 'Duplicate Limit',
            value: `${settings.duplicateMaxRepeats} repeats / ${Math.round(settings.duplicateWindowMs / 1000)}s`,
            inline: true,
          },
          {
            name: 'Exempt Staff',
            value: 'Members with `Manage Messages` or `Administrator`',
            inline: false,
          }
        );

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    let patch = {};
    let description = '';

    if (sub === 'toggle') {
      const enabled = interaction.options.getBoolean('enabled', true);
      patch = { enabled };
      description = `Auto-Mod is now **${enabled ? 'enabled' : 'disabled'}** for this server.`;
    } else if (sub === 'invites') {
      const blockInvites = interaction.options.getBoolean('block', true);
      patch = { blockInvites };
      description = `Discord invite link filtering is now **${blockInvites ? 'enabled' : 'disabled'}**.`;
    } else if (sub === 'spam') {
      const blockSpam = interaction.options.getBoolean('block', true);
      const maxMessages = interaction.options.getInteger('max_messages');
      const windowSeconds = interaction.options.getInteger('window_seconds');

      patch = { blockSpam };
      if (maxMessages !== null) patch.spamMaxMessages = maxMessages;
      if (windowSeconds !== null) patch.spamWindowMs = windowSeconds * 1000;

      const updated = await updateAutomodSettings(guildId, patch);
      description = `Anti-spam filter is now **${updated.blockSpam ? 'enabled' : 'disabled'}** (${updated.spamMaxMessages} msgs / ${Math.round(updated.spamWindowMs / 1000)}s).`;

      await logModAction(interaction.guild, {
        action: 'Auto-Mod Updated',
        target: { tag: interaction.guild.name, id: guildId },
        moderator: interaction.user,
        reason: description,
        channel: interaction.channel,
        color: config.colors.info,
      });

      return interaction.reply({
        embeds: [successEmbed('Auto-Mod Updated', description)],
        flags: MessageFlags.Ephemeral,
      });
    }

    await updateAutomodSettings(guildId, patch);

    await logModAction(interaction.guild, {
      action: 'Auto-Mod Updated',
      target: { tag: interaction.guild.name, id: guildId },
      moderator: interaction.user,
      reason: description,
      channel: interaction.channel,
      color: config.colors.info,
    });

    return interaction.reply({
      embeds: [successEmbed('Auto-Mod Updated', description)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
