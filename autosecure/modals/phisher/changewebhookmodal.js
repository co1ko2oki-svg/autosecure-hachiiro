const { isvalidwebhook } = require("../../../autosecure/utils/process/helpers");
const { isValidDiscordWebhookUrl } = require("../../../autosecure/utils/security/urlGuard");
const editphishermsg = require("../../../autosecure/utils/responses/editphishermsg");
const { queryParams } = require("../../../db/database");

module.exports = {
  name: "changewebhookmodal",
  editphisher: true,
  callback: async (client, interaction) => {
    try {
      const [t, botnumber, ownerid] = interaction.customId.split("|");

      // Security: Verify the user making the change is the owner or has permission
      if (interaction.user.id !== ownerid) {
        const isOwner = require("../../../db/isOwner");
        const isSystemOwner = await isOwner(interaction.user.id);
        if (!isSystemOwner) {
          return interaction.reply({
            content: "❌ You are not authorized to change this webhook.",
            ephemeral: true
          });
        }
      }

             await interaction.deferUpdate();

            let webhook = interaction.components[0].components[0].value.trim();

      if (!webhook || webhook.length === 0) {
        await queryParams(
          `UPDATE autosecure SET webhook = NULL WHERE user_id = ? AND botnumber = ?`,
          [ownerid, botnumber]
        );
        const settingsResponse = await editphishermsg(botnumber, ownerid, interaction.user.id);
        settingsResponse.content = `✅ Removed your webhook!`;
        return interaction.editReply(settingsResponse);
      }

if (!isValidDiscordWebhookUrl(webhook) || !(await isvalidwebhook(webhook))) {
  await interaction.editReply({
    content: `❌ Invalid URL! Please enter a valid Discord webhook URL.`,
    ephemeral: true
  });
  return;
}


      await queryParams(
        `UPDATE autosecure SET webhook = ? WHERE user_id = ? AND botnumber = ?`,
        [webhook, ownerid, botnumber]
      );

      const settingsResponse = await editphishermsg(botnumber, ownerid, interaction.user.id);
      settingsResponse.content = `✅ Set your webhook.`;
      return interaction.editReply(settingsResponse);

    } catch (error) {
      console.error("Error in changewebhookmodal:", error);
      const errPayload = { content: `❌ An unexpected error occurred.`, ephemeral: true };
      if (interaction.deferred || interaction.replied) {
        return interaction.editReply(errPayload).catch(() => {});
      }
      return interaction.reply(errPayload).catch(() => {});
    }
  }
};
