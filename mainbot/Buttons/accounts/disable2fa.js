const accountsmsg = require("../../../autosecure/utils/accounts/accountsmsg");
const { queryParams } = require("../../../db/database");
const isOwner = require("../../../db/isOwner");
const { removeTfa } = require("../../../autosecure/utils/secure/removeTfaHelper");

module.exports = {
    name: "disable2fa",
    userOnly: true,
    callback: async (client, interaction) => {
        try {
            const parts = interaction.customId.split("|");
            const isReplyMode = parts[parts.length - 1] === "reply";
            const [userId, uid] = parts.length >= 3 ? [parts[1], parts[2]] : [interaction.user.id, parts[1]];

            if (!uid) {
                return interaction.reply({ content: "Missing account identifier.", ephemeral: true });
            }
            if (userId && interaction.user.id !== userId && !(await isOwner(interaction.user.id))) {
                return interaction.reply({ content: "You do not have permission to modify this account.", ephemeral: true });
            }

            if (isReplyMode) {
                await interaction.deferReply({ ephemeral: true }).catch(() => {});
            } else {
                await interaction.deferUpdate().catch(() => {});
            }

            const [account] = (await queryParams("SELECT * FROM accounts WHERE uid = ?", [uid])) || [];
            if (!account) {
                const method = isReplyMode ? "editReply" : "followUp";
                return interaction[method]({ content: "Account not found.", ephemeral: true });
            }

            if (account.secretkey === "Disabled" || account.secretkey === "Option is disabled.") {
                if (isReplyMode) {
                    return interaction.editReply({ content: "ℹ️ 2FA is already disabled on this account." });
                }
                return interaction.editReply(await accountsmsg(userId, null, uid));
            }

            const [status] = (await queryParams("SELECT msauth, password, email, secretkey FROM status WHERE uid = ?", [uid])) || [];
            const result = await removeTfa({
                msauth: status?.msauth || null,
                email: status?.email || account.email,
                password: status?.password || account.password,
                secretKey: status?.secretkey || account.secretkey
            });

            if (result.msauth && result.msauth !== status?.msauth) {
                await queryParams("UPDATE status SET msauth = ? WHERE uid = ?", [result.msauth, uid]).catch(() => {});
            }

            if (!result.success) {
                const method = isReplyMode ? "editReply" : "followUp";
                return interaction[method]({
                    content: `❌ Could not disable 2FA: ${result.error}`,
                    ephemeral: true
                });
            }

            await queryParams("UPDATE accounts SET secretkey = 'Disabled' WHERE uid = ?", [uid]);
            await queryParams("UPDATE status SET secretkey = 'Disabled' WHERE uid = ?", [uid]);

            if (isReplyMode) {
                return interaction.editReply({
                    content: result.alreadyDisabled
                        ? "ℹ️ 2FA was already disabled on this account (database updated)."
                        : "✅ 2FA (Two-Step Verification) has been successfully removed!"
                });
            }

            return interaction.editReply(await accountsmsg(userId, null, uid));
        } catch (err) {
            console.error("[DISABLE_2FA] Error:", err.message);
            const method = interaction.deferred || interaction.replied ? "followUp" : "reply";
            return interaction[method]({ content: "An error occurred while disabling 2FA.", ephemeral: true }).catch(() => {});
        }
    }
};
