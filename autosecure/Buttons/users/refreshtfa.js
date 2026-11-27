const generateotp = require("../../utils/secure/codefromsecret");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { queryParams } = require("../../../db/database");
const { isAccountAuthorized, assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "tfa",
    userOnly: true,
    callback: async (client, interaction) => {
        const parts = (interaction.customId || "").split("|");
        const dbExec = client.queryParams || queryParams;
        let secretKey;

        if (parts.length === 3) {
            const [, , uid] = parts;
            const hasAccess = await isAccountAuthorized(client, interaction.user.id, uid);
            if (!hasAccess) {
                return interaction.reply({
                    content: "You do not have permission to refresh 2FA codes for this account.",
                    ephemeral: true
                });
            }

            const accountRows = await dbExec("SELECT secretkey FROM accounts WHERE uid = ?", [uid]);
            if (!accountRows || accountRows.length === 0) {
                return interaction.reply({
                    content: "Account not found.",
                    ephemeral: true
                });
            }
            secretKey = accountRows[0].secretkey;
        } else if (parts.length === 2) {
            const auth = await assertActionOwner(client, interaction, parts[1], {
                expectedType: ["tfa", "auth"],
                dbExec
            });
            if (!auth.ok) {
                return interaction.reply({
                    content: "You do not have permission to refresh 2FA codes for this account.",
                    ephemeral: true
                });
            }
            secretKey = auth.parts[1];
        } else {
            return interaction.reply({
                content: "Invalid authentication action.",
                ephemeral: true
            });
        }

        if (!secretKey) {
            return interaction.reply({
                content: "Failed to retrieve the secret key. Please generate a new code.",
                ephemeral: true
            });
        }

        try {
            const data = await generateotp(secretKey);
            const code = data && data.otp ? data.otp : null;
            if (!code) {
                return interaction.reply({
                    content: "Failed to generate a new OTP. Please check your secret key.",
                    ephemeral: true
                });
            }

            const relativeTime = `<t:${data.nextResetEpoch}:R>`;
            const updatedEmbed = new EmbedBuilder()
                .setTitle("Authenticator Code")
                .setDescription(`\`\`\`\n${code}\n\`\`\`\nExpires: ${relativeTime}`)
                .setColor("#808080");

            const buttonsRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(interaction.customId)
                    .setLabel("Refresh Code")
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId(`copycode|${code}`)
                    .setLabel("Copy Code")
                    .setEmoji("📋")
                    .setStyle(ButtonStyle.Secondary)
            );

            await interaction.update({
                embeds: [updatedEmbed],
                components: [buttonsRow]
            });
        } catch (error) {
            console.error("Error refreshing OTP:", error);
            return interaction.reply({
                content: "An error occurred while refreshing the authentication code. Please try again later.",
                ephemeral: true
            });
        }
    }
};
