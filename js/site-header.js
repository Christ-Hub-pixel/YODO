import { PRODUCTS } from "./products.js";
import { readCart } from "./cart-store.js";

const isInPagesDir = window.location.pathname.includes("/pages/");
const currentFile = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();

function pageHref(fileName) {
  if (fileName === "index.html") return isInPagesDir ? "../index.html" : "index.html";
  if (fileName.startsWith("index.html#")) {
    return isInPagesDir ? `../${fileName}` : fileName.replace(/^index\.html/, "");
  }
  return isInPagesDir ? fileName : `pages/${fileName}`;
}

function normalizeNavigation() {
  const mainNav = document.querySelector("#main-nav");
  if (!mainNav) return;

  const navItems = [
    { label: "Boutique", file: "boutique.html" },
    { label: "Homme", file: "homme.html" },
    { label: "Femme", file: "femme.html" },
    { label: "Suivi", file: "suivi.html" },
    { label: "À propos", file: "index.html#histoire" }
  ];

  const links = navItems.map((item) => {
    const a = document.createElement("a");
    a.href = pageHref(item.file);
    a.textContent = item.label;
    if (currentFile === item.file) {
      a.setAttribute("aria-current", "page");
    }
    return a;
  });

  // Mobile-only quick access links inside the collapsed drawer
  const mobileAccount = document.createElement("a");
  mobileAccount.href = pageHref("compte.html");
  mobileAccount.className = "nav-mobile-only";
  mobileAccount.textContent = "Mon compte / Connexion";
  if (currentFile === "compte.html") mobileAccount.setAttribute("aria-current", "page");

  const mobileCart = document.createElement("a");
  mobileCart.href = pageHref("panier.html");
  mobileCart.className = "nav-mobile-only";
  mobileCart.textContent = "Mon panier";
  if (currentFile === "panier.html") mobileCart.setAttribute("aria-current", "page");

  mainNav.replaceChildren(...links, mobileAccount, mobileCart);
}

function normalizeFooterLinks() {
  const footerLinks = document.querySelector(".footer-links");
  if (!footerLinks) return;

  const items = [
    { label: "Boutique", file: "boutique.html" },
    { label: "Homme", file: "homme.html" },
    { label: "Femme", file: "femme.html" },
    { label: "Mon compte", file: "compte.html" },
    { label: "Suivre ma commande", file: "suivi.html" },
    { label: "Panier", file: "panier.html" },
    { label: "Confidentialité & CGV", file: "confidentialite.html" }
  ];

  const existingSocials = [...footerLinks.querySelectorAll("a[data-social]")];
  const baseLinks = items.map((item) => {
    const a = document.createElement("a");
    a.href = pageHref(item.file);
    a.textContent = item.label;
    return a;
  });

  footerLinks.replaceChildren(...baseLinks, ...existingSocials);
}

normalizeNavigation();
normalizeFooterLinks();

const menuToggle = document.querySelector(".menu-toggle");
const mainNav = document.querySelector("#main-nav");

function closeMenu() {
  if (!menuToggle || !mainNav) return;
  menuToggle.setAttribute("aria-expanded", "false");
  mainNav.classList.remove("is-open");
}

if (menuToggle && mainNav) {
  menuToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    mainNav.classList.toggle("is-open", !isOpen);
  });
  mainNav.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      closeMenu();
    }
  });
  document.addEventListener("click", (event) => {
    if (!mainNav.classList.contains("is-open")) return;
    if (!mainNav.contains(event.target) && !menuToggle.contains(event.target)) {
      closeMenu();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
  });
}

function updateCartCount() {
  const count = [...readCart(PRODUCTS).values()]
    .reduce((sum, line) => sum + line.quantity, 0);
  document.querySelectorAll("[data-cart-link]").forEach((link) => {
    const label = link.hasAttribute("aria-current") ? "Votre panier" : "Ouvrir le panier";
    link.setAttribute("aria-label", `${label}, ${count} article${count === 1 ? "" : "s"}`);
  });
  document.querySelectorAll("[data-cart-count]").forEach((counter) => {
    counter.textContent = String(count);
    counter.setAttribute("aria-label", `${count} article${count === 1 ? "" : "s"}`);
  });
}

updateCartCount();
window.addEventListener("storage", (event) => {
  if (event.key === "yodo.cart.v1") updateCartCount();
});
window.addEventListener("yodo:cart-updated", updateCartCount);

async function syncStorefrontFromConfig() {
  try {
    const configUrl = new URL("../data/store-config.json", import.meta.url);
    const res = await fetch(configUrl, { cache: "no-cache" });
    if (!res.ok) return;
    const cfg = await res.json();

    const banner = document.querySelector(".announcement");
    if (banner && cfg?.announcement && typeof cfg.announcement === "string") {
      banner.textContent = cfg.announcement;
    }

    // Hero dynamic copy on index.html
    if (cfg?.hero) {
      const seasonEl = document.querySelector(".season-note");
      if (seasonEl && cfg.hero.seasonNote) {
        const dot = document.createElement("span");
        seasonEl.replaceChildren(dot, document.createTextNode(` ${cfg.hero.seasonNote}`));
      }
      const heroTitle = document.querySelector("#hero-title");
      if (heroTitle && (cfg.hero.titleLine1 || cfg.hero.titleLine2)) {
        const br = document.createElement("br");
        const accentSpan = document.createElement("span");
        accentSpan.textContent = cfg.hero.titleLine2 || "";
        heroTitle.replaceChildren(document.createTextNode(cfg.hero.titleLine1 || ""), br, accentSpan);
      }
      const heroIntro = document.querySelector(".hero-intro");
      if (heroIntro && cfg.hero.intro) heroIntro.textContent = cfg.hero.intro;
      const heroCta = document.querySelector(".hero .hero-cta");
      if (heroCta && cfg.hero.ctaLabel) {
        const arrow = document.createElement("span");
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "↘";
        heroCta.replaceChildren(document.createTextNode(`${cfg.hero.ctaLabel} `), arrow);
      }
    }

    // Home scrolling ticker visibility & dynamic items
    const tickerEl = document.querySelector(".ticker");
    if (tickerEl && cfg?.ticker) {
      if (cfg.ticker.enabled === false) {
        tickerEl.hidden = true;
      } else {
        tickerEl.hidden = false;
        const items = Array.isArray(cfg.ticker.items) ? cfg.ticker.items.filter(Boolean) : [];
        if (items.length > 0) {
          const repeated = [...items, ...items];
          tickerEl.querySelectorAll(".ticker-group").forEach((group) => {
            const nodes = [];
            repeated.forEach((text) => {
              const span = document.createElement("span");
              span.textContent = text;
              const mark = document.createElement("span");
              mark.className = "ticker-mark";
              mark.textContent = "✳";
              nodes.push(span, mark);
            });
            group.replaceChildren(...nodes);
          });
        }
      }
    }

    // Social links in footer (after footerLinks is normalized)
    const footerLinks = document.querySelector(".footer-links");
    if (footerLinks && cfg?.socials) {
      const socialEntries = [
        ["Instagram", cfg.socials.instagram],
        ["TikTok", cfg.socials.tiktok],
        ["Facebook", cfg.socials.facebook]
      ].filter(([, url]) => typeof url === "string" && /^https?:\/\//i.test(url));
      socialEntries.forEach(([label, url]) => {
        if (footerLinks.querySelector(`a[data-social="${label}"]`)) return;
        const a = document.createElement("a");
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.dataset.social = label;
        a.textContent = `${label} ↗`;
        footerLinks.append(a);
      });
    }

    // Drop / Maintenance screen on public pages
    if (cfg?.maintenance?.enabled && !window.location.pathname.endsWith("/admin.html")) {
      const overlay = document.createElement("div");
      overlay.style.cssText =
        "position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:2rem;background:#080808;color:#ffffff;text-align:center;";
      const box = document.createElement("div");
      box.style.cssText = "max-width:460px;";
      const tag = document.createElement("p");
      tag.style.cssText = "font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#e52335;font-weight:700;margin:0 0 12px;";
      tag.textContent = "YODO CLOTHING BRAND";
      const h1 = document.createElement("h1");
      h1.style.cssText = "font-size:clamp(1.8rem,5vw,2.6rem);margin:0 0 14px;letter-spacing:-.04em;text-transform:uppercase;";
      h1.textContent = "Nouveau drop bientôt";
      const msg = document.createElement("p");
      msg.style.cssText = "font-size:14px;line-height:1.6;color:rgba(255,255,255,.78);margin:0;";
      msg.textContent = cfg.maintenance.message || "La boutique rouvre très bientôt.";
      box.append(tag, h1, msg);
      overlay.append(box);
      document.body.append(overlay);
    }
  } catch {
    // Keep default HTML on fallback
  }
}

syncStorefrontFromConfig();

function createUserIconSvg() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  const head = document.createElementNS(ns, "circle");
  head.setAttribute("cx", "12");
  head.setAttribute("cy", "8");
  head.setAttribute("r", "4");
  const body = document.createElementNS(ns, "path");
  body.setAttribute("d", "M4 20c1.6-3.8 5-5.5 8-5.5s6.4 1.7 8 5.5");
  svg.append(head, body);
  return svg;
}

async function injectHeaderAccountLink() {
  const header = document.querySelector(".site-header");
  const cartTrigger = header?.querySelector(".cart-trigger");
  if (!header || !cartTrigger || header.querySelector(".header-account-link")) return;

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "header-actions";

  const link = document.createElement("a");
  link.className = "header-account-link";
  if (currentFile === "compte.html") {
    link.classList.add("is-current");
    link.setAttribute("aria-current", "page");
  }
  link.href = pageHref("compte.html");
  link.setAttribute("aria-label", "Mon compte client YODO");

  const labelSpan = document.createElement("span");
  labelSpan.className = "header-account-text";
  labelSpan.textContent = "Compte";
  link.append(createUserIconSvg(), labelSpan);

  cartTrigger.parentNode.insertBefore(actionsWrap, cartTrigger);
  actionsWrap.append(link, cartTrigger);

  try {
    const res = await fetch("/api/customer-auth", {
      method: "GET",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.authenticated && data.customer?.matricule) {
      const firstName = String(data.customer.name || "").trim().split(/\s+/)[0];
      labelSpan.textContent = firstName || data.customer.matricule;
      link.classList.add("is-logged-in");
      link.setAttribute("aria-label", `Mon compte ${data.customer.matricule}`);
      const dot = document.createElement("span");
      dot.className = "header-account-dot";
      dot.setAttribute("aria-hidden", "true");
      link.prepend(dot);
    }
  } catch {
    // Keep default "Compte" label
  }
}

injectHeaderAccountLink();
