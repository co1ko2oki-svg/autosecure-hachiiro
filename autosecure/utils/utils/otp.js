const axios = require("axios");
const otpmethod2 = require('./otp2');


async function otp(email) {
  await otpmethod2(email)
  try {
    const initialRes = await axios.get(
      `https://login.live.com/oauth20_authorize.srf?client_id=4765445b-32c6-49b0-83e6-1d93765276ca&scope=openid&redirect_uri=https://www.office.com/landingv2&response_type=code&msproxy=1&username=${encodeURIComponent(email)}`,
      { timeout: 10000 }
    );
    const data = initialRes.data;
    const setCookieHeaders = initialRes.headers?.['set-cookie'];
    const dynamicCookies = Array.isArray(setCookieHeaders)
      ? setCookieHeaders.map(c => String(c).split(';')[0]).filter(Boolean).join('; ')
      : '';

 const match = data.match(/({"Username":.+?})(?=,loader:\{)/)?.[1] || data.match(/({"Username":.+?})(?=,loader:\{)/)?.[0];
if (!match) {
  return { sent: false, sec: null };
}

const credentialsJson = JSON.parse(match);
    console.log(`Credentials json: ${JSON.stringify(credentialsJson)}`)
    const secId = credentialsJson.Credentials.OtcLoginEligibleProofs?.[0]?.data;
    if (!secId) {
      return { sent: false, sec: null };
    }

    const postData = `login=${encodeURIComponent(email)}&flowtoken=-DvTDvmRgphmpW9oJRrYLB1YGD*aPHnUeOf3zvwQABaxrG8WwdFr6jD12imzrE3D2AhdfsKbazoW5G0AvCvO9Thz!9VzxnGUlAbtWqwft34nll3cx2ge2pRYsrK5Sq6BtZbObPlJ2tDiwu3gRDgBjzFldYn*rt9By5D!6QUKFoC8pFtKS949tDFokpG0BpT07ig$$&purpose=eOTT_OtcLogin&channel=Email&AltEmailE=${encodeURIComponent(secId)}`;

    const postHeaders = {
      "Content-Type": "application/x-www-form-urlencoded"
    };
    if (dynamicCookies) {
      postHeaders.Cookie = dynamicCookies;
    }

    const { data: otpData } = await axios({
      method: "post",
      url: "https://login.live.com/GetOneTimeCode.srf",
      headers: postHeaders,
      data: postData,
      timeout: 10000
    });

    return {
      sent: true,
      sec: secId
    };
  } catch (error) {
    console.error("Error in OTP process:", error.message);
    return { sent: false, sec: null };
  }
}

module.exports = otp;
