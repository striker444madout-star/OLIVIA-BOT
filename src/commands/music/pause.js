'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed, infoEmbed } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('pause')
    .setDescription('Pause the currently playing track.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue || !queue.currentSong) {
      return interaction.reply({
        embeds: [errorEmbed('Nothing Playing', 'There is no track currently playing.')],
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

    const paused = music.pause(interaction.guild.id);
    if (!paused) {
      return interaction.reply({
        embeds: [infoEmbed('Already Paused', `**${queue.currentSong.title}** is already paused. Use \`/resume\` to continue.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    return interaction.reply({
      embeds: [musicEmbed('⏸️ Playback Paused', `Paused **${queue.currentSong.title}**. Use \`/resume\` to continue.`)],
    });
  },
};
