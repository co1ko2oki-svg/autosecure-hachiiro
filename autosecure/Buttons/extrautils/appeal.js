const { EmbedBuilder } = require('discord.js');
const appealmsg2 = require('../../utils/bancheckappeal/appealmsg2');
const { queryParams } = require('../../../db/database');
const { assertActionOwner } = require('../../utils/security/authz');

module.exports = {
    name: "appeal",
    userOnly: true,
    callback: async (client, interaction) => {
        const [, actionId] = (interaction.customId || "").split("|");

        let ssid = null;
        if (interaction.__ownedActionVerified && actionId) {
            ssid = actionId;
        } else {
            const auth = await assertActionOwner(client, interaction, actionId, {
                expectedType: "appeal",
                dbExec: queryParams
            });
            if (!auth.ok) {
                return interaction.reply({
                    content: auth.code === "EXPIRED"
                        ? "This appeal action has expired."
                        : "You do not have permission to use this appeal button.",
                    ephemeral: true
                });
            }
            ssid = auth.parts[1];
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const msg = await appealmsg2(interaction.user.id, ssid);
            await interaction.editReply(msg);
        } catch (err) {
            console.error(err);
            await interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setTitle("Error. Report this as ID: appeal1")
                        .setColor("Red")
                ]
            });
        }
    }
};
