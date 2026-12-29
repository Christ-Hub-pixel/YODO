import crypto from "node:crypto";
import { getAdminConfig, readRepoFile, writeRepoFile } from "./_admin.js";
import {
  getSiteOrigin,
  normalizeIvoryCoastPhone,
  parseCookies,
  sanitizePlainText
} from "./_saspay.js";

const CUSTOMERS_FILE = "data/customers.enc";
const CUSTOMER_COOKIE_NAME = "yodo_customer_session";
const CUSTOMER_SESSION_TTL = 30 * 24 * 60 * 60; // 30 days
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function deriveKeyPair(rawSecret) {
  const encKey = crypto.createHmac("sha256", rawSecret).update("yodo.customers.aes256gcm.v1").digest();
  const sessionKey = crypto.createHmac("sha256", rawSecret).update("yodo.customers.session.v1").digest();
  return { encKey, sessionKey };
}

function getAllCandidateCryptoKeys() {
  // Prioritize stable app/admin secrets over SASPAY_SECRET_KEY so rotating payment keys
  // never invalidates the encrypted customer vault (data/customers.enc).
  const rawSecrets = [
    (process.env.CUSTOMER_ENC_KEY || "").trim(),
    (process.env.ADMIN_SESSION_SECRET || "").trim(),
    (process.env.ADMIN_PASSWORD || "").trim(),
    (process.env.SASPAY_SECRET_KEY || "").trim()
  ].filter((s, idx, arr) => s.length >= 6 && arr.indexOf(s) === idx);

  return rawSecrets.map(deriveKeyPair);
}

function getCustomerCryptoKeys() {
  const candidates = getAllCandidateCryptoKeys();
  return candidates.length > 0 ? candidates[0] : null;
}

function encryptVault(encKey, dataObj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const plaintext = Buffer.from(JSON.stringify(dataObj), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}\n`;
}

function decryptVault(encKey, rawText) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return { customers: {} };
  const parts = trimmed.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Format du coffre clients invalide.");
  }
  const iv = Buffer.from(parts[1], "hex");
  const authTag = Buffer.from(parts[2], "hex");
  const ciphertext = Buffer.from(parts[3], "hex");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(decrypted);
  return parsed && typeof parsed.customers === "object" ? parsed : { customers: {} };
}

export function hashCustomerPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyCustomerPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexHash, "hex");
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function generateMatricule(existingCustomers) {
  const used = new Set(Object.values(existingCustomers || {}).map((c) => c.matricule));
  for (let i = 0; i < 20; i++) {
    const num = crypto.randomInt(1000, 9999);
    const candidate = `YODO-CL-${num}`;
    if (!used.has(candidate)) return candidate;
  }
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `YODO-CL-${hex}`;
}

export async function loadCustomerVault() {
  const candidates = getAllCandidateCryptoKeys();
  if (candidates.length === 0) {
    const err = new Error("Configuration cryptographique clients indisponible côté serveur.");
    err.statusCode = 503;
    throw err;
  }
  const keys = candidates[0];
  const adminCfg = getAdminConfig();
  const file = await readRepoFile(adminCfg, CUSTOMERS_FILE);
  if (!file.exists || !String(file.content || "").trim()) {
    return { vault: { customers: {} }, keys, adminCfg };
  }

  for (const candidate of candidates) {
    try {
      const vault = decryptVault(candidate.encKey, file.content);
      return { vault, keys, adminCfg };
    } catch {
      // Try next candidate key (supports seamless migration after key rotation)
    }
  }

  // All configured keys failed (orphaned vault from a previously deleted key):
  // degrade cleanly instead of leaking a raw crypto authentication error to users.
  console.warn("[Customer Vault] Could not decrypt existing customers.enc with current keys; starting fresh.");
  return { vault: { customers: {} }, keys, adminCfg };
}

export async function saveCustomerVault(adminCfg, encKey, vault, commitMessage) {
  const encrypted = encryptVault(encKey, vault);
  return writeRepoFile(adminCfg, CUSTOMERS_FILE, encrypted, commitMessage);
}

export function createCustomerSessionCookie(req, sessionKey, customer) {
  const exp = Math.floor(Date.now() / 1000) + CUSTOMER_SESSION_TTL;
  const payloadObj = {
    m: customer.matricule,
    e: customer.email,
    exp
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", sessionKey).update(payloadB64).digest("hex");
  const token = `${payloadB64}.${sig}`;

  const isSecure = getSiteOrigin(req).startsWith("https://");
  const attrs = [
    `${CUSTOMER_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/api/",
    `Max-Age=${CUSTOMER_SESSION_TTL}`,
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (isSecure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearCustomerSessionCookie(req) {
  const isSecure = getSiteOrigin(req).startsWith("https://");
  const attrs = [
    `${CUSTOMER_COOKIE_NAME}=`,
    "Path=/api/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax"
  ];
  if (isSecure) attrs.push("Secure");
  return attrs.join("; ");
}

export function readCustomerSession(req) {
  const keys = getCustomerCryptoKeys();
  if (!keys) return null;
  const cookies = parseCookies(req);
  const raw = String(cookies[CUSTOMER_COOKIE_NAME] || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) return null;

  const [payloadB64, sigHex] = parts;
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return null;

  const expectedSig = crypto.createHmac("sha256", keys.sessionKey).update(payloadB64).digest();
  const actualSig = Buffer.from(sigHex, "hex");
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (!parsed?.m || !parsed?.e || !Number.isSafeInteger(parsed.exp)) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return { matricule: String(parsed.m), email: String(parsed.e) };
  } catch {
    return null;
  }
}

export function toPublicCustomer(customer) {
  return {
    matricule: customer.matricule,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    address: customer.address || "",
    createdAt: customer.createdAt || null
  };
}

export function validateCustomerInput({ name, email, phone, address, password, requirePassword = true }) {
  const cleanName = sanitizePlainText(name, 80);
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanPhone = normalizeIvoryCoastPhone(phone);
  const cleanAddress = sanitizePlainText(address, 160);

  if (cleanName.length < 2) throw new Error("Veuillez indiquer votre nom complet.");
  if (cleanEmail.length > 120 || !EMAIL_REGEX.test(cleanEmail)) {
    throw new Error("Veuillez saisir une adresse e-mail valide.");
  }
  if (!cleanPhone) {
    throw new Error("Veuillez saisir un numéro Mobile Money valide (ex : 07 08 92 46 26).");
  }
  if (requirePassword && String(password || "").length < 6) {
    throw new Error("Choisissez un mot de passe d'au moins 6 caractères.");
  }

  return {
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    address: cleanAddress
  };
}
