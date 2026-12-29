const dns = require("dns");
const fs = require("fs");
const net = require("net");
const path = require("path");
const express = require("express");
const { createBpsPpuClient, isValidVarId } = require("./lib/bps-client");
const { createAiInsightsService } = require("./lib/ai-insights");

// Shared hosting (cPanel/CloudLinux) often drops IPv6 egress; prefer IPv4 first.
if (typeof dns.setDefaultResultOrder === "function") {
  dns.setDefaultResultOrder("ipv4first");
}
if (typeof net.setDefaultAutoSelectFamily === "function") {
  net.setDefaultAutoSelectFamily(false);
}

function loadLocalEnv(envPath, allowedKeys = null) {
  if (!fs.existsSync(envPath)) return;
  const allowed = allowedKeys ? new Set(allowedKeys) : null;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (allowed && !allowed.has(key)) continue;
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!val) continue;
    if (key && (!(key in process.env) || !String(process.env[key] || "").trim())) {
      process.env[key] = val;
    }
  }
}

loadLocalEnv(path.join(__dirname, ".env.local"));
loadLocalEnv(path.join(__dirname, ".env"));
const allstatsDir = path.resolve(__dirname, "..", "website-bps");
loadLocalEnv(path.join(allstatsDir, ".env.local"), ["BPS_API_KEY"]);
loadLocalEnv(path.join(allstatsDir, ".env"), ["BPS_API_KEY"]);

function createRateLimiter({ windowMs = 60_000, maxRequests = 60 } = {}) {
  const hits = new Map();
  return function rateLimit(req, res, next) {
    const ip = String(req.ip || req.socket?.remoteAddress || "unknown");
    const now = Date.now();
    const record = hits.get(ip);

    if (!record || now - record.start >= windowMs) {
      if (hits.size > 2000) hits.clear();
      hits.set(ip, { start: now, count: 1 });
      return next();
    }

    if (record.count >= maxRequests) {
      res.setHeader("Retry-After", String(Math.ceil((windowMs - (now - record.start)) / 1000)));
      return res.status(429).json({
        ok: false,
        reason: "rate_limited",
        message: "Terlalu banyak permintaan. Tunggu sebentar sebelum memuat ulang.",
      });
    }

    record.count += 1;
    return next();
  };
}

function createApp(options = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  const bpsClient =
    options.bpsClient ||
    createBpsPpuClient({
      apiKey: options.apiKey ?? process.env.BPS_API_KEY,
    });

  const insightsService =
    options.insightsService ||
    createAiInsightsService({
      bpsClient,
      geminiApiKey: options.geminiApiKey,
    });

  // Security headers (Referrer-Policy enables trusted Allstats Desk handoff)
  app.use((req, res, next) => {
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self' https://searchengine.bpsppu.com",
      ].join("; ")
    );
    next();
  });

  const apiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60 });

  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      app: "BPS PPU Web Portal",
      domain: "6409",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/api/ppu/indicators", apiLimiter, async (req, res) => {
    const result = await bpsClient.getIndicators();
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    if (!result.ok && result.reason === "upstream_error") {
      return res.status(502).json(result);
    }
    return res.json(result);
  });

  app.get("/api/ppu/insights", apiLimiter, async (req, res) => {
    const forceRefresh = req.query.refresh === "1";
    const result = await insightsService.getInsights({ forceRefresh });
    if (forceRefresh) {
      res.setHeader("Cache-Control", "no-store");
    } else {
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    }
    if (!result.ok) {
      return res.status(503).json(result);
    }
    return res.json(result);
  });

  app.get("/api/ppu/trend/:varId", apiLimiter, async (req, res) => {
    const varId = String(req.params.varId || "").trim();
    if (!isValidVarId(varId)) {
      return res.status(400).json({
        ok: false,
        reason: "invalid_var_id",
        message: "Kode variabel indikator harus berupa angka.",
      });
    }
    const result = await bpsClient.getTrend(varId);
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    if (!result.ok && result.reason === "upstream_error") {
      return res.status(502).json(result);
    }
    return res.json(result);
  });

  app.get("/api/ppu/insights", apiLimiter, async (req, res) => {
    const forceRefresh = req.query.refresh === "1";
    const result = await insightsService.getInsights({ forceRefresh });
    if (forceRefresh) {
      res.setHeader("Cache-Control", "no-store");
    } else {
      res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600");
    }
    if (!result.ok) {
      return res.status(503).json(result);
    }
    return res.json(result);
  });

  const publicDir = path.join(__dirname, "public");
  app.use(
    express.static(publicDir, {
      maxAge: "1h",
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    })
  );

  app.get("*", (req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  return app;
}

if (require.main === module) {
  const PORT = Number.parseInt(process.env.PORT || "3000", 10);
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Portal BPS PPU aktif di http://localhost:${PORT}`);
  });
}

module.exports = { createApp, loadLocalEnv };
