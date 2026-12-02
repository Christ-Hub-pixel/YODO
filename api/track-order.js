import crypto from "node:crypto";
import { getAdminConfig, readRepoFile } from "./_admin.js";
import {
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  getClientIp,
  getSasPayConfig,
  setApiSecurityHeaders
} from "./_saspay.js";

const ORDER_ID_REGEX = /^YODO-\d{8}-[0-9A-F]{6}$/;

function normalizePaymentStatus(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (["SUCCESS", "SUCCESSFUL", "PAID", "COMPLETED"].includes(s)) return "PAID";
  if (["FAILED", "REJECTED", "EXPIRED"].includes(s)) return "FAILED";
  if (["CANCELLED", "CANCELED"].includes(s)) return "CANCELLED";
  return "PENDING";
}

function phoneSuffixMatches(storedPhone, providedPhone) {
  const storedDigits = String(storedPhone || "").replace(/\D/g, "");
  const providedDigits = String(providedPhone || "").replace(/\D/g, "");
  if (storedDigits.length < 4 || providedDigits.length < 4) return false;

  const storedLast4 = storedDigits.slice(-4);
  const providedLast4 = providedDigits.slice(-4);
  const a = Buffer.from(storedLast4, "utf8");
  const b = Buffer.from(providedLast4, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`track:${clientIp}`, 12, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      error: "Trop de recherches rapprochées. Veuillez patienter une minute."
    });
  }

  const requestedWith = String(req.headers["x-requested-with"] || "").trim();
  if (requestedWith !== "YodoTrack") {
    return res.status(403).json({ error: "En-tête de sécurité manquant." });
  }

  const orderId = String(req.query?.order_id || "").trim().toUpperCase();
  const phone = String(req.query?.phone || "").replace(/\D/g, "");

  if (!ORDER_ID_REGEX.test(orderId)) {
    return res.status(400).json({
      error: "Format de référence invalide (exemple : YODO-20261202-A1B2C3)."
    });
  }
  if (phone.length < 4 || phone.length > 15) {
    return res.status(400).json({
      error: "Indiquez votre numéro de téléphone (ou ses 4 derniers chiffres) pour vérifier votre commande."
    });
  }

  const saspay = getSasPayConfig();
  if (!saspay.configured) {
    return res.status(503).json({ error: "Le suivi des commandes est momentanément indisponible." });
  }

  try {
    const response = await fetch(`${saspay.baseUrl}/checkout-sessions/`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${saspay.secretKey}`,
        "Accept": "application/json"
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    if (!response.ok) {
      return res.status(502).json({
        error: "Impossible de consulter le statut de votre commande pour le moment."
      });
    }

    const payload = await response.json().catch(() => ({}));
    const rawList = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.data?.results)
        ? payload.data.results
        : Array.isArray(payload?.results)
          ? payload.results
          : [];

    const matchedSession = rawList.find((session) => {
      const metaOrder = String(session?.metadata?.order_id || "").trim().toUpperCase();
      return metaOrder === orderId;
    });

    if (!matchedSession || !phoneSuffixMatches(matchedSession.customer_phone, phone)) {
      return res.status(404).json({
        error: "Aucune commande trouvée avec cette référence et ce numéro de téléphone."
      });
    }

    let fulfillment = "nouveau";
    let updatedAt = matchedSession.created_at || null;
    try {
      const adminCfg = getAdminConfig();
      const statusFile = await readRepoFile(adminCfg, "data/orders-status.json");
      if (statusFile.exists) {
        const statusMap = JSON.parse(statusFile.content || "{}");
        if (statusMap[orderId]?.fulfillment) {
          fulfillment = statusMap[orderId].fulfillment;
        }
        if (statusMap[orderId]?.updatedAt) {
          updatedAt = statusMap[orderId].updatedAt;
        }
      }
    } catch {
      // Fallback to default fulfillment status
    }

    const meta = matchedSession.metadata || {};
    return res.status(200).json({
      orderId,
      paymentStatus: normalizePaymentStatus(matchedSession.status),
      fulfillment,
      amount: Number(matchedSession.amount ?? matchedSession.net_amount ?? 0),
      currency: matchedSession.currency || "XOF",
      deliveryZone: meta.delivery_zone || "Livraison YODO",
      summary: meta.summary || matchedSession.description || "Articles YODO",
      createdAt: matchedSession.created_at || null,
      updatedAt
    });
  } catch {
    return res.status(504).json({
      error: "Délai d'attente dépassé lors de la recherche. Réessayez dans quelques instants."
    });
  }
}
