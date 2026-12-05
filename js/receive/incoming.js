/* ==========================================================================
   Xionex Receive — Incoming Activity & Requests (/js/receive/incoming.js)
   - Last 5 Received transactions + moneyRequests in one unified list
   - Shows name, amount with + and text, reference (Plex Mono), status chip
     (icon + text), and date ("4 Dec 2026, 3:30 pm")
   - Cancel open request with 6-second Undo toast (no confirm dialog, H3)
   - Expired requests show Expired chip + "Create again" (.btn-link)
   - Live incoming transfer detection: toast + brief row highlight + aria-live
   - ?debug=incoming simulates an arriving transfer after 4 seconds
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function statusChipHtml(status) {
  const s = String(status || "Completed");
  if (s === "Paid" || s === "Completed") {
    return `
      <span class="status-chip status-chip--completed" data-heuristic="H1">
        <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-9"></path></svg>
        ${escapeHtml(s)}
      </span>
    `;
  }
  if (s === "Waiting") {
    return `
      <span class="status-chip status-chip--pending" data-heuristic="H1">
        <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>
        Waiting
      </span>
    `;
  }
  return `
    <span class="status-chip status-chip--failed" data-heuristic="H1">
      <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m15 9-6 6"></path><path d="m9 9 6 6"></path></svg>
      ${escapeHtml(s)}
    </span>
  `;
}

export function mountIncomingActivity(container, { announce, onCreateAgain }) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const currencies = window.Xionex && window.Xionex.currencies;
  if (!container || !store) return { render: () => {} };

  const formatAmt = (val, cur) => {
    if (currencies && typeof currencies.format === "function") {
      return currencies.format(val, cur);
    }
    return Number(val || 0).toFixed(2);
  };

  // Track already-seen received transaction IDs so newly arriving ones trigger toast + highlight
  const seenTxIds = new Set(
    (store.getTransactions() || [])
      .filter((t) => t.type === "Received")
      .map((t) => t.id || t.ref)
  );
  let highlightId = null;

  const buildCombinedList = () => {
    const receivedTxs = (store.getTransactions() || [])
      .filter((t) => t.type === "Received")
      .map((t) => ({
        kind: "tx",
        id: t.id || t.ref,
        name: t.counterparty || t.title || "Xionex transfer",
        amount: Math.abs(Number(t.amount) || 0),
        currency: t.currency || "PKR",
        reference: t.ref || "XN-000000",
        status: t.status || "Completed",
        createdAt: t.createdAt,
        note: t.note || "",
        raw: t,
      }));

    const requests = (store.getMoneyRequests ? store.getMoneyRequests() : []).map((r) => ({
      kind: "request",
      id: r.id,
      name: r.note ? `Request · ${r.note}` : "Payment request",
      amount: Number(r.amount) || 0,
      currency: r.currency || "PKR",
      reference: r.reference || "RQ-000001",
      status: r.status || "Waiting",
      createdAt: r.createdAt,
      note: r.note || "",
      raw: r,
    }));

    return [...receivedTxs, ...requests]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 5);
  };

  const checkNewIncoming = () => {
    const txs = (store.getTransactions() || []).filter((t) => t.type === "Received");
    for (const tx of txs) {
      const key = tx.id || tx.ref;
      if (!seenTxIds.has(key)) {
        seenTxIds.add(key);
        highlightId = key;
        const sender = tx.counterparty || "a Xionex user";
        const amtText = `${tx.currency} ${formatAmt(Math.abs(tx.amount), tx.currency)}`;
        const msg = `You received ${amtText} from ${sender}`;
        if (ui && ui.toast) {
          ui.toast.show({
            title: msg,
            message: `${tx.ref} added to your ${tx.currency} wallet.`,
            variant: "accent",
            duration: 5000,
          });
        }
        if (announce) announce(msg);
      }
    }
  };

  const render = () => {
    checkNewIncoming();
    const items = buildCombinedList();

    container.innerHTML = `
      <section class="recv-card" aria-labelledby="recv-incoming-heading" data-heuristic="H1">
        <div class="recv-card__head">
          <h2 id="recv-incoming-heading" class="recv-card__title">Incoming activity</h2>
          <span class="text-muted" style="font-size:0.75rem;">Last 5</span>
        </div>

        ${
          items.length === 0
            ? `<p class="recv-empty" data-heuristic="H2">Nothing received yet. Share your ID or QR to get started.</p>`
            : `
          <ul class="recv-activity-list" role="list">
            ${items
              .map((item) => {
                const isNew = highlightId && item.id === highlightId;
                const amountSign = item.kind === "tx" || item.status === "Paid" ? "+" : "";
                const amountClass =
                  item.kind === "tx" || item.status === "Paid"
                    ? "recv-activity-row__amount"
                    : "recv-activity-row__amount recv-activity-row__amount--neutral";

                return `
                  <li class="recv-activity-row${isNew ? " is-new" : ""}" data-row-id="${escapeHtml(item.id)}">
                    <div class="recv-activity-row__left">
                      <span class="recv-activity-row__title">${escapeHtml(item.name)}</span>
                      <div class="recv-activity-row__meta">
                        <span class="recv-activity-row__ref">${escapeHtml(item.reference)}</span>
                        <span>·</span>
                        <span>${escapeHtml(store.formatDate(item.createdAt))}</span>
                      </div>
                    </div>
                    <div class="recv-activity-row__right">
                      <span class="${amountClass}">${amountSign}${escapeHtml(item.currency)} ${escapeHtml(formatAmt(item.amount, item.currency))}</span>
                      <div class="recv-activity-row__actions">
                        ${statusChipHtml(item.status)}
                        ${
                          item.kind === "request" && item.status === "Waiting"
                            ? `<button type="button" class="btn-link" data-cancel-req="${escapeHtml(item.id)}" data-heuristic="H3">Cancel</button>`
                            : ""
                        }
                        ${
                          item.kind === "request" && item.status === "Expired"
                            ? `<button type="button" class="btn-link" data-recreate-req="${escapeHtml(item.id)}" data-heuristic="H6">Create again</button>`
                            : ""
                        }
                      </div>
                    </div>
                  </li>
                `;
              })
              .join("")}
          </ul>
        `
        }
      </section>
    `;

    // Clear highlight flag after render so subsequent unrelated re-renders don't re-flash
    highlightId = null;

    container.querySelectorAll("[data-cancel-req]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-cancel-req");
        const removed = store.cancelMoneyRequest(id);
        if (!removed) return;
        if (ui && ui.toast) {
          ui.toast.show({
            title: `Request ${removed.reference} cancelled`,
            message: "The payment link is no longer active.",
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              store.restoreMoneyRequest(removed);
              if (ui && ui.toast) {
                ui.toast.show({
                  title: `Request ${removed.reference} restored`,
                  variant: "accent",
                  duration: 2400,
                });
              }
            },
          });
        }
        if (announce) announce(`Request ${removed.reference} cancelled. You can undo within 6 seconds.`);
      });
    });

    container.querySelectorAll("[data-recreate-req]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-recreate-req");
        const reqs = store.getMoneyRequests ? store.getMoneyRequests() : [];
        const match = reqs.find((r) => r.id === id);
        if (match && typeof onCreateAgain === "function") {
          onCreateAgain(match);
        }
      });
    });
  };

  render();

  // ?debug=incoming simulates an arriving transfer after 4 seconds
  const params = new URLSearchParams(window.location.search);
  if (params.get("debug") === "incoming") {
    window.setTimeout(() => {
      if (typeof store.simulateIncomingTransfer === "function") {
        store.simulateIncomingTransfer({
          fromName: "Bilal A.",
          amount: 500,
          currency: "PKR",
          note: "Dinner split",
        });
      }
    }, 4000);
  }

  return { render };
}
