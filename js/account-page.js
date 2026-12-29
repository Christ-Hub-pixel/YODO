const authView = document.querySelector("#account-auth-view");
const dashboardView = document.querySelector("#account-dashboard-view");

const tabRegisterBtn = document.querySelector("#tab-btn-register");
const tabLoginBtn = document.querySelector("#tab-btn-login");
const registerForm = document.querySelector("#customer-register-form");
const loginForm = document.querySelector("#customer-login-form");
const regFeedback = document.querySelector("#reg-feedback");
const loginFeedback = document.querySelector("#login-feedback");
const regSubmitBtn = document.querySelector("#reg-submit-btn");
const loginSubmitBtn = document.querySelector("#login-submit-btn");
const regPhoneInput = document.querySelector("#reg-phone");

const memberNameHeading = document.querySelector("#member-name-heading");
const memberMatriculeCode = document.querySelector("#member-matricule-code");
const copyMatriculeBtn = document.querySelector("#copy-matricule-btn");
const logoutBtn = document.querySelector("#customer-logout-btn");

const ordersListEl = document.querySelector("#customer-orders-list");
const refreshOrdersBtn = document.querySelector("#refresh-my-orders-btn");

const profileForm = document.querySelector("#customer-profile-form");
const profFeedback = document.querySelector("#prof-feedback");
const profSaveBtn = document.querySelector("#prof-save-btn");

const currency = new Intl.NumberFormat("fr-CI", {
  style: "currency",
  currency: "XOF",
  maximumFractionDigits: 0
});

const FULFILLMENT_LABELS = {
  nouveau: { label: "Commande reçue", state: "pending" },
  preparation: { label: "En préparation", state: "pending" },
  pret_retrait: { label: "Prête au retrait !", state: "success" },
  expedie: { label: "Expédiée / En route", state: "pending" },
  livre: { label: "Livrée", state: "success" },
  annule: { label: "Annulée", state: "failed" }
};

const params = new URLSearchParams(window.location.search);
const nextTarget = params.get("next");
let activeCustomer = null;

function formatLocalPhone(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^225/, "").slice(0, 10);
  return digits.replace(/(\d{2})(?=\d)/g, "$1 ").trim();
}

regPhoneInput?.addEventListener("input", () => {
  regPhoneInput.value = formatLocalPhone(regPhoneInput.value);
});

function setAuthMode(mode) {
  const isRegister = mode === "register";
  tabRegisterBtn.classList.toggle("is-active", isRegister);
  tabRegisterBtn.setAttribute("aria-selected", String(isRegister));
  tabLoginBtn.classList.toggle("is-active", !isRegister);
  tabLoginBtn.setAttribute("aria-selected", String(!isRegister));
  registerForm.hidden = !isRegister;
  loginForm.hidden = isRegister;
  if (regFeedback) regFeedback.textContent = "";
  if (loginFeedback) loginFeedback.textContent = "";

  const headingEl = document.querySelector("#account-auth-heading");
  const subEl = document.querySelector("#account-auth-sub");
  if (headingEl) headingEl.textContent = isRegister ? "Créer un compte" : "Connexion";
  if (subEl) {
    subEl.textContent = isRegister
      ? "Inscrivez-vous en quelques secondes pour commander."
      : "Accédez à vos commandes et à votre profil.";
  }
}

tabRegisterBtn?.addEventListener("click", () => setAuthMode("register"));
tabLoginBtn?.addEventListener("click", () => setAuthMode("login"));

document.querySelectorAll("[data-switch-mode]").forEach((btn) => {
  btn.addEventListener("click", () => setAuthMode(btn.dataset.switchMode));
});

document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.togglePassword);
    if (!input) return;
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    btn.classList.toggle("is-visible", isPassword);
    btn.setAttribute("aria-label", isPassword ? "Masquer le mot de passe" : "Afficher le mot de passe");
  });
});

function redirectIfRequested() {
  if (nextTarget === "panier") {
    window.location.assign("panier.html");
    return true;
  }
  return false;
}

function renderDashboard(customer) {
  activeCustomer = customer;
  authView.hidden = true;
  dashboardView.hidden = false;

  memberNameHeading.textContent = `Bonjour, ${customer.name}`;
  memberMatriculeCode.textContent = customer.matricule;

  document.querySelector("#prof-name").value = customer.name || "";
  document.querySelector("#prof-email").value = customer.email || "";
  document.querySelector("#prof-phone").value = formatLocalPhone(customer.phone || "");
  document.querySelector("#prof-address").value = customer.address || "";

  loadMyOrders();
}

async function loadMyOrders() {
  const loadingP = document.createElement("p");
  loadingP.className = "account-empty-note";
  loadingP.textContent = "Chargement de vos commandes…";
  ordersListEl.replaceChildren(loadingP);

  try {
    const res = await fetch("/api/customer-orders", {
      method: "GET",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || "Impossible de charger vos commandes.");

    const orders = Array.isArray(data.orders) ? data.orders : [];
    if (orders.length === 0) {
      const empty = document.createElement("p");
      empty.className = "account-empty-note";
      empty.textContent = "Vous n'avez pas encore passé de commande avec ce compte. Découvrez la boutique pour commander !";
      ordersListEl.replaceChildren(empty);
      return;
    }

    ordersListEl.replaceChildren(
      ...orders.map((order) => {
        const card = document.createElement("article");
        card.className = "account-order-card";

        const top = document.createElement("div");
        top.className = "account-order-top";

        const ref = document.createElement("strong");
        ref.textContent = `${order.orderId} · ${currency.format(order.amount)}`;

        const badge = document.createElement("span");
        badge.className = "payment-status-badge";
        if (order.paymentStatus === "PAID") {
          const fInfo = FULFILLMENT_LABELS[order.fulfillment] || FULFILLMENT_LABELS.nouveau;
          badge.textContent = fInfo.label;
          badge.dataset.state = fInfo.state;
        } else if (order.paymentStatus === "PENDING") {
          badge.textContent = "Paiement en attente";
          badge.dataset.state = "pending";
        } else {
          badge.textContent = "Paiement non abouti";
          badge.dataset.state = "failed";
        }

        top.append(ref, badge);

        const summary = document.createElement("p");
        summary.className = "account-order-summary";
        summary.textContent = order.summary;

        const meta = document.createElement("div");
        meta.className = "account-order-meta";
        const zone = document.createElement("span");
        zone.textContent = `${order.deliveryZone}${order.deliveryAddress ? ` — ${order.deliveryAddress}` : ""}`;
        const trackLink = document.createElement("a");
        trackLink.href = `suivi.html?order=${encodeURIComponent(order.orderId)}`;
        trackLink.textContent = "Suivi détaillé →";
        meta.append(zone, trackLink);

        card.append(top, summary, meta);
        return card;
      })
    );
  } catch (err) {
    const errP = document.createElement("p");
    errP.className = "payment-feedback";
    errP.textContent = err?.message || "Erreur lors du chargement des commandes.";
    ordersListEl.replaceChildren(errP);
  }
}

registerForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  regFeedback.textContent = "";
  regSubmitBtn.disabled = true;
  try {
    const res = await fetch("/api/customer-auth", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "YodoCustomer"
      },
      body: JSON.stringify({
        action: "register",
        name: document.querySelector("#reg-name").value.trim(),
        phone: regPhoneInput.value.trim(),
        email: document.querySelector("#reg-email").value.trim(),
        address: document.querySelector("#reg-address").value.trim(),
        password: document.querySelector("#reg-password").value
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || "Inscription impossible.");

    if (!redirectIfRequested()) {
      renderDashboard(data.customer);
    }
  } catch (err) {
    regFeedback.textContent = err.message;
  } finally {
    regSubmitBtn.disabled = false;
  }
});

loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginFeedback.textContent = "";
  loginSubmitBtn.disabled = true;
  try {
    const res = await fetch("/api/customer-auth", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "YodoCustomer"
      },
      body: JSON.stringify({
        action: "login",
        identifier: document.querySelector("#login-identifier").value.trim(),
        password: document.querySelector("#login-password").value
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || "Connexion refusée.");

    if (data?.role === "admin" && data?.redirectTo) {
      window.location.assign(data.redirectTo);
      return;
    }

    if (!redirectIfRequested()) {
      renderDashboard(data.customer);
    }
  } catch (err) {
    loginFeedback.textContent = err.message;
  } finally {
    loginSubmitBtn.disabled = false;
  }
});

profileForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  profFeedback.textContent = "";
  profFeedback.classList.remove("is-info");
  profSaveBtn.disabled = true;
  try {
    const res = await fetch("/api/customer-auth", {
      method: "PATCH",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "YodoCustomer"
      },
      body: JSON.stringify({
        name: document.querySelector("#prof-name").value.trim(),
        phone: document.querySelector("#prof-phone").value.trim(),
        address: document.querySelector("#prof-address").value.trim()
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error || "Mise à jour impossible.");
    activeCustomer = data.customer;
    memberNameHeading.textContent = `Bonjour, ${data.customer.name}`;
    profFeedback.classList.add("is-info");
    profFeedback.textContent = "Profil enregistré !";
  } catch (err) {
    profFeedback.textContent = err.message;
  } finally {
    profSaveBtn.disabled = false;
  }
});

copyMatriculeBtn?.addEventListener("click", async () => {
  if (!activeCustomer?.matricule) return;
  try {
    await navigator.clipboard.writeText(activeCustomer.matricule);
    copyMatriculeBtn.textContent = "Matricule copié ✓";
    setTimeout(() => {
      copyMatriculeBtn.textContent = "Copier le matricule";
    }, 2200);
  } catch {
    copyMatriculeBtn.textContent = activeCustomer.matricule;
  }
});

refreshOrdersBtn?.addEventListener("click", loadMyOrders);

logoutBtn?.addEventListener("click", async () => {
  await fetch("/api/customer-auth", { method: "DELETE", credentials: "same-origin" }).catch(() => {});
  activeCustomer = null;
  dashboardView.hidden = true;
  authView.hidden = false;
  setAuthMode("login");
});

async function bootstrap() {
  if (params.get("mode") === "register") setAuthMode("register");
  else setAuthMode("login");

  try {
    const res = await fetch("/api/customer-auth", {
      method: "GET",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    });
    const data = await res.json().catch(() => ({}));
    if (data?.authenticated && data.customer) {
      if (!redirectIfRequested()) {
        renderDashboard(data.customer);
      }
      return;
    }
  } catch {
    // Show auth screen
  }
  authView.hidden = false;
  dashboardView.hidden = true;
}

bootstrap();
