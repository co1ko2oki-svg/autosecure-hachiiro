const { queryParams } = require("../../../db/database");
const { assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "phonessid",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            await interaction.deferReply({ ephemeral: true });

            const [, ssidid] = (interaction.customId || "").split("|");
            const auth = await assertActionOwner(client, interaction, ssidid, {
                expectedType: "phonessid",
                dbExec: queryParams
            });

            if (!auth.ok) {
                const msg = auth.code === "NOT_FOUND"
                    ? "Couldn't find your SSID!"
                    : auth.code === "EXPIRED"
                        ? "This SSID action has expired."
                        : "You do not have permission to view this SSID.";
                return interaction.editReply({ content: msg });
            }

            const ssid = auth.parts[1];
            if (!ssid) {
                return interaction.editReply({ content: "Couldn't find your SSID!" });
            }

            return interaction.editReply({ content: ssid });
        } catch (error) {
            console.error("Error in phonessid command:", error);
            if (interaction.deferred || interaction.replied) {
                return interaction.editReply({ content: "An error occurred while processing your request." });
            }
            return interaction.reply({
                content: "An error occurred while processing your request.",
                ephemeral: true
            });
        }
    }
};
