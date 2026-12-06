/* ==========================================================================
   Xionex Exchange — Rate Alerts Card (/js/exchange/alerts.js — ES Module)
   - List of alerts ("1 USD at or above 280.00 PKR"), enable switch, delete with 6s Undo
   - Triggered alerts show "Reached on 4 Dec 2026, 3:30 pm" + "Set a new alert"
   - Inline form hidden until "Add alert" (Esc closes): pair (defaults to current),
     segmented Above / Below, target rate validated numeric within ±20% of current rate
   - Empty state: "No alerts yet. Get notified when a rate reaches your target."
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderAlertsCard(container, state) {
  const store = window.Xionex && window.Xionex.store;
  const rates = window.Xionex && window.Xionex.rates;
  const ui = window.Xionex && window.Xionex.ui;

  let showForm = false;
  let formFrom = state.fromCode;
  let formTo = state.toCode;
  let direction = "above";
  let targetVal = "";
  let formError = "";
  let unsub = null;

  const getCurrentRate = (f, t) =>
    rates ? Number(rates.getRate(f, t) || 1) : 1;

  const openFormWith = (f, t, prefillTarget) => {
    formFrom = f || state.fromCode;
    formTo = t || state.toCode;
    const cur = getCurrentRate(formFrom, formTo);
    direction = "above";
    targetVal =
      prefillTarget !== undefined
        ? Number(prefillTarget).toFixed(2)
        : (cur * 1.01).toFixed(2);
    formError = "";
    showForm = true;
    render();
    requestAnimationFrame(() => {
      const inp = container.querySelector("[data-alert-target]");
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
  };

  const render = () => {
    if (!store) return;
    const alerts = store.getAlerts();
    const curRate = getCurrentRate(formFrom, formTo);
    const minValid = Number((curRate * 0.8).toFixed(2));
    const maxValid = Number((curRate * 1.2).toFixed(2));

    const listHtml = alerts.length
      ? `
        <div class="ex-alert-list">
          ${alerts
            .map((a) => {
              const condText =
                a.direction === "below"
                  ? `1 ${a.from} at or below ${Number(a.target).toFixed(2)} ${a.to}`
                  : `1 ${a.from} at or above ${Number(a.target).toFixed(2)} ${a.to}`;
              return `
                <div class="ex-alert-row">
                  <div class="ex-alert-info">
                    <span class="ex-alert-title">${escapeHtml(condText)}</span>
                    ${
                      a.triggeredAt
                        ? `
                          <span class="ex-alert-sub" style="color:var(--color-accent);">
                            Reached on ${escapeHtml(store.formatDate(a.triggeredAt))}
                            &middot;
                            <button type="button" style="color:var(--color-champagne); text-decoration:underline; font-size:0.75rem;" data-alert-new-from="${escapeHtml(a.from)}:${escapeHtml(a.to)}">
                              Set a new alert
                            </button>
                          </span>
                        `
                        : `<span class="ex-alert-sub">${a.enabled ? "Active · watching live rates" : "Paused"}</span>`
                    }
                  </div>

                  <div class="ex-alert-controls">
                    <button
                      type="button"
                      role="switch"
                      class="switch"
                      aria-checked="${Boolean(a.enabled)}"
                      aria-label="Enable alert for ${escapeHtml(a.from)} to ${escapeHtml(a.to)}"
                      data-alert-toggle="${escapeHtml(a.id)}"
                      data-heuristic="H4"
                    >
                      <span class="switch__thumb" aria-hidden="true"></span>
                    </button>
                    <button
                      type="button"
                      class="kebab-btn"
                      style="width:32px; height:32px;"
                      aria-label="Delete alert"
                      data-alert-remove="${escapeHtml(a.id)}"
                      data-heuristic="H3"
                    >
                      <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M18 6 6 18"></path>
                        <path d="m6 6 12 12"></path>
                      </svg>
                    </button>
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `
      : `<p class="text-muted" style="font-size:var(--type-caption);" data-heuristic="H10">No alerts yet. Get notified when a rate reaches your target.</p>`;

    const formHtml = showForm
      ? `
        <form class="ex-alert-form" novalidate data-alert-form data-heuristic="H8">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
            <span class="num" style="font-size:var(--type-body-s); font-weight:600; color:var(--color-text);" data-heuristic="H6">
              Pair: ${escapeHtml(formFrom)} &rarr; ${escapeHtml(formTo)}
            </span>
            <div class="segmented" role="group" aria-label="Alert direction">
              <button type="button" class="segmented__btn" aria-pressed="${direction === "above"}" data-alert-dir-btn="above">Above</button>
              <button type="button" class="segmented__btn" aria-pressed="${direction === "below"}" data-alert-dir-btn="below">Below</button>
            </div>
          </div>

          <div class="field">
            <label for="alert-target-rate" class="field__label">
              <span>Target rate (${escapeHtml(formTo)})</span>
              <span class="text-muted num" style="font-size:0.75rem;">Current: ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(curRate) : curRate}</span>
            </label>
            <input
              id="alert-target-rate"
              class="input num${formError ? " is-error" : ""}"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              value="${escapeHtml(targetVal)}"
              aria-invalid="${Boolean(formError)}"
              aria-describedby="alert-target-error"
              data-alert-target
              data-heuristic="H5"
            >
            <p id="alert-target-error" class="field__feedback field__feedback--error" role="alert" data-heuristic="H9" ${formError ? "" : "hidden"}>
              ${escapeHtml(formError)}
            </p>
            <span class="text-muted num" style="font-size:0.75rem;">
              Enter a rate within 20% of current (${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(minValid) : minValid} – ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(maxValid) : maxValid} ${escapeHtml(formTo)}).
            </span>
          </div>

          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" class="btn btn--ghost btn--sm" data-alert-cancel data-heuristic="H3">Cancel</button>
            <button type="submit" class="btn btn--secondary btn--sm">Save</button>
          </div>
        </form>
      `
      : "";

    container.innerHTML = `
      <section class="ex-card" aria-labelledby="ex-alerts-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="ex-alerts-title" class="eyebrow">Rate alerts</h2>
          <button type="button" class="btn-quiet" data-alert-add-btn>
            ${
              showForm
                ? `<span>Close</span>`
                : `<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg><span>Add alert</span>`
            }
          </button>
        </div>
        ${formHtml}
        ${listHtml}
      </section>
    `;

    const addBtn = container.querySelector("[data-alert-add-btn]");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        if (showForm) {
          showForm = false;
          render();
        } else {
          openFormWith(state.fromCode, state.toCode);
        }
      });
    }

    const cancelBtn = container.querySelector("[data-alert-cancel]");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        showForm = false;
        render();
      });
    }

    container.querySelectorAll("[data-alert-dir-btn]").forEach((btn) => {
      btn.addEventListener("click", () => {
        direction = btn.getAttribute("data-alert-dir-btn");
        render();
      });
    });

    const form = container.querySelector("[data-alert-form]");
    if (form) {
      form.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          showForm = false;
          render();
        }
      });

      const inp = form.querySelector("[data-alert-target]");
      if (inp) {
        inp.addEventListener("input", () => {
          targetVal = inp.value;
          if (formError) {
            formError = "";
            render();
          }
        });
      }

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const cleaned = String(targetVal || "").replace(/,/g, "").trim();
        const num = Number.parseFloat(cleaned);
        if (!Number.isFinite(num) || num <= 0) {
          formError = `Enter a numeric target rate (e.g. ${(curRate * 1.01).toFixed(2)}).`;
          render();
          return;
        }
        if (num < minValid || num > maxValid) {
          formError = `Target must be within 20% of the current rate (${minValid.toFixed(2)} to ${maxValid.toFixed(2)} ${formTo}).`;
          render();
          return;
        }

        store.addAlert({
          from: formFrom,
          to: formTo,
          direction,
          target: num,
        });
        showForm = false;
        formError = "";
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Rate alert saved",
            message: `We'll notify you when 1 ${formFrom} is at or ${direction} ${num.toFixed(2)} ${formTo}.`,
            variant: "accent",
            duration: 3200,
          });
        }
        render();
      });
    }

    container.querySelectorAll("[data-alert-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => store.toggleAlert(btn.getAttribute("data-alert-toggle")));
    });

    container.querySelectorAll("[data-alert-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const removed = store.removeAlert(btn.getAttribute("data-alert-remove"));
        if (removed && ui && ui.toast) {
          ui.toast.show({
            title: "Alert deleted",
            message: `Removed ${removed.from} → ${removed.to} alert.`,
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => store.restoreAlert(removed),
          });
        }
      });
    });

    container.querySelectorAll("[data-alert-new-from]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [f, t] = btn.getAttribute("data-alert-new-from").split(":");
        openFormWith(f, t);
      });
    });
  };

  render();
  if (store) {
    unsub = store.subscribe((snap) => {
      if (!snap || snap.reason === "alerts" || snap.reason === "storage-sync") render();
    });
  }

  return {
    refresh: () => {
      if (!showForm) {
        formFrom = state.fromCode;
        formTo = state.toCode;
      }
      render();
    },
    openWithRate: openFormWith,
    destroy() {
      if (unsub) unsub();
    },
  };
}
