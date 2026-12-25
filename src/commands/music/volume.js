'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('volume')
    .setDescription('Adjust playback volume (0–100).')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((option) =>
      option
        .setName('level')
        .setDescription('Volume percentage from 0 (mute) to 100 (max)')
        .setMinValue(0)
        .setMaxValue(100)
        .setRequired(true)
    ),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue) {
      return interaction.reply({
        embeds: [errorEmbed('Not Playing', 'I am not currently connected to a voice channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const voiceCheck = checkVoiceState(interaction, {
      requireSameChannel: true,
      botChannelId: queue.voiceChannelId,
    });
    if (!voiceCheck.ok) {
      return interaction.reply({
        embeds: [errorEmbed('Voice Channel Error', voiceCheck.message)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const level = interaction.options.getInteger('level', true);
    const updated = music.setVolume(interaction.guild.id, level);

    const icon = updated === 0 ? '🔇' : updated < 50 ? '🔉' : '🔊';
    return interaction.reply({
      embeds: [musicEmbed(`${icon} Volume Updated`, `Playback volume is now set to **${updated}%**.`)],
    });
  },
};
