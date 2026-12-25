'use strict';

const { Events, ActivityType } = require('discord.js');
const { logger } = require('../utils/logger');
const config = require('../../config.json');

const ACTIVITY_TYPE_MAP = {
  Playing: ActivityType.Playing,
  Streaming: ActivityType.Streaming,
  Listening: ActivityType.Listening,
  Watching: ActivityType.Watching,
  Competing: ActivityType.Competing,
};

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    logger.info(`${config.botName} is online as ${client.user.tag} across ${client.guilds.cache.size} server(s).`);
    logger.info(`Loaded ${client.commands.size} slash command(s).`);

    // Configure Olivia's presence status and activity from config.json.
    const activityType = ACTIVITY_TYPE_MAP[config.presence.activityType] ?? ActivityType.Listening;
    client.user.setPresence({
      status: config.presence.status || 'online',
      activities: [
        {
          name: config.presence.activityText || '/play & /queue • Olivia',
          type: activityType,
        },
      ],
    });

    // Verify yt-dlp and ffmpeg availability on startup so issues are surfaced immediately.
    const musicCheck = client.music?.checkBinaries?.();
    if (musicCheck) {
      if (!musicCheck.ytdlpAvailable) {
        logger.warn('yt-dlp binary not found! Music playback will fail until yt-dlp is installed or YTDLP_BINARY_PATH is set.');
      } else {
        logger.info(`yt-dlp ready: ${musicCheck.ytdlpPath}`);
      }

      if (!musicCheck.ffmpegAvailable) {
        logger.warn('FFmpeg binary not found! Music playback requires ffmpeg-static or system FFmpeg.');
      } else {
        logger.info(`FFmpeg ready: ${musicCheck.ffmpegPath}`);
      }
    }

    if (!process.env.MOD_LOG_CHANNEL_ID && !config.modLogChannelId) {
      logger.warn('MOD_LOG_CHANNEL_ID is not set. Moderation actions will still run, but mod-log embeds are disabled.');
    }
  },
};
