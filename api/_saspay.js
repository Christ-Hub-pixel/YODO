import crypto from "node:crypto";

export const MAX_JSON_BYTES = 16 * 1024;
export const MAX_WEBHOOK_BYTES = 64 * 1024;
export const UPSTREAM_TIMEOUT_MS = 10_000;
export const PROOF_TTL_SECONDS = 2 * 60 * 60; // 2 hours

const SAFE_HOST_REGEX = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
const rateLimitBuckets = new Map();

export function getSasPayConfig() {
  const secretKey = (process.env.SASPAY_SECRET_KEY || "").trim();
  if (!secretKey || !/^sk_(live|test)_[A-Za-z0-9_-]{16,128}$/.test(secretKey)) {
    return {
      configured: false,
      error: "Configuration de paiement indisponible côté serveur."
    };
  }

  const explicitEnv = (process.env.SASPAY_ENV || "").trim().toLowerCase();
  const isSandbox = explicitEnv === "sandbox" || (!explicitEnv && secretKey.startsWith("sk_test_"));
  const baseUrl = isSandbox
    ? "https://sandbox-api.saspay.me/api/v1"
    : "https://api.saspay.me/api/v1";

  const proofSigningKey = crypto
    .createHmac("sha256", secretKey)
    .update("yodo.payment.proof.v1")
    .digest();

  return {
    configured: true,
    secretKey,
    proofSigningKey,
    env: isSandbox ? "sandbox" : "live",
    baseUrl
  };
}

export function setApiSecurityHeaders(res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
}

function isLoopbackHost(host) {
  const hostname = String(host || "").split(":")[0].toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function getSiteOrigin(req) {
  const configuredUrl = (process.env.SITE_URL || "").trim().replace(/\/+$/, "");
  if (configuredUrl) {
    try {
      const parsed = new URL(configuredUrl);
      if (parsed.protocol === "https:" || isLoopbackHost(parsed.host)) {
        return parsed.origin;
      }
    } catch {
      // Fall through to Vercel env / validated host
    }
  }

  const vercelProdHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || "").trim();
  if (vercelProdHost && SAFE_HOST_REGEX.test(vercelProdHost)) {
    return `https://${vercelProdHost}`;
  }

  const rawHost = Array.isArray(req.headers.host) ? req.headers.host[0] : (req.headers.host || "");
  const host = rawHost.trim();
  if (host && SAFE_HOST_REGEX.test(host)) {
    if (isLoopbackHost(host)) {
      return `http://${host}`;
    }
    return `https://${host}`;
  }

  return "http://localhost:3000";
}

export function isTrustedSasPayCheckoutUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "saspay.me" || host.endsWith(".saspay.me");
  } catch {
    return false;
  }
}

export function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  const firstIp = (Array.isArray(xff) ? xff[0] : (xff || "")).split(",")[0].trim();
  return firstIp || req.socket?.remoteAddress || "unknown";
}

export function checkRateLimit(key, maxRequests, windowMs) {
  const now = Date.now();
  if (rateLimitBuckets.size > 2000) {
    for (const [k, timestamps] of rateLimitBuckets.entries()) {
      if (timestamps.every((t) => now - t > windowMs)) {
        rateLimitBuckets.delete(k);
      }
    }
  }

  const timestamps = (rateLimitBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - timestamps[0])) / 1000));
    rateLimitBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

export function verifySameOriginRequest(req, { requireJson = false } = {}) {
  const requestedWith = String(req.headers["x-requested-with"] || "").trim();
  if (requestedWith !== "YodoCheckout") {
    return { ok: false, reason: "En-tête de sécurité manquant." };
  }

  if (requireJson) {
    const contentType = String(req.headers["content-type"] || "").toLowerCase();
    if (!contentType.startsWith("application/json")) {
      return { ok: false, reason: "Type de contenu invalide." };
    }
  }

  const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return { ok: false, reason: "Requête inter-site refusée." };
  }

  const originHeader = String(req.headers.origin || "").trim();
  if (originHeader) {
    const expectedOrigin = getSiteOrigin(req);
    let parsedOrigin;
    try {
      parsedOrigin = new URL(originHeader).origin;
    } catch {
      return { ok: false, reason: "Origine invalide." };
    }

    const rawHost = String(req.headers.host || "").trim();
    const matchesExpected = parsedOrigin === expectedOrigin;
    const matchesLoopback =
      isLoopbackHost(rawHost) &&
      (parsedOrigin === `http://${rawHost}` || parsedOrigin === `https://${rawHost}`);

    if (!matchesExpected && !matchesLoopback) {
      return { ok: false, reason: "Origine non autorisée." };
    }
  }

  return { ok: true };
}

export function createSignedCheckoutToken(proofSigningKey, { orderId, sessionId, amount, currency = "XOF" }) {
  const exp = Math.floor(Date.now() / 1000) + PROOF_TTL_SECONDS;
  const normalizedAmount = Math.round(Number(amount));
  const canonical = `${orderId}|${sessionId}|${normalizedAmount}|${currency}|${exp}`;
  const sig = crypto.createHmac("sha256", proofSigningKey).update(canonical).digest("hex");
  return `${exp}.${normalizedAmount}.${sig}`;
}

export function verifySignedCheckoutToken(proofSigningKey, token, { orderId, sessionId, currency = "XOF" }) {
  const raw = String(token || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 3) return { valid: false, reason: "Format de jeton invalide." };

  const [expStr, amountStr, sigHex] = parts;
  const exp = Number(expStr);
  const amount = Number(amountStr);

  if (!Number.isSafeInteger(exp) || !Number.isSafeInteger(amount) || amount <= 0) {
    return { valid: false, reason: "Paramètres de jeton invalides." };
  }
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) {
    return { valid: false, reason: "Signature invalide." };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec > exp) {
    return { valid: false, reason: "Session de vérification expirée." };
  }

  const canonical = `${orderId}|${sessionId}|${amount}|${currency}|${exp}`;
  const expectedSig = crypto.createHmac("sha256", proofSigningKey).update(canonical).digest();
  const actualSig = Buffer.from(sigHex, "hex");

  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return { valid: false, reason: "Signature cryptographique invalide." };
  }

  return { valid: true, expectedAmount: amount, currency, expiresAt: exp };
}

export function parseCookies(req) {
  const header = String(req.headers.cookie || "");
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function buildPaymentContextCookie(req, value) {
  const origin = getSiteOrigin(req);
  const isSecure = origin.startsWith("https://");
  const attributes = [
    `yodo_pay_ctx=${encodeURIComponent(value)}`,
    "Path=/api/verify-payment",
    `Max-Age=${PROOF_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (isSecure) attributes.push("Secure");
  return attributes.join("; ");
}

export function sanitizePlainText(input, maxLen = 120) {
  return String(input || "")
    .replace(/[\u0000-\u001F\u007F<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function normalizeIvoryCoastPhone(rawPhone) {
  const cleaned = String(rawPhone || "").replace(/[\s.-]+/g, "");
  if (/^\+2250[157]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^002250[157]\d{8}$/.test(cleaned)) {
    return `+${cleaned.slice(2)}`;
  }
  if (/^2250[157]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[157]\d{8}$/.test(cleaned)) {
    return `+225${cleaned}`;
  }
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function maskPhone(phone) {
  const s = String(phone || "");
  if (s.length <= 6) return "***";
  return `${s.slice(0, 4)}****${s.slice(-2)}`;
}

export async function readBoundedRawBody(req, maxBytes = MAX_JSON_BYTES) {
  if (typeof req.body === "string") {
    const byteLen = Buffer.byteLength(req.body, "utf8");
    if (byteLen > maxBytes) {
      const err = new Error("Payload trop volumineux.");
      err.statusCode = 413;
      throw err;
    }
    return req.body;
  }
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > maxBytes) {
      const err = new Error("Payload trop volumineux.");
      err.statusCode = 413;
      throw err;
    }
    return req.body.toString("utf8");
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      const err = new Error("Payload trop volumineux.");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
      const err = new Error("Payload trop volumineux.");
      err.statusCode = 413;
      throw err;
    }
    return req.body;
  }
  const raw = (await readBoundedRawBody(req, maxBytes)).trim();
  return raw ? JSON.parse(raw) : {};
}

function extractSessionList(payload) {
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.results)) return payload.data.results;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

function extractNextPageUrl(payload, baseUrl) {
  const candidate = payload?.next || payload?.data?.next || payload?.pagination?.next || null;
  if (!candidate || typeof candidate !== "string") return null;
  try {
    const resolved = new URL(candidate, baseUrl);
    const base = new URL(baseUrl);
    if (resolved.protocol !== "https:" || resolved.host !== base.host) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

export async function fetchAllSasPaySessions(config, { maxPages = 5 } = {}) {
  const collected = [];
  let nextUrl = `${config.baseUrl}/checkout-sessions/`;
  let pagesFetched = 0;
  let lastResponse = null;

  while (nextUrl && pagesFetched < maxPages) {
    const response = await fetch(nextUrl, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${config.secretKey}`,
        "Accept": "application/json"
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
    lastResponse = response;

    if (!response.ok) {
      if (pagesFetched === 0) {
        return { ok: false, status: response.status, sessions: [] };
      }
      break;
    }

    const payload = await response.json().catch(() => ({}));
    const pageItems = extractSessionList(payload);
    collected.push(...pageItems);
    pagesFetched += 1;

    const explicitNext = extractNextPageUrl(payload, config.baseUrl);
    if (explicitNext && explicitNext !== nextUrl) {
      nextUrl = explicitNext;
    } else {
      break;
    }
  }

  return {
    ok: Boolean(lastResponse?.ok || collected.length > 0),
    status: lastResponse?.status || 200,
    sessions: collected
  };
}
