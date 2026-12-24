import { PRODUCTS } from "./products.js";
import { addCartLine, readCart, writeCart } from "./cart-store.js";

const itemsContainer = document.querySelector("#cart-page-items");
const emptyState = document.querySelector("#cart-page-empty");
const layoutEl = document.querySelector("#cart-page-layout");
const summary = document.querySelector("#cart-page-summary");
const status = document.querySelector("#cart-page-status");
const orderLink = document.querySelector("#whatsapp-order");
const orderLink2 = document.querySelector("#whatsapp-order-2");
const checkoutForm = document.querySelector("#saspay-checkout-form");
const checkoutAuthGate = document.querySelector("#checkout-auth-gate");
const checkoutMemberPill = document.querySelector("#checkout-member-pill");
const checkoutMemberLabel = document.querySelector("#checkout-member-label");
const checkoutBtn = document.querySelector("#saspay-checkout-btn");
const checkoutBtnLabel = document.querySelector("#saspay-btn-label");
const paymentFeedback = document.querySelector("#payment-feedback");

const shippingProgressCard = document.querySelector("#shipping-progress-card");
const shippingProgressText = document.querySelector("#shipping-progress-text");
const shippingProgressBar = document.querySelector("#shipping-progress-bar");
const shippingProgressFill = document.querySelector("#shipping-progress-fill");

const subtotalEl = document.querySelector("#cart-page-subtotal");
const discountRowEl = document.querySelector("#summary-discount-row");
const promoBadgeEl = document.querySelector("#summary-promo-badge");
const discountEl = document.querySelector("#cart-page-discount");
const deliveryLabelEl = document.querySelector("#summary-delivery-label");
const deliveryEl = document.querySelector("#cart-page-delivery");
const feeRowEl = document.querySelector("#summary-fee-row");
const feeLabelEl = document.querySelector("#summary-fee-label");
const feeEl = document.querySelector("#cart-page-fee");
const totalEl = document.querySelector("#cart-page-total");
const zonePriceAbidjanEl = document.querySelector("#zone-price-abidjan");
const addressWrapEl = document.querySelector("#delivery-address-wrap");
const addressInputEl = document.querySelector("#checkout-address");
const phoneInputEl = document.querySelector("#checkout-phone");

const promoInputEl = document.querySelector("#promo-code-input");
const promoApplyBtn = document.querySelector("#promo-apply-btn");
const promoFeedbackEl = document.querySelector("#promo-feedback");

const crossSellSection = document.querySelector("#cart-cross-sell");
const crossSellGrid = document.querySelector("#cart-cross-sell-grid");

const PENDING_PAYMENT_KEY = "yodo.pendingPayment.v1";
let FREE_SHIPPING_THRESHOLD = 25000;
let PAYMENT_FEE_PERCENT = 3.4;
let PAYMENT_FEE_FIXED = 100;
let DJAMO_FEE_PERCENT = 3.0;

let DELIVERY_ZONES = {
  abidjan: { label: "Livraison (Abidjan 24h)", fee: 1500, freeAbove: FREE_SHIPPING_THRESHOLD },
  interieur: { label: "Livraison (Intérieur 48-72h)", fee: 3000, freeAbove: null },
  retrait: { label: "Retrait boutique Abidjan", fee: 0, freeAbove: 0 }
};

let PROMO_CODES = {
  YODO10: { percent: 10, label: "-10%" },
  BIENVENUE: { percent: 10, label: "-10%" }
};

const OPERATOR_LABELS = {
  wave: "Wave",
  orange_money: "Orange Money",
  mtn_momo: "MTN MoMo",
  moov_money: "Moov Money",
  djamo: "Djamo",
  card: "Carte bancaire"
};

const currency = new Intl.NumberFormat("fr-CI", {
  style: "currency",
  currency: "XOF",
  maximumFractionDigits: 0
});

const cart = readCart(PRODUCTS);
let whatsappNumberPrimary = "2250708924626";
let whatsappNumberSecondary = "2250504802922";

async function loadLiveStoreConfig() {
  try {
    const res = await fetch(new URL("../data/store-config.json", import.meta.url), { cache: "no-cache" });
    if (!res.ok) return;
    const cfg = await res.json();
    if (Number.isFinite(Number(cfg?.freeShippingThreshold))) {
      FREE_SHIPPING_THRESHOLD = Number(cfg.freeShippingThreshold);
    }
    if (Number.isFinite(Number(cfg?.paymentFeePercent))) {
      PAYMENT_FEE_PERCENT = Math.max(0, Math.min(15, Number(cfg.paymentFeePercent)));
    }
    if (Number.isFinite(Number(cfg?.paymentFeeFixed))) {
      PAYMENT_FEE_FIXED = Math.max(0, Math.min(5000, Math.round(Number(cfg.paymentFeeFixed))));
    }
    if (Number.isFinite(Number(cfg?.djamoFeePercent))) {
      DJAMO_FEE_PERCENT = Math.max(0, Math.min(15, Number(cfg.djamoFeePercent)));
    }
    if (cfg?.deliveryZones) {
      const z = cfg.deliveryZones;
      DELIVERY_ZONES = {
        abidjan: {
          label: z.abidjan?.label || "Livraison (Abidjan 24h)",
          fee: Number(z.abidjan?.fee ?? 1500),
          freeAbove: z.abidjan?.freeEligible !== false ? FREE_SHIPPING_THRESHOLD : null
        },
        interieur: {
          label: z.interieur?.label || "Livraison (Intérieur 48-72h)",
          fee: Number(z.interieur?.fee ?? 3000),
          freeAbove: z.interieur?.freeEligible ? FREE_SHIPPING_THRESHOLD : null
        },
        retrait: {
          label: z.retrait?.label || "Retrait boutique Abidjan",
          fee: 0,
          freeAbove: 0
        }
      };
    }
    if (Array.isArray(cfg?.promoCodes)) {
      const nextPromos = {};
      for (const p of cfg.promoCodes) {
        if (p?.active === false) continue;
        const code = String(p?.code || "").trim().toUpperCase();
        const percent = Math.round(Number(p?.percent));
        if (code && percent >= 1 && percent <= 80) {
          nextPromos[code] = { percent, label: `-${percent}%` };
        }
      }
      PROMO_CODES = nextPromos;
    }
    if (cfg?.whatsappPrimary) whatsappNumberPrimary = String(cfg.whatsappPrimary).replace(/\D/g, "");
    if (cfg?.whatsappSecondary) whatsappNumberSecondary = String(cfg.whatsappSecondary).replace(/\D/g, "");
    render();
  } catch {
    // Keep defaults if config file unavailable
  }
}

let activePromoCode = "";
let activeDeliveryZone = "abidjan";
let activeOperator = "wave";
let currentCustomer = null;
let currentIdempotencyKey = generateClientIdempotencyKey();

async function loadCustomerAuthForCheckout() {
  try {
    const res = await fetch("/api/customer-auth", {
      method: "GET",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.authenticated && data.customer) {
      currentCustomer = data.customer;
      if (checkoutAuthGate) checkoutAuthGate.hidden = true;
      if (checkoutForm) checkoutForm.hidden = false;
      if (checkoutMemberPill) checkoutMemberPill.hidden = false;
      if (checkoutMemberLabel) {
        checkoutMemberLabel.textContent = `${data.customer.name} · ${data.customer.matricule}`;
      }
      const nameEl = document.querySelector("#checkout-name");
      const emailEl = document.querySelector("#checkout-email");
      if (nameEl && !nameEl.value) nameEl.value = data.customer.name || "";
      if (emailEl && !emailEl.value) emailEl.value = data.customer.email || "";
      if (phoneInputEl && !phoneInputEl.value && data.customer.phone) {
        phoneInputEl.value = formatLocalPhone(data.customer.phone);
      }
      if (addressInputEl && !addressInputEl.value && data.customer.address) {
        addressInputEl.value = data.customer.address;
      }
    } else {
      currentCustomer = null;
      if (checkoutAuthGate) checkoutAuthGate.hidden = false;
      if (checkoutForm) checkoutForm.hidden = true;
      if (checkoutMemberPill) checkoutMemberPill.hidden = true;
    }
  } catch {
    // Keep form fallback if API unreachable in static preview
  }
}

function generateClientIdempotencyKey() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function isTrustedSasPayUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "saspay.me" || host.endsWith(".saspay.me");
  } catch {
    return false;
  }
}

function lineKey(line) {
  return JSON.stringify([line.productId, line.size, line.color]);
}

function computeTotals() {
  const lines = [...cart.values()];
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + PRODUCTS[line.productId].price * line.quantity, 0);
  const promo = PROMO_CODES[activePromoCode] || null;
  const discount = promo ? Math.round((subtotal * promo.percent) / 100) : 0;
  const discountedSubtotal = Math.max(0, subtotal - discount);
  const zone = DELIVERY_ZONES[activeDeliveryZone] || DELIVERY_ZONES.abidjan;
  const deliveryFee =
    zone.freeAbove !== null && discountedSubtotal >= zone.freeAbove
      ? 0
      : zone.fee;
  const baseTotal = discountedSubtotal + deliveryFee;
  const activeFeePercent = activeOperator === "djamo" ? DJAMO_FEE_PERCENT : PAYMENT_FEE_PERCENT;
  const feeRate = activeFeePercent / 100;
  const paymentFee =
    lines.length > 0 && ((feeRate > 0 && feeRate < 1) || PAYMENT_FEE_FIXED > 0)
      ? Math.ceil((baseTotal + PAYMENT_FEE_FIXED) / (1 - feeRate)) - baseTotal
      : 0;
  const grandTotal = baseTotal + paymentFee;

  return { lines, count, subtotal, promo, discount, discountedSubtotal, zone, deliveryFee, paymentFee, activeFeePercent, grandTotal };
}

function createCartLine(line) {
  const product = PRODUCTS[line.productId];
  const article = document.createElement("article");
  article.className = "cart-page-line";
  article.dataset.lineKey = lineKey(line);

  const visual = document.createElement("div");
  visual.className = "cart-page-thumb";
  visual.style.backgroundColor = product.color;
  const art = document.createElement("img");
  art.src = `../assets/images/${product.image}`;
  art.alt = product.name;
  visual.append(art);

  const details = document.createElement("div");
  details.className = "cart-page-line-details";
  const name = document.createElement("h2");
  const nameLink = document.createElement("a");
  nameLink.href = `produit.html?id=${encodeURIComponent(product.id)}`;
  nameLink.textContent = product.name;
  name.append(nameLink);

  const variant = document.createElement("p");
  variant.textContent = `Taille : ${line.size} · Couleur : ${line.color}`;
  const unitPrice = document.createElement("p");
  unitPrice.textContent = `${currency.format(product.price)} / unité`;

  const controls = document.createElement("div");
  controls.className = "quantity-control";

  const decrement = document.createElement("button");
  decrement.type = "button";
  decrement.dataset.action = "decrement";
  decrement.setAttribute("aria-label", `Diminuer la quantité de ${product.name}`);
  decrement.textContent = "−";
  const quantity = document.createElement("span");
  quantity.textContent = String(line.quantity);
  quantity.setAttribute("aria-label", `Quantité : ${line.quantity}`);
  const increment = document.createElement("button");
  increment.type = "button";
  increment.dataset.action = "increment";
  increment.setAttribute("aria-label", `Augmenter la quantité de ${product.name}`);
  increment.textContent = "+";
  controls.append(decrement, quantity, increment);
  details.append(name, variant, unitPrice, controls);

  const side = document.createElement("div");
  side.className = "cart-page-line-side";
  const subtotal = document.createElement("strong");
  subtotal.textContent = currency.format(product.price * line.quantity);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-item";
  remove.dataset.action = "remove";
  remove.textContent = "Supprimer";
  side.append(subtotal, remove);
  article.append(visual, details, side);
  return article;
}

function renderCrossSell(lines) {
  if (!crossSellSection || !crossSellGrid) return;
  if (lines.length === 0) {
    crossSellSection.hidden = true;
    return;
  }

  const inCartIds = new Set(lines.map((line) => line.productId));
  const recommendations = Object.values(PRODUCTS)
    .filter((product) => !inCartIds.has(product.id))
    .slice(0, 3);

  if (recommendations.length === 0) {
    crossSellSection.hidden = true;
    return;
  }

  crossSellSection.hidden = false;
  crossSellGrid.replaceChildren(
    ...recommendations.map((product) => {
      const card = document.createElement("article");
      card.className = "cross-sell-card";

      const thumb = document.createElement("a");
      thumb.className = "cross-sell-thumb";
      thumb.href = `produit.html?id=${encodeURIComponent(product.id)}`;
      const img = document.createElement("img");
      img.src = `../assets/images/${product.image}`;
      img.alt = product.name;
      img.loading = "lazy";
      thumb.append(img);

      const info = document.createElement("div");
      info.className = "cross-sell-info";
      const title = document.createElement("h3");
      title.textContent = product.name;
      const price = document.createElement("p");
      price.textContent = currency.format(product.price);
      info.append(title, price);

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "cross-sell-add-btn";
      addBtn.dataset.quickAdd = product.id;
      addBtn.textContent = "+ Ajouter";

      card.append(thumb, info, addBtn);
      return card;
    })
  );
}

function updateShippingProgress(discountedSubtotal, hasItems) {
  if (!shippingProgressCard) return;
  shippingProgressCard.hidden = !hasItems;
  if (!hasItems) return;

  const remaining = Math.max(0, FREE_SHIPPING_THRESHOLD - discountedSubtotal);
  const percent = Math.min(100, Math.round((discountedSubtotal / FREE_SHIPPING_THRESHOLD) * 100));

  shippingProgressCard.classList.toggle("is-unlocked", remaining === 0);
  if (shippingProgressFill) shippingProgressFill.style.width = `${percent}%`;
  if (shippingProgressBar) shippingProgressBar.setAttribute("aria-valuenow", String(percent));

  if (shippingProgressText) {
    if (remaining === 0) {
      const strong = document.createElement("strong");
      strong.textContent = "Livraison offerte débloquée !";
      shippingProgressText.replaceChildren(
        strong,
        document.createTextNode(" Votre commande est livrée gratuitement à Abidjan.")
      );
    } else {
      const strong = document.createElement("strong");
      strong.textContent = currency.format(remaining);
      shippingProgressText.replaceChildren(
        document.createTextNode("Plus que "),
        strong,
        document.createTextNode(" pour débloquer la livraison offerte à Abidjan.")
      );
    }
  }
}

function buildWhatsAppUrl(phoneNumber, totals) {
  const itemLines = totals.lines.map((line) => {
    const product = PRODUCTS[line.productId];
    return `• ${product.name} (${line.size}, ${line.color}) × ${line.quantity} - ${currency.format(product.price * line.quantity)}`;
  });

  const address = addressInputEl?.value?.trim();
  const message = [
    "Bonjour YODO, je souhaite commander :",
    "",
    ...itemLines,
    "",
    `Sous-total : ${currency.format(totals.subtotal)}`,
    ...(totals.discount > 0 ? [`Remise (${activePromoCode}) : − ${currency.format(totals.discount)}`] : []),
    `${totals.zone.label} : ${totals.deliveryFee === 0 ? "Offerte" : currency.format(totals.deliveryFee)}`,
    `Total à payer : ${currency.format(totals.grandTotal)}`,
    ...(address ? [`Adresse : ${address}`] : []),
    "",
    "Pouvez-vous me confirmer la disponibilité et la livraison ?"
  ].join("\n");

  return `https://wa.me/${phoneNumber}?text=${encodeURIComponent(message)}`;
}

function render() {
  const totals = computeTotals();
  const hasItems = totals.lines.length > 0;

  document.querySelector("#cart-page-count").textContent = `(${totals.count})`;
  if (subtotalEl) subtotalEl.textContent = currency.format(totals.subtotal);

  if (discountRowEl) {
    discountRowEl.hidden = totals.discount <= 0;
    if (totals.discount > 0) {
      if (promoBadgeEl) promoBadgeEl.textContent = `(${activePromoCode})`;
      if (discountEl) discountEl.textContent = `− ${currency.format(totals.discount)}`;
    }
  }

  if (zonePriceAbidjanEl) {
    const abidjanFree = totals.discountedSubtotal >= FREE_SHIPPING_THRESHOLD;
    zonePriceAbidjanEl.textContent = abidjanFree ? "Offerte" : "1 500 F";
    zonePriceAbidjanEl.classList.toggle("is-free", abidjanFree);
  }

  if (deliveryLabelEl) deliveryLabelEl.textContent = totals.zone.label;
  if (deliveryEl) {
    deliveryEl.textContent = totals.deliveryFee === 0 ? "Offerte" : currency.format(totals.deliveryFee);
    deliveryEl.classList.toggle("is-free", totals.deliveryFee === 0);
  }
  if (feeRowEl) {
    feeRowEl.hidden = totals.paymentFee <= 0;
    const pctText = String(totals.activeFeePercent).replace(".", ",");
    if (feeLabelEl) {
      feeLabelEl.textContent =
        PAYMENT_FEE_FIXED > 0
          ? `Frais SasPay ajoutés (${pctText} % + ${PAYMENT_FEE_FIXED} F)`
          : `Frais SasPay ajoutés (${pctText} %)`;
    }
    if (feeEl) feeEl.textContent = `≈ ${currency.format(totals.paymentFee)}`;
  }

  if (totalEl) totalEl.textContent = currency.format(totals.grandTotal);

  if (addressWrapEl) {
    const isPickup = activeDeliveryZone === "retrait";
    addressWrapEl.hidden = isPickup;
    if (addressInputEl) addressInputEl.required = !isPickup;
  }

  itemsContainer.replaceChildren(...totals.lines.map(createCartLine));
  updateShippingProgress(totals.discountedSubtotal, hasItems);
  renderCrossSell(totals.lines);

  emptyState.hidden = hasItems;
  if (layoutEl) layoutEl.hidden = !hasItems;
  summary.hidden = !hasItems;
  orderLink.hidden = !hasItems;
  if (orderLink2) orderLink2.hidden = !hasItems;

  if (hasItems) {
    orderLink.href = buildWhatsAppUrl(whatsappNumberPrimary, totals);
    if (orderLink2) orderLink2.href = buildWhatsAppUrl(whatsappNumberSecondary, totals);
    if (checkoutBtnLabel && !checkoutBtn?.disabled) {
      checkoutBtnLabel.textContent = `Payer ${currency.format(totals.grandTotal)}`;
    }
  }

  window.dispatchEvent(new Event("yodo:cart-updated"));
}

function setPaymentFeedback(message, isError = true) {
  if (!paymentFeedback) return;
  paymentFeedback.textContent = message;
  paymentFeedback.classList.toggle("is-info", !isError);
}

function showCancelledNoticeIfNeeded() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("payment") === "cancelled") {
    setPaymentFeedback("Le paiement Mobile Money a été annulé. Votre panier est toujours intact.", false);
  }
}

function formatLocalPhone(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^225/, "").slice(0, 10);
  return digits.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
}

phoneInputEl?.addEventListener("input", () => {
  phoneInputEl.value = formatLocalPhone(phoneInputEl.value);
});

checkoutForm?.addEventListener("change", (event) => {
  currentIdempotencyKey = generateClientIdempotencyKey();
  if (event.target?.name === "deliveryZone") {
    activeDeliveryZone = event.target.value;
    render();
  } else if (event.target?.name === "operator") {
    activeOperator = event.target.value;
    render();
  }
});

addressInputEl?.addEventListener("input", () => {
  const totals = computeTotals();
  if (totals.lines.length > 0) {
    orderLink.href = buildWhatsAppUrl(whatsappNumberPrimary, totals);
    if (orderLink2) orderLink2.href = buildWhatsAppUrl(whatsappNumberSecondary, totals);
  }
});

promoApplyBtn?.addEventListener("click", () => {
  const code = String(promoInputEl?.value || "").trim().toUpperCase();
  if (!code) {
    activePromoCode = "";
    if (promoFeedbackEl) {
      promoFeedbackEl.textContent = "";
      promoFeedbackEl.classList.remove("is-success", "is-error");
    }
    render();
    return;
  }

  if (PROMO_CODES[code]) {
    activePromoCode = code;
    if (promoFeedbackEl) {
      promoFeedbackEl.textContent = `Code ${code} appliqué (${PROMO_CODES[code].label} sur vos articles).`;
      promoFeedbackEl.classList.add("is-success");
      promoFeedbackEl.classList.remove("is-error");
    }
    render();
  } else {
    activePromoCode = "";
    if (promoFeedbackEl) {
      promoFeedbackEl.textContent = "Code promo invalide. Essayez YODO10.";
      promoFeedbackEl.classList.add("is-error");
      promoFeedbackEl.classList.remove("is-success");
    }
    render();
  }
});

promoInputEl?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    promoApplyBtn?.click();
  }
});

crossSellGrid?.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-quick-add]");
  if (!btn) return;
  const product = PRODUCTS[btn.dataset.quickAdd];
  if (!product) return;

  const defaultSize = product.sizes.includes("M") ? "M" : product.sizes[0];
  const defaultColor = product.colors[0].name;
  addCartLine(cart, product, defaultSize, defaultColor);
  if (writeCart(cart)) {
    status.textContent = `${product.name} (taille ${defaultSize}) ajouté au panier.`;
    render();
  }
});

if (checkoutForm) {
  checkoutForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const totals = computeTotals();
    if (totals.lines.length === 0) {
      setPaymentFeedback("Votre panier est vide.");
      return;
    }

    const formData = new FormData(checkoutForm);
    const customerName = String(formData.get("customerName") || "").trim();
    const customerPhone = String(formData.get("customerPhone") || "").trim();
    const customerEmail = String(formData.get("customerEmail") || "").trim();
    const operator = String(formData.get("operator") || "wave");
    const deliveryZone = String(formData.get("deliveryZone") || "abidjan");
    const deliveryAddress = String(formData.get("deliveryAddress") || "").trim();

    if (deliveryZone !== "retrait" && deliveryAddress.length < 3) {
      setPaymentFeedback("Veuillez préciser votre commune ou adresse de livraison.");
      addressInputEl?.focus();
      return;
    }
    if (customerName.length < 2) {
      setPaymentFeedback("Veuillez indiquer votre nom complet.");
      document.querySelector("#checkout-name")?.focus();
      return;
    }
    const digits = customerPhone.replace(/\D/g, "");
    if (digits.length < 8) {
      setPaymentFeedback("Veuillez saisir un numéro Mobile Money valide (ex : 07 08 92 46 26).");
      phoneInputEl?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      setPaymentFeedback("Veuillez saisir une adresse e-mail valide pour recevoir votre reçu.");
      document.querySelector("#checkout-email")?.focus();
      return;
    }

    setPaymentFeedback("", false);
    if (checkoutBtn) checkoutBtn.disabled = true;
    if (checkoutBtnLabel) {
      checkoutBtnLabel.textContent = `Redirection SasPay (${OPERATOR_LABELS[operator] || "Mobile Money"})…`;
    }

    try {
      const response = await fetch("/api/create-checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "YodoCheckout"
        },
        body: JSON.stringify({
          idempotencyKey: currentIdempotencyKey,
          items: totals.lines,
          customerName,
          customerEmail,
          customerPhone,
          operator,
          deliveryZone,
          deliveryAddress,
          promoCode: activePromoCode
        })
      });

      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        throw new Error(
          "Le serveur de paiement (/api/create-checkout) n'est pas actif sur cet environnement. Lancez « npm start » ou déployez sur Vercel."
        );
      }

      const data = await response.json();
      if (response.status === 401 && data?.authRequired) {
        window.location.assign("compte.html?next=panier&mode=login");
        return;
      }
      if (!response.ok || !data?.checkoutUrl) {
        throw new Error(data?.error || "Impossible de démarrer le paiement SasPay.");
      }

      if (!isTrustedSasPayUrl(data.checkoutUrl)) {
        throw new Error("URL de redirection de paiement non reconnue. Opération bloquée par sécurité.");
      }

      try {
        sessionStorage.setItem(
          PENDING_PAYMENT_KEY,
          JSON.stringify({
            orderId: data.orderId,
            sessionId: data.sessionId,
            proof: data.proof || "",
            amount: data.amount,
            currency: data.currency || "XOF",
            operator: OPERATOR_LABELS[operator] || operator,
            deliveryZone: totals.zone.label,
            deliveryAddress,
            customerName,
            customerPhone,
            items: totals.lines.map((line) => ({
              name: PRODUCTS[line.productId].name,
              size: line.size,
              color: line.color,
              quantity: line.quantity,
              subtotal: PRODUCTS[line.productId].price * line.quantity
            }))
          })
        );
      } catch {
        // Ignore storage errors
      }

      window.location.assign(data.checkoutUrl);
    } catch (error) {
      setPaymentFeedback(
        error?.message || "Erreur lors de l'initialisation du paiement. Vous pouvez réessayer ou commander sur WhatsApp."
      );
      if (checkoutBtn) checkoutBtn.disabled = false;
      if (checkoutBtnLabel) checkoutBtnLabel.textContent = `Payer ${currency.format(totals.grandTotal)}`;
    }
  });
}

itemsContainer.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const article = button.closest("[data-line-key]");
  const line = cart.get(article.dataset.lineKey);
  if (!line) return;

  const previous = new Map([...cart].map(([key, value]) => [key, { ...value }]));
  if (button.dataset.action === "remove") {
    cart.delete(article.dataset.lineKey);
  } else if (button.dataset.action === "increment") {
    line.quantity += 1;
  } else if (button.dataset.action === "decrement" && line.quantity > 1) {
    line.quantity -= 1;
  }

  if (!writeCart(cart)) {
    cart.clear();
    previous.forEach((value, key) => cart.set(key, value));
    status.textContent = "Le panier n’a pas pu être sauvegardé. Vos modifications n’ont pas été appliquées.";
    return;
  }
  status.textContent = "";
  render();
});

render();
loadLiveStoreConfig();
loadCustomerAuthForCheckout();
showCancelledNoticeIfNeeded();
