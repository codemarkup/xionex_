/* ==========================================================================
   Xionex Exchange — Recent Exchanges Card (/js/exchange/recent.js — ES Module)
   - Last 4 Exchange transactions: pair, signed -/+ amounts, reference in Plex Mono,
     status chip with icon + text, relative date, and "Repeat" prefill button
   - Empty state: "No exchanges yet. Your first one will appear here."
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function formatRelativeDate(iso, store) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "Yesterday";
  return store ? store.formatDate(iso).split(",")[0] : "";
}

function statusChipHtml(status) {
  if (status === "Completed") {
    return `<span class="chip chip--sm chip--completed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span>Completed</span></span>`;
  }
  if (status === "Pending") {
    return `<span class="chip chip--sm chip--pending"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Pending</span></span>`;
  }
  return `<span class="chip chip--sm chip--failed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>Failed</span></span>`;
}

export function renderRecentExchangesCard(container, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  let unsub = null;

  const render = () => {
    if (!store) return;
    const list = store.getTransactions({ type: "Exchange" }).slice(0, 4);

    container.innerHTML = `
      <section class="ex-card" aria-labelledby="ex-recent-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="ex-recent-title" class="eyebrow">Recent exchanges</h2>
        </div>

        ${
          list.length
            ? `
              <div class="ex-recent-list">
                ${list
                  .map((tx) => {
                    const paid = Math.abs(Number(tx.amount) || 0);
                    const toCurr = tx.targetCurrency || tx.currency;
                    const got =
                      tx.receiveAmount !== undefined
                        ? Number(tx.receiveAmount)
                        : Number((paid * (Number(tx.rate) || 1)).toFixed(2));
                    const rel = formatRelativeDate(tx.createdAt, store);

                    return `
                      <div class="ex-recent-row">
                        <div style="display:flex; flex-direction:column; gap:3px; min-width:0;">
                          <span style="font-weight:500; color:var(--color-text);">${escapeHtml(tx.currency)} &rarr; ${escapeHtml(toCurr)}</span>
                          <span class="num" style="font-size:0.75rem; color:var(--color-text-muted);">
                            -${escapeHtml(tx.currency)} ${escapeHtml(fmt(paid, tx.currency))}
                            &rarr;
                            <strong style="color:var(--color-accent); font-weight:600;">+${escapeHtml(toCurr)} ${escapeHtml(fmt(got, toCurr))}</strong>
                          </span>
                          <span style="font-size:0.75rem; color:var(--color-text-muted);">
                            <span class="code">${escapeHtml(tx.ref)}</span> &middot; <span class="num">${escapeHtml(rel)}</span>
                          </span>
                        </div>

                        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px; flex-shrink:0;">
                          ${statusChipHtml(tx.status)}
                          <button
                            type="button"
                            class="btn-quiet"
                            data-repeat-ex="${escapeHtml(tx.currency)}:${escapeHtml(toCurr)}:${paid}"
                            data-heuristic="H6"
                          >
                            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                              <path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>
                              <path d="M21 3v5h-5"/>
                            </svg>
                            <span>Repeat</span>
                          </button>
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            `
            : `<p class="text-muted" style="font-size:var(--type-caption);" data-heuristic="H10">No exchanges yet. Your first one will appear here.</p>`
        }
      </section>
    `;

    container.querySelectorAll("[data-repeat-ex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [from, to, amt] = btn.getAttribute("data-repeat-ex").split(":");
        if (callbacks.onRepeat) callbacks.onRepeat({ from, to, amount: amt });
      });
    });
  };

  render();
  if (store) {
    unsub = store.subscribe(() => render());
  }

  return {
    refresh: render,
    destroy() {
      if (unsub) unsub();
    },
  };
}
