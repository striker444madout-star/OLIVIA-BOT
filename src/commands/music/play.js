'use strict';

const { SlashCommandBuilder, MessageFlags, InteractionContextType } = require('discord.js');
const { musicEmbed, errorEmbed, warningEmbed, formatDuration, truncate } = require('../../utils/embeds');
const { checkVoiceState } = require('../../utils/permissions');
const { logger } = require('../../utils/logger');
const config = require('../../../config.json');

module.exports = {
  category: 'music',
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song or playlist from a URL or search query.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((option) =>
      option
        .setName('query')
        .setDescription('Song name, YouTube/SoundCloud URL, or playlist URL')
        .setMaxLength(500)
        .setRequired(true)
    ),

  async execute(interaction) {
    const music = interaction.client.music;
    const existingQueue = music.getQueue(interaction.guild.id);

    const voiceCheck = checkVoiceState(interaction, {
      requireSameChannel: true,
      checkJoinPerms: true,
      botChannelId: existingQueue?.voiceChannelId || null,
    });

    if (!voiceCheck.ok) {
      return interaction.reply({
        embeds: [errorEmbed('Voice Channel Error', voiceCheck.message)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const query = interaction.options.getString('query', true).trim();
    if (!query) {
      return interaction.reply({
        embeds: [errorEmbed('Invalid Query', 'Please provide a song title or URL.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    await interaction.deferReply();

    let resolved;
    try {
      resolved = await music.resolveQuery(query, interaction.user);
    } catch (err) {
      logger.warn(`Failed to resolve query "${query}": ${err.message}`);
      return interaction.editReply({
        embeds: [
          errorEmbed(
            'Could Not Load Track',
            `I couldn't find or extract audio for **${truncate(query, 120)}**.\n\n*Details:* ${truncate(err.message, 300)}`
          ),
        ],
      });
    }

    if (!resolved.tracks || resolved.tracks.length === 0) {
      return interaction.editReply({
        embeds: [warningEmbed('No Results Found', `No playable tracks were found for **${truncate(query, 120)}**.`)],
      });
    }

    let queue;
    try {
      queue = await music.getOrCreateQueue(
        interaction.guild,
        voiceCheck.voiceChannel,
        interaction.channel
      );
    } catch (err) {
      logger.error(`Failed to join voice channel ${voiceCheck.voiceChannel.id}: ${err.message}`);
      return interaction.editReply({
        embeds: [
          errorEmbed(
            'Voice Connection Failed',
            `I couldn't connect to <#${voiceCheck.voiceChannel.id}>. Please ensure I have **Connect** and **Speak** permissions and try again.`
          ),
        ],
      });
    }

    const result = await music.enqueue(queue, resolved.tracks, {
      announceInitial: resolved.isPlaylist,
    });
    if (result.addedCount === 0) {
      return interaction.editReply({
        embeds: [
          warningEmbed(
            'Queue Is Full',
            `The queue has reached its maximum size of **${config.music.maxQueueSize}** tracks. Wait for songs to finish or use \`/stop\`.`
          ),
        ],
      });
    }

    if (resolved.isPlaylist) {
      const embed = musicEmbed(
        '📃 Playlist Queued',
        `Added **${result.addedCount}** track(s) from **${truncate(resolved.playlistTitle || 'Playlist', 120)}** to the queue.`
      ).addFields(
        { name: 'Voice Channel', value: `<#${voiceCheck.voiceChannel.id}>`, inline: true },
        { name: 'Requested By', value: `${interaction.user}`, inline: true }
      );

      if (resolved.truncated || result.droppedCount > 0) {
        embed.addFields({
          name: 'Note',
          value: `Playlist was limited to keep the queue within **${config.music.maxPlaylistItems}** tracks per request / **${config.music.maxQueueSize}** total.`,
          inline: false,
        });
      }

      return interaction.editReply({ embeds: [embed] });
    }

    const track = resolved.tracks[0];
    if (result.startedImmediately) {
      const embed = musicEmbed(
        '🎶 Starting Playback',
        `Loading **[${truncate(track.title, 180)}](${track.url})** in <#${voiceCheck.voiceChannel.id}>.`
      ).addFields(
        { name: 'Duration', value: formatDuration(track.duration), inline: true },
        { name: 'Requested By', value: `${interaction.user}`, inline: true },
        { name: 'Volume', value: `${queue.volume}%`, inline: true }
      );

      if (track.thumbnail) embed.setThumbnail(track.thumbnail);
      return interaction.editReply({ embeds: [embed] });
    }

    const position = queue.songs.length;
    const embed = musicEmbed(
      '➕ Added to Queue',
      `**[${truncate(track.title, 180)}](${track.url})**`
    ).addFields(
      { name: 'Position', value: `#${position}`, inline: true },
      { name: 'Duration', value: formatDuration(track.duration), inline: true },
      { name: 'Requested By', value: `${interaction.user}`, inline: true }
    );

    if (track.thumbnail) embed.setThumbnail(track.thumbnail);
    return interaction.editReply({ embeds: [embed] });
  },
};
