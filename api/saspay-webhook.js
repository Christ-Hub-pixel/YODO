import crypto from "node:crypto";
import { getAdminConfig, readRepoFile, writeRepoFile } from "./_admin.js";
import {
  MAX_WEBHOOK_BYTES,
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  getClientIp,
  getSasPayConfig,
  maskPhone,
  normalizeIvoryCoastPhone,
  readBoundedRawBody,
  setApiSecurityHeaders
} from "./_saspay.js";

export const config = {
  api: {
    bodyParser: false
  }
};

const REPLAY_WINDOW_SECONDS = 300;
const REPLAY_CACHE_TTL_MS = 10 * 60 * 1000;
const processedWebhooks = new Map();

function pruneReplayCache(now) {
  if (processedWebhooks.size > 1000) {
    for (const [k, ts] of processedWebhooks.entries()) {
      if (now - ts > REPLAY_CACHE_TTL_MS) {
        processedWebhooks.delete(k);
      }
    }
  }
}

function verifyWebhookHmac(rawBody, signatureHeader, timestampHeader, secret) {
  if (!signatureHeader || !timestampHeader || !secret) return false;

  const tsStr = Array.isArray(timestampHeader) ? timestampHeader[0] : String(timestampHeader);
  const timestamp = Number(tsStr.trim());
  if (!Number.isSafeInteger(timestamp)) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestamp) > REPLAY_WINDOW_SECONDS) {
    return false;
  }

  const rawSig = Array.isArray(signatureHeader) ? signatureHeader[0] : String(signatureHeader);
  const cleanHex = rawSig.replace(/^sha256=/i, "").trim();
  if (!/^[0-9a-f]{64}$/i.test(cleanHex)) {
    return false;
  }

  const receivedBuf = Buffer.from(cleanHex, "hex");
  const candidates = [
    crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest(),
    crypto.createHmac("sha256", secret).update(rawBody).digest()
  ];

  let matched = false;
  for (const expectedBuf of candidates) {
    if (receivedBuf.length === expectedBuf.length && crypto.timingSafeEqual(receivedBuf, expectedBuf)) {
      matched = true;
    }
  }
  return matched;
}

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method === "GET" || req.method === "HEAD") {
    return res.status(200).json({ ok: true, service: "yodo-saspay-webhook" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, HEAD, POST");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`webhook:${clientIp}`, 60, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({ error: "Trop de requêtes." });
  }

  // Fail-closed: never accept unsigned webhooks if SASPAY_WEBHOOK_SECRET is missing
  const webhookSecret = (process.env.SASPAY_WEBHOOK_SECRET || "").trim();
  if (webhookSecret.length < 16) {
    return res.status(503).json({
      error: "Webhook non configuré côté serveur (SASPAY_WEBHOOK_SECRET requis)."
    });
  }

  let rawBody;
  try {
    rawBody = await readBoundedRawBody(req, MAX_WEBHOOK_BYTES);
  } catch (err) {
    if (err?.statusCode === 413) {
      return res.status(413).json({ error: "Payload webhook trop volumineux." });
    }
    return res.status(400).json({ error: "Impossible de lire la requête." });
  }

  const signature = req.headers["x-webhook-signature"];
  const timestamp = req.headers["x-webhook-timestamp"];
  const headerEvent = String(req.headers["x-webhook-event"] || "").trim().toLowerCase();

  // Allow SasPay endpoint-creation reachability probes (empty body or webhook.test)
  // without mutating any state; all real payment events still require strict HMAC verification.
  const trimmedBody = rawBody.trim();
  const isEmptyProbe = !trimmedBody || trimmedBody === "{}";
  let isTestProbe = headerEvent === "webhook.test";
  if (!isTestProbe && trimmedBody) {
    try {
      const parsedProbe = JSON.parse(trimmedBody);
      const probeEv = String(parsedProbe?.event || parsedProbe?.type || "").trim().toLowerCase();
      if (probeEv === "webhook.test" || probeEv === "ping") isTestProbe = true;
    } catch {
      // Non-JSON body will be rejected below
    }
  }

  if (!verifyWebhookHmac(rawBody, signature, timestamp, webhookSecret)) {
    if (isEmptyProbe || isTestProbe) {
      return res.status(200).json({ ok: true, ping: true });
    }
    return res.status(401).json({ error: "Signature webhook invalide ou expirée." });
  }

  // Anti-replay deduplication within the 5-minute window
  const now = Date.now();
  pruneReplayCache(now);
  const replayDigest = crypto.createHash("sha256").update(`${timestamp}:${signature}:${rawBody}`).digest("hex");
  if (processedWebhooks.has(replayDigest)) {
    return res.status(200).json({ received: true, duplicate: true });
  }
  processedWebhooks.set(replayDigest, now);

  let event;
  try {
    event = JSON.parse(rawBody || "{}");
  } catch {
    return res.status(400).json({ error: "Payload webhook JSON invalide." });
  }

  const eventType = String(req.headers["x-webhook-event"] || event?.event || event?.type || "unknown").slice(0, 64);

  if (eventType.toLowerCase() === "webhook.test") {
    console.info("[SasPay Webhook Verified] event=webhook.test");
    return res.status(200).json({ received: true, test: true });
  }

  const orderId = String(event?.data?.metadata?.order_id || event?.data?.id || "").trim().slice(0, 64);
  const rawPaymentStatus = String(event?.data?.status || eventType || "").trim().toUpperCase();

  let paymentStatus = null;
  if (/SUCCESS|PAID|COMPLETED/.test(rawPaymentStatus)) paymentStatus = "PAID";
  else if (/FAIL|REJECT|EXPIRE/.test(rawPaymentStatus)) paymentStatus = "FAILED";
  else if (/CANCEL/.test(rawPaymentStatus)) paymentStatus = "CANCELLED";
  else if (/PEND/.test(rawPaymentStatus)) paymentStatus = "PENDING";

  console.info(`[SasPay Webhook Verified] event=${eventType} order=${orderId || "n/a"} status=${paymentStatus || "n/a"}`);

  const autoPayoutEnabled = String(process.env.AUTO_PAYOUT_ENABLED || "").trim().toLowerCase() === "true";
  let autoPayoutResult = null;

  if (orderId && /^[a-zA-Z0-9_-]{4,80}$/.test(orderId) && paymentStatus) {
    const adminCfg = getAdminConfig();
    if (adminCfg.storageMode !== "readonly") {
      try {
        const statusFile = await readRepoFile(adminCfg, "data/orders-status.json");
        const statusMap = statusFile.exists ? JSON.parse(statusFile.content || "{}") : {};
        const prev = statusMap[orderId] || {};

        if (autoPayoutEnabled && paymentStatus === "PAID" && prev.autoPayout?.status !== "initiated") {
          autoPayoutResult = await triggerOwnerAutoPayout(event?.data || {}, orderId);
        }

        statusMap[orderId] = {
          ...prev,
          fulfillment: prev.fulfillment || "nouveau",
          paymentStatus,
          lastWebhookEvent: eventType,
          paymentUpdatedAt: new Date().toISOString(),
          ...(autoPayoutResult ? { autoPayout: autoPayoutResult } : {})
        };
        await writeRepoFile(
          adminCfg,
          "data/orders-status.json",
          `${JSON.stringify(statusMap, null, 2)}\n`,
          `webhook: ${orderId} -> ${paymentStatus}`
        );
      } catch (err) {
        console.error(`[SasPay Webhook Persist Error] order=${orderId}`, err?.message || err);
        return res.status(500).json({ error: "Impossible d'enregistrer le statut webhook." });
      }
    } else {
      console.warn(`[SasPay Webhook] Mode lecture seule sur Vercel (GITHUB_TOKEN absent), statut non persisté pour ${orderId}`);
      if (autoPayoutEnabled && paymentStatus === "PAID") {
        autoPayoutResult = await triggerOwnerAutoPayout(event?.data || {}, orderId);
      }
    }
  } else if (autoPayoutEnabled && paymentStatus === "PAID") {
    autoPayoutResult = await triggerOwnerAutoPayout(event?.data || {}, orderId || "YODO");
  }

  return res.status(200).json({
    received: true,
    ...(autoPayoutResult ? { autoPayout: autoPayoutResult } : {})
  });
}

async function triggerOwnerAutoPayout(txData, orderId) {
  const saspay = getSasPayConfig();
  if (!saspay.configured) {
    return { status: "skipped", reason: "saspay_not_configured" };
  }

  const ownerPhone = normalizeIvoryCoastPhone(process.env.AUTO_PAYOUT_PHONE || "");
  if (!ownerPhone) {
    console.error("[Auto-Payout] AUTO_PAYOUT_PHONE manquant ou invalide.");
    return { status: "skipped", reason: "invalid_owner_phone" };
  }

  const rawNet = Number(txData?.net_amount ?? txData?.amount ?? 0);
  const payoutAmount = Math.floor(rawNet);
  if (!Number.isSafeInteger(payoutAmount) || payoutAmount < 200) {
    return { status: "skipped", reason: "below_minimum_amount" };
  }

  const currency = String(txData?.currency || "XOF").trim().toUpperCase();
  const country = String(process.env.AUTO_PAYOUT_COUNTRY || "CI").trim().toUpperCase();
  const method = String(process.env.AUTO_PAYOUT_NETWORK || "wave_ci").trim().toLowerCase();
  const ownerEmail = String(process.env.AUTO_PAYOUT_EMAIL || "contact@yodo.ci").trim();
  const ownerFirstName = String(process.env.AUTO_PAYOUT_FIRST_NAME || "YODO").trim();
  const ownerLastName = String(process.env.AUTO_PAYOUT_LAST_NAME || "Store").trim();
  const txId = String(txData?.id || orderId || Date.now());
  const idempotencyKey = crypto
    .createHash("sha256")
    .update(`yodo-payout:${txId}:${payoutAmount}:${ownerPhone}`)
    .digest("hex")
    .slice(0, 48);

  const payload = {
    amount: payoutAmount.toFixed(2),
    currency,
    country,
    method,
    fee_charge_mode: "DEDUCTED",
    recipient: {
      msisdn: ownerPhone
    },
    customer: {
      email: ownerEmail,
      first_name: ownerFirstName,
      last_name: ownerLastName,
      phone: ownerPhone
    },
    description: `Reversement automatique YODO · ${orderId}`
  };

  try {
    const response = await fetch(`${saspay.baseUrl}/payouts/initialize/`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${saspay.secretKey}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(
        `[Auto-Payout Error] status=${response.status} order=${orderId} phone=${maskPhone(ownerPhone)} code=${body?.code || body?.error || "unknown"}`
      );
      return {
        status: "failed",
        httpStatus: response.status,
        code: body?.code || body?.error || "payout_rejected",
        attemptedAt: new Date().toISOString()
      };
    }

    const payoutId = body?.data?.id || body?.id || null;
    console.info(`[Auto-Payout Initiated] order=${orderId} amount=${payoutAmount} ${currency} payoutId=${payoutId}`);
    return {
      status: "initiated",
      payoutId,
      amount: payoutAmount,
      currency,
      method,
      initiatedAt: new Date().toISOString()
    };
  } catch (err) {
    console.error(`[Auto-Payout Network Error] order=${orderId} msg=${err?.message || "timeout"}`);
    return { status: "error", reason: "network_error", attemptedAt: new Date().toISOString() };
  }
}
