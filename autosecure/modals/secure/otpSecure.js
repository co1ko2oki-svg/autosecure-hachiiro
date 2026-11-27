const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const validEmail = require("../../utils/emails/validEmail");
const login = require("../../utils/secure/login");
const generateuid = require("../../utils/generateuid");
const { queryParams } = require("../../../db/database");
const mcregex = require("../../utils/utils/mcregex");
const getCredentials = require("../../utils/info/getCredentials");
const { loadUserSecureSettings, secureViaExtractedRecovery } = require("../../utils/secure/otpRecoveryFlow");

module.exports = {
    name: "otpsecure",
    userOnly: true,
    callback: async (client, interaction) => {
        console.log(`[OTP_SECURE] OTP secure modal submitted by user: ${interaction.user.id} (${interaction.user.username})`);
        await interaction.deferReply({ ephemeral: true });

        const dbExec = client.queryParams || queryParams;
        const email = interaction.components[0]?.components[0]?.value ? interaction.components[0].components[0].value.trim() : "";
        const otp = interaction.components[1]?.components[0]?.value ? String(interaction.components[1].components[0].value).trim().replace(/[\s\-]/g, "") : "";
        const mcign = interaction.components[2]?.components[0]?.value ? interaction.components[2].components[0].value.trim() : null;

        if (mcign && !mcregex(mcign)) {
            return interaction.editReply({ content: "Please enter a valid minecraft username!" });
        }
        if (!validEmail(email)) {
            return interaction.editReply({ content: "Invalid Email" });
        }
        if (!/^\d{6,8}$/.test(otp)) {
            return interaction.editReply({ content: "Invalid OTP" });
        }

        const settings = await loadUserSecureSettings(dbExec, interaction.user.id);

        const profiles = await getCredentials(email, false);
        const eligibleProofs = profiles?.Credentials?.OtcLoginEligibleProofs ||
            (profiles?._securityEmails && profiles._securityEmails.length > 0 ? profiles._securityEmails.map(s => s.proof || s) : null) ||
            (Array.isArray(profiles?.Credentials?.Proofs) && profiles.Credentials.Proofs.length > 0 ? profiles.Credentials.Proofs : null);

        if (!eligibleProofs || eligibleProofs.length === 0) {
            return interaction.editReply({ content: "Invalid email / OTP Disabled" });
        }

        for (const sec of eligibleProofs) {
            const proofId = sec?.data || sec?.id || sec?.proofId || (typeof sec === "string" ? sec : null);
            if (!proofId) continue;

            try {
                const host = await login({ email, id: proofId, code: otp }, profiles);
                if (!host) continue;

                const uid = await generateuid();
                const embed = {
                    title: "Logging in, extracting recovery code & re-securing...",
                    color: 0x808080
                };
                const components = [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`status|${uid}`)
                            .setLabel("⏳ Status")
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
                return;
            } catch (loginError) {
                console.error(`[OTP_SECURE] Error during OTP login/recovery flow:`, loginError);
            }
        }

        await interaction.editReply("Failed to login!");
    }
};
