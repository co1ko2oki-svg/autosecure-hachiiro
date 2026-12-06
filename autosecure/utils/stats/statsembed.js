const getembedautosec = require("../responses/getembedsautosec");
const { EmbedBuilder } = require("discord.js");
const short = require("short-number");

const safeShort = (n) => {
    const num = typeof n === "number" ? n : Number(n);
    if (isNaN(num)) return "0";
    return short(num);
};

function formatBanDuration(banObj) {
    if (!banObj) return null;
    const unbanTime = banObj.unbanTime;
    if (unbanTime === "never") return "Permanent";
    if (typeof unbanTime === "number" && !isNaN(unbanTime) && unbanTime > 0) {
        const diffSec = Math.max(0, Math.floor(unbanTime - Date.now() / 1000));
        const days = Math.floor(diffSec / 86400);
        const hours = Math.floor((diffSec % 86400) / 3600);
        const mins = Math.floor((diffSec % 3600) / 60);
        if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
        if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
        return `${Math.max(1, mins)}m`;
    }
    if (banObj.banTimeFormatted && banObj.banTimeFormatted !== "Unknown duration") {
        return banObj.banTimeFormatted;
    }
    return null;
}

function formatBannedFieldValue(reason, banObj) {
    const duration = formatBanDuration(banObj);
    const parts = ["Banned"];
    if (duration) parts.push(`• ${duration}`);
    if (reason && reason !== "banned" && reason !== "unknown") parts.push(`(${reason})`);
    return parts.join(" ").slice(0, 1024);
}

function buildBanFields(acc) {
    const fields = [];
    if (acc?.ban === true) {
        fields.push({
            name: "Hypixel Ban",
            value: formatBannedFieldValue(acc?.banReason, acc?.banHypixel),
            inline: true
        });
    }
    if (acc?.donutBan === true) {
        fields.push({
            name: "DonutSMP Ban",
            value: formatBannedFieldValue(acc?.donutBanReason, acc?.banDonut),
            inline: true
        });
    }
    if (acc?.mcpvpBan === true) {
        fields.push({
            name: "MCPVP Ban",
            value: formatBannedFieldValue(acc?.mcpvpBanReason, acc?.banMcpvp),
            inline: true
        });
    }

    if (fields.length === 0 && (acc?.banchecked || acc?.donutBanchecked || acc?.mcpvpBanchecked)) {
        const fmt = (val) => val === false ? "Clean" : (typeof val === "string" && val.startsWith("Couldn't check ban:") ? "Failed" : "-");
        const allClean = acc?.ban === false && acc?.donutBan === false && acc?.mcpvpBan === false;
        fields.push({
            name: "Ban Status",
            value: allClean
                ? "Unbanned (All)"
                : `HPX: ${fmt(acc?.ban)} | Donut: ${fmt(acc?.donutBan)} | MCPVP: ${fmt(acc?.mcpvpBan)}`,
            inline: allClean
        });
    }

    return fields;
}

async function statsembed(client, acc, interaction) {
    const raw = await getembedautosec(client, "statsmsg", acc, interaction);

    let embed = raw;
    const banFields = buildBanFields(acc);

    if (raw && Array.isArray(raw.fields) && raw.fields.length > 0) {
        if (acc.newName && acc.newName !== "No Minecraft!") {
            const encodedName = encodeURIComponent(acc.newName);
            embed.thumbnail = {
                url: `https://visage.surgeplay.com/bust/${encodedName}.png?y=-40&quality=lossless`
            };
        }

        if (banFields.length > 0 && !embed.fields.some(f => /ban/i.test(f.name || ""))) {
            embed.fields = [...embed.fields, ...banFields];
        }
    } else {
        const sbProfile = acc?.stats?.skyblock?.find(p => p.current) || acc?.stats?.skyblock?.[0] || {};
        const bedwars = acc?.stats?.bedwars || {};

        embed = new EmbedBuilder()
            .setColor(11716576)
            .addFields(
                { name: "Donut Money", value: `${safeShort(acc?.donut?.money || 0)}`, inline: true },
                { name: "Donut Playtime", value: `${acc?.donut?.playtime || "0m"}`, inline: true },
                { name: "Donut Shards", value: `${safeShort(acc?.donut?.shards || 0)}`, inline: true },
                { name: "Hypixel Rank", value: `${acc?.stats?.rank || "None"}`, inline: true },
                { name: "Skyblock Net.", value: `${safeShort(sbProfile.networth || 0)}`, inline: true },
                { name: "Bedwars Stars", value: `${bedwars.level || 0}`, inline: true }
            );

        if (acc.newName && acc.newName !== "No Minecraft!") {
            const encodedName = encodeURIComponent(acc.newName);
            embed.setThumbnail(`https://visage.surgeplay.com/bust/${encodedName}.png?y=-40&quality=lossless`);
        }

        if (banFields.length > 0) {
            embed.addFields(...banFields);
        }
    }

    return { embeds: [embed] };
}

module.exports = statsembed;
