const { queryParams } = require("../../../db/database");
const { watchForEmail } = require("../../../mainbot/handlers/emailHandler");
const { fetchEmails, fetchEmailDetail } = require("../emails/mailApiClient");
const { extractCode, extractOtpFromEmail, isNonOtpEmail } = require("./extractCode");
const axios = require('axios');

const EMAIL_WAIT_TIMEOUT_MS = 120000;
const CLOCK_SKEW_LOOKBACK_MS = 300000;

function parseMailTimestamp(val) {
    if (val === null || val === undefined || val === "") return 0;
    if (typeof val === "number" || /^\d+(?:\.\d+)?$/.test(String(val).trim())) {
        const num = Number(val);
        if (!Number.isFinite(num) || num <= 0) return 0;
        // Normalize Unix seconds to milliseconds
        return num < 1e12 ? num * 1000 : num;
    }
    const parsed = Date.parse(String(val));
    return Number.isFinite(parsed) ? parsed : 0;
}

async function resolveMailContent(description, getcode, subject = "", apiOtp = null) {
    if (!description && !apiOtp) return null;
    if (!getcode) return description || null;
    return extractOtpFromEmail({ subject, body: description || "", apiOtp });
}

async function checkMailApi(normalizedEmail, lookbackTime, getcode) {
    const list = await fetchEmails(normalizedEmail);
    if (!Array.isArray(list) || list.length === 0) return null;

    const recent = list
        .filter((item) => {
            const ts = parseMailTimestamp(item?.created_at);
            return !ts || ts >= lookbackTime;
        })
        .sort((a, b) => parseMailTimestamp(b?.created_at) - parseMailTimestamp(a?.created_at));

    for (const item of recent) {
        if (getcode && isNonOtpEmail(item.subject || "", "")) {
            continue;
        }

        if (item.id) {
            const detail = await fetchEmailDetail(item.id);
            if (detail) {
                const subject = detail.subject || item.subject || "";
                const body = detail.body_text || detail.body_html || subject;
                const resolved = await resolveMailContent(
                    body,
                    getcode,
                    subject,
                    detail.otp_code || item.otp_code
                );
                if (resolved) return resolved;
                continue;
            }
        }

        const resolved = await resolveMailContent(
            item.subject || "",
            getcode,
            item.subject || "",
            item.otp_code
        );
        if (resolved) return resolved;
    }

    return null;
}

async function getEmailDescription(time, secEmail, getcode = false, checkdomain = false, timeoutMs = EMAIL_WAIT_TIMEOUT_MS) {
    const effectiveTimeoutMs = Math.max(5000, Number(timeoutMs) || EMAIL_WAIT_TIMEOUT_MS);
    return new Promise((resolve) => {
        let hasResolved = false;
        let pollTimer = null;
        let apiPollTimer = null;
        let timeoutTimer = null;

        const resolveOnce = (value) => {
            if (!hasResolved) {
                hasResolved = true;
                if (pollTimer) clearTimeout(pollTimer);
                if (apiPollTimer) clearTimeout(apiPollTimer);
                if (timeoutTimer) clearTimeout(timeoutTimer);
                resolve(value);
            }
        };

        if (!secEmail || typeof secEmail !== 'string' || !secEmail.includes('@')) {
            console.log(`Invalid security email provided: ${secEmail}`);
            resolveOnce(null);
            return;
        }

        const normalizedEmail = secEmail.toLowerCase().trim();
        const domain = normalizedEmail.split("@")[1];
        const localPart = normalizedEmail.split("@")[0];

        // --- TEMP MAIL API (1SECMAIL) INTEGRATION FOR LOCAL TEST ---
        const tempDomains = ["1secmail.com", "1secmail.org", "1secmail.net", "kzccv.com", "qiott.com", "wuuvo.com", "igjys.com", "oosnx.com"];
        if (tempDomains.includes(domain)) {
            const checkTempMail = async () => {
                if (hasResolved) return;
                try {
                    const { data: messages } = await axios.get(`https://www.1secmail.com/api/v1/?action=getMessages&login=${localPart}&domain=${domain}`);
                    if (messages && messages.length > 0) {
                        const msgId = messages[0].id;
                        const { data: msgContent } = await axios.get(`https://www.1secmail.com/api/v1/?action=readMessage&login=${localPart}&domain=${domain}&id=${msgId}`);
                        const description = msgContent.textBody || msgContent.htmlBody || msgContent.subject || "";
                        const resolved = await resolveMailContent(description, getcode);
                        if (resolved) {
                            resolveOnce(resolved);
                            return;
                        }
                    }
                } catch (error) {
                    console.error("TempMail API Error:", error.message);
                }

                if (!hasResolved) pollTimer = setTimeout(checkTempMail, 3500);
            };

            checkTempMail();
            timeoutTimer = setTimeout(() => resolveOnce(null), effectiveTimeoutMs);
            return;
        }

        // --- PRODUCTION LOGIC: POLL WEB MAIL API + LOCAL SMTP/SQLITE ---
        const baseTime = Number(time) || Date.now();
        const lookbackTime = baseTime - CLOCK_SKEW_LOOKBACK_MS;

        watchForEmail(normalizedEmail, async (emailData) => {
            if (emailData.time >= lookbackTime) {
                const resolved = await resolveMailContent(
                    emailData.description || emailData.text || "",
                    getcode,
                    emailData.subject || ""
                );
                if (resolved) resolveOnce(resolved);
            }
        }, effectiveTimeoutMs);

        const pollApi = async () => {
            if (hasResolved) return;
            try {
                const result = await checkMailApi(normalizedEmail, lookbackTime, getcode);
                if (result) {
                    resolveOnce(result);
                    return;
                }
            } catch (error) {
                console.warn("[MAIL_API] Poll error:", error.message);
            }

            if (!hasResolved) {
                apiPollTimer = setTimeout(pollApi, 2000);
            }
        };

        const checkDb = async () => {
            if (hasResolved) return;
            try {
                const results = await queryParams(
                    `SELECT subject, description, time FROM emails 
                     WHERE (LOWER(receiver) = ? OR LOWER(receiver) LIKE ?) AND time >= ? 
                     ORDER BY time DESC LIMIT 1`,
                    [normalizedEmail, `${localPart}@%`, lookbackTime]
                );

                if (results && results.length > 0) {
                    const resolved = await resolveMailContent(
                        results[0].description,
                        getcode,
                        results[0].subject || ""
                    );
                    if (resolved) {
                        resolveOnce(resolved);
                        return;
                    }
                }
            } catch (error) {
                console.error("DB email check error:", error);
            }

            if (!hasResolved) {
                pollTimer = setTimeout(checkDb, 1500);
            }
        };

        pollApi();
        checkDb();
        timeoutTimer = setTimeout(() => resolveOnce(null), effectiveTimeoutMs);
    });
}

module.exports = { getEmailDescription };
