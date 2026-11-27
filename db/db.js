const { join } = require("path");
const path = join(__dirname, "database.db");
const config = require("../config.json");
const { getnewkey } = require("../autosecure/utils/hypixelapi/getnewkey.js");
const { queryParams, db } = require("./database.js");

const defaultPfp = String(config.defaultpfp || '').replace(/'/g, "''");
const domainCount = Array.isArray(config.domains) && config.domains.length > 0 ? config.domains.length : 2;
const defaultDomain = `Rotate (${domainCount} ${domainCount === 1 ? 'Domain' : 'Domains'})`;

const queries = {
  secureconfig: `CREATE TABLE IF NOT EXISTS secureconfig(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    exploit INTEGER DEFAULT 1,
    auto_secure INTEGER DEFAULT 1,
    change_ign INTEGER DEFAULT 0,
    multiplayer INTEGER DEFAULT 0,
    oauthapps INTEGER DEFAULT 1,
    removedevices INTEGER DEFAULT 1,
    changegamertag INTEGER DEFAULT 0,
    signout INTEGER DEFAULT 1,
    autoquarantine INTEGER DEFAULT 0,
    checkban INTEGER DEFAULT 1,
    changeprimary INTEGER DEFAULT 1,
    secureifnomc INTEGER DEFAULT 1,
    addzyger INTEGER DEFAULT 1,
    subscribemail INTEGER DEFAULT 1,
    changedob INTEGER DEFAULT 0,
    changename INTEGER DEFAULT 0,
    changepfp INTEGER DEFAULT 0,
    changelanguage INTEGER DEFAULT 0,
    removelinkednumbers INTEGER DEFAULT 1,
    changeskin INTEGER DEFAULT 0,
    skinurl TEXT,
    removecards INTEGER DEFAULT 1,
    leavefamily INTEGER DEFAULT 1,
    language TEXT,
    prefix TEXT DEFAULT "HachiiroMC",
    dob TEXT,
    pfp TEXT DEFAULT '',
    domain TEXT DEFAULT '${defaultDomain}'
  )`,

  notifications: `CREATE TABLE IF NOT EXISTS notifications(
    id TEXT PRIMARY KEY,
    userid TEXT,
    time INTEGER,
    checked INTEGER DEFAULT 0
  )`,

  settings: `CREATE TABLE IF NOT EXISTS settings(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    hidenonmc NUMBER DEFAULT 0,
    showleaderboard NUMBER DEFAULT 1,
    sortingtype TEXT DEFAULT 'time_desc',
    encodedpassword TEXT
  )`,

  autosecure: `CREATE TABLE IF NOT EXISTS autosecure (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    lastsavedname TEXT,
    postserver TEXT,
    creationdate INTEGER,
    server_id TEXT,
    token TEXT,
    user_id TEXT,
    prefix TEXT DEFAULT "HachiiroMC",
    aftersecure TEXT DEFAULT 'nothing',
    blacklistemails INTEGER DEFAULT 1,
    ping TEXT DEFAULT '@everyone',
    exploit INTEGER DEFAULT 1,
    webhook TEXT,
    auto_secure INTEGER DEFAULT 1,
    change_ign INTEGER DEFAULT 0,
    multiplayer INTEGER DEFAULT 0,
    oauthapps INTEGER DEFAULT 1,
    removedevices INTEGER DEFAULT 1,
    changegamertag INTEGER DEFAULT 0,
    signout INTEGER DEFAULT 1,
    autoquarantine INTEGER DEFAULT 0,
    checkban INTEGER DEFAULT 1,
    claiming INTEGER DEFAULT 0,
    changeprimary INTEGER DEFAULT 1,
    changedob INTEGER DEFAULT 0,
    changename INTEGER DEFAULT 0,
    changepfp INTEGER DEFAULT 0,
    changelanguage INTEGER DEFAULT 0,
    secureifnomc INTEGER DEFAULT 1,
    addzyger INTEGER DEFAULT 1,
    subscribemail INTEGER DEFAULT 1,
    validateusername INTEGER DEFAULT 1,
    dob TEXT,
    name TEXT,
    pfp TEXT DEFAULT '${defaultPfp}',
    language TEXT,
    verifymsg TEXT,
    oauth_link TEXT,
    logs_channel TEXT,
    notification_channel TEXT,
    hits_channel TEXT,
    users_channel TEXT,
    activity TEXT,
    domain TEXT DEFAULT '${defaultDomain}',
    verification_type NUMBER DEFAULT 0,
    changeskin INTEGER DEFAULT 0,
    skinurl TEXT,
    checkban_hypixel INTEGER DEFAULT 1,
    checkban_donut INTEGER DEFAULT 1,
    removecards INTEGER DEFAULT 0,
    removesubs INTEGER DEFAULT 0,
    removelinkednumbers INTEGER DEFAULT 1,
    leavefamily INTEGER DEFAULT 1,
    note TEXT
  )`,

  profiles: `CREATE TABLE IF NOT EXISTS profiles(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    embed TEXT
  )`,

  embeds: `CREATE TABLE IF NOT EXISTS embeds(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    type TEXT,
    embed TEXT
  )`,

  modals: `CREATE TABLE IF NOT EXISTS modals(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    type TEXT,
    modal TEXT
  )`,

  buttons: `CREATE TABLE IF NOT EXISTS buttons(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    type TEXT,
    button TEXT
  )`,

  presets: `CREATE TABLE IF NOT EXISTS presets(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    name TEXT,
    preset TEXT,
    buttonlabel TEXT,
    buttonlink TEXT,
    time INTEGER
  )`,

  users: `CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    child TEXT,
    claiming NUMBER DEFAULT 1,
    usedmbuttons NUMBER DEFAULT 0,
    editclaiming NUMBER DEFAULT 0,
    editbuttons NUMBER DEFAULT 0,
    editbot NUMBER DEFAULT 0,
    editmodals NUMBER DEFAULT 0,
    editembeds NUMBER DEFAULT 0,
    editautosecure NUMBER DEFAULT 0,
    editphisher NUMBER DEFAULT 0,
    editpresets NUMBER DEFAULT 0,
    editblacklist NUMBER DEFAULT 0,
    usestatsbutton NUMBER DEFAULT 0,
    sendembeds NUMBER DEFAULT 0,
    claimedamount NUMBER DEFAULT 0,
    claimstreak NUMBER DEFAULT 0,
    split NUMBER DEFAULT 1,
    rest NUMBER DEFAULT 0,
    addedby TEXT,
    addedtime TEXT
  )`,

  blacklisted: `CREATE TABLE IF NOT EXISTS blacklisted(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    client_id TEXT,
    user_id TEXT
  )`,

  blacklistedemails: `CREATE TABLE IF NOT EXISTS blacklistedemails(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    client_id TEXT,
    email TEXT
  )`,

  unclaimed: `CREATE TABLE IF NOT EXISTS unclaimed(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    botnumber INTEGER DEFAULT 1,
    user_id TEXT,
    username TEXT,
    date INTEGER,
    data TEXT
  )`,

  slots: `CREATE TABLE IF NOT EXISTS slots(
    user_id TEXT PRIMARY KEY,
    slots INTEGER
  )`,

  unusedslots: `CREATE TABLE IF NOT EXISTS unusedslots(
    unusedslots TEXT PRIMARY KEY
  )`,

  trial: `CREATE TABLE IF NOT EXISTS trial(
    user_id TEXT PRIMARY KEY,
    trial TEXT
  )`,

  email_notifier: `CREATE TABLE IF NOT EXISTS email_notifier(
    user_id TEXT,
    email TEXT
  )`,

  registeredemails: `CREATE TABLE IF NOT EXISTS registeredemails(
    user_id TEXT,
    email TEXT
  )`,

  quarantine: `CREATE TABLE IF NOT EXISTS quarantine(
    id TEXT PRIMARY KEY,
    user_id TEXT,
    ssid TEXT,
    uuid TEXT,
    name TEXT,
    time TEXT
  )`,

  proxies: `CREATE TABLE IF NOT EXISTS proxies(
    user_id TEXT,
    proxy TEXT
  )`,

  
accountsbyuser: `CREATE TABLE IF NOT EXISTS accountsbyuser(
  user_id TEXT,
  uid TEXT,
  time TEXT,
  claimed INTEGER DEFAULT 0
)`,


  usedLicenses: `CREATE TABLE IF NOT EXISTS usedLicenses(
    license TEXT UNIQUE,
    user_id TEXT,
    expiry TEXT,
    one_day_warning_sent INTEGER DEFAULT 0,
    seven_day_warning_sent INTEGER DEFAULT 0,
    istrial INTEGER DEFAULT 0 
  )`,

  emails: `CREATE TABLE IF NOT EXISTS emails(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender TEXT,
    receiver TEXT,
    subject TEXT,
    description TEXT,
    time TEXT,
    ip TEXT
  )`,

  licenses: `CREATE TABLE IF NOT EXISTS licenses(
    license TEXT UNIQUE,
    duration TEXT
  )`,

  web_licenses: `CREATE TABLE IF NOT EXISTS web_licenses(
    license TEXT UNIQUE,
    duration TEXT,
    created_at INTEGER,
    created_by TEXT
  )`,

  web_access: `CREATE TABLE IF NOT EXISTS web_access(
    user_id TEXT PRIMARY KEY,
    expiry TEXT,
    last_license TEXT,
    updated_at INTEGER
  )`,

  autosecureblacklist: `CREATE TABLE IF NOT EXISTS autosecureblacklist(
    user_id TEXT UNIQUE,
    reason TEXT 
  )`,

  apikey: `CREATE TABLE IF NOT EXISTS apikey (
  id INTEGER,
  apikey TEXT,
  status INTEGER DEFAULT 0,
  time TEXT
)`,

  stats: `CREATE TABLE IF NOT EXISTS stats(
    name TEXT PRIMARY KEY,
    stats TEXT,
    last_updated INTEGER
  )`,

  cosmetics: `CREATE TABLE IF NOT EXISTS cosmetics(
    name TEXT PRIMARY KEY,
    cosmetics TEXT,
    last_updated INTEGER
  )`,

  actions: `CREATE TABLE IF NOT EXISTS actions(
    id TEXT PRIMARY KEY,
    action TEXT,
    owner_id TEXT,
    created_at INTEGER,
    expires_at INTEGER
  )`,

  controlbot: `CREATE TABLE IF NOT EXISTS controlbot(
    id INTEGER PRIMARY KEY,
    activity_type TEXT,
    activity_name TEXT,
    leaderboardid TEXT,
    status TEXT,
    channelsent TEXT,
    message_id TEXT,
    version REAL DEFAULT 1.0,
    ticketcount INTEGER DEFAULT 0,
    proxy TEXT
  )`,

  status: `CREATE TABLE IF NOT EXISTS status(
    uid TEXT PRIMARY KEY,
    msauth TEXT,
    username TEXT,
    recoverycode TEXT,
    secretkey TEXT,
    email TEXT,
    secemail TEXT,
    password TEXT,
    multiplayer TEXT,
    oauths TEXT
  )`,

  extrainformation: `CREATE TABLE IF NOT EXISTS extrainformation(
    uid TEXT PRIMARY KEY,
    ip TEXT,
    mspoints TEXT,
    family TEXT,
    leftfamily TEXT,
    gtg TEXT,
    signout TEXT,
    exploit TEXT,
    oauthsafter TEXT,
    oauthsbefore TEXT,
    devices TEXT,
    ogo TEXT,
    purchases TEXT,
    cards TEXT,
    subscriptions TEXT,
    newinfo TEXT,
    newpfp TEXT,
    newgamertag TEXT,
    security TEXT,
    oldaliases TEXT,
    newaliases TEXT,
    addresses TEXT,
    multiplayer TEXT,
    apppasswords TEXT,
    devicestatus TEXT,
    msbalance TEXT,
    xblrefresh TEXT,
    creationdate TEXT,
    changedusername TEXT,
    hasmc TEXT,
    namechange TEXT,
    mcitems TEXT,
    playstation TEXT,
    minecoin TEXT,
    ssid TEXT,
    capes TEXT,
    lunar TEXT,
    username TEXT,
    donut TEXT
  )`,

  accounts: `CREATE TABLE IF NOT EXISTS accounts(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT UNIQUE,
    user_id TEXT,
    username TEXT,
    ownsmc TEXT,
    capes TEXT,
    email TEXT,
    recoverycode TEXT,
    secemail TEXT,
    secretkey TEXT,
    password TEXT,
    stats_id TEXT,
    time TEXT
  )`,

  leaderboard: `CREATE TABLE IF NOT EXISTS leaderboard(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    networth INTEGER,
    amount INTEGER
  )`,
  unappealed: `CREATE TABLE IF NOT EXISTS unappealed(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    ssid TEXT
  )`,
  finishedappeal: `CREATE TABLE IF NOT EXISTS finishedappeal(
    id TEXT,
    data TEXT
  )`,

  gift_links: `CREATE TABLE IF NOT EXISTS gift_links(
    code TEXT PRIMARY KEY,
    bot_user_id TEXT,
    bot_number INTEGER DEFAULT 1,
    order_name TEXT,
    original_price TEXT,
    sale_price TEXT,
    coupon TEXT,
    domain TEXT,
    created_at INTEGER
  )`,

  banned_ips: `CREATE TABLE IF NOT EXISTS banned_ips(
    ip TEXT PRIMARY KEY,
    reason TEXT,
    banned_by TEXT,
    banned_at INTEGER
  )`,

  // Indexes for high-speed lookups & concurrency optimization
  idx_autosecure_user_bot: `CREATE INDEX IF NOT EXISTS idx_autosecure_user_bot ON autosecure(user_id, botnumber)`,
  idx_users_user_bot: `CREATE INDEX IF NOT EXISTS idx_users_user_bot ON users(user_id, botnumber)`,
  idx_usedlicenses_expiry: `CREATE INDEX IF NOT EXISTS idx_usedlicenses_expiry ON usedLicenses(expiry)`,
  idx_usedlicenses_user: `CREATE INDEX IF NOT EXISTS idx_usedlicenses_user ON usedLicenses(user_id)`,
  idx_quarantine_user: `CREATE INDEX IF NOT EXISTS idx_quarantine_user ON quarantine(user_id)`,
  idx_quarantine_time: `CREATE INDEX IF NOT EXISTS idx_quarantine_time ON quarantine(time)`,
  idx_notifications_user: `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(userid)`,
  idx_notifications_checked: `CREATE INDEX IF NOT EXISTS idx_notifications_checked ON notifications(checked)`,
  idx_accounts_user: `CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id)`,
  idx_accountsbyuser_user: `CREATE INDEX IF NOT EXISTS idx_accountsbyuser_user ON accountsbyuser(user_id)`,
  idx_stats_name: `CREATE INDEX IF NOT EXISTS idx_stats_name ON stats(name)`,
  idx_cosmetics_name: `CREATE INDEX IF NOT EXISTS idx_cosmetics_name ON cosmetics(name)`,
  idx_web_access_expiry: `CREATE INDEX IF NOT EXISTS idx_web_access_expiry ON web_access(expiry)`,
  idx_leaderboard_user: `CREATE UNIQUE INDEX IF NOT EXISTS idx_leaderboard_user ON leaderboard(user_id)`,

  invoices: `CREATE TABLE IF NOT EXISTS invoices(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id TEXT UNIQUE,
    price REAL,
    address TEXT,
    wallet TEXT,
    license TEXT,
    available_until INTEGER,
    user_id TEXT,
    creator TEXT,
    status TEXT DEFAULT 'pending'
  )`,

  logs: `CREATE TABLE IF NOT EXISTS logs(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    txid TEXT UNIQUE,
    license TEXT,
    price REAL,
    wallet TEXT,
    address TEXT,
    user_id TEXT,
    creator TEXT,
    invoice_id TEXT,
    timestamp INTEGER DEFAULT (strftime('%s', 'now'))
  )`,

  skyblock_stats: `CREATE TABLE IF NOT EXISTS skyblock_stats(
    id TEXT PRIMARY KEY,
    data TEXT
  )`,

  v_all_accounts: `CREATE VIEW IF NOT EXISTS v_all_accounts AS
    SELECT 
      a.uid,
      a.user_id AS discord_user_id,
      a.username,
      a.ownsmc,
      a.capes,
      a.email,
      a.recoverycode,
      a.secemail,
      a.secretkey,
      a.password,
      a.stats_id,
      a.time AS timestamp,
      e.ip,
      e.creationdate,
      e.cards AS cardstatus,
      e.devicestatus,
      e.hasmc,
      CASE 
        WHEN a.email = 'Locked!' THEN 'LOCKED'
        WHEN a.username = 'xbl failed' THEN 'XBL_FAILED'
        WHEN a.password IS NOT NULL AND a.password != '' THEN 'SUCCESS'
        ELSE 'INCOMPLETE'
      END AS health_status,
      'Completed' AS process_status
    FROM accounts a
    LEFT JOIN extrainformation e ON a.uid = e.uid`,

  v_failed_accounts: `CREATE VIEW IF NOT EXISTS v_failed_accounts AS
    SELECT * FROM v_all_accounts WHERE health_status != 'SUCCESS'`
};


function scheduleAction(time, action) {
  const delay = time - Date.now();
  if (delay > 0) {
    setTimeout(action, delay);
  } else {
    action();
  }
}






async function checkApiKey() {
  try {
    const { haslifetimekey } = require('./getkey.js');
    let haskey = await haslifetimekey();
    
    if (haskey) {
      scheduleAction(Date.now() + 3600000, checkApiKey);
      return;
    }

    const results = await queryParams("SELECT apikey, time FROM apikey WHERE id = ?", [1]);
    if (results.length === 0 || !results[0].apikey) {
      scheduleAction(Date.now() + 3600000, checkApiKey);
      return;
    }

    const { time: timefromdbRaw } = results[0];
    const timenow = Date.now();
    if (timefromdbRaw && Number(timefromdbRaw) < timenow) {
      scheduleAction(Date.now() + 3600000, checkApiKey);
      return;
    }

    scheduleAction(Date.now() + 3600000, checkApiKey);
  } catch (err) {
    scheduleAction(Date.now() + 3600000, checkApiKey);
  }
}

async function initializeDB() {
  try {
    for (const [key, query] of Object.entries(queries)) {
      try {
        await new Promise((resolve, reject) => {
          db.run(query, [], (err) => {
            if (err) {
              reject(err);
            } else {
              resolve();
            }
          });
        });
      } catch (err) {
        console.error(`[DB] Error initializing table/query for '${key}'. Ensure database integrity.`);
        return false;
      }
    }

    // Automatic column migration for extrainformation
    try {
      const tableInfo = await queryParams("PRAGMA table_info(extrainformation);");
      const columns = (tableInfo || []).map(col => col.name);
      const requiredCols = ["donut", "cards", "cardstatus", "devicestatus", "family", "leftfamily", "exploit", "signout", "baninfo"];
      for (const col of requiredCols) {
        if (!columns.includes(col)) {
          await queryParams(`ALTER TABLE extrainformation ADD COLUMN ${col} TEXT;`);
          console.log(`[DB] Added missing column to extrainformation`);
        }
      }
    } catch (migErr) {
      console.error("[DB] Column migration check error (extrainformation): Failed to verify or update columns.");
    }

    // Automatic column migration for secureconfig
    try {
      const tableInfo = await queryParams("PRAGMA table_info(secureconfig);");
      const columns = (tableInfo || []).map(col => col.name);
      const requiredCols = [
        { name: "changeskin", type: "INTEGER DEFAULT 0" },
        { name: "skinurl", type: "TEXT" },
        { name: "prefix", type: "TEXT DEFAULT 'HachiiroMC'" },
        { name: "changeprimary", type: "INTEGER DEFAULT 1" },
        { name: "removecards", type: "INTEGER DEFAULT 1" },
        { name: "leavefamily", type: "INTEGER DEFAULT 1" },
        { name: "removelinkednumbers", type: "INTEGER DEFAULT 1" }
      ];
      for (const col of requiredCols) {
        if (!columns.includes(col.name)) {
          await queryParams(`ALTER TABLE secureconfig ADD COLUMN ${col.name} ${col.type};`);
          console.log(`[DB] Added missing column to secureconfig`);
        }
      }
    } catch (migErr) {
      console.error("[DB] Column migration check error (secureconfig): Failed to verify or update columns.");
    }

    // Automatic column migration for autosecure
    try {
      const tableInfo = await queryParams("PRAGMA table_info(autosecure);");
      const columns = (tableInfo || []).map(col => col.name);
      const requiredCols = [
        { name: "changeskin", type: "INTEGER DEFAULT 0" },
        { name: "skinurl", type: "TEXT" },
        { name: "prefix", type: "TEXT DEFAULT 'HachiiroMC'" },
        { name: "changeprimary", type: "INTEGER DEFAULT 1" },
        { name: "removecards", type: "INTEGER DEFAULT 0" },
        { name: "removesubs", type: "INTEGER DEFAULT 0" },
        { name: "leavefamily", type: "INTEGER DEFAULT 1" },
        { name: "removelinkednumbers", type: "INTEGER DEFAULT 1" },
        { name: "note", type: "TEXT" }
      ];
      for (const col of requiredCols) {
        if (!columns.includes(col.name)) {
          await queryParams(`ALTER TABLE autosecure ADD COLUMN ${col.name} ${col.type};`);
          console.log(`[DB] Added missing column to autosecure`);
        }
      }
    } catch (migErr) {
      console.error("[DB] Column migration check error (autosecure): Failed to verify or update columns.");
    }

    // Automatic migration for legacy domain (e.g. thapcamstore.click, old Rotate count, or empty) to active rotated domain
    try {
      const activeRotatedDomain = defaultDomain;
      await queryParams(
        `UPDATE autosecure SET domain = ? WHERE domain = 'thapcamstore.click' OR domain LIKE '%thapcamstore%' OR (domain LIKE 'Rotate (%' AND domain != ?) OR domain IS NULL OR domain = ''`,
        [activeRotatedDomain, activeRotatedDomain]
      );
      await queryParams(
        `UPDATE secureconfig SET domain = ? WHERE domain = 'thapcamstore.click' OR domain LIKE '%thapcamstore%' OR (domain LIKE 'Rotate (%' AND domain != ?) OR domain IS NULL OR domain = ''`,
        [activeRotatedDomain, activeRotatedDomain]
      );
      console.log(`[DB] Domain check complete: default domain active (${activeRotatedDomain})`);
    } catch (migDomErr) {
      console.error("[DB] Domain migration check error:", migDomErr.message);
    }

    // Automatic column migration & indexing for actions (ownership + TTL)
    try {
      const actionTableInfo = await queryParams("PRAGMA table_info(actions);");
      const actionCols = (actionTableInfo || []).map(col => col.name);
      const requiredActionCols = [
        { name: "owner_id", type: "TEXT" },
        { name: "created_at", type: "INTEGER" },
        { name: "expires_at", type: "INTEGER" }
      ];
      for (const col of requiredActionCols) {
        if (!actionCols.includes(col.name)) {
          await queryParams(`ALTER TABLE actions ADD COLUMN ${col.name} ${col.type};`);
          console.log(`[DB] Added column ${col.name} to actions`);
        }
      }
      await queryParams(`CREATE INDEX IF NOT EXISTS idx_actions_id ON actions(id);`);
      await queryParams(`CREATE INDEX IF NOT EXISTS idx_actions_expires ON actions(expires_at);`);
      await cleanupExpiredActions();
    } catch (actMigErr) {
      console.error("[DB] Actions migration check error:", actMigErr.message);
    }

    return true;
  } catch (error) {
    console.error("[DB] Database initialization encountered a critical error.");
    return false;
  }
}

async function createapikey() {
  try {
  const apikey = await queryParams(`SELECT * FROM apikey WHERE id = ?`, [1]);

  if (apikey && apikey.length > 0) {
    return;
  } else {
    await queryParams(
      `INSERT INTO apikey (id, apikey, status, time) VALUES (?, ?, ?, ?)`,
      [1, null, 0, null]
    );
  }
  } catch (error){
    console.log(`[DB] Error in createapikey: Failed to ensure API key entry exists.`)
  }

}


async function createcontrolbot() {
  try {
    const controlbot = await queryParams(`SELECT * FROM controlbot WHERE id = ?`, [1]);
    if (controlbot && controlbot.length > 0) {
      return;
    } else {
      await queryParams(`INSERT INTO controlbot (id) VALUES (?)`, [1]);
    }
  } catch (error) {
    console.log(`[DB] Error in createcontrolbot: Failed to ensure control bot entry exists.`);
  }
}





async function cleanupExpiredActions() {
  try {
    const now = Date.now();
    await queryParams(`DELETE FROM actions WHERE expires_at IS NOT NULL AND expires_at < ?`, [now]);
  } catch (err) {
    console.error("[DB] Error cleaning expired actions:", err.message);
  }
}

let actionsCleanupInterval = null;
function startActionsCleanupJob() {
  if (actionsCleanupInterval) return;
  actionsCleanupInterval = setInterval(() => {
    cleanupExpiredActions().catch(() => {});
  }, 60 * 60 * 1000);
  if (actionsCleanupInterval.unref) actionsCleanupInterval.unref();
}

async function startup() {
  await initializeDB();  
  await createcontrolbot()
  await createapikey()
  await checkApiKey();
  startActionsCleanupJob();
  console.log("Database ready.");
}

if (require.main === module) {
  startup();
}

module.exports = { 
  startup,
  initializeDB, 
  queryParams, 
  checkApiKey,
  cleanupExpiredActions
};