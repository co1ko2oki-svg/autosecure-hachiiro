const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const ssidcheckermsg = require('../../utils/minecraft/ssidcheckermsg');
const generate = require('../../utils/generate');
const { queryParams } = require('../../../db/database');
const { createOwnedAction } = require('../../utils/security/authz');

module.exports = {
  name: "minecraftssid",
  userOnly: true,
  callback: async (client, interaction) => {
    if (!interaction.__ownedActionVerified) {
      return interaction.reply({ content: "Unauthorized SSID action.", ephemeral: true });
    }

    const ssid = (interaction.customId || "").split("|")[1];
    if (!ssid) {
      return interaction.reply({ content: "Invalid SSID payload.", ephemeral: true });
    }

    const ownerId = interaction.__actionOwnerId || interaction.user.id;
    const rId = generate(32);
    await createOwnedAction(client.queryParams || queryParams, {
      id: rId,
      action: `phonessid|${ssid}`,
      ownerId
    });

    await interaction.deferReply({ ephemeral: true });

    try {
      const response = await ssidcheckermsg(ssid);
      const button = new ButtonBuilder()
        .setCustomId(`action|${rId}`)
        .setLabel("Copy SSID")
        .setStyle(ButtonStyle.Primary);

      const row = new ActionRowBuilder().addComponents(button);
      const replyOptions = typeof response === "object" ? response : { content: response };
      replyOptions.components = [row];

      await interaction.editReply(replyOptions);
    } catch (error) {
      console.error(error);
      await interaction.editReply({ content: "Error checking SSID.", ephemeral: true });
    }
  }
};
