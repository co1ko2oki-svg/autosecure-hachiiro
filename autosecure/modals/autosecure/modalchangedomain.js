const editautosecuremsg = require("../../../autosecure/utils/embeds/editautosecuremsg.js");
const { queryParams } = require("../../../db/database.js");
const { getValidDomains, getRotateDomainLabel } = require("../../../autosecure/utils/emails/mailApiClient.js");
const { isUserAuthorizedForOwner, isValidSnowflake } = require("../../../autosecure/utils/security/authz.js");

module.exports = {
    name: "modalchangedomain",
    editautosecure: true,
    callback: async (client, interaction) => {
        try {
            const [, botnumber, rawOwnerId] = (interaction.customId || "").split("|");
            const ownerid = isValidSnowflake(rawOwnerId) ? rawOwnerId : interaction.user.id;
            const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerid, ["editautosecure", "admin"]);
            if (!authorized) {
                return interaction.reply({ content: "❌ You are not authorized to edit this bot's domain.", ephemeral: true });
            }

            let rawDomain = interaction.fields.getTextInputValue("domain").trim().toLowerCase();
            rawDomain = rawDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

            if (!rawDomain) {
                return interaction.reply({ content: "❌ Domain cannot be empty.", ephemeral: true });
            }

            const validDomains = getValidDomains();
            const rotateLabel = getRotateDomainLabel();

            let chosenDomain = null;
            if (rawDomain.includes("rotate") || rawDomain.includes("xoay") || rawDomain === "all" || rawDomain === String(validDomains.length)) {
                chosenDomain = rotateLabel;
            } else if (validDomains.includes(rawDomain)) {
                chosenDomain = rawDomain;
            } else {
                return interaction.reply({
                    content: `❌ Domain không hợp lệ!\nVui lòng nhập **Rotate** (để xoay vòng ${validDomains.length} domain) hoặc 1 trong ${validDomains.length} domain trên Web Mail API:\n• ${validDomains.join('\n• ')}`,
                    ephemeral: true
                });
            }

            await queryParams(
                `UPDATE autosecure SET domain = ? WHERE user_id = ? AND botnumber = ?`,
                [chosenDomain, ownerid, botnumber]
            );

            await queryParams(
                `UPDATE secureconfig SET domain = ? WHERE user_id = ?`,
                [chosenDomain, ownerid]
            );

            const msg = await editautosecuremsg(botnumber, ownerid);
            msg.content = `✅ Successfully updated Domain to **${chosenDomain}**!`;

            await interaction.update(msg);
        } catch (error) {
            console.error("Error in modalchangedomain:", error);
            const method = (interaction.deferred || interaction.replied) ? 'followUp' : 'reply';
            await interaction[method]({ content: "❌ Failed to update domain. Try again later.", ephemeral: true }).catch(() => {});
        }
    }
};
