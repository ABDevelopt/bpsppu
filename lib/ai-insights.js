const DEFAULT_GEMINI_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite"];
const DEFAULT_INSIGHTS_TTL_MS = 30 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 60 * 1000;
const REQUEST_TIMEOUT_MS = 12_000;

function sanitizeNoEmDash(text) {
  return String(text || "")
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function formatNumId(val, maxDecimals = 2) {
  if (typeof val !== "number" || !Number.isFinite(val)) return "-";
  const decimals = Math.abs(val) >= 100 ? 0 : maxDecimals;
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: decimals === 0 ? 0 : Math.min(2, decimals),
    maximumFractionDigits: decimals,
  }).format(val);
}

function summarizeSeriesStats(item, points) {
  const cleanPoints = Array.isArray(points)
    ? points.filter((p) => p && typeof p.value === "number" && Number.isFinite(p.value))
    : [];

  if (cleanPoints.length < 2) {
    return {
      title: item.title,
      varId: item.varId,
      unit: item.unit || "",
      latestYear: item.period || "",
      latestValue: item.value,
      prevYear: null,
      prevValue: null,
      yoyDiff: null,
      firstYear: cleanPoints[0]?.year || null,
      firstValue: cleanPoints[0]?.value ?? null,
      multiYearDiff: null,
      points: cleanPoints,
    };
  }

  const first = cleanPoints[0];
  const prev = cleanPoints[cleanPoints.length - 2];
  const curr = cleanPoints[cleanPoints.length - 1];
  return {
    title: item.title,
    varId: item.varId,
    unit: item.unit || "",
    latestYear: curr.year,
    latestValue: curr.value,
    prevYear: prev.year,
    prevValue: prev.value,
    yoyDiff: Number((curr.value - prev.value).toFixed(2)),
    firstYear: first.year,
    firstValue: first.value,
    multiYearDiff: Number((curr.value - first.value).toFixed(2)),
    points: cleanPoints,
  };
}

function findMetric(seriesList, pattern) {
  return seriesList.find((s) => pattern.test(String(s.title || ""))) || null;
}

function buildStatisticalFallback(seriesList) {
  const ipm = findMetric(seriesList, /pembangunan manusia|\bipm\b/i);
  const pdrb = findMetric(seriesList, /pdrb|pertumbuhan ekonomi/i);
  const miskin = findMetric(seriesList, /persentase.*miskin/i);
  const tpt = findMetric(seriesList, /pengangguran|\btpt\b/i);

  const summaryBits = [];
  if (ipm) {
    summaryBits.push(`Kualitas hidup warga terus membaik dengan IPM ${formatNumId(ipm.latestValue)} pada ${ipm.latestYear}.`);
  }
  if (pdrb && miskin) {
    summaryBits.push(
      `Ekonomi tetap tumbuh positif ${formatNumId(pdrb.latestValue)}% dan tingkat kemiskinan berada di ${formatNumId(miskin.latestValue)}%.`
    );
  } else if (pdrb) {
    summaryBits.push(`Ekonomi daerah tercatat tumbuh ${formatNumId(pdrb.latestValue)}% pada ${pdrb.latestYear}.`);
  }

  const highlights = [];
  if (ipm) {
    const spanText =
      ipm.multiYearDiff !== null && ipm.firstYear
        ? `Naik ${formatNumId(ipm.multiYearDiff)} poin sejak ${ipm.firstYear} hingga ${ipm.latestYear}.`
        : `Mencapai ${formatNumId(ipm.latestValue)} poin pada ${ipm.latestYear}.`;
    highlights.push({ topic: "Kualitas Hidup", text: spanText });
  }
  if (pdrb) {
    const economyText =
      pdrb.yoyDiff !== null && pdrb.yoyDiff < 0
        ? `Tumbuh ${formatNumId(pdrb.latestValue)}% pada ${pdrb.latestYear}, lebih landai dari lonjakan ${pdrb.prevYear}.`
        : `Tumbuh ${formatNumId(pdrb.latestValue)}% pada ${pdrb.latestYear}.`;
    highlights.push({
      topic: "Ekonomi Daerah",
      text: economyText,
    });
  }
  if (miskin || tpt) {
    const socialBits = [];
    if (miskin) socialBits.push(`kemiskinan ${formatNumId(miskin.latestValue)}%`);
    if (tpt) socialBits.push(`pengangguran ${formatNumId(tpt.latestValue)}%`);
    highlights.push({
      topic: "Sosial & Kerja",
      text: `Pada ${miskin?.latestYear || tpt?.latestYear || "tahun terbaru"}, ${socialBits.join(" dan ")}.`,
    });
  }

  return {
    mode: "statistical",
    headline: "Gambaran Singkat Kondisi PPU",
    summary: sanitizeNoEmDash(
      summaryBits.join(" ") ||
        "Ringkasan perkembangan kondisi sosial ekonomi Penajam Paser Utara tersedia dari data resmi terbaru."
    ),
    highlights: highlights.slice(0, 3).map((h) => ({
      topic: sanitizeNoEmDash(h.topic),
      text: sanitizeNoEmDash(h.text),
    })),
    followUps: [
      "Tren IPM dan kemiskinan PPU",
      "Pendorong ekonomi PPU 2025",
    ],
  };
}

function buildGeminiPrompt(seriesList) {
  const dataset = seriesList.map((s) => ({
    indikator: s.title,
    satuan: s.unit,
    nilaiTerbaru: s.latestValue,
    tahunTerbaru: s.latestYear,
    perubahanYoY: s.yoyDiff,
    seriTahunan: s.points.map((p) => ({ tahun: p.year, nilai: p.value })),
  }));

  return [
    "Anda adalah penyampai informasi publik BPS Kabupaten Penajam Paser Utara untuk pembaca umum.",
    "Tugas: tulis ringkasan yang ringan, jelas, dan mudah dipahami orang awam dari data indikator berikut.",
    "Aturan mutlak:",
    "1. Gunakan HANYA angka dan tahun pada data JSON di bawah. Jangan mengarang angka atau proyeksi.",
    "2. Hindari istilah teknis/singkatan seperti ADHK, p.p., TPT, atau kode domain. Pakai bahasa sehari-hari (mis. pertumbuhan ekonomi, pengangguran).",
    "3. Dilarang memakai em dash atau en dash.",
    "4. Kembalikan JSON persis berformat:",
    '{"headline":"...","summary":"...","highlights":[{"topic":"...","text":"..."}],"followUps":["...","..."]}',
    "5. Panjang: headline max 5 kata; summary 1-2 kalimat singkat max 32 kata; highlights tepat 3 poin singkat (topic max 3 kata, text max 12 kata); followUps 2 topik singkat 3-5 kata.",
    "",
    `Data: ${JSON.stringify(dataset)}`,
  ].join("\n");
}

function extractGeminiJson(rawText) {
  const cleaned = String(rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!parsed || typeof parsed.summary !== "string" || !parsed.summary.trim()) {
    throw new Error("Invalid Gemini insight payload");
  }

  const highlights = Array.isArray(parsed.highlights)
    ? parsed.highlights
        .filter((h) => h && typeof h.topic === "string" && typeof h.text === "string")
        .slice(0, 3)
        .map((h) => ({
          topic: sanitizeNoEmDash(h.topic).slice(0, 60),
          text: sanitizeNoEmDash(h.text).slice(0, 220),
        }))
    : [];

  const followUps = Array.isArray(parsed.followUps)
    ? parsed.followUps
        .filter((q) => typeof q === "string" && q.trim())
        .slice(0, 2)
        .map((q) => sanitizeNoEmDash(q).slice(0, 120))
    : [];

  return {
    mode: "gemini",
    headline: sanitizeNoEmDash(parsed.headline || "Insight Indikator Strategis PPU").slice(0, 90),
    summary: sanitizeNoEmDash(parsed.summary).slice(0, 480),
    highlights,
    followUps,
  };
}

function collectGeminiKeys(options = {}) {
  const raw = [
    options.geminiApiKey,
    ...(Array.isArray(options.geminiApiKeys) ? options.geminiApiKeys : []),
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
  ];
  const seen = new Set();
  const keys = [];
  for (const k of raw) {
    const trimmed = String(k || "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
  }
  return keys;
}

function createAiInsightsService(options = {}) {
  const bpsClient = options.bpsClient;
  if (!bpsClient) {
    throw new Error("bpsClient is required");
  }
  const fetchImpl = options.fetchImpl || fetch;
  const ttlMs = typeof options.ttlMs === "number" ? options.ttlMs : DEFAULT_INSIGHTS_TTL_MS;
  const models = Array.isArray(options.models) && options.models.length > 0
    ? options.models
    : [process.env.GEMINI_MODEL?.trim(), ...DEFAULT_GEMINI_MODELS].filter(Boolean);

  let cachedEntry = null;
  let inFlightPromise = null;

  async function callGemini(seriesList, apiKeys) {
    const prompt = buildGeminiPrompt(seriesList);
    for (const apiKey of apiKeys) {
      for (const model of models) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
          )}:generateContent`;
          const res = await fetchImpl(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.25,
                maxOutputTokens: 520,
                responseMimeType: "application/json",
              },
            }),
            signal: controller.signal,
          });
          if (!res.ok) continue;
          const payload = await res.json();
          const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (!text) continue;
          const insight = extractGeminiJson(text);
          if (insight.highlights.length === 0) continue;
          return { ...insight, model };
        } catch {
          // Try next model or fallback cleanly.
        } finally {
          clearTimeout(timer);
        }
      }
    }
    return null;
  }

  async function generateSnapshot() {
    const indRes = await bpsClient.getIndicators();
    if (!indRes || !indRes.ok || !Array.isArray(indRes.items) || indRes.items.length === 0) {
      return {
        ok: false,
        reason: indRes?.reason || "unavailable",
        message: "Ringkasan insight belum tersedia karena data indikator belum siap.",
      };
    }

    const items = indRes.items.slice(0, 5);
    const trendResults = await Promise.all(
      items.map(async (item) => {
        if (!item.varId) return [];
        try {
          const tr = await bpsClient.getTrend(item.varId);
          return tr && tr.ok && Array.isArray(tr.points) ? tr.points : [];
        } catch {
          return [];
        }
      })
    );

    const seriesList = items.map((item, idx) => summarizeSeriesStats(item, trendResults[idx]));

    const apiKeys = collectGeminiKeys(options);
    const aiResult = apiKeys.length > 0 ? await callGemini(seriesList, apiKeys) : null;
    const finalInsight = aiResult || buildStatisticalFallback(seriesList);

    const snapshot = {
      ok: true,
      domain: "6409",
      ...finalInsight,
      indicatorCount: seriesList.length,
      updatedAt: new Date().toISOString(),
    };
    return snapshot;
  }

  async function getInsights({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (cachedEntry && now - cachedEntry.ts < ttlMs) {
      const canRefresh = forceRefresh && now - cachedEntry.ts >= REFRESH_COOLDOWN_MS;
      if (!canRefresh) {
        return { ...cachedEntry.data, cached: true };
      }
    }

    if (inFlightPromise) {
      return inFlightPromise;
    }

    inFlightPromise = generateSnapshot()
      .then((result) => {
        if (result.ok) {
          cachedEntry = { ts: Date.now(), data: result };
        }
        return { ...result, cached: false };
      })
      .finally(() => {
        inFlightPromise = null;
      });

    return inFlightPromise;
  }

  return {
    getInsights,
  };
}

module.exports = {
  sanitizeNoEmDash,
  summarizeSeriesStats,
  buildStatisticalFallback,
  extractGeminiJson,
  createAiInsightsService,
};
