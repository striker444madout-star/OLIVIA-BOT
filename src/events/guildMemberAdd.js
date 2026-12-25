'use strict';

const { Events, PermissionFlagsBits } = require('discord.js');
const { baseEmbed } = require('../utils/embeds');
const { sendLogEmbed, logger } = require('../utils/logger');
const config = require('../../config.json');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    const { guild, user } = member;
    const createdUnix = Math.floor(user.createdTimestamp / 1000);
    const joinedUnix = Math.floor((member.joinedTimestamp || Date.now()) / 1000);

    // Optional welcome message when WELCOME_CHANNEL_ID is configured.
    const welcomeChannelId = process.env.WELCOME_CHANNEL_ID;
    if (welcomeChannelId) {
      try {
        const channel =
          guild.channels.cache.get(welcomeChannelId) ||
          (await guild.channels.fetch(welcomeChannelId).catch(() => null));

        const botMember = guild.members.me;
        const perms = channel && botMember ? channel.permissionsFor(botMember) : null;
        if (
          channel &&
          channel.isTextBased() &&
          perms?.has(PermissionFlagsBits.ViewChannel) &&
          perms?.has(PermissionFlagsBits.SendMessages) &&
          perms?.has(PermissionFlagsBits.EmbedLinks)
        ) {
          const welcomeEmbed = baseEmbed(config.colors.primary)
            .setTitle(`👋 Welcome to ${guild.name}!`)
            .setDescription(`Hey ${member}, welcome aboard! Feel free to check the rules and use \`/play\` when you're in a voice channel.`)
            .setThumbnail(user.displayAvatarURL({ size: 256 }))
            .addFields({ name: 'Member Count', value: `#${guild.memberCount}`, inline: true });

          await channel.send({ content: `${member}`, embeds: [welcomeEmbed] });
        }
      } catch (err) {
        logger.warn(`Failed to send welcome message in guild ${guild.id}: ${err.message}`);
      }
    }

    // Optional join log sent to MOD_LOG_CHANNEL_ID.
    if (config.moderation.logMemberJoins) {
      const joinEmbed = baseEmbed(config.colors.info)
        .setTitle('📥 Member Joined')
        .setThumbnail(user.displayAvatarURL({ size: 128 }))
        .addFields(
          { name: 'User', value: `${user.tag}\n(\`${user.id}\`)`, inline: true },
          { name: 'Account Created', value: `<t:${createdUnix}:F> (<t:${createdUnix}:R>)`, inline: true },
          { name: 'Joined At', value: `<t:${joinedUnix}:F>`, inline: true },
          { name: 'Server Members', value: `${guild.memberCount}`, inline: true }
        );

      await sendLogEmbed(guild, joinEmbed);
    }
  },
};
