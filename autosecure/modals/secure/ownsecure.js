const { ButtonBuilder, ButtonStyle, ActionRowBuilder, EmbedBuilder } = require('discord.js');
const recoveryCodeSecure = require("../../utils/secure/recoveryCodeSecure.js");
const { domains } = require("../../../config.json");
const generate = require("../../utils/generate.js");
const { queryParams } = require("../../../db/database.js");
const validEmail = require("../../utils/emails/validEmail.js");
const { getRotatedDomain, getRotateDomainLabel } = require("../../utils/emails/mailApiClient.js");
const { createOwnedAction } = require("../../utils/security/authz.js");
const autonotifier = require("../../utils/secure/recode/autonotifier.js");

module.exports = {
    name: "ownsecure",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            await interaction.deferReply({ ephemeral: true });

            let settings = await queryParams(
                `SELECT * FROM secureconfig WHERE user_id=?`,
                [interaction.user.id]
            );

            const defaultRotate = getRotateDomainLabel();
            if (settings.length === 0) {
                console.log(`[OWN_SECURE] No settings found for user: ${interaction.user.id}. Auto-creating default settings...`);
                await queryParams(`INSERT INTO secureconfig (user_id, domain) VALUES (?, ?)`, [interaction.user.id, defaultRotate]);
                settings = await queryParams(`SELECT * FROM secureconfig WHERE user_id=?`, [interaction.user.id]);
            }
            if (!settings || settings.length === 0) {
                settings = [{
                    user_id: interaction.user.id,
                    auto_secure: 1,
                    change_ign: 0,
                    multiplayer: 1,
                    secureifnomc: 1,
                    checkban: 1,
                    domain: defaultRotate
                }];
            }
            if (settings[0]?.domain && (settings[0].domain.includes('thapcamstore') || settings[0].domain.trim() === '' || (settings[0].domain.includes('Rotate') && settings[0].domain !== defaultRotate))) {
                queryParams(`UPDATE secureconfig SET domain = ? WHERE user_id = ?`, [defaultRotate, interaction.user.id]).catch(() => {});
                settings[0].domain = defaultRotate;
            }
            settings = settings[0];

            const email = interaction.components[0].components[0].value.trim();
            const recoveryCode = interaction.components[1].components[0].value.trim();
            const secEmailInput = interaction.components[2]?.components?.[0]?.value?.trim();

            const rawPrefix = require("../../../config.json").prefix || "vinGr0up";
            const prefix = String(rawPrefix).toLowerCase();

            let chosenDomain = null;
            if (settings?.domain && !settings.domain.includes('rotate') && !settings.domain.includes('thapcamstore') && domains.includes(settings.domain)) {
                chosenDomain = settings.domain.toLowerCase();
            } else {
                chosenDomain = await getRotatedDomain();
            }

            const secEmail = secEmailInput && validEmail(secEmailInput)
                ? secEmailInput.toLowerCase()
                : `${prefix}${generate(10).toLowerCase()}@${chosenDomain}`;

            const password = interaction.components[3]?.components?.[0]?.value?.trim() || generate(16);

            const initialEmbed = new EmbedBuilder()
                .setTitle("🔒 Securing to Your Custom Email...")
                .setDescription(`**Target:** \`${email}\`\n**New Sec Email:** \`${secEmail}\`\n\n⚙️ Attaching security info via recovery code...`)
                .setColor(0x5865F2);

            await interaction.editReply({ embeds: [initialEmbed] });

            const data = await recoveryCodeSecure(email, recoveryCode, secEmail, password);

            if (data === null) {
                return interaction.editReply({ content: `Invalid email address!`, embeds: [], ephemeral: true });
            }
            if (data === 'tfa') {
                return interaction.editReply({ content: `Cannot secure when 2FA is enabled!`, embeds: [], ephemeral: true });
            }
            if (data === 'invalid') {
                return interaction.editReply({ content: `Invalid Recovery Code!`, embeds: [], ephemeral: true });
            }
            if (data === 'same') {
                return interaction.editReply({ content: `Cannot secure with old security email and/or password!`, embeds: [], ephemeral: true });
            }

            if (data?.email2 && data?.recoveryCode && data?.secEmail && data?.password) {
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
                                .setStyle(ButtonStyle.Secondary)
                        )
                    ],
                    ephemeral: true
                };

                await interaction.user.send(msg).catch(() => {});
                return interaction.editReply(msg);
            }

            return interaction.editReply({
                content: `Failed to secure due to invalid data format. Please report this to an admin!`,
                embeds: [],
                ephemeral: true
            });

        } catch (error) {
            console.error(`Error in ownsecure callback: ${error}`);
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
