import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  checkRateLimit,
  createSignedCheckoutToken,
  isTrustedSasPayCheckoutUrl,
  maskPhone,
  normalizeIvoryCoastPhone,
  sanitizePlainText,
  verifySignedCheckoutToken
} from "../api/_saspay.js";
import { verifyPasswordConstantTime } from "../api/_admin.js";
import {
  generateMatricule,
  hashCustomerPassword,
  validateCustomerInput,
  verifyCustomerPassword
} from "../api/_customers.js";
import { PRODUCTS } from "../js/products.js";
import checkoutHandler from "../api/create-checkout.js";
import webhookHandler from "../api/saspay-webhook.js";

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("normalizeIvoryCoastPhone accepts local and international formats", () => {
  assert.equal(normalizeIvoryCoastPhone("07 08 92 46 26"), "+2250708924626");
  assert.equal(normalizeIvoryCoastPhone("+225 05 04 80 29 22"), "+2250504802922");
  assert.equal(normalizeIvoryCoastPhone("002250102030405"), "+2250102030405");
  assert.equal(normalizeIvoryCoastPhone("2250708924626"), "+2250708924626");
  assert.equal(normalizeIvoryCoastPhone("invalid"), null);
  assert.equal(normalizeIvoryCoastPhone("1234"), null);
});

test("isTrustedSasPayCheckoutUrl allows only HTTPS saspay.me origins", () => {
  assert.equal(isTrustedSasPayCheckoutUrl("https://checkout.saspay.me/pay/123"), true);
  assert.equal(isTrustedSasPayCheckoutUrl("https://saspay.me/session/abc"), true);
  assert.equal(isTrustedSasPayCheckoutUrl("http://checkout.saspay.me/pay/123"), false);
  assert.equal(isTrustedSasPayCheckoutUrl("https://saspay.me.evil.com/pay/123"), false);
  assert.equal(isTrustedSasPayCheckoutUrl("javascript:alert(1)"), false);
});

test("signed checkout proof verifies intact tokens and rejects tampering", () => {
  const key = crypto.randomBytes(32);
  const token = createSignedCheckoutToken(key, {
    orderId: "YODO-20261223-ABCDEF",
    sessionId: "cs_test_123456",
    amount: 25000,
    currency: "XOF"
  });

  const ok = verifySignedCheckoutToken(key, token, {
    orderId: "YODO-20261223-ABCDEF",
    sessionId: "cs_test_123456",
    currency: "XOF"
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.expectedAmount, 25000);

  const wrongOrder = verifySignedCheckoutToken(key, token, {
    orderId: "YODO-20261223-000000",
    sessionId: "cs_test_123456",
    currency: "XOF"
  });
  assert.equal(wrongOrder.valid, false);

  const tampered = token.replace(".25000.", ".100.");
  const badAmount = verifySignedCheckoutToken(key, tampered, {
    orderId: "YODO-20261223-ABCDEF",
    sessionId: "cs_test_123456",
    currency: "XOF"
  });
  assert.equal(badAmount.valid, false);
});

test("sanitizePlainText removes control chars and angle brackets", () => {
  assert.equal(sanitizePlainText("  <script>alert(1)</script>\n  YODO  ", 50), "scriptalert(1)/script YODO");
  assert.equal(maskPhone("+2250708924626"), "+225****26");
});

test("checkRateLimit enforces max requests per window", () => {
  const key = `test-rl-${Date.now()}-${Math.random()}`;
  assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60_000).allowed, true);
  const third = checkRateLimit(key, 2, 60_000);
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
});

test("verifyPasswordConstantTime matches exact password only", () => {
  assert.equal(verifyPasswordConstantTime("StrongPass123!", "StrongPass123!"), true);
  assert.equal(verifyPasswordConstantTime("strongpass123!", "StrongPass123!"), false);
  assert.equal(verifyPasswordConstantTime("", "StrongPass123!"), false);
});

test("customer password hashing and verification use scrypt", () => {
  const hash = hashCustomerPassword("MonMotDePasse2026");
  assert.ok(hash.startsWith("scrypt:"));
  assert.equal(verifyCustomerPassword("MonMotDePasse2026", hash), true);
  assert.equal(verifyCustomerPassword("MauvaisMotDePasse", hash), false);
});

test("generateMatricule and validateCustomerInput enforce expected format", () => {
  const mat = generateMatricule({});
  assert.match(mat, /^YODO-CL-([0-9]{4}|[0-9A-F]{6})$/);

  const valid = validateCustomerInput({
    name: "Awa Koné",
    email: "AWA@EXAMPLE.COM",
    phone: "07 08 92 46 26",
    address: "Cocody Angré",
    password: "secretpassword"
  });
  assert.equal(valid.email, "awa@example.com");
  assert.equal(valid.phone, "+2250708924626");

  assert.throws(() =>
    validateCustomerInput({
      name: "Awa",
      email: "bad-email",
      phone: "07 08 92 46 26",
      password: "secretpassword"
    })
  );
});

test("vercel.json blocks sensitive files in /data with 403", () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
  assert.ok(Array.isArray(vercelCfg.routes));
  const blockRoute = vercelCfg.routes.find((r) => r.status === 403);
  assert.ok(blockRoute, "Missing 403 block route in vercel.json");
  const re = new RegExp(blockRoute.src);
  assert.equal(re.test("/data/customers.enc"), true);
  assert.equal(re.test("/data/orders-status.json"), true);
  assert.equal(re.test("/data/store-config.json"), false);
});

test("catalog products and store config have valid positive prices", () => {
  const storeCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "store-config.json"), "utf8"));
  assert.ok(Number.isSafeInteger(storeCfg.freeShippingThreshold) && storeCfg.freeShippingThreshold >= 0);

  const ids = Object.keys(PRODUCTS);
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const p = PRODUCTS[id];
    assert.equal(p.id, id);
    assert.ok(Number.isSafeInteger(p.price) && p.price >= 100, `Invalid price for ${id}`);
    assert.ok(Array.isArray(p.sizes) && p.sizes.length > 0, `Missing sizes for ${id}`);
    assert.ok(Array.isArray(p.colors) && p.colors.length > 0, `Missing colors for ${id}`);
  }
});

test("create-checkout rejects missing security header and unauthenticated requests", async () => {
  const reqNoHeader = {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json", "x-forwarded-for": "10.0.0.10" },
    socket: { remoteAddress: "10.0.0.10" },
    body: {}
  };
  const res1 = createMockRes();
  await checkoutHandler(reqNoHeader, res1);
  assert.equal(res1.statusCode, 403);

  const reqNoAuth = {
    method: "POST",
    headers: {
      host: "localhost:3000",
      "content-type": "application/json",
      "x-requested-with": "YodoCheckout",
      "x-forwarded-for": "10.0.0.11"
    },
    socket: { remoteAddress: "10.0.0.11" },
    body: {}
  };
  const res2 = createMockRes();
  await checkoutHandler(reqNoAuth, res2);
  assert.equal(res2.statusCode, 401);
  assert.equal(res2.body?.authRequired, true);
});

test("saspay-webhook fails closed without secret and rejects invalid HMAC signature", async () => {
  const prevSecret = process.env.SASPAY_WEBHOOK_SECRET;
  delete process.env.SASPAY_WEBHOOK_SECRET;

  try {
    const resNoSecret = createMockRes();
    await webhookHandler({
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.20" },
      socket: { remoteAddress: "10.0.0.20" },
      body: JSON.stringify({ event: "payment.paid" })
    }, resNoSecret);
    assert.equal(resNoSecret.statusCode, 503);

    process.env.SASPAY_WEBHOOK_SECRET = "whsec_test_secret_1234567890";
    const resBadSig = createMockRes();
    await webhookHandler({
      method: "POST",
      headers: {
        "x-forwarded-for": "10.0.0.21",
        "x-webhook-timestamp": String(Math.floor(Date.now() / 1000)),
        "x-webhook-signature": "0".repeat(64)
      },
      socket: { remoteAddress: "10.0.0.21" },
      body: JSON.stringify({ event: "payment.paid", data: { status: "PAID" } })
    }, resBadSig);
    assert.equal(resBadSig.statusCode, 401);
  } finally {
    if (prevSecret === undefined) delete process.env.SASPAY_WEBHOOK_SECRET;
    else process.env.SASPAY_WEBHOOK_SECRET = prevSecret;
  }
});
