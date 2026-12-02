import { getAdminConfig, readRepoFile } from "./_admin.js";
import { loadCustomerVault, readCustomerSession } from "./_customers.js";
import {
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  getClientIp,
  getSasPayConfig,
  setApiSecurityHeaders
} from "./_saspay.js";

function normalizePaymentStatus(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (["SUCCESS", "SUCCESSFUL", "PAID", "COMPLETED"].includes(s)) return "PAID";
  if (["FAILED", "REJECTED", "EXPIRED"].includes(s)) return "FAILED";
  if (["CANCELLED", "CANCELED"].includes(s)) return "CANCELLED";
  return "PENDING";
}

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`cust-orders:${clientIp}`, 20, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({ error: "Trop de requêtes. Patientez quelques secondes." });
  }

  const session = readCustomerSession(req);
  if (!session) {
    return res.status(401).json({ error: "Veuillez vous connecter pour voir vos commandes." });
  }

  const saspay = getSasPayConfig();
  if (!saspay.configured) {
    return res.status(503).json({ error: "Historique des commandes momentanément indisponible." });
  }

  try {
    const { vault } = await loadCustomerVault();
    const customer = vault.customers[session.email];
    if (!customer) {
      return res.status(401).json({ error: "Compte client introuvable." });
    }

    const customerPhoneDigits = String(customer.phone || "").replace(/\D/g, "").slice(-8);

    const [saspayRes, statusFile] = await Promise.all([
      fetch(`${saspay.baseUrl}/checkout-sessions/`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${saspay.secretKey}`,
          "Accept": "application/json"
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      }),
      readRepoFile(getAdminConfig(), "data/orders-status.json").catch(() => ({ exists: false, content: "{}" }))
    ]);

    const statusMap = statusFile.exists ? JSON.parse(statusFile.content || "{}") : {};
    if (!saspayRes.ok) {
      return res.status(502).json({ error: "Impossible de charger vos commandes SasPay." });
    }

    const payload = await saspayRes.json().catch(() => ({}));
    const rawList = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.data?.results)
        ? payload.data.results
        : Array.isArray(payload?.results)
          ? payload.results
          : [];

    const myOrders = rawList
      .filter((s) => {
        const metaMat = String(s?.metadata?.customer_matricule || "").trim().toUpperCase();
        const emailMatch = String(s?.customer_email || "").trim().toLowerCase() === customer.email;
        const phoneDigits = String(s?.customer_phone || "").replace(/\D/g, "").slice(-8);
        const phoneMatch = customerPhoneDigits.length >= 8 && phoneDigits === customerPhoneDigits;
        return metaMat === customer.matricule || emailMatch || phoneMatch;
      })
      .slice(0, 40)
      .map((s) => {
        const meta = s?.metadata || {};
        const orderId = String(meta.order_id || s?.id || "—");
        const tracked = statusMap[orderId] || {};
        return {
          orderId,
          paymentStatus: normalizePaymentStatus(s?.status),
          fulfillment: tracked.fulfillment || "nouveau",
          amount: Number(s?.amount ?? s?.net_amount ?? 0),
          currency: s?.currency || "XOF",
          operator: meta.preferred_operator || "",
          deliveryZone: meta.delivery_zone || "Livraison YODO",
          deliveryAddress: meta.delivery_address || "",
          summary: meta.summary || s?.description || "Articles YODO",
          createdAt: s?.created_at || null,
          updatedAt: tracked.updatedAt || s?.created_at || null
        };
      });

    return res.status(200).json({
      matricule: customer.matricule,
      orders: myOrders
    });
  } catch {
    return res.status(504).json({ error: "Impossible de joindre SasPay pour charger vos commandes." });
  }
}
