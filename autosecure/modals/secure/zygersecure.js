const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const generateotp = require("../../utils/secure/codefromsecret.js");
const generateuid = require("../../utils/generateuid.js");
const login = require("../../utils/secure/login.js");
const { queryParams } = require("../../../db/database.js");
const mcregex = require("../../utils/utils/mcregex.js");
const { loadUserSecureSettings, secureViaExtractedRecovery } = require("../../utils/secure/otpRecoveryFlow.js");

module.exports = {
    name: "zygersecure",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const dbExec = client.queryParams || queryParams;
            const settings = await loadUserSecureSettings(dbExec, interaction.user.id);

            const email = interaction.components[0]?.components[0]?.value?.trim() || "";
            const password = interaction.components[1]?.components[0]?.value?.trim() || "";
            const secretkey = interaction.components[2]?.components[0]?.value?.trim() || "";
            const mcign = interaction.components[3]?.components[0]?.value ? interaction.components[3].components[0].value.trim() : null;

            if (mcign && !mcregex(mcign)) {
                return interaction.reply({
                    content: "Please enter a valid minecraft username!",
                    ephemeral: true
                });
            }

            await interaction.deferReply({ ephemeral: true });

            console.log('[ZYGER_SECURE] Initiating 2FA login to extract recovery code...');
            const { otp } = await generateotp(secretkey);
            const host = await login({ otp, email, pw: password }, null);

            if (host === "tfa") {
                return interaction.editReply({
                    content: "Invalid details / 2fa is disabled, try recovery securing! Try to manually login and resolve issues."
                });
            }
            if (!host) {
                return interaction.editReply({
                    embeds: [{
                        title: `Failed`,
                        description: `Password or secretkey seems to be wrong!`,
                        color: 0xff0000
                    }]
                });
            }

            const uid = await generateuid();
            const embed = {
                title: 'Logged in via 2FA — extracting recovery code, disabling 2FA & re-securing...',
                color: 0x808080
            };
            const components = [
                new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId(`status|${uid}`)
                        .setLabel('⏳ Status')
                        .setStyle(ButtonStyle.Primary)
                )
            ];

            await interaction.editReply({ embeds: [embed], components });
            await interaction.user.send({ embeds: [embed], components }).catch(() => {});

            await secureViaExtractedRecovery({
                client,
                interaction,
                host,
                email,
                mcign,
                settings,
                uid
            });
        } catch (error) {
            console.error("[ZYGER_SECURE] Execution error:", error);
            await interaction.editReply({
                embeds: [{
                    title: `Error`,
                    description: `An unexpected error occurred while processing your request.`,
                    color: 0xff0000
                }]
            }).catch(() => {});
        }
    }
};
