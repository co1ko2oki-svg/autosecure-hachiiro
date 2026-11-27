/**
 * GDPR & PCI-DSS Compliant Sensitive Data Redactor.
 * Automatically masks and sanitizes PII, secrets, webhook URLs, tokens, cookies,
 * nested objects, HTTP request/response metadata, and error stack traces in log output.
 */

function isValidLuhn(numStr) {
    const digits = numStr.replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) return false;
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let digit = parseInt(digits.charAt(i), 10);
        if (shouldDouble) {
            digit *= 2;
            if (digit > 9) digit -= 9;
        }
        sum += digit;
        shouldDouble = !shouldDouble;
    }
    return sum % 10 === 0;
}

function maskEmail(email) {
    if (!email || typeof email !== 'string') return email;
    return email.replace(/([a-zA-Z0-9_.+-]{1,64})@([a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+)/g, (match, user, domain) => {
        if (user.length <= 2) {
            return `${user[0]}***@${domain}`;
        }
        return `${user[0]}***${user[user.length - 1]}@${domain}`;
    });
}

function maskIp(str) {
    if (!str || typeof str !== 'string') return str;
    let res = str.replace(/\b((?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.)(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g, '$1***.***');
    res = res.replace(/\b([0-9a-fA-F]{1,4}:[0-9a-fA-F]{1,4}):[0-9a-fA-F:]+\b/g, '$1:****:****');
    return res;
}

function maskOtp(code) {
    if (!code || typeof code !== 'string') return code;
    const clean = code.trim();
    if (clean.length <= 3) return '***';
    return '***' + clean.slice(-3);
}

const SENSITIVE_OBJECT_KEYS = new Set([
    'password', 'pw', 'passwd', 'oldpassword', 'newpassword', 'userpassword',
    'secret', 'secretkey', 'privatekey', 'encryptionkey', 'dbencryptionkey', 'tokenencryptionkey',
    'recoverycode', 'recovery',
    'token', 'accesstoken', 'refreshtoken', 'sessiontoken', 'mctoken', 'xststoken',
    'sessionid', 'idtoken', 'ssid', 'xbl', 'xblrefresh', 'msauth',
    'authorization', 'proxyauthorization', 'authkey', 'bottoken',
    'apikey', 'xapikey', 'mailapikey', 'hypixelapikey', 'captchakey',
    'jwt', 'jwtsecret', 'webhook', 'webhookurl', 'notifierwebhook',
    'cookie', 'cookies', 'setcookie', 'amrpssecauth', 'mspok',
    'msprequ', 'uaid', 'ppft', 'hostcookie', 'cvv', 'cvc', 'cardnumber', 'creditcard',
    'credentials'
]);

function isSensitiveKeyName(key) {
    if (!key || typeof key !== 'string') return false;
    const lowerKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_OBJECT_KEYS.has(lowerKey)) return true;
    return (
        lowerKey.includes('pass') ||
        lowerKey.includes('secret') ||
        lowerKey.includes('token') ||
        lowerKey.includes('authorization') ||
        lowerKey.includes('apikey') ||
        lowerKey.includes('cookie') ||
        lowerKey.includes('webhook') ||
        lowerKey.includes('recovery') ||
        lowerKey.includes('sessionid') ||
        lowerKey.includes('sessiontoken') ||
        lowerKey.includes('privatekey') ||
        lowerKey.includes('encryptionkey') ||
        lowerKey === 'xbl' ||
        lowerKey === 'ssid' ||
        lowerKey === 'msauth' ||
        lowerKey === 'otp' ||
        lowerKey === 'otc' ||
        lowerKey === 'code'
    );
}

function sanitizeString(raw) {
    if (!raw || typeof raw !== 'string') return raw;

    let text = raw;

    // 1. Emails & IP Addresses (GDPR)
    text = maskEmail(text);
    text = maskIp(text);

    // 2. URL basic auth credentials (scheme://user:pass@host)
    text = text.replace(/(https?:\/\/|socks5?:\/\/)([^:\s/@]+):([^@\s/]+)@/gi, '$1$2:[REDACTED]@');

    // 3. Microsoft Recovery Codes (XXXXX-XXXXX-XXXXX-XXXXX-XXXXX) & labeled recovery values
    text = text.replace(/\b[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}-[A-Za-z0-9]{5}\b/g, '[RECOVERY CODE REDACTED]');
    text = text.replace(/(["']?(?:recovery_?code|recovery)["']?\s*[:=]\s*["']?)([^"',\r\n\s}\]]+)(["']?)/gi, '$1[REDACTED]$3');

    // 4. JWT, OAuth Bearer Tokens, XBL3.0 Tokens & Authorization headers
    text = text.replace(/Bearer\s+[A-Za-z0-9-_=.+/:]+/gi, 'Bearer [REDACTED]');
    text = text.replace(/XBL3\.0\s+x=[^;\r\n\s"']+/gi, 'XBL3.0 x=[REDACTED]');
    text = text.replace(/(["']?(?:proxy-)?authorization["']?\s*[:=]\s*["']?)(?:Bearer\s+|Basic\s+|XBL3\.0\s+)?([^"',\r\n\s}\]]+(?:\s+[^"',\r\n}\]]+)?)(["']?)/gi, '$1[REDACTED]$3');
    text = text.replace(/\beyJ[A-Za-z0-9-_]{10,}\.[A-Za-z0-9-_]{10,}\.[A-Za-z0-9-_]+\b/g, '[REDACTED]');

    // 5. Discord Bot Tokens & Env Secrets
    text = text.replace(/\b(?:BOT_TOKEN|MAIL_API_KEY|HYPIXEL_API_KEY|CAPTCHA_KEY|DB_ENCRYPTION_KEY|TOKEN_ENCRYPTION_KEY|AUTH_KEY|JWT_SECRET|API_KEY|ACCESS_TOKEN|REFRESH_TOKEN|SESSION_TOKEN)\s*=\s*[^\r\n\s]+/gi, (m) => {
        const eqIdx = m.indexOf('=');
        return `${m.slice(0, eqIdx + 1)}[REDACTED]`;
    });
    text = text.replace(/\b[M-Z][A-Za-z0-9]{23,28}\.[A-Za-z0-9-_]{6}\.[A-Za-z0-9-_]{27,38}\b/g, '[REDACTED]');

    // 6. Webhook URLs (Discord v6/v9/v10 or legacy)
    text = text.replace(/(https?:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/)([A-Za-z0-9-_]+)/gi, '$1[REDACTED]');
    text = text.replace(/\b(?:NOTIFIER_WEBHOOK|WEBHOOK_URL|WEBHOOK)\s*=\s*[^\r\n\s]+/gi, (m) => {
        const eqIdx = m.indexOf('=');
        return `${m.slice(0, eqIdx + 1)}[REDACTED]`;
    });

    // 7. Labeled API Keys, Tokens & Session Headers
    text = text.replace(/(["']?(?:x-api-key|api_?key|access_?token|refresh_?token|session_?token|session_?id|id_?token|jwt_?secret|secret_?key|private_?key|auth_?key|rvtkn|proofid)["']?\s*[:=]\s*["']?)([^"',\r\n\s}\]]+)(["']?)/gi, '$1[REDACTED]$3');

    // 8. Query string parameters holding credentials
    text = text.replace(/([?&](?:token|access_token|refresh_token|session|ssid|api_?key|apikey|key|code|secret|password|auth)=)([^&#\r\n\s]+)/gi, '$1[REDACTED]');

    // 9. Passwords in labeled logs & JSON
    text = text.replace(/(["']?(?:password|passwd|pw|newpassword|oldpassword|mật\s*khẩu(?:\s*mới)?|userpassword)["']?\s*[:=]\s*["']?)([^"',\r\n\s}\]]+)(["']?)/gi, '$1[REDACTED]$3');

    // 10. OTP / Verification codes in labeled logs
    text = text.replace(/\bOTP\s*=\s*\d+/gi, 'OTP=[REDACTED]');
    text = text.replace(/(["']?(?:otp|otc|code|mã\s*otp|verification_code|security\s*code)["']?\s*[:=]\s*["']?)([0-9]{4,8})(["']?)/gi, '$1[REDACTED]$3');

    // 11. Cookies (Cookie / Set-Cookie headers & live.com auth cookies)
    text = text.replace(/\b(Cookie|Set-Cookie)\s*:\s*([^\r\n]+)/gi, '$1: [REDACTED]');
    text = text.replace(/\b(__Host-MSAAUTHP?|AMRPSSecAuth|MSPOK|MSPRequ|uaid|ppft|HostCookie|RPSAuth|sessionid|token|ssid)=([^;\r\n\s,]+)/gi, '$1=[REDACTED]');

    // 12. Proxy Credentials
    text = text.replace(/\b(?:PROXY_PASSWORD|PROXY_PASS)\s*=\s*[^\r\n\s]+/gi, 'PROXY_PASSWORD=[REDACTED]');
    text = text.replace(/\b(?:PROXY_\d+|SOCKS_PROXY_\d+)\s*=\s*([^:\r\n\s]+):(\d+):([^:\r\n\s]+):([^\r\n\s]+)/gi, '$1=$2:***:[REDACTED]');
    text = text.replace(/([a-zA-Z0-9_.+-]+):([^@\s:/?#]+)@([a-zA-Z0-9.-]+:\d+)/g, '$1:[REDACTED]@$3');

    // 13. Payment Card Numbers (PCI-DSS PAN with Luhn check)
    text = text.replace(/\b(?:\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{1,7}|\d{13,19})\b/g, (match) => {
        const cleaned = match.replace(/[\s-]/g, '');
        if (isValidLuhn(cleaned)) {
            const last4 = cleaned.slice(-4);
            return `****-****-****-${last4}`;
        }
        return match;
    });

    return text;
}

function sanitizeObject(obj, seen = new WeakSet(), depth = 0) {
    if (obj === null || obj === undefined) return obj;
    if (depth > 12) return '[Max Depth Truncated]';

    if (typeof obj === 'string') {
        return sanitizeString(obj);
    }
    if (typeof obj === 'number' || typeof obj === 'boolean' || typeof obj === 'symbol' || typeof obj === 'bigint') {
        return obj;
    }
    if (Buffer.isBuffer(obj)) {
        return '[Buffer Redacted]';
    }
    if (obj instanceof Date) {
        return obj;
    }

    if (typeof obj === 'object') {
        if (seen.has(obj)) {
            return '[Circular Reference]';
        }
        seen.add(obj);

        if (obj instanceof Error) {
            const sanitizedErr = new Error(sanitizeString(obj.message || ''));
            sanitizedErr.name = obj.name;
            sanitizedErr.stack = sanitizeString(obj.stack || '');
            if (obj.code) sanitizedErr.code = obj.code;
            if (obj.status) sanitizedErr.status = obj.status;
            if (obj.statusCode) sanitizedErr.statusCode = obj.statusCode;

            if (obj.cause) {
                sanitizedErr.cause = sanitizeObject(obj.cause, seen, depth + 1);
            }
            if (Array.isArray(obj.errors)) {
                sanitizedErr.errors = obj.errors.map(e => sanitizeObject(e, seen, depth + 1));
            }
            if (obj.config) {
                sanitizedErr.config = {
                    url: sanitizeString(String(obj.config.url || '')),
                    method: obj.config.method,
                    headers: sanitizeObject(obj.config.headers, seen, depth + 1),
                    params: sanitizeObject(obj.config.params, seen, depth + 1),
                    data: sanitizeObject(obj.config.data, seen, depth + 1)
                };
            }
            if (obj.request && typeof obj.request === 'object') {
                sanitizedErr.request = {
                    method: obj.request.method,
                    path: sanitizeString(String(obj.request.path || '')),
                    headers: sanitizeObject(obj.request._headers || obj.request.headers, seen, depth + 1)
                };
            }
            if (obj.response) {
                sanitizedErr.response = {
                    status: obj.response.status,
                    statusText: obj.response.statusText,
                    headers: sanitizeObject(obj.response.headers, seen, depth + 1),
                    data: sanitizeObject(obj.response.data, seen, depth + 1)
                };
            }
            return sanitizedErr;
        }

        if (Array.isArray(obj)) {
            return obj.map(item => sanitizeObject(item, seen, depth + 1));
        }

        if (obj instanceof Map) {
            const mapped = {};
            for (const [k, v] of obj.entries()) {
                const keyStr = String(k);
                mapped[keyStr] = isSensitiveKeyName(keyStr) ? '[REDACTED]' : sanitizeObject(v, seen, depth + 1);
            }
            return mapped;
        }

        if (obj instanceof Set) {
            return Array.from(obj).map(item => sanitizeObject(item, seen, depth + 1));
        }

        const sanitized = {};
        for (const [key, value] of Object.entries(obj)) {
            const lowerKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (isSensitiveKeyName(key)) {
                sanitized[key] = '[REDACTED]';
            } else if (lowerKey.includes('email')) {
                sanitized[key] = typeof value === 'string' ? maskEmail(value) : sanitizeObject(value, seen, depth + 1);
            } else if (lowerKey.includes('ip') || lowerKey === 'remoteaddress') {
                sanitized[key] = typeof value === 'string' ? maskIp(value) : sanitizeObject(value, seen, depth + 1);
            } else {
                sanitized[key] = sanitizeObject(value, seen, depth + 1);
            }
        }
        return sanitized;
    }

    return obj;
}

function sanitize(arg) {
    if (typeof arg === 'string') {
        return sanitizeString(arg);
    }
    return sanitizeObject(arg);
}

module.exports = {
    sanitize,
    sanitizeString,
    sanitizeObject,
    maskEmail,
    maskIp,
    maskOtp
};
