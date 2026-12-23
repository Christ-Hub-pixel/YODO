import crypto from "node:crypto";
import { getAdminConfig, readRepoFile, writeRepoFile } from "./_admin.js";
import {
  MAX_WEBHOOK_BYTES,
  checkRateLimit,
  getClientIp,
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

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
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

  if (!verifyWebhookHmac(rawBody, signature, timestamp, webhookSecret)) {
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

  const eventType = String(event?.event || event?.type || "unknown").slice(0, 64);
  const orderId = String(event?.data?.metadata?.order_id || event?.data?.id || "").trim().slice(0, 64);
  const rawPaymentStatus = String(event?.data?.status || eventType || "").trim().toUpperCase();

  let paymentStatus = null;
  if (/SUCCESS|PAID|COMPLETED/.test(rawPaymentStatus)) paymentStatus = "PAID";
  else if (/FAIL|REJECT|EXPIRE/.test(rawPaymentStatus)) paymentStatus = "FAILED";
  else if (/CANCEL/.test(rawPaymentStatus)) paymentStatus = "CANCELLED";
  else if (/PEND/.test(rawPaymentStatus)) paymentStatus = "PENDING";

  console.info(`[SasPay Webhook Verified] event=${eventType} order=${orderId || "n/a"} status=${paymentStatus || "n/a"}`);

  if (orderId && /^[a-zA-Z0-9_-]{4,80}$/.test(orderId) && paymentStatus) {
    const adminCfg = getAdminConfig();
    if (adminCfg.storageMode !== "readonly") {
      try {
        const statusFile = await readRepoFile(adminCfg, "data/orders-status.json");
        const statusMap = statusFile.exists ? JSON.parse(statusFile.content || "{}") : {};
        const prev = statusMap[orderId] || {};
        statusMap[orderId] = {
          ...prev,
          fulfillment: prev.fulfillment || "nouveau",
          paymentStatus,
          lastWebhookEvent: eventType,
          paymentUpdatedAt: new Date().toISOString()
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
    }
  }

  return res.status(200).json({ received: true });
}
