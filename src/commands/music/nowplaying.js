'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, infoEmbed, formatDuration, createProgressBar, truncate } = require('../../utils/embeds');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Display details about the currently playing track.')
    .setContexts(InteractionContextType.Guild),

  async execute(interaction) {
    const music = interaction.client.music;
    const queue = music.getQueue(interaction.guild.id);

    if (!queue || !queue.currentSong) {
      return interaction.reply({
        embeds: [infoEmbed('Nothing Playing', 'No track is currently playing. Start one with `/play [query]`.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const track = queue.currentSong;
    const elapsed = music.getElapsedSeconds(queue);
    const bar = createProgressBar(elapsed, track.duration);
    const progressText = track.isLive
      ? `${bar}`
      : `${bar}\n\`${formatDuration(elapsed)}\` / \`${formatDuration(track.duration)}\``;

    const embed = musicEmbed(
      queue.paused ? '⏸️ Now Playing (Paused)' : '🎵 Now Playing',
      `**[${truncate(track.title, 180)}](${track.url})**`
    ).addFields(
      { name: 'Progress', value: progressText, inline: false },
      { name: 'Duration', value: formatDuration(track.duration), inline: true },
      { name: 'Requested By', value: `<@${track.requestedBy.id}>`, inline: true },
      { name: 'Volume', value: `${queue.volume}%`, inline: true },
      { name: 'Voice Channel', value: `<#${queue.voiceChannelId}>`, inline: true },
      { name: 'Up Next', value: `${queue.songs.length} track(s)`, inline: true }
    );

    if (track.thumbnail) {
      embed.setThumbnail(track.thumbnail);
    }

    return interaction.reply({ embeds: [embed] });
  },
};
