const { EmbedBuilder } = require("discord.js");
const { removeTfa } = require("../../utils/secure/removeTfaHelper");

module.exports = {
    name: "removetfamodal",
    userOnly: true,
    callback: async (client, interaction) => {
        const msauth = interaction.fields.getTextInputValue("msauth")?.trim() || "";
        const email = interaction.fields.getTextInputValue("email")?.trim() || "";
        const password = interaction.fields.getTextInputValue("password")?.trim() || "";
        const secretKey = interaction.fields.getTextInputValue("secret")?.trim() || "";

        if (!msauth && (!email || !password)) {
            return interaction.reply({
                content: "❌ Please provide either an **MSAUTH Cookie** OR both **Email** and **Password**.",
                ephemeral: true
            });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const result = await removeTfa({ msauth, email, password, secretKey });

            if (!result.success) {
                return interaction.editReply({
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xff4757)
                            .setTitle("❌ Failed to Remove 2FA")
                            .setDescription(result.error || "Unknown error.")
                    ]
                });
            }

            return interaction.editReply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x2ed573)
                        .setTitle(result.alreadyDisabled ? "ℹ️ 2FA Already Disabled" : "✅ 2FA Removed Successfully")
                        .setDescription(
                            result.alreadyDisabled
                                ? "Two-Step Verification is already turned off on this account."
                                : "Two-Step Verification (2FA) has been disabled on this Microsoft account."
                        )
                ]
            });
        } catch (err) {
            console.error("[REMOVE_TFA_MODAL] Error:", err.message);
            return interaction.editReply({
                content: "❌ An unexpected error occurred while removing 2FA."
            }).catch(() => {});
        }
    }
};
