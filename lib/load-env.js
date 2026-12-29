const fs = require("fs");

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
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!val) continue;
    if (key && (!(key in process.env) || !String(process.env[key] || "").trim())) {
      process.env[key] = val;
    }
  }
}

module.exports = { loadLocalEnv };
