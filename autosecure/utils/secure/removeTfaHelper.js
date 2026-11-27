const HttpClient = require("../process/HttpClient");
const disableTfa = require("./disableTfa");
const { getSecurityProofsRaw } = require("./securityInformation");
const login = require("./login");
const getCookies = require("./getCookies");
const polishHost = require("./polishHost");
const generateotp = require("./codefromsecret");

const IGNORED_SECRET_VALUES = new Set([
    "",
    "disabled",
    "option is disabled.",
    "failed to add",
    "none",
    "n/a"
]);

/**
 * Remove Two-Factor Authentication (2FA/TFA) from a Microsoft account
 * using either an existing MSAUTH cookie or Email + Password (+ optional TOTP secret).
 */
async function removeTfa({ msauth = null, email = null, password = null, secretKey = null } = {}) {
    let activeMsauth = msauth ? String(msauth).trim() : null;

    if (!activeMsauth && email && password && password !== "unauthed" && password !== "Not set") {
        const cleanSecret = secretKey ? String(secretKey).trim() : "";
        const hasValidSecret = cleanSecret && !IGNORED_SECRET_VALUES.has(cleanSecret.toLowerCase());

        let loginPayload = { email: String(email).trim(), pw: String(password) };
        if (hasValidSecret) {
            const totp = await generateotp(cleanSecret).catch(() => null);
            if (totp?.otp) {
                loginPayload.otp = totp.otp;
            }
        }

        const host = await login(loginPayload, null).catch(() => null);
        if (host === "tfa") {
            return {
                success: false,
                alreadyDisabled: false,
                msauth: null,
                error: "Account requires 2FA to sign in. Provide a valid 2FA Secret Key or MSAUTH cookie."
            };
        }

        if (host) {
            try {
                const cookies = await getCookies();
                activeMsauth = cookies?.[1] ? await polishHost(host, cookies[1]) : host;
            } catch {
                activeMsauth = host;
            }
        }
    }

    if (!activeMsauth) {
        return {
            success: false,
            alreadyDisabled: false,
            msauth: null,
            error: "Missing or invalid session. Provide an MSAUTH cookie or valid Email + Password."
        };
    }

    const axios = new HttpClient(true);
    axios.setCookie(`__Host-MSAAUTH=${activeMsauth}; Domain=.live.com; Path=/`);
    axios.setCookie(`__Host-MSAAUTHP=${activeMsauth}; Domain=.live.com; Path=/`);

    const proofs = await getSecurityProofsRaw(axios).catch(() => null);
    if (!proofs?.raw || Object.keys(proofs.raw).length === 0) {
        return {
            success: false,
            alreadyDisabled: false,
            msauth: activeMsauth,
            error: "Could not load Microsoft security proofs (session expired or invalid MSAUTH)."
        };
    }

    const isTfaEnabled = proofs.twoStepVerification === true || proofs.raw?.tfaEnabled === 1;
    if (!isTfaEnabled) {
        return {
            success: true,
            alreadyDisabled: true,
            msauth: activeMsauth,
            error: null
        };
    }

    const mutation = await disableTfa(axios, proofs.canary || null);
    const verified = await getSecurityProofsRaw(axios).catch(() => null);
    const stillEnabled = verified?.twoStepVerification === true || verified?.raw?.tfaEnabled === 1;

    if (!mutation || stillEnabled) {
        return {
            success: false,
            alreadyDisabled: false,
            msauth: activeMsauth,
            error: "Microsoft did not remove Two-Step Verification. Please verify the session and try again."
        };
    }

    return {
        success: true,
        alreadyDisabled: false,
        msauth: activeMsauth,
        error: null
    };
}

module.exports = { removeTfa };
