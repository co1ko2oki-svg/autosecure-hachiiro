const isblacklisted = require('../../../db/blacklist');
const { queryParams } = require('../../../db/database');
const accountsmsg = require('../../../autosecure/utils/accounts/accountsmsg');
const config = require("../../../configLoader");
const isValidHttpUrl = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());
const { ChannelType, PermissionsBitField, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const isOwner = require('../../../db/isOwner');
const access = require("../../../db/access");
const { isUserAuthorizedForOwner, SENSITIVE_ACTION_TYPES } = require('../../../autosecure/utils/security/authz');
const listConfiguration = require('../../../autosecure/utils/settings/listConfiguration');
const {
    handlesecureconfig,
    handlecosmetics,
    handleprofilesplit,
    checkBlacklist,
    handleSortAccounts,
    handlesnewbot,
    handlesshowbot,
    showembedsmainbot
} = require("../../handlers/buttons/buttonhandlers");
const userpermissions = require('../../../autosecure/utils/embeds/userpermissions');
const { handleAfterSecureSelect } = require('../../../autosecure/Handlers/buttons/buttonhandlerautosec');

module.exports = async (client, interaction) => {
  if (!interaction.isButton() && !interaction.isStringSelectMenu()) {
    return;
  }

  const [userperms] = await userpermissions();

  const blacklistCheck = await checkBlacklist(interaction);
  if (blacklistCheck) {
    return;
  }

  try {
    if (interaction.isStringSelectMenu()) {
      const [action, ...params] = interaction.customId.split('|');
      if (action === 'profiles') {
        await handleprofilesplit(client, interaction);
        return;
      } 
      if (action === 'sort_accounts') {
        await handleSortAccounts(client, interaction, params);
        return;
      } 
      if (action === 'toggleconfig') {
        await handlesecureconfig(interaction);
        return;
      }
      if (action === 'sort_cosmetics'){
        await handlecosmetics(client, interaction, params);
        return;
      } 
      if (action === 'embeds') {
        await showembedsmainbot(client, interaction, interaction.customId.split("|")[1], interaction.user.id);
        return;
      }
      if (action === 'after_secure_state') {
        const [, asBotnumber, asOwnerid] = interaction.customId.split('|');
        await handleAfterSecureSelect(interaction, asBotnumber || '1', asOwnerid || interaction.user.id);
        return;
      }
      if (action === "managebots") {
        const value = interaction.values[0].split('|')[0];
        if (value === 'purchaseslot') {
          const embed = new EmbedBuilder()
            .setColor('#d22b2b')
            .setDescription(
              isValidHttpUrl(config.botslotslink)
                ? `### You do not have an extra bot slot\n\nIf you wish to purchase one, you can purchase it from [here](${config.botslotslink}) and use \`/redeem\` to redeem it.`
                : `### You do not have an extra bot slot\n\nPlease contact an admin to purchase an extra bot slot and use \`/redeem\` to redeem it.`
            );

          const row = new ActionRowBuilder();
          if (isValidHttpUrl(config.botslotslink)) {
            row.addComponents(
              new ButtonBuilder()
                .setLabel('Buy license')
                .setStyle(ButtonStyle.Link)
                .setURL(config.botslotslink)
            );
          }

          return interaction.reply({
            embeds: [embed],
            ...(row.components.length > 0 ? { components: [row] } : {}),
            ephemeral: true
          });
        }      
        if (value === 'newbot') {
          await handlesnewbot(interaction)
          return
        } else {
          await handlesshowbot(interaction)
          return
        }
      }
    }

    let button;
    const [action, param, value] = interaction.customId.split('|');

    if (action === "action") {
      let actionData = await client.queryParams(`SELECT id, action, owner_id, expires_at FROM actions WHERE id=?`, [param]);
      if (actionData.length === 0) {
        return interaction.reply({
          embeds: [
            {
              title: `Error :x:`,
              description: `Please try again later!`,
              color: 0xff0000,
            },
          ],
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
    } else {
      button = client.buttons.find((btn) => btn.name === action);
    }

    if (!button) {
      console.warn(`[MAINBOT BUTTON] Handler not found for action: ${action}`);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: `Button handler not found for "${action}".`,
          ephemeral: true
        }).catch(() => {});
      }
      return;
    }

    if (button.mail) {
      const hasAccess = await access(interaction.user.id);
      if (!hasAccess) {
        let users = await queryParams(`SELECT * FROM users WHERE child=?`, [interaction.user.id]);
        if (users.length === 0) {
          return interaction.reply({ content: `You don't have access to mails! (no license / user of a bot)`, ephemeral: true });
        }
      }
    }

    if (button.userOnly){
      
      if (!await access(interaction.user.id)) {
        const embed = new EmbedBuilder()
          .setColor('#d22b2b')
          .setDescription(`### You do not have an active license\n\nIf you wish to purchase a subscription, you can purchase a 30d key from [here](${config.shoplink}) and use \`/redeem\` to redeem it.`)

        const row = new ActionRowBuilder();
        if (isValidHttpUrl(config.shoplink)) {
          row.addComponents(
            new ButtonBuilder()
              .setLabel('Buy license')
              .setStyle(ButtonStyle.Link)
              .setURL(config.shoplink)
          );
        }
        row.addComponents(
          new ButtonBuilder()
            .setLabel('Join Server')
            .setCustomId('joinserver')
            .setStyle(ButtonStyle.Primary)
        );

        return interaction.reply({
          embeds: [embed],
          components: [row],
          ephemeral: true
        });
      }
    }

    for (const [buttonProp, { permission: dbPermission, description }] of Object.entries(userperms)) {
      if (button[buttonProp] && !await access(interaction.user.id)) {
        const row = new ActionRowBuilder();
        if (isValidHttpUrl(config.shoplink)) {
          row.addComponents(
            new ButtonBuilder()
              .setLabel('Buy license')
              .setStyle(ButtonStyle.Link)
              .setURL(config.shoplink)
          );
        }
        row.addComponents(
          new ButtonBuilder()
            .setLabel('Join Server')
            .setCustomId('joinserver')
            .setStyle(ButtonStyle.Primary)
        );

        return interaction.reply({
          embeds: [
            new EmbedBuilder()
.setTitle("This button is only for managing your own bots, and you don't have access anymore!")
              .setColor('#d22b2b')
          ],
          components: [row],
          ephemeral: true
        });
      }
    }

    if (button.ownerOnly) {
      const isUserOwner = await isOwner(interaction.user.id);
      if (!isUserOwner) {
        return interaction.reply({ 
          content: "Invalid permissions! (owner only)", 
          ephemeral: true 
        });
      }
    }
    console.log(`${button.name}|${interaction.user.username}|Button|${interaction.customId}|${new Date().toISOString()}`);
    await button.callback(client, interaction);
  } catch (e) {
    const silentCodes = [10062, 10008, 40060, 50013, 50001];
    if (silentCodes.includes(e?.code)) return;
    console.error(`[${new Date().toISOString()}] Error processing interaction:`, e);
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