const { REST, Routes } = require("discord.js");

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
        await rest.put(
            Routes.applicationCommands(clientid),
            { body: normalized }
        );
    } catch (error) {
        console.error(error);
    }
};
