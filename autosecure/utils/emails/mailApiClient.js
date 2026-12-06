const config = require("../../../configLoader");

const DEFAULT_DOMAINS = [
    "hotwar.asia",
    "thapcamstore.click",
    "phatndt.fun",
    "arychi.xyz",
    "donuttsmp.store",
    "hotwar.top"
];

const API_BASE_URL = (
    process.env.MAIL_API_URL || 
    config?.mailApi?.url || 
    "https://mail.hotwar.asia"
).replace(/\/+$/, "");

const API_KEY = (
    process.env.MAIL_API_KEY ||
    config?.mailApi?.apiKey ||
    ""
).trim();

if (!API_KEY) {
    console.warn("[MAIL_API] MAIL_API_KEY is not configured. Authenticated Mail API operations will be disabled until MAIL_API_KEY is set in .env.");
}

let cachedDomains = null;
let lastDomainsFetch = 0;
const DOMAINS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Fetch active domains from mail API with in-memory caching.
 * Falls back to DEFAULT_DOMAINS on any network or parsing error.
 */
async function getAvailableDomains() {
    if (Array.isArray(config.domains) && config.domains.length > 0) {
        return config.domains.map(d => String(d).trim().toLowerCase()).filter(Boolean);
    }

    const now = Date.now();
    if (cachedDomains && (now - lastDomainsFetch < DOMAINS_CACHE_TTL)) {
        return cachedDomains;
    }

    if (!API_KEY) {
        cachedDomains = (config.domains && config.domains.length > 0) ? config.domains : DEFAULT_DOMAINS;
        lastDomainsFetch = now;
        return cachedDomains;
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);

        const res = await fetch(`${API_BASE_URL}/api/domains`, {
            method: "POST",
            headers: {
                "x-api-key": API_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({}),
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (res.ok) {
            const data = await res.json();
            if (data?.success && Array.isArray(data.domains) && data.domains.length > 0) {
                cachedDomains = data.domains.map(d => String(d).trim().toLowerCase());
                lastDomainsFetch = now;
                return cachedDomains;
            }
        }
    } catch (err) {
        // Silently fall back to predefined domains
    }

    cachedDomains = (config.domains && config.domains.length > 0) ? config.domains : DEFAULT_DOMAINS;
    lastDomainsFetch = now;
    return cachedDomains;
}

let domainRotationCounter = 0;

/**
 * Rotates strictly across active configured domains in round-robin sequence.
 */
async function getRotatedDomain() {
    const domains = await getAvailableDomains();
    const list = (domains && domains.length > 0) ? domains : DEFAULT_DOMAINS;
    const selected = list[domainRotationCounter % list.length];
    domainRotationCounter = (domainRotationCounter + 1) % list.length;
    return selected;
}

/**
 * Selects next domain in active rotation sequence.
 */
async function getRandomDomain() {
    return getRotatedDomain();
}

/**
 * Create a new security mailbox on mail.hotwar.asia
 * @param {Object} options
 * @param {string} options.prefix - Prefix for the email address
 * @param {string} [options.domain] - Optional specific domain. If not specified or 'rotate'/'xoay', rotates among active configured domains.
 * @param {string} options.password - Password for the mailbox
 * @returns {Promise<{success: boolean, email: string, domain: string, password: string}>}
 */
async function createSecurityMailbox({ prefix, domain, password }) {
    const cleanPrefix = String(prefix || "user").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    const available = await getAvailableDomains();
    const validDomains = (available && available.length > 0)
        ? available.map(d => String(d).toLowerCase().trim())
        : DEFAULT_DOMAINS;

    let targetDomain = domain ? String(domain).trim().toLowerCase() : null;

    // Strict check: only allow configured/API-active domains; rotate when empty/rotate/unknown
    if (!targetDomain || targetDomain.includes("rotate") || targetDomain.includes("xoay") || !validDomains.includes(targetDomain)) {
        targetDomain = await getRotatedDomain();
    }

    const pass = password || "pass" + Math.floor(100000 + Math.random() * 900000);

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);

        const res = await fetch(`${API_BASE_URL}/api/mails/custom_create`, {
            method: "POST",
            headers: {
                "x-api-key": API_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                prefix: cleanPrefix,
                domain: targetDomain,
                password: pass
            }),
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (res.ok) {
            const data = await res.json();
            if (data?.success && data.email) {
                return {
                    success: true,
                    email: data.email.toLowerCase().trim(),
                    domain: targetDomain,
                    password: pass,
                    fromApi: true
                };
            }
        }
    } catch (err) {
        console.warn(`[MAIL_API] custom_create request failed (${err.message}). Using fallback local address.`);
    }

    // Resilient fallback: Construct the email directly with the selected rotated domain
    return {
        success: true,
        email: `${cleanPrefix}@${targetDomain}`.toLowerCase(),
        domain: targetDomain,
        password: pass,
        fromApi: false
    };
}

/**
 * Fetch up to 50 latest emails for a specific mailbox from the web API.
 * @param {string} email
 * @returns {Promise<Array>}
 */
async function fetchEmails(email) {
    if (!email || typeof email !== "string") return [];
    const normalizedEmail = email.toLowerCase().trim();

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        const res = await fetch(`${API_BASE_URL}/api/mails/list`, {
            method: "POST",
            headers: {
                "x-api-key": API_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                email: normalizedEmail
            }),
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) return data;
            if (Array.isArray(data?.mails)) return data.mails;
            if (Array.isArray(data?.emails)) return data.emails;
            if (Array.isArray(data?.data)) return data.data;
        } else {
            console.warn(`[MAIL_API] fetchEmails HTTP ${res.status} for ${normalizedEmail}`);
        }
    } catch (err) {
        console.warn(`[MAIL_API] fetchEmails error for ${email}:`, err.message);
    }

    return [];
}

/**
 * Fetch full details of an email by its ID (including HTML, body_text, and extracted OTP).
 * @param {number|string} id
 * @returns {Promise<Object|null>}
 */
async function fetchEmailDetail(id) {
    if (!id) return null;

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);

        const res = await fetch(`${API_BASE_URL}/api/mails/detail`, {
            method: "POST",
            headers: {
                "x-api-key": API_KEY,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ id: Number(id) }),
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (res.ok) {
            const data = await res.json();
            if (data && data.id) {
                return data;
            }
        }
    } catch (err) {
        console.warn(`[MAIL_API] fetchEmailDetail error for ID ${id}:`, err.message);
    }

    return null;
}

function getValidDomains() {
    if (Array.isArray(config.domains) && config.domains.length > 0) {
        return config.domains.map(d => String(d).trim().toLowerCase()).filter(Boolean);
    }
    return [...DEFAULT_DOMAINS];
}

function getRotateDomainLabel() {
    const count = getValidDomains().length;
    return `Rotate (${count} ${count === 1 ? "Domain" : "Domains"})`;
}

module.exports = {
    DEFAULT_DOMAINS,
    API_BASE_URL,
    getValidDomains,
    getRotateDomainLabel,
    getAvailableDomains,
    getRandomDomain,
    getRotatedDomain,
    createSecurityMailbox,
    fetchEmails,
    fetchEmailDetail
};
