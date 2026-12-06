const axios = require("axios");
const { extractPPFTFromHtml } = require("../info/getCredentials");

module.exports = async () => {
  try {
    let cookies = "";
    const data = await axios({
      method: "GET",
      url: "https://login.live.com",
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    const c = data.headers["set-cookie"];
    if (c) {
      for (const co of c) {
        cookies += co.split(";")[0] + "; ";
      }
    }

    const linkRegex = /https:\/\/login\.live\.com\/ppsecure\/post\.srf\?contextid=[0-9a-zA-Z]{1,100}&opid=[0-9a-zA-Z]{1,100}&bk=[a-zA-Z0-9]{1,100}&uaid=[0-9a-zA-Z]{1,100}&pid=0/g;
    const ppft = extractPPFTFromHtml(data.data);
    const linkMatch = typeof data.data === "string" ? data.data.match(linkRegex) : null;
    const loginLink = linkMatch ? linkMatch[0] : null;

    if (!ppft) {
      console.error('Failed to extract PPFT from Microsoft login page');
      return null;
    }

    return {
      loginLink: loginLink,
      ppft: ppft,
      cookies: cookies
    }
  } catch (error) {
    console.error('Failed to get live data:', error.message);
    return null;
  }
}