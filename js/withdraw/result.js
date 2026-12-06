/* ==========================================================================
   Xionex Withdraw — Step 4: Result (Pending / Completed / Failed)
   (/js/withdraw/result.js — ES Module)
   - Completed: "Withdrawn", reference + copy, receipt rows, updated balance,
     "Withdraw again", "Download receipt" (print), "Back to home"
   - Pending: "On its way" with progress, aria-live auto-transition to Completed,
     "Cancel withdrawal" within 30s with refund explanation modal
   - Failed: plain reason, "Your money is back in your wallet", "Try again"
     (keeps data), "Contact support" (support.html?category=transfer&ref=REF)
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

export function renderResultStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store) return { destroy() {} };

  let unsub = null;
  let lastStatus = null;

  const findTx = () =>
    store.getTransactions().find((t) => t.ref === state.completedRef) || null;

  const render = (focusHeading = false) => {
    const tx = findTx();
    if (!tx) {
      container.innerHTML = `
        <h2 class="wd-step-heading" tabindex="-1" data-step-heading>Withdrawal not found</h2>
        <p class="wd-step-sub">Start a new withdrawal or return to your dashboard.</p>
        <div class="wd-result-actions">
          <button type="button" class="btn btn--primary" data-wd-again>Withdraw again</button>
          <a class="btn btn--secondary" href="./dashboard.html">Back to home</a>
        </div>
      `;
      const again = container.querySelector("[data-wd-again]");
      if (again) again.addEventListener("click", () => callbacks.onReset());
      return;
    }

    const wallet = store.getWallet(tx.currency);
    const newBal = wallet ? Number(wallet.balance) || 0 : 0;
    const isCompleted = tx.status === "Completed";
    const isPending = tx.status === "Pending";
    const isFailed = tx.status === "Failed";
    const canCancel = isPending && (!tx.canCancelUntil || Date.now() < tx.canCancelUntil);

    const statusTitle = isCompleted
      ? "Withdrawn"
      : isPending
      ? "On its way"
      : "Withdrawal failed";

    const statusCopy = isCompleted
      ? `PKR ${fmt(tx.payoutPKR || Math.abs(tx.amount), "PKR")} has been sent to ${tx.payoutMethodName || "your account"} (${tx.accountMasked || "••••"}).`
      : isPending
      ? `Your withdrawal to ${tx.payoutMethodName || "your account"} (${tx.accountMasked || "••••"}) is clearing now.`
      : `${tx.note || "The payout could not be completed."} Your money is back in your wallet.`;

    const iconHtml = isCompleted
      ? `<span class="wd-result-badge wd-result-badge--completed" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><path d="m5 12 5 5L20 7"></path></svg></span>`
      : isPending
      ? `<span class="wd-result-badge wd-result-badge--pending" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg></span>`
      : `<span class="wd-result-badge wd-result-badge--failed" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v4"></path><path d="M12 16h.01"></path></svg></span>`;

    const chipClass = isCompleted
      ? "chip--completed"
      : isPending
      ? "chip--pending"
      : "chip--failed";

    container.innerHTML = `
      <div class="wd-result-hero" aria-live="polite" data-heuristic="H1">
        ${iconHtml}
        <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
          <h2 class="wd-step-heading" tabindex="-1" data-step-heading style="margin:0;">${statusTitle}</h2>
          <span class="chip chip--sm ${chipClass}" data-heuristic="H4">${escapeHtml(tx.status)}</span>
        </div>
        <p class="wd-step-sub" style="margin:0;">${escapeHtml(statusCopy)}</p>
        ${
          isPending
            ? `<div class="wd-progress-track" role="progressbar" aria-label="Clearing withdrawal"><div class="wd-progress-fill"></div></div>`
            : ""
        }
      </div>

      <div class="wd-receipt-card">
        <div class="wd-summary-row" style="padding-bottom:8px;border-bottom:var(--border-width) solid var(--color-border-subtle);margin-bottom:4px;">
          <span class="xionex-logo-slot">${window.Xionex && window.Xionex.logo ? window.Xionex.logo.renderLogo({ variant: "lockup", size: 20, mono: true, decorative: true }) : "Xionex"}</span>
          <span class="wd-summary-row__k" style="font-size:var(--text-xs);">Withdrawal receipt</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Reference</span>
          <span class="wd-summary-row__v" style="display:inline-flex; align-items:center; gap:8px;">
            <span class="wd-mono" data-wd-ref>${escapeHtml(tx.ref)}</span>
            <button type="button" class="btn-link" style="font-size:var(--text-xs);" data-wd-copy-ref>Copy</button>
          </span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Destination</span>
          <span class="wd-summary-row__v">${escapeHtml(tx.payoutMethodName || "")} <span class="wd-mono">${escapeHtml(tx.accountMasked || "")}</span></span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Withdraw amount</span>
          <span class="wd-summary-row__v">${escapeHtml(tx.currency)} ${fmt(Math.abs(tx.amount), tx.currency)}</span>
        </div>
        ${
          Number(tx.exchangeFee) > 0
            ? `
              <div class="wd-summary-row">
                <span class="wd-summary-row__k">Exchange fee</span>
                <span class="wd-summary-row__v">${escapeHtml(tx.currency)} ${fmt(tx.exchangeFee, tx.currency)}</span>
              </div>
            `
            : ""
        }
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Withdrawal fee</span>
          <span class="wd-summary-row__v">PKR ${fmt(tx.withdrawFee || 0, "PKR")}</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Total from wallet</span>
          <span class="wd-summary-row__v">${escapeHtml(tx.currency)} ${fmt(tx.totalDebit || Math.abs(tx.amount), tx.currency)}</span>
        </div>
        <div class="wd-summary-row wd-summary-row--strong">
          <span class="wd-summary-row__k">Payout in PKR</span>
          <span class="wd-summary-row__v">PKR ${fmt(tx.payoutPKR || Math.abs(tx.amount), "PKR")}</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Updated ${escapeHtml(tx.currency)} balance</span>
          <span class="wd-summary-row__v num" data-wd-new-bal>${escapeHtml(tx.currency)} ${fmt(newBal, tx.currency)}</span>
        </div>
      </div>

      <div class="wd-result-actions">
        ${
          isCompleted
            ? `
              <button type="button" class="btn btn--primary" data-wd-again>Withdraw again</button>
              <button type="button" class="btn btn--secondary" data-wd-print>Download receipt</button>
              <a class="btn-link" href="./dashboard.html">Back to home</a>
            `
            : isPending
            ? `
              ${canCancel ? `<button type="button" class="btn btn--secondary" data-wd-cancel data-heuristic="H3">Cancel withdrawal</button>` : ""}
              <a class="btn btn--primary" href="./dashboard.html">Back to home</a>
            `
            : `
              <button type="button" class="btn btn--primary" data-wd-retry data-heuristic="H9">Try again</button>
              <a class="btn btn--secondary" href="./support.html?category=transfer&ref=${encodeURIComponent(tx.ref)}" data-heuristic="H10">Contact support</a>
              <a class="btn-link" href="./dashboard.html">Back to home</a>
            `
        }
      </div>
    `;

    // Copy reference
    const copyBtn = container.querySelector("[data-wd-copy-ref]");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(tx.ref).catch(() => {});
        }
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Reference copied",
            message: `${tx.ref} copied to clipboard.`,
            variant: "accent",
            duration: 2400,
          });
        }
      });
    }

    // Print / Download receipt
    const printBtn = container.querySelector("[data-wd-print]");
    if (printBtn) {
      printBtn.addEventListener("click", () => window.print());
    }

    // Withdraw again
    const againBtn = container.querySelector("[data-wd-again]");
    if (againBtn) {
      againBtn.addEventListener("click", () => callbacks.onReset());
    }

    // Try again (keep data!)
    const retryBtn = container.querySelector("[data-wd-retry]");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => callbacks.onTryAgain());
    }

    // Cancel withdrawal within 30s
    const cancelBtn = container.querySelector("[data-wd-cancel]");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        const modal = document.getElementById("cancel-withdraw-modal");
        const confirmBtn = modal && modal.querySelector("[data-wd-confirm-cancel]");
        if (modal && ui && ui.modal) {
          if (confirmBtn) {
            const onConfirm = () => {
              confirmBtn.removeEventListener("click", onConfirm);
              ui.modal.close("#cancel-withdraw-modal");
              const showCancelResult = (res) => {
                if (ui && ui.toast) {
                  ui.toast.show({
                    title: res && res.ok ? "Withdrawal cancelled" : "Cannot cancel",
                    message: res && res.ok
                      ? "The full amount and fee are back in your wallet."
                      : (res && res.error) || "The 30-second cancel window has passed.",
                    variant: res && res.ok ? "neutral" : "warning",
                    duration: 3600,
                  });
                }
                render(false);
              };
              // BACKEND HOOK
              if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
                window.XionexBackend.money.cancelPending(tx.ref).then(showCancelResult);
                return;
              }
              showCancelResult(store.cancelWithdrawal(tx.ref));
            };
            confirmBtn.addEventListener("click", onConfirm, { once: true });
          }
          ui.modal.open("#cancel-withdraw-modal");
        }
      });
    }

    if (focusHeading || (lastStatus && lastStatus !== tx.status)) {
      const h = container.querySelector("[data-step-heading]");
      if (h) h.focus();
    }
    lastStatus = tx.status;
  };

  render(true);

  if (store.subscribe) {
    unsub = store.subscribe((ev) => {
      if (ev && (ev.reason === "transactions" || ev.reason === "wallets")) {
        render(false);
      }
    });
  }

  return {
    destroy() {
      if (unsub) unsub();
    },
  };
}
