const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const test = require("node:test");
const { createAiInsightsService, extractGeminiJson } = require("../lib/ai-insights");

function createStubBpsClient() {
  return {
    async getIndicators() {
      return {
        ok: true,
        items: [
          { varId: "347", title: "Indeks Pembangunan Manusia (IPM)", value: 76.29, unit: "Poin", period: "2026" },
          { varId: "35", title: "Pertumbuhan Ekonomi (PDRB ADHK)", value: 6.52, unit: "Persen", period: "2025" },
          { varId: "163", title: "Persentase Penduduk Miskin", value: 5.78, unit: "Persen", period: "2025" },
          { varId: "182", title: "Tingkat Pengangguran Terbuka (TPT)", value: 4.26, unit: "Persen", period: "2025" },
          { varId: "160", title: "Garis Kemiskinan", value: 633181, unit: "Rupiah", period: "2025" },
        ],
      };
    },
    async getTrend(varId) {
      const series = {
        "347": [
          { year: "2025", value: 75.82 },
          { year: "2026", value: 76.29 },
        ],
        "35": [
          { year: "2024", value: 6.1 },
          { year: "2025", value: 6.52 },
        ],
        "163": [
          { year: "2024", value: 6.01 },
          { year: "2025", value: 5.78 },
        ],
      };
      return { ok: true, points: series[varId] || [] };
    },
  };
}

test("extractGeminiJson membersihkan markdown fence dan em dash", () => {
  const parsed = extractGeminiJson(
    '```json\n{"headline":"Progres \u2014 PPU","summary":"IPM naik \u2014 tren solid.","highlights":[{"topic":"IPM","text":"Tumbuh konsisten \u2013 stabil."}],"followUps":["Tanya tren\u2014IPM"]}\n```'
  );
  assert.equal(parsed.mode, "gemini");
  assert.equal(parsed.headline.includes("\u2014"), false);
  assert.equal(parsed.summary.includes("\u2014"), false);
  assert.equal(parsed.highlights[0].text.includes("\u2013"), false);
  assert.equal(parsed.followUps[0].includes("\u2014"), false);
});

test("createAiInsightsService menghasilkan ringkasan statistik saat kunci Gemini tidak diisi", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevKey2 = process.env.GEMINI_API_KEY_2;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY_2;

  try {
    const svc = createAiInsightsService({ bpsClient: createStubBpsClient() });
    const res = await svc.getInsights();
    assert.equal(res.ok, true);
    assert.equal(res.mode, "statistical");
    assert.equal(res.highlights.length, 3);
    assert.ok(res.summary.includes("76,29"));
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    if (prevKey2 !== undefined) process.env.GEMINI_API_KEY_2 = prevKey2;
  }
});

test("createAiInsightsService memanggil Gemini via header x-goog-api-key dan meng-cache hasil", async () => {
  const fakeKey = crypto.randomBytes(12).toString("hex");
  let fetchCount = 0;

  const fakeFetch = async (url, init) => {
    fetchCount += 1;
    assert.equal(url.includes(fakeKey), false);
    assert.equal(init.headers["x-goog-api-key"], fakeKey);
    return {
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    headline: "Pembangunan PPU Menguat",
                    summary: "IPM 2026 mencapai 76,29 disertai pertumbuhan ekonomi 6,52%.",
                    highlights: [
                      { topic: "IPM", text: "Naik menjadi 76,29 poin pada 2026." },
                      { topic: "Ekonomi", text: "PDRB ADHK tumbuh 6,52% pada 2025." },
                      { topic: "Sosial", text: "Kemiskinan turun ke 5,78% pada 2025." },
                    ],
                    followUps: ["Bagaimana tren IPM per komponen?"],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const svc = createAiInsightsService({
    bpsClient: createStubBpsClient(),
    geminiApiKey: fakeKey,
    fetchImpl: fakeFetch,
    models: ["gemini-2.5-flash"],
  });

  const first = await svc.getInsights();
  const second = await svc.getInsights();
  assert.equal(first.ok, true);
  assert.equal(first.mode, "gemini");
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(fetchCount, 1);
});

test("createAiInsightsService fallback ke ringkasan statistik bila Gemini gagal", async () => {
  const fakeKey = crypto.randomBytes(12).toString("hex");
  const failingFetch = async () => ({ ok: false, status: 503 });

  const svc = createAiInsightsService({
    bpsClient: createStubBpsClient(),
    geminiApiKey: fakeKey,
    fetchImpl: failingFetch,
    models: ["gemini-2.5-flash"],
  });

  const res = await svc.getInsights();
  assert.equal(res.ok, true);
  assert.equal(res.mode, "statistical");
});
