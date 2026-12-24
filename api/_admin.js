import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  UPSTREAM_TIMEOUT_MS,
  checkRateLimit,
  getClientIp,
  getSiteOrigin,
  parseCookies,
  setApiSecurityHeaders
} from "./_saspay.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");

const ADMIN_COOKIE_NAME = "yodo_admin_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const SAFE_REPO_REGEX = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const SAFE_BRANCH_REGEX = /^[a-zA-Z0-9_./-]{1,64}$/;

export function getAdminConfig() {
  const adminName = (process.env.ADMIN_NAME || "").trim();
  const password = (process.env.ADMIN_PASSWORD || "").trim();
  const rawSecret =
    (process.env.ADMIN_SESSION_SECRET || "").trim() ||
    (process.env.SASPAY_SECRET_KEY || "").trim() ||
    password;

  const signingKey = rawSecret
    ? crypto.createHmac("sha256", rawSecret).update("yodo.admin.session.v1").digest()
    : null;

  const githubToken = (process.env.GITHUB_TOKEN || "").trim();
  const githubRepo = (process.env.GITHUB_REPO || "Christ-Hub-pixel/YODO").trim();
  const githubBranch = (process.env.GITHUB_BRANCH || "main").trim();

  const githubReady =
    Boolean(githubToken) &&
    SAFE_REPO_REGEX.test(githubRepo) &&
    SAFE_BRANCH_REGEX.test(githubBranch);

  const isVercel = Boolean(process.env.VERCEL);

  return {
    configured: adminName.length >= 2 && password.length >= 6 && Boolean(signingKey),
    adminName,
    password,
    signingKey,
    githubReady,
    githubToken,
    githubRepo,
    githubBranch,
    storageMode: githubReady ? "github" : isVercel ? "readonly" : "local"
  };
}

export function verifyPasswordConstantTime(candidate, expected) {
  const a = crypto.createHash("sha256").update(String(candidate || "")).digest();
  const b = crypto.createHash("sha256").update(String(expected || "")).digest();
  return crypto.timingSafeEqual(a, b);
}

export function createAdminSessionCookie(req, signingKey) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `admin.${exp}.${nonce}`;
  const sig = crypto.createHmac("sha256", signingKey).update(payload).digest("hex");
  const token = `${payload}.${sig}`;

  const isSecure = getSiteOrigin(req).startsWith("https://");
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/api/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Strict"
  ];
  if (isSecure) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearAdminSessionCookie(req) {
  const isSecure = getSiteOrigin(req).startsWith("https://");
  const attrs = [
    `${ADMIN_COOKIE_NAME}=`,
    "Path=/api/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Strict"
  ];
  if (isSecure) attrs.push("Secure");
  return attrs.join("; ");
}

export function isAdminAuthenticated(req, signingKey) {
  if (!signingKey) return false;
  const cookies = parseCookies(req);
  const raw = String(cookies[ADMIN_COOKIE_NAME] || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 4) return false;

  const [role, expStr, nonce, sigHex] = parts;
  if (role !== "admin" || !/^[0-9a-f]{24}$/.test(nonce) || !/^[0-9a-f]{64}$/i.test(sigHex)) {
    return false;
  }

  const exp = Number(expStr);
  if (!Number.isSafeInteger(exp) || Math.floor(Date.now() / 1000) > exp) {
    return false;
  }

  const payload = `${role}.${exp}.${nonce}`;
  const expectedSig = crypto.createHmac("sha256", signingKey).update(payload).digest();
  const actualSig = Buffer.from(sigHex, "hex");
  return actualSig.length === expectedSig.length && crypto.timingSafeEqual(actualSig, expectedSig);
}

export function requireAdminRequest(req, res, { requireMutationHeader = false, maxPerMin = 60 } = {}) {
  setApiSecurityHeaders(res);

  const clientIp = getClientIp(req);
  const rate = checkRateLimit(`admin:${clientIp}`, maxPerMin, 60_000);
  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSec));
    res.status(429).json({ error: "Trop de requêtes admin. Patientez quelques secondes." });
    return null;
  }

  const config = getAdminConfig();
  if (!config.configured) {
    res.status(503).json({
      error: "Espace admin non configuré : définissez ADMIN_PASSWORD (6 caractères min.) dans .env.local ou Vercel."
    });
    return null;
  }

  if (requireMutationHeader) {
    const requestedWith = String(req.headers["x-requested-with"] || "").trim();
    if (requestedWith !== "YodoAdmin") {
      res.status(403).json({ error: "En-tête de sécurité admin manquant." });
      return null;
    }
    const secFetchSite = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
      res.status(403).json({ error: "Requête inter-site refusée." });
      return null;
    }
  }

  if (!isAdminAuthenticated(req, config.signingKey)) {
    res.status(401).json({ error: "Session expirée ou non authentifiée." });
    return null;
  }

  return config;
}

function assertSafeRepoPath(repoRelativePath) {
  const normalized = String(repoRelativePath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || normalized.split("/").some((s) => s.startsWith("."))) {
    throw new Error("Chemin de fichier non autorisé.");
  }
  const abs = path.resolve(REPO_ROOT, normalized);
  const rel = path.relative(REPO_ROOT, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Chemin hors du dépôt.");
  }
  return { normalized, abs };
}

export async function readRepoFile(config, repoRelativePath) {
  const { normalized, abs } = assertSafeRepoPath(repoRelativePath);

  if (config.githubReady) {
    const url = `https://api.github.com/repos/${config.githubRepo}/contents/${normalized}?ref=${encodeURIComponent(config.githubBranch)}`;
    const response = await fetch(url, {
      headers: {
        "Authorization": `Bearer ${config.githubToken}`,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "YODO-Admin"
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    if (response.status === 404) {
      return { exists: false, content: "", sha: null };
    }
    if (!response.ok) {
      throw new Error(`Lecture GitHub impossible (${response.status}).`);
    }
    const data = await response.json();
    const content = Buffer.from(String(data.content || "").replace(/\n/g, ""), "base64").toString("utf8");
    return { exists: true, content, sha: data.sha || null };
  }

  try {
    const content = await fs.readFile(abs, "utf8");
    return { exists: true, content, sha: null };
  } catch (err) {
    if (err?.code === "ENOENT") return { exists: false, content: "", sha: null };
    throw err;
  }
}

export async function writeRepoFile(config, repoRelativePath, contentOrBuffer, commitMessage) {
  const { normalized, abs } = assertSafeRepoPath(repoRelativePath);
  const isBuffer = Buffer.isBuffer(contentOrBuffer);

  if (config.storageMode === "readonly") {
    const err = new Error(
      "Mode lecture seule sur Vercel : ajoutez GITHUB_TOKEN dans Vercel → Settings → Environment Variables pour publier automatiquement vos modifications."
    );
    err.statusCode = 503;
    throw err;
  }

  if (config.githubReady) {
    const existing = await readRepoFile(config, normalized).catch(() => ({ exists: false, sha: null }));
    const base64Content = isBuffer
      ? contentOrBuffer.toString("base64")
      : Buffer.from(String(contentOrBuffer), "utf8").toString("base64");

    const url = `https://api.github.com/repos/${config.githubRepo}/contents/${normalized}`;
    const body = {
      message: commitMessage || `admin: update ${normalized}`,
      content: base64Content,
      branch: config.githubBranch,
      ...(existing.sha ? { sha: existing.sha } : {})
    };

    const response = await fetch(url, {
      method: "PUT",
      headers: {
        "Authorization": `Bearer ${config.githubToken}`,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "YODO-Admin"
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data?.message || `Écriture GitHub refusée (${response.status}).`);
      err.statusCode = response.status === 401 || response.status === 403 ? 502 : response.status;
      throw err;
    }

    return {
      storageMode: "github",
      commitSha: data?.commit?.sha || null,
      path: normalized
    };
  }

  await fs.mkdir(path.dirname(abs), { recursive: true });
  if (isBuffer) {
    await fs.writeFile(abs, contentOrBuffer);
  } else {
    await fs.writeFile(abs, String(contentOrBuffer), "utf8");
  }
  return { storageMode: "local", commitSha: null, path: normalized };
}
