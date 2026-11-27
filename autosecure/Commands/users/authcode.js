const generateotp = require("../../utils/secure/codefromsecret");
const generate = require("../../utils/generate");
const { queryParams } = require("../../../db/database");
const { createOwnedAction } = require("../../utils/security/authz");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");

module.exports = {
    name: "authcode",
    description: "Generate an OTP with a 2FA Secret Key.",
    userOnly: true,
    options: [
        {
            name: "secret",
            description: "Secret Key.",
            type: 3,
            required: true
        }
    ],
    callback: async (client, interaction) => {
        const secretKey = interaction.options.getString("secret");
        try {
            const data = await generateotp(secretKey);
            const code = data && data.otp ? data.otp : null;
            if (!code) {
                return interaction.reply({
                    content: "Invalid secret key. Please provide a valid 2FA secret key.",
                    ephemeral: true
                });
            }

            const actionId = generate(32);
            await createOwnedAction(queryParams, {
                id: actionId,
                action: `tfa|${secretKey}`,
                ownerId: interaction.user.id,
                ttlMs: 60 * 60 * 1000
            });

            const relativeTime = `<t:${data.nextResetEpoch}:R>`;
            const embed = new EmbedBuilder()
                .setTitle("Authenticator Code")
                .setDescription(`\`\`\`\n${code}\n\`\`\`\nExpires: ${relativeTime}`)
                .setColor("#808080");

            const buttonsRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`tfa|${actionId}`)
                    .setLabel("Refresh Code")
                    .setStyle(ButtonStyle.Primary),
                new ButtonBuilder()
                    .setCustomId(`copycode|${code}`)
                    .setLabel("Copy Code")
                    .setEmoji("📋")
                    .setStyle(ButtonStyle.Secondary)
            );

            return interaction.reply({
                embeds: [embed],
                components: [buttonsRow],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error generating OTP:", error);
            return interaction.reply({
                content: "An error occurred while generating the authentication code. Please check your secret key and try again.",
                ephemeral: true
            });
        }
    }
};
