import { writeCart } from "./cart-store.js";

const PENDING_PAYMENT_KEY = "yodo.pendingPayment.v1";
const WHATSAPP_PRIMARY = "2250708924626";

const badgeEl = document.querySelector("#payment-status-badge");
const titleEl = document.querySelector("#payment-status-title");
const descEl = document.querySelector("#payment-status-desc");
const receiptEl = document.querySelector("#payment-receipt");
const orderEl = document.querySelector("#receipt-order");
const amountEl = document.querySelector("#receipt-amount");
const operatorEl = document.querySelector("#receipt-operator");
const statusEl = document.querySelector("#receipt-status");
const recheckBtn = document.querySelector("#recheck-payment-btn");
const whatsappBtn = document.querySelector("#whatsapp-receipt-btn");
const trackOrderBtn = document.querySelector("#track-order-btn");
const retryCartBtn = document.querySelector("#retry-cart-btn");

const currency = new Intl.NumberFormat("fr-CI", {
  style: "currency",
  currency: "XOF",
  maximumFractionDigits: 0
});

function readPendingPayment() {
  try {
    const raw = sessionStorage.getItem(PENDING_PAYMENT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function buildDeliveryWhatsAppUrl(orderId, pending, amountText) {
  const itemLines = Array.isArray(pending?.items)
    ? pending.items.map((item) => `• ${item.name} (${item.size}, ${item.color}) × ${item.quantity}`)
    : [];
  const message = [
    `Bonjour YODO, je viens de régler ma commande ${orderId} via Mobile Money (SasPay).`,
    "",
    ...(itemLines.length ? [...itemLines, ""] : []),
    `Montant réglé : ${amountText}`,
    ...(pending?.deliveryZone ? [`Mode : ${pending.deliveryZone}`] : []),
    ...(pending?.deliveryAddress ? [`Adresse : ${pending.deliveryAddress}`] : []),
    ...(pending?.customerName ? [`Client : ${pending.customerName}`] : []),
    ...(pending?.customerPhone ? [`Téléphone : ${pending.customerPhone}`] : []),
    "",
    "Je souhaite convenir de la livraison."
  ].join("\n");
  return `https://wa.me/${WHATSAPP_PRIMARY}?text=${encodeURIComponent(message)}`;
}

function renderState({ state, badge, title, desc, orderId, amount, operator, statusLabel, pending }) {
  badgeEl.textContent = badge;
  badgeEl.dataset.state = state;
  titleEl.textContent = title;
  descEl.textContent = desc;

  const formattedAmount = Number.isFinite(Number(amount)) ? currency.format(Number(amount)) : "—";
  if (orderId || amount) {
    receiptEl.hidden = false;
    orderEl.textContent = orderId || "—";
    amountEl.textContent = formattedAmount;
    operatorEl.textContent = operator || "Mobile Money (SasPay)";
    statusEl.textContent = statusLabel || badge;
  }

  recheckBtn.hidden = state !== "pending";
  retryCartBtn.hidden = state === "success";

  if (state === "success") {
    whatsappBtn.hidden = false;
    whatsappBtn.href = buildDeliveryWhatsAppUrl(orderId || "YODO", pending, formattedAmount);
    if (trackOrderBtn && orderId) {
      trackOrderBtn.hidden = false;
      trackOrderBtn.href = `suivi.html?order=${encodeURIComponent(orderId)}`;
    }
  } else {
    whatsappBtn.hidden = true;
    if (trackOrderBtn) trackOrderBtn.hidden = true;
  }
}

async function verifyPayment() {
  const params = new URLSearchParams(window.location.search);
  const pending = readPendingPayment();
  const sessionId = params.get("session_id") || params.get("id") || pending?.sessionId || "";
  const orderId = params.get("order") || pending?.orderId || "";
  const proof = pending?.proof || "";

  recheckBtn.disabled = true;
  try {
    const query = new URLSearchParams();
    if (sessionId) query.set("session_id", sessionId);
    if (orderId) query.set("order_id", orderId);
    if (proof) query.set("proof", proof);

    const response = await fetch(`/api/verify-payment?${query.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      headers: {
        "Accept": "application/json",
        "X-Requested-With": "YodoCheckout"
      }
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 400 || response.status === 403) {
      renderState({
        state: "failed",
        badge: "Session non vérifiée",
        title: "Impossible d'authentifier la transaction",
        desc:
          data?.error ||
          "Aucune session de paiement signée valide n'a été trouvée. Si vous avez été débité, contactez notre équipe WhatsApp avec votre reçu SasPay.",
        orderId,
        amount: pending?.amount,
        operator: pending?.operator,
        statusLabel: "Non vérifié",
        pending
      });
      return;
    }

    if (!response.ok) {
      throw new Error(data?.error || "La vérification du paiement a échoué.");
    }

    const resolvedOrderId = data.orderId || orderId;
    const resolvedAmount = data.amount ?? pending?.amount;

    if (data.status === "SUCCESS") {
      writeCart(new Map());
      try {
        sessionStorage.removeItem(PENDING_PAYMENT_KEY);
      } catch {
        // Ignore storage errors
      }
      window.dispatchEvent(new Event("yodo:cart-updated"));
      renderState({
        state: "success",
        badge: "Paiement confirmé",
        title: "Merci pour votre commande !",
        desc: "Votre paiement Mobile Money a été vérifié cryptographiquement auprès de SasPay. Cliquez ci-dessous pour organiser votre livraison avec notre équipe WhatsApp.",
        orderId: resolvedOrderId,
        amount: resolvedAmount,
        operator: pending?.operator,
        statusLabel: "Payé & Vérifié",
        pending
      });
    } else if (data.status === "FAILED" || data.status === "CANCELLED") {
      renderState({
        state: "failed",
        badge: data.status === "CANCELLED" ? "Paiement annulé" : "Paiement refusé",
        title: "Le paiement n'a pas abouti",
        desc: "Votre panier a été conservé. Vous pouvez retourner au panier pour réessayer avec le même ou un autre opérateur Mobile Money.",
        orderId: resolvedOrderId,
        amount: resolvedAmount,
        operator: pending?.operator,
        statusLabel: data.status === "CANCELLED" ? "Annulé" : "Échoué",
        pending
      });
    } else {
      renderState({
        state: "pending",
        badge: "En attente",
        title: "Confirmation Mobile Money en cours",
        desc: "Validez la demande sur votre téléphone puis cliquez sur « Actualiser le statut » pour vérifier la confirmation.",
        orderId: resolvedOrderId,
        amount: resolvedAmount,
        operator: pending?.operator,
        statusLabel: "En attente",
        pending
      });
    }
  } catch (error) {
    renderState({
      state: "pending",
      badge: "Vérification en attente",
      title: "Impossible de joindre SasPay",
      desc: error?.message || "Réessayez dans quelques instants pour vérifier le statut de votre paiement.",
      orderId,
      amount: pending?.amount,
      operator: pending?.operator,
      statusLabel: "Non vérifié",
      pending
    });
  } finally {
    recheckBtn.disabled = false;
  }
}

recheckBtn?.addEventListener("click", verifyPayment);
verifyPayment();
