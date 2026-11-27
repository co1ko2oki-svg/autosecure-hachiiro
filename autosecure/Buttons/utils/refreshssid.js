const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { queryParams } = require("../../../db/database");
const generate = require('../../utils/generate');
const ssid = require('../../utils/minecraft/ssid');
const { assertActionOwner, createOwnedAction } = require('../../utils/security/authz');

function decodeJwtPayload(token) {
    try {
        const payloadBase64 = token.split('.')[1];
        const payload = Buffer.from(payloadBase64, 'base64').toString('utf-8');
        return JSON.parse(payload);
    } catch {
        return null;
    }
}

module.exports = {
    name: "refreshssid",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            let xbl = null;
            let ownerId = interaction.user.id;
            const param = (interaction.customId || "").split("|")[1];

            if (interaction.__ownedActionVerified && param) {
                xbl = param;
                ownerId = interaction.__actionOwnerId || interaction.user.id;
            } else {
                const auth = await assertActionOwner(client, interaction, param, {
                    expectedType: "refreshssid",
                    dbExec: queryParams
                });
                if (!auth.ok) {
                    return interaction.reply({
                        content: "You do not have permission to refresh this SSID.",
                        ephemeral: true
                    });
                }
                xbl = auth.parts[1];
                ownerId = auth.ownerId || interaction.user.id;
            }

            if (!xbl) {
                return interaction.reply({ content: "Invalid refresh request.", ephemeral: true });
            }

            const newssid = await ssid(xbl, true);
            if (!newssid || newssid === "Couldn't Get!" || newssid === "No Minecraft!") {
                return interaction.reply({ content: "Couldn't get SSID!", ephemeral: true });
            }

            if (newssid === 'u should probably chill with the spam') {
                return interaction.reply({
                    content: "Let's keep it civil here and not spam requests :)\n You can try again in like a min.",
                    ephemeral: true
                });
            }

            const payload = decodeJwtPayload(newssid);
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

            const formattedExpTime = `<t:${Math.floor(expirationTime.getTime() / 1000)}:R>`;
            const rId = generate(32);
            await createOwnedAction(queryParams, {
                id: rId,
                action: `phonessid|${newssid}`,
                ownerId,
                ttlMs: Math.max(60 * 1000, expirationTime.getTime() - Date.now())
            });

            const buttonsRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`phonessid|${rId}`)
                    .setLabel("Phone")
                    .setStyle(ButtonStyle.Secondary)
            );

            return interaction.reply({
                embeds: [{
                    title: `Expires: ${formattedExpTime}`,
                    description: "```" + newssid + "```",
                    color: 0x808080
                }],
                components: [buttonsRow],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error in refreshssid handler:", error);
            return interaction.reply({
                content: "An error occurred while refreshing the SSID.",
                ephemeral: true
            });
        }
    }
};
