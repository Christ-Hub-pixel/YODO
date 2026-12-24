import {
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  getClientIp,
  getSasPayConfig,
  parseCookies,
  setApiSecurityHeaders,
  verifySameOriginRequest,
  verifySignedCheckoutToken
} from "./_saspay.js";

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{6,128}$/;
const ORDER_ID_REGEX = /^YODO-\d{8}-[0-9A-F]{6}$/;

function normalizeStatus(rawStatus) {
  const value = String(rawStatus || "").trim().toUpperCase();
  if (["SUCCESS", "SUCCESSFUL", "PAID", "COMPLETED"].includes(value)) return "SUCCESS";
  if (["FAILED", "REJECTED", "EXPIRED"].includes(value)) return "FAILED";
  if (["CANCELLED", "CANCELED"].includes(value)) return "CANCELLED";
  return "PENDING";
}

function resolveProofAndIdentifiers(req) {
  let sessionId = String(req.query?.session_id || "").trim();
  let orderId = String(req.query?.order_id || "").trim();
  let proof = String(req.query?.proof || "").trim();

  const cookies = parseCookies(req);
  const rawCookie = String(cookies.yodo_pay_ctx || "").trim();
  if (rawCookie) {
    const [cookieOrder, cookieSession, cookieProof] = rawCookie.split("|");
    if (!orderId && cookieOrder) orderId = cookieOrder;
    if (!sessionId && cookieSession) sessionId = cookieSession;
    if (!proof && cookieProof) proof = cookieProof;
  }

  return { sessionId, orderId, proof };
}

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`verify:${clientIp}`, 20, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      error: "Trop de vérifications rapprochées. Veuillez patienter quelques secondes."
    });
  }

  const originCheck = verifySameOriginRequest(req, { requireJson: false });
  if (!originCheck.ok) {
    return res.status(403).json({ error: originCheck.reason });
  }

  const config = getSasPayConfig();
  if (!config.configured) {
    return res.status(503).json({ error: config.error });
  }

  const { sessionId, orderId, proof } = resolveProofAndIdentifiers(req);

  if (!SESSION_ID_REGEX.test(sessionId) || !ORDER_ID_REGEX.test(orderId)) {
    return res.status(400).json({ error: "Identifiants de transaction invalides." });
  }

  const tokenCheck = verifySignedCheckoutToken(config.proofSigningKey, proof, {
    orderId,
    sessionId,
    currency: "XOF"
  });

  if (!tokenCheck.valid) {
    return res.status(403).json({
      error: "Preuve cryptographique de commande invalide ou expirée."
    });
  }

  try {
    let response = await fetch(`${config.baseUrl}/checkout-sessions/${encodeURIComponent(sessionId)}/status/`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${config.secretKey}`,
        "Accept": "application/json"
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    if (response.status === 404) {
      response = await fetch(`${config.baseUrl}/checkout-sessions/${encodeURIComponent(sessionId)}/`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${config.secretKey}`,
          "Accept": "application/json"
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });
    }

    const payload = await response.json().catch(() => ({}));
    const data = payload?.data || payload;

    if (!response.ok) {
      console.error(`[SasPay Verify Error] status=${response.status} order=${orderId}`);
      return res.status(502).json({
        error: "Impossible de vérifier le statut du paiement auprès de SasPay."
      });
    }

    const upstreamOrderId = data?.metadata?.order_id ? String(data.metadata.order_id).trim() : null;
    if (upstreamOrderId && upstreamOrderId !== orderId) {
      console.error(`[SECURITY ALERT] Order mismatch: expected=${orderId} got=${upstreamOrderId}`);
      return res.status(403).json({ error: "Incohérence de référence de commande détectée." });
    }

    const upstreamCurrency = data?.currency ? String(data.currency).trim().toUpperCase() : "XOF";
    if (upstreamCurrency !== "XOF") {
      console.error(`[SECURITY ALERT] Currency mismatch: expected=XOF got=${upstreamCurrency}`);
      return res.status(403).json({ error: "Devise de transaction non conforme." });
    }

    const rawNet = data?.net_amount ?? null;
    const rawAmount = data?.amount ?? null;
    const rawCharged = data?.charged ?? rawAmount ?? null;
    const candidateAmounts = [rawNet, rawAmount]
      .filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)))
      .map((v) => Math.round(Number(v)));

    if (candidateAmounts.length > 0 && !candidateAmounts.includes(tokenCheck.expectedAmount)) {
      console.error(
        `[SECURITY ALERT] Amount mismatch for ${orderId}: expected=${tokenCheck.expectedAmount} got net=${rawNet} amount=${rawAmount}`
      );
      return res.status(403).json({ error: "Le montant payé ne correspond pas au montant de la commande." });
    }

    const normalizedStatus = normalizeStatus(data?.status);

    return res.status(200).json({
      sessionId,
      orderId,
      status: normalizedStatus,
      amount: tokenCheck.expectedAmount,
      netAmount: rawNet !== null ? Number(rawNet) : tokenCheck.expectedAmount,
      charged: rawCharged !== null ? Number(rawCharged) : tokenCheck.expectedAmount,
      currency: "XOF"
    });
  } catch (error) {
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    console.error(`[SasPay Verify Network Error] order=${orderId} timeout=${isTimeout}`);
    return res.status(504).json({
      error: "Impossible de joindre SasPay pour vérifier le paiement. Réessayez dans quelques instants."
    });
  }
}
