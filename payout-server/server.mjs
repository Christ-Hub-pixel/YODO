import http from "node:http";
import webhookHandler from "../api/saspay-webhook.js";
import { verifyPasswordConstantTime } from "../api/_admin.js";

const PORT = Number(process.env.PORT || 8080);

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
  const url = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
  const pathname = url.pathname;

  if (pathname === "/health" || pathname === "/") {
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        ok: true,
        service: "yodo-payout-server",
        autoPayoutEnabled: String(process.env.AUTO_PAYOUT_ENABLED || "").toLowerCase() === "true"
      })
    );
    return;
  }

  // Protected helper endpoint so the owner can easily see this server's outbound IP for SasPay whitelist
  if (pathname === "/my-ip" && req.method === "GET") {
    const adminPassword = (process.env.ADMIN_PASSWORD || "").trim();
    const provided = String(req.headers["x-admin-password"] || url.searchParams.get("token") || "").trim();
    if (!adminPassword || !provided || !verifyPasswordConstantTime(provided, adminPassword)) {
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Non autorisé." }));
      return;
    }
    try {
      const ipRes = await fetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(5000) });
      const data = await ipRes.json();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ outboundIp: data.ip, note: "Ajoutez cette IP dans SasPay -> Développeur -> Whitelist IP" }));
    } catch {
      res.writeHead(502, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Impossible de déterminer l'IP sortante." }));
    }
    return;
  }

  if (pathname === "/api/saspay-webhook" || pathname === "/webhooks/saspay") {
    req.query = Object.fromEntries(url.searchParams.entries());
    enhanceResponse(res);
    try {
      await webhookHandler(req, res);
    } catch (err) {
      console.error("[YODO Payout Server Error]", err?.message || err);
      if (!res.headersSent) {
        res.status(500).json({ error: "Erreur interne du serveur de reversement." });
      }
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "Route introuvable." }));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`YODO Payout Server prêt sur le port ${PORT}`);
});
