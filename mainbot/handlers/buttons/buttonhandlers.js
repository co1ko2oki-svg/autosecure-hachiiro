const isblacklisted = require('../../../db/blacklist');
const getButtons = require('../../utils/getButtons');
const { queryParams } = require('../../../db/database');
const accountsmsg = require('../../../autosecure/utils/accounts/accountsmsg');
const config = require("../../../config.json");
const { EmbedBuilder } = require('discord.js');
const isOwner = require('../../../db/isOwner');
const access = require("../../../db/access");
const listProfile = require("../../../autosecure/utils/hypixelapi/listProfile")
const showbotmsg = require("../../../autosecure/utils/bot/showbotmsg")
const handlenewbot = require("../../../autosecure/utils/bot/newbot");
const cosmeticmsg = require('../../../autosecure/utils/cosmetics/cosmeticmsg')
const listConfiguration = require('../../../autosecure/utils/settings/listConfiguration');
const {
    showembedphisher,
    showembederror,
    showembedautosec,
    showeditdm
} = require("../../../autosecure/utils/responses/showeditembeds");
const { client } = require('../../controllerbot');



/// Embed selector

async function showembedsmainbot(client, interaction, botnumber, userid) {
//  console.log(`Button number: ${botnumber} from showembedsmainbot`)
    const selectedValue = interaction.values[0];
    if (selectedValue === 'phisher') {
        await showembedphisher(client, interaction, botnumber, userid);
    } else if (selectedValue === 'error') {
        await showembederror(client, interaction, botnumber, userid);
    } else if (selectedValue === 'autosecure') {
        await showembedautosec(client, interaction, botnumber, userid);
    } else if (selectedValue === "dmembeds") {
        await showeditdm(client, interaction, botnumber, userid);
    }
}





async function handlesecureconfig(interaction) {
        const selections = interaction.values;
        const userId = interaction.user.id

        const ALLOWED_SECURECONFIG_COLUMNS = new Set([
            'auto_secure', 'change_ign', 'multiplayer', 'secureifnomc', 'checkban',
            'checkban_hypixel', 'checkban_donut', 'autoquarantine', 'oauthapps',
            'exploit', 'removedevices', 'addzyger', 'signout', 'changegamertag',
            'subscribemail', 'changeprimary', 'changename', 'changedob', 'changepfp',
            'changelanguage', 'removecards', 'leavefamily', 'removelinkednumbers',
            'removepasskeys', 'resetwindowshello', 'removeconsents'
        ]);
    
        try {
        const hasAutoquarantine = selections.some(selected => {
            const parts = selected.split("|");
            return parts[1] === "autoquarantine" && (parts[2] === "1" || parts[2] === 1);
        });
    
            let canUpdateAutoquarantine = true;
    
            if (hasAutoquarantine) {
                const proxyCheck = await queryParams(
                    `SELECT proxy FROM proxies WHERE user_id = ?`,
                    [interaction.user.id]
                );
    
                if (!proxyCheck || proxyCheck.length === 0) {
                    const newMessage = await listConfiguration(userId);
                    newMessage.content = "Couldn't turn on Auto-Quarantine! Please setup proxies in `/quarantine`.";
                    await interaction.update(newMessage);
                    canUpdateAutoquarantine = false;
                }
            }
    
            for (const selected of selections) {
                const [_, table, newsetting] = selected.split("|");
    
                if (table === "autoquarantine" && !canUpdateAutoquarantine) {
                    continue;
                }

                if (!ALLOWED_SECURECONFIG_COLUMNS.has(table)) {
                    console.warn(`[SECURITY] Blocked invalid column name in mainbot secureconfig: ${table}`);
                    continue;
                }
    
                await queryParams(
                    `UPDATE secureconfig SET ${table} = ? WHERE user_id = ?`,
                    [newsetting, userId]
                );
            }
    
            if (canUpdateAutoquarantine) {
                const newMessage = await listConfiguration(userId);
                await interaction.update(newMessage);
            }
    
        } catch (err) {
            console.error("Error updating features:", err);
            const errPayload = {
                content: `❌ Something went wrong while updating your settings.`,
                embeds: [],
                components: []
            };
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(errPayload).catch(() => {});
            } else {
                await interaction.reply({ ...errPayload, ephemeral: true }).catch(() => {});
            }
        }
    }



    async function handlecosmetics(client, interaction, params) {
  let username = interaction.customId.split('|')[1]  
  let type = interaction.values[0]
  let msg = await cosmeticmsg(username, type)
  return interaction.update(msg)
}

async function handleprofilesplit(client, interaction){
    const selectedValue = interaction.values[0];
    const [action, username, profile, sensored] = selectedValue.split("|");
    
    let sensoredvalue = sensored === '1' ? true : false;

    interaction.update(await listProfile(username, { sensored: sensoredvalue, list: "skyblock", ping: "", profile: profile }));
}

async function checkBlacklist(interaction) {
  const blacklisted = await isblacklisted(interaction.user.id);

  if (blacklisted.blacklisted) {
    const embed = new EmbedBuilder()
      .setColor('#d22b2b')
      .setDescription(`### You're blacklisted from using VinGr0ups3cur3\n\nReason: ${blacklisted.reason}`);
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return true;
  }
  return false;
}

async function handleSortAccounts(client, interaction, params) {
  const [targetUserId] = params;
  const isUserOwner = await isOwner(interaction.user.id);
  if (targetUserId && interaction.user.id !== targetUserId && !isUserOwner) {
    return interaction.reply({ content: "You do not have permission to sort these accounts.", ephemeral: true });
  }
  const effectiveUserId = interaction.user.id;
  const selectedValue = interaction.values[0];

  const existing = await client.queryParams(
    `SELECT 1 FROM settings WHERE user_id = ?`,
    [effectiveUserId]
  );

  if (existing.length > 0) {
    await client.queryParams(
      `UPDATE settings SET sortingtype = ? WHERE user_id = ?`,
      [selectedValue, effectiveUserId]
    );
  } else {
    await client.queryParams(
      `INSERT INTO settings (user_id, sortingtype) VALUES (?, ?)`,
      [effectiveUserId, selectedValue]
    );
  }

  const msg = await accountsmsg(effectiveUserId, 1); 
  await interaction.update(msg);
}

async function handlesnewbot(interaction){
    const userid = interaction.values[0].split('|')[1];
    const botnumber = interaction.values[0].split('|')[2];
    if (interaction.user.id !== userid && !(await isOwner(interaction.user.id))) {
      return interaction.reply({
        content: `Invalid permissions!`,
        ephemeral: true,
      });
    }
    if (!await access(interaction.user.id)) {
      return interaction.reply({
        content: `You don't have access anymore, please purchase a new license!`,
        ephemeral: true,
        });
      }
        await handlenewbot(interaction, userid, botnumber);
        return;
}


async function handlesshowbot(interaction){
    const userid = interaction.values[0].split('|')[1];
    const botnumber = interaction.values[0].split('|')[2];
    if (interaction.user.id !== userid && !(await isOwner(interaction.user.id))) {
      return interaction.reply({
        content: `Invalid permissions!`,
        ephemeral: true,
      });
    }
      if (!await access(interaction.user.id)) {
        return interaction.reply({
          content: `You don't have access anymore, rough!`,
          ephemeral: true,
          });
        }
      interaction.reply(await showbotmsg(userid, botnumber, userid, client))
      return;
}

module.exports = {
    handlesecureconfig,
    handlecosmetics,
    handleprofilesplit,
    checkBlacklist,
    handleSortAccounts,
    handlesnewbot,
    handlesshowbot,
    showembedsmainbot
};