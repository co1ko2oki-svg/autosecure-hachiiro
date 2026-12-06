
const editautosecuremsg = require("../../../autosecure/utils/embeds/editautosecuremsg");
const { queryParams } = require("../../../db/database");
const { isUserAuthorizedForOwner, isValidSnowflake } = require("../../../autosecure/utils/security/authz");
const { isSafeExternalHttpsUrl } = require("../../../autosecure/utils/security/urlGuard");

module.exports = {
    name: "changepostservermodal",
    editautosecure: true,
    callback: async (client, interaction) => {
        try {
            const [t, botnumber, rawOwnerid] = interaction.customId.split("|");
            const ownerid = isValidSnowflake(rawOwnerid) ? rawOwnerid : interaction.user.id;

            const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerid, ["editautosecure", "admin"]);
            if (!authorized) {
                return interaction.reply({ content: "❌ You are not authorized to change this Post Server.", ephemeral: true });
            }

            let postserver = interaction.components[0].components[0].value.trim();

            if (postserver.length === 0) {
                await queryParams(
                    `UPDATE autosecure SET postserver = NULL WHERE user_id = ? AND botnumber = ?`,
                    [ownerid, botnumber]
                );
                const settingsResponse = await editautosecuremsg(botnumber, ownerid);
                settingsResponse.content = `✅ Removed your Post Server!`;
                return interaction.update(settingsResponse);
            }

            if (!(await isSafeExternalHttpsUrl(postserver))) {
                return interaction.update({
                    content: `❌ Invalid URL! Please enter a valid public HTTPS Post Server URL.`,
                    ephemeral: true
                });
            }

            await queryParams(
                `UPDATE autosecure SET postserver = ? WHERE user_id = ? AND botnumber = ?`,
                [postserver, ownerid, botnumber]
            );

            const settingsResponse = await editautosecuremsg(botnumber, ownerid);
            settingsResponse.content = `✅ Set your Post Server to: ${postserver}`;
            return interaction.update(settingsResponse);

        } catch (error) {
            console.error("Error in changepostservermodal:", error);
            const errPayload = { content: `❌ An unexpected error occurred.`, ephemeral: true };
            if (interaction.deferred || interaction.replied) {
                return interaction.followUp(errPayload).catch(() => {});
            }
            return interaction.reply(errPayload).catch(() => {});
        }
    }
};
