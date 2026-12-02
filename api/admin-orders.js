import { readRepoFile, requireAdminRequest, writeRepoFile } from "./_admin.js";
import {
  MAX_JSON_BYTES,
  UPSTREAM_TIMEOUT_MS,
  getSasPayConfig,
  readJsonBody,
  sanitizePlainText
} from "./_saspay.js";

const ALLOWED_FULFILLMENT = new Set(["nouveau", "preparation", "pret_retrait", "expedie", "livre", "annule"]);
const SAFE_ORDER_KEY = /^[a-zA-Z0-9_-]{4,80}$/;

function normalizePaymentStatus(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (["SUCCESS", "SUCCESSFUL", "PAID", "COMPLETED"].includes(s)) return "PAID";
  if (["FAILED", "REJECTED", "EXPIRED"].includes(s)) return "FAILED";
  if (["CANCELLED", "CANCELED"].includes(s)) return "CANCELLED";
  return "PENDING";
}

export default async function handler(req, res) {
  const isMutation = req.method === "PATCH" || req.method === "POST";
  const adminConfig = requireAdminRequest(req, res, { requireMutationHeader: isMutation });
  if (!adminConfig) return;

  try {
    if (req.method === "GET") {
      const statusFile = await readRepoFile(adminConfig, "data/orders-status.json");
      const statusMap = statusFile.exists ? JSON.parse(statusFile.content || "{}") : {};

      const saspay = getSasPayConfig();
      let saspayConnected = false;
      let saspayNotice = "";
      let orders = [];

      if (saspay.configured) {
        try {
          const response = await fetch(`${saspay.baseUrl}/checkout-sessions/`, {
            method: "GET",
            headers: {
              "Authorization": `Bearer ${saspay.secretKey}`,
              "Accept": "application/json"
            },
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
          });

          if (response.ok) {
            saspayConnected = true;
            const payload = await response.json().catch(() => ({}));
            const rawList = Array.isArray(payload?.data)
              ? payload.data
              : Array.isArray(payload?.data?.results)
                ? payload.data.results
                : Array.isArray(payload?.results)
                  ? payload.results
                  : [];

            orders = rawList.slice(0, 60).map((session) => {
              const meta = session?.metadata || {};
              const orderId = String(meta.order_id || session?.id || "—");
              const tracked = statusMap[orderId] || {};
              return {
                orderId,
                sessionId: String(session?.id || ""),
                paymentStatus: normalizePaymentStatus(session?.status),
                amount: Number(session?.amount ?? session?.net_amount ?? 0),
                currency: session?.currency || "XOF",
                customerName: session?.customer_name || "Client YODO",
                customerMatricule: meta.customer_matricule || "",
                customerPhone: session?.customer_phone || "",
                customerEmail: session?.customer_email || "",
                operator: meta.preferred_operator || "",
                deliveryZone: meta.delivery_zone || "",
                deliveryAddress: meta.delivery_address || "",
                promoCode: meta.promo_code || "",
                summary: meta.summary || session?.description || "",
                createdAt: session?.created_at || null,
                fulfillment: tracked.fulfillment || "nouveau",
                note: tracked.note || ""
              };
            });
          } else {
            saspayNotice = `SasPay a répondu avec le statut ${response.status}. Vérifiez votre clé SASPAY_SECRET_KEY.`;
          }
        } catch {
          saspayNotice = "Impossible de joindre l'API SasPay pour le moment.";
        }
      } else {
        saspayNotice = "Clé SASPAY_SECRET_KEY non configurée côté serveur.";
      }

      return res.status(200).json({
        orders,
        saspayConnected,
        saspayNotice,
        storageMode: adminConfig.storageMode
      });
    }

    if (req.method !== "PATCH") {
      res.setHeader("Allow", "GET, PATCH");
      return res.status(405).json({ error: "Méthode non autorisée." });
    }

    const body = await readJsonBody(req, MAX_JSON_BYTES);
    const orderId = String(body?.orderId || "").trim();
    const fulfillment = String(body?.fulfillment || "").trim().toLowerCase();
    const note = sanitizePlainText(body?.note, 180);

    if (!SAFE_ORDER_KEY.test(orderId) || !ALLOWED_FULFILLMENT.has(fulfillment)) {
      return res.status(400).json({ error: "Référence commande ou statut de suivi invalide." });
    }

    const statusFile = await readRepoFile(adminConfig, "data/orders-status.json");
    const statusMap = statusFile.exists ? JSON.parse(statusFile.content || "{}") : {};
    statusMap[orderId] = {
      fulfillment,
      note,
      updatedAt: new Date().toISOString()
    };

    const writeRes = await writeRepoFile(
      adminConfig,
      "data/orders-status.json",
      `${JSON.stringify(statusMap, null, 2)}\n`,
      `admin: order ${orderId} -> ${fulfillment}`
    );

    return res.status(200).json({ ok: true, orderId, fulfillment, note, ...writeRes });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({
      error: error?.message || "Erreur lors de la gestion des commandes."
    });
  }
}
