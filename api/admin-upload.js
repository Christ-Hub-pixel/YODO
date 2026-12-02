import crypto from "node:crypto";
import { requireAdminRequest, writeRepoFile } from "./_admin.js";
import { readJsonBody } from "./_saspay.js";

const MAX_UPLOAD_REQUEST_BYTES = 4.5 * 1024 * 1024; // ~3MB binary after base64 overhead
const MAX_IMAGE_BINARY_BYTES = 3 * 1024 * 1024;

function detectImageTypeByMagicBytes(buf) {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

function sanitizeSlug(raw) {
  const cleaned = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return cleaned || "nouveau-produit";
}

export default async function handler(req, res) {
  const adminConfig = requireAdminRequest(req, res, { requireMutationHeader: true, maxPerMin: 20 });
  if (!adminConfig) return;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Méthode non autorisée." });
  }

  let body;
  try {
    body = await readJsonBody(req, MAX_UPLOAD_REQUEST_BYTES);
  } catch (err) {
    if (err?.statusCode === 413) {
      return res.status(413).json({ error: "Image trop lourde (3 Mo maximum)." });
    }
    return res.status(400).json({ error: "Requête d'upload invalide." });
  }

  const dataUrl = String(body?.dataUrl || "");
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: "Format non supporté. Utilisez uniquement JPG, PNG ou WebP." });
  }

  const binary = Buffer.from(match[2], "base64");
  if (binary.length === 0 || binary.length > MAX_IMAGE_BINARY_BYTES) {
    return res.status(413).json({ error: "Image trop lourde (3 Mo maximum)." });
  }

  const verified = detectImageTypeByMagicBytes(binary);
  if (!verified) {
    return res.status(400).json({ error: "Fichier image invalide ou corrompu (signature binaire non reconnue)." });
  }

  const slug = sanitizeSlug(body?.productSlug);
  const rand = crypto.randomBytes(3).toString("hex");
  const filename = `view-${Date.now()}-${rand}.${verified.ext}`;
  const relativeImagePath = `products/${slug}/${filename}`;
  const repoPath = `assets/images/${relativeImagePath}`;

  try {
    const writeRes = await writeRepoFile(
      adminConfig,
      repoPath,
      binary,
      `admin: upload product image ${relativeImagePath}`
    );

    return res.status(200).json({
      ok: true,
      imagePath: relativeImagePath,
      previewUrl: `../assets/images/${relativeImagePath}`,
      ...writeRes
    });
  } catch (error) {
    return res.status(error?.statusCode || 500).json({
      error: error?.message || "Impossible d'enregistrer l'image."
    });
  }
}
