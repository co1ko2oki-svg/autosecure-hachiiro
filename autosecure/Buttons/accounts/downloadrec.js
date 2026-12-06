const { AttachmentBuilder } = require("discord.js");
const { assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "downloadrec",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const copyTextId = (interaction.customId || "").split("|")[1];
            const auth = await assertActionOwner(client, interaction, copyTextId, {
                expectedType: ["copyrec", "recsecure"],
                requiredChildCols: ["viewaccounts", "claiming", "admin"]
            });

            if (!auth.ok) {
                return interaction.reply({
                    content: auth.reason,
                    ephemeral: true
                });
            }

            const parts = auth.parts;
            let email, secEmail, password, recoveryCode;
            if (parts.length >= 6) {
                [, , email, secEmail, password, recoveryCode] = parts;
            } else {
                [, email, secEmail, password, recoveryCode] = parts;
            }

            const fileContent = `Email: ${email}\nSecurity Email: ${secEmail}\nPassword: ${password}\nRecovery Code: ${recoveryCode}`;
            const fileBuffer = Buffer.from(fileContent, "utf-8");
            const safeName = String(copyTextId).replace(/[^a-zA-Z0-9._-]/g, "_");
            const attachment = new AttachmentBuilder(fileBuffer, { name: `${safeName}.txt` });

            await interaction.reply({
                content: `Here's the download for your account:`,
                files: [attachment],
                ephemeral: true
            });
        } catch (error) {
            console.error("Error downloading account details:", error);
            return interaction.reply({
                content: "An error occurred while creating the file.",
                ephemeral: true
            });
        }
    }
};
