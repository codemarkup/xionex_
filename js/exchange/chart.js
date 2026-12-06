/* ==========================================================================
   Xionex Exchange — Pair Chart Card (/js/exchange/chart.js — ES Module)
   - Sentence-case title ("USD to PKR"), large Sora 600 current rate, arrow+percent chip
   - 24h / 7d / 30d / 90d range control with short loading state + smooth SVG draw-in
   - Dashed average reference line + plain-language "Now X% above/below the N-day average"
   - Hover & focus crosshair tooltip, arrow-key navigation, sr-only summary
   - "Set alert at this rate" button prefilling Rate Alerts
   - Isolated error/empty state ("Couldn't load the chart. [Retry]")
   ========================================================================== */

const RANGES = [
  { key: "7d", label: "7-day", srSpan: "7 days" },
  { key: "30d", label: "30-day", srSpan: "30 days" },
  { key: "90d", label: "90-day", srSpan: "90 days" },
];

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function isMotionOff() {
  return (
    reducedMotionQuery.matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
}

export function renderChartCard(container, state, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ratesApi = window.Xionex && window.Xionex.rates;
  let range = state.chartRange === "30d" || state.chartRange === "90d" ? state.chartRange : "7d";
  state.chartRange = range;
  let loading = false;
  let failed = false;
  let activeIdx = null;
  let loadedHist = null;
  let loadSeq = 0;

  const fetchRangeHistory = (animateDraw) => {
    const seq = ++loadSeq;
    const from = state.fromCode;
    const to = state.toCode;
    if (!ratesApi || typeof ratesApi.getHistory !== "function") {
      loading = false;
      failed = true;
      render(false);
      return;
    }
    loading = true;
    failed = false;
    render(false);
    ratesApi
      .getHistory(from, to, range)
      .then((hist) => {
        if (seq !== loadSeq) return;
        loading = false;
        if (!hist || !hist.points || hist.points.length === 0) {
          failed = true;
          loadedHist = null;
          render(false);
          return;
        }
        loadedHist = hist;
        failed = false;
        render(animateDraw);
      })
      .catch(() => {
        if (seq !== loadSeq) return;
        loading = false;
        failed = true;
        loadedHist = null;
        render(false);
      });
  };

  const renderError = () => {
    container.innerHTML = `
      <section class="ex-card" aria-label="Pair chart error">
        <div class="widget-panel__head">
          <h2 class="eyebrow">${state.fromCode} to ${state.toCode}</h2>
        </div>
        <div class="widget-error" role="alert" data-heuristic="H9">
          <div class="widget-error__top">
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
            <span>Couldn't load the chart.</span>
          </div>
          <p class="widget-error__copy">Your converter still works normally. Retry to reload historical rates.</p>
          <button type="button" class="btn btn--secondary btn--sm" data-ex-chart-retry>Retry</button>
        </div>
      </section>
    `;
    const btn = container.querySelector("[data-ex-chart-retry]");
    if (btn) {
      btn.addEventListener("click", () => {
        fetchRangeHistory(true);
      });
    }
  };

  const render = (animateDraw) => {
    if (failed) {
      renderError();
      return;
    }
    if (!store) return;

    const from = state.fromCode;
    const to = state.toCode;
    const hist =
      loadedHist && loadedHist.from === from && loadedHist.to === to && loadedHist.range === range
        ? loadedHist
        : null;
    if (!loading && (!hist || !hist.points || hist.points.length === 0)) {
      fetchRangeHistory(animateDraw);
      return;
    }

    const fallbackCur = ratesApi ? ratesApi.getRate(from, to) || 0 : 0;
    const points = hist ? hist.points : [{ label: "Today", value: fallbackCur }];
    const high = hist ? hist.high : fallbackCur;
    const low = hist ? hist.low : fallbackCur;
    const average = hist ? hist.average : fallbackCur;
    const changePercent = hist ? hist.changePercent : 0;
    const current = points[points.length - 1].value;
    const isRealDrop = changePercent < -0.1;
    const isNeutral = Math.abs(changePercent) < 0.1;
    const sign = changePercent > 0 ? "+" : "";
    const chipTone = isRealDrop ? "chip--failed" : isNeutral ? "chip--neutral" : "chip--completed";
    const arrowSvg = isRealDrop
      ? '<svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
      : isNeutral
      ? '<svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>'
      : '<svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';

    const rangeMeta = RANGES.find((r) => r.key === range) || RANGES[2];
    const diffAvgPct = average > 0 ? ((current - average) / average) * 100 : 0;
    const avgWord =
      Math.abs(diffAvgPct) < 0.05
        ? `Now at the ${rangeMeta.label} average (dashed line)`
        : `Now ${Math.abs(diffAvgPct).toFixed(1)}% ${diffAvgPct > 0 ? "above" : "below"} the ${rangeMeta.label} average (dashed line)`;

    const fmtVal = (v) =>
      ratesApi && typeof ratesApi.formatRate === "function"
        ? ratesApi.formatRate(v)
        : Number(v || 0).toPrecision(4);
    const startLabel = points[0] ? points[0].label : "";
    const midLabel = points[Math.floor((points.length - 1) / 2)] ? points[Math.floor((points.length - 1) / 2)].label : "";
    const endLabel = points[points.length - 1] ? points[points.length - 1].label : "";

    const directionWord = changePercent > 0 ? "rose" : changePercent < 0 ? "fell" : "stayed flat at";
    const srSummaryText = `${from} to ${to} ${directionWord} ${Math.abs(changePercent).toFixed(1)}% over ${rangeMeta.srSpan}, high ${fmtVal(high)}, low ${fmtVal(low)}.`;

    container.innerHTML = `
      <section class="ex-card" aria-labelledby="ex-chart-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="ex-chart-title" class="eyebrow">${from} to ${to}</h2>
          <div class="segmented" role="group" aria-label="Chart time range" data-heuristic="H4">
            ${RANGES.map(
              (r) =>
                `<button type="button" class="segmented__btn" data-ex-range="${r.key}" aria-pressed="${r.key === range}">${r.key}</button>`
            ).join("")}
          </div>
        </div>

        <div class="ex-chart-rate-row">
          <div style="display:inline-flex; align-items:baseline; gap:10px; flex-wrap:wrap;">
            <span class="ex-chart-big-rate">${fmtVal(current)} ${to}</span>
            <span class="chip chip--sm ${chipTone}">
              ${arrowSvg}
              <span class="num">${sign}${changePercent.toFixed(2)}%</span>
            </span>
          </div>
          <button
            type="button"
            class="btn-quiet"
            data-ex-set-alert
            data-heuristic="H7"
          >
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            <span>Set alert at this rate</span>
          </button>
        </div>

        <p class="sr-only">${srSummaryText}</p>

        ${
          loading
            ? `
              <div style="height:176px; display:flex; align-items:center;" aria-busy="true" aria-label="Loading chart range" data-heuristic="H1">
                <span class="skeleton" style="width:100%; height:148px;"></span>
              </div>
            `
            : `
              <div
                class="portfolio-chart__stage"
                style="height: 176px;"
                tabindex="0"
                role="region"
                aria-label="${from} to ${to} rate chart. Press Left and Right arrows to inspect points."
                data-ex-chart-stage
                data-heuristic="H7"
              >
                <div class="portfolio-chart__tooltip" data-ex-chart-tip hidden></div>
                <svg class="portfolio-chart__svg" viewBox="0 0 560 150" preserveAspectRatio="none" data-ex-chart-svg></svg>
              </div>
              <div class="ex-chart-axis num" aria-hidden="true">
                <span>${startLabel}</span>
                <span>${midLabel}</span>
                <span>${endLabel}</span>
              </div>
            `
        }
        <p class="sr-only" aria-live="polite" data-ex-chart-sr></p>

        <div class="ex-chart-avg-row" data-heuristic="H2">
          <span style="display:inline-flex; align-items:center; gap:6px;">
            <span class="num">${avgWord}</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="What does the average line mean?"
              data-tooltip="Compares today's reference rate against the dashed average line across the selected time period."
              data-heuristic="H10"
            >?</button>
          </span>
          <span class="text-muted" style="font-size:0.75rem;">Daily reference history</span>
        </div>

        <div class="ex-chart-stats" data-heuristic="H6">
          <div class="ex-chart-stat">
            <span class="ex-chart-stat__label">High</span>
            <span class="ex-chart-stat__val">${fmtVal(high)} ${to}</span>
          </div>
          <div class="ex-chart-stat">
            <span class="ex-chart-stat__label">Low</span>
            <span class="ex-chart-stat__val">${fmtVal(low)} ${to}</span>
          </div>
          <div class="ex-chart-stat">
            <span class="ex-chart-stat__label">Average</span>
            <span class="ex-chart-stat__val">${fmtVal(average)} ${to}</span>
          </div>
        </div>
      </section>
    `;

    // Bind range buttons & Set Alert CTA
    container.querySelectorAll("[data-ex-range]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextRange = btn.getAttribute("data-ex-range");
        if (nextRange === range) return;
        range = nextRange;
        state.chartRange = range;
        activeIdx = null;
        fetchRangeHistory(!isMotionOff());
      });
    });

    const alertBtn = container.querySelector("[data-ex-set-alert]");
    if (alertBtn && callbacks.onSetAlert) {
      alertBtn.addEventListener("click", () => callbacks.onSetAlert(from, to, current));
    }

    if (loading) return;

    const svg = container.querySelector("[data-ex-chart-svg]");
    const stage = container.querySelector("[data-ex-chart-stage]");
    const tip = container.querySelector("[data-ex-chart-tip]");
    const sr = container.querySelector("[data-ex-chart-sr]");
    if (!svg || !stage) return;

    const W = 560;
    const H = 150;
    const padY = 12;
    const span = high - low || 0.001;
    const avgY = H - padY - ((average - low) / span) * (H - padY * 2);

    const coords = points.map((p, i) => ({
      x: (i / Math.max(1, points.length - 1)) * W,
      y: H - padY - ((p.value - low) / span) * (H - padY * 2),
      label: p.label,
      value: p.value,
    }));

    const lineD = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    const areaD = `${lineD} L${W},${H} L0,${H} Z`;
    const stroke = isRealDrop ? "#FF6B5E" : isNeutral ? "#8A94A6" : "#3DDC97";

    svg.innerHTML = `
      <defs>
        <linearGradient id="ex-chart-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${stroke}" stop-opacity="0.20"></stop>
          <stop offset="100%" stop-color="${stroke}" stop-opacity="0"></stop>
        </linearGradient>
      </defs>
      <path d="${areaD}" fill="url(#ex-chart-grad)"></path>
      <line
        x1="0" y1="${avgY.toFixed(1)}" x2="${W}" y2="${avgY.toFixed(1)}"
        stroke="rgba(230, 211, 163, 0.45)"
        stroke-width="1.2"
        stroke-dasharray="4 4"
      ></line>
      <path class="ex-chart-line" d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
      <line data-ex-xline x1="0" y1="0" x2="0" y2="${H}" stroke="rgba(230,211,163,0.55)" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"></line>
      <circle data-ex-xdot cx="0" cy="0" r="4" fill="${stroke}" stroke="#07090C" stroke-width="2" visibility="hidden"></circle>
    `;

    const pathEl = svg.querySelector(".ex-chart-line");
    if (pathEl && animateDraw && !isMotionOff()) {
      const len = pathEl.getTotalLength();
      pathEl.style.strokeDasharray = String(len);
      pathEl.style.strokeDashoffset = String(len);
      void pathEl.getBoundingClientRect();
      pathEl.style.transition = "stroke-dashoffset 550ms cubic-bezier(0.22, 1, 0.36, 1)";
      pathEl.style.strokeDashoffset = "0";
    }

    const xline = svg.querySelector("[data-ex-xline]");
    const xdot = svg.querySelector("[data-ex-xdot]");

    const showPoint = (idx) => {
      if (idx === null || idx < 0 || idx >= coords.length) {
        if (xline) xline.setAttribute("visibility", "hidden");
        if (xdot) xdot.setAttribute("visibility", "hidden");
        if (tip) tip.hidden = true;
        return;
      }
      activeIdx = idx;
      const p = coords[idx];
      if (xline) {
        xline.setAttribute("x1", p.x.toFixed(1));
        xline.setAttribute("x2", p.x.toFixed(1));
        xline.setAttribute("visibility", "visible");
      }
      if (xdot) {
        xdot.setAttribute("cx", p.x.toFixed(1));
        xdot.setAttribute("cy", p.y.toFixed(1));
        xdot.setAttribute("visibility", "visible");
      }
      const valStr = `1 ${from} = ${p.value.toFixed(2)} ${to}`;
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = `<span class="portfolio-chart__tooltip-date">${p.label}</span><strong>${valStr}</strong>`;
        const ratio = p.x / W;
        tip.style.left = ratio > 0.62 ? "auto" : `${Math.max(6, Math.round(ratio * 100))}%`;
        tip.style.right = ratio > 0.62 ? "12px" : "auto";
      }
      if (sr) sr.textContent = `${p.label}: ${valStr}`;
    };

    stage.onpointermove = (e) => {
      const r = stage.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
      showPoint(Math.round(rel * (coords.length - 1)));
    };
    stage.onpointerleave = () => {
      activeIdx = null;
      showPoint(null);
    };
    stage.onkeydown = (e) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        showPoint(activeIdx === null ? 0 : Math.min(coords.length - 1, activeIdx + 1));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        showPoint(activeIdx === null ? coords.length - 1 : Math.max(0, activeIdx - 1));
      } else if (e.key === "Home") {
        e.preventDefault();
        showPoint(0);
      } else if (e.key === "End") {
        e.preventDefault();
        showPoint(coords.length - 1);
      } else if (e.key === "Escape") {
        activeIdx = null;
        showPoint(null);
      }
    };
  };

  const handleSimFailure = (e) => {
    if (e.detail && e.detail.widget === "chart") {
      failed = true;
      render(false);
    }
  };
  window.addEventListener("xionex:simulate-failure", handleSimFailure);

  render(true);

  return {
    refresh: () => {
      failed = false;
      render(true);
    },
    destroy() {
      window.removeEventListener("xionex:simulate-failure", handleSimFailure);
    },
  };
}
