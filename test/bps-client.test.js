const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  OFFICIAL_PPU_URL,
  CURATED_PPU_VARS,
  isValidVarId,
  parseIndicatorsPayload,
  parseDynamicTrendPayload,
  createBpsPpuClient,
} = require("../lib/bps-client");
const { loadLocalEnv } = require("../lib/load-env");

test("isValidVarId hanya menerima ID angka 1..10 digit", () => {
  assert.equal(isValidVarId("419"), true);
  assert.equal(isValidVarId(702), true);
  assert.equal(isValidVarId("../etc"), false);
  assert.equal(isValidVarId("abc"), false);
  assert.equal(isValidVarId(""), false);
  assert.equal(isValidVarId("12345678901"), false);
});

test("parseIndicatorsPayload menormalisasi indikator dan menyembunyikan URL internal", () => {
  const sample = {
    status: "OK",
    data: [
      { total: 2 },
      [
        {
          indicator_id: 1,
          title: "<b>Indeks Pembangunan Manusia</b>",
          value: "75,38",
          unit: "Poin",
          periode: "2025",
          var: 419,
        },
        {
          indicator_id: 2,
          title: "Pertumbuhan Ekonomi &amp; PDRB",
          val: 7.85,
          unit: "Persen",
          tahun: "2025",
          hash_id: "NDE5IzI=",
        },
      ],
    ],
  };

  const items = parseIndicatorsPayload(sample);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "Indeks Pembangunan Manusia");
  assert.equal(items[0].value, 75.38);
  assert.equal(items[0].varId, "419");
  assert.ok(items[0].officialUrl.startsWith(OFFICIAL_PPU_URL));
  assert.equal(items[1].title, "Pertumbuhan Ekonomi & PDRB");
  assert.equal(items[1].value, 7.85);
});

test("parseDynamicTrendPayload memetakan kunci komposit ke seri waktu 5 tahun terurut", () => {
  const sample = {
    status: "OK",
    var: [{ val: 419, label: "Indeks Pembangunan Manusia", unit: "Poin" }],
    vervar: [{ val: 6409, label: "Penajam Paser Utara" }],
    turvar: [{ val: 0, label: "Tidak Ada" }],
    tahun: [
      { val: 125, label: "2025" },
      { val: 121, label: "2021" },
      { val: 123, label: "2023" },
      { val: 122, label: "2022" },
      { val: 124, label: "2024" },
    ],
    turtahun: [{ val: 0, label: "Tahun" }],
    datacontent: {
      "640941901210": "72.62",
      "640941901220": "73.31",
      "640941901230": "74.05",
      "640941901240": "74.72",
      "640941901250": "75.38",
    },
  };

  const parsed = parseDynamicTrendPayload(sample, "419");
  assert.ok(parsed);
  assert.equal(parsed.title, "Indeks Pembangunan Manusia");
  assert.deepEqual(
    parsed.points.map((p) => p.year),
    ["2021", "2022", "2023", "2024", "2025"]
  );
  assert.equal(parsed.points[4].value, 75.38);
});

test("createBpsPpuClient menerapkan cache TTL dan menolak eksekusi tanpa API key", async () => {
  const unconfigured = createBpsPpuClient({ apiKey: "" });
  const resMissing = await unconfigured.getIndicators();
  assert.equal(resMissing.ok, false);
  assert.equal(resMissing.reason, "unconfigured");

  let calls = 0;
  const fakeFetch = async () => {
    calls += 1;
    return {
      ok: true,
      json: async () => ({
        status: "OK",
        data: [{}, [{ id: 1, title: "IPM", value: "75,38", unit: "Poin", periode: "2025", var: 419 }]],
      }),
    };
  };

  const fakeKey = crypto.randomBytes(8).toString("hex");
  const client = createBpsPpuClient({ apiKey: fakeKey, fetchImpl: fakeFetch, ttlMs: 60_000, minItems: 1 });
  const first = await client.getIndicators();
  const second = await client.getIndicators();
  assert.equal(first.ok, true);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
  assert.equal(calls, 1);
});

test("Berkas frontend Next.js bersih dari URL internal webapi, key, dan em dash", () => {
  const rootDir = path.join(__dirname, "..");
  const targets = [
    path.join("src", "app", "layout.tsx"),
    path.join("src", "app", "page.tsx"),
    path.join("src", "app", "globals.css"),
    path.join("src", "components", "PortalClient.tsx"),
  ];
  for (const rel of targets) {
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.equal(/webapi\.bps\.go\.id/i.test(content), false, `${rel} memuat URL webapi internal`);
    assert.equal(/Web API BPS/i.test(content), false, `${rel} memuat label Web API BPS`);
    assert.equal(/BPS_API_KEY/.test(content), false, `${rel} menyebut BPS_API_KEY`);
    assert.equal(content.includes("\u2014"), false, `${rel} mengandung em dash`);
  }
});

test("parseDynamicTrendPayload memilih baris total PDRB dibanding baris sektor", () => {
  const sample = {
    status: "OK",
    var: [{ val: 35, label: "Laju Pertumbuhan PDRB ADHK", unit: "Persen" }],
    vervar: [
      { val: 1, label: "A. Pertanian, Kehutanan, dan Perikanan" },
      { val: 2, label: "B. Pertambangan dan Penggalian" },
      { val: 18, label: "PRODUK DOMESTIK REGIONAL BRUTO" },
    ],
    turvar: [{ val: 0, label: "Tidak ada" }],
    tahun: [{ val: 125, label: "2025" }],
    turtahun: [{ val: 0, label: "Tahun" }],
    datacontent: {
      "13501250": 5.76,
      "23501250": -7.52,
      "183501250": 6.52,
    },
  };

  const parsed = parseDynamicTrendPayload(sample, "35");
  assert.ok(parsed);
  assert.deepEqual(parsed.points, [{ year: "2025", value: 6.52 }]);
});

test("getTrend memecah 5 th_id menjadi potongan maksimal 2 dan mengurutkan kronologis", async () => {
  const requestedDataThSegments = [];
  const fakeKey = crypto.randomBytes(8).toString("hex");
  const thLookup = new Map([
    ["121", { label: "2021", val: 72.6 }],
    ["122", { label: "2022", val: 73.3 }],
    ["123", { label: "2023", val: 74.1 }],
    ["124", { label: "2024", val: 74.9 }],
    ["125", { label: "2025", val: 75.8 }],
  ]);

  const fakeFetch = async (url) => {
    if (url.includes("/model/th/")) {
      return {
        ok: true,
        json: async () => ({
          status: "OK",
          data: [
            { total: 5 },
            [
              { th_id: 121, th: "2021" },
              { th_id: 125, th: "2025" },
              { th_id: 123, th: "2023" },
              { th_id: 122, th: "2022" },
              { th_id: 124, th: "2024" },
            ],
          ],
        }),
      };
    }

    const match = url.match(/\/th\/([^/]+)\//);
    assert.ok(match, "URL model/data harus memuat segmen th");
    const ids = match[1].split(";");
    assert.ok(ids.length <= 2, `Segmen th melebihi batas 2 item: ${ids.length}`);
    requestedDataThSegments.push(ids);

    const tahun = ids.map((id) => ({ val: Number(id), label: thLookup.get(id).label }));
    const datacontent = {};
    for (const id of ids) {
      datacontent[`13470${id}0`] = thLookup.get(id).val;
    }

    return {
      ok: true,
      json: async () => ({
        status: "OK",
        var: [{ val: 347, label: "IPM PPU", unit: "Poin" }],
        vervar: [{ val: 1, label: "Penajam Paser Utara" }],
        turvar: [{ val: 0, label: "Tidak ada" }],
        tahun,
        turtahun: [{ val: 0, label: "Tahun" }],
        datacontent,
      }),
    };
  };

  const client = createBpsPpuClient({ apiKey: fakeKey, fetchImpl: fakeFetch });
  const tr = await client.getTrend("347");
  assert.equal(tr.ok, true);
  assert.equal(requestedDataThSegments.length, 3);
  assert.deepEqual(
    tr.points,
    [
      { year: "2021", value: 72.6 },
      { year: "2022", value: 73.3 },
      { year: "2023", value: 74.1 },
      { year: "2024", value: 74.9 },
      { year: "2025", value: 75.8 },
    ]
  );
});

test("getIndicators memakai CURATED_PPU_VARS saat model/indicators list-not-available", async () => {
  const fakeKey = crypto.randomBytes(8).toString("hex");
  const fakeValues = { "347": 76.29, "35": 6.52, "163": 5.78, "182": 4.26, "160": 633181 };

  const fakeFetch = async (url) => {
    if (url.includes("/model/indicators/")) {
      return {
        ok: true,
        json: async () => ({ status: "OK", "data-availability": "list-not-available", data: "" }),
      };
    }
    const varMatch = url.match(/\/var\/(\d+)\//);
    const varId = varMatch ? varMatch[1] : "";
    if (url.includes("/model/th/")) {
      return {
        ok: true,
        json: async () => ({
          status: "OK",
          data: [{ total: 1 }, [{ th_id: 125, th: "2025" }]],
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        status: "OK",
        var: [{ val: Number(varId), label: `Var ${varId}`, unit: "Unit" }],
        vervar: [{ val: 1, label: "Penajam Paser Utara" }],
        turvar: [{ val: 0, label: "Tidak ada" }],
        tahun: [{ val: 125, label: "2025" }],
        turtahun: [{ val: 0, label: "Tahun" }],
        datacontent: { [`1${varId}01250`]: fakeValues[varId] },
      }),
    };
  };

  const client = createBpsPpuClient({ apiKey: fakeKey, fetchImpl: fakeFetch });
  const result = await client.getIndicators();
  assert.equal(result.ok, true);
  assert.equal(result.items.length, CURATED_PPU_VARS.length);
  assert.equal(result.items[0].varId, "347");
  assert.equal(result.items[0].value, 76.29);
  assert.equal(result.items[1].value, 6.52);
});

test("getIndicators melengkapi item upstream tunggal dengan CURATED_PPU_VARS tanpa duplikasi", async () => {
  const fakeKey = crypto.randomBytes(8).toString("hex");
  const fakeValues = { "347": 76.29, "35": 6.52, "163": 5.78, "182": 4.26, "160": 633181 };

  const fakeFetch = async (url) => {
    if (url.includes("/model/indicators/")) {
      return {
        ok: true,
        json: async () => ({
          status: "OK",
          data: [
            { total: 2 },
            [
              { indicator_id: 1, title: "Inflasi Bulanan (M-to-M)", value: "0.06", unit: "%", periode: "Nov 2026", var: 361 },
              { indicator_id: 2, title: "IPM Duplikat", value: "76.00", unit: "Poin", periode: "2026", var: 347 },
            ],
          ],
        }),
      };
    }
    const varMatch = url.match(/\/var\/(\d+)\//);
    const varId = varMatch ? varMatch[1] : "";
    if (url.includes("/model/th/")) {
      return {
        ok: true,
        json: async () => ({
          status: "OK",
          data: [{ total: 1 }, [{ th_id: 125, th: "2025" }]],
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({
        status: "OK",
        var: [{ val: Number(varId), label: `Var ${varId}`, unit: "Unit" }],
        vervar: [{ val: 1, label: "Penajam Paser Utara" }],
        turvar: [{ val: 0, label: "Tidak ada" }],
        tahun: [{ val: 125, label: "2025" }],
        turtahun: [{ val: 0, label: "Tahun" }],
        datacontent: { [`1${varId}01250`]: fakeValues[varId] },
      }),
    };
  };

  const client = createBpsPpuClient({ apiKey: fakeKey, fetchImpl: fakeFetch });
  const result = await client.getIndicators();
  assert.equal(result.ok, true);
  assert.equal(result.items.length, CURATED_PPU_VARS.length + 1);
  assert.equal(result.items[0].varId, "347");
  assert.equal(result.items[0].value, 76.29);
  const inflasi = result.items.find((it) => it.varId === "361");
  assert.ok(inflasi);
  assert.equal(result.items.filter((it) => it.varId === "347").length, 1);
});

test("loadLocalEnv menghormati allowedKeys dan tidak menimpa env yang sudah ada", () => {
  const tmpFile = path.join(os.tmpdir(), `bpsppu-env-${crypto.randomBytes(6).toString("hex")}.env`);
  const allowedVal = crypto.randomBytes(8).toString("hex");
  const blockedVal = crypto.randomBytes(8).toString("hex");
  const initialVal = crypto.randomBytes(8).toString("hex");
  const existingKey = `TEMP_EXISTING_${crypto.randomBytes(4).toString("hex")}`;
  const prevBps = process.env.BPS_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;

  try {
    delete process.env.BPS_API_KEY;
    delete process.env.GEMINI_API_KEY;
    process.env[existingKey] = initialVal;

    fs.writeFileSync(
      tmpFile,
      `BPS_API_KEY="${allowedVal}"\nGEMINI_API_KEY=${blockedVal}\n${existingKey}=${blockedVal}\n`,
      "utf8"
    );

    loadLocalEnv(tmpFile, ["BPS_API_KEY", existingKey]);
    assert.equal(process.env.BPS_API_KEY, allowedVal);
    assert.equal(process.env.GEMINI_API_KEY, undefined);
    assert.equal(process.env[existingKey], initialVal);
  } finally {
    fs.rmSync(tmpFile, { force: true });
    delete process.env[existingKey];
    if (prevBps === undefined) delete process.env.BPS_API_KEY;
    else process.env.BPS_API_KEY = prevBps;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});
