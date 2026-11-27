const bancheckmsg = require('../../utils/bancheckappeal/bancheckmsg');
const { queryParams } = require('../../../db/database');
const { assertActionOwner } = require('../../utils/security/authz');

module.exports = {
  name: "checkbanmc",
  userOnly: true,
  callback: async (client, interaction) => {
    try {
      const [, actionId, server = 'both'] = (interaction.customId || "").split("|");
      let ssid = null;
      let ownerId = interaction.user.id;

      if (interaction.__ownedActionVerified && actionId) {
        ssid = actionId;
        ownerId = interaction.__actionOwnerId || interaction.user.id;
      } else {
        const auth = await assertActionOwner(client, interaction, actionId, {
          expectedType: "checkbanmc",
          dbExec: queryParams
        });
        if (!auth.ok) {
          return interaction.reply({
            content: auth.code === "EXPIRED"
              ? "This checkban action has expired."
              : "You do not have permission to use this checkban action.",
            ephemeral: true
          });
        }
        ssid = auth.parts[1];
        ownerId = auth.ownerId || interaction.user.id;
      }

      const isBanMsg = interaction.message?.embeds?.some(e => /ban/i.test(e.title || ''));
      if (isBanMsg) {
        await interaction.deferUpdate().catch(() => {});
      } else if (!interaction.deferred && !interaction.replied) {
        await interaction.deferReply({ ephemeral: true }).catch(() => {});
      }

      const result = await bancheckmsg(ssid, server, ownerId, { forceRefresh: isBanMsg });
      await interaction.editReply(result).catch(() => {});
    } catch (err) {
      console.error("[CHECKBANMC] Error:", err.message);
    }
  }
};
