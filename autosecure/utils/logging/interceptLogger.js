/**
 * Global Stream, Console & Rotating File Logger Guard.
 * - Mandatory redaction of secrets/PII across stdout, stderr, console.*, and rotating log files.
 * - Cannot be disabled via debug flags or environment variables (DISABLE_LOG_REDACTION is ignored).
 * - Implements log rotation, size cap, retention pruning, and restrictive file permissions (0o600).
 */

const fs = require('fs');
const path = require('path');
const util = require('util');
const { sanitize, sanitizeString } = require('./redactor');

const DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB per log file
const DEFAULT_MAX_FILES = 5;                    // Keep up to 5 rotated backups
const DEFAULT_RETENTION_DAYS = 7;               // Prune archives older than 7 days

let isAttached = false;

function ensureSecureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    }
    try {
        fs.chmodSync(dirPath, 0o700);
    } catch {}
}

function setRestrictiveFileMode(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            fs.chmodSync(filePath, 0o600);
        }
    } catch {}
}

function pruneExpiredLogs(logDir, baseName, retentionDays) {
    if (!retentionDays || retentionDays <= 0) return;
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    try {
        const files = fs.readdirSync(logDir);
        for (const f of files) {
            if (!f.startsWith(baseName)) continue;
            const fullPath = path.join(logDir, f);
            try {
                const stat = fs.statSync(fullPath);
                if (stat.isFile() && f !== `${baseName}.log` && stat.mtimeMs < cutoff) {
                    fs.unlinkSync(fullPath);
                }
            } catch {}
        }
    } catch {}
}

function createRotatingFileLogger({
    logDir = path.resolve(__dirname, '../../../logs'),
    baseName = 'security-app',
    maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE,
    maxFiles = DEFAULT_MAX_FILES,
    retentionDays = DEFAULT_RETENTION_DAYS
} = {}) {
    ensureSecureDir(logDir);
    pruneExpiredLogs(logDir, baseName, retentionDays);

    const activePath = path.join(logDir, `${baseName}.log`);
    let writeCount = 0;

    function rotateIfNeeded(nextBytesLength) {
        try {
            if (!fs.existsSync(activePath)) return;
            const stat = fs.statSync(activePath);
            if (stat.size + nextBytesLength <= maxFileSizeBytes) return;

            for (let idx = maxFiles; idx >= 1; idx--) {
                const src = idx === 1 ? activePath : path.join(logDir, `${baseName}.${idx - 1}.log`);
                const dst = path.join(logDir, `${baseName}.${idx}.log`);
                if (fs.existsSync(src)) {
                    if (idx === maxFiles && fs.existsSync(dst)) {
                        fs.unlinkSync(dst);
                    }
                    fs.renameSync(src, dst);
                    setRestrictiveFileMode(dst);
                }
            }
        } catch {}
    }

    function writeLine(level, message) {
        try {
            ensureSecureDir(logDir);
            const sanitized = sanitizeString(String(message || '').replace(/\r?\n$/, ''));
            const entry = `${new Date().toISOString()} [${String(level || 'INFO').toUpperCase()}] ${sanitized}\n`;
            const byteLen = Buffer.byteLength(entry, 'utf8');

            rotateIfNeeded(byteLen);
            fs.appendFileSync(activePath, entry, { encoding: 'utf8', mode: 0o600 });
            setRestrictiveFileMode(activePath);

            writeCount += 1;
            if (writeCount % 250 === 0) {
                pruneExpiredLogs(logDir, baseName, retentionDays);
            }
        } catch {}
    }

    return {
        logDir,
        activePath,
        writeLine,
        prune: () => pruneExpiredLogs(logDir, baseName, retentionDays)
    };
}

function attachGlobalLoggerGuard(options = {}) {
    if (global.__LOGGER_GUARD_ATTACHED__ || isAttached) {
        return;
    }
    try {
        require('dotenv').config({ quiet: true });
    } catch {}

    const redactionDisableRequested = String(process.env.DISABLE_LOG_REDACTION || '').toLowerCase() === 'true';
    global.__LOGGER_GUARD_ATTACHED__ = true;
    isAttached = true;

    const fileLogger = options.disableFileLogging ? null : createRotatingFileLogger(options);

    // 1. Intercept process.stdout.write
    const originalStdoutWrite = process.stdout.write.bind(process.stdout);
    let inStdoutIntercept = false;

    process.stdout.write = function (chunk, encoding, callback) {
        if (inStdoutIntercept) {
            return originalStdoutWrite(chunk, encoding, callback);
        }
        try {
            inStdoutIntercept = true;
            const str = typeof chunk === 'string'
                ? chunk
                : (Buffer.isBuffer(chunk) ? chunk.toString(typeof encoding === 'string' ? encoding : 'utf8') : String(chunk));
            const sanitized = sanitizeString(str);
            if (fileLogger && sanitized.trim()) {
                fileLogger.writeLine('INFO', sanitized);
            }
            const cb = typeof callback === 'function' ? callback : (typeof encoding === 'function' ? encoding : undefined);
            const enc = typeof encoding === 'string' ? encoding : undefined;
            return originalStdoutWrite(sanitized, enc, cb);
        } catch {
            const safeFallback = '[LOG SANITIZER ERROR: RAW OUTPUT SUPPRESSED]\n';
            return originalStdoutWrite(safeFallback);
        } finally {
            inStdoutIntercept = false;
        }
    };

    // 2. Intercept process.stderr.write
    const originalStderrWrite = process.stderr.write.bind(process.stderr);
    let inStderrIntercept = false;

    process.stderr.write = function (chunk, encoding, callback) {
        if (inStderrIntercept) {
            return originalStderrWrite(chunk, encoding, callback);
        }
        try {
            inStderrIntercept = true;
            const str = typeof chunk === 'string'
                ? chunk
                : (Buffer.isBuffer(chunk) ? chunk.toString(typeof encoding === 'string' ? encoding : 'utf8') : String(chunk));
            const sanitized = sanitizeString(str);
            if (fileLogger && sanitized.trim()) {
                fileLogger.writeLine('ERROR', sanitized);
            }
            const cb = typeof callback === 'function' ? callback : (typeof encoding === 'function' ? encoding : undefined);
            const enc = typeof encoding === 'string' ? encoding : undefined;
            return originalStderrWrite(sanitized, enc, cb);
        } catch {
            const safeFallback = '[LOG SANITIZER ERROR: RAW ERROR SUPPRESSED]\n';
            return originalStderrWrite(safeFallback);
        } finally {
            inStderrIntercept = false;
        }
    };

    // 3. Wrap console methods to sanitize nested objects & Error traces before serialization
    const consoleMethods = ['log', 'info', 'warn', 'error', 'debug'];
    for (const method of consoleMethods) {
        const origMethod = console[method];
        if (typeof origMethod === 'function') {
            console[method] = function (...args) {
                const sanitizedArgs = args.map(arg => sanitize(arg));
                return origMethod.apply(console, sanitizedArgs);
            };
        }
    }

    if (redactionDisableRequested) {
        console.warn('[SECURITY] DISABLE_LOG_REDACTION=true was set in environment, but credential redaction is mandatory and remains enforced.');
    }
}

module.exports = {
    attachGlobalLoggerGuard,
    createRotatingFileLogger
};
