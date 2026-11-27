/**
 * Security Regression Test Suite for AutoSecure & MainBot
 * Tests real authorization, IDOR resistance, action TTL/legacy invalidation,
 * SQL injection resistance, secret redaction, log rotation/retention/permissions,
 * startup secret validation, and removal of unverified binaries.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

let sqlite;
try {
    sqlite = require('@journeyapps/sqlcipher');
} catch {
    sqlite = require('sqlite3');
}

const memDb = new sqlite.Database(':memory:');

function testQueryParams(query, params = [], method = 'all') {
    return new Promise((resolve, reject) => {
        const cleanMethod = query.trim().toUpperCase().startsWith('SELECT') ? (method === 'get' ? 'get' : 'all') : 'run';
        if (cleanMethod === 'run') {
            memDb.run(query, params, function (err) {
                if (err) return reject(err);
                resolve({ changes: this.changes, affectedRows: this.changes, lastID: this.lastID });
            });
        } else {
            memDb[cleanMethod](query, params, (err, rows) => {
                if (err) return reject(err);
                resolve(rows || []);
            });
        }
    });
}

// Intercept db/database before loading handlers so tests stay 100% isolated in memory
const dbModulePath = require.resolve('../db/database');
require.cache[dbModulePath] = {
    id: dbModulePath,
    filename: dbModulePath,
    loaded: true,
    exports: {
        db: memDb,
        queryParams: testQueryParams
    }
};

// Isolate isOwner cleanly against our test owners
const OWNER_ID = '111111111111111111';
const USER_A = '222222222222222222';
const USER_B = '333333333333333333';
const SUB_ALLOWED = '444444444444444444';
const SUB_DENIED = '555555555555555555';

const isOwnerPath = require.resolve('../db/isOwner');
require.cache[isOwnerPath] = {
    id: isOwnerPath,
    filename: isOwnerPath,
    loaded: true,
    exports: async (uid) => String(uid) === OWNER_ID
};

const {
    createOwnedAction,
    isUserAuthorizedForOwner,
    isAccountAuthorized,
    assertActionOwner,
    SENSITIVE_ACTION_TYPES
} = require('../autosecure/utils/security/authz');

const copytextBtn = require('../autosecure/Buttons/accounts/copytext');
const downloadaccBtn = require('../autosecure/Buttons/accounts/downloadacc');
const copyrecBtn = require('../autosecure/Buttons/accounts/copyrec');
const downloadrecBtn = require('../autosecure/Buttons/accounts/downloadrec');
const ssidBtn = require('../autosecure/Buttons/utils/ssid');
const phonessidBtn = require('../autosecure/Buttons/utils/phonessid');
const refreshssidBtn = require('../autosecure/Buttons/utils/refreshssid');
const authBtn = require('../autosecure/Buttons/accounts/authbutton');
const tfaBtn = require('../autosecure/Buttons/users/refreshtfa');
const securedataBtn = require('../autosecure/Buttons/accounts/securedata');
const minecraftBtn = require('../autosecure/Buttons/minecraft/minecraft');
const extrainfoBtn = require('../autosecure/Buttons/accounts/extrainformation');
const movesystemBtn = require('../autosecure/Buttons/extrautils/movesystemautosec');
const modalsystemModal = require('../autosecure/modals/utils/modalsystemautosec');
const checkbanBtn = require('../autosecure/Buttons/minecraft/checkbanmc');
const appealBtn = require('../autosecure/Buttons/extrautils/appeal');

const { sanitize, sanitizeString } = require('../autosecure/utils/logging/redactor');
const { createRotatingFileLogger, attachGlobalLoggerGuard } = require('../autosecure/utils/logging/interceptLogger');
const { validateStartupConfig } = require('../configLoader');

async function setupSchema() {
    await testQueryParams(`
        CREATE TABLE actions (
            id TEXT PRIMARY KEY,
            action TEXT,
            owner_id TEXT,
            created_at INTEGER,
            expires_at INTEGER
        )
    `);
    await testQueryParams(`CREATE TABLE accountsbyuser (user_id TEXT, uid TEXT)`);
    await testQueryParams(`CREATE TABLE accounts (uid TEXT PRIMARY KEY, secretkey TEXT, email TEXT, secemail TEXT)`);
    await testQueryParams(`CREATE TABLE extrainformation (uid TEXT PRIMARY KEY, username TEXT)`);
    await testQueryParams(`CREATE TABLE users (user_id TEXT, child TEXT, viewaccounts INTEGER DEFAULT 0, admin INTEGER DEFAULT 0, editblacklist INTEGER DEFAULT 0)`);
    await testQueryParams(`CREATE TABLE blacklisted (client_id TEXT, user_id TEXT, botnumber INTEGER)`);
    await testQueryParams(`CREATE TABLE blacklistedemails (client_id TEXT, email TEXT, botnumber INTEGER)`);

    await testQueryParams(`INSERT INTO accountsbyuser (user_id, uid) VALUES (?, ?)`, [USER_A, 'uid_user_a']);
    await testQueryParams(`INSERT INTO accounts (uid, secretkey, email, secemail) VALUES (?, ?, ?, ?)`, [
        'uid_user_a', 'JBSWY3DPEHPK3PXP', 'target@example.com', 'sec@example.com'
    ]);
    await testQueryParams(`INSERT INTO users (user_id, child, viewaccounts, admin, editblacklist) VALUES (?, ?, 1, 0, 1)`, [USER_A, SUB_ALLOWED]);
    await testQueryParams(`INSERT INTO users (user_id, child, viewaccounts, admin, editblacklist) VALUES (?, ?, 0, 0, 0)`, [USER_A, SUB_DENIED]);
}

function makeFakeJwt(expOffsetSec = 3600) {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'mc-test-uuid', exp: Math.floor(Date.now() / 1000) + expOffsetSec })).toString('base64url');
    return `${header}.${payload}.fakesignature1234567890`;
}

function createMockInteraction(userId, customId, extra = {}) {
    const replies = [];
    const interaction = {
        user: { id: userId },
        customId,
        deferred: false,
        replied: false,
        __ownedActionVerified: Boolean(extra.ownedActionVerified),
        __actionOwnerId: extra.actionOwnerId || null,
        fields: {
            getTextInputValue: (k) => extra.fields?.[k] || ''
        },
        deferReply: async () => {
            interaction.deferred = true;
        },
        deferUpdate: async () => {
            interaction.deferred = true;
        },
        reply: async (payload) => {
            interaction.replied = true;
            replies.push({ type: 'reply', payload });
            return payload;
        },
        editReply: async (payload) => {
            interaction.replied = true;
            replies.push({ type: 'editReply', payload });
            return payload;
        },
        update: async (payload) => {
            interaction.replied = true;
            replies.push({ type: 'update', payload });
            return payload;
        },
        showModal: async (modal) => {
            replies.push({ type: 'modal', modal });
            return modal;
        },
        _replies: replies
    };
    return interaction;
}

const mockClient = {
    username: USER_A,
    queryParams: testQueryParams
};

async function runTests() {
    await setupSchema();
    const results = [];

    async function testCase(name, fn) {
        try {
            await fn();
            results.push({ name, passed: true });
            console.log(`PASS: ${name}`);
        } catch (err) {
            results.push({ name, passed: false, error: err.stack || err.message });
            console.error(`FAIL: ${name}\n`, err);
        }
    }

    const fakeJwt = makeFakeJwt(3600);
    const actCopy = 'act_copy_111111111111111111111111';
    const actRec = 'act_rec_1111111111111111111111111';
    const actSsid = 'act_ssid_111111111111111111111111';
    const actPhone = 'act_phon_111111111111111111111111';
    const actAuth = 'act_auth_111111111111111111111111';
    const actTfa = 'act_tfa_1111111111111111111111111';
    const actExpired = 'act_exp_1111111111111111111111111';
    const actLegacy = 'act_leg_1111111111111111111111111';

    await createOwnedAction(testQueryParams, {
        id: actCopy,
        action: `copyText|${USER_A}|IgnTest|Yes|None|RECDE-RECDE-RECDE-RECDE-RECDE|email@test.local|sec@test.local|JBSWY3DPEHPK3PXP|Pass1234!|hypixelClean`,
        ownerId: USER_A
    });
    await createOwnedAction(testQueryParams, {
        id: actRec,
        action: `copyrec|${USER_A}|email@test.local|sec@test.local|Pass1234!|RECDE-RECDE-RECDE-RECDE-RECDE`,
        ownerId: USER_A
    });
    await createOwnedAction(testQueryParams, {
        id: actSsid,
        action: `ssid|${fakeJwt}`,
        ownerId: USER_A
    });
    await createOwnedAction(testQueryParams, {
        id: actPhone,
        action: `phonessid|${fakeJwt}`,
        ownerId: USER_A
    });
    await createOwnedAction(testQueryParams, {
        id: actAuth,
        action: `auth|JBSWY3DPEHPK3PXP`,
        ownerId: USER_A
    });
    await createOwnedAction(testQueryParams, {
        id: actTfa,
        action: `tfa|JBSWY3DPEHPK3PXP`,
        ownerId: USER_A
    });

    // Expired action
    await testQueryParams(
        `INSERT INTO actions (id, action, owner_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
        [actExpired, 'copyText|ExpIgn|e|s|p|r|k|n', USER_A, Date.now() - 10000, Date.now() - 1000]
    );
    // Legacy unowned action (null owner_id)
    await testQueryParams(
        `INSERT INTO actions (id, action, owner_id, created_at, expires_at) VALUES (?, ?, NULL, ?, ?)`,
        [actLegacy, `ssid|${fakeJwt}`, Date.now() - 10000, Date.now() + 100000]
    );

    // 1. Authorized User
    await testCase('1. Authorized user & permitted sub-user can access owned actions', async () => {
        const iCopy = createMockInteraction(USER_A, `copyText|${actCopy}`);
        await copytextBtn.callback(mockClient, iCopy);
        assert.strictEqual(iCopy._replies.length, 1);
        assert(iCopy._replies[0].payload.content.includes('Username: IgnTest'));
        assert(iCopy._replies[0].payload.content.includes('note : hypixelClean'));

        const iDl = createMockInteraction(USER_A, `downloadacc|${actCopy}`);
        await downloadaccBtn.callback(mockClient, iDl);
        assert(iDl._replies[0].payload.files && iDl._replies[0].payload.files.length === 1);

        const iSsid = createMockInteraction(USER_A, `ssid|${actSsid}`);
        await ssidBtn.callback(mockClient, iSsid);
        assert(iSsid._replies[0].payload.embeds[0].description.includes(fakeJwt));

        const iPhone = createMockInteraction(USER_A, `phonessid|${actPhone}`);
        await phonessidBtn.callback(mockClient, iPhone);
        assert.strictEqual(iPhone._replies[0].payload.content, fakeJwt);

        const iSub = createMockInteraction(SUB_ALLOWED, `auth|${USER_A}|uid_user_a`);
        await authBtn.callback(mockClient, iSub);
        assert.strictEqual(iSub._replies[0].payload.embeds[0].data.title, 'Authenticator Code');
    });

    // 2. Unauthorized User (default-deny)
    await testCase('2. Unauthorized user & unprivileged sub-user are denied by default', async () => {
        assert.strictEqual(await isUserAuthorizedForOwner(mockClient, '', USER_A, ['viewaccounts'], testQueryParams), false);
        assert.strictEqual(await isUserAuthorizedForOwner(mockClient, 'not-a-snowflake', USER_A, ['viewaccounts'], testQueryParams), false);
        assert.strictEqual(await isUserAuthorizedForOwner(mockClient, SUB_DENIED, USER_A, ['viewaccounts'], testQueryParams), false);
        assert.strictEqual(await isAccountAuthorized(mockClient, SUB_DENIED, 'uid_user_a', null, ['viewaccounts'], testQueryParams), false);

        const iSec = createMockInteraction(USER_B, 'securedata|a|b|c|d', { ownedActionVerified: false });
        await securedataBtn.callback(mockClient, iSec);
        assert(iSec._replies[0].payload.content.toLowerCase().includes('permission'));
    });

    // 3. Cross-user access (User B -> User A)
    await testCase('3. Cross-user access (IDOR) blocked across all handlers & forged customIds', async () => {
        const tests = [
            [copytextBtn, `copyText|${actCopy}`],
            [downloadaccBtn, `downloadacc|${actCopy}`],
            [copyrecBtn, `copyrec|${actRec}`],
            [downloadrecBtn, `downloadrec|${actRec}`],
            [ssidBtn, `ssid|${actSsid}`],
            [phonessidBtn, `phonessid|${actPhone}`],
            [phonessidBtn, `phonessid|${'A'.repeat(45)}`], // raw token echo attack
            [refreshssidBtn, `refreshssid|raw_xbl_secret`],
            [authBtn, `auth|${USER_A}|uid_user_a`],
            [authBtn, `auth|JBSWY3DPEHPK3PXP`], // raw secret key attack
            [tfaBtn, `tfa|${USER_A}|uid_user_a`],
            [tfaBtn, `tfa|JBSWY3DPEHPK3PXP`], // raw secret key attack
            [minecraftBtn, `minecraft|uid_user_a`],
            [extrainfoBtn, `extrainformation|${USER_A}|uid_user_a`],
            [appealBtn, `appeal|${fakeJwt}`],
            [checkbanBtn, `checkbanmc|${fakeJwt}|hypixel`]
        ];

        for (const [handler, cid] of tests) {
            const inter = createMockInteraction(USER_B, cid);
            await handler.callback(mockClient, inter);
            const last = inter._replies[inter._replies.length - 1];
            assert(last, `Expected reply for ${cid}`);
            const text = JSON.stringify(last.payload).toLowerCase();
            assert(!text.includes(fakeJwt.toLowerCase()), `Leaked JWT on ${cid}`);
            assert(!text.includes('pass1234!'), `Leaked password on ${cid}`);
            assert(!text.includes('recde-recde'), `Leaked recovery code on ${cid}`);
            assert(!text.includes('authenticator code'), `Leaked OTP on ${cid}`);
        }

        // Cross-user & SQL injection attempt on movesystem / modalsystem
        const iMoveSql = createMockInteraction(USER_B, `movesystem|sqlite_master;DROP|1|forward|1|${USER_A}`);
        await movesystemBtn.callback(mockClient, iMoveSql);
        assert(iMoveSql._replies[0].payload.content.includes('Invalid blacklist table'));

        const iMoveCross = createMockInteraction(USER_B, `movesystem|blacklisted|1|forward|1|${USER_A}`);
        await movesystemBtn.callback(mockClient, iMoveCross);
        assert(iMoveCross._replies[0].payload.content.toLowerCase().includes('permission'));

        const iModalSql = createMockInteraction(USER_B, `modalsystem|accounts|1|add|1|${USER_A}`, { fields: { entry_input: 'x' } });
        await modalsystemModal.callback(mockClient, iModalSql);
        assert(iModalSql._replies[0].payload.content.includes('Invalid blacklist table'));

        const iModalCross = createMockInteraction(USER_B, `modalsystem|blacklisted|1|add|1|${USER_A}`, { fields: { entry_input: USER_B } });
        await modalsystemModal.callback(mockClient, iModalCross);
        assert(iModalCross._replies[0].payload.content.toLowerCase().includes('permission'));
    });

    // 4. Expired action
    await testCase('4. Expired action returns EXPIRED, denies access, and is cleaned up', async () => {
        const res = await assertActionOwner(mockClient, USER_A, actExpired, { expectedType: 'copyText', dbExec: testQueryParams });
        assert.strictEqual(res.ok, false);
        assert.strictEqual(res.code, 'EXPIRED');
        const remaining = await testQueryParams(`SELECT id FROM actions WHERE id = ?`, [actExpired]);
        assert.strictEqual(remaining.length, 0);
    });

    // 5. Missing / Non-existent action
    await testCase('5. Non-existent action returns NOT_FOUND and denies safely', async () => {
        const res = await assertActionOwner(mockClient, USER_A, 'does_not_exist_123456789012345', { expectedType: 'copyText', dbExec: testQueryParams });
        assert.strictEqual(res.ok, false);
        assert.strictEqual(res.code, 'NOT_FOUND');
    });

    // 6. Legacy unowned action (missing owner_id)
    await testCase('6. Legacy unowned action missing owner_id is denied (UNOWNED_LEGACY)', async () => {
        assert(SENSITIVE_ACTION_TYPES.has('ssid'));
        const res = await assertActionOwner(mockClient, USER_A, actLegacy, { expectedType: 'ssid', dbExec: testQueryParams });
        assert.strictEqual(res.ok, false);
        assert.strictEqual(res.code, 'UNOWNED_LEGACY');

        const inter = createMockInteraction(USER_A, `ssid|${actLegacy}`);
        await ssidBtn.callback(mockClient, inter);
        assert(inter._replies[0].payload.content.toLowerCase().includes('permission'));
    });

    // 7. Database error handling
    await testCase('7. Database errors fail closed (default-deny) without crashing', async () => {
        const failingDb = async () => {
            throw new Error('SQLITE_BUSY simulated failure');
        };
        const res = await assertActionOwner(mockClient, USER_A, actCopy, { expectedType: 'copyText', dbExec: failingDb });
        assert.strictEqual(res.ok, false);
        assert.strictEqual(res.code, 'DB_ERROR');
        assert.strictEqual(await isAccountAuthorized(mockClient, USER_A, 'uid_user_a', null, ['viewaccounts'], failingDb), false);
    });

    // 8. Concurrent interactions
    await testCase('8. Concurrent duplicate interactions resolve consistently without cross-leak', async () => {
        const concPromises = [];
        for (let i = 0; i < 15; i++) {
            const ownerInter = createMockInteraction(USER_A, `copyText|${actCopy}`);
            const attackerInter = createMockInteraction(USER_B, `copyText|${actCopy}`);
            concPromises.push(
                copytextBtn.callback(mockClient, ownerInter).then(() => ownerInter),
                copytextBtn.callback(mockClient, attackerInter).then(() => attackerInter)
            );
        }
        const completed = await Promise.all(concPromises);
        for (let i = 0; i < completed.length; i += 2) {
            assert(completed[i]._replies[0].payload.content.includes('Username: IgnTest'));
            const deniedMsg = String(completed[i + 1]._replies[0].payload.content || '').toLowerCase();
            assert(deniedMsg.includes('authorized') || deniedMsg.includes('permission') || deniedMsg.includes('denied'), `Unexpected denial text: ${deniedMsg}`);
        }
    });

    // 9. Logger redaction (strings, nested objects, third-party Axios errors, debug flag ignored, rotation & permissions)
    await testCase('9. Logger redacts all secret categories, ignores DISABLE_LOG_REDACTION, and rotates logs safely', async () => {
        process.env.DISABLE_LOG_REDACTION = 'true';
        process.env.NODE_ENV = 'development';

        const tempLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autosec-logtest-'));
        try {
            attachGlobalLoggerGuard({ logDir: tempLogDir, maxFileSizeBytes: 500, maxFiles: 3, retentionDays: 7 });

            const secrets = [
                'SuperSecretPass99!',
                'ABCDE-FGHIJ-KLMNO-PQRST-UVWXY',
                'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig1234567890abcdef',
                'webhook_secret_token_9876543210',
                'cookie_secret_val_xyz123',
                'mail_api_key_secret_abc999',
                'oauth_refresh_tok_555666',
                'bearer_access_tok_777888'
            ];

            const errObj = new Error(`Request failed https://api.example.com/v1?api_key=${secrets[5]}&token=${secrets[6]}`);
            errObj.config = {
                url: `https://api.example.com/auth?code=123456`,
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${secrets[7]}`,
                    Cookie: `__Host-MSAAUTHP=${secrets[4]}`
                },
                data: { password: secrets[0], recoveryCode: secrets[1] }
            };
            errObj.response = {
                status: 401,
                headers: { 'set-cookie': `AMRPSSecAuth=${secrets[4]}; HttpOnly` },
                data: {
                    accessToken: secrets[2],
                    webhook: `https://discord.com/api/webhooks/123456789012345678/${secrets[3]}`
                }
            };

            const sanitizedErr = sanitize(errObj);
            const dumped = JSON.stringify({
                msg: sanitizedErr.message,
                stack: sanitizedErr.stack,
                cfg: sanitizedErr.config,
                resp: sanitizedErr.response
            });

            for (const s of secrets) {
                assert(!dumped.includes(s), `Secret leaked in sanitized object: ${s}`);
            }

            const strDump = sanitizeString(
                `BOT_TOKEN=MTIzNDU2Nzg5MDEyMzQ1Njc4OTA1Ng.AbCdEf.xyz123456789012345678901234567 ` +
                `NOTIFIER_WEBHOOK=https://discord.com/api/webhooks/123456789/${secrets[3]} ` +
                `https://user:${secrets[0]}@proxy.local:8080 Cookie: __Host-MSAAUTH=${secrets[4]}`
            );
            assert(!strDump.includes(secrets[0]));
            assert(!strDump.includes(secrets[3]));
            assert(!strDump.includes(secrets[4]));
            assert(!strDump.includes('MTIzNDU2'));

            // Rotation & retention verification
            const rot = createRotatingFileLogger({ logDir: tempLogDir, baseName: 'rot', maxFileSizeBytes: 250, maxFiles: 2, retentionDays: 7 });
            const oldBackup = path.join(tempLogDir, 'rot.99.log');
            fs.writeFileSync(oldBackup, 'stale');
            const oldTime = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
            fs.utimesSync(oldBackup, oldTime, oldTime);
            rot.prune();
            assert.strictEqual(fs.existsSync(oldBackup), false, 'Expired log archive should be pruned');

            for (let i = 0; i < 8; i++) {
                rot.writeLine('INFO', `Line ${i} password=${secrets[0]} recovery=${secrets[1]}`);
            }
            const activeContent = fs.readFileSync(rot.activePath, 'utf8');
            assert(!activeContent.includes(secrets[0]));
            assert(!activeContent.includes(secrets[1]));
            assert(fs.existsSync(path.join(tempLogDir, 'rot.1.log')), 'Log rotation should create rot.1.log');
        } finally {
            fs.rmSync(tempLogDir, { recursive: true, force: true });
        }
    });

    // 10. Startup config validation, secret cleanup & SchubiAuthV2 removal
    await testCase('10. Startup config rejects missing secrets; hardcoded key & SchubiAuthV2.jar removed', async () => {
        assert.throws(() => {
            validateStartupConfig({ tokens: [] }, { NODE_ENV: 'production', JWT_SECRET: 'short' }, { strict: true });
        }, /Startup configuration validation failed/);

        const validCheck = validateStartupConfig(
            { tokens: ['valid-token-placeholder-len-over-10'], jwtsecret: 'A'.repeat(32), authkey: 'B'.repeat(32), dbEncryptionKey: 'C'.repeat(32), mailApi: { apiKey: 'D'.repeat(16) } },
            { NODE_ENV: 'production' },
            { strict: true }
        );
        assert.strictEqual(validCheck.ok, true);

        const mailClientSrc = fs.readFileSync(path.resolve(__dirname, '../autosecure/utils/emails/mailApiClient.js'), 'utf8');
        assert(!mailClientSrc.includes('8853067346148af0c072071ddac92f63'), 'Hardcoded Mail API key must not exist');

        assert.strictEqual(fs.existsSync(path.resolve(__dirname, '../mainbot/Buttons/helperpanel/SchubiAuthV2.jar')), false, 'SchubiAuthV2.jar must be removed');
        assert.strictEqual(fs.existsSync(path.resolve(__dirname, '../.env.example')), true, '.env.example must exist');
    });

    const failed = results.filter(r => !r.passed);
    console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed, ${failed.length} failed.`);
    memDb.close();
    process.exit(failed.length > 0 ? 1 : 0);
}

runTests().catch((err) => {
    console.error('Fatal test runner error:', err);
    process.exit(1);
});
