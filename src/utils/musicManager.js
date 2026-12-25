'use strict';

const fs = require('node:fs');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { PermissionFlagsBits } = require('discord.js');
const {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} = require('@discordjs/voice');
const { YtDlp } = require('ytdlp-nodejs');
const ffmpegStatic = require('ffmpeg-static');
const { musicEmbed, warningEmbed, infoEmbed, formatDuration, truncate } = require('./embeds');
const { logger } = require('./logger');
const config = require('../../config.json');

const execFileAsync = promisify(execFile);

const RESOLVE_TIMEOUT_MS = 35_000;
const RESOLVE_MAX_BUFFER = 25 * 1024 * 1024; // 25 MB for large playlist JSON dumps
const MAX_STDERR_CAPTURE = 4096;

function isHttpUrl(input) {
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isYouTubeMixUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    const listId = parsed.searchParams.get('list');
    const videoId = parsed.searchParams.get('v');
    if (!listId || !videoId) return false;
    // YouTube Radio/Mix (RD*) and Liked/Watch Later lists can be infinite or private.
    return /^(RD|LL|WL)/.test(listId);
  } catch {
    return false;
  }
}

function isExplicitPlaylistUrl(urlString) {
  try {
    const parsed = new URL(urlString);
    if (parsed.pathname.includes('/playlist') && parsed.searchParams.has('list')) {
      return true;
    }
    if (parsed.searchParams.has('list') && !isYouTubeMixUrl(urlString)) {
      return true;
    }
    if (parsed.hostname.includes('soundcloud.com') && parsed.pathname.includes('/sets/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function normalizeEntryUrl(entry) {
  if (!entry) return null;
  if (entry.webpage_url && isHttpUrl(entry.webpage_url)) return entry.webpage_url;
  if (entry.url && isHttpUrl(entry.url)) return entry.url;
  if (entry.id && /^[a-zA-Z0-9_-]{11}$/.test(entry.id)) {
    return `https://www.youtube.com/watch?v=${entry.id}`;
  }
  return null;
}

function pickThumbnail(entry) {
  if (typeof entry?.thumbnail === 'string' && isHttpUrl(entry.thumbnail)) {
    return entry.thumbnail;
  }
  if (Array.isArray(entry?.thumbnails) && entry.thumbnails.length > 0) {
    const last = entry.thumbnails[entry.thumbnails.length - 1];
    if (last?.url && isHttpUrl(last.url)) return last.url;
  }
  return null;
}

function mapEntryToTrack(entry, requestedBy) {
  const url = normalizeEntryUrl(entry);
  if (!url) return null;

  const title = entry.title || entry.fulltitle || '';
  if (!title || title === '[Private video]' || title === '[Deleted video]') {
    return null;
  }

  const isLive = Boolean(entry.is_live) || entry.live_status === 'is_live';
  const duration = isLive
    ? Infinity
    : Number.isFinite(Number(entry.duration)) && Number(entry.duration) >= 0
      ? Number(entry.duration)
      : null;

  return {
    title: String(title).slice(0, 200),
    url,
    duration,
    isLive,
    thumbnail: pickThumbnail(entry),
    uploader: entry.uploader || entry.channel || null,
    requestedBy: {
      id: requestedBy.id,
      tag: requestedBy.tag || requestedBy.username || 'Unknown',
    },
  };
}

function killProcessTree(proc) {
  if (!proc || proc.killed) return;
  try {
    proc.stdout?.destroy();
    proc.stdin?.destroy();
    proc.kill('SIGKILL');
  } catch {
    // Process may have already exited.
  }
}

class MusicManager {
  constructor() {
    this.queues = new Map();

    // Resolve yt-dlp and ffmpeg paths (env override -> bundled static binaries).
    const customYtdlp = process.env.YTDLP_BINARY_PATH || undefined;
    this.ffmpegPath = ffmpegStatic || 'ffmpeg';
    this.ytdlp = new YtDlp({
      binaryPath: customYtdlp,
      ffmpegPath: this.ffmpegPath,
    });
  }

  /**
   * Verifies that both yt-dlp and ffmpeg binaries exist for startup diagnostics.
   */
  checkBinaries() {
    const ytdlpPath = this.ytdlp.binaryPath;
    const ytdlpAvailable = Boolean(ytdlpPath && fs.existsSync(ytdlpPath));
    const ffmpegAvailable =
      this.ffmpegPath === 'ffmpeg' ? true : Boolean(this.ffmpegPath && fs.existsSync(this.ffmpegPath));

    return {
      ytdlpPath: ytdlpPath || 'not found',
      ytdlpAvailable,
      ffmpegPath: this.ffmpegPath || 'not found',
      ffmpegAvailable,
    };
  }

  /**
   * Builds shared yt-dlp CLI arguments including optional cookies and Node.js JS runtime.
   */
  getCommonYtdlpArgs() {
    const args = ['--no-warnings', '--ignore-config'];

    // Enable Node.js as a JS runtime so yt-dlp can solve YouTube signature challenges cleanly.
    args.push('--js-runtimes', `node:${process.execPath}`);

    const cookiesPath = process.env.YTDLP_COOKIES_PATH;
    if (cookiesPath && fs.existsSync(cookiesPath)) {
      args.push('--cookies', cookiesPath);
    }

    return args;
  }

  getQueue(guildId) {
    return this.queues.get(guildId) || null;
  }

  /**
   * Resolves a search term, single song URL, or playlist URL into playable track metadata.
   */
  async resolveQuery(rawQuery, requestedBy) {
    const query = rawQuery.trim();
    const isUrl = isHttpUrl(query);
    const maxPlaylist = config.music.maxPlaylistItems || 50;

    const args = [...this.getCommonYtdlpArgs(), '--dump-single-json', '--skip-download'];

    let target = query;
    if (isUrl) {
      if (isExplicitPlaylistUrl(query)) {
        args.push('--flat-playlist', '--playlist-end', String(maxPlaylist));
      } else {
        args.push('--no-playlist');
      }
    } else {
      // Plain text search query: fetch top YouTube result with full metadata.
      args.push('--no-playlist');
      target = `ytsearch1:${query}`;
    }

    // "--" prevents user input starting with "-" from ever being interpreted as a CLI flag.
    args.push('--', target);

    let stdout;
    try {
      const result = await execFileAsync(this.ytdlp.binaryPath, args, {
        timeout: RESOLVE_TIMEOUT_MS,
        maxBuffer: RESOLVE_MAX_BUFFER,
        windowsHide: true,
      });
      stdout = result.stdout;
    } catch (err) {
      const stderrLine = String(err.stderr || err.message || 'Unknown yt-dlp error')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(-1)[0];
      throw new Error(stderrLine || 'Failed to extract track information.');
    }

    let data;
    try {
      data = JSON.parse(stdout);
    } catch {
      throw new Error('Received unexpected metadata output from yt-dlp.');
    }

    if (data?._type === 'playlist') {
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const tracks = entries.map((entry) => mapEntryToTrack(entry, requestedBy)).filter(Boolean);

      // ytsearch1 returns _type: 'playlist' with a single entry — present it as a single track.
      if (!isUrl) {
        return {
          isPlaylist: false,
          tracks: tracks.slice(0, 1),
        };
      }

      const playlistCount = Number.isFinite(data.playlist_count) ? data.playlist_count : entries.length;
      return {
        isPlaylist: true,
        playlistTitle: data.title || 'Playlist',
        tracks,
        totalAvailable: playlistCount,
        truncated: playlistCount > tracks.length,
      };
    }

    const singleTrack = mapEntryToTrack(data, requestedBy);
    return {
      isPlaylist: false,
      tracks: singleTrack ? [singleTrack] : [],
    };
  }

  /**
   * Returns an existing guild queue or connects to the voice channel and creates a new one.
   */
  async getOrCreateQueue(guild, voiceChannel, textChannel) {
    const existing = this.queues.get(guild.id);
    if (existing && !existing.destroyed) {
      existing.textChannel = textChannel;
      if (existing.voiceChannelId !== voiceChannel.id) {
        throw new Error(`Already connected to <#${existing.voiceChannelId}>.`);
      }
      return existing;
    }

    const player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    const queue = {
      guildId: guild.id,
      guild,
      textChannel,
      voiceChannelId: voiceChannel.id,
      connection: null,
      player,
      songs: [],
      currentSong: null,
      volume: config.music.defaultVolume ?? 60,
      resource: null,
      processes: { ytdlp: null, ffmpeg: null },
      playing: false,
      paused: false,
      destroyed: false,
      playbackGeneration: 0,
      inactivityTimer: null,
      emptyChannelTimer: null,
    };

    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    queue.connection = connection;

    connection.on('error', (err) => {
      logger.warn(`Voice connection error in guild ${guild.id}: ${err.message}`);
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      if (queue.destroyed) return;
      try {
        // Wait briefly to distinguish channel moves / transient blips from true disconnects.
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.destroyQueue(guild.id);
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (!queue.destroyed) {
        this.destroyQueue(guild.id, { skipConnectionDestroy: true });
      }
    });

    player.on(AudioPlayerStatus.Idle, (oldState) => {
      if (queue.destroyed) return;
      // Only advance when the currently active resource finishes naturally.
      const finishedGen = oldState.resource?.metadata?.generation;
      if (finishedGen !== undefined && finishedGen === queue.activeGeneration) {
        queue.activeGeneration = -1;
        queue.playing = false;
        queue.paused = false;
        queue.resource = null;
        this.cleanupProcesses(queue);
        this.playNext(queue).catch((err) => {
          logger.error(`Error advancing queue in guild ${guild.id}: ${err.message}`);
        });
      }
    });

    player.on('error', (err) => {
      logger.error(`Audio player error in guild ${guild.id}: ${err.message}`);
      if (queue.destroyed) return;
      const failedGen = err.resource?.metadata?.generation;
      if (failedGen !== undefined && failedGen !== queue.activeGeneration) {
        // Ignore errors raised by resources that were already skipped or stopped.
        return;
      }
      const failedTrack = queue.currentSong;
      this.cleanupProcesses(queue);
      queue.playing = false;
      queue.paused = false;
      queue.resource = null;
      queue.activeGeneration = -1;

      if (failedTrack) {
        this.sendToTextChannel(queue, {
          embeds: [
            warningEmbed(
              'Playback Error',
              `Skipped **${truncate(failedTrack.title, 150)}** due to an audio stream error.`
            ),
          ],
        });
      }

      this.playNext(queue).catch((nextErr) => {
        logger.error(`Error recovering playback in guild ${guild.id}: ${nextErr.message}`);
      });
    });

    queue.activeGeneration = -1;

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
    } catch (err) {
      try {
        connection.destroy();
      } catch {
        // Ignore cleanup failure.
      }
      throw err;
    }

    connection.subscribe(player);
    this.queues.set(guild.id, queue);
    return queue;
  }

  /**
   * Appends tracks to a guild queue (enforcing maxQueueSize) and starts playback if idle.
   */
  async enqueue(queue, tracks, { announceInitial = true } = {}) {
    this.clearInactivityTimer(queue);

    const maxSize = config.music.maxQueueSize || 200;
    const activeOffset = queue.currentSong ? 1 : 0;
    const availableSlots = Math.max(0, maxSize - (queue.songs.length + activeOffset));
    const toAdd = tracks.slice(0, availableSlots);
    const droppedCount = tracks.length - toAdd.length;

    if (toAdd.length === 0) {
      return { addedCount: 0, droppedCount, startedImmediately: false };
    }

    queue.songs.push(...toAdd);

    let startedImmediately = false;
    if (!queue.currentSong && !queue.playing) {
      startedImmediately = true;
      await this.playNext(queue, { announce: announceInitial });
    }

    return {
      addedCount: toAdd.length,
      droppedCount,
      startedImmediately,
    };
  }

  /**
   * Starts playing the next song in queue, or begins the inactivity timer when empty.
   */
  async playNext(queue, { announce = true } = {}) {
    if (queue.destroyed) return;

    this.cleanupProcesses(queue);
    queue.playbackGeneration += 1;
    const generation = queue.playbackGeneration;

    const nextTrack = queue.songs.shift();
    if (!nextTrack) {
      queue.currentSong = null;
      queue.playing = false;
      queue.paused = false;
      queue.resource = null;
      queue.activeGeneration = -1;
      this.startInactivityTimer(queue);
      return;
    }

    this.clearInactivityTimer(queue);
    queue.currentSong = nextTrack;
    queue.playing = true;
    queue.paused = false;
    queue.activeGeneration = generation;

    // Build yt-dlp -> ffmpeg -> raw PCM pipeline for reliable playback and inline volume control.
    const ytdlpArgs = [
      ...this.getCommonYtdlpArgs(),
      '--quiet',
      '--no-playlist',
      '-f',
      'bestaudio/best',
      '-o',
      '-',
      '--',
      nextTrack.url,
    ];

    const ffmpegArgs = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      'pipe:0',
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      'pipe:1',
    ];

    const ytdlpProc = spawn(this.ytdlp.binaryPath, ytdlpArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const ffmpegProc = spawn(this.ffmpegPath, ffmpegArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    queue.processes = { ytdlp: ytdlpProc, ffmpeg: ffmpegProc };

    let ytdlpStderr = '';
    ytdlpProc.stderr.on('data', (chunk) => {
      if (ytdlpStderr.length < MAX_STDERR_CAPTURE) {
        ytdlpStderr += chunk.toString('utf8');
      }
    });

    let ffmpegStderr = '';
    ffmpegProc.stderr.on('data', (chunk) => {
      if (ffmpegStderr.length < MAX_STDERR_CAPTURE) {
        ffmpegStderr += chunk.toString('utf8');
      }
    });

    // Silence expected EPIPE errors when skipping or stopping kills ffmpeg early.
    ffmpegProc.stdin.on('error', () => {});
    ytdlpProc.stdout.on('error', () => {});
    ffmpegProc.stdout.on('error', () => {});

    ytdlpProc.stdout.pipe(ffmpegProc.stdin);

    ytdlpProc.on('error', (err) => {
      logger.error(`Failed to spawn yt-dlp for guild ${queue.guildId}: ${err.message}`);
    });
    ffmpegProc.on('error', (err) => {
      logger.error(`Failed to spawn ffmpeg for guild ${queue.guildId}: ${err.message}`);
    });

    ytdlpProc.on('close', (code) => {
      // Only treat non-zero exits as errors if this track is still the active generation.
      if (queue.destroyed || queue.activeGeneration !== generation) return;
      if (code && code !== 0 && ytdlpStderr.trim()) {
        logger.warn(`yt-dlp exited with code ${code} in guild ${queue.guildId}: ${ytdlpStderr.trim()}`);
        this.sendToTextChannel(queue, {
          embeds: [
            warningEmbed(
              'Stream Error',
              `Could not stream **${truncate(nextTrack.title, 140)}**: ${truncate(ytdlpStderr.trim(), 220)}`
            ),
          ],
        });
      }
    });

    ffmpegProc.on('close', (code) => {
      if (queue.destroyed || queue.activeGeneration !== generation) return;
      if (code && code !== 0 && ffmpegStderr.trim()) {
        logger.warn(`ffmpeg exited with code ${code} in guild ${queue.guildId}: ${ffmpegStderr.trim()}`);
      }
    });

    const resource = createAudioResource(ffmpegProc.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true,
      metadata: { track: nextTrack, generation },
    });

    this.applyVolume(resource, queue.volume);
    queue.resource = resource;
    queue.player.play(resource);

    if (announce) {
      const nowPlayingEmbed = musicEmbed(
        '🎵 Now Playing',
        `**[${truncate(nextTrack.title, 180)}](${nextTrack.url})**`
      ).addFields(
        { name: 'Duration', value: formatDuration(nextTrack.duration), inline: true },
        { name: 'Requested By', value: `<@${nextTrack.requestedBy.id}>`, inline: true },
        { name: 'Volume', value: `${queue.volume}%`, inline: true }
      );

      if (nextTrack.thumbnail) {
        nowPlayingEmbed.setThumbnail(nextTrack.thumbnail);
      }

      await this.sendToTextChannel(queue, { embeds: [nowPlayingEmbed] });
    }
  }

  applyVolume(resource, level) {
    if (!resource?.volume) return;
    if (level <= 0) {
      resource.volume.setVolume(0);
    } else {
      resource.volume.setVolumeLogarithmic(level / 100);
    }
  }

  pause(guildId) {
    const queue = this.queues.get(guildId);
    if (!queue || !queue.currentSong || queue.paused) return false;
    const ok = queue.player.pause(true);
    if (ok) queue.paused = true;
    return ok;
  }

  resume(guildId) {
    const queue = this.queues.get(guildId);
    if (!queue || !queue.currentSong || !queue.paused) return false;
    const ok = queue.player.unpause();
    if (ok) queue.paused = false;
    return ok;
  }

  /**
   * Skips the active track and immediately starts the next one (or idles if empty).
   */
  async skip(guildId) {
    const queue = this.queues.get(guildId);
    if (!queue || !queue.currentSong) return null;

    const skipped = queue.currentSong;
    const nextTrack = queue.songs[0] || null;

    // Bump activeGeneration to -1 before stopping so the Idle handler does not double-advance.
    queue.activeGeneration = -1;
    this.cleanupProcesses(queue);
    queue.player.stop(true);

    await this.playNext(queue);
    return { skipped, nextTrack };
  }

  /**
   * Stops playback, clears the queue, and disconnects cleanly.
   */
  stop(guildId) {
    const queue = this.queues.get(guildId);
    if (!queue) return false;
    this.destroyQueue(guildId);
    return true;
  }

  setVolume(guildId, level) {
    const queue = this.queues.get(guildId);
    if (!queue) return null;
    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    queue.volume = clamped;
    this.applyVolume(queue.resource, clamped);
    return clamped;
  }

  getElapsedSeconds(queue) {
    return Math.floor((queue?.resource?.playbackDuration || 0) / 1000);
  }

  cleanupProcesses(queue) {
    if (!queue?.processes) return;
    killProcessTree(queue.processes.ytdlp);
    killProcessTree(queue.processes.ffmpeg);
    queue.processes = { ytdlp: null, ffmpeg: null };
  }

  clearInactivityTimer(queue) {
    if (queue?.inactivityTimer) {
      clearTimeout(queue.inactivityTimer);
      queue.inactivityTimer = null;
    }
  }

  clearEmptyChannelTimer(queue) {
    if (queue?.emptyChannelTimer) {
      clearTimeout(queue.emptyChannelTimer);
      queue.emptyChannelTimer = null;
    }
  }

  startInactivityTimer(queue) {
    this.clearInactivityTimer(queue);
    const delayMs = config.music.inactivityTimeoutMs ?? 300_000;
    const minutes = Math.max(1, Math.round(delayMs / 60_000));

    this.sendToTextChannel(queue, {
      embeds: [
        infoEmbed(
          'Queue Finished',
          `No more songs in queue. I will leave <#${queue.voiceChannelId}> in **${minutes} minute(s)** if nothing else is played.`
        ),
      ],
    });

    queue.inactivityTimer = setTimeout(() => {
      if (queue.destroyed || queue.currentSong || queue.songs.length > 0) return;
      this.sendToTextChannel(queue, {
        embeds: [
          infoEmbed('Disconnected', `Left <#${queue.voiceChannelId}> due to inactivity.`),
        ],
      });
      this.destroyQueue(queue.guildId);
    }, delayMs);
    queue.inactivityTimer.unref?.();
  }

  /**
   * Handles bot disconnects, channel moves, and auto-disconnect when everyone leaves the VC.
   */
  async handleVoiceStateUpdate(oldState, newState) {
    const guildId = newState.guild?.id || oldState.guild?.id;
    const queue = this.queues.get(guildId);
    if (!queue || queue.destroyed) return;

    const botId = newState.client.user.id;

    // If Olivia herself was disconnected or moved channels.
    if (newState.id === botId || oldState.id === botId) {
      if (!newState.channelId) {
        this.destroyQueue(guildId);
        return;
      }
      if (newState.channelId !== queue.voiceChannelId) {
        queue.voiceChannelId = newState.channelId;
      }
    }

    // Re-evaluate whether any non-bot listeners remain in Olivia's current voice channel.
    const voiceChannel = queue.guild.channels.cache.get(queue.voiceChannelId);
    if (!voiceChannel) return;

    const humanCount = voiceChannel.members.filter((member) => !member.user.bot).size;
    if (humanCount === 0) {
      if (!queue.emptyChannelTimer) {
        const delayMs = config.music.emptyChannelTimeoutMs ?? 60_000;
        queue.emptyChannelTimer = setTimeout(() => {
          if (queue.destroyed) return;
          const channel = queue.guild.channels.cache.get(queue.voiceChannelId);
          const stillEmpty = !channel || channel.members.filter((m) => !m.user.bot).size === 0;
          if (stillEmpty) {
            this.sendToTextChannel(queue, {
              embeds: [
                infoEmbed('Left Empty Voice Channel', 'Everyone left the voice channel, so I cleared the queue and disconnected.'),
              ],
            });
            this.destroyQueue(guildId);
          }
        }, delayMs);
        queue.emptyChannelTimer.unref?.();
      }
    } else {
      this.clearEmptyChannelTimer(queue);
    }
  }

  destroyQueue(guildId, { skipConnectionDestroy = false } = {}) {
    const queue = this.queues.get(guildId);
    if (!queue) return;

    queue.destroyed = true;
    queue.playbackGeneration += 1;
    queue.activeGeneration = -1;
    queue.songs = [];
    queue.currentSong = null;
    queue.playing = false;
    queue.paused = false;
    queue.resource = null;

    this.clearInactivityTimer(queue);
    this.clearEmptyChannelTimer(queue);
    this.cleanupProcesses(queue);

    try {
      queue.player.stop(true);
    } catch {
      // Player may already be idle.
    }

    if (!skipConnectionDestroy && queue.connection) {
      try {
        queue.connection.destroy();
      } catch {
        // Connection may already be destroyed.
      }
    }

    this.queues.delete(guildId);
  }

  destroyAll() {
    for (const guildId of [...this.queues.keys()]) {
      this.destroyQueue(guildId);
    }
  }

  async sendToTextChannel(queue, payload) {
    try {
      const channel = queue.textChannel;
      if (!channel || !channel.isTextBased()) return;
      const botMember = queue.guild.members.me;
      const perms = botMember ? channel.permissionsFor(botMember) : null;
      if (
        !perms ||
        !perms.has(PermissionFlagsBits.ViewChannel) ||
        !perms.has(PermissionFlagsBits.SendMessages) ||
        !perms.has(PermissionFlagsBits.EmbedLinks)
      ) {
        return;
      }
      await channel.send(payload);
    } catch (err) {
      logger.warn(`Failed to send music status message in guild ${queue.guildId}: ${err.message}`);
    }
  }
}

module.exports = { MusicManager };
