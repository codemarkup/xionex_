/* ==========================================================================
   Xionex Dashboard Widget: Live Rates Watchlist (/js/widgets/rates-watch.js)
   - 5 pairs: USD->PKR, AED->PKR, GBP->PKR, SAR->PKR, EUR->PKR
   - Flag (from currencies.js), mono rate, sparkline, directional arrow + delta
   - "Updated Xs ago" header counter + Mid-market tooltip (H1, H10)
   - Click any pair to prefill Exchange (H6)
   - Stale/offline banner ("Showing last known rates" + Retry) & Shift+F failure panel
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  const WATCH_BASES = ["USD", "AED", "GBP", "SAR", "EUR", "CAD"];
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function buildSparkSvg(points, isDown) {
    const W = 56;
    const H = 22;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 0.001;
    const coords = points.map((v, i) => {
      const x = (i / (points.length - 1)) * W;
      const y = H - 3 - ((v - min) / span) * (H - 6);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const stroke = isDown ? "#FF6B5E" : "#3DDC97";
    return `<svg class="rates-watch__spark" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      <path d="${coords.join(" ")}" fill="none" stroke="${stroke}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>`;
  }

  function mount(slotEl) {
    if (!slotEl || !Xionex.rates) return;

    let loaded = false;
    let failed = false;

    // Seed small 12-point rolling sparkline series per pair
    const histories = {};
    WATCH_BASES.forEach((base, idx) => {
      const r = Xionex.rates.getRate(base, "PKR") || 100;
      const seedOffsets = [-0.22, -0.15, -0.19, -0.08, -0.12, -0.04, 0.02, -0.03, 0.05, 0.01, 0.04, 0];
      const scale = r * 0.0025 * (idx % 2 === 0 ? 1 : -1);
      histories[base] = seedOffsets.map((o) => Number((r + o * scale).toFixed(4)));
    });

    const arrowUp = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
    const arrowDown = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    const arrowFlat = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>';

    const renderSkeleton = () => {
      slotEl.innerHTML = `
        <div class="widget-skeleton" aria-busy="true" aria-label="Loading live rates" data-heuristic="H1">
          <span class="skeleton" style="width: 140px; height: 14px;"></span>
          <span class="skeleton" style="width: 100%; height: 44px;"></span>
          <span class="skeleton" style="width: 100%; height: 44px;"></span>
          <span class="skeleton" style="width: 100%; height: 44px;"></span>
          <span class="skeleton" style="width: 100%; height: 44px;"></span>
        </div>
      `;
    };

    const renderError = () => {
      slotEl.innerHTML = `
        <section class="widget-panel" aria-label="Live rates error">
          <div class="widget-panel__head">
            <span class="eyebrow">Live rates</span>
          </div>
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load rates.</span>
            </div>
            <p class="widget-error__copy">Other wallet widgets are unaffected. Retry to refresh mid-market quotes.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-watch-retry>Retry</button>
          </div>
        </section>
      `;
      const btn = slotEl.querySelector("[data-watch-retry]");
      if (btn) {
        btn.addEventListener("click", () => {
          failed = false;
          renderSkeleton();
          Xionex.rates
            .fetchRates()
            .then(() => {
              loaded = true;
              renderContent();
            })
            .catch(() => {
              loaded = true;
              renderContent();
            });
        });
      }
    };

    const updateAgeLabel = () => {
      const ageEl = slotEl.querySelector("[data-watch-updated]");
      if (!ageEl || !Xionex.rates) return;
      ageEl.textContent = Xionex.rates.getStatusLabel
        ? Xionex.rates.getStatusLabel()
        : "Market rates";
    };

    const renderContent = () => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;

      const isStale = Xionex.rates.isOffline() || !navigator.onLine;

      const rowsHtml = WATCH_BASES.map((base) => {
        const meta = Xionex.currencies ? Xionex.currencies.get(base) : null;
        const rate = Xionex.rates.getRate(base, "PKR");
        const hist = histories[base];
        const delta = Xionex.rates.getPairDelta(base, "PKR");
        const hasDelta = delta && delta.percent !== null && Number.isFinite(delta.percent);
        const pct = hasDelta ? delta.percent : 0;
        const dir = hasDelta ? delta.direction : "none";
        const sign = dir === "up" ? "+" : dir === "down" ? "-" : "";
        const icon = dir === "up" ? arrowUp : dir === "down" ? arrowDown : arrowFlat;
        const cls =
          dir === "up"
            ? "rates-watch__delta rates-watch__delta--up"
            : dir === "down"
            ? "rates-watch__delta rates-watch__delta--down"
            : "rates-watch__delta";

        const rateStr = Xionex.rates.formatRate(rate, "PKR");
        const flagHtml = meta ? meta.flag : "";
        const nameText = meta ? meta.name : base;

        return `
          <button
            type="button"
            class="rates-watch__row"
            data-watch-pair="${base}:PKR"
            aria-label="Exchange ${base} to PKR at ${rateStr}"
            data-heuristic="H6"
          >
            ${flagHtml}
            <span class="rates-watch__pair">
              <span class="rates-watch__code">${base} &rarr; PKR</span>
              <span class="rates-watch__name">${nameText}</span>
            </span>
            ${buildSparkSvg(hist, dir === "down")}
            <span class="rates-watch__nums">
              <span class="rates-watch__rate">${rateStr}</span>
              ${
                hasDelta
                  ? `<span class="${cls}">${icon}<span>${sign}${Math.abs(pct).toFixed(2)}%</span></span>`
                  : ""
              }
            </span>
          </button>
        `;
      }).join("");

      slotEl.innerHTML = `
        <section class="widget-panel" aria-labelledby="rates-watch-title">
          <div class="widget-panel__head">
            <div class="widget-panel__title-group">
              <h2 id="rates-watch-title" class="eyebrow">Market rates</h2>
              <button
                type="button"
                class="help-tip-btn"
                aria-label="What is the mid-market rate?"
                data-tooltip="Interbank mid-market reference rate. It can differ from the rate shown by a local money changer."
                data-heuristic="H10"
              >?</button>
            </div>
            <span class="widget-panel__meta" data-watch-updated data-heuristic="H1">${Xionex.rates.getStatusLabel ? Xionex.rates.getStatusLabel() : ""}</span>
          </div>

          ${
            isStale
              ? `
                <div class="alert-banner" role="status" data-heuristic="H1">
                  <div class="alert-banner__body">
                    <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3 2 20h20L12 3Z"></path>
                      <path d="M12 9v4"></path>
                      <path d="M12 17h.01"></path>
                    </svg>
                    <span>Showing last known rates</span>
                  </div>
                  <button type="button" class="btn btn--secondary btn--sm" data-watch-stale-retry data-heuristic="H9">
                    Retry
                  </button>
                </div>
              `
              : ""
          }

          <div class="rates-watch__list" role="list">
            ${rowsHtml}
          </div>
        </section>
      `;

      updateAgeLabel();

      slotEl.querySelectorAll("[data-watch-pair]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [from, to] = btn.getAttribute("data-watch-pair").split(":");
          try {
            sessionStorage.setItem(
              "xionex:exchange_prefill",
              JSON.stringify({ from, to })
            );
          } catch {
            // Ignore
          }
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: `Exchange prefilled: ${from} → ${to}`,
              message: "Opening Exchange with this pair selected.",
              variant: "accent",
              duration: 2800,
            });
          }
          if (Xionex.app) {
            Xionex.app.navigateTo(
              `./exchange.html?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
            );
          }
        });
      });

      const staleRetry = slotEl.querySelector("[data-watch-stale-retry]");
      if (staleRetry) {
        staleRetry.addEventListener("click", () => {
          if (Xionex.rates.isOffline()) Xionex.rates.setOffline(false);
          Xionex.rates.fetchRates().then(renderContent).catch(renderContent);
        });
      }
    };

    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent();
    }, isMotionOff() ? 0 : 720);

    Xionex.rates.subscribe((evt) => {
      if (evt === "update") {
        WATCH_BASES.forEach((base) => {
          const r = Xionex.rates.getRate(base, "PKR");
          if (r) {
            histories[base].push(r);
            if (histories[base].length > 12) histories[base].shift();
          }
        });
      }
      if (loaded && !failed) renderContent();
    });

    window.setInterval(updateAgeLabel, 1000);
    window.addEventListener("online", () => loaded && !failed && renderContent());
    window.addEventListener("offline", () => loaded && !failed && renderContent());

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "rates-watch") {
        failed = true;
        renderError();
      }
    });
  }

  Xionex.widgets.ratesWatch = { mount };
})(window);
