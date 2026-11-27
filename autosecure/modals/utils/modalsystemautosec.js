const blacklistedmsg = require('../../../autosecure/utils/bot/blacklistedmsg');
const validID = require('../../../autosecure/utils/utils/validID');
const { queryParams } = require("../../../db/database");
const { isUserAuthorizedForOwner, isValidSnowflake } = require("../../../autosecure/utils/security/authz");

const ALLOWED_TABLES = new Set(["blacklisted", "blacklistedemails"]);

module.exports = {
    name: "modalsystem",
    editblacklist: true,
    callback: async (client, interaction) => {
        await interaction.deferUpdate();

        const [, rawDb, currentPage, action, botnumber, rawOwnerId] = (interaction.customId || "").split('|');
        if (!ALLOWED_TABLES.has(rawDb)) {
            return interaction.editReply({ content: "Invalid blacklist table.", ephemeral: true });
        }

        const ownerId = isValidSnowflake(rawOwnerId) ? rawOwnerId : interaction.user.id;
        const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerId, ["editblacklist", "admin"]);
        if (!authorized) {
            return interaction.editReply({ content: "You do not have permission to modify this blacklist.", ephemeral: true });
        }

        const db = rawDb === "blacklisted" ? "blacklisted" : "blacklistedemails";
        const col = db === "blacklisted" ? "user_id" : "email";
        const entry = interaction.fields.getTextInputValue('entry_input').trim();

        try {
            if (action === 'add') {
                const exists = await queryParams(
                    `SELECT 1 FROM ${db} WHERE client_id = ? AND botnumber = ? AND ${col} = ?`,
                    [ownerId, botnumber, entry]
                );

                if (exists.length > 0) {
                    return interaction.editReply({
                        content: `This ${db === 'blacklisted' ? 'user ID' : 'email'} is already in your blacklist!`,
                        ephemeral: true
                    });
                }

                if (db === 'blacklisted') {
                    if (!(await validID(entry))) {
                        return interaction.editReply({ content: 'Invalid ID.', ephemeral: true });
                    }
                    await queryParams(
                        `INSERT INTO blacklisted (client_id, user_id, botnumber) VALUES (?, ?, ?)`,
                        [ownerId, entry, botnumber]
                    );
                } else {
                    if (!entry.includes('@') || !entry.includes('.')) {
                        return interaction.editReply({
                            content: 'Invalid email format. Please provide a valid email address.',
                            ephemeral: true
                        });
                    }
                    await queryParams(
                        `INSERT INTO blacklistedemails (client_id, email, botnumber) VALUES (?, ?, ?)`,
                        [ownerId, entry, botnumber]
                    );
                }

                const countResult = await queryParams(
                    `SELECT COUNT(*) as count FROM ${db} WHERE client_id = ? AND botnumber = ?`,
                    [ownerId, botnumber]
                );
                const totalItems = countResult[0].count;
                const newPage = Math.max(1, Math.ceil(totalItems / 10));
                const msg = await blacklistedmsg(botnumber, client, ownerId, db, newPage);
                msg.content = null;
                return interaction.editReply(msg);
            } else if (action === 'remove') {
                const result = await queryParams(
                    `DELETE FROM ${db} WHERE client_id = ? AND botnumber = ? AND ${col} = ?`,
                    [ownerId, botnumber, entry]
                );

                if (result.affectedRows === 0) {
                    return interaction.editReply({
                        content: db === 'blacklisted'
                            ? 'This user ID was not found in your blacklist!'
                            : 'This email is not in your blacklist!',
                        ephemeral: true
                    });
                }

                const countResult = await queryParams(
                    `SELECT COUNT(*) as count FROM ${db} WHERE client_id = ? AND botnumber = ?`,
                    [ownerId, botnumber]
                );
                const totalItems = countResult[0].count;
                const maxPage = Math.max(1, Math.ceil(totalItems / 10));
                const adjustedPage = Math.min(maxPage, Math.max(1, parseInt(currentPage, 10) || 1));
                const msg = await blacklistedmsg(botnumber, client, ownerId, db, adjustedPage);
                msg.content = null;
                return interaction.editReply(msg);
            }
        } catch (error) {
            console.error(error);
            await interaction.editReply({ content: 'An unknown error occurred.', ephemeral: true });
        }
    }
};
