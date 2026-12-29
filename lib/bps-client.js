const DOMAIN_PPU = "6409";
const OFFICIAL_PPU_URL = "https://ppukab.bps.go.id";
const BPS_WEBAPI_LIST_BASE = "https://webapi.bps.go.id/v1/api/list";

const CURATED_PPU_VARS = [
  { varId: "347", title: "Indeks Pembangunan Manusia (IPM)", unit: "Poin" },
  { varId: "35", title: "Pertumbuhan Ekonomi (PDRB ADHK)", unit: "Persen" },
  { varId: "163", title: "Persentase Penduduk Miskin", unit: "Persen" },
  { varId: "182", title: "Tingkat Pengangguran Terbuka (TPT)", unit: "Persen" },
  { varId: "160", title: "Garis Kemiskinan", unit: "Rupiah/kapita/bulan" },
];

const HTML_ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/**
 * Validates that a BPS dynamic variable ID is a bounded positive integer string.
 */
function isValidVarId(raw) {
  if (typeof raw !== "string" && typeof raw !== "number") return false;
  return /^\d{1,10}$/.test(String(raw).trim());
}

function cleanBpsText(raw) {
  if (raw === null || raw === undefined) return "";
  let text = String(raw);
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/gi, (m) => {
    return HTML_ENTITIES[m.toLowerCase()] || " ";
  });
  text = text.replace(/\u2014/g, " - ");
  return text.replace(/\s+/g, " ").trim();
}

function parseNumericValue(raw) {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "-" || trimmed === ".." || /^n\/?a$/i.test(trimmed)) {
    return null;
  }
  let normalized = trimmed.replace(/\s+/g, "");
  if (normalized.includes(",") && normalized.includes(".")) {
    normalized = normalized.replace(/\./g, "").replace(",", ".");
  } else if (normalized.includes(",")) {
    normalized = normalized.replace(",", ".");
  }
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function slugifyTitle(title) {
  return cleanBpsText(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildOfficialPpuTableUrl(item, title) {
  const rawHash = typeof item?.hash_id === "string" ? item.hash_id.trim() : "";
  const rawVar = item?.var ?? item?.var_id;
  const slug = slugifyTitle(title) || "indikator-ppu";

  if (rawHash && /^[A-Za-z0-9+/=]+$/.test(rawHash)) {
    return `${OFFICIAL_PPU_URL}/id/statistics-table/2/${encodeURIComponent(rawHash)}/${slug}.html`;
  }
  if (isValidVarId(rawVar)) {
    const encoded = Buffer.from(`${String(rawVar).trim()}#2`, "utf8").toString("base64");
    return `${OFFICIAL_PPU_URL}/id/statistics-table/2/${encodeURIComponent(encoded)}/${slug}.html`;
  }
  return OFFICIAL_PPU_URL;
}

function extractListItems(json) {
  if (!json || typeof json !== "object") return [];
  if (Array.isArray(json.data) && Array.isArray(json.data[1])) {
    return json.data[1];
  }
  if (Array.isArray(json.data)) {
    return json.data;
  }
  return [];
}

/**
 * Parses BPS Web API `/list/model/indicators/` response for domain 6409.
 */
function parseIndicatorsPayload(json) {
  const rawItems = extractListItems(json);
  const items = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== "object") continue;

    const title = cleanBpsText(item.title ?? item.name ?? item.indicator);
    if (!title) continue;

    const rawVar = item.var ?? item.var_id;
    const varId = isValidVarId(rawVar) ? String(rawVar).trim() : null;
    const rawVal = item.value ?? item.val ?? item.nilai ?? null;
    const value = parseNumericValue(rawVal);
    const unit = cleanBpsText(item.unit);
    const period = cleanBpsText(item.periode ?? item.period ?? item.tahun);

    items.push({
      id: String(item.indicator_id ?? item.id ?? varId ?? i + 1),
      title,
      value,
      rawValue: rawVal !== null && rawVal !== undefined ? cleanBpsText(rawVal) : "",
      unit,
      period,
      varId,
      officialUrl: buildOfficialPpuTableUrl(item, title),
    });
  }

  return items;
}

/**
 * Parses BPS Web API `/list/model/data/` response into a chronological 5-year series.
 */
function parseDynamicTrendPayload(json, varId) {
  if (!json || json.status !== "OK" || !json.datacontent || typeof json.datacontent !== "object") {
    return null;
  }

  const varInfo = Array.isArray(json.var) ? json.var[0] : null;
  const title = cleanBpsText(varInfo?.label) || `Indikator ${varId}`;
  const unit = cleanBpsText(varInfo?.unit);
  const resolvedVarId = String(varInfo?.val ?? varId).trim();

  const vervars = Array.isArray(json.vervar) && json.vervar.length > 0 ? json.vervar : [{ val: "", label: "" }];
  const pickedVervar =
    vervars.find((v) => /penajam|6409|kabupaten/i.test(String(v?.label ?? ""))) ||
    vervars.find((v) => /^(produk domestik regional bruto|jumlah|total)\b/i.test(cleanBpsText(v?.label))) ||
    vervars[0];

  const turvars = Array.isArray(json.turvar) && json.turvar.length > 0 ? json.turvar : [{ val: 0, label: "" }];
  const pickedTurvar =
    turvars.find((tv) => /tidak ada|jumlah|total/i.test(String(tv?.label ?? ""))) || turvars[0];

  const turtahuns =
    Array.isArray(json.turtahun) && json.turtahun.length > 0 ? json.turtahun : [{ val: 0, label: "" }];
  const pickedTurth =
    turtahuns.find((tt) => /^(tahun|tahunan|annual)$/i.test(String(tt?.label ?? "").trim())) ||
    turtahuns[0];

  const tahuns = Array.isArray(json.tahun) ? [...json.tahun] : [];
  tahuns.sort((a, b) => Number(a?.label ?? a?.val ?? 0) - Number(b?.label ?? b?.val ?? 0));

  const points = [];
  const dataMap = json.datacontent;
  const verVal = String(pickedVervar?.val ?? "");
  const turVal = String(pickedTurvar?.val ?? 0);
  const turthVal = String(pickedTurth?.val ?? 0);

  for (const th of tahuns) {
    const thVal = String(th?.val ?? "").trim();
    const yearLabel = cleanBpsText(th?.label ?? th?.val);
    if (!thVal || !yearLabel) continue;

    const exactKey = `${verVal}${resolvedVarId}${turVal}${thVal}${turthVal}`;
    let cell = dataMap[exactKey];
    if (cell === undefined) {
      const altKey = Object.keys(dataMap).find(
        (k) => k.startsWith(`${verVal}${resolvedVarId}`) && k.endsWith(`${thVal}${turthVal}`)
      );
      if (altKey) cell = dataMap[altKey];
    }

    const num = parseNumericValue(cell);
    if (num !== null) {
      points.push({
        year: yearLabel,
        value: num,
      });
    }
  }

  return {
    varId: resolvedVarId,
    title,
    unit,
    points: points.slice(-5),
    officialUrl: buildOfficialPpuTableUrl({ var_id: resolvedVarId }, title),
  };
}

function createBpsPpuClient(options = {}) {
  const apiKey = String(options.apiKey ?? "").trim();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const ttlMs = Number.isFinite(options.ttlMs) ? options.ttlMs : 3600_000;
  const minItems = typeof options.minItems === "number" ? options.minItems : 3;
  const cache = new Map();

  async function fetchJson(url) {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json" },
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return res.json();
  }

  async function getIndicators() {
    if (!apiKey) {
      return {
        ok: false,
        reason: "unconfigured",
        message: "Layanan ringkasan indikator daerah belum diaktifkan pada server ini.",
        items: [],
      };
    }

    const cacheKey = "indicators";
    const cached = cache.get(cacheKey);
    const now = Date.now();
    if (cached && now - cached.fetchedAt < ttlMs) {
      return { ...cached.payload, cached: true };
    }

    const url = `${BPS_WEBAPI_LIST_BASE}/model/indicators/domain/${DOMAIN_PPU}/page/1/lang/ind/key/${encodeURIComponent(apiKey)}/`;
    try {
      const json = await fetchJson(url);
      let items = parseIndicatorsPayload(json);

      if (items.length < minItems) {
        const trendResults = await Promise.allSettled(
          CURATED_PPU_VARS.map((spec) => getTrend(spec.varId))
        );
        const curatedItems = [];
        for (let i = 0; i < CURATED_PPU_VARS.length; i += 1) {
          const spec = CURATED_PPU_VARS[i];
          const res = trendResults[i];
          if (res.status !== "fulfilled" || !res.value?.ok) continue;
          const tr = res.value;
          const points = Array.isArray(tr.points) ? tr.points : [];
          if (points.length === 0) continue;
          const latest = points[points.length - 1];
          curatedItems.push({
            id: spec.varId,
            title: spec.title,
            value: latest.value,
            rawValue: String(latest.value),
            unit: tr.unit || spec.unit,
            period: `Tahun ${latest.year}`,
            varId: spec.varId,
            officialUrl: tr.officialUrl || OFFICIAL_PPU_URL,
          });
        }
        const seenVarIds = new Set(curatedItems.map((it) => String(it.varId || "")).filter(Boolean));
        const merged = [...curatedItems];
        for (const upstreamItem of items) {
          const uVar = String(upstreamItem.varId || "");
          if (uVar && seenVarIds.has(uVar)) continue;
          if (uVar) seenVarIds.add(uVar);
          merged.push(upstreamItem);
        }
        items = merged;
      }

      const payload = {
        ok: true,
        domain: DOMAIN_PPU,
        items,
        updatedAt: new Date(now).toISOString(),
        cached: false,
      };
      if (items.length > 0) {
        cache.set(cacheKey, { fetchedAt: now, payload });
      }
      return payload;
    } catch {
      if (cached) {
        return { ...cached.payload, cached: true, stale: true };
      }
      return {
        ok: false,
        reason: "upstream_error",
        message: "Gagal memuat indikator resmi Kabupaten Penajam Paser Utara.",
        items: [],
      };
    }
  }

  async function getTrend(varId) {
    if (!isValidVarId(varId)) {
      return {
        ok: false,
        reason: "invalid_var_id",
        message: "Kode indikator tidak valid.",
      };
    }
    if (!apiKey) {
      return {
        ok: false,
        reason: "unconfigured",
        message: "Layanan seri waktu belum diaktifkan pada server ini.",
      };
    }

    const cleanVar = String(varId).trim();
    const cacheKey = `trend:${cleanVar}`;
    const cached = cache.get(cacheKey);
    const now = Date.now();
    if (cached && now - cached.fetchedAt < ttlMs) {
      return { ...cached.payload, cached: true };
    }

    try {
      const thUrl = `${BPS_WEBAPI_LIST_BASE}/model/th/domain/${DOMAIN_PPU}/var/${cleanVar}/lang/ind/key/${encodeURIComponent(apiKey)}/`;
      const thJson = await fetchJson(thUrl);
      const thItems = extractListItems(thJson);
      const sortedTh = [...thItems].sort(
        (a, b) => Number(b?.th ?? b?.label ?? b?.th_id ?? b?.val ?? 0) - Number(a?.th ?? a?.label ?? a?.th_id ?? a?.val ?? 0)
      );
      const thIds = sortedTh
        .slice(0, 5)
        .map((t) => String(t?.th_id ?? t?.val ?? "").trim())
        .filter(Boolean);

      // BPS Web API rejects 5 semicolon-separated th IDs with HTTP 400; chunk into pairs of 2.
      const thChunks = [];
      for (let i = 0; i < thIds.length; i += 2) {
        thChunks.push(thIds.slice(i, i + 2).join(";"));
      }

      const dataUrls =
        thChunks.length > 0
          ? thChunks.map(
              (chunk) =>
                `${BPS_WEBAPI_LIST_BASE}/model/data/domain/${DOMAIN_PPU}/var/${cleanVar}/th/${chunk}/lang/ind/key/${encodeURIComponent(apiKey)}/`
            )
          : [
              `${BPS_WEBAPI_LIST_BASE}/model/data/domain/${DOMAIN_PPU}/var/${cleanVar}/lang/ind/key/${encodeURIComponent(apiKey)}/`,
            ];

      const settledChunks = await Promise.allSettled(dataUrls.map((u) => fetchJson(u)));
      let parsedMeta = null;
      let succeededCount = 0;
      const pointsByYear = new Map();

      for (const res of settledChunks) {
        if (res.status !== "fulfilled") continue;
        succeededCount += 1;
        const parsedChunk = parseDynamicTrendPayload(res.value, cleanVar);
        if (!parsedChunk) continue;
        if (!parsedMeta) {
          parsedMeta = parsedChunk;
        }
        for (const pt of parsedChunk.points) {
          if (!pointsByYear.has(pt.year)) {
            pointsByYear.set(pt.year, pt);
          }
        }
      }

      if (succeededCount === 0) {
        throw new Error("All dynamic data chunk requests failed");
      }

      const mergedPoints = Array.from(pointsByYear.values())
        .sort((a, b) => Number(a.year) - Number(b.year))
        .slice(-5);

      if (!parsedMeta || mergedPoints.length === 0) {
        return {
          ok: true,
          varId: cleanVar,
          title: parsedMeta?.title || `Indikator ${cleanVar}`,
          unit: parsedMeta?.unit || "",
          points: [],
          officialUrl: parsedMeta?.officialUrl || OFFICIAL_PPU_URL,
          updatedAt: new Date(now).toISOString(),
          cached: false,
        };
      }

      const payload = {
        ok: true,
        varId: parsedMeta.varId,
        title: parsedMeta.title,
        unit: parsedMeta.unit,
        points: mergedPoints,
        officialUrl: parsedMeta.officialUrl,
        updatedAt: new Date(now).toISOString(),
        cached: false,
      };
      cache.set(cacheKey, { fetchedAt: now, payload });
      return payload;
    } catch {
      if (cached) {
        return { ...cached.payload, cached: true, stale: true };
      }
      return {
        ok: false,
        reason: "upstream_error",
        message: "Gagal memuat data tren seri waktu daerah.",
      };
    }
  }

  return { getIndicators, getTrend };
}

module.exports = {
  DOMAIN_PPU,
  OFFICIAL_PPU_URL,
  CURATED_PPU_VARS,
  isValidVarId,
  cleanBpsText,
  parseNumericValue,
  parseIndicatorsPayload,
  parseDynamicTrendPayload,
  createBpsPpuClient,
};
