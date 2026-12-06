const { AttachmentBuilder } = require("discord.js");
const { assertActionOwner } = require("../../utils/security/authz");

module.exports = {
    name: "downloadacc",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const copyTextId = (interaction.customId || "").split("|")[1];
            const auth = await assertActionOwner(client, interaction, copyTextId, {
                expectedType: "copyText",
                requiredChildCols: ["viewaccounts", "claiming", "admin"]
            });

            if (!auth.ok) {
                return interaction.reply({
                    content: auth.reason,
                    ephemeral: true
                });
            }

            const parts = auth.parts;
            let newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note;
            if (parts.length >= 10) {
                [, , newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note] = parts;
            } else {
                [, newName, mc, capes, recoveryCode, email, secEmail, secretkey, password, note] = parts;
            }

            const capesText = Array.isArray(capes)
                ? (capes.length > 0 ? capes.join(", ") : "None")
                : (capes && capes.trim() ? capes : "None");

            const safeName = String(newName || "account").replace(/[^a-zA-Z0-9._-]/g, "_");
            const fileContent =
`Username: ${newName}
Owns MC: ${mc}
Capes: ${capesText}
Recovery Code: ${recoveryCode}
Primary Email: ${email}
Security Email: ${secEmail}
Secret Key: ${secretkey}
Password: ${password}
note : ${note || "clean"}`;

            const fileBuffer = Buffer.from(fileContent, "utf-8");
            const attachment = new AttachmentBuilder(fileBuffer, { name: `${safeName}.txt` });

            await interaction.reply({
                content: `${newName}`,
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
