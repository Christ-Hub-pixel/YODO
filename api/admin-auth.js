import {
  clearAdminSessionCookie,
  createAdminSessionCookie,
  getAdminConfig,
  isAdminAuthenticated,
  verifyPasswordConstantTime
} from "./_admin.js";
import {
  MAX_JSON_BYTES,
  checkRateLimit,
  getClientIp,
  readJsonBody,
  setApiSecurityHeaders
} from "./_saspay.js";

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  const config = getAdminConfig();

  if (req.method === "GET") {
    const authenticated = config.configured && isAdminAuthenticated(req, config.signingKey);
    return res.status(200).json({
      authenticated,
      configured: config.configured,
      adminName: authenticated ? config.adminName : null,
      storageMode: config.storageMode,
      githubRepo: config.githubRepo
    });
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearAdminSessionCookie(req));
    return res.status(200).json({ authenticated: false });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const requestedWith = String(req.headers["x-requested-with"] || "").trim();
  if (requestedWith !== "YodoAdmin") {
    return res.status(403).json({ error: "En-tête de sécurité manquant." });
  }

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`admin-login:${clientIp}`, 5, 15 * 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      error: "Trop de tentatives de connexion. Réessayez dans 15 minutes."
    });
  }

  if (!config.configured) {
    return res.status(503).json({
      error: "Définissez ADMIN_PASSWORD (6 caractères min.) dans .env.local ou Vercel pour activer l'espace admin."
    });
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_JSON_BYTES);
  } catch {
    return res.status(400).json({ error: "Requête JSON invalide." });
  }

  const normalizeName = (val) =>
    String(val || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const candidateName = normalizeName(body?.name);
  const expectedName = normalizeName(config.adminName);
  const password = String(body?.password || "");

  if (
    !candidateName ||
    !password ||
    !verifyPasswordConstantTime(candidateName, expectedName) ||
    !verifyPasswordConstantTime(password, config.password)
  ) {
    return res.status(401).json({ error: "Nom ou mot de passe incorrect." });
  }

  res.setHeader("Set-Cookie", createAdminSessionCookie(req, config.signingKey));
  return res.status(200).json({
    authenticated: true,
    adminName: config.adminName,
    storageMode: config.storageMode,
    githubRepo: config.githubRepo
  });
}
