import { PRODUCTS } from "./products.js";
import { readCart } from "./cart-store.js";

const menuToggle = document.querySelector(".menu-toggle");
const mainNav = document.querySelector("#main-nav");

if (menuToggle && mainNav) {
  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    mainNav.classList.toggle("is-open", !isOpen);
  });
  mainNav.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      menuToggle.setAttribute("aria-expanded", "false");
      mainNav.classList.remove("is-open");
    }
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

    // Legal & Privacy link in footer on all pages (PLCC / ARTCI compliance)
    if (footerLinks && !footerLinks.querySelector('a[href*="confidentialite.html"]')) {
      const isInPagesDir = window.location.pathname.includes("/pages/");
      const legalLink = document.createElement("a");
      legalLink.href = isInPagesDir ? "confidentialite.html" : "pages/confidentialite.html";
      legalLink.textContent = "Confidentialité & CGV";
      footerLinks.append(legalLink);
    }

    // Social links in footer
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

async function injectHeaderAccountLink() {
  const header = document.querySelector(".site-header");
  const cartTrigger = header?.querySelector(".cart-trigger");
  if (!header || !cartTrigger || header.querySelector(".header-account-link")) return;

  const isInPagesDir = window.location.pathname.includes("/pages/");
  const accountHref = isInPagesDir ? "compte.html" : "pages/compte.html";

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "header-actions";

  const link = document.createElement("a");
  link.className = "header-account-link";
  link.href = accountHref;
  link.setAttribute("aria-label", "Mon compte client YODO");
  link.textContent = "Compte";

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
      link.textContent = data.customer.matricule;
      link.classList.add("is-logged-in");
      link.setAttribute("aria-label", `Mon compte ${data.customer.matricule}`);
    }
  } catch {
    // Keep default "Compte" label
  }
}

injectHeaderAccountLink();
