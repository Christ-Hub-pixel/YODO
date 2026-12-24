const loginScreen = document.querySelector("#admin-login-screen");
const loginForm = document.querySelector("#admin-login-form");
const nameInput = document.querySelector("#admin-name-input");
const passwordInput = document.querySelector("#admin-password-input");
const loginError = document.querySelector("#admin-login-error");
const loginBtn = document.querySelector("#admin-login-btn");

const appShell = document.querySelector("#admin-app");
const storagePill = document.querySelector("#admin-storage-pill");
const logoutBtn = document.querySelector("#admin-logout-btn");
const toastEl = document.querySelector("#admin-toast");

const navButtons = document.querySelectorAll(".admin-nav-btn[data-tab]");
const panels = document.querySelectorAll(".admin-panel[data-panel]");
const navProductsCount = document.querySelector("#nav-products-count");
const navOrdersCount = document.querySelector("#nav-orders-count");

// Products UI
const productSearch = document.querySelector("#admin-product-search");
const productFilterBtns = document.querySelectorAll("#admin-product-filters [data-filter]");
const newProductBtn = document.querySelector("#admin-new-product-btn");
const kpiTotalProducts = document.querySelector("#kpi-total-products");
const kpiInstockProducts = document.querySelector("#kpi-instock-products");
const kpiAvgPrice = document.querySelector("#kpi-avg-price");
const productsListEl = document.querySelector("#admin-products-list");

const productForm = document.querySelector("#admin-product-form");
const editorTitle = document.querySelector("#editor-form-title");
const editorViewLink = document.querySelector("#editor-view-link");
const editorDuplicateBtn = document.querySelector("#editor-duplicate-btn");
const editorDeleteBtn = document.querySelector("#editor-delete-btn");
const editorResetBtn = document.querySelector("#editor-reset-btn");
const editorSaveBtn = document.querySelector("#editor-save-btn");
const colorsEditorEl = document.querySelector("#prod-colors-editor");
const addColorBtn = document.querySelector("#prod-add-color-btn");
const photoInput = document.querySelector("#prod-photo-input");
const photoGallery = document.querySelector("#prod-photo-gallery");
const uploadStatusHint = document.querySelector("#upload-status-hint");

// Orders UI
const refreshOrdersBtn = document.querySelector("#admin-refresh-orders-btn");
const exportOrdersBtn = document.querySelector("#admin-export-orders-btn");
const orderFilterBtns = document.querySelectorAll("#admin-order-filters [data-order-filter]");
const ordersNotice = document.querySelector("#admin-orders-notice");
const ordersListEl = document.querySelector("#admin-orders-list");

// Promos & Settings UI
const promosForm = document.querySelector("#admin-promos-form");
const promoListEl = document.querySelector("#admin-promo-list");
const newPromoCodeInput = document.querySelector("#new-promo-code");
const newPromoPercentInput = document.querySelector("#new-promo-percent");
const addPromoBtn = document.querySelector("#add-promo-btn");
const settingsForm = document.querySelector("#admin-settings-form");
const announcementInput = document.querySelector("#cfg-announcement");
const announcementPreview = document.querySelector("#cfg-announcement-preview");

const currency = new Intl.NumberFormat("fr-CI", {
  style: "currency",
  currency: "XOF",
  maximumFractionDigits: 0
});

let state = {
  products: {},
  config: null,
  orders: [],
  selectedProductId: null,
  productFilter: "all",
  orderFilter: "all",
  draftImages: [],
  draftColors: [{ name: "Blanc", value: "#141416", bg: "#ffffff" }],
  storageMode: "local"
};

let toastTimer = null;
function showToast(message, type = "success") {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.className = `admin-toast is-${type}`;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 4500);
}

async function apiFetch(url, options = {}) {
  const headers = {
    "Accept": "application/json",
    "X-Requested-With": "YodoAdmin",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {})
  };
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error || `Erreur serveur (${response.status}).`);
    err.status = response.status;
    throw err;
  }
  return data;
}

function updateStoragePill(mode, repo) {
  if (!storagePill) return;
  if (mode === "github") {
    storagePill.textContent = `GitHub Auto-Deploy · ${repo || "YODO"}`;
    storagePill.classList.remove("is-warn");
  } else if (mode === "local") {
    storagePill.textContent = "Mode Local · Enregistrement direct";
    storagePill.classList.remove("is-warn");
  } else {
    storagePill.textContent = "Lecture seule (GITHUB_TOKEN requis)";
    storagePill.classList.add("is-warn");
  }
}

function switchTab(tabName) {
  navButtons.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  panels.forEach((panel) => {
    panel.hidden = panel.dataset.panel !== tabName;
  });
  if (tabName === "orders") {
    loadOrders();
  }
}

function renderColorsEditor() {
  if (!colorsEditorEl) return;
  colorsEditorEl.replaceChildren(
    ...state.draftColors.map((col, idx) => {
      const row = document.createElement("div");
      row.className = "admin-color-row";

      const colorInput = document.createElement("input");
      colorInput.type = "color";
      colorInput.value = /^#[0-9a-fA-F]{6}$/.test(col.value || "") ? col.value : "#141416";
      colorInput.setAttribute("aria-label", `Pastille couleur ${idx + 1}`);
      colorInput.addEventListener("input", () => {
        state.draftColors[idx].value = colorInput.value;
      });

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.value = col.name || "";
      nameInput.placeholder = "Ex : Noir / Rouge";
      nameInput.maxLength = 40;
      nameInput.addEventListener("input", () => {
        state.draftColors[idx].name = nameInput.value;
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "admin-link-danger";
      removeBtn.textContent = "Retirer";
      removeBtn.disabled = state.draftColors.length <= 1;
      removeBtn.addEventListener("click", () => {
        if (state.draftColors.length <= 1) return;
        state.draftColors.splice(idx, 1);
        renderColorsEditor();
      });

      row.append(colorInput, nameInput, removeBtn);
      return row;
    })
  );
}

function renderPhotoGallery() {
  photoGallery.replaceChildren(
    ...state.draftImages.map((imgPath, index) => {
      const wrap = document.createElement("div");
      wrap.className = `admin-photo-thumb${index === 0 ? " is-cover" : ""}`;

      const img = document.createElement("img");
      img.src = `../assets/images/${imgPath}`;
      img.alt = `Photo ${index + 1}`;

      const coverBtn = document.createElement("button");
      coverBtn.type = "button";
      coverBtn.className = "admin-photo-cover-btn";
      coverBtn.textContent = index === 0 ? "★ Principale" : "Définir 1re";
      coverBtn.addEventListener("click", () => {
        if (index === 0) return;
        const [chosen] = state.draftImages.splice(index, 1);
        state.draftImages.unshift(chosen);
        renderPhotoGallery();
      });

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "admin-photo-remove";
      removeBtn.setAttribute("aria-label", "Retirer cette photo");
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        state.draftImages.splice(index, 1);
        renderPhotoGallery();
      });

      wrap.append(img, coverBtn, removeBtn);
      return wrap;
    })
  );
}

function populateProductForm(product) {
  if (!product) {
    state.selectedProductId = null;
    editorTitle.textContent = "Nouveau produit";
    editorDeleteBtn.hidden = true;
    editorDuplicateBtn.hidden = true;
    editorViewLink.hidden = true;
    document.querySelector("#prod-id").value = "";
    document.querySelector("#prod-name").value = "";
    document.querySelector("#prod-price").value = "10000";
    document.querySelector("#prod-compare-price").value = "";
    document.querySelector("#prod-category").value = "tshirt";
    document.querySelector("#prod-badge").value = "EXCLUSIF YODO";
    document.querySelector("#prod-instock").value = "true";
    document.querySelector("#prod-detail").value = "Coton épais 280g · Édition YODO";
    document.querySelectorAll("#prod-sizes-group input").forEach((cb) => {
      cb.checked = ["XS", "S", "M", "L", "XL"].includes(cb.value);
    });
    document.querySelector("#prod-aud-homme").checked = true;
    document.querySelector("#prod-aud-femme").checked = true;
    document.querySelector("#prod-streetwear").checked = true;
    state.draftColors = [{ name: "Blanc", value: "#141416", bg: "#ffffff" }];
    state.draftImages = [];
    renderColorsEditor();
    renderPhotoGallery();
    renderProductsList();
    return;
  }

  state.selectedProductId = product.id;
  editorTitle.textContent = `Modifier · ${product.name}`;
  editorDeleteBtn.hidden = false;
  editorDuplicateBtn.hidden = false;
  editorViewLink.hidden = false;
  editorViewLink.href = `produit.html?id=${encodeURIComponent(product.id)}`;

  document.querySelector("#prod-id").value = product.id;
  document.querySelector("#prod-name").value = product.name || "";
  document.querySelector("#prod-price").value = String(product.price || 10000);
  document.querySelector("#prod-compare-price").value = product.compareAtPrice ? String(product.compareAtPrice) : "";
  document.querySelector("#prod-category").value = product.category || "tshirt";
  document.querySelector("#prod-badge").value = product.badge || "";
  document.querySelector("#prod-instock").value = product.inStock === false ? "false" : "true";
  document.querySelector("#prod-detail").value = product.detail || "";

  state.draftColors =
    Array.isArray(product.colors) && product.colors.length > 0
      ? product.colors.map((c) => ({ name: c.name || "Standard", value: c.value || "#141416", bg: c.bg || "#ffffff" }))
      : [{ name: "Blanc", value: "#141416", bg: "#ffffff" }];

  const sizes = new Set(product.sizes || []);
  document.querySelectorAll("#prod-sizes-group input").forEach((cb) => {
    cb.checked = sizes.has(cb.value);
  });

  const audiences = new Set(product.audiences || ["homme", "femme"]);
  document.querySelector("#prod-aud-homme").checked = audiences.has("homme");
  document.querySelector("#prod-aud-femme").checked = audiences.has("femme");
  document.querySelector("#prod-streetwear").checked = product.streetwear !== false;

  state.draftImages =
    Array.isArray(product.images) && product.images.length
      ? [...product.images]
      : product.image
        ? [product.image]
        : [];
  renderColorsEditor();
  renderPhotoGallery();
  renderProductsList();
}

const CATEGORY_LABELS = {
  tshirt: "T-shirt",
  longsleeve: "Manches Longues",
  bonnet: "Bonnet",
  ensemble: "Ensemble",
  claquette: "Claquette",
  casquette: "Casquette"
};

function renderProductsList() {
  const all = Object.values(state.products);
  const query = String(productSearch?.value || "").trim().toLowerCase();

  const filtered = all.filter((p) => {
    if (CATEGORY_LABELS[state.productFilter] && p.category !== state.productFilter) return false;
    if (state.productFilter === "instock" && p.inStock === false) return false;
    if (state.productFilter === "outofstock" && p.inStock !== false) return false;
    if (query && !`${p.name} ${p.detail} ${p.category} ${p.id}`.toLowerCase().includes(query)) return false;
    return true;
  });

  const inStockCount = all.filter((p) => p.inStock !== false).length;
  const avgPrice = all.length ? Math.round(all.reduce((s, p) => s + Number(p.price || 0), 0) / all.length) : 0;
  navProductsCount.textContent = String(all.length);
  kpiTotalProducts.textContent = String(all.length);
  kpiInstockProducts.textContent = String(inStockCount);
  kpiAvgPrice.textContent = currency.format(avgPrice);

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "admin-card-section";
    const p = document.createElement("p");
    p.textContent = "Aucun article ne correspond à ce filtre.";
    empty.append(p);
    productsListEl.replaceChildren(empty);
    return;
  }

  productsListEl.replaceChildren(
    ...filtered.map((product) => {
      const row = document.createElement("article");
      row.className = "admin-product-row";
      if (product.id === state.selectedProductId) row.classList.add("is-selected");
      row.addEventListener("click", () => populateProductForm(product));

      const img = document.createElement("img");
      img.src = `../assets/images/${product.image}`;
      img.alt = product.name;
      img.loading = "lazy";

      const info = document.createElement("div");
      info.className = "admin-product-row-info";
      const h4 = document.createElement("h4");
      h4.textContent = product.name;
      const p = document.createElement("p");
      p.textContent = `${CATEGORY_LABELS[product.category] || "Article"} · ${(product.sizes || []).join(", ")}`;
      info.append(h4, p);

      const meta = document.createElement("div");
      meta.className = "admin-product-row-meta";
      const price = document.createElement("strong");
      price.textContent = currency.format(product.price);
      const stock = document.createElement("span");
      stock.className = `admin-stock-badge${product.inStock === false ? " is-out" : ""}`;
      stock.textContent = product.inStock === false ? "Épuisé" : "En stock";
      meta.append(price, stock);

      row.append(img, info, meta);
      return row;
    })
  );
}

function renderPromosAndSettings() {
  const cfg = state.config;
  if (!cfg) return;

  document.querySelector("#cfg-free-threshold").value = String(cfg.freeShippingThreshold ?? 25000);
  document.querySelector("#cfg-abidjan-fee").value = String(cfg.deliveryZones?.abidjan?.fee ?? 1500);
  document.querySelector("#cfg-interieur-fee").value = String(cfg.deliveryZones?.interieur?.fee ?? 3000);

  announcementInput.value = cfg.announcement || "";
  announcementPreview.textContent = cfg.announcement || "";
  document.querySelector("#cfg-wa-primary").value = cfg.whatsappPrimary || "";
  document.querySelector("#cfg-wa-secondary").value = cfg.whatsappSecondary || "";

  document.querySelector("#cfg-hero-season").value = cfg.hero?.seasonNote || "";
  document.querySelector("#cfg-hero-title1").value = cfg.hero?.titleLine1 || "";
  document.querySelector("#cfg-hero-title2").value = cfg.hero?.titleLine2 || "";
  document.querySelector("#cfg-hero-intro").value = cfg.hero?.intro || "";
  document.querySelector("#cfg-hero-cta").value = cfg.hero?.ctaLabel || "";

  document.querySelector("#cfg-social-ig").value = cfg.socials?.instagram || "";
  document.querySelector("#cfg-social-tt").value = cfg.socials?.tiktok || "";
  document.querySelector("#cfg-social-fb").value = cfg.socials?.facebook || "";

  document.querySelector("#cfg-maint-enabled").checked = Boolean(cfg.maintenance?.enabled);
  document.querySelector("#cfg-maint-message").value = cfg.maintenance?.message || "";

  const promos = Array.isArray(cfg.promoCodes) ? cfg.promoCodes : [];
  promoListEl.replaceChildren(
    ...promos.map((promo, index) => {
      const row = document.createElement("div");
      row.className = "admin-promo-row";

      const left = document.createElement("div");
      const codeEl = document.createElement("strong");
      codeEl.textContent = `${promo.code} (−${promo.percent}%)`;
      left.append(codeEl);

      const actions = document.createElement("div");
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "admin-link-danger";
      removeBtn.textContent = "Retirer";
      removeBtn.addEventListener("click", () => {
        state.config.promoCodes.splice(index, 1);
        renderPromosAndSettings();
      });
      actions.append(removeBtn);

      row.append(left, actions);
      return row;
    })
  );
}

function renderOrdersList() {
  const filtered = state.orders.filter((order) => {
    if (state.orderFilter === "PAID") return order.paymentStatus === "PAID";
    if (state.orderFilter === "PENDING") return order.paymentStatus === "PENDING";
    if (state.orderFilter === "to_deliver") {
      return order.paymentStatus === "PAID" && order.fulfillment !== "livre" && order.fulfillment !== "annule";
    }
    return true;
  });

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "admin-card-section";
    const p = document.createElement("p");
    p.textContent = "Aucune commande pour ce filtre.";
    empty.append(p);
    ordersListEl.replaceChildren(empty);
    return;
  }

  ordersListEl.replaceChildren(
    ...filtered.map((order) => {
      const card = document.createElement("article");
      card.className = "admin-order-card";

      const top = document.createElement("div");
      top.className = "admin-order-top";
      const idEl = document.createElement("span");
      idEl.className = "admin-order-id";
      idEl.textContent = `${order.orderId} · ${currency.format(order.amount)}`;
      const payBadge = document.createElement("span");
      payBadge.className = "admin-pay-badge";
      payBadge.dataset.pay = order.paymentStatus;
      payBadge.textContent =
        order.paymentStatus === "PAID"
          ? "Payé SasPay"
          : order.paymentStatus === "PENDING"
            ? "En attente"
            : "Échoué / Annulé";
      top.append(idEl, payBadge);

      const details = document.createElement("div");
      details.className = "admin-order-details";
      const line1 = document.createElement("div");
      line1.textContent = `Client : ${order.customerName}${order.customerMatricule ? ` (${order.customerMatricule})` : ""}${order.customerPhone ? ` · ${order.customerPhone}` : ""}${order.customerEmail ? ` · ${order.customerEmail}` : ""}`;
      const line2 = document.createElement("div");
      line2.textContent = order.summary || "Articles YODO";
      const line3 = document.createElement("div");
      line3.textContent = `${order.deliveryZone || "Livraison"}${order.deliveryAddress ? ` — ${order.deliveryAddress}` : ""}`;
      details.append(line1, line2, line3);

      const controls = document.createElement("div");
      controls.className = "admin-order-controls";

      const select = document.createElement("select");
      [
        ["nouveau", "Statut : Nouveau"],
        ["preparation", "Statut : En préparation"],
        ["pret_retrait", "Statut : Prête au retrait"],
        ["expedie", "Statut : Expédié"],
        ["livre", "Statut : Livré"],
        ["annule", "Statut : Annulé"]
      ].forEach(([val, label]) => {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        if (order.fulfillment === val) opt.selected = true;
        select.append(opt);
      });

      const noteInput = document.createElement("input");
      noteInput.type = "text";
      noteInput.className = "admin-order-note-input";
      noteInput.value = order.note || "";
      noteInput.placeholder = "Note interne (ex : livreur Moussa 14h)…";
      noteInput.maxLength = 180;

      const saveOrderBtn = document.createElement("button");
      saveOrderBtn.type = "button";
      saveOrderBtn.className = "admin-btn admin-btn-ghost admin-btn-sm";
      saveOrderBtn.textContent = "Enregistrer";
      saveOrderBtn.addEventListener("click", async () => {
        saveOrderBtn.disabled = true;
        try {
          await apiFetch("/api/admin-orders", {
            method: "PATCH",
            body: JSON.stringify({
              orderId: order.orderId,
              fulfillment: select.value,
              note: noteInput.value.trim()
            })
          });
          order.fulfillment = select.value;
          order.note = noteInput.value.trim();
          showToast(`Suivi de ${order.orderId} enregistré.`);
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          saveOrderBtn.disabled = false;
        }
      });

      controls.append(select, noteInput, saveOrderBtn);

      if (order.customerPhone) {
        const waDigits = String(order.customerPhone).replace(/\D/g, "");
        const waBtn = document.createElement("a");
        waBtn.className = "admin-btn admin-btn-outline admin-btn-sm";
        waBtn.target = "_blank";
        waBtn.rel = "noopener noreferrer";
        waBtn.href = `https://wa.me/${waDigits}?text=${encodeURIComponent(`Bonjour ${order.customerName}, merci pour votre commande YODO ${order.orderId} !`)}`;
        waBtn.textContent = "WhatsApp ↗";
        controls.append(waBtn);
      }

      card.append(top, details, controls);
      return card;
    })
  );
}

function exportOrdersToCsv() {
  if (state.orders.length === 0) {
    showToast("Aucune commande à exporter.", "error");
    return;
  }
  const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, "\"\"")}"`;
  const headers = ["Reference", "Statut Paiement", "Montant XOF", "Client", "Telephone", "Email", "Livraison", "Adresse", "Articles", "Suivi", "Note"];
  const rows = state.orders.map((o) =>
    [o.orderId, o.paymentStatus, o.amount, o.customerName, o.customerPhone, o.customerEmail, o.deliveryZone, o.deliveryAddress, o.summary, o.fulfillment, o.note]
      .map(escapeCsv)
      .join(";")
  );
  const csvContent = "\uFEFF" + [headers.join(";"), ...rows].join("\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `commandes-yodo-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Export CSV téléchargé.");
}

async function loadStoreData() {
  const data = await apiFetch("/api/admin-store", { method: "GET" });
  state.products = data.products || {};
  state.config = data.config || {};
  state.storageMode = data.storageMode;
  updateStoragePill(data.storageMode, data.githubRepo);
  renderProductsList();
  renderPromosAndSettings();

  const first = Object.values(state.products)[0];
  if (first && !state.selectedProductId) {
    populateProductForm(first);
  }
}

async function loadOrders() {
  try {
    const data = await apiFetch("/api/admin-orders", { method: "GET" });
    state.orders = data.orders || [];
    navOrdersCount.textContent = String(state.orders.length);

    if (data.saspayNotice) {
      ordersNotice.textContent = data.saspayNotice;
      ordersNotice.hidden = false;
    } else {
      ordersNotice.hidden = true;
    }
    renderOrdersList();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// Event Listeners
navButtons.forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

productFilterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.productFilter = btn.dataset.filter;
    productFilterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    renderProductsList();
  });
});

orderFilterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.orderFilter = btn.dataset.orderFilter;
    orderFilterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
    renderOrdersList();
  });
});

productSearch?.addEventListener("input", renderProductsList);
newProductBtn?.addEventListener("click", () => populateProductForm(null));
editorResetBtn?.addEventListener("click", () => populateProductForm(null));
refreshOrdersBtn?.addEventListener("click", loadOrders);
exportOrdersBtn?.addEventListener("click", exportOrdersToCsv);

addColorBtn?.addEventListener("click", () => {
  if (state.draftColors.length >= 6) {
    showToast("Maximum 6 couleurs par article.", "error");
    return;
  }
  state.draftColors.push({ name: "Nouvelle couleur", value: "#141416", bg: "#ffffff" });
  renderColorsEditor();
});

editorDuplicateBtn?.addEventListener("click", () => {
  const existing = state.products[state.selectedProductId];
  if (!existing) return;
  const copy = { ...existing, id: "", name: `${existing.name} (Copie)` };
  populateProductForm(copy);
  state.selectedProductId = null;
  document.querySelector("#prod-id").value = "";
  editorTitle.textContent = "Dupliquer l'article (nouveau)";
  editorDeleteBtn.hidden = true;
  editorDuplicateBtn.hidden = true;
  editorViewLink.hidden = true;
  showToast("Copie prête ! Modifiez le nom puis cliquez sur « Publier cet article ».");
});

announcementInput?.addEventListener("input", () => {
  announcementPreview.textContent = announcementInput.value;
});

photoInput?.addEventListener("change", async () => {
  const file = photoInput.files?.[0];
  if (!file) return;
  if (file.size > 3 * 1024 * 1024) {
    showToast("Image trop lourde (3 Mo maximum).", "error");
    photoInput.value = "";
    return;
  }

  uploadStatusHint.textContent = "Envoi de la photo en cours…";
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Lecture de l'image impossible."));
      reader.readAsDataURL(file);
    });

    const slugHint = document.querySelector("#prod-id").value || document.querySelector("#prod-name").value || "article";
    const result = await apiFetch("/api/admin-upload", {
      method: "POST",
      body: JSON.stringify({ productSlug: slugHint, dataUrl })
    });
    state.draftImages.push(result.imagePath);
    renderPhotoGallery();
    uploadStatusHint.textContent = "Photo ajoutée ! Cliquez sur « Publier cet article » pour sauvegarder.";
    showToast("Photo téléversée avec succès.");
  } catch (err) {
    uploadStatusHint.textContent = "Échec de l'envoi de la photo.";
    showToast(err.message, "error");
  } finally {
    photoInput.value = "";
  }
});

productForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const sizes = [...document.querySelectorAll("#prod-sizes-group input:checked")].map((cb) => cb.value);
  const audiences = [];
  if (document.querySelector("#prod-aud-homme").checked) audiences.push("homme");
  if (document.querySelector("#prod-aud-femme").checked) audiences.push("femme");

  const comparePriceRaw = Number(document.querySelector("#prod-compare-price").value);

  const product = {
    id: document.querySelector("#prod-id").value || undefined,
    name: document.querySelector("#prod-name").value.trim(),
    price: Number(document.querySelector("#prod-price").value),
    compareAtPrice: comparePriceRaw > 0 ? comparePriceRaw : null,
    category: document.querySelector("#prod-category").value,
    badge: document.querySelector("#prod-badge").value.trim(),
    inStock: document.querySelector("#prod-instock").value === "true",
    detail: document.querySelector("#prod-detail").value.trim(),
    sizes,
    audiences,
    streetwear: document.querySelector("#prod-streetwear").checked,
    images: state.draftImages,
    colors: state.draftColors.map((c) => ({
      name: String(c.name || "").trim() || "Standard",
      value: c.value || "#141416",
      bg: "#ffffff"
    }))
  };

  editorSaveBtn.disabled = true;
  try {
    const res = await apiFetch("/api/admin-store", {
      method: "PUT",
      body: JSON.stringify({ action: "save-product", product })
    });
    state.products = res.products;
    populateProductForm(res.product);
    showToast(
      res.storageMode === "github"
        ? "Article publié sur GitHub ! Vercel met à jour le site (~20s)."
        : "Article enregistré dans le catalogue !"
    );
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    editorSaveBtn.disabled = false;
  }
});

editorDeleteBtn?.addEventListener("click", async () => {
  const id = state.selectedProductId;
  if (!id) return;
  if (!window.confirm("Voulez-vous vraiment supprimer cet article du site ?")) return;

  try {
    const res = await apiFetch("/api/admin-store", {
      method: "PUT",
      body: JSON.stringify({ action: "delete-product", productId: id })
    });
    state.products = res.products;
    populateProductForm(null);
    showToast("Article supprimé du catalogue.");
  } catch (err) {
    showToast(err.message, "error");
  }
});

addPromoBtn?.addEventListener("click", () => {
  const code = String(newPromoCodeInput.value || "").trim().toUpperCase();
  const percent = Math.round(Number(newPromoPercentInput.value));
  if (!/^[A-Z0-9_-]{3,20}$/.test(code) || percent < 1 || percent > 80) {
    showToast("Code promo invalide (3 à 20 caractères, remise entre 1% et 80%).", "error");
    return;
  }
  state.config.promoCodes = state.config.promoCodes || [];
  if (state.config.promoCodes.some((p) => p.code === code)) {
    showToast("Ce code promo existe déjà.", "error");
    return;
  }
  state.config.promoCodes.push({ code, percent, active: true });
  newPromoCodeInput.value = "";
  renderPromosAndSettings();
});

async function saveStoreConfig() {
  const updated = {
    ...state.config,
    announcement: announcementInput.value.trim(),
    whatsappPrimary: document.querySelector("#cfg-wa-primary").value.trim(),
    whatsappSecondary: document.querySelector("#cfg-wa-secondary").value.trim(),
    freeShippingThreshold: Number(document.querySelector("#cfg-free-threshold").value),
    deliveryZones: {
      ...(state.config.deliveryZones || {}),
      abidjan: {
        ...(state.config.deliveryZones?.abidjan || {}),
        fee: Number(document.querySelector("#cfg-abidjan-fee").value),
        freeEligible: true
      },
      interieur: {
        ...(state.config.deliveryZones?.interieur || {}),
        fee: Number(document.querySelector("#cfg-interieur-fee").value),
        freeEligible: false
      },
      retrait: {
        ...(state.config.deliveryZones?.retrait || {}),
        fee: 0,
        freeEligible: false
      }
    },
    hero: {
      seasonNote: document.querySelector("#cfg-hero-season").value.trim(),
      titleLine1: document.querySelector("#cfg-hero-title1").value.trim(),
      titleLine2: document.querySelector("#cfg-hero-title2").value.trim(),
      intro: document.querySelector("#cfg-hero-intro").value.trim(),
      ctaLabel: document.querySelector("#cfg-hero-cta").value.trim()
    },
    socials: {
      instagram: document.querySelector("#cfg-social-ig").value.trim(),
      tiktok: document.querySelector("#cfg-social-tt").value.trim(),
      facebook: document.querySelector("#cfg-social-fb").value.trim()
    },
    maintenance: {
      enabled: document.querySelector("#cfg-maint-enabled").checked,
      message: document.querySelector("#cfg-maint-message").value.trim()
    }
  };

  const res = await apiFetch("/api/admin-store", {
    method: "PUT",
    body: JSON.stringify({ action: "save-config", config: updated })
  });
  state.config = res.config;
  renderPromosAndSettings();
  showToast(
    res.storageMode === "github"
      ? "Paramètres publiés sur GitHub ! Déploiement Vercel en cours."
      : "Paramètres et apparence enregistrés !"
  );
}

promosForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await saveStoreConfig();
  } catch (err) {
    showToast(err.message, "error");
  }
});

settingsForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await saveStoreConfig();
  } catch (err) {
    showToast(err.message, "error");
  }
});

loginForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.textContent = "";
  loginBtn.disabled = true;
  try {
    await apiFetch("/api/admin-auth", {
      method: "POST",
      body: JSON.stringify({
        name: nameInput ? nameInput.value.trim() : "",
        password: passwordInput.value
      })
    });
    passwordInput.value = "";
    loginScreen.hidden = true;
    appShell.hidden = false;
    await loadStoreData();
  } catch (err) {
    loginError.textContent = err.message;
  } finally {
    loginBtn.disabled = false;
  }
});

logoutBtn?.addEventListener("click", async () => {
  await apiFetch("/api/admin-auth", { method: "DELETE" }).catch(() => {});
  appShell.hidden = true;
  loginScreen.hidden = false;
  passwordInput.focus();
});

async function bootstrap() {
  try {
    const auth = await apiFetch("/api/admin-auth", { method: "GET" });
    if (auth.authenticated) {
      loginScreen.hidden = true;
      appShell.hidden = false;
      await loadStoreData();
    } else {
      loginScreen.hidden = false;
      appShell.hidden = true;
      if (!auth.configured) {
        loginError.textContent = "ADMIN_PASSWORD non configuré dans .env.local ou Vercel.";
      }
    }
  } catch {
    loginScreen.hidden = false;
    appShell.hidden = true;
    loginError.textContent = "Serveur admin indisponible. Lancez « npm start » ou déployez sur Vercel.";
  }
}

bootstrap();
