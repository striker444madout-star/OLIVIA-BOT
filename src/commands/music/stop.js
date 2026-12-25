'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Stop playback, clear the queue, and disconnect from voice.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue) {
      return interaction.reply({
        embeds: [errorEmbed('Not Connected', 'I am not currently playing music in this server.')],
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

    music.stop(interaction.guild.id);

    return interaction.reply({
      embeds: [musicEmbed('⏹️ Playback Stopped', 'Stopped the music, cleared the queue, and left the voice channel.')],
    });
  },
};
