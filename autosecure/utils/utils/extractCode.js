const NON_OTP_SUBJECT_PATTERNS = [
    /security\s+confirmation/i,
    /security\s+alert/i,
    /password\s+(?:was\s+|has\s+been\s+)?changed/i,
    /password\s+reset/i,
    /primary\s+alias/i,
    /alias\s+(?:was\s+|has\s+been\s+)?(?:added|removed|changed)/i,
    /security\s+info\s+(?:was\s+|has\s+been\s+)?(?:added|removed|deleted|changed)/i,
    /unusual\s+sign-?in/i,
    /new\s+sign-?in/i,
    /recovery\s+code/i,
    /two-step\s+verification/i,
    /automatic\s+replies/i
];

const EXPLICIT_OTP_PHRASE_PATTERNS = [
    /(?:single-use\s+code|security\s+code|verification\s+code|one-time\s+(?:code|passcode)|passcode|mã\s+xác\s+(?:nhận|minh)|mã\s+otp|your\s+code)\s*(?:is)?\s*[:\-]?\s*(\d{6,7})\b/i,
    /(?:use\s+(?:the\s+following\s+)?(?:code|security\s+code|verification\s+code)|enter\s+this\s+code)\s*[:\-]?\s*(\d{6,7})\b/i
];

const NON_OTP_BODY_PATTERNS = [
    /you\s+have\s+changed\s+your\s+primary\s+alias/i,
    /your\s+password\s+(?:was|has\s+been)\s+changed/i,
    /security\s+info\s+(?:was|has\s+been)\s+(?:added|removed|deleted)/i,
    /if\s+you\s+made\s+this\s+change,\s*you\s+don't\s+need\s+to\s+do\s+anything/i
];

function htmlToReadableText(raw) {
    if (!raw || typeof raw !== "string") return "";
    return raw
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
}

function sanitizeTextForOtp(raw) {
    if (!raw || typeof raw !== "string") return "";
    return htmlToReadableText(raw)
        .replace(/https?:\/\/[^\s<>"']+/gi, " ")
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ")
        .replace(/Redmond,?\s*WA\s*\d{5}(?:-\d{4})?/gi, " ")
        .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function hasExplicitOtpPhrase(text) {
    if (!text || typeof text !== "string") return false;
    return EXPLICIT_OTP_PHRASE_PATTERNS.some((re) => re.test(text));
}

function isNonOtpEmail(subject = "", body = "") {
    const subj = String(subject || "");
    const cleanBody = sanitizeTextForOtp(String(body || ""));
    const combined = `${subj}\n${cleanBody}`;

    // If the email explicitly contains an OTP phrase + 6-7 digit code, treat it as OTP
    if (hasExplicitOtpPhrase(combined)) {
        return false;
    }

    if (NON_OTP_SUBJECT_PATTERNS.some((re) => re.test(subj))) {
        return true;
    }

    if (NON_OTP_BODY_PATTERNS.some((re) => re.test(cleanBody))) {
        return true;
    }

    return false;
}

function extractCode(body, subject = "") {
    if (!body || typeof body !== "string") return null;
    if (isNonOtpEmail(subject, body)) {
        return null;
    }

    const cleanBody = sanitizeTextForOtp(body);
    if (!cleanBody) return null;

    // 1. Highest confidence: explicit OTP phrases
    for (const pattern of EXPLICIT_OTP_PHRASE_PATTERNS) {
        const match = cleanBody.match(pattern);
        if (match && match[1]) {
            console.log(`[EXTRACT_CODE] Extracted code: ${match[1]}`);
            return match[1];
        }
    }

    // 2. Fallback on sanitized text (emails, URLs, IPs, Redmond ZIP already removed)
    const primaryRegex = / ([0-9]{6,7})\b/;
    const backupRegex1 = /:([0-9]{6,7})\b/;
    const fallbackRegex = /\b([0-9]{6,7})\b/;

    const match =
        cleanBody.match(primaryRegex) ||
        cleanBody.match(backupRegex1) ||
        cleanBody.match(fallbackRegex);

    if (match && match[1]) {
        console.log(`[EXTRACT_CODE] Extracted code: ${match[1]}`);
        return match[1];
    }

    console.log(`[EXTRACT_CODE] No valid 6-7 digit code found in body.`);
    return null;
}

function extractOtpFromEmail({ subject = "", body = "", apiOtp = null } = {}) {
    const subjStr = String(subject || "");
    const bodyStr = String(body || "");

    if (isNonOtpEmail(subjStr, bodyStr)) {
        return null;
    }

    // When full body is present, trust sanitized extraction first, then fall back to API OTP
    if (bodyStr.trim() && bodyStr.trim() !== subjStr.trim()) {
        const fromBody = extractCode(bodyStr, subjStr);
        if (fromBody) return fromBody;
    }

    const fromSubject = extractCode(subjStr, subjStr);
    if (fromSubject) return fromSubject;

    if (apiOtp !== null && apiOtp !== undefined) {
        const cleanApiOtp = String(apiOtp).trim();
        if (/^\d{6,7}$/.test(cleanApiOtp)) {
            return cleanApiOtp;
        }
    }

    return null;
}

module.exports = {
    extractCode,
    extractOtpFromEmail,
    isNonOtpEmail,
    sanitizeTextForOtp,
    htmlToReadableText
};
