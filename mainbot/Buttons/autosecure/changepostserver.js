const { TextInputStyle } = require("discord.js");
const generate = require("../../../autosecure/utils/generate");
const modalBuilder = require("../../../autosecure/utils/modalBuilder");
const { queryParams } = require("../../../db/database");
const { isUserAuthorizedForOwner, createOwnedAction, isValidSnowflake } = require("../../../autosecure/utils/security/authz");

module.exports = {
    name: "postserver",
    editautosecure: true,
    callback: async (client, interaction) => {
        let [t, botnumber, ownerid] = interaction.customId.split("|");
        ownerid = isValidSnowflake(ownerid) ? ownerid : interaction.user.id;

        const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerid, ["editautosecure", "admin"]);
        if (!authorized) {
            return interaction.reply({ content: "❌ You are not authorized to change this Post Server.", ephemeral: true });
        }

        let actionId = generate(32);
        await createOwnedAction(queryParams, {
            id: actionId,
            action: `changepostservermodal|${botnumber}|${ownerid}`,
            ownerId: ownerid
        });
        let customModalId = `action|${actionId}`




        interaction.showModal(modalBuilder(
            customModalId,
            `Change webserver to post to`,
            [
                {
                    setCustomId: 'postserver',
                    setRequired: false,
                    setLabel: 'Enter URL',
                    setPlaceholder: 'e.g. ur api',
                    setStyle: TextInputStyle.Short
                }
            ]
        ));
    }
};
