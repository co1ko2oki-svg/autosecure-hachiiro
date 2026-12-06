const getAliases = require("./getAliases");
const decode = require("./decode");
const {
  isSameEmail,
  normalizeEmail,
  generateCorrelationId,
  logAliasEvent,
  ALIAS_STATES,
  MUTATION_RESULTS,
  ERROR_CODES,
  AppError,
  classifyError,
  accountOperationLock,
  accountStateManager
} = require("./aliasHelper");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

const MANAGE_HEADERS = {
  "User-Agent": BROWSER_UA,
  Referer: "https://account.live.com/names/Manage",
  Origin: "https://account.live.com",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
};

function toHtmlString(data) {
  if (!data) return "";
  return typeof data === "string" ? data : JSON.stringify(data);
}

function isProofInterruptHtml(html) {
  if (!html || typeof html !== "string") return false;
  return (
    html.includes("frmVerifyProof") ||
    html.includes("Call us overprotective") ||
    html.includes("proofs/Verify")
  );
}

/**
 * Bypass Microsoft's optional proof-verification interrupt ("Call us overprotective...")
 * mirroring the proven bypass in addAlias.js.
 */
async function handleProofInterrupt(axios, html, reqId) {
  try {
    if (!isProofInterruptHtml(html)) return false;
    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: "PROOF_INTERRUPT",
      status: "BYPASSING"
    });

    const cancelMatch = html.match(/urlCancel:\s*['"]([^'"]+)['"]/i);
    if (cancelMatch && cancelMatch[1]) {
      const rawUrl = decode(cancelMatch[1].replace(/\\x3a/gi, ":").replace(/\\x2f/gi, "/"));
      await axios.get(rawUrl, {
        headers: { "User-Agent": BROWSER_UA },
        maxRedirects: 3,
        validateStatus: () => true
      });
      return true;
    }

    const formAction = html.match(/<form[^>]+id=["']frmVerifyProof["'][^>]+action=["']([^"']+)["']/i)?.[1];
    const canaryMatch =
      html.match(/<input[^>]+(?:name|id)=["']?canary["']?[^>]+value=["']([^"']+)["']/i)?.[1] ||
      html.match(/<input[^>]+value=["']([^"']+)["'][^>]+(?:name|id)=["']?canary["']?/i)?.[1];
    if (formAction && canaryMatch) {
      await axios.post(decode(formAction), `action=Skip&canary=${encodeURIComponent(decode(canaryMatch))}`, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": BROWSER_UA
        },
        maxRedirects: 3,
        validateStatus: () => true
      });
      return true;
    }
  } catch (err) {
    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: "PROOF_INTERRUPT",
      status: "WARN",
      message: err.message
    });
  }
  return false;
}

/**
 * Parse hidden inputs, action URL, and form canary from the most relevant <form>
 * in a Microsoft names/Manage confirmation or dashboard HTML response.
 */
function extractFormContext(html, baseUrl = "https://account.live.com/names/Manage") {
  if (!html || typeof html !== "string") {
    return { formActionUrl: "https://account.live.com/names/Manage", hiddenInputs: {}, formCanary: null };
  }

  const formBlocks = html.match(/<form\b[^>]*>[\s\S]*?<\/form>/gi) || [];
  const chosenForm =
    formBlocks.find((f) => /MakePrimary|PostOption|aliasName|\bcanary\b/i.test(f)) ||
    formBlocks[0] ||
    html;

  let formActionUrl = "https://account.live.com/names/Manage";
  const actionMatch = chosenForm.match(/<form\b[^>]*\baction=["']([^"']+)["']/i);
  if (actionMatch && actionMatch[1]) {
    try {
      formActionUrl = new URL(decode(actionMatch[1]), baseUrl).toString();
    } catch (_) {}
  }

  const hiddenInputs = {};
  const inputRegex = /<input\b[^>]*>/gi;
  let tagMatch;
  while ((tagMatch = inputRegex.exec(chosenForm)) !== null) {
    const tag = tagMatch[0];
    if (!/\btype=["']?hidden["']?/i.test(tag)) continue;
    const nameMatch = tag.match(/\bname=["']?([^"' >]+)["']?/i);
    const valMatch = tag.match(/\bvalue=["']([^"']*)["']/i) || tag.match(/\bvalue=([^"' >]+)/i);
    if (nameMatch && nameMatch[1]) {
      hiddenInputs[nameMatch[1]] = valMatch ? decode(valMatch[1]) : "";
    }
  }

  const canaryMatch =
    chosenForm.match(/<input\b[^>]*\b(?:name|id)=["']?canary["']?[^>]*\bvalue=["']([^"']+)["']/i) ||
    chosenForm.match(/<input\b[^>]*\bvalue=["']([^"']+)["'][^>]*\b(?:name|id)=["']?canary["']?/i) ||
    html.match(/<input\b[^>]*\b(?:name|id)=["']?canary["']?[^>]*\bvalue=["']([^"']+)["']/i) ||
    html.match(/(?:"sCanary"|'sCanary'|\bsCanary)\s*:\s*["']([^"']+)["']/i);

  const formCanary = hiddenInputs.canary || (canaryMatch?.[1] ? decode(canaryMatch[1]) : null);
  return { formActionUrl, hiddenInputs, formCanary };
}

/**
 * Find the exact MakePrimary action href for `targetAlias` rendered on /names/Manage.
 */
function extractMakePrimaryLink(manageHtml, targetAlias) {
  if (!manageHtml || typeof manageHtml !== "string") return null;
  const hrefRegex = /href=["']([^"']*MakePrimary[^"']*)["']/gi;
  let match;
  while ((match = hrefRegex.exec(manageHtml)) !== null) {
    const rawHref = decode(match[1]);
    if (!/action=MakePrimary/i.test(rawHref)) continue;
    const aliasParam = rawHref.match(/[?&]aliasName=([^&#]+)/i);
    if (aliasParam && aliasParam[1]) {
      let decodedAlias = aliasParam[1];
      try {
        decodedAlias = decodeURIComponent(decodedAlias);
      } catch (_) {}
      if (isSameEmail(decodedAlias, targetAlias)) {
        try {
          return new URL(rawHref, "https://account.live.com/names/Manage").toString();
        } catch (_) {}
      }
    }
  }
  return null;
}

async function verifyPrimaryOnServer(axios, lockKey, targetAlias, reqId, stepLabel = "AFTER_VERIFY") {
  const checkResult = await getAliases(axios);
  const verifiedPrimary = normalizeEmail(checkResult?.primary);
  if (verifiedPrimary && isSameEmail(verifiedPrimary, targetAlias)) {
    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: stepLabel,
      status: "STATE_VERIFIED",
      message: `Primary alias successfully verified on server: ${targetAlias}`
    });
    const safeAliases =
      checkResult?.aliases && Array.isArray(checkResult.aliases) && checkResult.aliases.length > 0
        ? checkResult.aliases
        : [targetAlias];
    accountStateManager.applyVerifiedState(lockKey, {
      primaryEmail: targetAlias,
      aliases: safeAliases
    });
    accountStateManager.commit(lockKey);
    return { verified: true, checkResult };
  }
  return { verified: false, checkResult };
}

async function fetchManagePageHtml(axios, reqId) {
  try {
    const res = await axios.get("https://account.live.com/names/Manage", {
      headers: MANAGE_HEADERS,
      validateStatus: (status) => status >= 200 && status < 400
    });
    let html = toHtmlString(res?.data);
    if (isProofInterruptHtml(html) && (await handleProofInterrupt(axios, html, reqId))) {
      const refetched = await axios.get("https://account.live.com/names/Manage", {
        headers: MANAGE_HEADERS,
        validateStatus: (status) => status >= 200 && status < 400
      });
      html = toHtmlString(refetched?.data);
    }
    return html;
  } catch (_) {
    return "";
  }
}

/**
 * Sets the specified alias as primary using the authoritative 4-phase state machine:
 * 1. BEFORE: Read all aliases, identify currentPrimary, secondaryAliases, targetAlias.
 * 2. VALIDATION: Confirm targetAlias exists and is eligible; idempotent if already primary.
 * 3. CHANGE PRIMARY: Request Microsoft MakePrimary with Canary token.
 * 4. AFTER: Refetch authoritative server state, compare expected vs actual primary.
 *    If mismatch -> FAILED.
 * 
 * Guarantees:
 * - Serialized per account via accountOperationLock.
 * - Server is the sole Source of Truth.
 * - Never assumes MakePrimary HTTP 200 == primary actually changed.
 * 
 * @param {object} axios - HttpClient instance
 * @param {string} alias - Alias email to set as primary
 * @param {string} [apicanary] - API canary token
 * @param {number} [maxRetries=2] - Max retries
 * @param {string} [correlationId] - Tracing ID
 * @param {boolean} [removeOldPrimary=false] - Request Microsoft to atomically remove old primary
 * @param {string} [accountId] - Unique identifier for the account
 * @returns {Promise<boolean>}
 */
async function makePrimary(
  axios,
  alias,
  apicanary = null,
  maxRetries = 2,
  correlationId = null,
  removeOldPrimary = false,
  accountId = null
) {
  const reqId = correlationId || generateCorrelationId();
  const targetAlias = normalizeEmail(alias);
  const lockKey = accountId || targetAlias || "global_account";

  if (!axios || !targetAlias) {
    logAliasEvent("MAKE_PRIMARY", { requestId: reqId, status: "INVALID_ARGUMENTS" });
    return false;
  }

  return await accountOperationLock.withLock(lockKey, async () => {
    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: "BEFORE_READ",
      status: "STARTED",
      targetAlias
    });

    // -------------------------------------------------------------
    // PHASE 1: BEFORE - Authoritative State Read
    // -------------------------------------------------------------
    accountStateManager.takeSnapshot(lockKey);
    let beforeState = await getAliases(axios);

    let currentPrimary = normalizeEmail(beforeState?.primary);
    let allAliases = (beforeState?.aliases || []).map(normalizeEmail);

    // If reading failed (e.g. transient network error returning empty aliases), retry before validating
    for (let r = 0; r < maxRetries && allAliases.length === 0; r++) {
      await sleep(500 * (r + 1));
      beforeState = await getAliases(axios);
      currentPrimary = normalizeEmail(beforeState?.primary);
      allAliases = (beforeState?.aliases || []).map(normalizeEmail);
    }

    // Prefer the freshly-fetched authoritative canary (already decoded by getAliases)
    // over the caller-supplied token, which may be STALE after a prior mutation
    // (e.g. addAlias) rotated the server token. Caller tokens are decoded exactly
    // once and used only as a last-resort fallback.
    let currentCanary =
      beforeState?.apiCanary ||
      beforeState?.canary ||
      (apicanary ? decode(apicanary) : null);

    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: "BEFORE_READ",
      status: "COMPLETED",
      currentPrimary,
      totalAliases: allAliases.length
    });

    // -------------------------------------------------------------
    // PHASE 2: VALIDATION
    // -------------------------------------------------------------
    // Idempotent: If target is ALREADY primary on server, immediate confirmed success
    if (currentPrimary && isSameEmail(currentPrimary, targetAlias)) {
      logAliasEvent("MAKE_PRIMARY", {
        requestId: reqId,
        step: "VALIDATION",
        status: "IDEMPOTENT_SUCCESS",
        targetAlias
      });
      accountStateManager.applyVerifiedState(lockKey, {
        primaryEmail: targetAlias,
        aliases: (allAliases && allAliases.length > 0) ? allAliases : [targetAlias]
      });
      accountStateManager.commit(lockKey);
      return true;
    }

    // Target must exist on account (only abort if initial read definitively returned known aliases)
    if (allAliases.length > 0) {
      const targetExists = allAliases.some((a) => isSameEmail(a, targetAlias));
      if (!targetExists) {
        logAliasEvent("MAKE_PRIMARY", {
          requestId: reqId,
          step: "VALIDATION",
          status: "FAILED",
          errorCode: ERROR_CODES.NOT_FOUND,
          message: `Target alias ${targetAlias} not found on account`
        });
        accountStateManager.rollback(lockKey);
        return false;
      }
    } else {
      logAliasEvent("MAKE_PRIMARY", {
        requestId: reqId,
        step: "VALIDATION",
        status: "WARN",
        message: `Initial alias list read was empty; proceeding to mutation attempt with available canary instead of prematurely aborting`
      });
    }

    // -------------------------------------------------------------
    // PHASE 3: CHANGE PRIMARY - Request Mutation with Bounded Retries
    // -------------------------------------------------------------
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      logAliasEvent("MAKE_PRIMARY", {
        requestId: reqId,
        step: "CHANGE_PRIMARY_REQUEST",
        status: "REQUEST_ACCEPTED",
        attempt: attempt + 1,
        targetAlias
      });

      try {
        // -------------------------------------------------------------
        // STRATEGY 1: JSON API (/API/MakePrimary)
        // -------------------------------------------------------------
        const response = await axios.post(
          "https://account.live.com/API/MakePrimary",
          {
            aliasName: targetAlias,
            emailChecked: true,
            removeOldPrimary: !!removeOldPrimary
          },
          {
            headers: {
              canary: currentCanary ? decode(currentCanary) : "",
              "Content-Type": "application/json",
              "X-Requested-With": "XMLHttpRequest",
              "x-ms-apiVersion": "2",
              "x-ms-apiTransport": "xhr",
              uiflvr: "1001",
              scid: "100109",
              hpgid: "201030",
              Referer: "https://account.live.com/names/Manage",
              Origin: "https://account.live.com",
              "User-Agent": BROWSER_UA,
              Accept: "application/json, text/plain, */*"
            },
            validateStatus: (status) => status >= 200 && status < 500
          }
        );

        const resData = response?.data;
        const msErrorCode = resData?.error?.code || resData?.errorCode;

        if (msErrorCode === "1282") {
          logAliasEvent("MAKE_PRIMARY", {
            requestId: reqId,
            step: "CHANGE_PRIMARY_REQUEST",
            status: "FAILED",
            errorCode: ERROR_CODES.RATE_LIMITED
          });
          accountStateManager.rollback(lockKey);
          return false;
        }

        // Target missing on server (or otherwise ineligible) -> abort immediately
        if (
          msErrorCode === "AliasNotFound" ||
          msErrorCode === "AliasNotExists" ||
          msErrorCode === "CannotRemovePrimary"
        ) {
          logAliasEvent("MAKE_PRIMARY", {
            requestId: reqId,
            step: "CHANGE_PRIMARY_REQUEST",
            status: "FAILED",
            errorCode: ERROR_CODES.NOT_FOUND,
            message: `Microsoft rejected MakePrimary: ${msErrorCode}`
          });
          accountStateManager.rollback(lockKey);
          return false;
        }

        if (msErrorCode || (resData && resData.success === false) || (response?.status >= 400) || typeof resData === "string") {
          logAliasEvent("MAKE_PRIMARY", {
            requestId: reqId,
            step: "CHANGE_PRIMARY_STRATEGY_1",
            status: "WARN",
            httpStatus: response?.status,
            msErrorCode: msErrorCode || (typeof resData === "string" ? "NON_JSON" : "LOGICAL_FAILURE"),
            message: "JSON MakePrimary did not confirm; checking server & running web confirmation fallbacks"
          });
        }

        // -------------------------------------------------------------
        // PHASE 4 (after Strategy 1): Authoritative Server Verification
        // -------------------------------------------------------------
        const afterStrat1 = await verifyPrimaryOnServer(axios, lockKey, targetAlias, reqId, "AFTER_VERIFY");
        if (afterStrat1.verified) return true;

        const checkResult = afterStrat1.checkResult;
        if (checkResult?.apiCanary || checkResult?.canary) {
          currentCanary = checkResult.apiCanary || checkResult.canary;
        }

        // -------------------------------------------------------------
        // STRATEGY 2: Two-Step Confirmation Page Flow (matches removeAlias Strategy 2)
        // -------------------------------------------------------------
        const manageHtml = await fetchManagePageHtml(axios, reqId);
        const confirmUrl =
          extractMakePrimaryLink(manageHtml, targetAlias) ||
          `https://account.live.com/names/Manage?action=MakePrimary&aliasName=${encodeURIComponent(targetAlias)}`;

        try {
          logAliasEvent("MAKE_PRIMARY", {
            requestId: reqId,
            step: "STRATEGY_2_CONFIRM_PAGE",
            status: "STARTED"
          });

          const confirmRes = await axios.get(confirmUrl, {
            headers: MANAGE_HEADERS,
            validateStatus: (status) => status >= 200 && status < 400
          });

          let confirmHtml = toHtmlString(confirmRes?.data);
          if (isProofInterruptHtml(confirmHtml) && (await handleProofInterrupt(axios, confirmHtml, reqId))) {
            const retriedConfirm = await axios.get(confirmUrl, {
              headers: MANAGE_HEADERS,
              validateStatus: (status) => status >= 200 && status < 400
            });
            confirmHtml = toHtmlString(retriedConfirm?.data);
          }

          // Some MakePrimary links complete immediately upon GET redirect
          const afterConfirmGet = await verifyPrimaryOnServer(axios, lockKey, targetAlias, reqId, "AFTER_CONFIRM_GET");
          if (afterConfirmGet.verified) return true;

          if (confirmHtml && confirmHtml.includes("<form")) {
            const { formActionUrl, hiddenInputs, formCanary } = extractFormContext(confirmHtml, confirmUrl);
            const effectiveConfirmCanary = formCanary || checkResult?.formCanary || checkResult?.canary || currentCanary || "";

            const formParams = new URLSearchParams();
            for (const [k, v] of Object.entries(hiddenInputs)) {
              formParams.set(k, v);
            }
            if (effectiveConfirmCanary) formParams.set("canary", effectiveConfirmCanary);
            formParams.set("aliasName", targetAlias);
            if (!formParams.get("action")) formParams.set("action", "MakePrimary");
            if (!formParams.get("PostOption")) formParams.set("PostOption", "MakePrimary");
            if (!formParams.get("confirm")) formParams.set("confirm", "true");
            if (!formParams.get("SubmitYes")) formParams.set("SubmitYes", "Yes");
            if (!formParams.get("displayName")) formParams.set("displayName", targetAlias);

            const postConfirmRes = await axios.post(formActionUrl, formParams.toString(), {
              headers: {
                ...MANAGE_HEADERS,
                Referer: confirmUrl,
                "Content-Type": "application/x-www-form-urlencoded"
              },
              maxRedirects: 0,
              validateStatus: (status) => status >= 200 && status < 400
            });

            const postLoc = String(postConfirmRes?.headers?.location || "");
            const postHtml = toHtmlString(postConfirmRes?.data);
            if (postLoc && /proofs|challenge|consent/i.test(postLoc)) {
              const chalUrl = new URL(postLoc, "https://account.live.com").toString();
              const chalRes = await axios.get(chalUrl, { headers: MANAGE_HEADERS, validateStatus: () => true });
              await handleProofInterrupt(axios, toHtmlString(chalRes?.data), reqId);
            } else if (isProofInterruptHtml(postHtml)) {
              await handleProofInterrupt(axios, postHtml, reqId);
            }

            const afterConfirmPost = await verifyPrimaryOnServer(axios, lockKey, targetAlias, reqId, "AFTER_CONFIRM_POST");
            if (afterConfirmPost.verified) return true;
          }
        } catch (strat2Err) {
          logAliasEvent("MAKE_PRIMARY", {
            requestId: reqId,
            step: "STRATEGY_2_CONFIRM_PAGE",
            status: "WARN",
            message: strat2Err.message
          });
        }

        // -------------------------------------------------------------
        // STRATEGY 3: Direct Multi-Flavor Form POST Fallbacks (/names/Manage)
        // -------------------------------------------------------------
        const manageCtx = manageHtml ? extractFormContext(manageHtml, "https://account.live.com/names/Manage") : null;
        const formCanary = manageCtx?.formCanary || checkResult?.formCanary || checkResult?.canary || currentCanary;
        if (formCanary) {
          const baseHidden = manageCtx?.hiddenInputs || {};
          const buildBody = (overrides) => {
            const params = new URLSearchParams();
            for (const [k, v] of Object.entries(baseHidden)) params.set(k, v);
            params.set("canary", formCanary);
            for (const [k, v] of Object.entries(overrides)) params.set(k, v);
            return params.toString();
          };

          const formPayloads = [
            buildBody({ action: "MakePrimary", PostOption: "MakePrimary", aliasName: targetAlias, displayName: targetAlias, confirm: "true" }),
            buildBody({ action: "MakePrimary", PostOption: "MakePrimary", aliasName: targetAlias, displayName: targetAlias }),
            buildBody({ action: "MakePrimary", aliasName: targetAlias, confirm: "true" })
          ];

          for (const fallbackPost of formPayloads) {
            try {
              logAliasEvent("MAKE_PRIMARY", {
                requestId: reqId,
                step: "CHANGE_PRIMARY_FALLBACK",
                status: "REQUEST_ACCEPTED"
              });

              const fbRes = await axios.post("https://account.live.com/names/Manage", fallbackPost, {
                headers: {
                  ...MANAGE_HEADERS,
                  "Content-Type": "application/x-www-form-urlencoded"
                },
                maxRedirects: 0,
                validateStatus: (status) => status >= 200 && status < 400
              });

              const fbLoc = String(fbRes?.headers?.location || "");
              const fbHtml = toHtmlString(fbRes?.data);
              if (fbLoc && /proofs|challenge|consent/i.test(fbLoc)) {
                const chalUrl = new URL(fbLoc, "https://account.live.com").toString();
                const chalRes = await axios.get(chalUrl, { headers: MANAGE_HEADERS, validateStatus: () => true });
                await handleProofInterrupt(axios, toHtmlString(chalRes?.data), reqId);
              } else if (isProofInterruptHtml(fbHtml)) {
                await handleProofInterrupt(axios, fbHtml, reqId);
              }

              const afterFallback = await verifyPrimaryOnServer(axios, lockKey, targetAlias, reqId, "AFTER_VERIFY_FALLBACK");
              if (afterFallback.verified) return true;
            } catch (_) {}
          }
        }

        // Refresh canary before next attempt
        if (attempt < maxRetries) {
          try {
            const freshState = await getAliases(axios);
            if (freshState?.apiCanary) currentCanary = freshState.apiCanary;
            else if (freshState?.canary) currentCanary = freshState.canary;
          } catch (_) {}
          await sleep(600 * (attempt + 1));
        }
      } catch (err) {
        logAliasEvent("MAKE_PRIMARY", {
          requestId: reqId,
          step: "CHANGE_PRIMARY_REQUEST",
          status: "ERROR",
          message: err.message
        });

        if (attempt < maxRetries) {
          await sleep(600 * (attempt + 1));
        }
      }
    }

    // Final Authoritative State Check
    try {
      const finalCheck = await getAliases(axios);
      const finalPrimary = normalizeEmail(finalCheck?.primary);
      if (finalPrimary && isSameEmail(finalPrimary, targetAlias)) {
        accountStateManager.applyVerifiedState(lockKey, {
          primaryEmail: targetAlias,
          aliases: finalCheck.aliases
        });
        accountStateManager.commit(lockKey);
        return true;
      }
    } catch (_) {}

    logAliasEvent("MAKE_PRIMARY", {
      requestId: reqId,
      step: "AFTER_VERIFY",
      status: "FAILED",
      errorCode: ERROR_CODES.STATE_MISMATCH,
      message: `Failed to verify ${targetAlias} as primary on server after all retries.`
    });

    accountStateManager.rollback(lockKey);
    return false;
  });
}

/**
 * Structured setPrimaryAlias returning standard result object:
 * { success, state, primary, previousPrimary, error? }
 */
async function setPrimaryAlias(axios, alias, options = {}) {
  const correlationId = options.correlationId || generateCorrelationId();
  const targetAlias = normalizeEmail(alias);
  const accountId = options.accountId || targetAlias || "unknown_account";
  const canary = options.canary || null;
  const removeOldPrimary = !!options.removeOldPrimary;

  const beforeState = await getAliases(axios);
  const currentPrimary = normalizeEmail(beforeState?.primary);
  const allAliases = (beforeState?.aliases || []).map(normalizeEmail);

  if (currentPrimary && isSameEmail(currentPrimary, targetAlias)) {
    return {
      success: true,
      state: ALIAS_STATES.STATE_VERIFIED || "STATE_VERIFIED",
      primary: targetAlias,
      previousPrimary: currentPrimary
    };
  }

  const targetExists = allAliases.some((a) => isSameEmail(a, targetAlias));
  if (!targetExists) {
    return {
      success: false,
      state: ALIAS_STATES.FAILED || "FAILED",
      primary: currentPrimary,
      previousPrimary: currentPrimary,
      error: "TARGET_ALIAS_NOT_FOUND"
    };
  }

  const ok = await makePrimary(
    axios,
    targetAlias,
    canary || beforeState?.apiCanary,
    2,
    correlationId,
    removeOldPrimary,
    accountId
  );

  const afterState = await getAliases(axios);
  const verifiedPrimary = normalizeEmail(afterState?.primary);

  if (ok && verifiedPrimary && isSameEmail(verifiedPrimary, targetAlias)) {
    return {
      success: true,
      state: ALIAS_STATES.STATE_VERIFIED || "STATE_VERIFIED",
      primary: targetAlias,
      previousPrimary: currentPrimary
    };
  }

  return {
    success: false,
    state: ALIAS_STATES.FAILED || "FAILED",
    primary: verifiedPrimary || currentPrimary,
    previousPrimary: currentPrimary,
    error: ERROR_CODES.STATE_MISMATCH
  };
}

const aliasService = {
  setPrimaryAlias
};

makePrimary.makePrimary = makePrimary;
makePrimary.setPrimaryAlias = setPrimaryAlias;
makePrimary.aliasService = aliasService;

module.exports = makePrimary;
module.exports.makePrimary = makePrimary;
module.exports.setPrimaryAlias = setPrimaryAlias;
module.exports.aliasService = aliasService;

