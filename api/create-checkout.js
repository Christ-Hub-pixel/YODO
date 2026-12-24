import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCTS } from "../js/products.js";
import { readCustomerSession } from "./_customers.js";
import {
  MAX_JSON_BYTES,
  UPSTREAM_TIMEOUT_MS,
  buildPaymentContextCookie,
  checkRateLimit,
  createSignedCheckoutToken,
  getClientIp,
  getSasPayConfig,
  getSiteOrigin,
  isTrustedSasPayCheckoutUrl,
  maskPhone,
  normalizeIvoryCoastPhone,
  readJsonBody,
  sanitizePlainText,
  setApiSecurityHeaders,
  verifySameOriginRequest
} from "./_saspay.js";

const ALLOWED_OPERATORS = new Set(["wave", "orange_money", "mtn_momo", "moov_money", "djamo", "card"]);
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_-]{12,64}$/;
const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{6,128}$/;

const FREE_SHIPPING_THRESHOLD = 25_000;
const MIN_ORDER_XOF = 100;
const MAX_ORDER_XOF = 5_000_000;
const MAX_LINE_ITEMS = 25;
const MAX_TOTAL_QUANTITY = 50;
const IDEMPOTENCY_TTL_MS = 60_000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_CONFIG_PATH = path.resolve(__dirname, "..", "data", "store-config.json");

const DEFAULT_DELIVERY_ZONES = {
  abidjan: { label: "Livraison Abidjan (24h)", fee: 1500, freeAbove: FREE_SHIPPING_THRESHOLD },
  interieur: { label: "Intérieur du pays (48-72h)", fee: 3000, freeAbove: null },
  retrait: { label: "Retrait boutique Abidjan", fee: 0, freeAbove: 0 }
};

const DEFAULT_PROMO_CODES = {
  YODO10: { type: "percent", value: 10, label: "-10% (YODO10)" },
  BIENVENUE: { type: "percent", value: 10, label: "-10% (BIENVENUE)" }
};

function loadDynamicStoreRules() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_CONFIG_PATH, "utf8"));
    const threshold = Number.isSafeInteger(Number(raw?.freeShippingThreshold))
      ? Number(raw.freeShippingThreshold)
      : FREE_SHIPPING_THRESHOLD;

    const z = raw?.deliveryZones || {};
    const deliveryZones = {
      abidjan: {
        label: z.abidjan?.label || DEFAULT_DELIVERY_ZONES.abidjan.label,
        fee: Number.isSafeInteger(Number(z.abidjan?.fee)) ? Number(z.abidjan.fee) : 1500,
        freeAbove: z.abidjan?.freeEligible !== false ? threshold : null
      },
      interieur: {
        label: z.interieur?.label || DEFAULT_DELIVERY_ZONES.interieur.label,
        fee: Number.isSafeInteger(Number(z.interieur?.fee)) ? Number(z.interieur.fee) : 3000,
        freeAbove: z.interieur?.freeEligible ? threshold : null
      },
      retrait: {
        label: z.retrait?.label || DEFAULT_DELIVERY_ZONES.retrait.label,
        fee: 0,
        freeAbove: 0
      }
    };

    const promoCodes = {};
    if (Array.isArray(raw?.promoCodes)) {
      for (const entry of raw.promoCodes) {
        if (entry?.active === false) continue;
        const code = String(entry?.code || "").trim().toUpperCase();
        const percent = Math.round(Number(entry?.percent));
        if (code && percent >= 1 && percent <= 80) {
          promoCodes[code] = { type: "percent", value: percent, label: `-${percent}% (${code})` };
        }
      }
    }

    const paymentFeePercent = Number.isFinite(Number(raw?.paymentFeePercent))
      ? Math.max(0, Math.min(15, Number(raw.paymentFeePercent)))
      : 3.4;
    const paymentFeeFixed = Number.isFinite(Number(raw?.paymentFeeFixed))
      ? Math.max(0, Math.min(5000, Math.round(Number(raw.paymentFeeFixed))))
      : 100;
    const djamoFeePercent = Number.isFinite(Number(raw?.djamoFeePercent))
      ? Math.max(0, Math.min(15, Number(raw.djamoFeePercent)))
      : 3.0;

    return {
      deliveryZones,
      promoCodes: Object.keys(promoCodes).length > 0 ? promoCodes : DEFAULT_PROMO_CODES,
      paymentFeePercent,
      paymentFeeFixed,
      djamoFeePercent
    };
  } catch {
    return {
      deliveryZones: DEFAULT_DELIVERY_ZONES,
      promoCodes: DEFAULT_PROMO_CODES,
      paymentFeePercent: 3.4,
      paymentFeeFixed: 100,
      djamoFeePercent: 3.0
    };
  }
}

const recentCheckoutSessions = new Map();

function generateOrderId() {
  const now = new Date();
  const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `YODO-${datePart}-${randomPart}`;
}

function pruneIdempotencyCache(now) {
  if (recentCheckoutSessions.size > 500) {
    for (const [k, entry] of recentCheckoutSessions.entries()) {
      if (now - entry.createdAt > IDEMPOTENCY_TTL_MS) {
        recentCheckoutSessions.delete(k);
      }
    }
  }
}

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`checkout:${clientIp}`, 8, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      error: "Trop de tentatives de paiement rapprochées. Veuillez patienter une minute avant de réessayer."
    });
  }

  const originCheck = verifySameOriginRequest(req, { requireJson: true });
  if (!originCheck.ok) {
    return res.status(403).json({ error: originCheck.reason });
  }

  // Mandatory customer account before checkout (links order to unique customer matricule)
  const customerSession = readCustomerSession(req);
  if (!customerSession) {
    return res.status(401).json({
      error: "Veuillez vous connecter ou créer votre compte client YODO avant de passer commande.",
      authRequired: true
    });
  }

  const config = getSasPayConfig();
  if (!config.configured) {
    return res.status(503).json({ error: config.error });
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_JSON_BYTES);
  } catch (err) {
    if (err?.statusCode === 413) {
      return res.status(413).json({ error: "Requête trop volumineuse." });
    }
    return res.status(400).json({ error: "Corps de requête JSON invalide." });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ error: "Format de requête invalide." });
  }

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    return res.status(400).json({ error: "Votre panier est vide." });
  }
  if (rawItems.length > MAX_LINE_ITEMS) {
    return res.status(400).json({ error: "Nombre de lignes du panier dépassé." });
  }

  // Merge duplicate lines server-side before enforcing quantity caps
  const mergedLines = new Map();
  for (const item of rawItems) {
    const productId = String(item?.productId || "");
    const size = String(item?.size || "");
    const color = String(item?.color || "");
    const quantity = Number(item?.quantity);
    const product = Object.prototype.hasOwnProperty.call(PRODUCTS, productId) ? PRODUCTS[productId] : null;

    if (
      !product ||
      !product.sizes.includes(size) ||
      !product.colors.some((option) => option.name === color) ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_TOTAL_QUANTITY
    ) {
      return res.status(400).json({ error: "Un article ou une variante du panier est invalide." });
    }
    if (product.inStock === false) {
      return res.status(409).json({
        error: `L'article « ${product.name} » est actuellement épuisé. Retirez-le du panier pour continuer.`
      });
    }

    const key = `${productId}::${size}::${color}`;
    const prev = mergedLines.get(key);
    mergedLines.set(key, {
      product,
      size,
      color,
      quantity: (prev?.quantity || 0) + quantity
    });
  }

  const validatedItems = [];
  let subtotalAmount = 0;
  let totalQuantity = 0;

  for (const entry of mergedLines.values()) {
    if (entry.quantity > MAX_TOTAL_QUANTITY) {
      return res.status(400).json({ error: "Quantité maximale dépassée pour un article." });
    }
    const lineTotal = entry.product.price * entry.quantity;
    subtotalAmount += lineTotal;
    totalQuantity += entry.quantity;
    validatedItems.push({
      id: entry.product.id,
      name: entry.product.name,
      size: entry.size,
      color: entry.color,
      quantity: entry.quantity,
      unit_price: entry.product.price,
      line_total: lineTotal
    });
  }

  if (totalQuantity > MAX_TOTAL_QUANTITY) {
    return res.status(400).json({ error: `La commande est limitée à ${MAX_TOTAL_QUANTITY} articles maximum.` });
  }

  const customerName = sanitizePlainText(body.customerName, 80);
  const customerEmail = String(body.customerEmail || "").trim().toLowerCase();
  const normalizedPhone = normalizeIvoryCoastPhone(body.customerPhone);
  const operator = ALLOWED_OPERATORS.has(body.operator) ? body.operator : "wave";

  const { deliveryZones, promoCodes, paymentFeePercent, paymentFeeFixed, djamoFeePercent } = loadDynamicStoreRules();

  const deliveryZoneKey = Object.prototype.hasOwnProperty.call(deliveryZones, body.deliveryZone)
    ? body.deliveryZone
    : "abidjan";
  const deliveryZone = deliveryZones[deliveryZoneKey];
  const deliveryAddress = sanitizePlainText(body.deliveryAddress, 160);

  if (customerName.length < 2) {
    return res.status(400).json({ error: "Veuillez saisir votre nom complet." });
  }
  if (customerEmail.length > 120 || !EMAIL_REGEX.test(customerEmail)) {
    return res.status(400).json({ error: "Veuillez saisir une adresse e-mail valide." });
  }
  if (!normalizedPhone) {
    return res.status(400).json({ error: "Veuillez saisir un numéro Mobile Money valide (ex : 07 08 92 46 26)." });
  }
  if (deliveryZoneKey !== "retrait" && deliveryAddress.length < 3) {
    return res.status(400).json({ error: "Veuillez préciser votre commune ou adresse de livraison." });
  }

  const normalizedPromo = sanitizePlainText(body.promoCode, 24).toUpperCase();
  const promo = Object.prototype.hasOwnProperty.call(promoCodes, normalizedPromo)
    ? promoCodes[normalizedPromo]
    : null;
  const discountAmount = promo ? Math.round((subtotalAmount * promo.value) / 100) : 0;
  const discountedSubtotal = Math.max(0, subtotalAmount - discountAmount);
  const deliveryFee =
    deliveryZone.freeAbove !== null && discountedSubtotal >= deliveryZone.freeAbove
      ? 0
      : deliveryZone.fee;
  const baseTotal = discountedSubtotal + deliveryFee;
  const activeFeePercent = operator === "djamo" ? djamoFeePercent : paymentFeePercent;
  const feeRate = activeFeePercent / 100;
  const estimatedFee =
    (feeRate > 0 && feeRate < 1) || paymentFeeFixed > 0
      ? Math.ceil((baseTotal + paymentFeeFixed) / (1 - feeRate)) - baseTotal
      : 0;
  // SasPay native ADD_ON mode adds exact operator fees on top of amount so net_amount === baseTotal
  const totalAmount = baseTotal;

  if (!Number.isSafeInteger(totalAmount) || totalAmount < MIN_ORDER_XOF || totalAmount > MAX_ORDER_XOF) {
    return res.status(400).json({ error: "Montant de commande hors limites autorisées." });
  }

  // Anti-double-charge idempotency deduplication (60s window)
  const rawIdempKey = String(body.idempotencyKey || "").trim();
  const idempFingerprint = crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        k: IDEMPOTENCY_KEY_REGEX.test(rawIdempKey) ? rawIdempKey : "",
        items: validatedItems.map((i) => [i.id, i.size, i.color, i.quantity]),
        phone: normalizedPhone,
        email: customerEmail,
        zone: deliveryZoneKey,
        promo: promo ? normalizedPromo : "",
        total: totalAmount
      })
    )
    .digest("hex");

  const now = Date.now();
  pruneIdempotencyCache(now);
  const cachedSession = recentCheckoutSessions.get(idempFingerprint);
  if (cachedSession && now - cachedSession.createdAt < IDEMPOTENCY_TTL_MS) {
    res.setHeader("Set-Cookie", buildPaymentContextCookie(req, cachedSession.cookieValue));
    return res.status(200).json(cachedSession.responseBody);
  }

  const orderId = generateOrderId();
  const origin = getSiteOrigin(req);
  const returnUrl = `${origin}/pages/paiement-retour.html?order=${encodeURIComponent(orderId)}`;
  const cancelUrl = `${origin}/pages/panier.html?payment=cancelled`;
  const summaryText = validatedItems
    .map((line) => `${line.name} (${line.size}/${line.color}) x${line.quantity}`)
    .join(", ")
    .slice(0, 240);

  const saspayPayload = {
    amount: totalAmount.toFixed(2),
    currency: "XOF",
    country: "CI",
    fee_charge_mode: "ADD_ON",
    description: `Commande ${orderId} · ${totalQuantity} article${totalQuantity > 1 ? "s" : ""} YODO`,
    customer_email: customerEmail,
    customer_name: customerName,
    customer_phone: normalizedPhone,
    return_url: returnUrl,
    metadata: {
      order_id: orderId,
      customer_matricule: customerSession.matricule,
      preferred_operator: operator,
      delivery_zone: deliveryZone.label,
      delivery_address: deliveryAddress || "Retrait boutique",
      delivery_fee: deliveryFee,
      estimated_payment_fee: estimatedFee,
      net_target_amount: baseTotal,
      promo_code: promo ? normalizedPromo : "",
      discount_amount: discountAmount,
      item_count: totalQuantity,
      summary: summaryText
    }
  };

  try {
    const response = await fetch(`${config.baseUrl}/checkout-sessions/`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${config.secretKey}`,
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify(saspayPayload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const data = await response.json().catch(() => ({}));
    const session = data?.data || data;
    const sessionId = String(session?.id || "").trim();
    const checkoutUrl = String(session?.checkout_url || "").trim();

    if (!response.ok || !SESSION_ID_REGEX.test(sessionId) || !isTrustedSasPayCheckoutUrl(checkoutUrl)) {
      console.error(
        `[SasPay Checkout Error] status=${response.status} order=${orderId} phone=${maskPhone(normalizedPhone)}`
      );
      const userMessage =
        response.status === 400 || response.status === 422
          ? "Les informations de paiement ont été refusées par l'opérateur. Vérifiez votre numéro et réessayez."
          : "Le service de paiement Mobile Money est momentanément indisponible. Réessayez ou commandez sur WhatsApp.";
      return res.status(response.status >= 400 && response.status < 500 ? 400 : 502).json({
        error: userMessage
      });
    }

    const proof = createSignedCheckoutToken(config.proofSigningKey, {
      orderId,
      sessionId,
      amount: totalAmount,
      currency: "XOF"
    });

    const cookieValue = `${orderId}|${sessionId}|${proof}`;
    res.setHeader("Set-Cookie", buildPaymentContextCookie(req, cookieValue));

    const responseBody = {
      orderId,
      sessionId,
      checkoutUrl,
      proof,
      subtotal: subtotalAmount,
      discount: discountAmount,
      deliveryFee,
      estimatedFee,
      feeChargeMode: "ADD_ON",
      amount: totalAmount,
      currency: "XOF",
      env: config.env
    };

    recentCheckoutSessions.set(idempFingerprint, {
      createdAt: now,
      cookieValue,
      responseBody
    });

    return res.status(200).json(responseBody);
  } catch (error) {
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    console.error(`[SasPay Network Error] order=${orderId} timeout=${isTimeout}`);
    return res.status(504).json({
      error: isTimeout
        ? "Délai d'attente dépassé auprès de SasPay. Veuillez réessayer."
        : "Connexion sécurisée impossible avec SasPay pour le moment. Veuillez réessayer."
    });
  }
}
