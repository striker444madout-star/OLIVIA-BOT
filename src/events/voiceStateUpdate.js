'use strict';

const { Events } = require('discord.js');

module.exports = {
  name: Events.VoiceStateUpdate,
  async execute(oldState, newState) {
    const music = newState.client.music || oldState.client.music;
    if (music && typeof music.handleVoiceStateUpdate === 'function') {
      await music.handleVoiceStateUpdate(oldState, newState);
    }
  },
};
