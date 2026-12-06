const { ButtonBuilder, ButtonStyle, ActionRowBuilder, EmbedBuilder } = require('discord.js');
const recoveryCodeSecure = require("../../utils/secure/recoveryCodeSecure.js");
const { domains } = require("../../../config.json");
const generate = require("../../utils/generate.js");
const generateuid = require("../../utils/generateuid.js");
const { queryParams } = require("../../../db/database.js");
const validEmail = require("../../utils/emails/validEmail.js");
const { getRotatedDomain } = require("../../utils/emails/mailApiClient.js");
const { createOwnedAction } = require("../../utils/security/authz.js");
const autonotifier = require("../../utils/secure/recode/autonotifier.js");
const { updateStatus } = require("../../utils/process/helpers.js");
const { loadUserSecureSettings, sendSecureStatusNotice, persistPartialRecoveryAccount } = require("../../utils/secure/otpRecoveryFlow.js");

module.exports = {
    name: "ownsecure",
    userOnly: true,
    callback: async (client, interaction) => {
        let uid = null;
        try {
            await interaction.deferReply({ ephemeral: true });

            const settings = await loadUserSecureSettings(queryParams, interaction.user.id);

            const email = interaction.components[0].components[0].value.trim();
            const recoveryCode = interaction.components[1].components[0].value.trim();
            const secEmailInput = interaction.components[2]?.components?.[0]?.value?.trim();

            const rawPrefix = require("../../../config.json").prefix || "vinGr0up";
            const prefix = String(rawPrefix).toLowerCase();

            let chosenDomain = null;
            if (settings?.domain && !settings.domain.toLowerCase().includes('rotate') && domains.includes(settings.domain.toLowerCase())) {
                chosenDomain = settings.domain.toLowerCase();
            } else {
                chosenDomain = await getRotatedDomain();
            }

            const secEmail = secEmailInput && validEmail(secEmailInput)
                ? secEmailInput.toLowerCase()
                : `${prefix}${generate(10).toLowerCase()}@${chosenDomain}`;

            const password = interaction.components[3]?.components?.[0]?.value?.trim() || generate(16);

            uid = await generateuid();
            await sendSecureStatusNotice(
                interaction,
                uid,
                "🔒 Securing to Your Custom Email...",
                `**Target:** \`${email}\`\n**New Sec Email:** \`${secEmail}\`\n**UID:** \`${uid}\`\n\n⚙️ Attaching security info via recovery code...`
            );
            await updateStatus(uid, "email", email).catch(() => {});
            await updateStatus(uid, "status", "Re-securing to custom email...").catch(() => {});

            const data = await recoveryCodeSecure(email, recoveryCode, secEmail, password);

            const failOwn = async (reason, replyText) => {
                await updateStatus(uid, "status", `Failed: ${reason}`).catch(() => {});
                return interaction.editReply({ content: replyText, embeds: [], components: [], ephemeral: true });
            };

            if (data === null) return failOwn("Invalid email address", "Invalid email address!");
            if (data === 'tfa') return failOwn("2FA enabled", "Cannot secure when 2FA is enabled!");
            if (data === 'invalid') return failOwn("Invalid Recovery Code", "Invalid Recovery Code!");
            if (data === 'same') return failOwn("Same secemail/password", "Cannot secure with old security email and/or password!");

            if (data?.email2 && data?.recoveryCode && data?.secEmail && data?.password) {
                await persistPartialRecoveryAccount({
                    uid,
                    userId: interaction.user.id,
                    data,
                    reason: "Secured to custom email"
                });
                await updateStatus(uid, "status", "Completed (Own Email)").catch(() => {});
                await autonotifier(settings?.subscribemail ?? 1, interaction.user.id, data.secEmail).catch(() => {});
                const recsecId = generate(32);
                await createOwnedAction(queryParams, {
                    id: `${recsecId}`,
                    action: `recsecure|${interaction.user.id}|${data.email2}|${data.secEmail}|${data.password}|${data.recoveryCode}`,
                    ownerId: interaction.user.id
                });

                const msg = {
                    embeds: [
                        new EmbedBuilder()
                            .setTitle(`✅ Successfully Secured to Your Email!`)
                            .setDescription("Account has been updated with your security email and password:")
                            .addFields(
                                { name: "Email", value: "```\n" + data.email2 + "\n```", inline: true },
                                { name: "Security Email", value: "```\n" + data.secEmail + "\n```", inline: true },
                                { name: "Password", value: "```\n" + data.password + "\n```", inline: false },
                                { name: "Recovery Code", value: "```\n" + data.recoveryCode + "\n```", inline: false }
                            )
                            .setColor(0x2ecc71)
                    ],
                    components: [
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId(`copyrec|${recsecId}`)
                                .setLabel('📋 Copy Text')
                                .setStyle(ButtonStyle.Secondary),
                            new ButtonBuilder()
                                .setCustomId(`status|${uid}`)
                                .setLabel('📊 Status')
                                .setStyle(ButtonStyle.Primary)
                        )
                    ],
                    ephemeral: true
                };

                await interaction.user.send(msg).catch(() => {});
                return interaction.editReply(msg);
            }

            return failOwn("Invalid data format", "Failed to secure due to invalid data format. Please report this to an admin!");

        } catch (error) {
            console.error(`Error in ownsecure callback: ${error}`);
            if (uid) {
                await updateStatus(uid, "status", `Failed: ${error.message || "Unexpected error"}`).catch(() => {});
            }
            if (interaction.deferred || interaction.replied) {
                return interaction.editReply({
                    content: `An unexpected error occurred: ${error.message || error}`,
                    embeds: [],
                    components: [],
                    ephemeral: true
                }).catch(() => {});
            }
        }
    },
};
