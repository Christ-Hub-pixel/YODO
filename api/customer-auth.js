import {
  createAdminSessionCookie,
  getAdminConfig,
  verifyPasswordConstantTime
} from "./_admin.js";
import {
  clearCustomerSessionCookie,
  createCustomerSessionCookie,
  generateMatricule,
  hashCustomerPassword,
  loadCustomerVault,
  readCustomerSession,
  saveCustomerVault,
  toPublicCustomer,
  validateCustomerInput,
  verifyCustomerPassword
} from "./_customers.js";
import {
  MAX_JSON_BYTES,
  checkRateLimit,
  getClientIp,
  readJsonBody,
  setApiSecurityHeaders
} from "./_saspay.js";

export default async function handler(req, res) {
  setApiSecurityHeaders(res);

  if (req.method === "GET") {
    const session = readCustomerSession(req);
    if (!session) {
      return res.status(200).json({ authenticated: false, customer: null });
    }
    try {
      const { vault } = await loadCustomerVault();
      const customer = vault.customers[session.email];
      if (!customer || customer.matricule !== session.matricule) {
        res.setHeader("Set-Cookie", clearCustomerSessionCookie(req));
        return res.status(200).json({ authenticated: false, customer: null });
      }
      return res.status(200).json({
        authenticated: true,
        customer: toPublicCustomer(customer)
      });
    } catch {
      return res.status(200).json({ authenticated: false, customer: null });
    }
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearCustomerSessionCookie(req));
    return res.status(200).json({ authenticated: false });
  }

  const requestedWith = String(req.headers["x-requested-with"] || "").trim();
  if (requestedWith !== "YodoCustomer") {
    return res.status(403).json({ error: "En-tête de sécurité client manquant." });
  }

  const clientIp = getClientIp(req);

  if (req.method === "PATCH") {
    const session = readCustomerSession(req);
    if (!session) {
      return res.status(401).json({ error: "Veuillez vous connecter pour modifier votre profil." });
    }
    const rate = checkRateLimit(`cust-patch:${clientIp}`, 15, 60_000);
    if (!rate.allowed) {
      return res.status(429).json({ error: "Trop de modifications rapprochées. Patientez une minute." });
    }

    try {
      const body = await readJsonBody(req, MAX_JSON_BYTES);
      const { vault, keys, adminCfg } = await loadCustomerVault();
      const existing = vault.customers[session.email];
      if (!existing) {
        return res.status(404).json({ error: "Compte client introuvable." });
      }
      const validated = validateCustomerInput({
        name: body.name ?? existing.name,
        email: existing.email,
        phone: body.phone ?? existing.phone,
        address: body.address ?? existing.address,
        requirePassword: false
      });

      existing.name = validated.name;
      existing.phone = validated.phone;
      existing.address = validated.address;
      existing.updatedAt = new Date().toISOString();

      await saveCustomerVault(adminCfg, keys.encKey, vault, `customer: update profile ${existing.matricule}`);
      return res.status(200).json({
        ok: true,
        customer: toPublicCustomer(existing)
      });
    } catch (error) {
      return res.status(error?.statusCode || 400).json({
        error: error?.message || "Impossible de mettre à jour votre profil."
      });
    }
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  const rate = checkRateLimit(`cust-auth:${clientIp}`, 12, 10 * 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    return res.status(429).json({
      error: "Trop de tentatives. Veuillez patienter quelques minutes."
    });
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_JSON_BYTES);
  } catch {
    return res.status(400).json({ error: "Requête JSON invalide." });
  }

  const action = String(body?.action || "login").trim().toLowerCase();

  try {
    if (action === "login") {
      const identifier = String(body?.identifier || body?.email || "").trim();
      const password = String(body?.password || "");
      if (!identifier || !password) {
        return res.status(400).json({ error: "Saisissez votre e-mail (ou matricule) et votre mot de passe." });
      }

      // Seamless Admin login from /pages/compte.html FIRST (before loading customer vault)
      const adminCfgDirect = getAdminConfig();
      if (adminCfgDirect.configured) {
        const normalizeName = (val) =>
          String(val || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase();
        if (
          verifyPasswordConstantTime(normalizeName(identifier), normalizeName(adminCfgDirect.adminName)) &&
          verifyPasswordConstantTime(password, adminCfgDirect.password)
        ) {
          res.setHeader("Set-Cookie", createAdminSessionCookie(req, adminCfgDirect.signingKey));
          return res.status(200).json({
            authenticated: true,
            role: "admin",
            redirectTo: "admin.html"
          });
        }
      }

      const { vault, keys } = await loadCustomerVault();
      const lowerId = identifier.toLowerCase();
      const upperId = identifier.toUpperCase();
      const customer =
        vault.customers[lowerId] ||
        Object.values(vault.customers).find((c) => c.matricule === upperId) ||
        null;

      if (!customer || !verifyCustomerPassword(password, customer.passwordHash)) {
        return res.status(401).json({ error: "Identifiant ou mot de passe incorrect." });
      }

      res.setHeader("Set-Cookie", createCustomerSessionCookie(req, keys.sessionKey, customer));
      return res.status(200).json({
        authenticated: true,
        customer: toPublicCustomer(customer)
      });
    }

    if (action === "register") {
      const { vault, keys, adminCfg } = await loadCustomerVault();
      const validated = validateCustomerInput({
        name: body.name,
        email: body.email,
        phone: body.phone,
        address: body.address,
        password: body.password,
        requirePassword: true
      });

      if (vault.customers[validated.email]) {
        return res.status(409).json({
          error: "Un compte existe déjà avec cette adresse e-mail. Connectez-vous simplement."
        });
      }

      const matricule = generateMatricule(vault.customers);
      const newCustomer = {
        matricule,
        name: validated.name,
        email: validated.email,
        phone: validated.phone,
        address: validated.address,
        passwordHash: hashCustomerPassword(body.password),
        createdAt: new Date().toISOString()
      };

      vault.customers[validated.email] = newCustomer;
      await saveCustomerVault(adminCfg, keys.encKey, vault, `customer: register ${matricule}`);

      res.setHeader("Set-Cookie", createCustomerSessionCookie(req, keys.sessionKey, newCustomer));
      return res.status(201).json({
        authenticated: true,
        customer: toPublicCustomer(newCustomer)
      });
    }

    return res.status(400).json({ error: "Action inconnue." });
  } catch (error) {
    return res.status(error?.statusCode || 400).json({
      error: error?.message || "Impossible de traiter votre demande."
    });
  }
}
