const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "copyText",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const [, copyTextId] = (interaction.customId || "").split("|");
            const auth = await assertActionOwner(client, interaction, copyTextId, {
                expectedType: "copyText",
                requiredChildCols: ["viewaccounts", "claiming", "admin"]
            });

            if (!auth.ok) {
                return interaction.reply({
                    content: auth.reason,
                    ephemeral: true
                });
            }

            const parts = auth.parts;
            let newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note;
            if (parts.length >= 10) {
                [, , newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note] = parts;
            } else {
                [, newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note] = parts;
            }

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`downloadacc|${copyTextId}`)
                    .setLabel("Download Account")
                    .setStyle(ButtonStyle.Secondary)
            );

            return interaction.reply({
                content: `Username: ${newName}\nOwns MC: ${mc}\nCapes: ${capes}\nRecovery Code: ${recoveryCode}\nPrimary Email: ${email}\nSecurity Email: ${secEmail}\nSecret Key: ${secretkey}\nPassword: ${password}\nnote : ${note || "clean"}`,
                components: [row],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error processing copy text:", error);
            return interaction.reply({
                content: "An error occurred while retrieving the action details.",
                ephemeral: true
            });
        }
    }
};
