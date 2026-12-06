const generate = require("../../../autosecure/utils/generate");
const { queryParams } = require("../../../db/database");
const modalBuilder = require("../../../autosecure/utils/utils/modalBuilder");
const { TextInputStyle } = require('discord.js');
const { getValidDomains, getRotateDomainLabel } = require("../../../autosecure/utils/emails/mailApiClient");
const { createOwnedAction, isUserAuthorizedForOwner, isValidSnowflake } = require("../../../autosecure/utils/security/authz");

module.exports = {
    name: "changedomainautosecure",
    editautosecure: true,
    callback: async (client, interaction) => {
        const [, botnumber, rawOwnerId] = (interaction.customId || "").split("|");
        const ownerid = isValidSnowflake(rawOwnerId) ? rawOwnerId : interaction.user.id;
        const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerid, ["editautosecure", "admin"]);
        if (!authorized) {
            return interaction.reply({ content: "You are not authorized to edit this bot's domain.", ephemeral: true });
        }

        const actionId = generate(32);
        await createOwnedAction(queryParams, {
            id: actionId,
            action: `modalchangedomain|${botnumber}|${ownerid}`,
            ownerId: ownerid
        });

        const domainsList = getValidDomains();
        const rotateLabel = getRotateDomainLabel();

        const settings = await queryParams(`SELECT domain FROM autosecure WHERE user_id=? AND botnumber=?`, [ownerid, botnumber]);
        let currentDomain = (settings && settings[0] && settings[0].domain) || rotateLabel;
        if (
            !currentDomain ||
            currentDomain.trim() === '' ||
            /^Rotate\s*\(/i.test(currentDomain) ||
            (!domainsList.includes(currentDomain.toLowerCase()) && !/rotate/i.test(currentDomain))
        ) {
            currentDomain = rotateLabel;
        }

        const validDomains = domainsList.join(" | ");

        return interaction.showModal(modalBuilder(
            `action|${actionId}`,
            `Change Securing Domain`,
            [
                {
                    setCustomId: 'domain',
                    setRequired: true,
                    setLabel: `Domain ('Rotate' or 1 of ${domainsList.length} domains)`.slice(0, 45),
                    setValue: currentDomain,
                    setPlaceholder: `Type 'Rotate' or: ${validDomains}`.slice(0, 100),
                    setMaxLength: 64,
                    setStyle: TextInputStyle.Short
                }
            ]
        ));
    }
};
