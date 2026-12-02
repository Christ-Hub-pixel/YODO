import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

function loadEnvFile(filename) {
  const filePath = path.join(__dirname, filename);
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(".env.local");
loadEnvFile(".env");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".glb": "model/gltf-binary",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

const API_ROUTES = {
  "/api/create-checkout": "./api/create-checkout.js",
  "/api/verify-payment": "./api/verify-payment.js",
  "/api/saspay-webhook": "./api/saspay-webhook.js",
  "/api/admin-auth": "./api/admin-auth.js",
  "/api/admin-store": "./api/admin-store.js",
  "/api/admin-upload": "./api/admin-upload.js",
  "/api/admin-orders": "./api/admin-orders.js",
  "/api/track-order": "./api/track-order.js",
  "/api/customer-auth": "./api/customer-auth.js",
  "/api/customer-orders": "./api/customer-orders.js"
};

const BLOCKED_STATIC_PREFIXES = [".", "api/", "api\\", "dev-server.mjs", "package.json", "vercel.json", "data/orders-status.json", "data/customers.enc"];
const PAYMENT_HTML_CSP =
  "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'self'";

function setStaticSecurityHeaders(res, relativePosixPath) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");

  if (
    relativePosixPath === "pages/panier.html" ||
    relativePosixPath === "pages/paiement-retour.html" ||
    relativePosixPath === "pages/admin.html" ||
    relativePosixPath === "pages/suivi.html" ||
    relativePosixPath === "pages/compte.html"
  ) {
    res.setHeader("Content-Security-Policy", PAYMENT_HTML_CSP);
    res.setHeader("Cache-Control", "no-store, max-age=0");
  }
  if (relativePosixPath === "pages/admin.html") {
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
}

function enhanceResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify(payload));
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Requête invalide");
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("URL malformée");
    return;
  }

  if (API_ROUTES[pathname]) {
    req.query = Object.fromEntries(url.searchParams.entries());
    enhanceResponse(res);
    try {
      const mod = await import(API_ROUTES[pathname]);
      await mod.default(req, res);
    } catch (error) {
      console.error(`Erreur API ${pathname} :`, error?.message || error);
      if (!res.headersSent) {
        res.status(500).json({ error: "Erreur interne du serveur." });
      }
    }
    return;
  }

  const rawRelative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolvedPath = path.resolve(__dirname, rawRelative);
  const safeRel = path.relative(__dirname, resolvedPath);
  const safeRelPosix = safeRel.split(path.sep).join("/");

  const hasDotSegment = safeRelPosix.split("/").some((segment) => segment.startsWith("."));
  const isBlocked =
    !safeRelPosix ||
    safeRelPosix.startsWith("..") ||
    path.isAbsolute(safeRel) ||
    hasDotSegment ||
    BLOCKED_STATIC_PREFIXES.some((prefix) => safeRelPosix === prefix || safeRelPosix.startsWith(prefix));

  if (isBlocked) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Accès refusé");
    return;
  }

  fs.stat(resolvedPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Fichier introuvable");
      return;
    }
    const ext = path.extname(resolvedPath).toLowerCase();
    setStaticSecurityHeaders(res, safeRelPosix);
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(resolvedPath).pipe(res);
  });
});

server.listen(PORT, () => {
  const hasKey = Boolean(process.env.SASPAY_SECRET_KEY);
  console.log(`YODO local server sécurisé prêt sur http://localhost:${PORT}`);
  console.log(`SasPay API configurée : ${hasKey ? "OUI" : "NON (ajoutez SASPAY_SECRET_KEY dans .env.local)"}`);
});
