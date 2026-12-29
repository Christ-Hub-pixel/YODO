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
const restoreProductBtn = document.querySelector("#admin-restore-product-btn");
const newProductBtn = document.querySelector("#admin-new-product-btn");
const kpiTotalProducts = document.querySelector("#kpi-total-products");
const kpiInstockProducts = document.querySelector("#kpi-instock-products");
const kpiAvgPrice = document.querySelector("#kpi-avg-price");
const productsListEl = document.querySelector("#admin-products-list");

const productForm = document.querySelector("#admin-product-form");
const editorTitle = document.querySelector("#editor-form-title");
const editorCopyPromoBtn = document.querySelector("#editor-copy-promo-btn");
const editorViewLink = document.querySelector("#editor-view-link");
const editorDuplicateBtn = document.querySelector("#editor-duplicate-btn");
const editorDeleteBtn = document.querySelector("#editor-delete-btn");
const editorResetBtn = document.querySelector("#editor-reset-btn");
const editorSaveBtn = document.querySelector("#editor-save-btn");
const colorsEditorEl = document.querySelector("#prod-colors-editor");
const addColorBtn = document.querySelector("#prod-add-color-btn");
const photoInput = document.querySelector("#prod-photo-input");
const dropZone = document.querySelector("#prod-drop-zone");
const categorySelect = document.querySelector("#prod-category");
const photoGallery = document.querySelector("#prod-photo-gallery");
const uploadStatusHint = document.querySelector("#upload-status-hint");

// Orders UI
const refreshOrdersBtn = document.querySelector("#admin-refresh-orders-btn");
const exportOrdersBtn = document.querySelector("#admin-export-orders-btn");
const orderFilterBtns = document.querySelectorAll("#admin-order-filters [data-order-filter]");
const ordersNotice = document.querySelector("#admin-orders-notice");
const ordersListEl = document.querySelector("#admin-orders-list");
const kpiOrdersRevenue = document.querySelector("#kpi-orders-revenue");
const kpiOrdersToDeliver = document.querySelector("#kpi-orders-to-deliver");
const kpiOrdersPending = document.querySelector("#kpi-orders-pending");
const announcementPresets = document.querySelector("#announcement-presets");

const DRAFT_STORAGE_KEY = "yodo.admin.draft.v1";

// Promos & Settings UI
const promosForm = document.querySelector("#admin-promos-form");
const promoListEl = document.querySelector("#admin-promo-list");
const newPromoCodeInput = document.querySelector("#new-promo-code");
const newPromoPercentInput = document.querySelector("#new-promo-percent");
const addPromoBtn = document.querySelector("#add-promo-btn");
const stopCountdownNowBtn = document.querySelector("#stop-countdown-now-btn");
const toggleTickerNowBtn = document.querySelector("#toggle-ticker-now-btn");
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
  lastDeletedProduct: null,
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

function clearProductDraft() {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function saveProductDraft() {
  if (state.selectedProductId) return;
  try {
    const draft = {
      name: document.querySelector("#prod-name").value,
      price: document.querySelector("#prod-price").value,
      compareAtPrice: document.querySelector("#prod-compare-price").value,
      category: document.querySelector("#prod-category").value,
      badge: document.querySelector("#prod-badge").value,
      detail: document.querySelector("#prod-detail").value,
      sizes: [...document.querySelectorAll("#prod-sizes-group input:checked")].map((cb) => cb.value)
    };
    if (!draft.name && !draft.compareAtPrice) return;
    localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage errors
  }
}

function restoreProductDraftIfAny() {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return false;
    const draft = JSON.parse(raw);
    if (!draft?.name) return false;
    document.querySelector("#prod-name").value = draft.name || "";
    if (draft.price) document.querySelector("#prod-price").value = String(draft.price);
    document.querySelector("#prod-compare-price").value = draft.compareAtPrice || "";
    if (draft.category) document.querySelector("#prod-category").value = draft.category;
    if (draft.badge) document.querySelector("#prod-badge").value = draft.badge;
    if (draft.detail) document.querySelector("#prod-detail").value = draft.detail;
    if (Array.isArray(draft.sizes) && draft.sizes.length) {
      const set = new Set(draft.sizes);
      document.querySelectorAll("#prod-sizes-group input").forEach((cb) => {
        cb.checked = set.has(cb.value);
      });
    }
    return true;
  } catch {
    return false;
  }
}

function populateProductForm(product) {
  if (!product) {
    state.selectedProductId = null;
    editorTitle.textContent = "Nouveau produit";
    editorCopyPromoBtn.hidden = true;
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
  editorCopyPromoBtn.hidden = false;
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

const CATEGORY_PRESETS = {
  tshirt: {
    price: 10000,
    badge: "EXCLUSIF YODO",
    detail: "Coton épais 280g · Édition YODO",
    sizes: ["XS", "S", "M", "L", "XL"]
  },
  longsleeve: {
    price: 15000,
    badge: "MANCHES LONGUES",
    detail: "Jersey lourd · Édition YODO",
    sizes: ["XS", "S", "M", "L", "XL"]
  },
  bonnet: {
    price: 7000,
    badge: "BONNET YODO",
    detail: "Maille douce · Logo brodé YODO",
    sizes: ["Unique"]
  },
  ensemble: {
    price: 25000,
    badge: "ENSEMBLE YODO",
    detail: "Ensemble streetwear & premium YODO",
    sizes: ["S", "M", "L", "XL"]
  },
  claquette: {
    price: 12000,
    badge: "CLAQUETTE YODO",
    detail: "Semelle confort · Édition YODO",
    sizes: ["40", "41", "42", "43", "44"]
  },
  casquette: {
    price: 8000,
    badge: "CASQUETTE YODO",
    detail: "Visière courbée · Broderie YODO",
    sizes: ["Unique"]
  }
};

function buildWhatsappOrderMessage(order) {
  const first = `Bonjour ${order.customerName}, merci pour votre commande YODO ${order.orderId} (${currency.format(order.amount)}) !`;
  switch (order.fulfillment) {
    case "preparation":
      return `${first} Votre commande est actuellement en cours de préparation.`;
    case "pret_retrait":
      return `${first} Votre commande est prête pour le retrait en boutique.`;
    case "expedie":
      return `${first} Votre commande vient d'être remise au livreur / expédiée.`;
    case "livre":
      return `${first} Merci pour votre confiance ! N'hésitez pas à nous laisser un avis.`;
    default:
      return `${first} Nous vous confirmons la bonne réception de votre commande.`;
  }
}

async function compressImageToWebpDataUrl(file, maxSide = 1400, quality = 0.82) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image illisible."));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL("image/webp", quality);
    if (!dataUrl.startsWith("data:image/webp")) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function uploadPhotoFiles(fileList) {
  const files = [...(fileList || [])].filter((f) => /^image\/(jpeg|jpg|png|webp)$/i.test(f.type));
  if (files.length === 0) {
    showToast("Sélectionnez des images JPG, PNG ou WebP.", "error");
    return;
  }
  const remainingSlots = Math.max(0, 6 - state.draftImages.length);
  if (remainingSlots === 0) {
    showToast("Maximum 6 photos par produit.", "error");
    return;
  }
  const batch = files.slice(0, remainingSlots);
  const slugHint = document.querySelector("#prod-id").value || document.querySelector("#prod-name").value || "article";
  let uploaded = 0;

  for (let i = 0; i < batch.length; i++) {
    const file = batch[i];
    uploadStatusHint.textContent = `Compression & envoi (${i + 1}/${batch.length})…`;
    try {
      const dataUrl = await compressImageToWebpDataUrl(file);
      const result = await apiFetch("/api/admin-upload", {
        method: "POST",
        body: JSON.stringify({ productSlug: slugHint, dataUrl })
      });
      state.draftImages.push(result.imagePath);
      uploaded += 1;
      renderPhotoGallery();
    } catch (err) {
      showToast(`${file.name} : ${err.message}`, "error");
    }
  }

  if (uploaded > 0) {
    uploadStatusHint.textContent = `${uploaded} photo${uploaded > 1 ? "s" : ""} ajoutée${uploaded > 1 ? "s" : ""} (optimisée${uploaded > 1 ? "s" : ""} WebP). Appuyez sur Ctrl+S pour publier.`;
    showToast(`${uploaded} photo${uploaded > 1 ? "s" : ""} prête${uploaded > 1 ? "s" : ""} !`);
  } else {
    uploadStatusHint.textContent = "Échec de l'envoi des photos.";
  }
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
      const stock = document.createElement("button");
      stock.type = "button";
      stock.className = `admin-stock-badge admin-stock-toggle${product.inStock === false ? " is-out" : ""}`;
      stock.title = "Cliquer pour basculer En stock / Épuisé en 1 clic";
      stock.textContent = product.inStock === false ? "Épuisé" : "En stock";
      stock.addEventListener("click", async (e) => {
        e.stopPropagation();
        stock.disabled = true;
        const nextStock = product.inStock === false;
        try {
          const res = await apiFetch("/api/admin-store", {
            method: "PUT",
            body: JSON.stringify({ action: "save-product", product: { ...product, inStock: nextStock } })
          });
          state.products = res.products;
          if (state.selectedProductId === product.id) {
            document.querySelector("#prod-instock").value = nextStock ? "true" : "false";
          }
          renderProductsList();
          showToast(`${product.name} → ${nextStock ? "En stock" : "Épuisé"}`);
        } catch (err) {
          showToast(err.message, "error");
          stock.disabled = false;
        }
      });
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

  const pb = cfg.promoBanner || {};
  const pbEnabledEl = document.querySelector("#cfg-promo-banner-enabled");
  const pbCountdownEl = document.querySelector("#cfg-promo-countdown-enabled");
  const pbTitleEl = document.querySelector("#cfg-promo-banner-title");
  const pbSubEl = document.querySelector("#cfg-promo-banner-subtitle");
  const pbEndsEl = document.querySelector("#cfg-promo-banner-ends-at");
  if (pbEnabledEl) pbEnabledEl.checked = pb.enabled !== false;
  if (pbCountdownEl) pbCountdownEl.checked = pb.countdownEnabled !== false;
  if (pbTitleEl) pbTitleEl.value = pb.title || "YODO DROP";
  if (pbSubEl) pbSubEl.value = pb.subtitle || "T-SHIRTS 10 000 F · MANCHES LONGUES 15 000 F";
  if (pbEndsEl) {
    if (pb.endsAt && Number.isFinite(Date.parse(pb.endsAt))) {
      const d = new Date(pb.endsAt);
      const localIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      pbEndsEl.value = localIso;
    } else {
      pbEndsEl.value = "";
    }
  }
  if (stopCountdownNowBtn) {
    const isRunning = pb.enabled !== false && pb.countdownEnabled !== false;
    stopCountdownNowBtn.textContent = isRunning ? "Stopper le compteur maintenant" : "Relancer le compteur";
  }

  const tk = cfg.ticker || {};
  const tkEnabledEl = document.querySelector("#cfg-ticker-enabled");
  const tkItemsEl = document.querySelector("#cfg-ticker-items");
  if (tkEnabledEl) tkEnabledEl.checked = tk.enabled !== false;
  if (tkItemsEl) {
    const items = Array.isArray(tk.items) && tk.items.length
      ? tk.items
      : ["Nos créations. Votre style.", "T-shirts 10 000 F CFA", "Manches Longues 15 000 F CFA"];
    tkItemsEl.value = items.join(" | ");
  }
  if (toggleTickerNowBtn) {
    toggleTickerNowBtn.textContent = tk.enabled !== false ? "Masquer le bandeau défilant" : "Afficher le bandeau défilant";
  }

  const sp = cfg.spotlight || {};
  const spEnabledEl = document.querySelector("#cfg-spotlight-enabled");
  const spProductEl = document.querySelector("#cfg-spotlight-product");
  const spKickerEl = document.querySelector("#cfg-spotlight-kicker");
  const spCtaEl = document.querySelector("#cfg-spotlight-cta");
  if (spEnabledEl) spEnabledEl.checked = sp.enabled !== false;
  if (spKickerEl) spKickerEl.value = sp.kicker || "PIÈCE PHARE";
  if (spCtaEl) spCtaEl.value = sp.ctaLabel || "VOIR LA PIÈCE";
  if (spProductEl) {
    const productList = Object.values(state.products || {});
    spProductEl.replaceChildren(
      ...productList.map((p) => {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = `${p.name} — ${currency.format(p.price)}${p.inStock === false ? " (Épuisé)" : ""}`;
        return opt;
      })
    );
    if (sp.productId && state.products?.[sp.productId]) {
      spProductEl.value = sp.productId;
    } else if (productList.length > 0) {
      spProductEl.value = productList[0].id;
    }
  }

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

function updateOrderKpis() {
  const paidOrders = state.orders.filter((o) => o.paymentStatus === "PAID");
  const revenue = paidOrders.reduce((sum, o) => sum + Number(o.amount || 0), 0);
  const toDeliver = paidOrders.filter((o) => o.fulfillment !== "livre" && o.fulfillment !== "annule").length;
  const pending = state.orders.filter((o) => o.paymentStatus === "PENDING").length;

  if (kpiOrdersRevenue) kpiOrdersRevenue.textContent = currency.format(revenue);
  if (kpiOrdersToDeliver) kpiOrdersToDeliver.textContent = String(toDeliver);
  if (kpiOrdersPending) kpiOrdersPending.textContent = String(pending);
}

function renderOrdersList() {
  updateOrderKpis();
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

      const updateOrderStatus = async (nextStatus, btnEl) => {
        if (btnEl) btnEl.disabled = true;
        try {
          await apiFetch("/api/admin-orders", {
            method: "PATCH",
            body: JSON.stringify({
              orderId: order.orderId,
              fulfillment: nextStatus,
              note: noteInput.value.trim()
            })
          });
          order.fulfillment = nextStatus;
          order.note = noteInput.value.trim();
          select.value = nextStatus;
          renderOrdersList();
          showToast(`${order.orderId} mis à jour.`);
        } catch (err) {
          showToast(err.message, "error");
        } finally {
          if (btnEl) btnEl.disabled = false;
        }
      };

      saveOrderBtn.addEventListener("click", () => updateOrderStatus(select.value, saveOrderBtn));
      controls.append(select, noteInput, saveOrderBtn);

      const quickSteps = document.createElement("div");
      quickSteps.className = "admin-quick-steps";
      [
        ["preparation", "Préparer"],
        ["expedie", "Expédier"],
        ["livre", "Livrer"]
      ].forEach(([val, label]) => {
        if (order.fulfillment === val) return;
        const qBtn = document.createElement("button");
        qBtn.type = "button";
        qBtn.className = "admin-btn admin-btn-outline admin-btn-sm";
        qBtn.textContent = label;
        qBtn.addEventListener("click", () => updateOrderStatus(val, qBtn));
        quickSteps.append(qBtn);
      });

      if (order.customerPhone) {
        const waDigits = String(order.customerPhone).replace(/\D/g, "");
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "admin-btn admin-btn-ghost admin-btn-sm";
        copyBtn.textContent = "Copier tél.";
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(order.customerPhone);
            showToast("Numéro copié.");
          } catch {
            showToast("Copie impossible sur ce navigateur.", "error");
          }
        });

        const waBtn = document.createElement("a");
        waBtn.className = "admin-btn admin-btn-outline admin-btn-sm";
        waBtn.target = "_blank";
        waBtn.rel = "noopener noreferrer";
        waBtn.href = `https://wa.me/${waDigits}?text=${encodeURIComponent(buildWhatsappOrderMessage(order))}`;
        waBtn.textContent = "WhatsApp ↗";
        controls.append(copyBtn, waBtn);
      }

      card.append(top, details, controls, quickSteps);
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
newProductBtn?.addEventListener("click", () => {
  populateProductForm(null);
  if (restoreProductDraftIfAny()) {
    showToast("Brouillon précédent restauré automatiquement.");
  }
});
editorResetBtn?.addEventListener("click", () => {
  clearProductDraft();
  populateProductForm(null);
});
refreshOrdersBtn?.addEventListener("click", loadOrders);
exportOrdersBtn?.addEventListener("click", exportOrdersToCsv);

editorCopyPromoBtn?.addEventListener("click", async () => {
  const product = state.products[state.selectedProductId];
  if (!product) return;
  const sizes = (product.sizes || []).join(", ");
  const colors = (product.colors || []).map((c) => c.name).filter(Boolean).join(", ");
  const url = `${window.location.origin}/pages/produit.html?id=${encodeURIComponent(product.id)}`;
  const lines = [
    `🔥 ${product.name}`,
    `💰 ${currency.format(product.price)}${product.compareAtPrice ? ` (au lieu de ${currency.format(product.compareAtPrice)})` : ""}`,
    sizes ? `📏 Tailles : ${sizes}` : "",
    colors ? `🎨 Couleurs : ${colors}` : "",
    `🛒 Commander : ${url}`
  ].filter(Boolean);
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    showToast("Légende WhatsApp / Insta copiée !");
  } catch {
    showToast("Copie impossible sur ce navigateur.", "error");
  }
});

announcementPresets?.querySelectorAll("[data-banner]").forEach((btn) => {
  btn.addEventListener("click", () => {
    announcementInput.value = btn.dataset.banner || "";
    announcementPreview.textContent = announcementInput.value;
    showToast("Modèle appliqué ! Cliquez « Publier » (ou Ctrl+S).");
  });
});

productForm?.addEventListener("input", () => {
  if (!state.selectedProductId) saveProductDraft();
});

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

categorySelect?.addEventListener("change", () => {
  // Auto-fill defaults only when creating a brand new product
  if (state.selectedProductId) return;
  const preset = CATEGORY_PRESETS[categorySelect.value];
  if (!preset) return;
  document.querySelector("#prod-price").value = String(preset.price);
  document.querySelector("#prod-badge").value = preset.badge;
  document.querySelector("#prod-detail").value = preset.detail;
  const sizeSet = new Set(preset.sizes);
  document.querySelectorAll("#prod-sizes-group input").forEach((cb) => {
    cb.checked = sizeSet.has(cb.value);
  });
  showToast(`Valeurs par défaut « ${CATEGORY_LABELS[categorySelect.value]} » pré-remplies.`);
});

photoInput?.addEventListener("change", async () => {
  await uploadPhotoFiles(photoInput.files);
  photoInput.value = "";
});

dropZone?.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("is-dragover");
});
dropZone?.addEventListener("dragleave", () => {
  dropZone.classList.remove("is-dragover");
});
dropZone?.addEventListener("drop", async (e) => {
  e.preventDefault();
  dropZone.classList.remove("is-dragover");
  await uploadPhotoFiles(e.dataTransfer?.files);
});

window.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    if (appShell?.hidden) return;
    const activePanel = document.querySelector(".admin-panel:not([hidden])");
    const form = activePanel?.querySelector("form");
    if (form) {
      e.preventDefault();
      form.requestSubmit();
    }
  }
});

productForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const sizes = [...document.querySelectorAll("#prod-sizes-group input:checked")].map((cb) => cb.value);
  const audiences = [];
  if (document.querySelector("#prod-aud-homme").checked) audiences.push("homme");
  if (document.querySelector("#prod-aud-femme").checked) audiences.push("femme");

  const comparePriceRaw = Number(document.querySelector("#prod-compare-price").value);
  const priceValue = Number(document.querySelector("#prod-price").value);
  const nameValue = document.querySelector("#prod-name").value.trim();

  if (nameValue.length < 2) {
    showToast("Indiquez un nom d'article (2 caractères minimum).", "error");
    document.querySelector("#prod-name").focus();
    return;
  }
  if (!Number.isFinite(priceValue) || priceValue < 100) {
    showToast("Le prix de vente doit être d'au moins 100 F CFA.", "error");
    document.querySelector("#prod-price").focus();
    return;
  }
  if (comparePriceRaw > 0 && comparePriceRaw <= priceValue) {
    showToast("Le prix barré doit être strictement supérieur au prix de vente.", "error");
    document.querySelector("#prod-compare-price").focus();
    return;
  }
  if (state.draftImages.length === 0) {
    showToast("Ajoutez au moins une photo avant de publier.", "error");
    return;
  }
  if (sizes.length === 0) {
    showToast("Cochez au moins une taille disponible.", "error");
    return;
  }
  if (audiences.length === 0) {
    showToast("Sélectionnez au moins une collection (Homme ou Femme).", "error");
    return;
  }

  const product = {
    id: document.querySelector("#prod-id").value || undefined,
    name: nameValue,
    price: priceValue,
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
    clearProductDraft();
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
  const deletedSnapshot = state.products[id] ? structuredClone(state.products[id]) : null;
  if (!window.confirm("Voulez-vous vraiment supprimer cet article du site ?")) return;

  try {
    const res = await apiFetch("/api/admin-store", {
      method: "PUT",
      body: JSON.stringify({ action: "delete-product", productId: id })
    });
    state.products = res.products;
    if (deletedSnapshot) {
      state.lastDeletedProduct = deletedSnapshot;
      if (restoreProductBtn) restoreProductBtn.hidden = false;
    }
    populateProductForm(null);
    showToast("Article supprimé. Cliquez sur « Restaurer le dernier supprimé » pour annuler.");
  } catch (err) {
    showToast(err.message, "error");
  }
});

restoreProductBtn?.addEventListener("click", async () => {
  const snapshot = state.lastDeletedProduct;
  if (!snapshot) return;
  restoreProductBtn.disabled = true;
  try {
    const res = await apiFetch("/api/admin-store", {
      method: "PUT",
      body: JSON.stringify({ action: "save-product", product: snapshot })
    });
    state.products = res.products;
    state.lastDeletedProduct = null;
    restoreProductBtn.hidden = true;
    populateProductForm(res.product);
    showToast(`« ${snapshot.name} » restauré dans le catalogue !`);
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    restoreProductBtn.disabled = false;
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
    },
    promoBanner: {
      enabled: document.querySelector("#cfg-promo-banner-enabled")?.checked !== false,
      countdownEnabled: document.querySelector("#cfg-promo-countdown-enabled")?.checked !== false,
      title: document.querySelector("#cfg-promo-banner-title")?.value.trim() || "YODO DROP",
      subtitle:
        document.querySelector("#cfg-promo-banner-subtitle")?.value.trim() ||
        "T-SHIRTS 10 000 F · MANCHES LONGUES 15 000 F",
      endsAt: (() => {
        const rawEnd = document.querySelector("#cfg-promo-banner-ends-at")?.value?.trim() || "";
        if (!rawEnd) return "";
        const ts = Date.parse(rawEnd);
        return Number.isFinite(ts) ? new Date(ts).toISOString() : "";
      })()
    },
    spotlight: {
      enabled: document.querySelector("#cfg-spotlight-enabled")?.checked !== false,
      productId: document.querySelector("#cfg-spotlight-product")?.value || "",
      kicker: document.querySelector("#cfg-spotlight-kicker")?.value.trim() || "PIÈCE PHARE",
      ctaLabel: document.querySelector("#cfg-spotlight-cta")?.value.trim() || "VOIR LA PIÈCE"
    },
    ticker: {
      enabled: document.querySelector("#cfg-ticker-enabled")?.checked !== false,
      items: String(document.querySelector("#cfg-ticker-items")?.value || "")
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6)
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

stopCountdownNowBtn?.addEventListener("click", async () => {
  const pbEnabledEl = document.querySelector("#cfg-promo-banner-enabled");
  const pbCountdownEl = document.querySelector("#cfg-promo-countdown-enabled");
  if (!pbCountdownEl) return;
  const currentlyActive = (pbEnabledEl ? pbEnabledEl.checked : true) && pbCountdownEl.checked;
  if (currentlyActive) {
    pbCountdownEl.checked = false;
  } else {
    if (pbEnabledEl) pbEnabledEl.checked = true;
    pbCountdownEl.checked = true;
  }
  stopCountdownNowBtn.disabled = true;
  try {
    await saveStoreConfig();
    showToast(currentlyActive ? "Compteur de promo stoppé !" : "Compteur de promo réactivé !");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    stopCountdownNowBtn.disabled = false;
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

toggleTickerNowBtn?.addEventListener("click", async () => {
  const tkEnabledEl = document.querySelector("#cfg-ticker-enabled");
  if (!tkEnabledEl) return;
  const wasEnabled = tkEnabledEl.checked;
  tkEnabledEl.checked = !wasEnabled;
  toggleTickerNowBtn.disabled = true;
  try {
    await saveStoreConfig();
    showToast(wasEnabled ? "Bandeau défilant masqué !" : "Bandeau défilant réaffiché !");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    toggleTickerNowBtn.disabled = false;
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
