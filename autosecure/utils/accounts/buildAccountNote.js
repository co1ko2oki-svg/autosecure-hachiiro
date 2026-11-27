function formatShortBanDuration(banObj) {
    if (!banObj) return "";
    const unbanTime = banObj.unbanTime;
    if (unbanTime === "never") return "perm";
    if (typeof unbanTime === "number" && !isNaN(unbanTime) && unbanTime > 0) {
        const diffSec = Math.max(0, Math.floor(unbanTime - Date.now() / 1000));
        const days = Math.floor(diffSec / 86400);
        const hours = Math.floor((diffSec % 86400) / 3600);
        if (days > 0) return `${days}d`;
        if (hours > 0) return `${hours}h`;
        return `${Math.max(1, Math.floor(diffSec / 60))}m`;
    }
    return "";
}

function buildBanSummary(acc) {
    const bans = [];
    if (acc?.ban === true) {
        const dur = formatShortBanDuration(acc.banHypixel);
        bans.push(dur ? `banned hypixel ${dur}` : "banned hypixel");
    }
    if (acc?.donutBan === true) {
        const dur = formatShortBanDuration(acc.banDonut);
        bans.push(dur ? `banned donut ${dur}` : "banned donut");
    }
    if (acc?.mcpvpBan === true) {
        const dur = formatShortBanDuration(acc.banMcpvp);
        bans.push(dur ? `banned mcpvp ${dur}` : "banned mcpvp");
    }
    return bans.join(", ");
}

const INACTIVE_SECRET_VALUES = new Set([
    "",
    "disabled",
    "option is disabled.",
    "failed to add",
    "none",
    "not set",
    "n/a"
]);

function buildAccountNote({ acc = null, extra = null, mc = null, secretkey = null } = {}) {
    const notes = [];

    const liveBans = acc ? buildBanSummary(acc) : "";
    const banStr = liveBans || (extra?.baninfo ? String(extra.baninfo).trim() : "");
    if (banStr) {
        notes.push(banStr);
    }

    const leftFam = extra?.leftfamily ? String(extra.leftfamily).trim() : "";
    const rawFam = extra?.family ? String(extra.family).trim() : "";
    if (leftFam === "False" || leftFam.toLowerCase().includes("failed")) {
        notes.push("family");
    } else if (leftFam === "True") {
        notes.push("family (left)");
    } else if (
        rawFam &&
        !rawFam.includes("No members found") &&
        !rawFam.includes("Error") &&
        rawFam.toLowerCase() !== "none"
    ) {
        notes.push("family");
    }

    const mcVal = String(mc || acc?.mc || "").toLowerCase();
    if (mcVal === "gamepass") {
        notes.push("gamepass");
    }

    const secVal = String(secretkey || acc?.secretkey || "").trim().toLowerCase();
    if (secVal && !INACTIVE_SECRET_VALUES.has(secVal)) {
        notes.push("2fa");
    }

    const joined = notes.join(" , ").replace(/\|/g, "/").trim();
    return joined || "clean";
}

module.exports = {
    buildBanSummary,
    buildAccountNote
};
