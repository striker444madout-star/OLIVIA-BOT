'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed, truncate } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('skip')
    .setDescription('Skip the current song and play the next track in the queue.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue || !queue.currentSong) {
      return interaction.reply({
        embeds: [errorEmbed('Nothing Playing', 'There is no track currently playing to skip.')],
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

    await interaction.deferReply();
    const result = await music.skip(interaction.guild.id);

    const description = result.nextTrack
      ? `Skipped **${truncate(result.skipped.title, 140)}**.\nUp next: **${truncate(result.nextTrack.title, 140)}**.`
      : `Skipped **${truncate(result.skipped.title, 140)}**. The queue is now empty.`;

    return interaction.editReply({
      embeds: [musicEmbed('⏭️ Track Skipped', description)],
    });
  },
};
