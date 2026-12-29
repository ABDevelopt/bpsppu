import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { createBpsPpuClient, isValidVarId } from "../../lib/bps-client.js";
import { createAiInsightsService } from "../../lib/ai-insights.js";

export interface BpsPpuClient {
  getIndicators: () => Promise<{ ok: boolean; reason?: string; [k: string]: unknown }>;
  getTrend: (varId: string) => Promise<{ ok: boolean; reason?: string; [k: string]: unknown }>;
}

export interface AiInsightsService {
  getInsights: (opts?: { forceRefresh?: boolean }) => Promise<{ ok: boolean; reason?: string; [k: string]: unknown }>;
}

function loadEnvFile(envPath: string, allowedKeys: string[] | null = null): void {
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

let envLoaded = false;
function ensureEnvLoaded(): void {
  if (envLoaded) return;
  envLoaded = true;
  const cwd = process.cwd();
  loadEnvFile(path.join(cwd, ".env.local"));
  loadEnvFile(path.join(cwd, ".env"));
  const allstatsDir = path.resolve(cwd, "..", "website-bps");
  loadEnvFile(path.join(allstatsDir, ".env.local"), ["BPS_API_KEY"]);
  loadEnvFile(path.join(allstatsDir, ".env"), ["BPS_API_KEY"]);
}

interface RateRecord {
  start: number;
  count: number;
}

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 60;
const rateHits = new Map<string, RateRecord>();

export function checkRateLimit(request: NextRequest): NextResponse | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip =
    (forwarded ? forwarded.split(",")[0]?.trim() : "") ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown";
  const now = Date.now();
  const record = rateHits.get(ip);

  if (!record || now - record.start >= RATE_WINDOW_MS) {
    if (rateHits.size > 2000) rateHits.clear();
    rateHits.set(ip, { start: now, count: 1 });
    return null;
  }

  if (record.count >= RATE_MAX_REQUESTS) {
    const retryAfter = Math.ceil((RATE_WINDOW_MS - (now - record.start)) / 1000);
    return NextResponse.json(
      {
        ok: false,
        reason: "rate_limited",
        message: "Terlalu banyak permintaan. Tunggu sebentar sebelum memuat ulang.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfter),
        },
      }
    );
  }

  record.count += 1;
  return null;
}

const globalForPortal = globalThis as unknown as {
  __bpsPpuClient?: BpsPpuClient;
  __bpsPpuInsights?: AiInsightsService;
};

export function getBpsClient(): BpsPpuClient {
  ensureEnvLoaded();
  if (!globalForPortal.__bpsPpuClient) {
    globalForPortal.__bpsPpuClient = createBpsPpuClient({
      apiKey: process.env.BPS_API_KEY,
    }) as BpsPpuClient;
  }
  return globalForPortal.__bpsPpuClient;
}

export function getInsightsService(): AiInsightsService {
  ensureEnvLoaded();
  if (!globalForPortal.__bpsPpuInsights) {
    globalForPortal.__bpsPpuInsights = createAiInsightsService({
      bpsClient: getBpsClient(),
    }) as AiInsightsService;
  }
  return globalForPortal.__bpsPpuInsights;
}

export { isValidVarId };
