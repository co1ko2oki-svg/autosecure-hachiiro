const { REST, Routes } = require("discord.js");
const config = require("../../config.json");

module.exports = async (clientid, commands, token) => {
    const rest = new REST().setToken(token);
    const normalized = (commands || []).map((cmd) => {
        const allowDm = cmd.dm_permission !== false;
        return {
            ...cmd,
            dm_permission: allowDm,
            contexts: cmd.contexts || (allowDm ? [0, 1, 2] : [0]),
            integration_types: cmd.integration_types || (allowDm ? [0, 1] : [0])
        };
    });

    try {
        const globalCommands = normalized.filter((c) => c.dm_permission !== false);
        const guildOnlyCommands = normalized.filter((c) => c.dm_permission === false);

        // Register DM-capable commands globally so they work in DMs and all servers
        await rest.put(
            Routes.applicationCommands(clientid),
            { body: globalCommands }
        );
        console.log(`[SLASH] Registered ${globalCommands.length} global commands (DMs + Servers enabled).`);

        // Keep guild-only commands scoped to configured guild without duplicating global commands
        if (config.guildid) {
            try {
                await rest.put(
                    Routes.applicationGuildCommands(clientid, config.guildid),
                    { body: guildOnlyCommands }
                );
                console.log(`[SLASH] Synced ${guildOnlyCommands.length} guild-only command(s) for server ${config.guildid}.`);
            } catch (guildErr) {
                console.error("[SLASH] Failed to update guild commands:", guildErr.message);
            }
        }
    } catch (error) {
        console.error("[SLASH] Failed to update commands:", error);
    }
};
