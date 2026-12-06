

const getButtons = require("../../utils/responses/getButtons");
const { queryParams } = require("../../../db/database");
const cliColor = require('cli-color');
const help = require("../../Buttons/users/help");
const isOwner = require('../../../db/isOwner');
const { isUserAuthorizedForOwner, SENSITIVE_ACTION_TYPES } = require('../../utils/security/authz');

const {
    handlesecureconfig,
    handlefeatures,
    handleprofilesplit,
    handleSortAccounts,
    handlePanelSwitch,
    handlePingToggle,
    handlePrimaryCycle,
    handleAfterSecureSelect,
    checkBlacklist,
    showembeds,
    handlechangeusers,
    handleclaimmodal
} = require("../../Handlers/buttons/buttonhandlerautosec");
const { EmbedBuilder, DiscordAPIError } = require("discord.js");
const userpermissions = require("../../utils/embeds/userpermissions");

// Cache userperms since it's a static object - no need to await every interaction
let cachedUserperms = null;
async function getUserperms() {
    if (!cachedUserperms) {
        const [perms] = await userpermissions();
        cachedUserperms = perms;
    }
    return cachedUserperms;
}


module.exports = async (client, interaction) => {


    if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;
    
    const userperms = await getUserperms();

    // Run blacklist check but don't let it block modal-showing buttons too long
    if (await checkBlacklist(interaction)) return;

    let button;
try {
    if (interaction.isStringSelectMenu()) {
        const [action, ...params] = interaction.customId.split("|");
        
        if (action === 'profiles') {
            await handleprofilesplit(client, interaction);
            return;
        } else if (action === 'toggleconfig') {
            await handlesecureconfig(interaction);
            return;
        } else if (action === 'unclaimed_select') {
            await handleclaimmodal(client, interaction);
            return;
        } else if (action === 'after_secure_state') {
            const [asAction, asBotnumber, asOwnerid] = interaction.customId.split("|");
            await handleAfterSecureSelect(interaction, asBotnumber || client.botnumber, asOwnerid || client.username);
            return;
        } else if (action === 'sort_accounts') {
            await handleSortAccounts(client, interaction, params);
            return;
        } else if (action === 'embeds') {
            await showembeds(client, interaction, client.username);
            return;
        } 
        
        /*
    else if (action === 'usersettings') {
            await handlechangeusers(client, interaction, params);
            return;
        }
            */
    }

    const [action, param, value] = interaction.customId.split("|");


    if (action === "donut_cancel") {
        const giftCode = param;
        try {
            const existingGift = await client.queryParams(`SELECT user_id FROM gift_links WHERE code = ?`, [giftCode]);
            if (!existingGift || existingGift.length === 0) {
                return interaction.reply({ content: `Link gift không tồn tại hoặc đã được hủy.`, ephemeral: true });
            }
            const isAdminOwner = await isOwner(interaction.user.id);
            const giftOwnerId = existingGift[0].user_id;
            if (!isAdminOwner && giftOwnerId !== interaction.user.id && client.username !== interaction.user.id) {
                return interaction.reply({ content: `❌ Bạn không có quyền hủy link gift này.`, ephemeral: true });
            }
            await client.queryParams(`DELETE FROM gift_links WHERE code = ?`, [giftCode]);
            return interaction.reply({
                content: `🗑️ **Đã hủy link gift (\`${giftCode}\`) thành công!**\nBây giờ bạn có thể dùng lệnh \`/donut link\` để tạo một link mới.`,
                ephemeral: true
            });
        } catch (delErr) {
            return interaction.reply({
                content: `❌ Lỗi khi hủy link: ${delErr.message}`,
                ephemeral: true
            });
        }
    } else if (action === "settings") {
        const canManage = interaction.user.id === client.username || (await isOwner(interaction.user.id));
        if (!canManage) {
            const u = await client.queryParams(`SELECT editsettings, admin FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if (!u.length || (!u[0].editsettings && !u[0].admin)) {
                return interaction.reply({ content: `Invalid permissions!`, ephemeral: true });
            }
        }
        await handlesecureconfig(interaction);
        return;
    } else if (action === "switch_to_admin" || action === "switch_to_features") {
        const canManage = interaction.user.id === client.username || (await isOwner(interaction.user.id));
        if (!canManage) {
            const u = await client.queryParams(`SELECT editsettings, admin FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if (!u.length || (!u[0].editsettings && !u[0].admin)) {
                return interaction.reply({ content: `Invalid permissions!`, ephemeral: true });
            }
        }
        await handlePanelSwitch(client, interaction, action);
        return;
    } else if (action === "toggle_ping") {
        const canManage = interaction.user.id === client.username || (await isOwner(interaction.user.id));
        if (!canManage) {
            const u = await client.queryParams(`SELECT editsettings, admin FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if (!u.length || (!u[0].editsettings && !u[0].admin)) {
                return interaction.reply({ content: `Invalid permissions!`, ephemeral: true });
            }
        }
        await handlePingToggle(client, interaction);
        return;
    } else if (action === "cycle_primary") {
        const canManage = interaction.user.id === client.username || (await isOwner(interaction.user.id));
        if (!canManage) {
            const u = await client.queryParams(`SELECT editsettings, admin FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if (!u.length || (!u[0].editsettings && !u[0].admin)) {
                return interaction.reply({ content: `Invalid permissions!`, ephemeral: true });
            }
        }
        await handlePrimaryCycle(client, interaction);
        return;
    } else if (action === "microsoft") {
        await interaction.reply({
            content: `Deprecated`,
            ephemeral: true
        });
        return;
    } else if (action === "action") {
        let actionData = await client.queryParams(`SELECT id, action, owner_id, expires_at FROM actions WHERE id=?`, [param]);
        if (actionData.length === 0) {
            return interaction.reply({
                embeds: [{
                    title: `Error :x:`,
                    description: `Please try again later!`,
                    color: 0xff0000,
                }],
                ephemeral: true,
            });
        }
        const row = actionData[0];
        if (row.expires_at && Date.now() > Number(row.expires_at)) {
            client.queryParams(`DELETE FROM actions WHERE id=?`, [row.id]).catch(() => {});
            return interaction.reply({ content: `This action has expired.`, ephemeral: true });
        }
        const actType = String(row.action || "").split("|")[0];
        if (row.owner_id) {
            const ok = await isUserAuthorizedForOwner(client, interaction.user.id, row.owner_id, ["viewaccounts", "admin"]);
            if (!ok) {
                return interaction.reply({ content: `You are not authorized to perform this action.`, ephemeral: true });
            }
        } else if (SENSITIVE_ACTION_TYPES.has(actType)) {
            return interaction.reply({ content: `This legacy action is disabled for security.`, ephemeral: true });
        }
        interaction.customId = row.action;
        interaction.__ownedActionVerified = true;
        interaction.__actionOwnerId = row.owner_id || interaction.user.id;
        button = client.buttons.find((btn) => btn.name === interaction.customId.split("|")[0]);
    } else if (action === "help") {
        await help.execute(client, interaction);
        return;
    } else {
        button = client.buttons.find((btn) => btn.name === action);
    }

    if (!button) {
        console.log(`Couldn't find button for action: ${action}`);
        console.log(`Available buttons: ${client.buttons.map(b => b.name).join(', ')}`);
        return interaction.reply({
            content: `Button handler not found for "${action}". Please contact support.`,
            ephemeral: true
        });
    }
        if (!button.callback) {
            return interaction.reply({
                content: `This button does not have a valid action assigned.`,
                ephemeral: true
            });
        }


        if (button.mail && client.username !== interaction.user.id) {
            let users = await client.queryParams(`SELECT * FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if (users.length === 0) {
                return interaction.reply({ content: `You don't have access to mails! (no license / user of a bot)`, ephemeral: true });
            }
        }
        
        /*
        User permissions
        */
for (const [buttonProp, { permission: dbPermission, description }] of Object.entries(userperms)) {
    if (button[buttonProp] && interaction.user.id !== client.username) {
        let users = await client.queryParams(
            `SELECT * FROM users WHERE user_id=? AND child=?`,
            [client.username, interaction.user.id]
        );

        if (users.length === 0 || users[0][dbPermission] !== 1) {
            if (users.length === 0) {
                return interaction.reply({
                    content: `Invalid permissions!`,
                    ephemeral: true,
                });
            }

            let msg = new EmbedBuilder()
                .setTitle('You do not have permissions for that!')
                .setDescription(`You need to have the \`${description}\` permission for that!`)
                .setColor('#cc2f21');

            return interaction.reply({ embeds: [msg], ephemeral: true });
        }
    }
}




        /// Main permissions

        
        if (button.adminOnly) {
            let users = await client.queryParams(`SELECT * FROM users WHERE user_id=? AND child=?`, [client.username, interaction.user.id]);
            if ((users.length === 0 || !users[0]?.admin) && client.username !== interaction.user.id) {
                console.log(`Deprecated!`)
                return interaction.reply({ content: `Invalid permissions!`, ephemeral: true });
            }
        }

        /*
        Same thing
        */
        if (button.ownerOnly && interaction.user.id !== client.username) {
            console.log(`Failed owneronly! User: ${interaction.user.id}, Owner: ${client.username}`);
            return interaction.reply({ 
                content: `Invalid permissions! This action is restricted to the bot owner.`, 
                ephemeral: true 
            });
        }
        
        if (button.userOnly && interaction.user.id !== client.username) {
            const isUserOwner = await isOwner(interaction.user.id);
            if (!isUserOwner) {
                let users = await client.queryParams(
                    `SELECT 1 FROM users WHERE user_id=? AND child=?`,
                    [client.username, interaction.user.id]
                );
                if (users.length === 0) {
                    console.log(`Failed useronly! User: ${interaction.user.id}, Owner: ${client.username}`);
                    return interaction.reply({ content: `Invalid permissions! You are not a registered user of this bot.`, ephemeral: true });
                }
            }
        }
        
        console.log(`B]${cliColor.yellow(button.name)} ${cliColor.blue(interaction.user.username)} ${cliColor.red(interaction.customId)}`);
        await button.callback(client, interaction);
    } catch (e) {
        // Silently ignore common Discord API errors that are not actionable
        const silentCodes = [
            10062, // Unknown interaction (expired token)
            10008, // Unknown message (deleted)
            40060, // Interaction already acknowledged
            50013, // Missing permissions
            50001, // Missing access
        ];
        if (silentCodes.includes(e.code)) return;
        
        // Log non-silent errors with context but don't crash
        console.error(`[BUTTON_ERROR] ${button?.name || 'unknown'} | User: ${interaction?.user?.id || 'N/A'} | Error:`, e.message || e);
        
        // Try to respond to the user if interaction is still valid
        try {
            const errorMsg = { content: 'An unexpected error occurred. Please try again.', ephemeral: true };
            if (interaction.deferred || interaction.replied) {
                await interaction.followUp(errorMsg).catch(() => {});
            } else {
                await interaction.reply(errorMsg).catch(() => {});
            }
        } catch (_) {}
    }
};