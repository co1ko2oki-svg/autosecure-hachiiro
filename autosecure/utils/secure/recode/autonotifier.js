const { queryParams } = require("../../../../db/database");

module.exports = async function autonotifier(setting, notifyid, notifyemail) {
    if (!setting) return;
    if (!notifyemail || typeof notifyemail !== "string") return;
    if (!notifyid) return;

    const uid = String(notifyid).trim();
    if (!uid) return;

    const emails = notifyemail
        .split(",")
        .map(e => e.trim().toLowerCase())
        .filter(e => e && e.includes("@"));

    for (const email of emails) {
        const existing = await queryParams(
            `SELECT 1 FROM email_notifier WHERE LOWER(email)=? AND user_id=? LIMIT 1`,
            [email, uid]
        );
        if (!existing || existing.length === 0) {
            await queryParams(
                `INSERT INTO email_notifier(user_id, email) VALUES(?, ?)`,
                [uid, email]
            );
        }
    }
};
