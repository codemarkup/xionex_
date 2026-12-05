/* ==========================================================================
   Xionex Support — System Status Card (/js/support/status.js)
   - "All systems operational" (or incident banner + Degraded under ?debug=incident)
   - 4 rows: Transfers, Exchange rates, Add money, Sign in (status chip icon + text)
   - Live "Updated Xs ago" counter
   - ?debug=statusfail -> inline "Couldn't check status. [Retry]" (H9)
   ========================================================================== */

function statusChipHtml(state) {
  if (state === "Operational") {
    return `<span class="chip chip--sm chip--completed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span>Operational</span></span>`;
  }
  if (state === "Degraded") {
    return `<span class="chip chip--sm chip--pending"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg><span>Degraded</span></span>`;
  }
  return `<span class="chip chip--sm chip--failed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>Down</span></span>`;
}

export function renderStatusCard(container, incidentBannerEl) {
  const params = new URLSearchParams(window.location.search);
  const debugFlags = params.getAll("debug");
  const isIncident = debugFlags.includes("incident");
  let isFailed = debugFlags.includes("statusfail");
  let lastUpdatedMs = Date.now();
  let tick = null;

  const render = () => {
    if (incidentBannerEl) {
      incidentBannerEl.hidden = !isIncident || isFailed;
    }

    if (isFailed) {
      container.innerHTML = `
        <section class="sup-card" aria-labelledby="sup-status-heading" data-heuristic="H9">
          <div class="widget-panel__head">
            <h2 id="sup-status-heading" class="eyebrow">System status</h2>
          </div>
          <div class="alert-banner" role="alert">
            <div class="alert-banner__body">
              <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't check status.</span>
            </div>
            <button type="button" class="btn btn--secondary btn--sm" data-status-retry>Retry</button>
          </div>
        </section>
      `;
      const retryBtn = container.querySelector("[data-status-retry]");
      if (retryBtn) {
        retryBtn.addEventListener("click", () => {
          isFailed = false;
          lastUpdatedMs = Date.now();
          render();
        });
      }
      return;
    }

    const rows = [
      { name: "Transfers", status: "Operational" },
      { name: "Exchange rates", status: isIncident ? "Degraded" : "Operational" },
      { name: "Add money", status: "Operational" },
      { name: "Sign in", status: "Operational" },
    ];

    const summaryText = isIncident
      ? "Exchange rates degraded"
      : "All systems operational";

    const elapsed = Math.max(0, Math.floor((Date.now() - lastUpdatedMs) / 1000));

    container.innerHTML = `
      <section class="sup-card" aria-labelledby="sup-status-heading" data-heuristic="H1">
        <div class="widget-panel__head">
          <h2 id="sup-status-heading" class="eyebrow">System status</h2>
          <span class="chip chip--sm ${isIncident ? "chip--pending" : "chip--completed"}" data-heuristic="H2">
            ${summaryText}
          </span>
        </div>

        <div class="sup-status-list" data-heuristic="H4">
          ${rows
            .map(
              (r) => `
                <div class="sup-status-row">
                  <span>${r.name}</span>
                  ${statusChipHtml(r.status)}
                </div>
              `
            )
            .join("")}
        </div>

        <div class="sup-status-foot">
          <span class="num" data-status-age>Updated ${elapsed}s ago</span>
          <button type="button" class="btn-link" data-status-refresh>Refresh</button>
        </div>
      </section>
    `;

    const refBtn = container.querySelector("[data-status-refresh]");
    if (refBtn) {
      refBtn.addEventListener("click", () => {
        lastUpdatedMs = Date.now();
        render();
      });
    }
  };

  render();

  tick = window.setInterval(() => {
    const el = container.querySelector("[data-status-age]");
    if (!el) return;
    const elapsed = Math.max(0, Math.floor((Date.now() - lastUpdatedMs) / 1000));
    el.textContent = `Updated ${elapsed}s ago`;
  }, 1000);

  return {
    refresh: render,
    destroy() {
      if (tick) window.clearInterval(tick);
    },
  };
}
