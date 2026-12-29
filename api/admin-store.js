import { readRepoFile, requireAdminRequest, writeRepoFile } from "./_admin.js";
import { readJsonBody, sanitizePlainText } from "./_saspay.js";
import { CATEGORY_META, CATEGORY_ORDER, PRODUCTS as STATIC_PRODUCTS } from "../js/products.js";

const MAX_STORE_BODY = 256 * 1024;
const ALLOWED_CATEGORIES = new Set(["tshirt", "longsleeve", "bonnet", "ensemble", "claquette", "casquette"]);
const CATEGORY_DEFAULT_BADGES = {
  tshirt: "EXCLUSIF YODO",
  longsleeve: "MANCHES LONGUES",
  bonnet: "BONNET YODO",
  ensemble: "ENSEMBLE YODO",
  claquette: "CLAQUETTE YODO",
  casquette: "CASQUETTE YODO"
};
const ALLOWED_AUDIENCES = new Set(["homme", "femme"]);
const ALLOWED_SIZES = new Set(["XS", "S", "M", "L", "XL", "XXL", "Unique", "38", "39", "40", "41", "42", "43", "44", "45"]);
const SAFE_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_IMAGE_PATH_REGEX = /^products\/[a-zA-Z0-9_./-]+\.(jpg|jpeg|png|webp|svg)$/i;
const SAFE_PROMO_REGEX = /^[A-Z0-9_-]{3,20}$/;

function extractProductsFromModuleSource(source) {
  const marker = "export const PRODUCTS = ";
  const start = source.indexOf(marker);
  if (start === -1) return { ...STATIC_PRODUCTS };
  const body = source.slice(start + marker.length).trim().replace(/;\s*$/, "");
  return JSON.parse(body);
}

function serializeProductsModule(productsObj) {
  return [
    `export const CATEGORY_META = ${JSON.stringify(CATEGORY_META, null, 2)};`,
    "",
    `export const CATEGORY_ORDER = ${JSON.stringify(CATEGORY_ORDER)};`,
    "",
    `export const PRODUCTS = ${JSON.stringify(productsObj, null, 2)};`,
    ""
  ].join("\n");
}

function slugify(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function validateAndNormalizeProduct(raw) {
  const name = sanitizePlainText(raw?.name, 90);
  if (name.length < 2) throw new Error("Le nom du produit est obligatoire (2 caractères min.).");

  const id = SAFE_SLUG_REGEX.test(String(raw?.id || "").trim())
    ? String(raw.id).trim()
    : slugify(name);
  if (!id || !SAFE_SLUG_REGEX.test(id)) {
    throw new Error("Identifiant de produit invalide.");
  }

  const price = Math.round(Number(raw?.price));
  if (!Number.isSafeInteger(price) || price < 100 || price > 5_000_000) {
    throw new Error("Le prix doit être compris entre 100 et 5 000 000 F CFA.");
  }

  const rawCompare = Number(raw?.compareAtPrice);
  const compareAtPrice =
    Number.isSafeInteger(rawCompare) && rawCompare > price && rawCompare <= 10_000_000
      ? rawCompare
      : null;

  const category = ALLOWED_CATEGORIES.has(raw?.category) ? raw.category : "tshirt";
  const detail = sanitizePlainText(raw?.detail, 200) || "Coton épais 280g · Édition YODO";
  const badge = sanitizePlainText(raw?.badge, 40) || CATEGORY_DEFAULT_BADGES[category] || "EXCLUSIF YODO";

  const rawImages = Array.isArray(raw?.images) ? raw.images : [raw?.image].filter(Boolean);
  const images = rawImages
    .map((p) => String(p || "").trim().replace(/^\/+/, ""))
    .filter((p) => SAFE_IMAGE_PATH_REGEX.test(p) && !p.includes(".."))
    .slice(0, 6);

  if (images.length === 0) {
    throw new Error("Ajoutez au moins une photo valide pour ce produit.");
  }

  const sizes = (Array.isArray(raw?.sizes) ? raw.sizes : ["S", "M", "L", "XL"])
    .map((s) => String(s || "").trim())
    .filter((s) => ALLOWED_SIZES.has(s));
  if (sizes.length === 0) sizes.push("M", "L");

  const audiences = (Array.isArray(raw?.audiences) ? raw.audiences : ["homme", "femme"])
    .map((a) => String(a || "").trim().toLowerCase())
    .filter((a) => ALLOWED_AUDIENCES.has(a));
  if (audiences.length === 0) audiences.push("homme", "femme");

  const rawColors = Array.isArray(raw?.colors) && raw.colors.length > 0
    ? raw.colors
    : [{ name: "Blanc", value: "#ffffff", bg: "#ffffff" }];
  const colors = rawColors.slice(0, 6).map((c) => {
    const cName = sanitizePlainText(c?.name, 40) || "Standard";
    const cVal = /^#[0-9a-fA-F]{6}$/.test(String(c?.value || "")) ? c.value : "#141416";
    const cBg = /^#[0-9a-fA-F]{6}$/.test(String(c?.bg || "")) ? c.bg : "#ffffff";
    return { name: cName, value: cVal, bg: cBg };
  });

  return {
    id,
    name,
    detail,
    price,
    ...(compareAtPrice ? { compareAtPrice } : {}),
    badge,
    symbol: "tee-art",
    image: images[0],
    images,
    color: "#ffffff",
    category,
    streetwear: raw?.streetwear !== false,
    inStock: raw?.inStock !== false,
    audiences,
    sizes,
    colors
  };
}

function sanitizeOptionalHttpUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href.slice(0, 200);
    }
  } catch {
    // Ignore invalid URLs
  }
  return "";
}

function validateAndNormalizeStoreConfig(raw) {
  const announcement = sanitizePlainText(raw?.announcement, 180);
  const cleanPhone = (val, fallback) => {
    const digits = String(val || "").replace(/\D/g, "");
    return digits.length >= 8 && digits.length <= 15 ? digits : fallback;
  };

  const freeShippingThreshold = Math.max(0, Math.min(1_000_000, Math.round(Number(raw?.freeShippingThreshold ?? 25000))));
  const parseFee = (v, fallback) => {
    const n = Math.round(Number(v));
    return Number.isSafeInteger(n) && n >= 0 && n <= 100_000 ? n : fallback;
  };

  const zonesRaw = raw?.deliveryZones || {};
  const deliveryZones = {
    abidjan: {
      label: sanitizePlainText(zonesRaw.abidjan?.label, 60) || "Livraison Abidjan (24h)",
      subtitle: sanitizePlainText(zonesRaw.abidjan?.subtitle, 90) || "Cocody, Marcory, Plateau, Yopougon…",
      fee: parseFee(zonesRaw.abidjan?.fee, 1500),
      freeEligible: zonesRaw.abidjan?.freeEligible !== false
    },
    interieur: {
      label: sanitizePlainText(zonesRaw.interieur?.label, 60) || "Intérieur du pays (48-72h)",
      subtitle: sanitizePlainText(zonesRaw.interieur?.subtitle, 90) || "Expédition sécurisée par gare",
      fee: parseFee(zonesRaw.interieur?.fee, 3000),
      freeEligible: Boolean(zonesRaw.interieur?.freeEligible)
    },
    retrait: {
      label: sanitizePlainText(zonesRaw.retrait?.label, 60) || "Retrait boutique Abidjan",
      subtitle: sanitizePlainText(zonesRaw.retrait?.subtitle, 90) || "Abidjan · Prêt sous 2h",
      fee: 0,
      freeEligible: false
    }
  };

  const promoCodes = [];
  const seenCodes = new Set();
  for (const entry of Array.isArray(raw?.promoCodes) ? raw.promoCodes : []) {
    const code = String(entry?.code || "").trim().toUpperCase();
    const percent = Math.round(Number(entry?.percent));
    if (SAFE_PROMO_REGEX.test(code) && !seenCodes.has(code) && percent >= 1 && percent <= 80) {
      seenCodes.add(code);
      promoCodes.push({ code, percent, active: entry?.active !== false });
    }
  }

  const heroRaw = raw?.hero || {};
  const hero = {
    seasonNote: sanitizePlainText(heroRaw.seasonNote, 80) || "YODO Clothing Brand · Homme & Femme",
    titleLine1: sanitizePlainText(heroRaw.titleLine1, 50) || "Nos créations.",
    titleLine2: sanitizePlainText(heroRaw.titleLine2, 50) || "Votre style.",
    intro: sanitizePlainText(heroRaw.intro, 200) || "Des pièces originales conçues avec exigence, réunies dans la boutique YODO.",
    ctaLabel: sanitizePlainText(heroRaw.ctaLabel, 40) || "Découvrir la boutique"
  };

  const socialsRaw = raw?.socials || {};
  const socials = {
    instagram: sanitizeOptionalHttpUrl(socialsRaw.instagram),
    tiktok: sanitizeOptionalHttpUrl(socialsRaw.tiktok),
    facebook: sanitizeOptionalHttpUrl(socialsRaw.facebook)
  };

  const maintRaw = raw?.maintenance || {};
  const maintenance = {
    enabled: Boolean(maintRaw.enabled),
    message:
      sanitizePlainText(maintRaw.message, 200) ||
      "Nouveau drop YODO en préparation. La boutique rouvre très bientôt !"
  };

  const promoBannerRaw = raw?.promoBanner || {};
  let endsAt = "";
  if (typeof promoBannerRaw.endsAt === "string" && promoBannerRaw.endsAt.trim()) {
    const parsedEnd = Date.parse(promoBannerRaw.endsAt.trim());
    if (Number.isFinite(parsedEnd)) {
      endsAt = new Date(parsedEnd).toISOString();
    }
  }
  const promoBanner = {
    enabled: promoBannerRaw.enabled !== false,
    countdownEnabled: promoBannerRaw.countdownEnabled !== false,
    title: sanitizePlainText(promoBannerRaw.title, 60) || "YODO DROP",
    subtitle:
      sanitizePlainText(promoBannerRaw.subtitle, 120) ||
      "T-SHIRTS 10 000 F · MANCHES LONGUES 15 000 F",
    endsAt
  };

  const spotlightRaw = raw?.spotlight || {};
  const rawSpotId = String(spotlightRaw.productId || "").trim();
  const spotlight = {
    enabled: spotlightRaw.enabled !== false,
    productId: SAFE_SLUG_REGEX.test(rawSpotId) ? rawSpotId : "",
    kicker: sanitizePlainText(spotlightRaw.kicker, 40) || "PIÈCE PHARE",
    ctaLabel: sanitizePlainText(spotlightRaw.ctaLabel, 35) || "VOIR LA PIÈCE"
  };

  const tickerRaw = raw?.ticker || {};
  const tickerItems = (Array.isArray(tickerRaw.items) ? tickerRaw.items : [])
    .map((item) => sanitizePlainText(item, 60))
    .filter(Boolean)
    .slice(0, 6);
  const ticker = {
    enabled: tickerRaw.enabled !== false,
    items:
      tickerItems.length > 0
        ? tickerItems
        : ["Nos créations. Votre style.", "T-shirts 10 000 F CFA", "Manches Longues 15 000 F CFA"]
  };

  const clampRate = (val, fallback) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 && n <= 15 ? Math.round(n * 100) / 100 : fallback;
  };
  const clampFixed = (val, fallback) => {
    const n = Math.round(Number(val));
    return Number.isSafeInteger(n) && n >= 0 && n <= 5000 ? n : fallback;
  };

  return {
    announcement: announcement || "YODO Clothing Brand ✳ Paiement Mobile Money sécurisé",
    whatsappPrimary: cleanPhone(raw?.whatsappPrimary, "2250708924626"),
    whatsappSecondary: cleanPhone(raw?.whatsappSecondary, "2250504802922"),
    freeShippingThreshold,
    paymentFeePercent: clampRate(raw?.paymentFeePercent, 3.4),
    paymentFeeFixed: clampFixed(raw?.paymentFeeFixed, 100),
    djamoFeePercent: clampRate(raw?.djamoFeePercent, 3.0),
    deliveryZones,
    promoCodes: promoCodes.slice(0, 20),
    promoBanner,
    spotlight,
    ticker,
    hero,
    socials,
    maintenance
  };
}

export default async function handler(req, res) {
  const isMutation = req.method === "PUT" || req.method === "POST";
  const adminConfig = requireAdminRequest(req, res, { requireMutationHeader: isMutation });
  if (!adminConfig) return;

  try {
    if (req.method === "GET") {
      const [productsFile, configFile] = await Promise.all([
        readRepoFile(adminConfig, "js/products.js"),
        readRepoFile(adminConfig, "data/store-config.json")
      ]);

      const products = productsFile.exists
        ? extractProductsFromModuleSource(productsFile.content)
        : { ...STATIC_PRODUCTS };
      const storeConfig = configFile.exists ? JSON.parse(configFile.content) : null;

      return res.status(200).json({
        products,
        categoryMeta: CATEGORY_META,
        categoryOrder: CATEGORY_ORDER,
        config: storeConfig,
        storageMode: adminConfig.storageMode,
        githubRepo: adminConfig.githubRepo
      });
    }

    if (req.method !== "PUT") {
      res.setHeader("Allow", "GET, PUT");
      return res.status(405).json({ error: "Méthode non autorisée." });
    }

    const body = await readJsonBody(req, MAX_STORE_BODY);
    const action = String(body?.action || "");

    if (action === "save-product") {
      const product = validateAndNormalizeProduct(body.product);
      const productsFile = await readRepoFile(adminConfig, "js/products.js");
      const products = productsFile.exists
        ? extractProductsFromModuleSource(productsFile.content)
        : { ...STATIC_PRODUCTS };

      const isUpdate = Object.prototype.hasOwnProperty.call(products, product.id);
      products[product.id] = product;

      const writeRes = await writeRepoFile(
        adminConfig,
        "js/products.js",
        serializeProductsModule(products),
        `admin: ${isUpdate ? "update" : "add"} product ${product.id}`
      );
      return res.status(200).json({ ok: true, product, products, ...writeRes });
    }

    if (action === "delete-product") {
      const productId = String(body?.productId || "").trim();
      if (!SAFE_SLUG_REGEX.test(productId)) {
        return res.status(400).json({ error: "Identifiant de produit invalide." });
      }
      const productsFile = await readRepoFile(adminConfig, "js/products.js");
      const products = productsFile.exists
        ? extractProductsFromModuleSource(productsFile.content)
        : { ...STATIC_PRODUCTS };

      if (!Object.prototype.hasOwnProperty.call(products, productId)) {
        return res.status(404).json({ error: "Produit introuvable." });
      }
      delete products[productId];

      const writeRes = await writeRepoFile(
        adminConfig,
        "js/products.js",
        serializeProductsModule(products),
        `admin: delete product ${productId}`
      );
      return res.status(200).json({ ok: true, productId, products, ...writeRes });
    }

    if (action === "save-config") {
      const normalizedConfig = validateAndNormalizeStoreConfig(body.config);
      const writeRes = await writeRepoFile(
        adminConfig,
        "data/store-config.json",
        `${JSON.stringify(normalizedConfig, null, 2)}\n`,
        "admin: update store settings, delivery & promos"
      );
      return res.status(200).json({ ok: true, config: normalizedConfig, ...writeRes });
    }

    return res.status(400).json({ error: "Action admin inconnue." });
  } catch (error) {
    const code = error?.statusCode || 400;
    return res.status(code).json({
      error: error?.message || "Impossible d'enregistrer la modification."
    });
  }
}
