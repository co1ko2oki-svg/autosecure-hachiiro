const config = require("../../config.json");
const { createhelppanel } = require("./guidepanel");
const featurepanel = require("./featurepanel");
const { mainclaimembed } = require("./usernotifications");

async function autoPostPanel(client, channelId, panelName, generateContent) {
    if (!channelId || typeof channelId !== 'string' || channelId.trim() === '') return;
    try {
        const channel = await client.channels.fetch(channelId.trim());
        if (!channel || !channel.isTextBased()) return;

        const messages = await channel.messages.fetch({ limit: 15 });
        const existingMessage = messages.find(m => m.author.id === client.user.id);

        const content = await generateContent();
        if (!content) return;

        if (existingMessage) {
            console.log(`[AUTOPANEL] Found existing ${panelName} panel message (${existingMessage.id}) in channel ${channelId}. Updating...`);
            await existingMessage.edit(content);
        } else {
            console.log(`[AUTOPANEL] No existing ${panelName} panel found in channel ${channelId}. Sending new message...`);
            await channel.send(content);
        }
    } catch (error) {
        console.warn(`[AUTOPANEL] Skipping ${panelName} panel (channel ${channelId}): ${error.message}`);
    }
}

async function initializeAutoPanels(client) {
    console.log("[AUTOPANEL] Checking and initializing auto-panels from config.json...");

    // 1. Guide Panel
    const guideCh = config.guidechannel || config.guide;
    if (guideCh) {
        await autoPostPanel(client, guideCh, "Guide", async () => createhelppanel());
    }

    // 2. Features Panel
    const featCh = config.featureschannel || config.features;
    if (featCh) {
        await autoPostPanel(client, featCh, "Features", async () => featurepanel());
    }

    // 3. Unclaimed / Draw Hit Panel
    const claimCh = config.claimchannel || config.claim;
    if (claimCh) {
        await autoPostPanel(client, claimCh, "Unclaimed/Draw Hit", async () => mainclaimembed(client));
    }
}

module.exports = { initializeAutoPanels, autoPostPanel };
