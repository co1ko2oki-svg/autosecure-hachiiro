const mc = require('minecraft-protocol');
const { SocksClient } = require('socks');
const fetch = require('node-fetch');
const axios = require('axios');
const config = require('../../../configLoader');

const BAN_STATUSES = Object.freeze({
    BANNED: 'BANNED',
    NOT_BANNED: 'NOT_BANNED',
    UNKNOWN: 'UNKNOWN',
    ERROR: 'ERROR'
});

const SERVERS = {
    hypixel: {
        id: 'hypixel',
        name: 'Hypixel',
        host: 'mc.hypixel.net',
        port: 25565,
        version: '1.21.8',
        fallbackVersions: ['1.21.4', '1.21.11', '1.21.1'],
        banMarkers: [
            'banned from this server',
            'permanently blocked from this server',
            'suspicious activity has been detected',
            'security alert',
            'unfair game advantages',
            'watchdog cheat detection',
            'hypixel.net/appeal',
            'sharing your ban id',
            "your account's security appeal was processed"
        ],
        versionErrorHint: 'Server requires a different Minecraft version'
    },
    donut: {
        id: 'donut',
        name: 'DonutSMP',
        host: 'donutsmp.net',
        port: 25565,
        version: '1.21.8',
        fallbackVersions: ['1.21.4', '1.21.11', '1.21.1'],
        banMarkers: [
            'banned from donutsmp',
            'support.donutsmp.net'
        ],
        versionErrorHint: 'Server requires a newer Minecraft version (1.21.x)'
    },
    mcpvp: {
        id: 'mcpvp',
        name: 'MCPVP',
        host: 'mc.mcpvp.club',
        port: 25565,
        version: '1.21.8',
        fallbackVersions: ['1.21.4', '1.21.11', '1.21.1'],
        banMarkers: [
            'banned from mcpvp',
            'mcpvp.club/appeal'
        ],
        versionErrorHint: 'Server requires Minecraft 1.21.x'
    }
};

function resolveSupportedVersion(preferredVersion, fallbackVersions = []) {
    const supported = Array.isArray(mc.supportedVersions) ? mc.supportedVersions : [];
    if (supported.length === 0) return preferredVersion;
    if (supported.includes(preferredVersion)) return preferredVersion;
    for (const ver of fallbackVersions) {
        if (supported.includes(ver)) return ver;
    }
    const latest121 = [...supported].reverse().find(v => String(v).startsWith('1.21'));
    return latest121 || supported[supported.length - 1] || preferredVersion;
}

if (!Array.isArray(mc.supportedVersions) || !mc.supportedVersions.includes('1.21.8')) {
    let mcVer = 'unknown';
    try { mcVer = require('minecraft-protocol/package.json').version; } catch {}
    console.warn(`[BANCHECK] WARNING: minecraft-protocol@${mcVer} does not support 1.21.8! Run "npm install" to upgrade to minecraft-protocol@^1.68.0 or Hypixel checks may time out.`);
}

// Load SOCKS5 proxy pool from config
let proxies = [];
try {
    if (config.useproxy === true || config.useproxy === 'true') {
        const rawList = Array.isArray(config.socksproxy)
            ? config.socksproxy
            : (typeof config.socksproxy === 'string' ? [config.socksproxy] : []);
        proxies = rawList
            .filter(p => typeof p === 'string' && p.trim() && p !== 'LOAD_FROM_ENV' && p.includes(':'))
            .map(p => {
                const [ip, port, username, password] = p.trim().split(':');
                return { ip, port: parseInt(port, 10), username, password };
            })
            .filter(p => p.ip && !Number.isNaN(p.port));
    }
    if (proxies.length === 0) {
        console.log('[BANCHECK] No SOCKS proxy configured, direct connection will be attempted if allowed');
    } else {
        console.log(`[BANCHECK] Loaded ${proxies.length} SOCKS proxies from config`);
    }
} catch (err) {
    console.error('[BANCHECK] Error loading proxies:', err.message);
}

let currentProxyIndex = 0;

// Short-lived result cache (60s) & in-flight deduplication to avoid Mojang/server throttling
const RESULT_CACHE_TTL_MS = 60 * 1000;
const banResultCache = new Map();
const inFlightChecks = new Map();

function getCachedBanResult(cacheKey) {
    const entry = banResultCache.get(cacheKey);
    if (entry && entry.expiresAt > Date.now()) {
        return entry.value;
    }
    banResultCache.delete(cacheKey);
    return null;
}

function setCachedBanResult(cacheKey, value) {
    if (!value || value.status === BAN_STATUSES.ERROR) return;
    if (banResultCache.size > 500) {
        const firstKey = banResultCache.keys().next().value;
        if (firstKey) banResultCache.delete(firstKey);
    }
    banResultCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + RESULT_CACHE_TTL_MS
    });
}

const DURATION_UNIT_REGEX = '(?:weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)';
const DURATION_TOKEN_RE = new RegExp(`(\\d+)\\s*(${DURATION_UNIT_REGEX})\\b`, 'gi');
const DURATION_CONTEXT_RE = new RegExp(
    `(?:expires?\\s+in|time\\s+remaining|remaining|duration|unbanned?\\s+in|time\\s+left|for|after)\\s*:?\\s*((?:\\d+\\s*${DURATION_UNIT_REGEX}\\b[\\s,]*(?:and\\s+)?)+)`,
    'i'
);
const DURATION_STANDALONE_RE = new RegExp(
    `(?:^|\\s)((?:\\d+\\s*${DURATION_UNIT_REGEX}\\b[\\s,]*(?:and\\s+)?)+)`,
    'i'
);

function parseBanTime(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return null;
    let seconds = 0;
    DURATION_TOKEN_RE.lastIndex = 0;
    let match;
    while ((match = DURATION_TOKEN_RE.exec(timeStr)) !== null) {
        const num = parseInt(match[1], 10);
        if (Number.isNaN(num) || num <= 0) continue;
        const unit = match[2][0].toLowerCase();
        if (unit === 'w') seconds += num * 604800;
        else if (unit === 'd') seconds += num * 86400;
        else if (unit === 'h') seconds += num * 3600;
        else if (unit === 'm') seconds += num * 60;
        else if (unit === 's') seconds += num;
    }
    return seconds > 0 ? Math.floor(Date.now() / 1000) + seconds : null;
}

function extractDurationFromText(fullText) {
    if (!fullText) return null;
    const contextMatch = fullText.match(DURATION_CONTEXT_RE);
    if (contextMatch?.[1]) {
        const parsed = parseBanTime(contextMatch[1]);
        if (parsed) return parsed;
    }
    const standaloneMatch = fullText.match(DURATION_STANDALONE_RE);
    if (standaloneMatch?.[1]) {
        return parseBanTime(standaloneMatch[1]);
    }
    return null;
}

function getBanId(text) {
    if (!text) return null;
    const str = String(text);
    const patterns = [
        /(?:ban|block|punishment|appeal)\s*id\s*:?\s*(#[a-z0-9]+)/i,
        /(?:ban|block|punishment|appeal)\s*id\s*:?\s*([a-z0-9]{4,16})/i,
        /#([a-z0-9]{6,16})\b/i
    ];
    for (const pat of patterns) {
        const m = str.match(pat);
        if (m?.[1]) {
            const val = m[1].toUpperCase();
            return val.startsWith('#') ? val : `#${val}`;
        }
    }
    return null;
}

/**
 * Recursively extracts plain text from Minecraft chat JSON, legacy strings,
 * and 1.20.3+ NBT text component compounds/lists without leaking NBT type labels.
 */
function extractKickText(reason) {
    if (!reason) return '';

    if (Array.isArray(reason)) {
        return reason.map(extractKickText).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    }

    if (typeof reason === 'string') {
        try {
            const parsed = JSON.parse(reason);
            if (typeof parsed !== 'string') {
                return extractKickText(parsed);
            }
            return parsed.replace(/§[0-9a-fk-or]/gi, '').replace(/\s+/g, ' ').trim();
        } catch {
            return reason.replace(/§[0-9a-fk-or]/gi, '').replace(/\s+/g, ' ').trim();
        }
    }

    if (typeof reason !== 'object') {
        return String(reason).replace(/§[0-9a-fk-or]/gi, '').trim();
    }

    // Unwrap prismarine-nbt tagged nodes cleanly ({ type: 'string'|'compound'|'list', value: ... })
    if (typeof reason.type === 'string' && Object.prototype.hasOwnProperty.call(reason, 'value')) {
        return extractKickText(reason.value);
    }

    const parts = [];
    if (reason.text !== undefined) {
        const t = extractKickText(reason.text);
        if (t) parts.push(t);
    }
    if (reason.value !== undefined) {
        const v = extractKickText(reason.value);
        if (v) parts.push(v);
    }
    if (reason.extra !== undefined) {
        const e = extractKickText(reason.extra);
        if (e) parts.push(e);
    }
    if (reason.with !== undefined) {
        const w = extractKickText(reason.with);
        if (w) parts.push(w);
    }
    if (reason.translate !== undefined && typeof reason.translate === 'string') {
        parts.push(reason.translate);
    }

    return parts.join(' ').replace(/§[0-9a-fk-or]/gi, '').replace(/\s+/g, ' ').trim();
}

function classifyBanReason(serverKey, rawText, fullText) {
    if (serverKey === 'hypixel') {
        if (fullText.includes('suspicious activity') || fullText.includes('security alert')) return 'security';
        if (fullText.includes('unfair game advantages') || fullText.includes('cheating') || fullText.includes('watchdog')) return 'cheating';
        if (fullText.includes('boosting detected')) return 'sbboosting';
        if (fullText.includes('boosting')) return 'boosting';
        if (fullText.includes('chat infraction')) return 'chat';
        if (fullText.includes('teaming')) return 'teaming';
        if (fullText.includes('recovery phase') || fullText.includes('security appeal was processed')) return 'already appealed';
        if (fullText.includes('botting') || fullText.includes('automated')) return 'botting';
        const match = rawText.match(/reason:\s*([^\n\r.]+)/i);
        return match ? match[1].trim() : 'banned';
    }

    if (fullText.includes('botting') || fullText.includes('automated')) return 'Botting / Automated Access';
    if (fullText.includes('cheat') || fullText.includes('unfair') || fullText.includes('killaura') || fullText.includes('fly')) return 'Cheating / Unfair Advantage';
    if (fullText.includes('x-ray') || fullText.includes('xray')) return 'X-Ray';
    if (fullText.includes('irl trading') || fullText.includes('rwt') || fullText.includes('cross trading')) return 'IRL Trading';
    if (fullText.includes('ban evasion') || fullText.includes('evading') || fullText.includes('alt')) return 'Ban Evasion / Alt Account';
    if (fullText.includes('combat log') || fullText.includes('combatlogging')) return 'Combat Logging';
    if (fullText.includes('toxicity') || fullText.includes('chat') || fullText.includes('harassment')) return 'Chat Infraction / Toxicity';
    if (fullText.includes('security') || fullText.includes('compromised')) return 'Security / Compromised Account';

    const reasonMatch = rawText.match(/reason:\s*(.+?)(?=\s+(?:date|ban\s*id|block\s*id|punishment\s*id|appeal|find\s+out\s+more|you\s+may|expires?|duration|sharing)\s*:?|\n|\r|\.|$)/i);
    if (reasonMatch) return reasonMatch[1].trim();
    return serverKey === 'donut' ? 'DonutSMP Ban' : 'MCPVP Ban';
}

function parseServerKickReason(serverKey, reason, profile) {
    const srv = SERVERS[serverKey] || SERVERS.hypixel;
    try {
        const rawText = extractKickText(reason);
        const fullText = rawText.toLowerCase();

        // 1. Invalid session / auth failure
        if (
            fullText.includes('failed to authenticate') ||
            fullText.includes('invalid session') ||
            fullText.includes('invalid token') ||
            fullText.includes('not logged into') ||
            fullText.includes('not logged in') ||
            fullText.includes('failed to verify username')
        ) {
            return {
                status: BAN_STATUSES.UNKNOWN,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: 'Invalid SSID - authentication failed',
                unbanTime: null,
                ban: `Couldn't check ban:`,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 2. Client/server protocol version mismatch
        if (
            fullText.includes('outdated client') ||
            fullText.includes('outdated server') ||
            fullText.includes('use a minecraft version') ||
            fullText.includes('version which is no longer supported') ||
            fullText.includes('please use at least') ||
            fullText.includes('multiplayer.disconnect.outdated_') ||
            fullText.includes('multiplayer.disconnect.incompatible')
        ) {
            return {
                status: BAN_STATUSES.ERROR,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: srv.versionErrorHint,
                unbanTime: null,
                ban: `Couldn't check ban:`,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 3. Proxy / VPN / Firewall block (must NOT be misclassified as permanent ban)
        if (
            fullText.includes('vpn') ||
            fullText.includes('proxy detected') ||
            fullText.includes('using a proxy') ||
            fullText.includes('blocked your connection') ||
            fullText.includes('connection blocked') ||
            fullText.includes('cloudflare') ||
            fullText.includes('tcpshield') ||
            fullText.includes('not allowed from this ip')
        ) {
            return {
                status: BAN_STATUSES.ERROR,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: 'Connection blocked by server VPN/proxy filter',
                unbanTime: null,
                ban: `Couldn't check ban:`,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 4. Transient rate-limit / throttle / backend outage (retryable via next proxy)
        if (
            fullText.includes('connection throttled') ||
            fullText.includes('please wait before reconnecting') ||
            fullText.includes('logging in too fast') ||
            fullText.includes('authentication servers are down') ||
            fullText.includes('servers are down for maintenance') ||
            fullText.includes('internal exception') ||
            fullText.includes('try again in a moment') ||
            fullText.includes('readtimeout')
        ) {
            return {
                status: BAN_STATUSES.ERROR,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: rawText ? rawText.slice(0, 120) : 'Connection throttled',
                unbanTime: null,
                ban: `Couldn't check ban:`,
                transient: true,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 5. Online conflict
        if (
            fullText.includes('you logged in from another location') ||
            fullText.includes('already connected') ||
            fullText.includes('already playing') ||
            fullText.includes('already on this server')
        ) {
            return {
                status: BAN_STATUSES.UNKNOWN,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: 'online',
                unbanTime: null,
                ban: `Couldn't check ban:`,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 6. Explicit server ban detection
        const banId = getBanId(rawText);
        const hasGenericBanMarker =
            fullText.includes('you are banned') ||
            fullText.includes('permanently banned') ||
            fullText.includes('temporarily banned') ||
            fullText.includes('punishment id') ||
            fullText.includes('blacklisted') ||
            fullText.includes('suspended') ||
            (/\bban(?:ned|s|ning)?\b/.test(fullText) && !fullText.includes('unban')) ||
            (/\bpunishment\b/.test(fullText) && !fullText.includes('nopunishment')) ||
            fullText.includes('appeals') ||
            Boolean(banId) ||
            srv.banMarkers.some(marker => fullText.includes(marker));

        if (hasGenericBanMarker) {
            const banReason = classifyBanReason(srv.id, rawText, fullText);
            let unbanTime = extractDurationFromText(fullText);
            const isHypixelSecurityBlock =
                srv.id === 'hypixel' &&
                (banReason === 'security' || fullText.includes('security-block') || fullText.includes('account has been blocked'));

            if (
                fullText.includes('permanent') ||
                fullText.includes('permanently') ||
                fullText.includes('never') ||
                fullText.includes('blacklist') ||
                fullText.includes('permanently blocked from this server') ||
                (isHypixelSecurityBlock && !unbanTime)
            ) {
                unbanTime = 'never';
            }

            return {
                status: BAN_STATUSES.BANNED,
                server: srv.id,
                serverName: srv.name,
                banId,
                banReason,
                unbanTime,
                ban: true,
                username: profile?.name || null,
                uuid: profile?.id || null,
                banTimeFormatted: unbanTime === 'never'
                    ? (isHypixelSecurityBlock ? 'Permanent (Security Block)' : 'Permanent')
                    : (unbanTime ? new Date(unbanTime * 1000).toLocaleString() : 'Unknown duration')
            };
        }

        // 7. Whitelist / server full / maintenance means account itself is NOT banned
        if (fullText.includes('whitelist') || fullText.includes('server is full') || fullText.includes('maintenance')) {
            return {
                status: BAN_STATUSES.NOT_BANNED,
                server: srv.id,
                serverName: srv.name,
                banId: null,
                banReason: fullText.includes('whitelist') ? 'whitelisted' : (fullText.includes('maintenance') ? 'maintenance' : 'server_full'),
                unbanTime: null,
                ban: false,
                username: profile?.name || null,
                uuid: profile?.id || null
            };
        }

        // 8. Ambiguous kick -> fail safe as UNKNOWN/Couldn't check rather than false Unbanned or false Ban
        return {
            status: BAN_STATUSES.ERROR,
            server: srv.id,
            serverName: srv.name,
            banId: null,
            banReason: rawText ? rawText.slice(0, 120) : 'Unexpected kick from server',
            unbanTime: null,
            ban: `Couldn't check ban:`,
            username: profile?.name || null,
            uuid: profile?.id || null
        };
    } catch {
        return {
            status: BAN_STATUSES.ERROR,
            server: srv.id,
            serverName: srv.name,
            banId: null,
            banReason: 'error',
            unbanTime: null,
            ban: `Couldn't check ban:`,
            username: profile?.name || null,
            uuid: profile?.id || null
        };
    }
}

function parseHypixelBanReason(reason, profile) {
    return parseServerKickReason('hypixel', reason, profile);
}
function parseDonutBanReason(reason, profile) {
    return parseServerKickReason('donut', reason, profile);
}
function parseMcpvpBanReason(reason, profile) {
    return parseServerKickReason('mcpvp', reason, profile);
}

/**
 * Lightweight direct Mojang/Minecraft protocol login handshake via `minecraft-protocol`.
 * Avoids Mineflayer chunk/entity/world overhead and destroys sockets immediately on completion.
 */
async function attemptConnection(username, uuid, ssid, proxy, serverKey = 'hypixel', versionOverride = null) {
    const srv = SERVERS[serverKey] || SERVERS.hypixel;
    const protocolVersion = resolveSupportedVersion(
        versionOverride || srv.version,
        versionOverride ? [] : srv.fallbackVersions
    );

    return new Promise((resolve, reject) => {
        console.log(`[BANCHECK] Connecting ${username} to ${srv.name} (${srv.host}:${srv.port}) [v${protocolVersion}] ${proxy ? `via proxy ${proxy.ip}:${proxy.port}` : 'direct'}`);

        let client = null;
        let maxWaitTimeout = null;
        let postJoinGraceTimer = null;
        let finished = false;
        let reachedPlayState = false;

        const destroyClient = () => {
            if (maxWaitTimeout) {
                clearTimeout(maxWaitTimeout);
                maxWaitTimeout = null;
            }
            if (postJoinGraceTimer) {
                clearTimeout(postJoinGraceTimer);
                postJoinGraceTimer = null;
            }
            if (client) {
                const noop = () => {};
                try { client.removeAllListeners(); } catch {}
                try { client.on('error', noop); } catch {}
                try { client.deserializer?.on('error', noop); } catch {}
                try { client.splitter?.on('error', noop); } catch {}
                try {
                    if (client.socket) {
                        client.socket.on('error', noop);
                        if (!client.socket.destroyed) client.socket.destroy();
                    }
                } catch {}
                try { client.end('Check complete'); } catch {}
                client = null;
            }
        };

        const finish = (outcome, isReject = false) => {
            if (finished) return;
            finished = true;
            destroyClient();
            if (isReject) {
                reject(outcome);
            } else {
                resolve(outcome);
            }
        };

        const clientOptions = {
            host: srv.host,
            port: srv.port,
            version: protocolVersion,
            username,
            profilesFolder: false,
            skipValidation: true,
            hideErrors: true,
            auth: (protoClient, opts) => {
                opts.haveCredentials = true;
                opts.accessToken = ssid;
                protoClient.session = {
                    accessToken: ssid,
                    clientToken: uuid,
                    selectedProfile: {
                        id: uuid,
                        name: username
                    }
                };
                protoClient.username = username;
                protoClient.uuid = uuid;
                // Defer connect one tick so createClient finishes attaching setProtocol/encrypt/play listeners
                setImmediate(() => {
                    if (!finished) {
                        opts.connect(protoClient);
                    }
                });
            }
        };

        if (proxy && proxy.ip && proxy.port && proxy.username && proxy.password) {
            clientOptions.connect = (protoClient) => {
                SocksClient.createConnection({
                    proxy: {
                        host: proxy.ip,
                        port: parseInt(proxy.port, 10),
                        type: 5,
                        userId: proxy.username,
                        password: proxy.password
                    },
                    destination: {
                        host: srv.host,
                        port: srv.port
                    },
                    command: 'connect',
                    timeout: 8000
                }, (err, info) => {
                    if (err) {
                        console.log(`[BANCHECK] SOCKS connection failed for ${srv.name}: ${err.message}`);
                        const errmsg = String(err.message || '').toLowerCase();
                        let status = 'proxyerror';
                        if (errmsg.includes('authentication failed')) status = 'proxyauth';
                        else if (errmsg.includes('getaddrinfo')) status = 'proxyhost';
                        else if (errmsg.includes('invalid socks proxy details')) status = 'proxy';
                        else if (errmsg.includes('not allowed') || errmsg.includes('notallowed')) status = 'proxynotallowed';
                        else if (errmsg.includes('hostunreachable') || errmsg.includes('timed out') || errmsg.includes('timeout')) status = 'proxydown';

                        finish({
                            status,
                            error: err.message || 'Proxy connection failed',
                            username,
                            uuid,
                            server: serverKey
                        });
                        return;
                    }
                    if (finished) {
                        try { info.socket.destroy(); } catch {}
                        return;
                    }
                    protoClient.setSocket(info.socket);
                    protoClient.emit('connect');
                });
            };
        }

        try {
            client = mc.createClient(clientOptions);
        } catch (createErr) {
            return finish(createErr, true);
        }

        maxWaitTimeout = setTimeout(() => {
            if (reachedPlayState) {
                console.log(`[BANCHECK] ✅ ${username} reached play state on ${srv.name} - UNBANNED`);
                finish({ status: 'unbanned', username, uuid, server: serverKey });
            } else {
                finish({
                    status: 'timeout',
                    error: 'Connection timed out (no response from server)',
                    username,
                    uuid,
                    server: serverKey
                });
            }
        }, 15000);

        const markPlayAccepted = (phaseLabel) => {
            reachedPlayState = true;
            if (postJoinGraceTimer) return;
            // Short 350ms grace window catches immediate post-login Velocity/Bungee ban kicks
            postJoinGraceTimer = setTimeout(() => {
                console.log(`[BANCHECK] ✅ ${username} passed ${phaseLabel} on ${srv.name} - UNBANNED`);
                finish({ status: 'unbanned', username, uuid, server: serverKey });
            }, 350);
        };

        client.once('login', () => markPlayAccepted('login'));
        client.once('playerJoin', () => markPlayAccepted('playerJoin'));

        const handleDisconnectPacket = (packet) => {
            const reason = packet?.reason !== undefined ? packet.reason : packet;
            console.log(`[BANCHECK] ❌ ${username} kicked from ${srv.name}`);
            finish({ status: 'kicked', reason, username, uuid, server: serverKey });
        };

        client.on('kick_disconnect', handleDisconnectPacket);
        client.on('disconnect', handleDisconnectPacket);

        client.on('end', () => {
            if (!finished) {
                if (reachedPlayState) {
                    finish({ status: 'unbanned', username, uuid, server: serverKey });
                } else {
                    finish({ status: 'error', error: 'Connection closed before login completed', username, uuid, server: serverKey });
                }
            }
        });

        client.on('error', (error) => {
            const msg = String(error?.message || '');
            if (
                reachedPlayState ||
                (msg.includes('play.toClient') && (msg.includes('Deserialization error') || msg.includes('Read error') || msg.includes('PartialReadError')))
            ) {
                console.log(`[BANCHECK] ✅ ${username} reached play state on ${srv.name} (packet mismatch) - UNBANNED`);
                return finish({ status: 'unbanned', username, uuid, server: serverKey });
            }
            console.log(`[BANCHECK] ❌ Protocol error on ${srv.name} for ${username}: ${msg}`);
            finish(error, true);
        });
    });
}

async function getProfileData(sessionId, retries = 2) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        const controller = new AbortController();
        const fetchTimer = setTimeout(() => controller.abort(), 8000);
        try {
            const response = await fetch('https://api.minecraftservices.com/minecraft/profile', {
                headers: {
                    Authorization: `Bearer ${sessionId}`,
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    Accept: 'application/json'
                },
                signal: controller.signal
            });

            if (!response.ok) {
                if (response.status === 401 || response.status === 404) return null;
                if (attempt < retries) {
                    await new Promise(r => setTimeout(r, 400));
                    continue;
                }
                return null;
            }
            const data = await response.json();
            return data?.id && data?.name ? { id: data.id, name: data.name } : null;
        } catch {
            if (attempt < retries) {
                await new Promise(r => setTimeout(r, 400));
                continue;
            }
            return null;
        } finally {
            clearTimeout(fetchTimer);
        }
    }
    return null;
}

async function banchecker(username, uuid, ssid, serverKey = 'hypixel', versionOverride = null) {
    let lastError = null;
    let lastProxyError = null;
    let lastDirectError = null;

    const allowDirect = config.bancheckdirectfallback !== false && config.bancheckdirectfallback !== 'false';
    const targets = [];

    if (proxies.length > 0) {
        const start = currentProxyIndex;
        currentProxyIndex = (currentProxyIndex + 1) % proxies.length;
        for (let i = 0; i < proxies.length; i++) {
            targets.push(proxies[(start + i) % proxies.length]);
        }
    }
    if (allowDirect || targets.length === 0) {
        targets.push(null);
    }

    for (const proxy of targets) {
        console.log(`[BANCHECK] Trying ${serverKey} with ${proxy ? `proxy ${proxy.ip}:${proxy.port}` : 'direct connection'}`);
        try {
            const result = await attemptConnection(username, uuid, ssid, proxy, serverKey, versionOverride);

            if (result.status === 'unbanned') {
                return result;
            }

            if (result.status === 'kicked') {
                const parsedKick = parseServerKickReason(serverKey, result.reason, { name: username, id: uuid });
                if (parsedKick?.transient) {
                    const transientRes = {
                        status: 'error',
                        error: parsedKick.banReason || 'Connection throttled',
                        username,
                        uuid,
                        server: serverKey
                    };
                    if (proxy) lastProxyError = transientRes;
                    else lastDirectError = transientRes;
                    lastError = new Error(transientRes.error);
                    await new Promise(resolve => setTimeout(resolve, 1200));
                    continue;
                }
                return result;
            }

            if (['proxyauth', 'proxyhost', 'proxy', 'proxydown', 'proxyerror', 'proxynotallowed', 'timeout'].includes(result.status)) {
                if (proxy) lastProxyError = result;
                else lastDirectError = result;
                lastError = new Error(result.error || result.status);
                continue;
            }

            if (result.status === 'error') {
                if (proxy) lastProxyError = result;
                else lastDirectError = result;
                lastError = new Error(result.error || 'error');
                await new Promise(resolve => setTimeout(resolve, 500));
            }
        } catch (error) {
            lastError = error;
            if (error.message && error.message.toLowerCase().includes('insufficient')) {
                return {
                    status: 'error',
                    error: 'Multiplayer is off',
                    username,
                    uuid,
                    server: serverKey
                };
            }
            if (!proxy) {
                lastDirectError = { status: 'error', error: error.message, username, uuid, server: serverKey };
            }
            await new Promise(resolve => setTimeout(resolve, 250));
        }
    }

    if (lastDirectError) return lastDirectError;
    if (lastProxyError) return lastProxyError;
    throw lastError || new Error(`All connection attempts failed for ${serverKey}`);
}

class BanCheckResult {
    constructor(data = {}) {
        this.status = data.status in BAN_STATUSES ? data.status : BAN_STATUSES.UNKNOWN;
        this.reason = data.reason || null;
        this.source = data.source || 'protocol_handshake';
        this.checkedAt = data.checkedAt || new Date().toISOString();
        this.rawStatus = data.rawStatus || null;
        this.banId = data.banId || null;
        this.unbanTime = data.unbanTime || null;
    }

    toJSON() {
        return {
            status: this.status,
            reason: this.reason,
            source: this.source,
            checkedAt: this.checkedAt,
            rawStatus: this.rawStatus,
            banId: this.banId,
            unbanTime: this.unbanTime
        };
    }
}

class BanChecker {
    async check() {
        throw new Error('BanChecker.check() must be implemented by subclass');
    }
}

class HypixelBanChecker extends BanChecker {
    evaluateKickReason(rawText) {
        if (!rawText || typeof rawText !== 'string') return null;
        const parsed = parseServerKickReason('hypixel', rawText, null);
        if (parsed.ban === true) {
            return {
                status: BAN_STATUSES.BANNED,
                reason: parsed.banReason,
                banId: parsed.banId,
                unbanTime: parsed.unbanTime,
                rawStatus: rawText
            };
        }
        if (parsed.ban === false) {
            return {
                status: BAN_STATUSES.NOT_BANNED,
                reason: parsed.banReason,
                rawStatus: rawText
            };
        }
        return null;
    }

    async check(playerIdentifier, options = {}) {
        if (options.mockKickReason) {
            const kickEval = this.evaluateKickReason(options.mockKickReason);
            if (kickEval) {
                return new BanCheckResult({ ...kickEval, source: 'hypixel_protocol' });
            }
        }
        return new BanCheckResult({
            status: BAN_STATUSES.UNKNOWN,
            reason: playerIdentifier ? 'Direct handshake requires valid SSID' : 'Invalid identifier',
            source: 'hypixel_protocol'
        });
    }
}

const hypixelBanChecker = new HypixelBanChecker();
const checkHypixelBan = (player, options) => hypixelBanChecker.check(player, options);

const STATUS_ERROR_MESSAGES = {
    proxyauth: 'Invalid proxy authentication (username/password)',
    proxyhost: 'Invalid proxy host (getaddrinfo error)',
    proxy: 'Invalid proxy details',
    proxydown: 'Proxy is down!',
    proxynotallowed: 'Proxy ruleset rejected the connection (NotAllowed)'
};

async function bancheckSingle(profile, ssid, serverKey = 'hypixel', versionOverride = null) {
    const srv = SERVERS[serverKey] || SERVERS.hypixel;
    try {
        const result = await banchecker(profile.name, profile.id, ssid, serverKey, versionOverride);
        console.log(`[BANCHECK] [${srv.name}] Result: ${JSON.stringify(result)}`);

        if (result.status === 'unbanned') {
            return {
                status: BAN_STATUSES.NOT_BANNED,
                server: srv.id,
                serverName: srv.name,
                ban: false,
                banReason: 'Clean — can join',
                username: profile.name,
                uuid: profile.id
            };
        }

        if (result.status === 'kicked') {
            return parseServerKickReason(srv.id, result.reason, profile);
        }

        return {
            status: BAN_STATUSES.ERROR,
            server: srv.id,
            serverName: srv.name,
            banReason: result.error || STATUS_ERROR_MESSAGES[result.status] || 'Connection error',
            ban: `Couldn't check ban:`,
            username: profile.name,
            uuid: profile.id
        };
    } catch (error) {
        return {
            status: BAN_STATUSES.ERROR,
            server: srv.id,
            serverName: srv.name,
            ban: `Couldn't check ban:`,
            banReason: error.message || 'error',
            username: profile.name,
            uuid: profile.id
        };
    }
}

async function bancheckSingleWithRetry(profile, ssid, serverKey = 'hypixel') {
    const srv = SERVERS[serverKey] || SERVERS.hypixel;
    const supported = Array.isArray(mc.supportedVersions) ? mc.supportedVersions : [];
    const primaryUsed = resolveSupportedVersion(srv.version, srv.fallbackVersions);
    let result = await bancheckSingle(profile, ssid, serverKey, primaryUsed);

    const isVersionError = (res) =>
        res?.status === BAN_STATUSES.ERROR &&
        (res?.banReason === srv.versionErrorHint || /unsupported protocol version/i.test(String(res?.banReason || '')));

    if (isVersionError(result) && Array.isArray(srv.fallbackVersions)) {
        const candidates = srv.fallbackVersions.filter(v => v !== primaryUsed && (supported.length === 0 || supported.includes(v)));
        for (const fallbackVer of candidates) {
            await new Promise(r => setTimeout(r, 1200));
            result = await bancheckSingle(profile, ssid, serverKey, fallbackVer);
            if (!isVersionError(result)) {
                return result;
            }
        }
    }

    const isAuthThrottle =
        result?.status === BAN_STATUSES.UNKNOWN &&
        result?.banReason === 'Invalid SSID - authentication failed';
    if (isAuthThrottle) {
        await new Promise(r => setTimeout(r, 1500));
        result = await bancheckSingle(profile, ssid, serverKey, primaryUsed);
    }
    return result;
}

async function bancheck(ssid, targetServer = 'hypixel', options = {}) {
    if (!ssid || typeof ssid !== 'string' || ssid.length < 8) {
        return {
            banReason: 'invalid_token',
            ban: `Couldn't check ban:`,
            username: null,
            uuid: null
        };
    }

    console.log(`[BANCHECK] Starting ban check for SSID: ${ssid.substring(0, 10)}... (Server: ${targetServer})`);

    const profile = await getProfileData(ssid);
    if (!profile) {
        console.log(`[BANCHECK] Failed to get profile data - invalid SSID`);
        return {
            banReason: 'invalid_token',
            ban: `Couldn't check ban:`,
            username: null,
            uuid: null
        };
    }

    console.log(`[BANCHECK] Profile found: ${profile.name} (${profile.id})`);

    const normalizedTarget = (targetServer === 'both' || targetServer === 'all') ? 'all' : targetServer;
    const cacheKey = `${profile.id}:${normalizedTarget}`;

    if (!options.forceRefresh) {
        const cached = getCachedBanResult(cacheKey);
        if (cached) {
            console.log(`[BANCHECK] Returning cached result for ${profile.name} (${normalizedTarget})`);
            return cached;
        }
    }

    if (inFlightChecks.has(cacheKey)) {
        return inFlightChecks.get(cacheKey);
    }

    const workPromise = (async () => {
        if (normalizedTarget === 'all') {
            // Run sequentially with a short delay so Mojang sessionserver join calls do not collide
            const hypixelResult = await bancheckSingleWithRetry(profile, ssid, 'hypixel');
            await new Promise(r => setTimeout(r, 700));
            const donutResult = await bancheckSingleWithRetry(profile, ssid, 'donut');
            await new Promise(r => setTimeout(r, 700));
            const mcpvpResult = await bancheckSingleWithRetry(profile, ssid, 'mcpvp');

            const combined = {
                username: profile.name,
                uuid: profile.id,
                server: 'all',
                hypixel: hypixelResult,
                donut: donutResult,
                mcpvp: mcpvpResult,
                ban: hypixelResult.ban,
                banReason: hypixelResult.banReason,
                banId: hypixelResult.banId,
                unbanTime: hypixelResult.unbanTime,
                banTimeFormatted: hypixelResult.banTimeFormatted,
                donutBan: donutResult.ban,
                donutBanReason: donutResult.banReason,
                donutBanId: donutResult.banId,
                donutUnbanTime: donutResult.unbanTime,
                donutBanTimeFormatted: donutResult.banTimeFormatted,
                mcpvpBan: mcpvpResult.ban,
                mcpvpBanReason: mcpvpResult.banReason,
                mcpvpBanId: mcpvpResult.banId,
                mcpvpUnbanTime: mcpvpResult.unbanTime,
                mcpvpBanTimeFormatted: mcpvpResult.banTimeFormatted
            };

            if (hypixelResult.status !== BAN_STATUSES.ERROR || donutResult.status !== BAN_STATUSES.ERROR || mcpvpResult.status !== BAN_STATUSES.ERROR) {
                setCachedBanResult(cacheKey, combined);
            }
            return combined;
        }

        const singleResult = await bancheckSingleWithRetry(profile, ssid, normalizedTarget);
        let formatted = singleResult;
        if (normalizedTarget === 'donut') {
            formatted = {
                ...singleResult,
                donutBan: singleResult.ban,
                donutBanReason: singleResult.banReason,
                donutBanId: singleResult.banId,
                donutUnbanTime: singleResult.unbanTime,
                donutBanTimeFormatted: singleResult.banTimeFormatted
            };
        } else if (normalizedTarget === 'mcpvp') {
            formatted = {
                ...singleResult,
                mcpvpBan: singleResult.ban,
                mcpvpBanReason: singleResult.banReason,
                mcpvpBanId: singleResult.banId,
                mcpvpUnbanTime: singleResult.unbanTime,
                mcpvpBanTimeFormatted: singleResult.banTimeFormatted
            };
        }

        setCachedBanResult(cacheKey, formatted);
        return formatted;
    })().finally(() => {
        inFlightChecks.delete(cacheKey);
    });

    inFlightChecks.set(cacheKey, workPromise);
    return workPromise;
}

async function bancheckHypixel(ssid, options) {
    return bancheck(ssid, 'hypixel', options);
}

async function bancheckDonut(ssid, options) {
    return bancheck(ssid, 'donut', options);
}

async function bancheckMcpvp(ssid, options) {
    return bancheck(ssid, 'mcpvp', options);
}

async function bancheckAll(ssid, options) {
    return bancheck(ssid, 'all', options);
}

function applyBancheckResult(target, allBan) {
    if (!target || !allBan) return target;
    target.banchecked = true;
    target.ban = allBan.ban;
    target.banReason = allBan.banReason;
    target.banHypixel = allBan.hypixel || allBan;

    target.donutBanchecked = true;
    target.donutBan = allBan.donutBan;
    target.donutBanReason = allBan.donutBanReason;
    target.banDonut = allBan.donut || allBan;

    target.mcpvpBanchecked = true;
    target.mcpvpBan = allBan.mcpvpBan;
    target.mcpvpBanReason = allBan.mcpvpBanReason;
    target.banMcpvp = allBan.mcpvp || allBan;
    return target;
}

module.exports = {
    bancheck,
    bancheckHypixel,
    bancheckDonut,
    bancheckMcpvp,
    bancheckAll,
    applyBancheckResult,
    SERVERS,
    BAN_STATUSES,
    BanCheckResult,
    BanChecker,
    HypixelBanChecker,
    hypixelBanChecker,
    checkHypixelBan,
    extractKickText,
    getBanId,
    parseBanTime,
    parseServerKickReason,
    parseHypixelBanReason,
    parseDonutBanReason,
    parseMcpvpBanReason
};
