const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { queryParams } = require("../../../db/database");
const generate = require('../../utils/generate');
const { assertActionOwner, createOwnedAction } = require('../../utils/security/authz');

const decodeJwtPayload = (token) => {
    try {
        const payloadBase64 = token.split('.')[1];
        const payload = Buffer.from(payloadBase64, 'base64').toString('utf-8');
        return JSON.parse(payload);
    } catch {
        return null;
    }
};

module.exports = {
    name: "ssid",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const [, id] = (interaction.customId || "").split("|");
            const auth = await assertActionOwner(client, interaction, id, {
                expectedType: "ssid",
                dbExec: queryParams
            });

            if (!auth.ok) {
                const message = auth.code === "NOT_FOUND"
                    ? "No data found for this SSID."
                    : auth.code === "EXPIRED"
                        ? "This SSID action has expired."
                        : "You do not have permission to view this SSID.";
                return interaction.reply({ content: message, ephemeral: true });
            }

            const ssid = auth.parts[1];
            const xbl = auth.parts[2] || null;

            if (!ssid || ssid === "Couldn't Get!" || ssid === "No Minecraft!") {
                return interaction.reply({ content: "Couldn't get SSID!", ephemeral: true });
            }

            const payload = decodeJwtPayload(ssid);
            if (!payload || !payload.exp) {
                return interaction.reply({ content: "Invalid SSID!", ephemeral: true });
            }

            const expirationTime = new Date(payload.exp * 1000);
            if (Date.now() > expirationTime.getTime()) {
                return interaction.reply({
                    embeds: [{ title: "SSID has been expired!", color: 0x808080 }],
                    ephemeral: true
                });
            }

            const ownerId = auth.ownerId || interaction.user.id;
            const formattedExpTime = `<t:${Math.floor(expirationTime.getTime() / 1000)}:R>`;
            const rId = generate(32);
            await createOwnedAction(queryParams, {
                id: rId,
                action: `phonessid|${ssid}`,
                ownerId,
                ttlMs: Math.max(60 * 1000, expirationTime.getTime() - Date.now())
            });

            const phoneButton = new ButtonBuilder()
                .setCustomId(`phonessid|${rId}`)
                .setLabel("Phone")
                .setStyle(ButtonStyle.Secondary);

            const row = new ActionRowBuilder().addComponents(phoneButton);
            const hide = true;
            if (xbl && !hide) {
                const xblId = generate(32);
                await createOwnedAction(queryParams, {
                    id: xblId,
                    action: `refreshssid|${xbl}`,
                    ownerId
                });

                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`action|${xblId}`)
                        .setLabel("Refresh SSID")
                        .setStyle(ButtonStyle.Secondary)
                );
            }

            return interaction.reply({
                embeds: [{
                    title: `Expires: ${formattedExpTime}`,
                    description: "```" + ssid + "```",
                    color: 0x808080
                }],
                components: [row],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error in ssid handler:", error);
            return interaction.reply({
                content: "An error occurred while fetching the SSID.",
                ephemeral: true
            });
        }
    }
};
