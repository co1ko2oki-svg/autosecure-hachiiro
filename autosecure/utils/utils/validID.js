const axios = require('axios');
const config = require('../../../configLoader');

async function validID(userId) {
    const cleanId = String(userId || '').trim();
    if (!/^\d{17,20}$/.test(cleanId)) {
        return false;
    }

    const botToken = config.tokens?.[0];
    if (!botToken || botToken === 'LOAD_FROM_ENV') {
        return false;
    }

    const url = `https://discord.com/api/v10/users/${cleanId}`;
    const headers = {
        Authorization: `Bot ${botToken}`,
    };

    try {
        const response = await axios.get(url, { headers, timeout: 5000 });
        return response.status === 200;
    } catch (error) {
        if (error.response && error.response.status === 404) {
            return false;
        }
        return false;
    }
}

module.exports = validID;
