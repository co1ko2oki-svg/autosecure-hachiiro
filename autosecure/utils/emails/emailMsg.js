const { ButtonBuilder, ActionRowBuilder, ButtonStyle, EmbedBuilder } = require("discord.js");
const { queryParams } = require("../../../db/database");
const { footer } = require('../../../config.json');
const config = require('../../../config.json');
const { fetchEmails, fetchEmailDetail } = require("./mailApiClient");
const { extractOtpFromEmail, htmlToReadableText } = require("../utils/extractCode");

module.exports = async (email, id, current) => {
    let owndomain;
    let embed = {
        title: email,
        color: 0x808080
    };

    let buttons = [];
    let msg = {
        ephemeral: true
    };

    if (!email || !email.includes("@")) {
        return {
            embeds: [
                new EmbedBuilder()
                    .setTitle("Invalid email!")
                    .setColor(0xADD8E6)
            ],
            ephemeral: true
        };
    }

    const emaildomain = (email.split('@')[1] || "").toLowerCase();

    const publicEmailProviders = [
        "gmail.com", "googlemail.com", "icloud.com", "me.com", "mac.com",
        "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com",
        "ymail.com", "aol.com", "proton.me", "protonmail.com", "zoho.com",
        "mail.com", "gmx.com", "yandex.com", "1secmail.com", "1secmail.org",
        "1secmail.net", "kzccv.com", "qiott.com", "wuuvo.com", "igjys.com", "oosnx.com"
    ];

    function isconfigdomain(domain) {
        return (config.domains || []).includes(domain);
    }

    if (email.includes("@") && !isconfigdomain(emaildomain) && !publicEmailProviders.includes(emaildomain)) {
        owndomain = true;
    }

    const normalizedEmail = email.toLowerCase().trim();
    let emails = [];

    // 1. Fetch live emails from the Web Mail API
    try {
        const apiList = await fetchEmails(normalizedEmail);
        if (Array.isArray(apiList) && apiList.length > 0) {
            emails = apiList.map(item => {
                return {
                    id: item.id,
                    sender: item.sender || "unknown",
                    receiver: item.recipient || normalizedEmail,
                    subject: item.subject || "(No Subject)",
                    description: item.body_text || item.subject || "",
                    apiOtp: item.otp_code || null,
                    hasBody: Boolean(item.body_text),
                    time: item.created_at || Date.now()
                };
            });
        }
    } catch (err) {
        console.warn(`[MAIL_MSG] Failed to fetch emails from API for ${normalizedEmail}:`, err.message);
    }

    // 2. Fallback to local SQLite database if API returned empty
    if (emails.length === 0) {
        const localRows = await queryParams(
            `SELECT * FROM emails WHERE LOWER(TRIM(receiver))=? ORDER BY CAST(time AS INTEGER) DESC`,
            [normalizedEmail]
        );

        if (localRows.length > 0) {
            emails = localRows.map(r => ({
                id: r.id,
                sender: r.sender || "unknown",
                receiver: r.receiver || normalizedEmail,
                subject: r.subject || "(No Subject)",
                description: r.description || "",
                hasBody: Boolean(r.description),
                time: r.time || Date.now()
            }));
        } else {
            const broadSearch = await queryParams(
                `SELECT * FROM emails WHERE LOWER(receiver) LIKE ? ORDER BY CAST(time AS INTEGER) DESC`,
                [`%${normalizedEmail}%`]
            );
            if (broadSearch.length > 0) {
                emails = broadSearch.map(r => ({
                    id: r.id,
                    sender: r.sender || "unknown",
                    receiver: r.receiver || normalizedEmail,
                    subject: r.subject || "(No Subject)",
                    description: r.description || "",
                    hasBody: Boolean(r.description),
                    time: r.time || Date.now()
                }));
            }
        }
    }

    console.log(`[DEBUG] Email query for ${email}: found ${emails.length} emails`);

    current = Number(current) || 1;

    let isNotified = await queryParams(
        `SELECT * FROM email_notifier WHERE user_id=? AND email=?`,
        [id, email]
    );

    let notificationButton;
    if (isNotified.length == 0) {
        notificationButton = new ButtonBuilder()
            .setCustomId("notifier|" + email + "|" + current)
            .setLabel("Enable Notifications & Save")
            .setEmoji({ name: "🔔" })
            .setStyle(ButtonStyle.Success);
    } else {
        notificationButton = new ButtonBuilder()
            .setCustomId("notifier|" + email + "|" + current)
            .setLabel("Disable Notifications & Remove")
            .setEmoji({ name: "🔔" })
            .setStyle(ButtonStyle.Danger);
    }

    if (emails.length === 0) {
        if (owndomain) {
            embed.description = `No emails yet. You seem to be using a different (own) domain.`;

            let refreshButton = new ButtonBuilder()
                .setCustomId("refresh|" + email + "|" + current)
                .setLabel("Refresh")
                .setEmoji({ name: "🔄" })
                .setStyle(ButtonStyle.Primary);

            let setupDomainButton = new ButtonBuilder()
                .setCustomId("setupdomain")
                .setLabel("Setup mail forwarding")
                .setEmoji({ name: "📧" })
                .setStyle(ButtonStyle.Secondary);

            buttons.push(new ActionRowBuilder().addComponents(refreshButton, setupDomainButton));
        } else {
            embed.description = `This address hasn't received any emails yet.`;

            let refreshButton = new ButtonBuilder()
                .setCustomId("refresh|" + email + "|" + current)
                .setLabel("Refresh")
                .setEmoji({ name: "🔄" })
                .setStyle(ButtonStyle.Primary);

            buttons.push(new ActionRowBuilder().addComponents(refreshButton));
        }

        buttons.push(new ActionRowBuilder().addComponents(notificationButton));
    } else {
        current = Math.max(1, Math.min(current, emails.length));
        const activeMail = emails[current - 1];

        // If activeMail came from list API without full body, fetch detail first
        if (activeMail?.id && !activeMail.hasBody) {
            try {
                const detail = await fetchEmailDetail(activeMail.id);
                if (detail) {
                    if (detail.body_text) {
                        activeMail.description = detail.body_text;
                        activeMail.hasBody = true;
                    } else if (detail.body_html) {
                        activeMail.description = htmlToReadableText(detail.body_html) || detail.body_html;
                        activeMail.hasBody = true;
                    }
                    if (detail.otp_code) activeMail.apiOtp = detail.otp_code;
                }
            } catch (detailErr) {}
        }

        msg.content = `${email}`;
        embed.title = activeMail?.subject
            ? activeMail.subject.replaceAll("*", "\\*")
            : `No Subject!`;

        const rawBody = activeMail?.description || "";
        let description = rawBody
            ? rawBody.replaceAll("*", "\\*")
            : `No description!`;

        // Extract OTP strictly (rejects notification emails, 4-digit numbers, email/URL/ZIP false positives)
        const detectedOtp = extractOtpFromEmail({
            subject: activeMail?.subject || "",
            body: rawBody,
            apiOtp: activeMail?.apiOtp || null
        });
        if (detectedOtp) {
            description = `🔐 **Mã OTP**: \`\`\`${detectedOtp}\`\`\`\n\n` + description;
        }

        if (description.length > 4096) {
            description = description.substring(0, 4093) + "...";
        }

        embed.description = description;

        const rawTime = activeMail.time;
        const parsedTime = (typeof rawTime === 'number' || /^\d+$/.test(String(rawTime || '').trim()))
            ? (Number(rawTime) < 1e12 ? Number(rawTime) * 1000 : Number(rawTime))
            : Date.parse(String(rawTime || ''));
        if (Number.isFinite(parsedTime) && parsedTime > 0) {
            embed.timestamp = new Date(parsedTime).toISOString();
        }
        embed.footer = footer;

        let next = (current + 1).toString();
        let back = (current - 1).toString();
        let fastforward = emails.length.toString();

        buttons.push(
            new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`move|${email}|1|fastbackward`)
                    .setEmoji({ name: "⏪" })
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(current === 1),
                new ButtonBuilder()
                    .setCustomId(`move|${email}|${back}|backward`)
                    .setEmoji({ name: "◀️" })
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(current === 1),
                new ButtonBuilder()
                    .setCustomId(`current|${email}`)
                    .setLabel(`${current}/${emails.length}`)
                    .setStyle(ButtonStyle.Danger),
                new ButtonBuilder()
                    .setCustomId(`move|${email}|${next}|forward`)
                    .setEmoji({ name: "➡️" })
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(current === emails.length),
                new ButtonBuilder()
                    .setCustomId(`move|${email}|${fastforward}|fastforward`)
                    .setEmoji({ name: "⏩" })
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(current === emails.length)
            )
        );

        let refreshButton = new ButtonBuilder()
            .setCustomId("refresh|" + email + "|" + current)
            .setLabel("Refresh")
            .setEmoji({ name: "🔄" })
            .setStyle(ButtonStyle.Primary);

        const controlRow = new ActionRowBuilder().addComponents(notificationButton, refreshButton);

        // Add 1-tap Copy OTP button if an OTP was detected
        if (detectedOtp) {
            const copyOtpButton = new ButtonBuilder()
                .setCustomId(`copycode|${detectedOtp}`)
                .setLabel("Copy OTP")
                .setEmoji({ name: "📋" })
                .setStyle(ButtonStyle.Success);
            controlRow.addComponents(copyOtpButton);
        }

        buttons.push(controlRow);
    }

    msg.embeds = [embed];
    msg.components = buttons;

    return msg;
};
