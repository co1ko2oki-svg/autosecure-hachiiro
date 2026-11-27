const blacklistedmsg = require("../../utils/bot/blacklistedmsg");
const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require("discord.js");
const { queryParams } = require("../../../db/database");
const { isUserAuthorizedForOwner, isValidSnowflake } = require("../../utils/security/authz");

const TABLE_CONFIG = {
    blacklisted: { column: "client_id", title: "Blacklisted Users", perPage: 10 },
    blacklistedemails: { column: "client_id", title: "Blacklisted Emails", perPage: 10 }
};

module.exports = {
    name: "movesystem",
    editblacklist: true,
    callback: async (client, interaction) => {
        const [, db, currentStr, direction, botnumber, rawOwnerId] = (interaction.customId || "").split("|");
        const cfg = TABLE_CONFIG[db];
        if (!cfg) {
            return interaction.reply({ content: "Invalid blacklist table.", ephemeral: true });
        }

        const ownerId = isValidSnowflake(rawOwnerId) ? rawOwnerId : interaction.user.id;
        const authorized = await isUserAuthorizedForOwner(client, interaction.user.id, ownerId, ["editblacklist", "admin"]);
        if (!authorized) {
            return interaction.reply({ content: "You do not have permission to manage this blacklist.", ephemeral: true });
        }

        if (direction === "add" || direction === "remove") {
            const inputLabel = db === "blacklisted" ? `User ID to ${direction}` : `Email to ${direction}`;
            const placeholder = db === "blacklisted"
                ? (direction === "add" ? "123456789012345678" : "Enter user ID to remove")
                : (direction === "add" ? "user@example.com" : "Enter email to remove");

            const modal = new ModalBuilder()
                .setCustomId(`modalsystem|${db}|${currentStr}|${direction}|${botnumber}|${ownerId}`)
                .setTitle(`${direction === 'add' ? 'Add to' : 'Remove from'} ${cfg.title}`);

            const input = new TextInputBuilder()
                .setCustomId('entry_input')
                .setLabel(inputLabel)
                .setStyle(TextInputStyle.Short)
                .setPlaceholder(placeholder)
                .setRequired(true);

            modal.addComponents(new ActionRowBuilder().addComponents(input));
            await interaction.showModal(modal);
            return;
        }

        const tableName = db === "blacklisted" ? "blacklisted" : "blacklistedemails";
        const rows = await queryParams(
            `SELECT * FROM ${tableName} WHERE client_id = ? AND botnumber = ?`,
            [ownerId, botnumber]
        );

        const max = Math.max(1, Math.ceil(rows.length / cfg.perPage));
        const min = 1;
        const current = Number(currentStr) || 1;
        let move = current;

        switch (direction) {
            case "forward":
                move = current + 1;
                break;
            case "backward":
                move = current - 1;
                break;
            case "fastforward":
                move = max;
                break;
            case "fastbackward":
                move = min;
                break;
        }

        if (move < min) move = min;
        if (move > max) move = max;

        const msg = await blacklistedmsg(botnumber, client, ownerId, tableName, move);
        if (msg && typeof msg === "object") {
            msg.content = null;
        }
        return interaction.update(msg || { content: "That's not an option, is it?", ephemeral: true });
    }
};
