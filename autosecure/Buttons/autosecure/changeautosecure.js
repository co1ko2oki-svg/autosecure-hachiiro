const { handlefeatures } = require("../../../autosecure/Handlers/buttons/buttonhandlerautosec");
const { isUserAuthorizedForOwner } = require("../../../autosecure/utils/security/authz");

module.exports = {
    name: "changeautosecure",
    editautosecure: true,
    callback: async (client, interaction) => {
        if (!interaction.isStringSelectMenu()) return;
        
        try {
            let [t, botnumber, ownerid] = interaction.customId.split("|");
            const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerid, ["editautosecure", "admin"]);
            if (!authorized) {
                return interaction.reply({
                    content: "❌ You are not authorized to modify this bot's settings.",
                    ephemeral: true
                });
            }
            await handlefeatures(interaction, ownerid, botnumber);
        } catch (err) {
            console.error("Error in changeautosecure:", err);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({
                    content: "❌ An error occurred while processing your request.",
                    ephemeral: true
                }).catch(() => {});
            }
        }
    }
};