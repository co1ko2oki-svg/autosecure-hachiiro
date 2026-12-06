/**
 * Anti-SSRF & Strict External URL Validation Guard
 * Ensures postserver and Discord webhook URLs only target safe, public endpoints.
 */

const dns = require('dns');
const net = require('net');
const { isPublicIp } = require('./clientIp');

const DISCORD_WEBHOOK_RE = /^https:\/\/(canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d{17,20}\/[\w-]{20,}$/;

/**
 * Validates that a URL is a strict HTTPS Discord webhook endpoint.
 * @param {string} rawUrl
 * @returns {boolean}
 */
function isValidDiscordWebhookUrl(rawUrl) {
    return typeof rawUrl === 'string' && DISCORD_WEBHOOK_RE.test(rawUrl.trim());
}

/**
 * Validates that a URL is HTTPS, has no embedded credentials,
 * is not a local/internal hostname, and resolves strictly to public IPs.
 * @param {string} rawUrl
 * @returns {Promise<boolean>}
 */
async function isSafeExternalHttpsUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;

    try {
        const u = new URL(trimmed);
        if (u.protocol !== 'https:') return false;
        if (u.username || u.password) return false;

        const hostname = (u.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
        if (!hostname) return false;
        if (
            hostname === 'localhost' ||
            hostname.endsWith('.local') ||
            hostname.endsWith('.internal')
        ) {
            return false;
        }

        if (net.isIP(hostname)) {
            return isPublicIp(hostname);
        }

        const records = await dns.promises.lookup(hostname, { all: true });
        if (!Array.isArray(records) || records.length === 0) return false;
        return records.every(r => r && r.address && isPublicIp(r.address));
    } catch {
        return false;
    }
}

module.exports = {
    DISCORD_WEBHOOK_RE,
    isValidDiscordWebhookUrl,
    isSafeExternalHttpsUrl
};
