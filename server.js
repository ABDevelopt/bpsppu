// Keep native thread pools minimal on CloudLinux shared hosting (strict NPROC limits).
process.env.OMP_NUM_THREADS = process.env.OMP_NUM_THREADS || "1";
process.env.OPENBLAS_NUM_THREADS = process.env.OPENBLAS_NUM_THREADS || "1";
process.env.MKL_NUM_THREADS = process.env.MKL_NUM_THREADS || "1";

const dns = require("dns");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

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

if (require.main === module) {
  const next = require("next");
  const dev = process.env.NODE_ENV === "development";
  const hostname = process.env.HOSTNAME || "0.0.0.0";
  const port = Number.parseInt(process.env.PORT || "3001", 10);

  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();

  app
    .prepare()
    .then(() => {
      const server = http.createServer(async (req, res) => {
        try {
          await handle(req, res);
        } catch (err) {
          console.error("Unhandled request error:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "text/plain; charset=utf-8");
            res.end("Internal Server Error");
          }
        }
      });

      // Hardening against Slowloris and socket exhaustion (matches Allstats Desk)
      server.headersTimeout = 10_000;
      server.requestTimeout = 90_000;
      server.keepAliveTimeout = 5_000;
      server.maxHeadersCount = 64;

      let shuttingDown = false;
      const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`> Received ${signal}, shutting down BPS PPU Portal gracefully...`);

        const forceExitTimer = setTimeout(() => {
          console.error("> Graceful shutdown timed out, forcing exit.");
          if (typeof server.closeAllConnections === "function") {
            server.closeAllConnections();
          }
          process.exit(1);
        }, 5_000);
        if (typeof forceExitTimer.unref === "function") {
          forceExitTimer.unref();
        }

        server.close(async (closeErr) => {
          if (closeErr) {
            console.error("Error while closing HTTP server:", closeErr);
          }
          try {
            if (typeof app.close === "function") {
              await app.close();
            }
          } catch (appCloseErr) {
            console.error("Error while closing Next.js app:", appCloseErr);
          }
          clearTimeout(forceExitTimer);
          process.exit(closeErr ? 1 : 0);
        });

        if (typeof server.closeIdleConnections === "function") {
          server.closeIdleConnections();
        }
      };

      process.once("SIGTERM", () => shutdown("SIGTERM"));
      process.once("SIGINT", () => shutdown("SIGINT"));

      server.listen(port, hostname, () => {
        console.log(`> Portal BPS PPU ready on http://${hostname}:${port}`);
      });
    })
    .catch((err) => {
      console.error("Failed to prepare Next.js app:", err);
      process.exit(1);
    });
}

module.exports = { loadLocalEnv };
