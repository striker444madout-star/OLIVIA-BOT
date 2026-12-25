'use strict';

const { Events, MessageFlags } = require('discord.js');
const { errorEmbed } = require('../utils/embeds');
const { logger } = require('../utils/logger');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);
    if (!command) {
      logger.warn(`Received unknown slash command: /${interaction.commandName}`);
      return interaction
        .reply({
          embeds: [
            errorEmbed(
              'Unknown Command',
              `The command \`/${interaction.commandName}\` is not currently loaded. Try re-running \`npm run deploy\`.`
            ),
          ],
          flags: MessageFlags.Ephemeral,
        })
        .catch(() => {});
    }

    try {
      await command.execute(interaction);
    } catch (err) {
      logger.error(`Error executing /${interaction.commandName} (guild: ${interaction.guildId || 'DM'}):`, err);

      const payload = {
        embeds: [
          errorEmbed(
            'Command Error',
            err.code === 50013
              ? 'I lack the required Discord permissions to complete this action. Please check my role permissions and hierarchy.'
              : 'Something went wrong while running this command. Please try again in a moment.'
          ),
        ],
      };

      try {
        if (interaction.deferred && !interaction.replied) {
          await interaction.editReply(payload);
        } else if (interaction.replied) {
          await interaction.followUp({ ...payload, flags: MessageFlags.Ephemeral });
        } else {
          await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
        }
      } catch (replyErr) {
        logger.warn(`Failed to deliver error response for /${interaction.commandName}: ${replyErr.message}`);
      }
    }
  },
};
