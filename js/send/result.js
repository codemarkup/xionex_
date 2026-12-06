/* ==========================================================================
   Xionex Send Money — Step 4: Result (/js/send/result.js — ES Module)
   Three live states:
   - Pending ("On its way", animated progress bar, auto-moves to Completed via
     aria-live polite, 30s "Cancel transfer" with confirmation modal explaining full refund)
   - Completed ("Sent", SVG checkmark draw-in once, reference in Plex Mono + Copy toast,
     receipt card, "Download receipt" via window.print + .txt fallback,
     "Send again" prefilled, "Save recipient" if ephemeral, "Back to home")
   - Failed (?debug=fail: "Couldn't send", "The receiving bank didn't respond",
     confirmation no money left wallet, "Try again" keeping data, "Contact support" prefilled)
   ========================================================================== */

import { escapeHtml } from "./validators.js";

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function downloadTextReceipt(tx, dateStr) {
  const absAmt = Math.abs(Number(tx.amount) || 0);
  const lines = [
    "XIONEX TRANSFER RECEIPT (DEMO DATA)",
    "===================================",
    `Reference: ${tx.ref}`,
    `Status: ${tx.status}`,
    `Date: ${dateStr}`,
    `Recipient: ${tx.counterparty}${tx.accountMasked ? ` (${tx.accountMasked})` : ""}`,
    `You sent: ${tx.currency} ${fmt(absAmt, tx.currency)}`,
    `Fee: ${tx.currency} ${fmt(tx.fee || 0, tx.currency)}`,
    `Rate: 1 ${tx.currency} = ${Number(tx.rate || 1).toFixed(4)} ${tx.targetCurrency || tx.currency}`,
    `They get: ${tx.targetCurrency || tx.currency} ${fmt(tx.receiveAmount || absAmt, tx.targetCurrency || tx.currency)}`,
  ].join("\n");

  const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `xionex-receipt-${tx.ref}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderResultStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  let unsub = null;
  let cancelTimer = null;
  let recipientSavedNow = false;
  let isFirstRender = true;

  const getTx = () => {
    if (!store || !state.completedRef) return null;
    return store.getTransactions().find((t) => t.ref === state.completedRef) || null;
  };

  const openCancelModal = (tx) => {
    const modal = document.getElementById("cancel-transfer-modal");
    if (!modal || !ui || !ui.modal) return;
    const copyEl = modal.querySelector("[data-cancel-modal-copy]");
    const confirmBtn = modal.querySelector("[data-confirm-cancel-transfer]");
    const totalRefund = Math.abs(Number(tx.amount) || 0) + (Number(tx.fee) || 0);

    if (copyEl) {
      copyEl.textContent = `We'll cancel transfer ${tx.ref} and refund the full ${tx.currency} ${fmt(totalRefund, tx.currency)} (including any fee) straight back to your wallet.`;
    }

    if (confirmBtn) {
      const freshBtn = confirmBtn.cloneNode(true);
      confirmBtn.parentNode.replaceChild(freshBtn, confirmBtn);
      freshBtn.addEventListener("click", () => {
        ui.modal.close();
        const showCancelResult = (res) => {
          if (ui.toast) {
            ui.toast.show({
              title: res.ok ? "Transfer cancelled" : "Cannot cancel",
              message: res.ok
                ? `Full refund of ${tx.currency} ${fmt(totalRefund, tx.currency)} returned to your wallet.`
                : res.error,
              variant: res.ok ? "neutral" : "warning",
              duration: 3800,
            });
          }
          render();
        };
        // BACKEND HOOK
        if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
          window.XionexBackend.money.cancelPending(tx.ref).then(showCancelResult);
          return;
        }
        showCancelResult(store.cancelTransfer(tx.ref));
      });
    }

    ui.modal.open(modal);
  };

  const render = () => {
    const tx = getTx();
    if (!tx) {
      container.innerHTML = `<p class="text-muted">Receipt unavailable.</p>`;
      return;
    }

    const absAmt = Math.abs(Number(tx.amount) || 0);
    const recvCurr = tx.targetCurrency || tx.currency;
    const recvAmt = tx.receiveAmount !== undefined ? tx.receiveAmount : absAmt;
    const dateStr = store ? store.formatDate(tx.createdAt) : tx.createdAt;
    const canCancelSecs =
      tx.status === "Pending" && tx.canCancelUntil
        ? Math.max(0, Math.ceil((tx.canCancelUntil - Date.now()) / 1000))
        : 0;

    const isUnsavedRecipient = Boolean(
      state.recipientSnapshot && state.recipientSnapshot.ephemeral && !recipientSavedNow
    );

    const iconHtml =
      tx.status === "Completed"
        ? `
          <span class="result-icon result-icon--success" aria-hidden="true">
            <svg class="icon icon--lg" viewBox="0 0 24 24">
              <path class="result-check-path" d="m5 12.5 4.5 4.5L19 7.5"></path>
            </svg>
          </span>
        `
        : tx.status === "Pending"
        ? `
          <span class="result-icon result-icon--pending" aria-hidden="true">
            <svg class="icon icon--lg" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 7v5l3 2"></path>
            </svg>
          </span>
        `
        : `
          <span class="result-icon result-icon--failed" aria-hidden="true">
            <svg class="icon icon--lg" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
          </span>
        `;

    const heading =
      tx.status === "Completed"
        ? "Sent"
        : tx.status === "Pending"
        ? "On its way"
        : "Couldn't send";

    const isXionexRec = Boolean(
      state.recipientSnapshot && (state.recipientSnapshot.xionexId || state.recipientSnapshot.type === "wallet")
    );
    const firstName = String(tx.counterparty || "Recipient").trim().split(/\s+/)[0];

    const subtitle =
      tx.status === "Completed"
        ? isXionexRec
          ? `${firstName} received it instantly`
          : `${tx.currency} ${fmt(absAmt, tx.currency)} sent to ${tx.counterparty}.`
        : tx.status === "Pending"
        ? "Clearing now — this screen updates automatically once settled."
        : `${tx.note || "The receiving bank didn't respond"}. No money left your wallet.`;

    const arrivesText = isXionexRec ? "Instantly" : "Within 1 business day";

    const enterCls = isFirstRender ? " send-step-enter" : "";
    isFirstRender = false;

    container.innerHTML = `
      <div class="send-step-stage${enterCls}">
        <div class="result-hero" aria-live="polite" data-heuristic="H1">
          ${iconHtml}
          <h2 class="send-step-heading" tabindex="-1">${escapeHtml(heading)}</h2>
          <div class="result-hero__amount num">${escapeHtml(tx.currency)} ${escapeHtml(fmt(absAmt, tx.currency))}</div>
          <p class="text-muted" style="font-size:var(--type-body-s);">${escapeHtml(subtitle)}</p>
        </div>

        ${
          tx.status === "Pending"
            ? `<div class="result-pending-track" aria-hidden="true"><div class="result-pending-bar"></div></div>`
            : ""
        }

        ${
          canCancelSecs > 0
            ? `
              <div class="cancel-window-bar" data-heuristic="H3">
                <span class="num" data-cancel-secs>You can cancel this pending transfer for ${canCancelSecs}s</span>
                <button type="button" class="btn btn--secondary btn--sm" data-open-cancel-modal>
                  Cancel transfer
                </button>
              </div>
            `
            : ""
        }

        <!-- Receipt Card (H2, H4) -->
        <div class="send-summary__list" aria-label="Transfer receipt">
          <div class="send-summary__row">
            <span class="send-summary__label">Reference</span>
            <span class="detail-ref-wrap">
              <span class="code" style="color:var(--color-text);" data-heuristic="H2">${escapeHtml(tx.ref)}</span>
              <button type="button" class="btn btn--ghost btn--sm" style="min-height:24px; padding:0 8px; font-size:0.75rem;" data-copy-result-ref data-heuristic="H7">
                Copy
              </button>
            </span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">Date and time</span>
            <span class="send-summary__val num">${escapeHtml(dateStr)}</span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">You sent</span>
            <span class="send-summary__val num">${escapeHtml(tx.currency)} ${escapeHtml(fmt(absAmt, tx.currency))}</span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">Fee</span>
            <span class="send-summary__val num">${tx.fee ? `${escapeHtml(tx.currency)} ${escapeHtml(fmt(tx.fee, tx.currency))}` : "Free (0.00)"}</span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">Rate</span>
            <span class="send-summary__val num">1 ${escapeHtml(tx.currency)} = ${Number(tx.rate || 1).toFixed(2)} ${escapeHtml(recvCurr)}</span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">They get</span>
            <span class="send-summary__val num" style="color:var(--color-accent); font-weight:600;">${escapeHtml(recvCurr)} ${escapeHtml(fmt(recvAmt, recvCurr))}</span>
          </div>
          <div class="send-summary__row">
            <span class="send-summary__label">Arrives</span>
            <span class="send-summary__val">${escapeHtml(arrivesText)}</span>
          </div>
        </div>

        <!-- Contextual Actions -->
        <div class="result-actions-wrap">
          ${
            tx.status === "Failed"
              ? `
                <div class="result-actions-group">
                  <button type="button" class="btn btn--secondary btn--sm" data-result-support data-heuristic="H10">
                    Contact support
                  </button>
                </div>
                <div class="result-actions-group">
                  <button type="button" class="btn btn--primary" data-result-retry data-heuristic="H9">
                    Try again
                  </button>
                </div>
              `
              : `
                <div class="result-actions-group">
                  <button type="button" class="btn btn--ghost btn--sm" data-download-receipt data-heuristic="H7">
                    Download receipt
                  </button>
                  ${
                    isUnsavedRecipient
                      ? `<button type="button" class="btn btn--ghost btn--sm" data-save-ephemeral-rec>Save recipient</button>`
                      : ""
                  }
                  <button type="button" class="btn btn--secondary btn--sm" data-send-again>
                    Send again
                  </button>
                </div>
                <a class="btn btn--primary" href="./dashboard.html">
                  Back to home
                </a>
              `
          }
        </div>
      </div>
    `;

    // Bind events
    const copyBtn = container.querySelector("[data-copy-result-ref]");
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

    const cancelModalBtn = container.querySelector("[data-open-cancel-modal]");
    if (cancelModalBtn) {
      cancelModalBtn.addEventListener("click", () => openCancelModal(tx));
    }

    const downloadBtn = container.querySelector("[data-download-receipt]");
    if (downloadBtn) {
      downloadBtn.addEventListener("click", () => {
        try {
          if (typeof window.print === "function") {
            window.print();
          } else {
            downloadTextReceipt(tx, dateStr);
          }
        } catch {
          downloadTextReceipt(tx, dateStr);
        }
      });
    }

    const saveRecBtn = container.querySelector("[data-save-ephemeral-rec]");
    if (saveRecBtn && store && state.recipientSnapshot) {
      saveRecBtn.addEventListener("click", () => {
        const saved = store.addRecipient({
          ...state.recipientSnapshot,
          id: undefined,
          ephemeral: undefined,
        });
        if (saved) {
          recipientSavedNow = true;
          state.recipientId = saved.id;
          state.recipientSnapshot = saved;
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Recipient saved",
              message: `${saved.name} added to your saved recipients.`,
              variant: "accent",
              duration: 2800,
            });
          }
          render();
        }
      });
    }

    const sendAgainBtn = container.querySelector("[data-send-again]");
    if (sendAgainBtn && callbacks.onSendAgain) {
      sendAgainBtn.addEventListener("click", () => callbacks.onSendAgain());
    }

    const retryBtn = container.querySelector("[data-result-retry]");
    if (retryBtn && callbacks.onTryAgain) {
      retryBtn.addEventListener("click", () => callbacks.onTryAgain());
    }

    const supportBtn = container.querySelector("[data-result-support]");
    if (supportBtn) {
      supportBtn.addEventListener("click", () => {
        try {
          sessionStorage.setItem(
            "xionex:support_prefill",
            JSON.stringify({
              ref: tx.ref,
              type: tx.type,
              amount: tx.amount,
              currency: tx.currency,
              status: tx.status,
              note: tx.note,
            })
          );
        } catch {
          // Ignore
        }
        if (window.Xionex && window.Xionex.app) {
          window.Xionex.app.navigateTo("./support.html", { bypassGuard: true });
        } else {
          window.location.href = "./support.html";
        }
      });
    }
  };

  render();

  if (store) {
    unsub = store.subscribe(() => render());
  }

  cancelTimer = window.setInterval(() => {
    const tx = getTx();
    const el = container.querySelector("[data-cancel-secs]");
    if (!tx || tx.status !== "Pending" || !tx.canCancelUntil) return;
    const secs = Math.max(0, Math.ceil((tx.canCancelUntil - Date.now()) / 1000));
    if (el) el.textContent = `You can cancel this pending transfer for ${secs}s`;
    if (secs <= 0) render();
  }, 1000);

  return {
    destroy() {
      if (unsub) unsub();
      if (cancelTimer) window.clearInterval(cancelTimer);
    },
  };
}
