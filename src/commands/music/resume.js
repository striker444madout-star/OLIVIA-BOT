'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed, infoEmbed } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('resume')
    .setDescription('Resume the paused track.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue || !queue.currentSong) {
      return interaction.reply({
        embeds: [errorEmbed('Nothing Playing', 'There is no track currently loaded.')],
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

    const resumed = music.resume(interaction.guild.id);
    if (!resumed) {
      return interaction.reply({
        embeds: [infoEmbed('Already Playing', `**${queue.currentSong.title}** is not paused.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    return interaction.reply({
      embeds: [musicEmbed('▶️ Playback Resumed', `Resumed **${queue.currentSong.title}**.`)],
    });
  },
};
