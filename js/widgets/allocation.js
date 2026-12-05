/* ==========================================================================
   Xionex Dashboard Widget: Allocation Donut (/js/widgets/allocation.js)
   - SVG donut of balance share by currency in PKR terms
   - Largest slice in champagne (#E6D3A3), remaining in tonal emerald/teal palette
   - Text legend (code + percent) so meaning never depends on colour
   - Hover/focus a slice highlights its legend row (and vice versa)
   - Empty state when all balances are zero
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  // Largest slice = champagne; others = tonal emerald/teal stops (no purple/rainbow)
  const SLICE_PALETTE = [
    "#E6D3A3",
    "#3DDC97",
    "#1FA37A",
    "#157A60",
    "#2B9E83",
    "#5CE3AE",
    "#0F5A48",
  ];

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function computeSlices() {
    if (!Xionex.store || !Xionex.rates) return { totalPkr: 0, slices: [] };
    const wallets = Xionex.store.getWallets();

    const valued = wallets
      .map((w) => {
        const bal = Number(w.balance) || 0;
        if (bal <= 0) return null;
        const rate = w.currency === "PKR" ? 1 : Xionex.rates.getRate(w.currency, "PKR") || 0;
        return {
          currency: w.currency,
          balance: bal,
          pkrValue: bal * rate,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.pkrValue - a.pkrValue);

    const totalPkr = valued.reduce((sum, item) => sum + item.pkrValue, 0);
    if (totalPkr <= 0) return { totalPkr: 0, slices: [] };

    const slices = valued.map((item, idx) => ({
      ...item,
      percent: (item.pkrValue / totalPkr) * 100,
      color: SLICE_PALETTE[idx % SLICE_PALETTE.length],
    }));

    return { totalPkr, slices };
  }

  function mount(slotEl) {
    if (!slotEl || !Xionex.store) return;

    let loaded = false;
    let failed = false;

    const renderSkeleton = () => {
      slotEl.innerHTML = `
        <div class="widget-skeleton" aria-busy="true" aria-label="Loading balance allocation" data-heuristic="H1">
          <span class="skeleton" style="width: 120px; height: 14px;"></span>
          <div style="display:flex; align-items:center; gap:18px; flex:1;">
            <span class="skeleton" style="width: 128px; height: 128px; border-radius: 50%; flex-shrink:0;"></span>
            <div style="display:flex; flex-direction:column; gap:10px; flex:1;">
              <span class="skeleton" style="width: 100%; height: 16px;"></span>
              <span class="skeleton" style="width: 85%; height: 16px;"></span>
              <span class="skeleton" style="width: 70%; height: 16px;"></span>
            </div>
          </div>
        </div>
      `;
    };

    const renderError = () => {
      slotEl.innerHTML = `
        <section class="widget-panel" aria-label="Allocation error">
          <div class="widget-panel__head">
            <span class="eyebrow">Allocation</span>
          </div>
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load allocation.</span>
            </div>
            <p class="widget-error__copy">Retry to recalculate currency shares.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-alloc-retry>Retry</button>
          </div>
        </section>
      `;
      const btn = slotEl.querySelector("[data-alloc-retry]");
      if (btn) {
        btn.addEventListener("click", () => {
          failed = false;
          renderSkeleton();
          window.setTimeout(() => {
            loaded = true;
            renderContent();
          }, isMotionOff() ? 0 : 420);
        });
      }
    };

    const renderContent = () => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;

      const { totalPkr, slices } = computeSlices();

      if (totalPkr <= 0 || slices.length === 0) {
        slotEl.innerHTML = `
          <section class="widget-panel" aria-labelledby="allocation-title">
            <div class="widget-panel__head">
              <div class="widget-panel__title-group">
                <h2 id="allocation-title" class="eyebrow">Allocation</h2>
                <button
                  type="button"
                  class="help-tip-btn"
                  aria-label="What is allocation?"
                  data-tooltip="What is this? Shows each currency's share of your total balance in PKR terms."
                  data-heuristic="H10"
                >?</button>
              </div>
            </div>
            <div class="allocation__empty">
              <p>Add money to see how your balance is split.</p>
              <button type="button" class="btn btn--secondary btn--sm" data-alloc-add>Add money</button>
            </div>
          </section>
        `;
        const addBtn = slotEl.querySelector("[data-alloc-add]");
        if (addBtn) {
          addBtn.addEventListener("click", () => {
            if (Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
              Xionex.widgets.hero.openAddMoney("PKR");
            }
          });
        }
        return;
      }

      const R = 56;
      const C = 2 * Math.PI * R;

      // Single-currency state: muted ring, "100% PKR" center, quiet hint to add another currency
      if (slices.length === 1) {
        const only = slices[0];
        slotEl.innerHTML = `
          <section class="widget-panel" aria-labelledby="allocation-title">
            <div class="widget-panel__head">
              <div class="widget-panel__title-group">
                <h2 id="allocation-title" class="eyebrow">Allocation</h2>
                <button
                  type="button"
                  class="help-tip-btn"
                  aria-label="What is allocation?"
                  data-tooltip="What is this? Share of your total balance by currency, calculated in PKR at the mid-market rate."
                  data-heuristic="H10"
                >?</button>
              </div>
              <span class="widget-panel__caption">In PKR terms</span>
            </div>

            <div class="allocation__body">
              <div class="allocation__svg-wrap">
                <svg class="allocation__svg" viewBox="0 0 148 148" aria-label="100 percent ${only.currency}">
                  <circle cx="74" cy="74" r="${R}" fill="none" stroke="rgba(154, 161, 171, 0.28)" stroke-width="18"></circle>
                </svg>
                <div class="allocation__center">
                  <span class="allocation__center-val">100%</span>
                  <span class="allocation__center-sub">${only.currency}</span>
                </div>
              </div>

              <div class="allocation__legend">
                <p class="text-muted" style="font-size: var(--type-body-s); line-height: 1.5;">
                  Add another currency to see your split
                </p>
                <button type="button" class="btn btn--secondary btn--sm" style="align-self:flex-start;" data-alloc-add-another>
                  Add money
                </button>
              </div>
            </div>
          </section>
        `;
        const addBtn = slotEl.querySelector("[data-alloc-add-another]");
        if (addBtn) {
          addBtn.addEventListener("click", () => {
            if (Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
              Xionex.widgets.hero.openAddMoney(only.currency === "USD" ? "PKR" : "USD");
            }
          });
        }
        return;
      }

      let cumulative = 0;

      const arcsHtml = slices
        .map((slice) => {
          const segLen = (slice.percent / 100) * C;
          const gap = slices.length > 1 ? 2 : 0;
          const dash = `${Math.max(1, segLen - gap).toFixed(2)} ${C.toFixed(2)}`;
          const offset = (-cumulative).toFixed(2);
          cumulative += segLen;

          return `
            <circle
              class="allocation__slice"
              cx="74"
              cy="74"
              r="${R}"
              stroke="${slice.color}"
              stroke-dasharray="${dash}"
              stroke-dashoffset="${offset}"
              tabindex="0"
              role="button"
              aria-label="${slice.currency}: ${slice.percent.toFixed(1)} percent of total balance"
              data-alloc-slice="${slice.currency}"
            ></circle>
          `;
        })
        .join("");

      const legendHtml = slices
        .map(
          (slice) => `
            <button
              type="button"
              class="allocation__legend-row"
              data-alloc-legend="${slice.currency}"
            >
              <span class="allocation__legend-left">
                <span class="allocation__swatch" style="background-color:${slice.color};" aria-hidden="true"></span>
                <span class="num" style="font-weight:600; color:var(--color-text);">${slice.currency}</span>
              </span>
              <span class="num text-muted">${slice.percent.toFixed(1)}%</span>
            </button>
          `
        )
        .join("");

      const defaultCenterVal = `${slices.length}`;
      const defaultCenterSub = slices.length === 1 ? "Currency" : "Currencies";

      slotEl.innerHTML = `
        <section class="widget-panel" aria-labelledby="allocation-title">
          <div class="widget-panel__head">
            <div class="widget-panel__title-group">
              <h2 id="allocation-title" class="eyebrow">Allocation</h2>
              <button
                type="button"
                class="help-tip-btn"
                aria-label="What is allocation?"
                data-tooltip="What is this? Share of your total balance by currency, calculated in PKR at the mid-market rate."
                data-heuristic="H10"
              >?</button>
            </div>
            <span class="widget-panel__meta">In PKR terms</span>
          </div>

          <div class="allocation__body">
            <div class="allocation__svg-wrap">
              <svg class="allocation__svg" viewBox="0 0 148 148" aria-label="Currency allocation chart">
                <circle cx="74" cy="74" r="${R}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="18"></circle>
                ${arcsHtml}
              </svg>
              <div class="allocation__center" aria-live="polite">
                <span class="allocation__center-val" data-alloc-center-val>${defaultCenterVal}</span>
                <span class="allocation__center-sub" data-alloc-center-sub>${defaultCenterSub}</span>
              </div>
            </div>

            <div class="allocation__legend" role="list" aria-label="Allocation breakdown">
              ${legendHtml}
            </div>
          </div>
        </section>
      `;

      const centerVal = slotEl.querySelector("[data-alloc-center-val]");
      const centerSub = slotEl.querySelector("[data-alloc-center-sub]");
      const sliceEls = Array.from(slotEl.querySelectorAll("[data-alloc-slice]"));
      const legendEls = Array.from(slotEl.querySelectorAll("[data-alloc-legend]"));

      const highlight = (code) => {
        const activeSlice = code ? slices.find((s) => s.currency === code) : null;
        sliceEls.forEach((el) => {
          const match = el.getAttribute("data-alloc-slice") === code;
          el.classList.toggle("is-active", Boolean(code && match));
          el.classList.toggle("is-dimmed", Boolean(code && !match));
        });
        legendEls.forEach((el) => {
          const match = el.getAttribute("data-alloc-legend") === code;
          el.classList.toggle("is-active", Boolean(code && match));
        });
        if (activeSlice) {
          if (centerVal) centerVal.textContent = `${activeSlice.percent.toFixed(0)}%`;
          if (centerSub) centerSub.textContent = activeSlice.currency;
        } else {
          if (centerVal) centerVal.textContent = defaultCenterVal;
          if (centerSub) centerSub.textContent = defaultCenterSub;
        }
      };

      sliceEls.forEach((el) => {
        const code = el.getAttribute("data-alloc-slice");
        el.addEventListener("mouseenter", () => highlight(code));
        el.addEventListener("mouseleave", () => highlight(null));
        el.addEventListener("focus", () => highlight(code));
        el.addEventListener("blur", () => highlight(null));
      });

      legendEls.forEach((el) => {
        const code = el.getAttribute("data-alloc-legend");
        el.addEventListener("mouseenter", () => highlight(code));
        el.addEventListener("mouseleave", () => highlight(null));
        el.addEventListener("focus", () => highlight(code));
        el.addEventListener("blur", () => highlight(null));
      });
    };

    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent();
    }, isMotionOff() ? 0 : 760);

    Xionex.store.subscribe(() => {
      if (loaded && !failed) renderContent();
    });

    if (Xionex.rates) {
      Xionex.rates.subscribe(() => {
        if (loaded && !failed) renderContent();
      });
    }

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "allocation") {
        failed = true;
        renderError();
      }
    });
  }

  Xionex.widgets.allocation = { mount };
})(window);
