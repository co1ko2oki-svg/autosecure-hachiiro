const generateotp = require("../../utils/secure/codefromsecret");
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { queryParams } = require("../../../db/database");
const { isAccountAuthorized, assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "auth",
    description: "Button handler for generating 2FA codes",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const parts = (interaction.customId || "").split("|");
            let secretKey;
            let refreshCustomId;
            const dbExec = client.queryParams || queryParams;

            if (parts.length === 3) {
                const [, userId, uid] = parts;
                const hasAccess = await isAccountAuthorized(client, interaction.user.id, uid);
                if (!hasAccess) {
                    return interaction.reply({
                        content: "You do not have permission to view 2FA codes for this account.",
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
                refreshCustomId = `tfa|${userId}|${uid}`;
            } else if (parts.length === 2) {
                const auth = await assertActionOwner(client, interaction, parts[1], {
                    expectedType: "auth",
                    dbExec
                });
                if (!auth.ok) {
                    return interaction.reply({
                        content: "You do not have permission to view 2FA codes for this account.",
                        ephemeral: true
                    });
                }
                secretKey = auth.parts[1];
                refreshCustomId = `tfa|${parts[1]}`;
            } else {
                return interaction.reply({
                    content: "Invalid authentication action.",
                    ephemeral: true
                });
            }

            if (
                !secretKey ||
                secretKey === 'Disabled' ||
                secretKey === 'Option is disabled.' ||
                secretKey === 'Failed to add' ||
                secretKey.replace(/\s/g, '') === 'Optionisdisabled.' ||
                secretKey.replace(/\s/g, '') === 'Failedtoadd' ||
                secretKey.replace(/\s/g, '') === 'Disabled'
            ) {
                return interaction.reply({
                    embeds: [
                        new EmbedBuilder()
                            .setTitle("No secret key available for this account.")
                            .setColor("#87CEEB")
                    ],
                    ephemeral: true
                });
            }

            const data = await generateotp(secretKey);
            const code = data && data.otp ? data.otp : null;

            if (!code) {
                return interaction.reply({
                    content: "Invalid secret key. Please provide a valid 2FA secret key.",
                    ephemeral: true
                });
            }

            const relativeTime = `<t:${data.nextResetEpoch}:R>`;
            const embed = new EmbedBuilder()
                .setTitle("Authenticator Code")
                .setDescription(`\`\`\`\n${code}\n\`\`\`\nExpires: ${relativeTime}`)
                .setColor("#808080");

            const buttonsRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(refreshCustomId)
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
            console.error("Error in auth button:", error);
            return interaction.reply({
                content: "Failed to generate 2FA code. Please try again.",
                ephemeral: true
            });
        }
    }
};
