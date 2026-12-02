const form = document.querySelector("#track-order-form");
const orderInput = document.querySelector("#track-order-id");
const phoneInput = document.querySelector("#track-phone");
const submitBtn = document.querySelector("#track-submit-btn");
const feedbackEl = document.querySelector("#track-feedback");

const resultCard = document.querySelector("#track-result-card");
const resIdEl = document.querySelector("#track-res-id");
const payBadgeEl = document.querySelector("#track-pay-badge");
const timelineSteps = document.querySelectorAll("#track-timeline li");
const resSummaryEl = document.querySelector("#track-res-summary");
const resAmountEl = document.querySelector("#track-res-amount");
const resZoneEl = document.querySelector("#track-res-zone");
const resUpdatedEl = document.querySelector("#track-res-updated");
const waHelpLink = document.querySelector("#track-wa-help");

const currency = new Intl.NumberFormat("fr-CI", {
  style: "currency",
  currency: "XOF",
  maximumFractionDigits: 0
});

let whatsappNumber = "2250708924626";

async function loadSupportNumber() {
  try {
    const res = await fetch(new URL("../data/store-config.json", import.meta.url), { cache: "no-cache" });
    if (!res.ok) return;
    const cfg = await res.json();
    if (cfg?.whatsappPrimary) {
      whatsappNumber = String(cfg.whatsappPrimary).replace(/\D/g, "");
    }
  } catch {
    // Keep default number
  }
}

function fulfillmentToStepIndex(fulfillment) {
  switch (fulfillment) {
    case "preparation": return 1;
    case "pret_retrait": return 2;
    case "expedie": return 2;
    case "livre": return 3;
    case "annule": return -1;
    default: return 0;
  }
}

function formatFrenchDate(isoString) {
  if (!isoString) return "—";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-CI", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(d);
}

function renderOrder(data) {
  resultCard.hidden = false;
  resIdEl.textContent = data.orderId;
  resSummaryEl.textContent = data.summary || "Articles YODO";
  resAmountEl.textContent = Number.isFinite(Number(data.amount)) ? currency.format(Number(data.amount)) : "—";
  resZoneEl.textContent = data.deliveryZone || "Livraison YODO";
  resUpdatedEl.textContent = formatFrenchDate(data.updatedAt || data.createdAt);

  if (data.paymentStatus === "PAID") {
    payBadgeEl.textContent = data.fulfillment === "annule" ? "Commande annulée" : "Paiement confirmé";
    payBadgeEl.dataset.state = data.fulfillment === "annule" ? "failed" : "success";
  } else if (data.paymentStatus === "PENDING") {
    payBadgeEl.textContent = "Paiement en attente";
    payBadgeEl.dataset.state = "pending";
  } else {
    payBadgeEl.textContent = "Paiement non abouti";
    payBadgeEl.dataset.state = "failed";
  }

  const activeIdx = data.paymentStatus === "PAID" ? fulfillmentToStepIndex(data.fulfillment) : -1;
  timelineSteps.forEach((li) => {
    const idx = Number(li.dataset.step);
    li.classList.toggle("is-done", activeIdx >= 0 && idx < activeIdx);
    li.classList.toggle("is-current", activeIdx >= 0 && idx === activeIdx);
  });

  const waMsg = `Bonjour YODO, j'ai une question concernant le suivi de ma commande ${data.orderId}.`;
  waHelpLink.href = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(waMsg)}`;
}

orderInput?.addEventListener("input", () => {
  orderInput.value = orderInput.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
});

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  feedbackEl.textContent = "";
  resultCard.hidden = true;

  const orderId = String(orderInput.value || "").trim().toUpperCase();
  const phone = String(phoneInput.value || "").replace(/\D/g, "");

  if (!/^YODO-\d{8}-[0-9A-F]{6}$/.test(orderId)) {
    feedbackEl.textContent = "Référence invalide. Exemple attendu : YODO-20261202-A1B2C3.";
    orderInput.focus();
    return;
  }
  if (phone.length < 4) {
    feedbackEl.textContent = "Indiquez votre numéro de téléphone (ou au moins les 4 derniers chiffres).";
    phoneInput.focus();
    return;
  }

  submitBtn.disabled = true;
  try {
    const query = new URLSearchParams({ order_id: orderId, phone });
    const response = await fetch(`/api/track-order?${query.toString()}`, {
      method: "GET",
      headers: {
        "Accept": "application/json",
        "X-Requested-With": "YodoTrack"
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error || "Impossible de trouver cette commande.");
    }
    renderOrder(data);
  } catch (error) {
    feedbackEl.textContent = error?.message || "Erreur lors de la recherche de commande.";
  } finally {
    submitBtn.disabled = false;
  }
});

// Pre-fill order ID if linked from confirmation page (?order=YODO-...)
const urlOrder = new URLSearchParams(window.location.search).get("order");
if (urlOrder && orderInput) {
  orderInput.value = urlOrder.trim().toUpperCase();
}

loadSupportNumber();
