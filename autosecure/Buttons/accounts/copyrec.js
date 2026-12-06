const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "copyrec",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const [, recsecId] = (interaction.customId || "").split("|");
            const auth = await assertActionOwner(client, interaction, recsecId, {
                expectedType: ["copyrec", "recsecure"],
                requiredChildCols: ["viewaccounts", "claiming", "admin"]
            });

            if (!auth.ok) {
                return interaction.reply({
                    content: auth.reason,
                    ephemeral: true
                });
            }

            const parts = auth.parts;
            let email, secEmail, password, recoveryCode;
            if (parts.length >= 6) {
                [, , email, secEmail, password, recoveryCode] = parts;
            } else {
                [, email, secEmail, password, recoveryCode] = parts;
            }

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`downloadrec|${recsecId}`)
                    .setLabel("Download Account")
                    .setStyle(ButtonStyle.Secondary)
            );

            return interaction.reply({
                content: `Email: ${email}\nSecurity Email: ${secEmail}\nPassword: ${password}\nRecovery Code: ${recoveryCode}`,
                components: [row],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error processing copy rec:", error);
            return interaction.reply({
                content: "An error occurred while retrieving the action details.",
                ephemeral: true
            });
        }
    }
};
