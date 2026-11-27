const { EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle } = require('discord.js');
const { bancheck } = require('./bancheck');
const { queryParams } = require('../../../db/database');
const generate = require('../generate');
const { createOwnedAction, isValidSnowflake } = require('../security/authz');

function formatDuration(unbanTime) {
  if (!unbanTime) return 'Unknown';
  if (unbanTime === 'never') return 'Permanent';
  const diffSec = Math.max(0, Math.floor(Number(unbanTime) - Date.now() / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const dur = days > 0 ? (hours > 0 ? `${days}d ${hours}h` : `${days}d`) : `${Math.max(1, hours)}h`;
  return `${dur} (<t:${Math.floor(unbanTime)}:R>)`;
}

function formatStatusField(result) {
  if (!result) {
    return { status: '⚪ Not Checked', details: 'Skipped' };
  }

  if (result.banReason === 'invalid_token') {
    return { status: '❌ Invalid SSID', details: 'SSID is invalid or expired.' };
  }

  if (
    result.status === 'ERROR' ||
    result.status === 'UNKNOWN' ||
    (typeof result.ban === 'string' && result.ban.startsWith("Couldn't check ban:"))
  ) {
    return {
      status: '🟡 Check Failed',
      details: `\`${result.banReason || 'Connection error'}\``
    };
  }

  if (result.ban === true) {
    const lines = [
      `• **Duration:** ${formatDuration(result.unbanTime)}`,
      `• **Reason:** \`${result.banReason || 'Unknown'}\``
    ];
    if (result.banId) lines.push(`• **Ban ID:** \`${result.banId.toUpperCase()}\``);
    return { status: '🔴 Banned', details: lines.join('\n') };
  }

  if (result.ban === false) {
    return { status: '🟢 Unbanned', details: 'Clean — can join' };
  }

  return {
    status: '🟡 Unknown',
    details: `\`${result.banReason || 'Unable to determine'}\``
  };
}

async function storeCheckbanAction(ssid, ownerId) {
  if (!isValidSnowflake(String(ownerId || ""))) {
    return null;
  }
  const actionId = generate(32);
  try {
    await createOwnedAction(queryParams, {
      id: actionId,
      action: `checkbanmc|${ssid}`,
      ownerId: String(ownerId)
    });
  } catch (e) {
    console.error('[BANCHECK_MSG] Error storing checkban action:', e.message);
    return null;
  }
  return actionId;
}

async function buildAppealButton(ssid, ownerId) {
  if (!isValidSnowflake(String(ownerId || ""))) {
    return null;
  }
  try {
    const id = generate(32);
    await createOwnedAction(queryParams, {
      id,
      action: `appeal|${ssid}`,
      ownerId: String(ownerId)
    });
    return new ButtonBuilder()
      .setCustomId(`appeal|${id}`)
      .setLabel('Appeal Hypixel Ban')
      .setStyle(ButtonStyle.Danger);
  } catch (e) {
    console.error('[BANCHECK_MSG] Error generating appeal action:', e.message);
    return null;
  }
}

module.exports = async function bancheckmsg(ssid, targetServer = 'both', ownerId = null, options = {}) {
  if (!ssid || ssid.length < 8) {
    return {
      embeds: [
        new EmbedBuilder()
          .setColor(0xff4757)
          .setTitle('Invalid SSID')
          .setDescription('Please provide a valid SSID (minimum 8 characters).')
      ],
      components: []
    };
  }

  const result = await bancheck(ssid, targetServer, options);
  const username = result.username || 'Unknown';
  const avatarUrl = username !== 'Unknown'
    ? `https://visage.surgeplay.com/bust/${encodeURIComponent(username)}.png?y=-40`
    : null;

  if (result.banReason === 'invalid_token') {
    const invalidEmbed = new EmbedBuilder()
      .setColor(0xff4757)
      .setTitle('Invalid SSID')
      .setDescription('The provided SSID is invalid or has expired.');
    if (avatarUrl) invalidEmbed.setThumbnail(avatarUrl);
    return { embeds: [invalidEmbed], components: [] };
  }

  const actionRow = new ActionRowBuilder();

  if (targetServer === 'both' || targetServer === 'all') {
    const hpx = result.hypixel;
    const donut = result.donut;
    const mcpvp = result.mcpvp;

    const isAnyBanned = hpx?.ban === true || donut?.ban === true || mcpvp?.ban === true;
    const isAllClean = hpx?.ban === false && donut?.ban === false && mcpvp?.ban === false;

    const hpxFmt = formatStatusField(hpx);
    const donutFmt = formatStatusField(donut);
    const mcpvpFmt = formatStatusField(mcpvp);

    const embed = new EmbedBuilder()
      .setTitle(`Ban Status — ${username}`)
      .setColor(isAnyBanned ? 0xff4757 : (isAllClean ? 0x2ed573 : 0xffa502))
      .addFields(
        { name: `Hypixel • ${hpxFmt.status}`, value: hpxFmt.details, inline: true },
        { name: `DonutSMP • ${donutFmt.status}`, value: donutFmt.details, inline: true },
        { name: `MCPVP • ${mcpvpFmt.status}`, value: mcpvpFmt.details, inline: true }
      )
      .setFooter({ text: `UUID: ${result.uuid || 'Unknown'}` })
      .setTimestamp();

    if (avatarUrl) embed.setThumbnail(avatarUrl);

    const actionId = await storeCheckbanAction(ssid, ownerId);
    if (actionId) {
      actionRow.addComponents(
        new ButtonBuilder().setCustomId(`checkbanmc|${actionId}|both`).setLabel('Refresh').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`checkbanmc|${actionId}|hypixel`).setLabel('Hypixel').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`checkbanmc|${actionId}|donut`).setLabel('DonutSMP').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`checkbanmc|${actionId}|mcpvp`).setLabel('MCPVP').setStyle(ButtonStyle.Primary)
      );
    }

    if (hpx?.ban === true && hpx?.unbanTime === 'never') {
      const appealBtn = await buildAppealButton(ssid, ownerId);
      if (appealBtn) actionRow.addComponents(appealBtn);
    }

    return { embeds: [embed], components: actionRow.components.length ? [actionRow] : [] };
  }

  const serverNames = { hypixel: 'Hypixel', donut: 'DonutSMP', mcpvp: 'MCPVP' };
  const serverName = serverNames[targetServer] || 'Hypixel';
  const fmt = formatStatusField(result);

  const color = result.ban === true ? 0xff4757 : (result.ban === false ? 0x2ed573 : 0xffa502);
  const embed = new EmbedBuilder()
    .setTitle(`${serverName} Ban Status — ${username}`)
    .setColor(color)
    .setFooter({ text: `UUID: ${result.uuid || 'Unknown'}` })
    .setTimestamp();

  if (avatarUrl) embed.setThumbnail(avatarUrl);

  if (result.ban === true) {
    embed.addFields(
      { name: 'Status', value: '🔴 Banned', inline: true },
      { name: 'Duration', value: formatDuration(result.unbanTime), inline: true },
      { name: 'Reason', value: `\`${result.banReason || 'Unknown'}\``, inline: true }
    );
    if (result.banId) {
      embed.addFields({ name: 'Ban ID', value: `\`${result.banId.toUpperCase()}\``, inline: true });
    }
    if (targetServer === 'hypixel' && result.unbanTime === 'never') {
      const appealBtn = await buildAppealButton(ssid, ownerId);
      if (appealBtn) actionRow.addComponents(appealBtn);
    }
  } else {
    embed.addFields(
      { name: 'Status', value: fmt.status, inline: true },
      { name: 'Details', value: fmt.details, inline: true }
    );
  }

  const singleActionId = await storeCheckbanAction(ssid, ownerId);
  if (singleActionId) {
    actionRow.addComponents(
      new ButtonBuilder().setCustomId(`checkbanmc|${singleActionId}|both`).setLabel('All Servers').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`checkbanmc|${singleActionId}|hypixel`).setLabel('Hypixel').setStyle(targetServer === 'hypixel' ? ButtonStyle.Secondary : ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`checkbanmc|${singleActionId}|donut`).setLabel('DonutSMP').setStyle(targetServer === 'donut' ? ButtonStyle.Secondary : ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`checkbanmc|${singleActionId}|mcpvp`).setLabel('MCPVP').setStyle(targetServer === 'mcpvp' ? ButtonStyle.Secondary : ButtonStyle.Primary)
    );
  }

  return { embeds: [embed], components: actionRow.components.length ? [actionRow] : [] };
};
