/* ==========================================================================
   Xionex Profile — Privacy, Data Export, Clear Data & Account Closure
   (/js/profile/privacy.js)
   - Plain list of what demo stores and where ("On this device only")
   - "Download my data": JSON export (profile with masked CNIC, wallets,
     transactions, recipients, tickets) with progress state & toast
   - "Clear local demo data": shared modal -> 10-second Undo bar (nothing
     erased until it ends) -> clears & signs out
   - Collapsed "Close my account" danger panel (icon + text):
     * Blocks if any wallet has balance ("Withdraw or exchange your balance
       first" + Send & Exchange links) or pending transfers exist
     * Confirmation: password + typing CLOSE (no checkbox), disabled button
       with visible reason
     * Schedules closure (7 days, or 60s under ?debug=fast) -> persistent
       top-of-page countdown banner with "Cancel closure"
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

export function renderPrivacySection(container) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  let exporting = false;
  let closureOpen = false;
  let closePw = "";
  let closeWord = "";
  let closeErr = "";
  let closing = false;
  let undoBarEl = null;
  let undoTimer = null;

  const clearUndoBar = () => {
    if (undoTimer) {
      window.clearInterval(undoTimer);
      undoTimer = null;
    }
    if (undoBarEl) {
      undoBarEl.remove();
      undoBarEl = null;
    }
    document.removeEventListener("keydown", handleUndoKey, true);
  };

  const handleUndoKey = (e) => {
    if (!undoBarEl) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const btn = undoBarEl.querySelector("[data-undo-clear]");
      if (btn) btn.focus();
    }
  };

  const triggerDownload = () => {
    if (exporting || !store) return;
    exporting = true;
    render();
    window.setTimeout(() => {
      const data = store.exportUserData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "xionex-my-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      exporting = false;
      render();
      if (ui && ui.toast) {
        ui.toast.show({
          title: "Data exported",
          message: "Downloaded xionex-my-data.json (CNIC masked).",
          variant: "accent",
          duration: 3200,
        });
      }
    }, 350);
  };

  const startClearUndoBar = () => {
    if (undoBarEl) return;
    undoBarEl = document.createElement("div");
    undoBarEl.className = "undo-bar";
    undoBarEl.setAttribute("role", "status");
    undoBarEl.setAttribute("aria-live", "polite");
    undoBarEl.setAttribute("data-heuristic", "H3");
    undoBarEl.innerHTML = `
      <div class="undo-bar__inner">
        <span class="undo-bar__text">Clearing local demo data&hellip;</span>
        <button type="button" class="btn btn--secondary btn--sm" data-undo-clear>Undo</button>
      </div>
      <div class="undo-bar__track" aria-hidden="true">
        <div class="undo-bar__fill" data-undo-fill></div>
      </div>
    `;
    document.body.appendChild(undoBarEl);
    document.addEventListener("keydown", handleUndoKey, true);

    const undoBtn = undoBarEl.querySelector("[data-undo-clear]");
    const fillEl = undoBarEl.querySelector("[data-undo-fill]");

    undoBtn.onclick = () => {
      clearUndoBar();
      if (ui && ui.toast) {
        ui.toast.show({
          title: "Cancelled. Nothing was erased.",
          message: "Your local demo data is intact.",
          variant: "neutral",
          duration: 3200,
        });
      }
    };

    const totalMs = 10000;
    const startedAt = Date.now();
    undoTimer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const ratio = Math.max(0, 1 - elapsed / totalMs);
      if (fillEl) fillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
      if (elapsed >= totalMs) {
        clearUndoBar();
        store.clearUserDemoData();
        store.setAuthNotice("Local demo data cleared.");
        window.location.replace("./login.html");
      }
    }, 60);
  };

  const openClearDataModal = () => {
    const modal = document.getElementById("clear-data-modal");
    if (!modal) {
      startClearUndoBar();
      return;
    }
    const confirmBtn = modal.querySelector("[data-cd-confirm]");
    const cancelBtns = modal.querySelectorAll("[data-cd-cancel]");
    const closeM = () => {
      if (ui && ui.modal) ui.modal.close();
      else {
        modal.classList.remove("is-open");
        modal.hidden = true;
      }
    };
    cancelBtns.forEach((b) => (b.onclick = closeM));
    if (confirmBtn) {
      confirmBtn.onclick = () => {
        closeM();
        startClearUndoBar();
      };
    }
    if (ui && ui.modal) ui.modal.open(modal);
    else {
      modal.hidden = false;
      modal.classList.add("is-open");
    }
  };

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;

    const fundedWallets = store.getWallets().filter((w) => Number(w.balance) > 0);
    const hasPending = store
      .getTransactions()
      .some((t) => t.status === "Pending" && t.ref !== "XN-000023");
    const isOffline = !navigator.onLine;
    const isClosureScheduled = Boolean(p.closure && p.closure.effectiveAt);

    let closeBlockReason = "";
    if (isOffline) closeBlockReason = "You're offline. Reconnect to change security settings.";
    else if (fundedWallets.length > 0) closeBlockReason = "Withdraw or exchange your balance first.";
    else if (hasPending) closeBlockReason = "Wait for pending transfers to finish before closing.";
    else if (!closePw) closeBlockReason = "Enter your account password.";
    else if (closeWord.trim() !== "CLOSE") closeBlockReason = "Type CLOSE in capitals to confirm.";

    container.innerHTML = `
      <div class="prof-sec-stack">
        <!-- Privacy & Data Card -->
        <section class="prof-card" aria-labelledby="prof-priv-title" data-heuristic="H2">
          <div class="widget-panel__head">
            <h2 id="prof-priv-title" class="eyebrow" tabindex="-1">Privacy and data</h2>
            <span class="chip chip--sm chip--completed">On this device only</span>
          </div>

          <p class="text-muted" style="font-size:var(--type-body-s); line-height:1.55;">
            Everything in this Xionex demo stays in your browser's local storage on this device only — nothing is sent to a real bank or external server.
          </p>

          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:6px; font-size:var(--type-caption); color:var(--color-text-secondary);">
            <li>Profile details (CNIC masked in exports) and verification tier</li>
            <li>Simulated wallet balances, transactions, and saved recipients</li>
            <li>Rate alerts, support requests (SP-0000NN), and preferences</li>
          </ul>

          <div class="prof-rows" style="margin-top:4px;">
            <div class="prof-row">
              <div class="prof-row__left">
                <span class="prof-row__label">Export a copy</span>
                <span class="prof-row__hint">JSON file with profile (CNIC masked), wallets, transactions, recipients, and tickets.</span>
              </div>
              <div class="prof-row__actions">
                <button type="button" class="btn btn--secondary btn--sm" data-priv-download data-heuristic="H1" ${exporting ? "disabled" : ""}>
                  ${exporting ? `<span class="spinner" aria-hidden="true"></span><span>Preparing&hellip;</span>` : `<span>Download my data</span>`}
                </button>
              </div>
            </div>

            <div class="prof-row">
              <div class="prof-row__left">
                <span class="prof-row__label">Clear local demo data</span>
                <span class="prof-row__hint">Erases local storage after a 10-second Undo bar and signs you out.</span>
              </div>
              <div class="prof-row__actions">
                <button type="button" class="btn btn--ghost btn--sm" style="color:var(--color-danger);" data-priv-clear data-heuristic="H5">
                  Clear local demo data
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Account Closure Card (Collapsed danger panel — H8, H5, H9) -->
        <section class="prof-card" style="border-color:rgba(255,107,94,0.28);" aria-labelledby="prof-close-title" data-heuristic="H8">
          <div class="widget-panel__head">
            <h2 id="prof-close-title" class="eyebrow" style="display:inline-flex; align-items:center; gap:8px; color:var(--color-danger);">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 2 20h20L12 3Z"></path>
                <path d="M12 9v4"></path>
                <path d="M12 17h.01"></path>
              </svg>
              <span>Close my account</span>
            </h2>
            ${
              isClosureScheduled
                ? `<span class="chip chip--sm chip--failed">Closure scheduled</span>`
                : `<button type="button" class="btn-link" style="color:var(--color-danger);" aria-expanded="${closureOpen}" data-close-toggle>${closureOpen ? "Hide" : "Review closure"}</button>`
            }
          </div>

          ${
            isClosureScheduled
              ? `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                  <p class="text-muted num" style="font-size:var(--type-body-s);">
                    Scheduled to close on <strong style="color:var(--color-text);">${escapeHtml(store.formatDate(p.closure.effectiveAt))}</strong>. You can cancel anytime before then.
                  </p>
                  <button type="button" class="btn btn--secondary btn--sm" data-priv-cancel-closure data-heuristic="H3">Cancel closure</button>
                </div>
              `
              : closureOpen
              ? `
                <div style="display:flex; flex-direction:column; gap:12px;">
                  <p class="text-muted" style="font-size:var(--type-body-s); line-height:1.55;">
                    Before closing your account, all wallets must be empty and any pending transfers must finish. Your data is kept for 7 days (60 seconds with <span class="code">?debug=fast</span>) so you can cancel anytime during that period.
                  </p>

                  ${
                    fundedWallets.length > 0
                      ? `
                        <div class="alert-banner" role="alert" data-heuristic="H9">
                          <div class="alert-banner__body" style="flex-direction:column; align-items:flex-start; gap:6px;">
                            <strong>Withdraw or exchange your balance first</strong>
                            <span class="num" style="font-size:var(--type-caption);">
                              Remaining balances: ${fundedWallets.map((w) => `${w.currency} ${fmt(w.balance, w.currency)}`).join(" · ")}
                            </span>
                            <div style="display:inline-flex; gap:10px;">
                              <a href="./send.html" class="btn-link" style="padding-left:0;">Go to Send &rarr;</a>
                              <a href="./exchange.html" class="btn-link" style="padding-left:0;">Go to Exchange &rarr;</a>
                            </div>
                          </div>
                        </div>
                      `
                      : ""
                  }

                  <div class="field">
                    <label for="close-acc-pw" class="field__label"><span>Password</span></label>
                    <input id="close-acc-pw" type="password" class="input" autocomplete="current-password" value="${escapeHtml(closePw)}" data-close-pw data-heuristic="H5">
                  </div>

                  <div class="field">
                    <label for="close-acc-word" class="field__label"><span>Type <strong class="code">CLOSE</strong> to confirm</span></label>
                    <input id="close-acc-word" type="text" class="input code" placeholder="CLOSE" value="${escapeHtml(closeWord)}" data-close-word data-heuristic="H5">
                  </div>

                  <p class="field__feedback field__feedback--error" role="alert" ${closeErr ? "" : "hidden"}>${escapeHtml(closeErr)}</p>

                  <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                    <span class="text-muted" style="font-size:0.75rem;" data-close-reason>${escapeHtml(closeBlockReason || "Ready to schedule closure.")}</span>
                    <button type="button" class="btn btn--danger btn--sm" data-close-submit ${closeBlockReason || closing ? "disabled" : ""}>
                      ${closing ? `<span class="spinner" aria-hidden="true"></span><span>Closing&hellip;</span>` : `<span>Close my account</span>`}
                    </button>
                  </div>
                </div>
              `
              : `<p class="text-muted" style="font-size:var(--type-caption);">Permanently close your demo account after a 7-day grace period.</p>`
          }
        </section>
      </div>
    `;

    const dlBtn = container.querySelector("[data-priv-download]");
    if (dlBtn) dlBtn.addEventListener("click", triggerDownload);

    const clBtn = container.querySelector("[data-priv-clear]");
    if (clBtn) clBtn.addEventListener("click", openClearDataModal);

    const togBtn = container.querySelector("[data-close-toggle]");
    if (togBtn) {
      togBtn.addEventListener("click", () => {
        closureOpen = !closureOpen;
        closeErr = "";
        render();
      });
    }

    const cancelClBtn = container.querySelector("[data-priv-cancel-closure]");
    if (cancelClBtn) {
      cancelClBtn.addEventListener("click", () => {
        store.cancelClosure();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Account closure cancelled",
            message: "Your account remains active.",
            variant: "accent",
            duration: 3200,
          });
        }
        render();
      });
    }

    const syncCloseBtn = () => {
      const btn = container.querySelector("[data-close-submit]");
      const reason = container.querySelector("[data-close-reason]");
      let r = "";
      if (!navigator.onLine) r = "You're offline. Reconnect to change security settings.";
      else if (fundedWallets.length > 0) r = "Withdraw or exchange your balance first.";
      else if (hasPending) r = "Wait for pending transfers to finish before closing.";
      else if (!closePw) r = "Enter your account password.";
      else if (closeWord.trim() !== "CLOSE") r = "Type CLOSE in capitals to confirm.";
      if (btn) btn.disabled = Boolean(r) || closing;
      if (reason) reason.textContent = r || "Ready to schedule closure.";
    };

    const pwInp = container.querySelector("[data-close-pw]");
    const wdInp = container.querySelector("[data-close-word]");
    if (pwInp) {
      pwInp.addEventListener("input", () => {
        closePw = pwInp.value;
        syncCloseBtn();
      });
    }
    if (wdInp) {
      wdInp.addEventListener("input", () => {
        closeWord = wdInp.value;
        syncCloseBtn();
      });
    }

    const subBtn = container.querySelector("[data-close-submit]");
    if (subBtn) {
      subBtn.addEventListener("click", async () => {
        if (closing) return;
        closing = true;
        closeErr = "";
        render();
        const check = await store.verifyPassword(closePw);
        closing = false;
        if (!check.ok) {
          closeErr = check.error || "Incorrect password.";
          render();
          return;
        }
        store.scheduleClosure();
        closePw = "";
        closeWord = "";
        closureOpen = false;
        render();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Account closure scheduled",
            message: "You can cancel anytime from the banner at the top.",
            variant: "neutral",
            duration: 4000,
          });
        }
      });
    }
  };

  render();

  return {
    refresh: render,
    triggerDownload,
    isEditing: () => false,
    discardEdit: () => {},
    destroy() {
      clearUndoBar();
    },
  };
}
