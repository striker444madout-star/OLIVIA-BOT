'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, infoEmbed, formatDuration, truncate } = require('../../utils/embeds');
const config = require('../../../config.json');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('queue')
    .setDescription('Show the currently playing track and upcoming songs.')
    .setContexts(InteractionContextType.Guild)
    .addIntegerOption((option) =>
      option
        .setName('page')
        .setDescription('Queue page number')
        .setMinValue(1)
        .setRequired(false)
    ),

  async execute(interaction) {
    const queue = interaction.client.music.getQueue(interaction.guild.id);

    if (!queue || (!queue.currentSong && queue.songs.length === 0)) {
      return interaction.reply({
        embeds: [infoEmbed('Queue Is Empty', 'Use `/play [query]` to add songs to the queue.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const perPage = config.music.tracksPerPage || 10;
    const totalPages = Math.max(1, Math.ceil(queue.songs.length / perPage));
    const requestedPage = interaction.options.getInteger('page') || 1;
    const page = Math.min(requestedPage, totalPages);
    const start = (page - 1) * perPage;
    const slice = queue.songs.slice(start, start + perPage);

    const lines = [];
    if (queue.currentSong) {
      const stateIcon = queue.paused ? '⏸️' : '🎵';
      lines.push(
        `**Now Playing:**\n${stateIcon} **[${truncate(queue.currentSong.title, 100)}](${queue.currentSong.url})** • \`${formatDuration(queue.currentSong.duration)}\` (by <@${queue.currentSong.requestedBy.id}>)\n`
      );
    }

    if (slice.length > 0) {
      lines.push('**Up Next:**');
      slice.forEach((track, idx) => {
        const position = start + idx + 1;
        lines.push(
          `\`${position}.\` **[${truncate(track.title, 85)}](${track.url})** • \`${formatDuration(track.duration)}\` (<@${track.requestedBy.id}>)`
        );
      });
    } else {
      lines.push('*No upcoming songs in the queue.*');
    }

    const embed = musicEmbed(`🎶 Music Queue (${interaction.guild.name})`, lines.join('\n')).addFields(
      { name: 'Upcoming Tracks', value: `${queue.songs.length}`, inline: true },
      { name: 'Volume', value: `${queue.volume}%`, inline: true },
      { name: 'Page', value: `${page} / ${totalPages}`, inline: true }
    );

    return interaction.reply({ embeds: [embed] });
  },
};
