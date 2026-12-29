(() => {
  "use strict";

  const ALLSTATS_BASE = "https://searchengine.bpsppu.com/";
  const THEME_STORAGE_KEY = "bpsppu_theme";
  const SHARED_THEME_COOKIE = "bpsppu_theme";
  const SLIDE_INTERVAL_MS = 6500;

  const root = document.documentElement;
  const siteHeader = document.querySelector(".site-header");
  const themeBtn = document.getElementById("theme-toggle");
  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  const mobileDrawer = document.getElementById("mobile-drawer");

  const searchForm = document.getElementById("allstats-search-form");
  const searchDock = document.getElementById("pencarian-dock");
  const searchInput = document.getElementById("allstats-query");
  const searchSubmitBtn = searchForm ? searchForm.querySelector(".composer-submit") : null;
  const searchSubmitLabel = searchSubmitBtn ? searchSubmitBtn.querySelector(".submit-label") : null;
  const modeChips = Array.from(document.querySelectorAll(".mode-chip"));
  const searchFeedback = document.getElementById("search-feedback");
  let activeCommand = null;

  const slides = Array.from(document.querySelectorAll(".hero-slide"));
  const dots = Array.from(document.querySelectorAll(".slide-dot"));
  const slideCaption = document.getElementById("slide-caption");
  const pauseBtn = document.getElementById("slide-pause-btn");

  const indicatorsContainer = document.getElementById("indicators-container");
  const indicatorInsightsEl = document.getElementById("indicator-insights");
  const trendSelectorList = document.getElementById("trend-selector-list");
  const trendChartStage = document.getElementById("trend-chart-stage");
  const trendActiveTitle = document.getElementById("trend-active-title");
  const trendAnalyzeLink = document.getElementById("trend-analyze-link");

  const numberFormatter = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
  const trendPromiseCache = new Map();
  let trendCandidates = [];
  let activeTrendVarId = null;

  function createEl(tag, className, textContent) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (textContent !== undefined && textContent !== null) {
      el.textContent = String(textContent);
    }
    return el;
  }

  // 1. Header Scroll State
  function syncHeaderOnScroll() {
    if (!siteHeader) return;
    siteHeader.classList.toggle("is-scrolled", window.scrollY > 40);
  }
  syncHeaderOnScroll();
  window.addEventListener("scroll", syncHeaderOnScroll, { passive: true });

  // 2. Theme Toggle & Cross-Subdomain Cookie Sync (*.bpsppu.com)
  function readSharedThemeCookie() {
    const match = document.cookie.match(/(?:^|;\s*)bpsppu_theme=(dark|light)(?:;|$)/);
    return match ? match[1] : null;
  }

  function writeSharedThemeCookie(theme) {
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

  function getCurrentTheme() {
    return root.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function syncDirectAllstatsLinks(theme) {
    document.querySelectorAll('a[href^="https://searchengine.bpsppu.com"]').forEach((link) => {
      try {
        const u = new URL(link.href);
        u.searchParams.set("source", "bpsppu");
        u.searchParams.set("theme", theme);
        link.href = u.toString();
      } catch {
        // Ignore malformed URLs
      }
    });
  }

  function applyTheme(theme) {
    const clean = theme === "dark" ? "dark" : "light";
    root.setAttribute("data-theme", clean);
    if (themeBtn) {
      const isDark = clean === "dark";
      themeBtn.setAttribute("aria-pressed", String(isDark));
      themeBtn.setAttribute("aria-label", isDark ? "Ubah ke mode terang" : "Ubah ke mode gelap");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, clean);
    } catch {
      // Ignore storage failures
    }
    writeSharedThemeCookie(clean);
    syncDirectAllstatsLinks(clean);
  }

  try {
    const savedTheme = readSharedThemeCookie() || localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "light" || savedTheme === "dark") {
      applyTheme(savedTheme);
    } else {
      syncDirectAllstatsLinks(getCurrentTheme());
    }
  } catch {
    syncDirectAllstatsLinks(getCurrentTheme());
  }

  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      applyTheme(getCurrentTheme() === "light" ? "dark" : "light");
    });
  }

  // 3. Mobile Drawer + Escape Handling
  function setDrawerOpen(open) {
    if (!mobileDrawer || !mobileMenuBtn) return;
    mobileDrawer.hidden = !open;
    mobileMenuBtn.setAttribute("aria-expanded", String(open));
    mobileMenuBtn.setAttribute("aria-label", open ? "Tutup menu navigasi" : "Buka menu navigasi");
  }

  if (mobileMenuBtn && mobileDrawer) {
    mobileMenuBtn.addEventListener("click", () => setDrawerOpen(mobileDrawer.hidden));
    mobileDrawer.addEventListener("click", (e) => {
      if (e.target.closest("a")) setDrawerOpen(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !mobileDrawer.hidden) {
        setDrawerOpen(false);
        mobileMenuBtn.focus();
      }
    });
  }

  // 4. Hero Wallpaper Slideshow
  let currentSlide = 0;
  let isPaused = Boolean(
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  let slideTimer = null;

  function showSlide(nextIdx) {
    if (slides.length === 0) return;
    currentSlide = ((nextIdx % slides.length) + slides.length) % slides.length;
    slides.forEach((slide, i) => slide.classList.toggle("is-active", i === currentSlide));
    dots.forEach((dot, i) => {
      const active = i === currentSlide;
      dot.classList.toggle("is-active", active);
      dot.setAttribute("aria-pressed", String(active));
    });
    if (slideCaption) {
      slideCaption.textContent = slides[currentSlide].getAttribute("data-label") || "";
    }
  }

  function syncPauseButton() {
    if (!pauseBtn) return;
    pauseBtn.setAttribute("aria-pressed", String(isPaused));
    pauseBtn.setAttribute("aria-label", isPaused ? "Lanjutkan pergantian foto" : "Jeda pergantian foto");
  }

  function startSlideshow() {
    if (slideTimer) clearInterval(slideTimer);
    if (isPaused || slides.length < 2) return;
    slideTimer = setInterval(() => showSlide(currentSlide + 1), SLIDE_INTERVAL_MS);
  }

  dots.forEach((dot) => {
    dot.addEventListener("click", () => {
      const idx = Number.parseInt(dot.getAttribute("data-slide") || "0", 10);
      showSlide(idx);
      startSlideshow();
    });
  });

  if (pauseBtn) {
    syncPauseButton();
    pauseBtn.addEventListener("click", () => {
      isPaused = !isPaused;
      syncPauseButton();
      if (isPaused && slideTimer) {
        clearInterval(slideTimer);
      } else {
        startSlideshow();
      }
    });
  }
  startSlideshow();

  // 5. Allstats Desk Search Handoff
  function buildAllstatsUrl(query) {
    const u = new URL(ALLSTATS_BASE);
    u.searchParams.set("q", query);
    u.searchParams.set("source", "bpsppu");
    u.searchParams.set("theme", getCurrentTheme());
    return u.toString();
  }

  function resetHandoffState() {
    if (searchDock) searchDock.classList.remove("is-handoff");
    if (searchSubmitBtn) {
      searchSubmitBtn.disabled = false;
      if (searchSubmitLabel) searchSubmitLabel.textContent = "Kirim";
      else searchSubmitBtn.textContent = "Kirim";
    }
    if (searchFeedback) searchFeedback.hidden = true;
  }

  function resizeComposerInput() {
    if (!searchInput || searchInput.tagName !== "TEXTAREA") return;
    searchInput.style.height = "auto";
    searchInput.style.height = `${Math.min(searchInput.scrollHeight, 160)}px`;
  }

  modeChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const cmd = chip.getAttribute("data-command");
      activeCommand = activeCommand === cmd ? null : cmd;
      modeChips.forEach((c) => {
        const selected = c.getAttribute("data-command") === activeCommand;
        c.classList.toggle("is-active", selected);
        c.setAttribute("aria-pressed", String(selected));
      });
      if (searchInput) searchInput.focus();
    });
  });

  window.addEventListener("pageshow", resetHandoffState);

  function submitToAllstats(rawQuery) {
    const clean = String(rawQuery || "").trim().slice(0, 500);
    if (!clean) {
      if (searchFeedback) {
        searchFeedback.textContent = "Masukkan kata kunci statistik terlebih dahulu.";
        searchFeedback.hidden = false;
      }
      if (searchInput) searchInput.focus();
      return;
    }

    const finalQuery =
      activeCommand && !clean.startsWith("/") ? `${activeCommand} ${clean}` : clean;

    if (searchFeedback) {
      searchFeedback.textContent = "Membuka hasil pencarian di Allstats Desk...";
      searchFeedback.hidden = false;
    }
    if (searchSubmitBtn) {
      searchSubmitBtn.disabled = true;
      if (searchSubmitLabel) searchSubmitLabel.textContent = "Membuka...";
      else searchSubmitBtn.textContent = "Membuka...";
    }
    if (searchDock) searchDock.classList.add("is-handoff");

    const prefersReducedMotion = Boolean(
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
    const targetUrl = buildAllstatsUrl(finalQuery);
    if (prefersReducedMotion) {
      window.location.href = targetUrl;
      return;
    }
    window.setTimeout(() => {
      window.location.href = targetUrl;
    }, 140);
  }

  if (searchForm && searchInput) {
    searchForm.addEventListener("submit", (e) => {
      e.preventDefault();
      submitToAllstats(searchInput.value);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submitToAllstats(searchInput.value);
      }
    });
    searchInput.addEventListener("input", () => {
      resizeComposerInput();
      if (searchFeedback && !searchFeedback.hidden) {
        searchFeedback.hidden = true;
      }
    });
  }

  // 6. Data Helpers & Safe DOM Rendering
  function formatDisplayValue(item) {
    if (typeof item.value === "number" && Number.isFinite(item.value)) {
      return numberFormatter.format(item.value);
    }
    return item.rawValue || "Data belum tersedia";
  }

  function isLowerBetterMetric(title) {
    const t = String(title || "").toLowerCase();
    return (/persentase.*miskin|kemiskinan/.test(t) && !/garis/.test(t)) || /pengangguran|\btpt\b/.test(t);
  }

  function pickFlagshipIndex(items) {
    const idx = items.findIndex((it) => /pembangunan manusia|\bipm\b/i.test(it.title));
    return idx >= 0 ? idx : 0;
  }

  function fetchTrendSeries(varId) {
    const key = String(varId);
    if (trendPromiseCache.has(key)) {
      return trendPromiseCache.get(key);
    }
    const promise = fetch(`/api/ppu/trend/${encodeURIComponent(key)}`)
      .then(async (res) => {
        const payload = await res.json();
        return { ok: Boolean(res.ok && payload && payload.ok), payload };
      })
      .catch(() => ({ ok: false, payload: null }));
    trendPromiseCache.set(key, promise);
    return promise;
  }

  function createSparklineSvg(points) {
    const svgNS = "http://www.w3.org/2000/svg";
    const W = 180;
    const H = 40;
    const padX = 4;
    const padY = 5;
    const vals = points.map((p) => p.value);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = maxVal - minVal || 1;
    const coords = points.map((p, i) => {
      const x = points.length === 1 ? W / 2 : padX + (i * (W - padX * 2)) / (points.length - 1);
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

    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("class", "sparkline-svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");

    const line = document.createElementNS(svgNS, "path");
    line.setAttribute("class", "spark-line");
    line.setAttribute("d", linePath);
    svg.appendChild(line);

    const dot = document.createElementNS(svgNS, "circle");
    dot.setAttribute("class", "spark-dot");
    dot.setAttribute("cx", String(last.x));
    dot.setAttribute("cy", String(last.y));
    dot.setAttribute("r", "3");
    svg.appendChild(dot);

    return svg;
  }

  function computeDelta(points) {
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

  function hydrateSparkline(item, sparkHost, deltaHost) {
    if (!item || !item.varId || !sparkHost) return;
    fetchTrendSeries(item.varId).then(({ ok, payload }) => {
      if (!ok || !payload || !Array.isArray(payload.points) || payload.points.length < 2) return;
      sparkHost.replaceChildren(createSparklineSvg(payload.points));
      const delta = computeDelta(payload.points);
      if (!delta || !deltaHost) return;
      const favorable = isLowerBetterMetric(item.title) ? delta.diff <= 0 : delta.diff >= 0;
      const cls = `delta-text tabular-nums${favorable ? " delta-text-good" : ""}`;
      deltaHost.replaceChildren(createEl("span", cls, delta.label));
    });
  }

  function renderStateBox(container, title, text, actions, plain = false) {
    const box = createEl("div", `state-box${plain ? " state-box-plain" : ""}`);
    box.appendChild(createEl("h3", "state-title", title));
    box.appendChild(createEl("p", "state-text", text));
    if (Array.isArray(actions) && actions.length > 0) {
      const row = createEl("div", "state-actions");
      actions.forEach((act) => row.appendChild(act));
      box.appendChild(row);
    }
    container.replaceChildren(box);
  }

  function createRetryButton(onClick) {
    const btn = createEl("button", "action-btn", "Muat Ulang");
    btn.type = "button";
    btn.addEventListener("click", onClick);
    return btn;
  }

  // 7. Data Ledger Rendering
  function renderIndicators(items) {
    if (!indicatorsContainer) return;
    if (!Array.isArray(items) || items.length === 0) {
      const link = createEl("a", "action-btn", "Cari di Allstats Desk");
      link.href = ALLSTATS_BASE;
      renderStateBox(
        indicatorsContainer,
        "Indikator daerah belum tersedia",
        "Daftar indikator saat ini kosong. Anda dapat menelusuri tabel lengkap Penajam Paser Utara di Allstats Desk.",
        [link]
      );
      return;
    }

    const flagshipIdx = pickFlagshipIndex(items);
    const flagship = items[flagshipIdx];
    const others = items.filter((_, i) => i !== flagshipIdx).slice(0, 5);

    const panel = createEl("div", "data-ledger-panel");

    // Flagship row with framed Garuda PPU documentary photo
    const flagshipEl = createEl("article", "flagship-row");
    const photoWrap = createEl("div", "flagship-photo-wrap");
    const pic = document.createElement("picture");
    const webp = document.createElement("source");
    webp.srcset = "/assets/ppu/ornamen-garuda-vertikal.webp";
    webp.type = "image/webp";
    const img = createEl("img", "flagship-photo");
    img.src = "/assets/ppu/ornamen-garuda-vertikal.jpg";
    img.alt = "Petugas BPS Kabupaten Penajam Paser Utara mendata warga di depan sayap Garuda";
    img.width = 720;
    img.height = 1280;
    img.loading = "lazy";
    img.decoding = "async";
    pic.appendChild(webp);
    pic.appendChild(img);
    photoWrap.appendChild(pic);
    flagshipEl.appendChild(photoWrap);

    const body = createEl("div", "flagship-body");
    const top = createEl("div");
    top.appendChild(
      createEl("p", "flagship-eyebrow", ["Sorotan Utama", flagship.period].filter(Boolean).join(" · "))
    );
    top.appendChild(createEl("h3", "flagship-title", flagship.title));

    const kpi = createEl("div", "flagship-kpi");
    kpi.appendChild(createEl("span", "flagship-value tabular-nums", formatDisplayValue(flagship)));
    if (flagship.unit) {
      kpi.appendChild(createEl("span", "flagship-unit", flagship.unit));
    }
    top.appendChild(kpi);

    const metaRow = createEl("div", "flagship-meta-row");
    const flagDeltaHost = createEl("div");
    flagDeltaHost.appendChild(createEl("span", "ledger-period", "Sumber resmi ppukab.bps.go.id"));
    metaRow.appendChild(flagDeltaHost);
    top.appendChild(metaRow);
    body.appendChild(top);

    const flagSparkHost = createEl("div", "flagship-spark");
    body.appendChild(flagSparkHost);

    const actions = createEl("div", "flagship-actions");
    if (flagship.varId) {
      const btn = createEl("button", "action-btn", "Lihat tren");
      btn.type = "button";
      btn.addEventListener("click", () => {
        selectTrendIndicator(flagship);
        const trenEl = document.getElementById("tren");
        if (trenEl) trenEl.scrollIntoView({ behavior: "smooth" });
      });
      actions.appendChild(btn);
    }

    const officialLink = createEl("a", "text-link", "Tabel resmi BPS");
    officialLink.href = flagship.officialUrl || "https://ppukab.bps.go.id";
    officialLink.target = "_blank";
    officialLink.rel = "noopener";
    actions.appendChild(officialLink);
    body.appendChild(actions);

    flagshipEl.appendChild(body);
    panel.appendChild(flagshipEl);
    hydrateSparkline(flagship, flagSparkHost, flagDeltaHost);

    // Horizontal-ruled ledger rows for remaining indicators
    if (others.length > 0) {
      const list = createEl("div", "ledger-list");
      others.forEach((item) => {
        const row = createEl("article", "ledger-row");

        const infoCol = createEl("div");
        infoCol.appendChild(createEl("h3", "ledger-title", item.title));
        infoCol.appendChild(
          createEl("p", "ledger-period", item.period || "Kabupaten Penajam Paser Utara")
        );
        row.appendChild(infoCol);

        const metricCol = createEl("div", "ledger-metric");
        metricCol.appendChild(createEl("span", "ledger-value tabular-nums", formatDisplayValue(item)));
        if (item.unit) {
          metricCol.appendChild(createEl("span", "ledger-unit", item.unit));
        }
        row.appendChild(metricCol);

        const sparkCol = createEl("div", "ledger-spark");
        const sparkHost = createEl("div");
        const deltaHost = createEl("div");
        sparkCol.appendChild(sparkHost);
        sparkCol.appendChild(deltaHost);
        row.appendChild(sparkCol);

        if (item.varId) {
          const btn = createEl("button", "ledger-action", "Lihat tren");
          btn.type = "button";
          btn.addEventListener("click", () => {
            selectTrendIndicator(item);
            const trenEl = document.getElementById("tren");
            if (trenEl) trenEl.scrollIntoView({ behavior: "smooth" });
          });
          row.appendChild(btn);
        } else {
          const link = createEl("a", "ledger-action", "Cari");
          link.href = buildAllstatsUrl(`${item.title} Kabupaten Penajam Paser Utara`);
          row.appendChild(link);
        }

        list.appendChild(row);
        hydrateSparkline(item, sparkHost, deltaHost);
      });
      panel.appendChild(list);
    }

    indicatorsContainer.replaceChildren(panel);
  }

  // 8. Editorial Insights Rendering
  function renderInsightsLoading() {
    if (!indicatorInsightsEl) return;
    const wrap = createEl("div", "insight-skeleton");
    wrap.setAttribute("role", "status");
    wrap.appendChild(createEl("div", "skeleton-line skeleton-lg"));
    wrap.appendChild(createEl("div", "skeleton-line skeleton-md"));
    wrap.appendChild(createEl("p", "state-text", "Menyiapkan gambaran singkat kondisi Penajam Paser Utara..."));
    indicatorInsightsEl.replaceChildren(wrap);
  }

  function renderInsightsError(message) {
    if (!indicatorInsightsEl) return;
    const askLink = createEl("a", "text-link", "Buka Allstats Desk");
    askLink.href = buildAllstatsUrl("Indikator strategis Kabupaten Penajam Paser Utara");
    renderStateBox(
      indicatorInsightsEl,
      "Ringkasan belum dapat dimuat",
      message || "Terjadi kendala saat menyusun ringkasan data. Silakan muat ulang atau telusuri di Allstats Desk.",
      [createRetryButton(() => loadInsights(true)), askLink],
      true
    );
  }

  function renderInsightsPanel(data) {
    if (!indicatorInsightsEl) return;
    if (!data || !data.ok || !data.summary) {
      renderInsightsError(data && data.message);
      return;
    }

    const fragment = document.createDocumentFragment();
    const head = createEl("div", "insight-head");
    head.appendChild(createEl("h3", "insight-headline", data.headline || "Gambaran Singkat Kondisi PPU"));

    const refreshBtn = createEl("button", "insight-refresh-btn", "Perbarui");
    refreshBtn.type = "button";
    refreshBtn.setAttribute("aria-label", "Perbarui ringkasan insight indikator");
    refreshBtn.addEventListener("click", () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = "Memuat...";
      loadInsights(true);
    });
    head.appendChild(refreshBtn);
    fragment.appendChild(head);

    fragment.appendChild(createEl("p", "insight-summary", data.summary));

    if (Array.isArray(data.highlights) && data.highlights.length > 0) {
      const list = createEl("ul", "insight-list");
      data.highlights.slice(0, 3).forEach((item) => {
        const li = document.createElement("li");
        li.appendChild(createEl("strong", null, `${item.topic}: `));
        li.appendChild(document.createTextNode(item.text));
        list.appendChild(li);
      });
      fragment.appendChild(list);
    }

    const followUps = Array.isArray(data.followUps) ? data.followUps.slice(0, 2) : [];
    if (followUps.length > 0) {
      const linksWrap = createEl("div", "insight-followups");
      followUps.forEach((question) => {
        const qLink = createEl("a", "insight-followup", question);
        qLink.href = buildAllstatsUrl(question);
        linksWrap.appendChild(qLink);
      });
      fragment.appendChild(linksWrap);
    }

    indicatorInsightsEl.replaceChildren(fragment);
  }

  async function loadInsights(forceRefresh = false) {
    if (!indicatorInsightsEl) return;
    renderInsightsLoading();
    try {
      const url = forceRefresh ? "/api/ppu/insights?refresh=1" : "/api/ppu/insights";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        renderInsightsError(data && data.message);
        return;
      }
      renderInsightsPanel(data);
    } catch {
      renderInsightsError("Koneksi terganggu saat memuat ringkasan data.");
    }
  }

  // 9. Multi-Year Trend Chart & Accessible Horizontal Tabs
  function renderTrendChart(data) {
    if (!trendChartStage) return;
    const points = Array.isArray(data.points) ? data.points : [];
    if (points.length === 0) {
      const link = createEl("a", "action-btn", "Buka Allstats Desk");
      link.href = buildAllstatsUrl(`${data.title || "Indikator"} Kabupaten Penajam Paser Utara`);
      renderStateBox(
        trendChartStage,
        "Seri waktu belum tersedia",
        "Indikator ini belum memiliki data beberapa tahun untuk ditampilkan sebagai grafik.",
        [link],
        true
      );
      return;
    }

    const svgNS = "http://www.w3.org/2000/svg";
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
      const x = points.length === 1 ? W / 2 : padX + (idx * (W - padX * 2)) / (points.length - 1);
      const y = botY - ((p.value - yMin) / (yMax - yMin)) * (botY - topY);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), year: p.year, value: p.value };
    });

    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("class", "trend-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `Grafik tren ${data.title}`);

    const defs = document.createElementNS(svgNS, "defs");
    const grad = document.createElementNS(svgNS, "linearGradient");
    grad.setAttribute("id", "bpsAreaGrad");
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");
    const s1 = document.createElementNS(svgNS, "stop");
    s1.setAttribute("offset", "0%");
    s1.setAttribute("stop-color", "var(--chart-1)");
    s1.setAttribute("stop-opacity", "0.20");
    const s2 = document.createElementNS(svgNS, "stop");
    s2.setAttribute("offset", "100%");
    s2.setAttribute("stop-color", "var(--chart-1)");
    s2.setAttribute("stop-opacity", "0");
    grad.appendChild(s1);
    grad.appendChild(s2);
    defs.appendChild(grad);
    svg.appendChild(defs);

    [34, 93, 152, 212].forEach((gy) => {
      const gridLine = document.createElementNS(svgNS, "line");
      gridLine.setAttribute("x1", "12");
      gridLine.setAttribute("y1", String(gy));
      gridLine.setAttribute("x2", String(W - 12));
      gridLine.setAttribute("y2", String(gy));
      gridLine.setAttribute("stroke", gy === 212 ? "var(--border-strong)" : "var(--grid-line)");
      gridLine.setAttribute("stroke-width", "1");
      svg.appendChild(gridLine);
    });

    let lineD = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 1; i < coords.length; i += 1) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const cx = Number(((prev.x + curr.x) / 2).toFixed(1));
      lineD += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }

    const last = coords[coords.length - 1];
    const areaPath = document.createElementNS(svgNS, "path");
    areaPath.setAttribute("d", `${lineD} L ${last.x} ${botY} L ${coords[0].x} ${botY} Z`);
    areaPath.setAttribute("fill", "url(#bpsAreaGrad)");
    svg.appendChild(areaPath);

    const strokePath = document.createElementNS(svgNS, "path");
    strokePath.setAttribute("d", lineD);
    strokePath.setAttribute("fill", "none");
    strokePath.setAttribute("stroke", "var(--chart-1)");
    strokePath.setAttribute("stroke-width", "2.6");
    strokePath.setAttribute("stroke-linecap", "round");
    svg.appendChild(strokePath);

    coords.forEach((pt, idx) => {
      const dot = document.createElementNS(svgNS, "circle");
      dot.setAttribute("cx", String(pt.x));
      dot.setAttribute("cy", String(pt.y));
      dot.setAttribute("r", idx === coords.length - 1 ? "6" : "4");
      dot.setAttribute("fill", idx === coords.length - 1 ? "var(--text-primary)" : "var(--chart-1)");
      dot.setAttribute("stroke", "var(--bg-surface)");
      dot.setAttribute("stroke-width", "2");
      svg.appendChild(dot);
    });

    const metaBar = createEl("div", "trend-meta-bar");
    const tooltip = createEl("p", "trend-tooltip tabular-nums");
    const unitSuffix = data.unit ? ` ${data.unit}` : "";
    tooltip.textContent = `${last.year}: ${numberFormatter.format(last.value)}${unitSuffix}`;
    metaBar.appendChild(tooltip);

    const yearsRow = createEl("div", "trend-years");
    coords.forEach((pt, idx) => {
      const btn = createEl(
        "button",
        `year-btn tabular-nums${idx === coords.length - 1 ? " is-active" : ""}`,
        pt.year
      );
      btn.type = "button";
      btn.setAttribute("aria-label", `Tahun ${pt.year}: ${numberFormatter.format(pt.value)}${unitSuffix}`);
      const showPoint = () => {
        tooltip.textContent = `${pt.year}: ${numberFormatter.format(pt.value)}${unitSuffix}`;
        yearsRow.querySelectorAll(".year-btn").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
      };
      btn.addEventListener("mouseenter", showPoint);
      btn.addEventListener("focus", showPoint);
      btn.addEventListener("click", showPoint);
      yearsRow.appendChild(btn);
    });
    metaBar.appendChild(yearsRow);

    trendChartStage.replaceChildren(svg, metaBar);
  }

  async function selectTrendIndicator(item) {
    if (!item || !item.varId) return;
    activeTrendVarId = item.varId;

    if (trendActiveTitle) trendActiveTitle.textContent = item.title;
    if (trendAnalyzeLink) {
      trendAnalyzeLink.href = buildAllstatsUrl(`${item.title} Kabupaten Penajam Paser Utara`);
    }

    if (trendSelectorList) {
      trendSelectorList.querySelectorAll(".trend-tab").forEach((btn) => {
        const active = btn.getAttribute("data-var-id") === String(item.varId);
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
        btn.setAttribute("tabindex", active ? "0" : "-1");
      });
    }

    if (trendChartStage) {
      const box = createEl("div", "state-box state-box-plain");
      box.setAttribute("role", "status");
      box.appendChild(createEl("div", "skeleton-line skeleton-lg"));
      box.appendChild(createEl("p", "state-text", `Memuat seri waktu ${item.title}...`));
      trendChartStage.replaceChildren(box);
    }

    const { ok, payload } = await fetchTrendSeries(item.varId);
    if (String(activeTrendVarId) !== String(item.varId)) return;
    if (!ok || !payload) {
      const retryBtn = createRetryButton(() => {
        trendPromiseCache.delete(String(item.varId));
        selectTrendIndicator(item);
      });
      renderStateBox(
        trendChartStage,
        "Gagal memuat grafik tren",
        (payload && payload.message) || "Terjadi kendala saat mengambil seri waktu indikator.",
        [retryBtn],
        true
      );
      return;
    }

    renderTrendChart(payload);
  }

  function setupTrendSelectors(items) {
    if (!trendSelectorList) return;
    trendCandidates = items.filter((it) => it.varId).slice(0, 5);
    trendSelectorList.replaceChildren();

    if (trendCandidates.length === 0) {
      const link = createEl("a", "action-btn", "Cari di Allstats Desk");
      link.href = ALLSTATS_BASE;
      renderStateBox(
        trendChartStage,
        "Belum ada seri waktu tersedia",
        "Belum ditemukan variabel seri waktu pada ringkasan saat ini.",
        [link],
        true
      );
      return;
    }

    trendCandidates.forEach((item, idx) => {
      const btn = createEl("button", `trend-tab${idx === 0 ? " is-active" : ""}`, item.title);
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-controls", "trend-chart-stage");
      btn.setAttribute("data-var-id", String(item.varId));
      btn.setAttribute("aria-selected", String(idx === 0));
      btn.setAttribute("tabindex", idx === 0 ? "0" : "-1");
      btn.addEventListener("click", () => selectTrendIndicator(item));
      btn.addEventListener("keydown", (e) => {
        const tabs = Array.from(trendSelectorList.querySelectorAll(".trend-tab"));
        let nextIdx = null;
        if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
        else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") nextIdx = 0;
        else if (e.key === "End") nextIdx = tabs.length - 1;
        if (nextIdx === null || !trendCandidates[nextIdx]) return;
        e.preventDefault();
        selectTrendIndicator(trendCandidates[nextIdx]);
        tabs[nextIdx].focus();
      });
      trendSelectorList.appendChild(btn);
    });

    const first = trendCandidates[pickFlagshipIndex(trendCandidates)] || trendCandidates[0];
    selectTrendIndicator(first);
  }

  // 10. Initial Data Load
  async function loadPpuData() {
    if (!indicatorsContainer) return;
    try {
      const res = await fetch("/api/ppu/indicators");
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const portalBtn = createEl("a", "action-btn", "Buka ppukab.bps.go.id");
        portalBtn.href = "https://ppukab.bps.go.id";
        portalBtn.target = "_blank";
        portalBtn.rel = "noopener";
        const msg =
          data.message ||
          "Ringkasan indikator daerah sedang tidak tersedia. Silakan muat ulang atau telusuri di Allstats Desk.";

        renderStateBox(indicatorsContainer, "Indikator sedang tidak tersedia", msg, [
          createRetryButton(loadPpuData),
          portalBtn,
        ]);
        if (trendChartStage) {
          renderStateBox(trendChartStage, "Grafik tren belum tersedia", msg, [
            createRetryButton(loadPpuData),
          ], true);
        }
        renderInsightsError("Ringkasan menunggu data indikator resmi tersedia.");
        return;
      }

      renderIndicators(data.items);
      setupTrendSelectors(data.items);
      loadInsights(false);
    } catch {
      const errMsg = "Gagal terhubung untuk memuat indikator resmi Kabupaten Penajam Paser Utara.";
      renderStateBox(indicatorsContainer, "Koneksi terganggu", errMsg, [
        createRetryButton(loadPpuData),
      ]);
      if (trendChartStage) {
        renderStateBox(trendChartStage, "Koneksi terganggu", errMsg, [
          createRetryButton(loadPpuData),
        ], true);
      }
      renderInsightsError(errMsg);
    }
  }

  loadPpuData();
})();
