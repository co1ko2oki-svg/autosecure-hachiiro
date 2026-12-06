const { queryParams } = require("../../../db/database");
const isOwner = require("../../../db/isOwner");

const DEFAULT_ACTION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const SENSITIVE_ACTION_TYPES = new Set([
    "copyText",
    "copyrec",
    "finishrec",
    "recsecure",
    "securedata",
    "ssid",
    "phonessid",
    "refreshssid",
    "minecraftssid",
    "minecraftmpenable",
    "minecraftmpdisable",
    "optifinecape",
    "checkbanmc",
    "quarantinemc",
    "appeal",
    "tfa",
    "auth",
    "changepostservermodal"
]);

function isValidSnowflake(id) {
    return typeof id === "string" && /^\d{17,20}$/.test(id.trim());
}

/**
 * Create an owned, time-bounded action record in the `actions` table.
 */
async function createOwnedAction(dbExec, { id, action, ownerId, ttlMs = DEFAULT_ACTION_TTL_MS }) {
    if (!id || !action) {
        throw new Error("[AUTHZ] Cannot create action without id and action payload.");
    }
    if (!isValidSnowflake(String(ownerId || ""))) {
        throw new Error("[AUTHZ] Cannot create sensitive action without a valid ownerId.");
    }

    const exec = typeof dbExec === "function" ? dbExec : queryParams;
    const now = Date.now();
    const expiresAt = ttlMs && ttlMs > 0 ? now + ttlMs : null;
    const cleanOwner = String(ownerId).trim();

    try {
        await exec(
            `INSERT INTO actions (id, action, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
            [id, action, cleanOwner, now, expiresAt]
        );
    } catch (err) {
        // Fallback if called on an unmigrated table missing new columns
        if (err && String(err.message || "").includes("no column named")) {
            await exec(`INSERT INTO actions (id, action) VALUES (?, ?)`, [id, action]);
        } else {
            throw err;
        }
    }
}

/**
 * Check whether `requesterId` can act on resources belonging to `ownerId`.
 * Default-deny: returns false if ownership cannot be verified.
 */
async function isUserAuthorizedForOwner(client, requesterId, ownerId, requiredChildCols = ["viewaccounts", "admin"], dbExec = queryParams) {
    const reqId = String(requesterId || "").trim();
    const ownId = String(ownerId || "").trim();

    if (!isValidSnowflake(reqId)) return false;
    if (await isOwner(reqId)) return true;
    if (!isValidSnowflake(ownId)) return false;
    if (reqId === ownId) return true;

    // Sub-user permission lookup scoped strictly to `ownId` (and child bot owner if applicable)
    const botOwnerId = client?.username ? String(client.username).trim() : null;
    const lookupOwner = botOwnerId && botOwnerId === ownId ? botOwnerId : ownId;
    const exec = typeof dbExec === "function" ? dbExec : queryParams;

    try {
        const rows = await exec(
            `SELECT * FROM users WHERE user_id = ? AND child = ?`,
            [lookupOwner, reqId]
        );
        if (Array.isArray(rows) && rows.length > 0) {
            const row = rows[0];
            if (row.admin === 1) return true;
            for (const col of requiredChildCols) {
                if (row[col] === 1) return true;
            }
        }
    } catch (err) {
        console.error("[AUTHZ] Error verifying child permissions:", err.message);
        return false;
    }

    return false;
}

/**
 * Verify that `requesterId` owns or has permission to access account `uid`.
 */
async function isAccountAuthorized(client, requesterId, uid, explicitOwnerId = null, requiredChildCols = ["viewaccounts", "admin"], dbExec = queryParams) {
    const reqId = String(requesterId || "").trim();
    const cleanUid = String(uid || "").trim();
    if (!isValidSnowflake(reqId) || !cleanUid) return false;
    if (await isOwner(reqId)) return true;

    const exec = typeof dbExec === "function" ? dbExec : queryParams;

    try {
        const ownersRows = await exec(`SELECT user_id FROM accountsbyuser WHERE uid = ?`, [cleanUid]);
        if (Array.isArray(ownersRows) && ownersRows.length > 0) {
            for (const row of ownersRows) {
                if (await isUserAuthorizedForOwner(client, reqId, row.user_id, requiredChildCols, exec)) {
                    return true;
                }
            }
            return false;
        }
    } catch (err) {
        console.error("[AUTHZ] Error verifying account ownership:", err.message);
        return false;
    }

    if (explicitOwnerId && isValidSnowflake(String(explicitOwnerId))) {
        return await isUserAuthorizedForOwner(client, reqId, explicitOwnerId, requiredChildCols, exec);
    }

    return false;
}

function extractLegacyOwnerId(actionType, parts) {
    if ((actionType === "copyText" || actionType === "downloadacc") && parts.length >= 10 && isValidSnowflake(parts[1])) {
        return parts[1].trim();
    }
    if ((actionType === "copyrec" || actionType === "recsecure" || actionType === "downloadrec") && parts.length >= 6 && isValidSnowflake(parts[1])) {
        return parts[1].trim();
    }
    return null;
}

/**
 * Validate action existence, expiration, expected type, and strict ownership.
 */
async function assertActionOwner(client, interactionOrUserId, actionId, options = {}) {
    const {
        expectedType = null,
        requiredChildCols = ["viewaccounts", "admin"],
        dbExec = queryParams
    } = options;

    const requesterId = typeof interactionOrUserId === "string"
        ? interactionOrUserId
        : interactionOrUserId?.user?.id;

    if (!isValidSnowflake(String(requesterId || ""))) {
        return { ok: false, code: "INVALID_USER", reason: "Unauthorized user." };
    }

    if (!actionId || typeof actionId !== "string" || actionId.trim().length < 8) {
        return { ok: false, code: "INVALID_ACTION_ID", reason: "Invalid action identifier." };
    }

    const exec = typeof dbExec === "function" ? dbExec : queryParams;
    let rows;
    try {
        rows = await exec(
            `SELECT id, action, owner_id, created_at, expires_at FROM actions WHERE id = ?`,
            [actionId.trim()]
        );
    } catch (err) {
        // Fallback query if table has not yet migrated
        try {
            rows = await exec(`SELECT id, action FROM actions WHERE id = ?`, [actionId.trim()]);
        } catch (innerErr) {
            console.error("[AUTHZ] Failed to query actions table:", innerErr.message);
            return { ok: false, code: "DB_ERROR", reason: "Authorization check failed." };
        }
    }

    if (!Array.isArray(rows) || rows.length === 0) {
        return { ok: false, code: "NOT_FOUND", reason: "Action not found or expired." };
    }

    const row = rows[0];
    const now = Date.now();
    if (row.expires_at !== undefined && row.expires_at !== null && Number(row.expires_at) > 0 && now > Number(row.expires_at)) {
        exec(`DELETE FROM actions WHERE id = ?`, [row.id]).catch(() => {});
        return { ok: false, code: "EXPIRED", reason: "This action has expired. Please generate a new one." };
    }

    const parts = String(row.action || "").split("|");
    const actionType = parts[0];

    if (expectedType) {
        const allowed = Array.isArray(expectedType) ? expectedType : [expectedType];
        if (!allowed.includes(actionType)) {
            return { ok: false, code: "TYPE_MISMATCH", reason: "Action type mismatch." };
        }
    }

    const ownerFromCol = row.owner_id && isValidSnowflake(String(row.owner_id)) ? String(row.owner_id).trim() : null;
    const ownerId = ownerFromCol || extractLegacyOwnerId(actionType, parts);

    // Default-deny legacy/unowned actions (never trust ephemeral/DM or client.username fallback)
    if (!ownerId) {
        return {
            ok: false,
            code: "UNOWNED_LEGACY",
            reason: "This legacy action has no verified owner and is disabled for security."
        };
    }

    const authorized = await isUserAuthorizedForOwner(client, requesterId, ownerId, requiredChildCols, exec);
    if (!authorized) {
        return {
            ok: false,
            code: "FORBIDDEN",
            reason: "You are not authorized to access this resource."
        };
    }

    return {
        ok: true,
        action: row.action,
        parts,
        actionType,
        ownerId,
        createdAt: row.created_at || null,
        expiresAt: row.expires_at || null
    };
}

module.exports = {
    DEFAULT_ACTION_TTL_MS,
    SENSITIVE_ACTION_TYPES,
    isValidSnowflake,
    createOwnedAction,
    isUserAuthorizedForOwner,
    isAccountAuthorized,
    assertActionOwner
};
