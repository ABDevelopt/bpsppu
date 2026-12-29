"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

interface IndicatorItem {
  id: string;
  title: string;
  value: number | null;
  rawValue: string;
  unit: string;
  period: string;
  varId: string;
  officialUrl: string;
}

interface TrendPoint {
  year: string;
  value: number;
}

interface TrendPayload {
  ok: boolean;
  varId?: string;
  title?: string;
  unit?: string;
  points?: TrendPoint[];
  message?: string;
}

interface InsightHighlight {
  topic: string;
  text: string;
}

interface InsightsPayload {
  ok: boolean;
  mode?: "gemini" | "statistical";
  headline?: string;
  summary?: string;
  highlights?: InsightHighlight[];
  followUps?: string[];
  message?: string;
}

const ALLSTATS_BASE = "https://searchengine.bpsppu.com/";
const THEME_STORAGE_KEY = "bpsppu_theme";
const SHARED_THEME_COOKIE = "bpsppu_theme";
const SLIDE_INTERVAL_MS = 6500;

const SLIDES = [
  {
    webp: "/assets/ppu/slide-01-garuda.webp",
    jpg: "/assets/ppu/slide-01-garuda.jpg",
    alt: "Petugas pendataan BPS Kabupaten Penajam Paser Utara berlatar sayap Garuda Nusantara",
    label: "01 / 04 · Kawasan IKN, Penajam Paser Utara",
    width: 1600,
    height: 920,
    controlLabel: "Tampilkan foto 1: Kawasan IKN",
  },
  {
    webp: "/assets/ppu/slide-02-pulau-balang.webp",
    jpg: "/assets/ppu/slide-02-pulau-balang.jpg",
    alt: "Pemandangan udara Jembatan Pulau Balang di Kabupaten Penajam Paser Utara",
    label: "02 / 04 · Jembatan Pulau Balang",
    width: 1600,
    height: 920,
    controlLabel: "Tampilkan foto 2: Jembatan Pulau Balang",
  },
  {
    webp: "/assets/ppu/galeri-sumbu-ikn.webp",
    jpg: "/assets/ppu/galeri-sumbu-ikn.jpg",
    alt: "Kawasan Sumbu Kebangsaan dan Istana Garuda di Penajam Paser Utara",
    label: "03 / 04 · Sumbu Kebangsaan IKN",
    width: 1200,
    height: 760,
    controlLabel: "Tampilkan foto 3: Sumbu Kebangsaan IKN",
  },
  {
    webp: "/assets/ppu/slide-04-bukit-ppu.webp",
    jpg: "/assets/ppu/slide-04-bukit-ppu.jpg",
    alt: "Hamparan perbukitan hijau Kabupaten Penajam Paser Utara",
    label: "04 / 04 · Lanskap Bukit Penajam",
    width: 1600,
    height: 920,
    controlLabel: "Tampilkan foto 4: Lanskap Bukit Penajam",
  },
] as const;

const MODE_CHIPS = [
  { command: "/table", label: "Tabel" },
  { command: "/banding", label: "Bandingkan" },
  { command: "/infographic", label: "Infografis" },
  { command: "/pdf", label: "PDF" },
  { command: "/brs", label: "BRS" },
] as const;

const QUICK_LINKS = [
  { label: "IPM 2026", query: "IPM Kabupaten Penajam Paser Utara 2026" },
  { label: "Pertumbuhan Ekonomi", query: "Pertumbuhan ekonomi Penajam Paser Utara" },
  { label: "Penduduk Miskin", query: "Persentase penduduk miskin Penajam Paser Utara" },
] as const;

const numberFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 2,
});

function formatDisplayValue(item: IndicatorItem): string {
  if (typeof item.value === "number" && Number.isFinite(item.value)) {
    return numberFormatter.format(item.value);
  }
  return item.rawValue || "Data belum tersedia";
}

function isLowerBetterMetric(title: string): boolean {
  const t = title.toLowerCase();
  return (
    (/persentase.*miskin|kemiskinan/.test(t) && !/garis/.test(t)) ||
    /pengangguran|\btpt\b/.test(t)
  );
}

function pickFlagshipIndex(items: IndicatorItem[]): number {
  const idx = items.findIndex((it) => /pembangunan manusia|\bipm\b/i.test(it.title));
  return idx >= 0 ? idx : 0;
}

function computeDelta(
  points: TrendPoint[] | undefined
): { diff: number; label: string } | null {
  if (!Array.isArray(points) || points.length < 2) return null;
  const prev = points[points.length - 2];
  const curr = points[points.length - 1];
  if (typeof prev.value !== "number" || typeof curr.value !== "number") return null;
  const diff = Number((curr.value - prev.value).toFixed(2));
  const maxDecimals = Math.abs(diff) >= 100 ? 0 : 2;
  const fmt = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: maxDecimals === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const signed = diff > 0 ? `+${fmt.format(diff)}` : fmt.format(diff);
  return { diff, label: `${signed} vs ${prev.year}` };
}

function readSharedThemeCookie(): "light" | "dark" | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(/(?:^|;\s*)bpsppu_theme=(dark|light)(?:;|$)/);
  return match ? (match[1] as "light" | "dark") : null;
}

function writeSharedThemeCookie(theme: "light" | "dark"): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const host = window.location.hostname;
  const isSharedDomain = host === "bpsppu.com" || host.endsWith(".bpsppu.com");
  const parts = [
    `${SHARED_THEME_COOKIE}=${theme}`,
    "Path=/",
    "Max-Age=31536000",
    "SameSite=Lax",
  ];
  if (isSharedDomain) parts.push("Domain=.bpsppu.com");
  if (window.location.protocol === "https:") parts.push("Secure");
  document.cookie = parts.join("; ");
}

function buildAllstatsUrl(query: string, theme: "light" | "dark"): string {
  const u = new URL(ALLSTATS_BASE);
  u.searchParams.set("q", query);
  u.searchParams.set("source", "bpsppu");
  u.searchParams.set("theme", theme);
  return u.toString();
}

function buildAllstatsBaseUrl(theme: "light" | "dark"): string {
  const u = new URL(ALLSTATS_BASE);
  u.searchParams.set("source", "bpsppu");
  u.searchParams.set("theme", theme);
  return u.toString();
}

function SparklineSvg({ points }: { points: TrendPoint[] }) {
  const W = 180;
  const H = 40;
  const padX = 4;
  const padY = 5;
  const vals = points.map((p) => p.value);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = maxVal - minVal || 1;
  const coords = points.map((p, i) => {
    const x =
      points.length === 1
        ? W / 2
        : padX + (i * (W - padX * 2)) / (points.length - 1);
    const y = H - padY - ((p.value - minVal) / span) * (H - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  let linePath = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = Number(((prev.x + curr.x) / 2).toFixed(1));
    linePath += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const last = coords[coords.length - 1];

  return (
    <svg
      className="sparkline-svg"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="spark-line" d={linePath} />
      <circle className="spark-dot" cx={last.x} cy={last.y} r="3" />
    </svg>
  );
}

function TrendChartSvg({
  data,
  activePointIdx,
  onSelectPoint,
}: {
  data: TrendPayload;
  activePointIdx: number;
  onSelectPoint: (idx: number) => void;
}) {
  const points = Array.isArray(data.points) ? data.points : [];
  const W = 820;
  const H = 250;
  const padX = 38;
  const topY = 26;
  const botY = 212;

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || 1;
  const yMin = minVal - span * 0.25;
  const yMax = maxVal + span * 0.25;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? W / 2
        : padX + (idx * (W - padX * 2)) / (points.length - 1);
    const y = botY - ((p.value - yMin) / (yMax - yMin)) * (botY - topY);
    return {
      x: Number(x.toFixed(1)),
      y: Number(y.toFixed(1)),
      year: p.year,
      value: p.value,
    };
  });

  let lineD = `M ${coords[0].x} ${coords[0].y}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const cx = Number(((prev.x + curr.x) / 2).toFixed(1));
    lineD += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const last = coords[coords.length - 1];
  const safeIdx = Math.min(Math.max(activePointIdx, 0), coords.length - 1);
  const selected = coords[safeIdx];
  const unitSuffix = data.unit ? ` ${data.unit}` : "";

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="trend-svg"
        role="img"
        aria-label={`Grafik tren ${data.title || "indikator"}`}
      >
        <defs>
          <linearGradient id="bpsAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.20" />
            <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[34, 93, 152, 212].map((gy) => (
          <line
            key={gy}
            x1="12"
            y1={gy}
            x2={W - 12}
            y2={gy}
            stroke={gy === 212 ? "var(--border-strong)" : "var(--grid-line)"}
            strokeWidth="1"
          />
        ))}
        <path
          d={`${lineD} L ${last.x} ${botY} L ${coords[0].x} ${botY} Z`}
          fill="url(#bpsAreaGrad)"
        />
        <path
          d={lineD}
          fill="none"
          stroke="var(--chart-1)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        {coords.map((pt, idx) => (
          <circle
            key={pt.year}
            cx={pt.x}
            cy={pt.y}
            r={idx === safeIdx ? "6" : "4"}
            fill={idx === safeIdx ? "var(--text-primary)" : "var(--chart-1)"}
            stroke="var(--bg-surface)"
            strokeWidth="2"
          />
        ))}
      </svg>

      <div className="trend-meta-bar">
        <p className="trend-tooltip tabular-nums">
          {selected.year}: {numberFormatter.format(selected.value)}
          {unitSuffix}
        </p>
        <div className="trend-years">
          {coords.map((pt, idx) => (
            <button
              key={pt.year}
              type="button"
              className={`year-btn tabular-nums${idx === safeIdx ? " is-active" : ""}`}
              aria-label={`Tahun ${pt.year}: ${numberFormatter.format(pt.value)}${unitSuffix}`}
              onMouseEnter={() => onSelectPoint(idx)}
              onFocus={() => onSelectPoint(idx)}
              onClick={() => onSelectPoint(idx)}
            >
              {pt.year}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function PortalClient() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [isScrolled, setIsScrolled] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const [currentSlide, setCurrentSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const [query, setQuery] = useState("");
  const [activeCommand, setActiveCommand] = useState<string | null>(null);
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);
  const [isHandoff, setIsHandoff] = useState(false);

  const [indicatorsState, setIndicatorsState] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [indicators, setIndicators] = useState<IndicatorItem[]>([]);
  const [indicatorsError, setIndicatorsError] = useState("");

  const [trendMap, setTrendMap] = useState<Record<string, TrendPayload>>({});
  const [activeTrendItem, setActiveTrendItem] = useState<IndicatorItem | null>(
    null
  );
  const [trendStatus, setTrendStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [trendError, setTrendError] = useState("");
  const [activePointIdx, setActivePointIdx] = useState(0);

  const [insightsStatus, setInsightsStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  const [insights, setInsights] = useState<InsightsPayload | null>(null);
  const [insightsError, setInsightsError] = useState("");
  const [isRefreshingInsights, setIsRefreshingInsights] = useState(false);

  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const trendTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const trendCacheRef = useRef<Map<string, Promise<TrendPayload>>>(new Map());
  const activeTrendVarRef = useRef<string | null>(null);

  const applyTheme = useCallback((next: "light" | "dark") => {
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    writeSharedThemeCookie(next);
  }, []);

  useEffect(() => {
    let resolved: "light" | "dark" = "light";
    try {
      const saved =
        readSharedThemeCookie() || localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === "light" || saved === "dark") {
        resolved = saved;
      }
    } catch {
      // Default to light
    }
    setTheme(resolved);
    document.documentElement.setAttribute("data-theme", resolved);
  }, []);

  useEffect(() => {
    const syncScroll = () => setIsScrolled(window.scrollY > 40);
    syncScroll();
    window.addEventListener("scroll", syncScroll, { passive: true });
    return () => window.removeEventListener("scroll", syncScroll);
  }, []);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setIsPaused(true);
    }
  }, []);

  useEffect(() => {
    if (isPaused) return;
    const timer = window.setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % SLIDES.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isPaused]);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && isDrawerOpen) {
        setIsDrawerOpen(false);
        mobileMenuBtnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen]);

  useEffect(() => {
    const resetHandoff = () => {
      setIsHandoff(false);
      setSearchFeedback(null);
    };
    window.addEventListener("pageshow", resetHandoff);
    return () => window.removeEventListener("pageshow", resetHandoff);
  }, []);

  const fetchTrendSeries = useCallback(async (varId: string): Promise<TrendPayload> => {
    const key = String(varId);
    const cached = trendCacheRef.current.get(key);
    if (cached) return cached;

    const promise = fetch(`/api/ppu/trend/${encodeURIComponent(key)}`)
      .then(async (res) => {
        const payload = (await res.json()) as TrendPayload;
        if (!res.ok || !payload.ok) {
          return {
            ok: false,
            message:
              payload.message ||
              "Terjadi kendala saat mengambil seri waktu indikator.",
          };
        }
        return payload;
      })
      .catch(() => ({
        ok: false,
        message: "Koneksi terganggu saat mengambil seri waktu indikator.",
      }));

    trendCacheRef.current.set(key, promise);
    const result = await promise;
    if (result.ok) {
      setTrendMap((prev) => ({ ...prev, [key]: result }));
    }
    return result;
  }, []);

  const selectTrendIndicator = useCallback(
    async (item: IndicatorItem, forceReload = false) => {
      if (!item.varId) return;
      activeTrendVarRef.current = item.varId;
      setActiveTrendItem(item);
      setTrendStatus("loading");
      setTrendError("");

      if (forceReload) {
        trendCacheRef.current.delete(String(item.varId));
      }

      const payload = await fetchTrendSeries(item.varId);
      if (activeTrendVarRef.current !== item.varId) return;
      if (!payload.ok) {
        setTrendStatus("error");
        setTrendError(
          payload.message ||
            "Terjadi kendala saat mengambil seri waktu indikator."
        );
        return;
      }

      const pts = Array.isArray(payload.points) ? payload.points : [];
      setActivePointIdx(Math.max(0, pts.length - 1));
      setTrendStatus("ready");
    },
    [fetchTrendSeries]
  );

  const loadInsights = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshingInsights(true);
    } else {
      setInsightsStatus("loading");
    }
    setInsightsError("");

    try {
      const url = forceRefresh
        ? "/api/ppu/insights?refresh=1"
        : "/api/ppu/insights";
      const res = await fetch(url);
      const data = (await res.json()) as InsightsPayload;
      if (!res.ok || !data.ok || !data.summary) {
        setInsightsStatus("error");
        setInsightsError(
          data.message ||
            "Terjadi kendala saat menyusun ringkasan data. Silakan muat ulang atau telusuri di Allstats Desk."
        );
        return;
      }
      setInsights(data);
      setInsightsStatus("ready");
    } catch {
      setInsightsStatus("error");
      setInsightsError("Koneksi terganggu saat memuat ringkasan data.");
    } finally {
      setIsRefreshingInsights(false);
    }
  }, []);

  const loadPpuData = useCallback(async () => {
    setIndicatorsState("loading");
    setIndicatorsError("");

    try {
      const res = await fetch("/api/ppu/indicators");
      const data = (await res.json()) as {
        ok?: boolean;
        items?: IndicatorItem[];
        message?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.items)) {
        const msg =
          data.message ||
          "Ringkasan indikator daerah sedang tidak tersedia. Silakan muat ulang atau telusuri di Allstats Desk.";
        setIndicatorsState("error");
        setIndicatorsError(msg);
        setTrendStatus("error");
        setTrendError(msg);
        setInsightsStatus("error");
        setInsightsError("Ringkasan menunggu data indikator resmi tersedia.");
        return;
      }

      const items = data.items;
      setIndicators(items);
      setIndicatorsState("ready");

      // Hydrate micro-sparklines in background
      items.slice(0, 6).forEach((item) => {
        if (item.varId) {
          void fetchTrendSeries(item.varId);
        }
      });

      const candidates = items.filter((it) => Boolean(it.varId)).slice(0, 5);
      if (candidates.length > 0) {
        const first = candidates[pickFlagshipIndex(candidates)] || candidates[0];
        void selectTrendIndicator(first);
      } else {
        setTrendStatus("ready");
        setActiveTrendItem(null);
      }

      void loadInsights(false);
    } catch {
      const errMsg =
        "Gagal terhubung untuk memuat indikator resmi Kabupaten Penajam Paser Utara.";
      setIndicatorsState("error");
      setIndicatorsError(errMsg);
      setTrendStatus("error");
      setTrendError(errMsg);
      setInsightsStatus("error");
      setInsightsError(errMsg);
    }
  }, [fetchTrendSeries, loadInsights, selectTrendIndicator]);

  useEffect(() => {
    void loadPpuData();
  }, [loadPpuData]);

  const submitSearch = useCallback(
    (raw: string) => {
      const clean = raw.trim().slice(0, 500);
      if (!clean) {
        setSearchFeedback("Masukkan kata kunci statistik terlebih dahulu.");
        textareaRef.current?.focus();
        return;
      }

      const finalQuery =
        activeCommand && !clean.startsWith("/")
          ? `${activeCommand} ${clean}`
          : clean;

      setSearchFeedback("Membuka hasil pencarian di Allstats Desk...");
      setIsHandoff(true);

      const prefersReducedMotion = Boolean(
        window.matchMedia &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
      const targetUrl = buildAllstatsUrl(finalQuery, theme);
      if (prefersReducedMotion) {
        window.location.href = targetUrl;
        return;
      }
      window.setTimeout(() => {
        window.location.href = targetUrl;
      }, 140);
    },
    [activeCommand, theme]
  );

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submitSearch(query);
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitSearch(query);
    }
  };

  const handleTextareaChange = (value: string) => {
    setQuery(value);
    if (searchFeedback) setSearchFeedback(null);
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  };

  const flagshipIdx = useMemo(() => pickFlagshipIndex(indicators), [indicators]);
  const flagship = indicators[flagshipIdx] || null;
  const otherIndicators = useMemo(
    () => indicators.filter((_, i) => i !== flagshipIdx).slice(0, 5),
    [indicators, flagshipIdx]
  );
  const trendCandidates = useMemo(
    () => indicators.filter((it) => Boolean(it.varId)).slice(0, 5),
    [indicators]
  );

  const activeTrendPayload = activeTrendItem
    ? trendMap[String(activeTrendItem.varId)]
    : undefined;

  const jumpToTrend = (item: IndicatorItem) => {
    void selectTrendIndicator(item);
    document.getElementById("tren")?.scrollIntoView({ behavior: "smooth" });
  };

  const allstatsHomeUrl = buildAllstatsBaseUrl(theme);

  return (
    <>
      <a href="#main-content" className="skip-link">
        Langsung ke konten utama
      </a>

      <header className={`site-header${isScrolled ? " is-scrolled" : ""}`}>
        <div className="header-inner">
          <a
            href="#top"
            className="brand-link"
            aria-label="Beranda BPS Kabupaten Penajam Paser Utara"
          >
            <img
              src="/assets/ppu/logo-bps-black.png"
              alt="Logo Badan Pusat Statistik"
              width={661}
              height={512}
              className="brand-logo brand-logo-black"
            />
            <img
              src="/assets/ppu/logo-bps-white.png"
              alt="Logo Badan Pusat Statistik"
              width={661}
              height={512}
              className="brand-logo brand-logo-white"
            />
            <span className="brand-name">BPS PPU</span>
          </a>

          <nav className="desktop-nav" aria-label="Navigasi utama">
            <a href="#data" className="nav-link">
              Data Utama
            </a>
            <a href="#tren" className="nav-link">
              Tren Tahunan
            </a>
            <a href="#layanan" className="nav-link">
              Layanan
            </a>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              id="theme-toggle"
              className="icon-btn"
              aria-label={
                theme === "dark" ? "Ubah ke mode terang" : "Ubah ke mode gelap"
              }
              aria-pressed={theme === "dark"}
              onClick={() => applyTheme(theme === "light" ? "dark" : "light")}
            >
              <svg
                className="icon-sun"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="4"
                  stroke="currentColor"
                  strokeWidth="1.75"
                />
                <path
                  d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
              <svg
                className="icon-moon"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <a
              href="https://halo.bpsppu.com"
              className="nav-link header-service-link"
              target="_blank"
              rel="noopener"
            >
              Halo BPSPPU
            </a>

            <a href={allstatsHomeUrl} className="header-cta">
              Allstats Desk
            </a>

            <button
              ref={mobileMenuBtnRef}
              type="button"
              id="mobile-menu-btn"
              className="icon-btn mobile-only"
              aria-label={
                isDrawerOpen ? "Tutup menu navigasi" : "Buka menu navigasi"
              }
              aria-expanded={isDrawerOpen}
              aria-controls="mobile-drawer"
              onClick={() => setIsDrawerOpen((prev) => !prev)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </div>

        <div id="mobile-drawer" className="mobile-drawer" hidden={!isDrawerOpen}>
          <nav className="mobile-nav" aria-label="Navigasi seluler">
            <a
              href="#data"
              className="mobile-nav-link"
              onClick={() => setIsDrawerOpen(false)}
            >
              Data Utama
            </a>
            <a
              href="#tren"
              className="mobile-nav-link"
              onClick={() => setIsDrawerOpen(false)}
            >
              Tren Tahunan
            </a>
            <a
              href="#layanan"
              className="mobile-nav-link"
              onClick={() => setIsDrawerOpen(false)}
            >
              Layanan
            </a>
            <a
              href="https://halo.bpsppu.com"
              className="mobile-nav-link"
              target="_blank"
              rel="noopener"
              onClick={() => setIsDrawerOpen(false)}
            >
              Halo BPSPPU
            </a>
            <a
              href={allstatsHomeUrl}
              className="mobile-nav-link mobile-nav-strong"
              onClick={() => setIsDrawerOpen(false)}
            >
              Allstats Desk
            </a>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <section
          id="top"
          className="hero"
          aria-label="Pencarian statistik resmi Penajam Paser Utara"
        >
          <div className="hero-media" id="slideshow-stage" aria-hidden="true">
            {SLIDES.map((slide, idx) => (
              <figure
                key={slide.webp}
                className={`hero-slide${idx === currentSlide ? " is-active" : ""}`}
                data-index={idx}
                data-label={slide.label}
              >
                <picture>
                  <source srcSet={slide.webp} type="image/webp" />
                  <img
                    src={slide.jpg}
                    alt={slide.alt}
                    width={slide.width}
                    height={slide.height}
                    fetchPriority={idx === 0 ? "high" : undefined}
                    loading={idx === 0 ? undefined : "lazy"}
                    decoding="async"
                  />
                </picture>
              </figure>
            ))}
          </div>

          <div className="hero-scrim" aria-hidden="true" />

          <div className="hero-inner">
            <div className="hero-centerpiece">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 68 58"
                fill="none"
                className="allstats-prism-mark"
                aria-hidden="true"
              >
                <path d="M2 14L15 5V29L2 38V14Z" fill="#0093DD" />
                <path d="M19 5L32 14V40L19 31V5Z" fill="#0093DD" />
                <path d="M19 35L32 44V55L19 46V35Z" fill="#68B92E" />
                <path d="M36 24L49 15V46L36 55V24Z" fill="#EC8A1C" />
                <path d="M53 15L66 24V37L53 28V15Z" fill="#EC8A1C" />
              </svg>

              <h1 className="hero-title">Potret Data Serambi Nusantara</h1>
              <p className="hero-subtitle">
                Temukan indikator, tabel, grafik, publikasi PDF, dan Berita Resmi
                Statistik Kabupaten Penajam Paser Utara.
              </p>

              <div
                id="pencarian-dock"
                className={`search-dock${isHandoff ? " is-handoff" : ""}`}
              >
                <div className="composer-aurora-shell">
                  <div className="composer-aurora-glow" aria-hidden="true" />
                  <div className="composer-aurora-ring" aria-hidden="true" />
                  <form
                    id="allstats-search-form"
                    className="composer-card"
                    action={ALLSTATS_BASE}
                    method="GET"
                    onSubmit={handleSubmit}
                  >
                    <input type="hidden" name="source" value="bpsppu" />
                    <label htmlFor="allstats-query" className="composer-label">
                      Pertanyaan data BPS
                    </label>
                    <textarea
                      ref={textareaRef}
                      id="allstats-query"
                      name="q"
                      rows={2}
                      maxLength={500}
                      className="composer-input"
                      value={query}
                      onChange={(e) => handleTextareaChange(e.target.value)}
                      onKeyDown={handleTextareaKeyDown}
                      placeholder="Tanyakan data PPU, misalnya IPM 2026 atau pertumbuhan ekonomi..."
                    />

                    <div className="composer-bar">
                      <div
                        className="mode-chips-rail"
                        role="group"
                        aria-label="Pilih mode pencarian BPS"
                      >
                        {MODE_CHIPS.map((chip) => {
                          const selected = activeCommand === chip.command;
                          return (
                            <button
                              key={chip.command}
                              type="button"
                              className={`mode-chip${selected ? " is-active" : ""}`}
                              data-command={chip.command}
                              aria-pressed={selected}
                              onClick={() => {
                                setActiveCommand((prev) =>
                                  prev === chip.command ? null : chip.command
                                );
                                textareaRef.current?.focus();
                              }}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="submit"
                        className="composer-submit"
                        disabled={isHandoff}
                        aria-label="Kirim pertanyaan ke Allstats Desk"
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 20 20"
                          fill="none"
                          className="send-icon"
                          aria-hidden="true"
                        >
                          <path
                            d="M10 15.5V4.5M5.25 9.25L10 4.5L14.75 9.25"
                            stroke="currentColor"
                            strokeWidth="2.1"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        <span className="submit-label">
                          {isHandoff ? "Membuka..." : "Kirim"}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>
              </div>

              <div className="quick-links" aria-label="Pencarian cepat">
                <span className="quick-label">Populer:</span>
                {QUICK_LINKS.map((item) => (
                  <a
                    key={item.label}
                    href={buildAllstatsUrl(item.query, theme)}
                    className="quick-link"
                  >
                    {item.label}
                  </a>
                ))}
              </div>

              <p
                id="search-feedback"
                className="search-feedback"
                role="status"
                hidden={!searchFeedback}
              >
                {searchFeedback || ""}
              </p>
            </div>

            <div className="hero-footer-bar">
              <p id="slide-caption" className="slide-caption">
                {SLIDES[currentSlide].label}
              </p>
              <div
                className="slide-controls"
                role="group"
                aria-label="Kontrol foto latar"
              >
                {SLIDES.map((slide, idx) => (
                  <button
                    key={slide.jpg}
                    type="button"
                    className={`slide-dot${idx === currentSlide ? " is-active" : ""}`}
                    aria-label={slide.controlLabel}
                    aria-pressed={idx === currentSlide}
                    onClick={() => setCurrentSlide(idx)}
                  />
                ))}
                <button
                  type="button"
                  id="slide-pause-btn"
                  className="slide-pause-btn"
                  aria-label={
                    isPaused
                      ? "Lanjutkan pergantian foto"
                      : "Jeda pergantian foto"
                  }
                  aria-pressed={isPaused}
                  onClick={() => setIsPaused((prev) => !prev)}
                >
                  <svg
                    className="icon-pause"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="6" y="4" width="4" height="16" rx="1" />
                    <rect x="14" y="4" width="4" height="16" rx="1" />
                  </svg>
                  <svg
                    className="icon-play"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section id="data" className="data-section" aria-labelledby="data-heading">
          <div className="container data-layout">
            <aside className="data-aside">
              <p className="section-index">01 · Domain 6409</p>
              <h2 id="data-heading" className="section-heading">
                Angka Resmi Daerah
              </h2>
              <p className="section-lead">
                Ringkasan indikator sosial ekonomi terbaru Kabupaten Penajam
                Paser Utara, disusun langsung dari rilis resmi daerah.
              </p>

              <div
                id="indicator-insights"
                className="insight-note"
                aria-live="polite"
              >
                {insightsStatus === "loading" && (
                  <div className="insight-skeleton" role="status">
                    <div className="skeleton-line skeleton-lg" />
                    <div className="skeleton-line skeleton-md" />
                    <p className="state-text">
                      Menyiapkan gambaran singkat kondisi Penajam Paser Utara...
                    </p>
                  </div>
                )}

                {insightsStatus === "error" && (
                  <div className="state-box state-box-plain">
                    <h3 className="state-title">Ringkasan belum dapat dimuat</h3>
                    <p className="state-text">{insightsError}</p>
                    <div className="state-actions">
                      <button
                        type="button"
                        className="action-btn"
                        onClick={() => void loadInsights(true)}
                      >
                        Muat Ulang
                      </button>
                      <a
                        href={buildAllstatsUrl(
                          "Indikator strategis Kabupaten Penajam Paser Utara",
                          theme
                        )}
                        className="text-link"
                      >
                        Buka Allstats Desk
                      </a>
                    </div>
                  </div>
                )}

                {insightsStatus === "ready" && insights && (
                  <>
                    <div className="insight-head">
                      <h3 className="insight-headline">
                        {insights.headline || "Gambaran Singkat Kondisi PPU"}
                      </h3>
                      <button
                        type="button"
                        className="insight-refresh-btn"
                        aria-label="Perbarui ringkasan insight indikator"
                        disabled={isRefreshingInsights}
                        onClick={() => void loadInsights(true)}
                      >
                        {isRefreshingInsights ? "Memuat..." : "Perbarui"}
                      </button>
                    </div>
                    <p className="insight-summary">{insights.summary}</p>
                    {Array.isArray(insights.highlights) &&
                      insights.highlights.length > 0 && (
                        <ul className="insight-list">
                          {insights.highlights.slice(0, 3).map((item) => (
                            <li key={item.topic}>
                              <strong>{item.topic}: </strong>
                              {item.text}
                            </li>
                          ))}
                        </ul>
                      )}
                    {Array.isArray(insights.followUps) &&
                      insights.followUps.length > 0 && (
                        <div className="insight-followups">
                          {insights.followUps.slice(0, 2).map((q) => (
                            <a
                              key={q}
                              href={buildAllstatsUrl(q, theme)}
                              className="insight-followup"
                            >
                              {q}
                            </a>
                          ))}
                        </div>
                      )}
                  </>
                )}
              </div>
            </aside>

            <div
              id="indicators-container"
              className="data-ledger-wrap"
              aria-live="polite"
            >
              {indicatorsState === "loading" && (
                <div className="state-box" role="status">
                  <div className="skeleton-line skeleton-lg" />
                  <div className="skeleton-line skeleton-md" />
                  <p className="state-text">
                    Memuat daftar indikator resmi Penajam Paser Utara...
                  </p>
                </div>
              )}

              {indicatorsState === "error" && (
                <div className="state-box">
                  <h3 className="state-title">
                    Indikator sedang tidak tersedia
                  </h3>
                  <p className="state-text">{indicatorsError}</p>
                  <div className="state-actions">
                    <button
                      type="button"
                      className="action-btn"
                      onClick={() => void loadPpuData()}
                    >
                      Muat Ulang
                    </button>
                    <a
                      href="https://ppukab.bps.go.id"
                      target="_blank"
                      rel="noopener"
                      className="action-btn"
                    >
                      Buka ppukab.bps.go.id
                    </a>
                  </div>
                </div>
              )}

              {indicatorsState === "ready" && indicators.length === 0 && (
                <div className="state-box">
                  <h3 className="state-title">
                    Indikator daerah belum tersedia
                  </h3>
                  <p className="state-text">
                    Daftar indikator saat ini kosong. Anda dapat menelusuri
                    tabel lengkap Penajam Paser Utara di Allstats Desk.
                  </p>
                  <div className="state-actions">
                    <a href={allstatsHomeUrl} className="action-btn">
                      Cari di Allstats Desk
                    </a>
                  </div>
                </div>
              )}

              {indicatorsState === "ready" && flagship && (
                <div className="data-ledger-panel">
                  <article className="flagship-row">
                    <div className="flagship-photo-wrap">
                      <picture>
                        <source
                          srcSet="/assets/ppu/ornamen-garuda-vertikal.webp"
                          type="image/webp"
                        />
                        <img
                          src="/assets/ppu/ornamen-garuda-vertikal.jpg"
                          alt="Petugas BPS Kabupaten Penajam Paser Utara mendata warga di depan sayap Garuda"
                          width={720}
                          height={1280}
                          loading="lazy"
                          decoding="async"
                          className="flagship-photo"
                        />
                      </picture>
                    </div>

                    <div className="flagship-body">
                      <div>
                        <p className="flagship-eyebrow">
                          {["Sorotan Utama", flagship.period]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <h3 className="flagship-title">{flagship.title}</h3>
                        <div className="flagship-kpi">
                          <span className="flagship-value tabular-nums">
                            {formatDisplayValue(flagship)}
                          </span>
                          {flagship.unit && (
                            <span className="flagship-unit">{flagship.unit}</span>
                          )}
                        </div>
                        <div className="flagship-meta-row">
                          {(() => {
                            const delta = computeDelta(
                              trendMap[String(flagship.varId)]?.points
                            );
                            if (!delta) {
                              return (
                                <span className="ledger-period">
                                  Sumber resmi ppukab.bps.go.id
                                </span>
                              );
                            }
                            const favorable = isLowerBetterMetric(flagship.title)
                              ? delta.diff <= 0
                              : delta.diff >= 0;
                            return (
                              <span
                                className={`delta-text tabular-nums${favorable ? " delta-text-good" : ""}`}
                              >
                                {delta.label}
                              </span>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flagship-spark">
                        {Array.isArray(trendMap[String(flagship.varId)]?.points) &&
                          (trendMap[String(flagship.varId)]?.points?.length || 0) >=
                            2 && (
                            <SparklineSvg
                              points={trendMap[String(flagship.varId)].points!}
                            />
                          )}
                      </div>

                      <div className="flagship-actions">
                        {flagship.varId && (
                          <button
                            type="button"
                            className="action-btn"
                            onClick={() => jumpToTrend(flagship)}
                          >
                            Lihat tren
                          </button>
                        )}
                        <a
                          href={flagship.officialUrl || "https://ppukab.bps.go.id"}
                          target="_blank"
                          rel="noopener"
                          className="text-link"
                        >
                          Tabel resmi BPS
                        </a>
                      </div>
                    </div>
                  </article>

                  {otherIndicators.length > 0 && (
                    <div className="ledger-list">
                      {otherIndicators.map((item) => {
                        const pts = trendMap[String(item.varId)]?.points;
                        const delta = computeDelta(pts);
                        const favorable =
                          delta &&
                          (isLowerBetterMetric(item.title)
                            ? delta.diff <= 0
                            : delta.diff >= 0);

                        return (
                          <article key={item.id || item.varId} className="ledger-row">
                            <div>
                              <h3 className="ledger-title">{item.title}</h3>
                              <p className="ledger-period">
                                {item.period || "Kabupaten Penajam Paser Utara"}
                              </p>
                            </div>

                            <div className="ledger-metric">
                              <span className="ledger-value tabular-nums">
                                {formatDisplayValue(item)}
                              </span>
                              {item.unit && (
                                <span className="ledger-unit">{item.unit}</span>
                              )}
                            </div>

                            <div className="ledger-spark">
                              {Array.isArray(pts) && pts.length >= 2 && (
                                <SparklineSvg points={pts} />
                              )}
                              {delta && (
                                <span
                                  className={`delta-text tabular-nums${favorable ? " delta-text-good" : ""}`}
                                >
                                  {delta.label}
                                </span>
                              )}
                            </div>

                            {item.varId ? (
                              <button
                                type="button"
                                className="ledger-action"
                                onClick={() => jumpToTrend(item)}
                              >
                                Lihat tren
                              </button>
                            ) : (
                              <a
                                href={buildAllstatsUrl(
                                  `${item.title} Kabupaten Penajam Paser Utara`,
                                  theme
                                )}
                                className="ledger-action"
                              >
                                Cari
                              </a>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <section id="tren" className="trend-band" aria-labelledby="tren-heading">
          <div className="container">
            <div className="trend-header">
              <div>
                <p className="section-index">02 · Seri Waktu</p>
                <h2 id="tren-heading" className="section-heading">
                  Pergerakan Lintas Tahun
                </h2>
              </div>
              <p className="section-lead trend-lead">
                Pilih indikator untuk mengamati perubahan lima tahun terakhir
                secara runtut.
              </p>
            </div>

            <div
              id="trend-selector-list"
              className="trend-tabs"
              role="tablist"
              aria-label="Pilih indikator tren"
            >
              {trendCandidates.map((item, idx) => {
                const active =
                  activeTrendItem &&
                  String(activeTrendItem.varId) === String(item.varId);
                return (
                  <button
                    key={item.varId}
                    ref={(el) => {
                      trendTabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-controls="trend-chart-stage"
                    aria-selected={Boolean(active)}
                    tabIndex={active ? 0 : -1}
                    className={`trend-tab${active ? " is-active" : ""}`}
                    onClick={() => void selectTrendIndicator(item)}
                    onKeyDown={(e) => {
                      let nextIdx: number | null = null;
                      if (e.key === "ArrowRight")
                        nextIdx = (idx + 1) % trendCandidates.length;
                      else if (e.key === "ArrowLeft")
                        nextIdx =
                          (idx - 1 + trendCandidates.length) %
                          trendCandidates.length;
                      else if (e.key === "Home") nextIdx = 0;
                      else if (e.key === "End")
                        nextIdx = trendCandidates.length - 1;
                      if (nextIdx === null || !trendCandidates[nextIdx]) return;
                      e.preventDefault();
                      void selectTrendIndicator(trendCandidates[nextIdx]);
                      trendTabRefs.current[nextIdx]?.focus();
                    }}
                  >
                    {item.title}
                  </button>
                );
              })}
            </div>

            <div className="trend-stage-card">
              <div className="trend-stage-head">
                <h3 id="trend-active-title" className="trend-active-title">
                  {activeTrendItem?.title || "Indeks Pembangunan Manusia (IPM)"}
                </h3>
                <a
                  id="trend-analyze-link"
                  href={buildAllstatsUrl(
                    `${activeTrendItem?.title || "Indikator strategis"} Kabupaten Penajam Paser Utara`,
                    theme
                  )}
                  className="text-link"
                >
                  Buka di Allstats Desk
                </a>
              </div>

              <div
                id="trend-chart-stage"
                className="trend-chart-stage"
                aria-live="polite"
              >
                {trendStatus === "loading" && (
                  <div className="state-box state-box-plain" role="status">
                    <div className="skeleton-line skeleton-lg" />
                    <p className="state-text">Memuat seri waktu indikator...</p>
                  </div>
                )}

                {trendStatus === "error" && (
                  <div className="state-box state-box-plain">
                    <h3 className="state-title">Gagal memuat grafik tren</h3>
                    <p className="state-text">{trendError}</p>
                    <div className="state-actions">
                      <button
                        type="button"
                        className="action-btn"
                        onClick={() => {
                          if (activeTrendItem) {
                            void selectTrendIndicator(activeTrendItem, true);
                          } else {
                            void loadPpuData();
                          }
                        }}
                      >
                        Muat Ulang
                      </button>
                    </div>
                  </div>
                )}

                {trendStatus === "ready" &&
                  (!activeTrendPayload ||
                    !Array.isArray(activeTrendPayload.points) ||
                    activeTrendPayload.points.length === 0) && (
                    <div className="state-box state-box-plain">
                      <h3 className="state-title">Seri waktu belum tersedia</h3>
                      <p className="state-text">
                        Indikator ini belum memiliki data beberapa tahun untuk
                        ditampilkan sebagai grafik.
                      </p>
                      <div className="state-actions">
                        <a
                          href={buildAllstatsUrl(
                            `${activeTrendItem?.title || "Indikator"} Kabupaten Penajam Paser Utara`,
                            theme
                          )}
                          className="action-btn"
                        >
                          Buka Allstats Desk
                        </a>
                      </div>
                    </div>
                  )}

                {trendStatus === "ready" &&
                  activeTrendPayload &&
                  Array.isArray(activeTrendPayload.points) &&
                  activeTrendPayload.points.length > 0 && (
                    <TrendChartSvg
                      data={activeTrendPayload}
                      activePointIdx={activePointIdx}
                      onSelectPoint={setActivePointIdx}
                    />
                  )}
              </div>
            </div>
          </div>
        </section>

        <section
          id="layanan"
          className="services-section"
          aria-labelledby="layanan-heading"
        >
          <div className="container">
            <div className="services-header">
              <p className="section-index">03 · Akses Publik</p>
              <h2 id="layanan-heading" className="section-heading">
                Layanan &amp; Potret Lapangan
              </h2>
            </div>

            <div className="editorial-services">
              <article className="service-column">
                <h3 className="service-title">Allstats Desk</h3>
                <p className="service-desc">
                  Mesin pencari statistik resmi untuk menemukan tabel
                  interaktif, grafik seri waktu, publikasi PDF, dan Berita Resmi
                  Statistik Kabupaten Penajam Paser Utara dalam satu pertanyaan.
                </p>
                <a
                  href={allstatsHomeUrl}
                  className="service-btn service-btn-primary"
                >
                  Buka Allstats Desk
                </a>
              </article>

              <article className="service-column">
                <h3 className="service-title">Halo BPSPPU</h3>
                <p className="service-desc">
                  Kanal konsultasi data langsung bersama petugas Pelayanan
                  Statistik Terpadu untuk kebutuhan riset, perencanaan daerah,
                  serta verifikasi tabel resmi.
                </p>
                <a
                  href="https://halo.bpsppu.com"
                  className="service-btn service-btn-neutral"
                  target="_blank"
                  rel="noopener"
                >
                  Mulai Konsultasi
                </a>
              </article>
            </div>

            <div className="editorial-collage">
              <figure className="collage-item collage-main">
                <div className="collage-frame">
                  <picture>
                    <source
                      srcSet="/assets/ppu/bg-kantor-bps.webp"
                      type="image/webp"
                    />
                    <img
                      src="/assets/ppu/bg-kantor-bps.jpg"
                      alt="Gedung Kantor BPS Kabupaten Penajam Paser Utara"
                      width={1440}
                      height={860}
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <figcaption className="collage-caption">
                  <strong>Kantor BPS Penajam Paser Utara</strong>
                  <span>
                    Pusat diseminasi data resmi di Jl. Provinsi Km. 9,
                    Nipah-Nipah
                  </span>
                </figcaption>
              </figure>

              <figure className="collage-item">
                <div className="collage-frame">
                  <picture>
                    <source
                      srcSet="/assets/ppu/potret-pst.webp"
                      type="image/webp"
                    />
                    <img
                      src="/assets/ppu/potret-pst.jpg"
                      alt="Petugas Pelayanan Statistik Terpadu BPS PPU melayani konsultasi data"
                      width={960}
                      height={600}
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <figcaption className="collage-caption">
                  <strong>Pelayanan Statistik Terpadu</strong>
                  <span>
                    Pendampingan langsung bagi akademisi, pemerintah, dan
                    masyarakat
                  </span>
                </figcaption>
              </figure>

              <figure className="collage-item">
                <div className="collage-frame">
                  <picture>
                    <source
                      srcSet="/assets/ppu/galeri-sumbu-ikn.webp"
                      type="image/webp"
                    />
                    <img
                      src="/assets/ppu/galeri-sumbu-ikn.jpg"
                      alt="Kawasan Sumbu Kebangsaan dan Istana Garuda di Penajam Paser Utara"
                      width={1200}
                      height={760}
                      loading="lazy"
                      decoding="async"
                    />
                  </picture>
                </div>
                <figcaption className="collage-caption">
                  <strong>Sumbu Kebangsaan IKN</strong>
                  <span>Potret wilayah pendataan strategis Serambi Nusantara</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <img
              src="/assets/ppu/logo-bps-black.png"
              alt="Logo Badan Pusat Statistik"
              width={661}
              height={512}
              className="footer-logo brand-logo-black"
            />
            <img
              src="/assets/ppu/logo-bps-white.png"
              alt="Logo Badan Pusat Statistik"
              width={661}
              height={512}
              className="footer-logo brand-logo-white"
            />
            <span>
              BPS Kabupaten Penajam Paser Utara · Jl. Provinsi Km. 9,
              Nipah-Nipah
            </span>
          </div>
          <div className="footer-links">
            <a href="https://ppukab.bps.go.id" target="_blank" rel="noopener">
              ppukab.bps.go.id
            </a>
            <a href="https://halo.bpsppu.com" target="_blank" rel="noopener">
              Halo BPSPPU
            </a>
            <a href={allstatsHomeUrl} className="footer-link-accent">
              Allstats Desk
            </a>
          </div>
        </div>
      </footer>
    </>
  );
}
