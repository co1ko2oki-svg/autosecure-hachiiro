const HttpClient = require("../process/HttpClient");
const { parseServerData, extractPPFTFromHtml } = require("../info/getCredentials");

async function dispatchOtcWithClient(client, email, secId) {
    // Step 1: Establish fresh Microsoft session & extract PPFT
    const loginPage = await client.get("https://login.live.com/login.srf");
    const html = loginPage.data || "";
    const serverData = parseServerData(html);
    const ppft =
        serverData?.sFT ||
        serverData?.sFTTag?.match(/value="([^"]*)"/)?.[1] ||
        extractPPFTFromHtml(html);

    if (!ppft) {
        console.error("[SEND_OTP] Failed to extract initial PPFT from login.srf");
        return false;
    }

    // Step 2: Query GetCredentialType to obtain authoritative flowToken & discover proofs
    let flowToken = ppft;
    let selectedProofId = secId;

    try {
        const credsRes = await client.post("https://login.live.com/GetCredentialType.srf", {
            username: email,
            flowToken: ppft,
            checkPhones: false,
            forceotclogin: false,
            federationFlags: 3,
            isOtherIdpSupported: true,
            isRemoteNGCSupported: true,
            isFidoSupported: true,
            isCookieBannerShown: false,
            isExternalFederationDisallowed: false,
            otclogindisallowed: false,
            isSignup: false,
            country: "US",
            isAccessPassSupported: true
        }, {
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Accept": "application/json",
                "Referer": "https://login.live.com/login.srf",
                "Origin": "https://login.live.com",
                "X-Requested-With": "XMLHttpRequest"
            }
        });

        if (credsRes?.data?.FlowToken) {
            flowToken = credsRes.data.FlowToken;
        }

        const proofs = credsRes?.data?.Credentials?.OtcLoginEligibleProofs;
        if (Array.isArray(proofs) && proofs.length > 0) {
            const matchedProof = proofs.find(p => p.data === secId || p.type === 1) || proofs[0];
            if (matchedProof?.data) {
                selectedProofId = matchedProof.data;
                console.log(`[SEND_OTP] Targeting verified proof: ${matchedProof.display || "Email"}`);
            }
        }
    } catch (credErr) {
        console.error("[SEND_OTP] GetCredentialType note:", credErr.message);
    }

    // Step 3: Trigger One-Time Code delivery via GetOneTimeCode.srf
    const postData = `login=${encodeURIComponent(email)}&flowtoken=${encodeURIComponent(flowToken)}&purpose=eOTT_OtcLogin&channel=Email&AltEmailE=${encodeURIComponent(selectedProofId)}`;

    const otcResponse = await client.post(
        "https://login.live.com/GetOneTimeCode.srf",
        postData,
        {
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                "Referer": "https://login.live.com/login.srf",
                "Origin": "https://login.live.com",
                "X-Requested-With": "XMLHttpRequest",
                "Accept": "application/json, text/javascript, */*; q=0.01"
            }
        }
    );

    const resData = otcResponse?.data;
    const resState = typeof resData === "object" ? resData?.State : null;
    console.log(`[SEND_OTP] Microsoft GetOneTimeCode response: status=${otcResponse?.status}, State=${resState}`);

    // State 206, 201, or 200 or returned FlowToken indicates successful code dispatch
    if (resState === 206 || resState === 201 || resState === 200 || resData?.FlowToken) {
        console.log(`[SEND_OTP] [✔] Microsoft confirmed: Verification code sent successfully!`);
        return true;
    }

    if (otcResponse?.status === 200) {
        console.log(`[SEND_OTP] [✔] HTTP 200 received for OTP request.`);
        return true;
    }

    console.error(`[SEND_OTP] [X] Microsoft did not confirm OTP dispatch (State: ${resState})`);
    return false;
}

async function sendotp(email, secId) {
    try {
        if (await dispatchOtcWithClient(new HttpClient(), email, secId)) {
            return true;
        }
        return await dispatchOtcWithClient(new HttpClient(false), email, secId);
    } catch (error) {
        console.error("[SEND_OTP] Error sending code via proxy, trying direct:", error.message);
        try {
            return await dispatchOtcWithClient(new HttpClient(false), email, secId);
        } catch (fallbackErr) {
            console.error("[SEND_OTP] Direct OTP fallback failed:", fallbackErr.message);
            return false;
        }
    }
}

module.exports = sendotp;