const { EmbedBuilder, AttachmentBuilder } = require("discord.js");
const config = require("../../../config.json");
const { saveFullConfig } = require("../bot/configutils");
const { codeblock } = require("../process/helpers");
const { text } = require("stream/consumers");

let neededclient;

async function autosecurelogs(client, reason, user, seconduser, botid, blacklistreason, generatetext, botamount) {
    if (!client) {
        client = neededclient;
    }

    if (!client) return;

    if (!client.isReady || !client.isReady()) {
        const timeout = 5000;
        const start = Date.now();
        while (!client.isReady || !client.isReady()) {
            if (Date.now() - start > timeout) {
                console.log(`[autosecurelogs] Client is not ready yet, skipping log.`);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }

    const logChannelId = config.log;
    const logChannel = client.channels.cache.get(logChannelId);
    if (!logChannel) {
        console.error(`Log channel with ID ${logChannelId} not found.`);
        return;
    }

    let embed;
    const color = 0x5f9ea0;

    if (reason === "config") {
        embed = new EmbedBuilder()
            .setTitle('License Expired Backup')
            .setDescription(`Config backup processed for expired user: <@${user}> (\`${user}\`). Configuration saved internally without secrets.`)
            .setColor(color)
            .setTimestamp();

        try {
            await logChannel.send({ embeds: [embed] });
        } catch (error) {
            console.error(`Failed to send license expiration log for user ${user}:`, error);
        }
        return;
    }

    if (reason === "transfer") {
        console.log(`Transferring license!`);
        if (botid === "failed") {
            embed = new EmbedBuilder()
                .setTitle(`License transfer failed, fix: ${config.owners[0]}`)
                .setDescription(`<@${user}> (\`${user}\`) > <@${seconduser}> (\`${seconduser}\`).`);
        } else {
            const maskLic = (k) => (typeof k === 'string' && k.length > 8) ? `${k.slice(0, 4)}...${k.slice(-4)}` : '****';
            embed = new EmbedBuilder()
                .setTitle('License transfer')
                .setDescription(`<@${user}> (\`${user}\`) > <@${seconduser}> (\`${seconduser}\`).`)
                .addFields(
                    { name: 'Old Key', value: `${maskLic(botid)}` },
                    { name: 'New Key', value: `${maskLic(blacklistreason)}` }
                );
        }
    } else if (reason === "start") {
        embed = new EmbedBuilder()
            .setTitle('New bot started!')
            .setDescription(`<@${user}> (\`${user}\`) has started a new bot.`)
            .addFields({ name: 'Bot ID', value: `${botid}` });
    } else if (reason === "stop") {
        embed = new EmbedBuilder()
            .setTitle('Bot has been stopped!')
            .setDescription(`<@${user}> (\`${user}\`) stopped a bot.`)
            .addFields({ name: 'Bot ID', value: `${botid}` });
    } else if (reason === "guide") {
        embed = new EmbedBuilder()
            .setTitle('Guide Opened')
            .setDescription(`<@${usBoter}> (\`${user}\`) has visited the guide!`);
    } else if (reason === "blacklist") {
        embed = new EmbedBuilder()
            .setTitle('New user blacklisted!')
            .setDescription(`<@${user}> (\`${user}\`) has been blacklisted by <@${seconduser}> (\`${seconduser}\`).`)
            .addFields({ name: 'Reason', value: `${blacklistreason}` });
    } else if (reason === "remove") {
        embed = new EmbedBuilder()
            .setTitle('Access removed!')
            .setDescription(`<@${user}> (\`${user}\`) has been removed access by <@${seconduser}> (\`${seconduser}\`).`)
            .addFields({ name: 'Reason', value: `${blacklistreason}` });
    } else if (reason === "generatelicenses") {
        let [amount, duration] = generatetext.split('|');
        embed = new EmbedBuilder()
            .setTitle('New license keys!')
            .setDescription(`<@${user}> (\`${user}\`) has generated new VinGr0ups3cur3 licenses.`)
            .addFields(
                { name: 'Amount', value: `${amount}`, inline: true },
                { name: "Duration", value: `${duration}d`, inline: true }
            );
    } else if (reason === "extendlicenses") {
        let [extAmount, extDuration] = generatetext.split('|');
        embed = new EmbedBuilder()
            .setTitle('All Licenses extended!')
            .setDescription(`<@${user}> (\`${user}\`) extended all licenses!`)
            .addFields(
                { name: 'Amount affected', value: `${extAmount}`, inline: true },
                { name: "Duration", value: `${extDuration}d`, inline: true }
            );
    } else if (reason === "unblacklist") {
        embed = new EmbedBuilder()
            .setTitle('Blacklist removed!')
            .setDescription(`<@${user}> (\`${user}\`) has been unblacklisted by <@${seconduser}> (\`${seconduser}\`).`);
    } else if (reason === "deletelicense") {
        embed = new EmbedBuilder()
            .setTitle('License key deleted!')
            .setDescription(`<@${user}> (\`${user}\`) has deleted key \`${generatetext}\`.`);
    } else if (reason === "deletealllicenses") {
        embed = new EmbedBuilder()
            .setTitle('All License Keys deleted!')
            .setDescription(`<@${user}> (\`${user}\`) has deleted all keys!`);
    } else if (reason === "trial") {
        embed = new EmbedBuilder()
            .setTitle('New trial')
            .setDescription(`<@${user}> (\`${user}\`) has claimed a trial!`)
            .addFields({ name: 'Expires', value: `<t:${generatetext}:R>` });
    } else if (reason === "issue") {
        embed = new EmbedBuilder()
            .setTitle(`<@${user}> (\`${user}\`) has encountered the recovery issue!`)
            .setDescription(`\`\`\`${generatetext}\`\`\``);
    } else if (reason === "redeem") {
        embed = new EmbedBuilder()
            .setTitle('New license claimed!')
            .setDescription(`${generatetext}`);
    } else if (reason === "redeemslot") {
    let keytext = codeblock(user)
    let slotstext = codeblock(botid)
    embed = new EmbedBuilder()
        .setTitle('New extra bot key claimed!')
        .addFields(
            {
                name: 'Key',
                value: `${keytext}`,
                inline: true
            },
            {
                name: 'User',
                value: `<@${seconduser}> (\`${seconduser}\`)`,
                inline: true
            },
            {
                name: 'Updated slots',
                value: `${slotstext}`,
                inline: true   
            }
        )
}
    else if (reason === "initialize") {
        embed = new EmbedBuilder()
            .setTitle(`Initialized ${botamount} bots!`)
            .addFields({ name: 'Time', value: `\`\`\`${generatetext}s\`\`\`` });
    } else if (reason === "startbots") {
        embed = new EmbedBuilder()
            .setTitle('Starting VinGr0ups3cur3...')
            .setDescription(`<@${user}> (\`${user}\`) has been started as the main VinGr0ups3cur3 bot.`)
            .setFooter({ text: "If it goes down, blame oldward!" });
    } else if (reason === "secure") {
        embed = new EmbedBuilder()
            .setTitle('New secure')
            .setDescription(`<@${user}> (\`${user}\`) has secured a new account!`)
            .addFields({ name: 'UID', value: `\`\`\`${generatetext}\`\`\`` });
    } else if (reason === "refreshkey") {
        embed = new EmbedBuilder()
            .setTitle("Refreshing Key!")
            .setTimestamp();
    } else if (reason === "newkey") {
        const masked = typeof user === 'string' && user.length > 8 ? `${user.slice(0, 4)}...${user.slice(-4)}` : '********';
        let text = codeblock(masked);
        const converted = `<t:${Math.floor(seconduser / 1000)}:R>`;

        embed = new EmbedBuilder()
            .setTitle("Generated new Hypixel API-Key")
            .addFields(
                { name: `Key`, value: text },
                { name: `Expiration`, value: converted }
            )
            .setTimestamp();
} else if (reason === "indian"){
                let text = codeblock(seconduser)
                let text2 = codeblock(botid)
        embed = new EmbedBuilder()
        .setTitle("New indian!")
        .setDescription(`<@${user}> (\`${user}\`)`)
        .addFields(
            { name: `Flagged message`, value: text },
            { name: `Action taken`, value: text2 }
        )
    }   else {
        console.log(`not found within logs: ${reason}`);
        return;
    }

    embed.setColor(color);

    try {
        await logChannel.send({ embeds: [embed] });
    } catch (error) {
        console.error('Failed to send autosecure log:', error);
    }
}

async function initializelogs(discordClient) {
    neededclient = discordClient;
    console.log(`Initiailized LOGS`)
}

module.exports = {
    autosecurelogs,
    initializelogs
}
