/* ==========================================================================
   Xionex Withdraw — Step 2: Wallet & Amount (/js/withdraw/amount.js)
   - "From wallet" selector (flag, code, balance; empty wallets disabled)
   - Large Sora 700 amount input (sanitised, paste "1,250.50")
   - Chips 25% / 50% / Max (Max accounts for fees)
   - 30s rate-lock ring for foreign wallets (never changes numbers silently)
   - Limits line + tooltip linking Profile verification
   - Min PKR 500, balance (+ Add money modal), tier/daily limits, duplicate 5m check
   - Offline / stale rate banner with Retry
   - Shortcuts: "/" focuses amount, "M" Max, Enter continues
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

function sanitizeAmount(raw) {
  let cleaned = String(raw || "").replace(/,/g, "").replace(/[^0-9.]/g, "");
  const firstDot = cleaned.indexOf(".");
  if (firstDot !== -1) {
    cleaned = cleaned.slice(0, firstDot + 1) + cleaned.slice(firstDot + 1).replace(/\./g, "");
    const [intPart, decPart] = cleaned.split(".");
    cleaned = `${intPart}.${decPart.slice(0, 2)}`;
  }
  return cleaned;
}

export function renderAmountStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const rates = window.Xionex && window.Xionex.rates;
  const curApi = window.Xionex && window.Xionex.currencies;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store) return { destroy() {} };

  let rateExpired = false;
  let pendingNewRate = null;
  let duplicateAck = false;
  let tickTimer = null;
  let unsubRates = null;
  let unsubStore = null;

  const ensureRateLock = (forceNew = false) => {
    if (state.walletCode === "PKR") {
      state.rateLock = null;
      rateExpired = false;
      pendingNewRate = null;
      return;
    }
    if (forceNew || !state.rateLock || state.rateLock.from !== state.walletCode) {
      const liveRate = (rates && rates.getRate(state.walletCode, "PKR")) || 0;
      state.rateLock = {
        from: state.walletCode,
        to: "PKR",
        rate: liveRate,
        lockedAt: Date.now(),
        expiresAt: Date.now() + 30 * 1000,
      };
      rateExpired = false;
      pendingNewRate = null;
    }
  };

  ensureRateLock(false);

  const getActiveRate = () => {
    if (state.walletCode === "PKR") return 1;
    return (state.rateLock && state.rateLock.rate) || (rates && rates.getRate(state.walletCode, "PKR")) || 0;
  };

  const getQuote = () => {
    const amt = Number(state.amount) || 0;
    return store.quoteWithdraw(state.walletCode, amt, state.methodId || "jazzcash", getActiveRate());
  };

  const hasRecentDuplicate = () => {
    const amt = Number(state.amount) || 0;
    if (amt <= 0) return false;
    const cutoff = Date.now() - 5 * 60 * 1000;
    const accMask = state.payoutAccountSnapshot && state.payoutAccountSnapshot.accountMasked;
    return store.getTransactions().some((tx) => {
      if (tx.type !== "Withdrawal" || tx.status === "Failed") return false;
      const ts = new Date(tx.createdAt).getTime();
      if (ts < cutoff) return false;
      const sameAmt = Math.abs(Math.abs(Number(tx.amount)) - amt) < 0.01 && tx.currency === state.walletCode;
      const sameAcc = !accMask || tx.accountMasked === accMask;
      return sameAmt && sameAcc;
    });
  };

  const evaluateValidation = (q) => {
    const wallet = store.getWallet(state.walletCode);
    const bal = wallet ? Number(wallet.balance) || 0 : 0;
    const amt = Number(state.amount) || 0;
    const tierLim = store.getTierLimits();
    const remDaily = store.getRemainingDailyLimit();
    const isOffline = Boolean(rates && rates.isOffline && rates.isOffline());

    if (state.walletCode !== "PKR") {
      return {
        valid: false,
        type: "unsupported-currency",
        error: `Withdrawal of ${state.walletCode} isn't available. Only PKR can be withdrawn.`,
      };
    }
    if (isOffline && state.walletCode !== "PKR") {
      return { valid: false, type: "offline", error: "Live rates are offline. Retry to continue." };
    }
    if (rateExpired && state.walletCode !== "PKR") {
      return { valid: false, type: "rate-expired", error: "The locked rate expired. Accept the new rate to continue." };
    }
    if (!state.amount || amt <= 0) {
      return { valid: false, type: "empty", error: "Enter an amount to withdraw." };
    }
    if (q.payoutPKR < 500) {
      return {
        valid: false,
        type: "min",
        error: "Minimum withdrawal is PKR 500. Enter at least PKR 500.",
      };
    }
    if (q.totalDebit > bal + 0.001) {
      const maxAmt = store.getMaxWithdrawAmount(state.walletCode, state.methodId || "jazzcash", getActiveRate());
      return {
        valid: false,
        type: "balance",
        error: `You have ${state.walletCode} ${fmt(bal, state.walletCode)}. Enter ${state.walletCode} ${fmt(maxAmt, state.walletCode)} or less, or add money.`,
        maxAmt,
      };
    }
    if (q.payoutPKR > tierLim.maxPerTransferPkr) {
      return {
        valid: false,
        type: "max",
        error: `Maximum per withdrawal is PKR ${fmt(tierLim.maxPerTransferPkr, "PKR")}. Enter a smaller amount or upgrade verification in Profile.`,
      };
    }
    if (q.payoutPKR > remDaily + 0.01) {
      return {
        valid: false,
        type: "daily",
        error: `You have PKR ${fmt(remDaily, "PKR")} left in your daily limit. Enter a smaller amount.`,
      };
    }
    if (hasRecentDuplicate() && !duplicateAck) {
      return {
        valid: false,
        type: "duplicate",
        error: "Confirm you want to submit another withdrawal with the same amount.",
      };
    }
    return { valid: true, type: "ok", error: "" };
  };

  const applyPct = (fraction) => {
    if (state.walletCode !== "PKR") return;
    const maxAmt = store.getMaxWithdrawAmount(state.walletCode, state.methodId || "jazzcash", getActiveRate());
    if (maxAmt <= 0) return;
    const target = fraction >= 1 ? maxAmt : Number((maxAmt * fraction).toFixed(2));
    state.amount = String(target);
    duplicateAck = false;
    callbacks.onStateChange();
    render(false, true);
  };

  const handleKeydown = (e) => {
    const tag = e.target && e.target.tagName;
    const isInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (e.key === "/" && !isInput) {
      e.preventDefault();
      const inp = container.querySelector("[data-wd-amount-input]");
      if (inp) {
        inp.focus();
        inp.select();
      }
    } else if ((e.key === "m" || e.key === "M") && !isInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      applyPct(1);
    }
  };

  const render = (focusHeading = false, preserveInputFocus = false) => {
    const wallets = store.getWallets();
    const q = getQuote();
    const val = evaluateValidation(q);
    const tierLim = store.getTierLimits();
    const remDaily = store.getRemainingDailyLimit();
    const isForeign = state.walletCode !== "PKR";
    const isOffline = Boolean(rates && rates.isOffline && rates.isOffline());
    const isDup = hasRecentDuplicate();
    const secsLeft =
      isForeign && state.rateLock
        ? Math.max(0, Math.ceil((state.rateLock.expiresAt - Date.now()) / 1000))
        : 0;
    const activeEl = document.activeElement;
    const wasInputFocused = preserveInputFocus || (activeEl && activeEl.hasAttribute("data-wd-amount-input"));
    const selStart = wasInputFocused && activeEl ? activeEl.selectionStart : null;

    container.innerHTML = `
      <h2 class="wd-step-heading" tabindex="-1" data-step-heading>How much do you want to withdraw?</h2>
      <p class="wd-step-sub">Choose a funded wallet and enter the amount. You'll receive PKR.</p>

      ${
        isOffline && isForeign
          ? `
            <div class="alert-banner" role="alert" data-heuristic="H1" style="margin-bottom:12px;">
              <div class="alert-banner__body">
                <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3 2 20h20L12 3Z"></path>
                  <path d="M12 9v4"></path>
                  <path d="M12 17h.01"></path>
                </svg>
                <span>Couldn't load live rates. Showing last known rate.</span>
              </div>
              <button type="button" class="btn btn--secondary btn--sm" data-wd-retry-rates data-heuristic="H9">Retry</button>
            </div>
          `
          : ""
      }

      <div class="wd-wallet-grid" role="group" aria-label="From wallet" data-heuristic="H6">
        ${wallets
          .map((w) => {
            const meta = curApi ? curApi.get(w.currency) : null;
            const bal = Number(w.balance) || 0;
            const empty = bal <= 0;
            const selected = w.currency === state.walletCode;
            return `
              <button
                type="button"
                class="wd-wallet-pill${selected ? " is-selected" : ""}"
                data-wd-wallet="${escapeHtml(w.currency)}"
                aria-pressed="${selected}"
                ${empty ? 'disabled data-tooltip="No balance. Add money" data-heuristic="H5"' : ""}
              >
                ${meta ? meta.flag : ""}
                <span style="font-weight:600;">${escapeHtml(w.currency)}</span>
                <span class="num text-muted">${empty ? "0.00" : fmt(bal, w.currency)}</span>
              </button>
            `;
          })
          .join("")}
      </div>

      ${
        isForeign
          ? `
            <div class="alert-banner" role="alert" data-heuristic="H5" style="margin-top:12px; margin-bottom:12px;">
              <div class="alert-banner__body">
                <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"></circle>
                  <path d="M12 8v4"></path>
                  <path d="M12 16h.01"></path>
                </svg>
                <span>Withdrawal of <strong>${escapeHtml(state.walletCode)}</strong> isn't available. Only <strong>PKR</strong> can be withdrawn.</span>
              </div>
              <a href="./exchange.html?from=${encodeURIComponent(state.walletCode)}&amp;to=PKR" class="btn btn--secondary btn--sm" data-heuristic="H9">Convert to PKR</a>
            </div>
          `
          : ""
      }

      <div class="wd-amount-box${!val.valid && val.type !== "empty" && val.type !== "duplicate" && val.type !== "unsupported-currency" ? " is-error" : ""}">
        <span class="wd-amount-cur">${escapeHtml(state.walletCode)}</span>
        <input
          id="wd-amount-field"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          spellcheck="false"
          class="wd-amount-input"
          placeholder="0.00"
          value="${escapeHtml(state.amount || "")}"
          aria-label="Withdrawal amount in ${escapeHtml(state.walletCode)}"
          data-wd-amount-input
          data-heuristic="H5"
          ${isForeign ? "disabled" : ""}
        >
      </div>

      <div class="wd-pct-row">
        <div class="wd-pct-chips" role="group" aria-label="Quick withdrawal percentages" data-heuristic="H7">
          <button type="button" class="chip" data-wd-pct="0.25" ${isForeign ? "disabled" : ""}>25%</button>
          <button type="button" class="chip" data-wd-pct="0.5" ${isForeign ? "disabled" : ""}>50%</button>
          <button type="button" class="chip" data-wd-pct="1" ${isForeign ? "disabled" : ""}>Max</button>
        </div>
        <span class="text-muted" style="font-size:var(--text-xs);" data-heuristic="H7">
          <span class="kbd">/</span> amount &middot; <span class="kbd">M</span> max
        </span>
      </div>

      <div class="wd-limits-line" data-heuristic="H5">
        <span>Min PKR 500 &middot; Max PKR ${fmt(tierLim.maxPerTransferPkr, "PKR")} per withdrawal &middot; PKR ${fmt(remDaily, "PKR")} left today</span>
        <a href="./profile.html#verification" class="btn-link" style="font-size:var(--text-xs);" data-tooltip="Upgrade verification in Profile to raise your daily limit" data-heuristic="H10">
          Limits
        </a>
      </div>

      ${
        !isForeign && q.payoutPKR > 0
          ? `
            <div class="wd-rate-bar" aria-live="polite" data-heuristic="H1">
              <span class="wd-rate-bar__left">
                <span>You get <strong class="num text-accent">PKR ${fmt(q.payoutPKR, "PKR")}</strong></span>
                <span class="text-muted">&middot; ${escapeHtml(q.speedText)}</span>
              </span>
            </div>
          `
          : ""
      }

      ${
        !val.valid && val.type !== "empty" && val.type !== "duplicate" && val.type !== "offline" && val.type !== "unsupported-currency"
          ? `
            <p class="wd-field-err" role="alert" data-heuristic="H9" style="margin-top:10px;">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;margin-top:1px;">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>
                ${escapeHtml(val.error)}
                ${
                  val.type === "balance"
                    ? ` <button type="button" class="btn-link" style="font-size:var(--text-xs);" data-wd-open-add>Add money</button>`
                    : ""
                }
              </span>
            </p>
          `
          : ""
      }

      ${
        isDup
          ? `
            <div class="wd-dup-banner" role="alert" data-heuristic="H5">
              <span>You already submitted a withdrawal for ${escapeHtml(state.walletCode)} ${fmt(Number(state.amount), state.walletCode)} within the last 5 minutes.</span>
              <label style="display:inline-flex; align-items:center; gap:8px; cursor:pointer;">
                <input type="checkbox" ${duplicateAck ? "checked" : ""} data-wd-dup-ack>
                <span>I understand, continue anyway</span>
              </label>
            </div>
          `
          : ""
      }

      <div class="wd-step-footer">
        <button type="button" class="btn btn--ghost" data-step2-back data-heuristic="H3">Back</button>
        <div style="display:flex; flex-direction:column; align-items:flex-end;">
          <button
            type="button"
            class="btn btn--primary"
            ${val.valid ? "" : "disabled"}
            data-step2-continue
            data-heuristic="H5"
          >
            Continue
          </button>
          ${!val.valid ? `<span class="wd-disabled-reason">${escapeHtml(val.error)}</span>` : ""}
        </div>
      </div>
    `;

    // Bind wallet pills
    container.querySelectorAll("[data-wd-wallet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.disabled) return;
        const code = btn.getAttribute("data-wd-wallet");
        if (code === state.walletCode) return;
        state.walletCode = code;
        state.amount = "";
        duplicateAck = false;
        ensureRateLock(true);
        callbacks.onStateChange();
        render(false, false);
      });
    });

    // Bind amount input
    const input = container.querySelector("[data-wd-amount-input]");
    if (input) {
      input.addEventListener("input", () => {
        const clean = sanitizeAmount(input.value);
        if (input.value !== clean) input.value = clean;
        state.amount = clean;
        duplicateAck = false;
        callbacks.onStateChange();
        render(false, true);
      });
      input.addEventListener("paste", (e) => {
        const pasted = (e.clipboardData || window.clipboardData).getData("text");
        if (pasted) {
          e.preventDefault();
          state.amount = sanitizeAmount(pasted);
          duplicateAck = false;
          callbacks.onStateChange();
          render(false, true);
        }
      });
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const curQ = getQuote();
          if (evaluateValidation(curQ).valid) callbacks.onNext();
        }
      });
      if (wasInputFocused) {
        input.focus();
        if (selStart !== null) {
          const pos = Math.min(selStart, input.value.length);
          input.setSelectionRange(pos, pos);
        }
      }
    }

    // Quick pct chips
    container.querySelectorAll("[data-wd-pct]").forEach((chip) => {
      chip.addEventListener("click", () => {
        applyPct(Number(chip.getAttribute("data-wd-pct")) || 0);
      });
    });

    // Accept new rate
    const acceptBtn = container.querySelector("[data-wd-accept-rate]");
    if (acceptBtn) {
      acceptBtn.addEventListener("click", () => {
        ensureRateLock(true);
        callbacks.onStateChange();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Rate updated",
            message: `New rate locked: 1 ${state.walletCode} = ${fmt(getActiveRate(), "PKR")} PKR for 30s.`,
            variant: "accent",
            duration: 2800,
          });
        }
        render(false, false);
      });
    }

    // Retry offline rates
    const retryBtn = container.querySelector("[data-wd-retry-rates]");
    if (retryBtn && rates) {
      retryBtn.addEventListener("click", () => {
        rates.setOffline(false);
        ensureRateLock(true);
        callbacks.onStateChange();
        render(false, false);
      });
    }

    // Open Add money modal without losing state
    const addBtn = container.querySelector("[data-wd-open-add]");
    if (addBtn) {
      addBtn.addEventListener("click", () => {
        if (callbacks.onOpenAddMoney) callbacks.onOpenAddMoney(state.walletCode);
      });
    }

    // Duplicate ack
    const dupBox = container.querySelector("[data-wd-dup-ack]");
    if (dupBox) {
      dupBox.addEventListener("change", () => {
        duplicateAck = dupBox.checked;
        render(false, false);
      });
    }

    // Back / Continue
    const backBtn = container.querySelector("[data-step2-back]");
    if (backBtn) backBtn.addEventListener("click", () => callbacks.onBack());

    const contBtn = container.querySelector("[data-step2-continue]");
    if (contBtn) {
      contBtn.addEventListener("click", () => {
        if (evaluateValidation(getQuote()).valid) callbacks.onNext();
      });
    }

    if (focusHeading) {
      const h = container.querySelector("[data-step-heading]");
      if (h) h.focus();
    }
  };

  render(true, false);

  // 1-second timer for 30s rate lock countdown
  tickTimer = window.setInterval(() => {
    if (state.walletCode === "PKR" || !state.rateLock) return;
    const secs = Math.max(0, Math.ceil((state.rateLock.expiresAt - Date.now()) / 1000));
    const cdEl = container.querySelector("[data-wd-lock-countdown]");
    if (cdEl) cdEl.textContent = `Rate locked · 0:${String(secs).padStart(2, "0")}`;
    if (secs === 0 && !rateExpired) {
      rateExpired = true;
      pendingNewRate = (rates && rates.getRate(state.walletCode, "PKR")) || getActiveRate();
      if (ui && ui.toast) {
        ui.toast.show({
          title: "Rate lock expired",
          message: "Accept the refreshed mid-market rate to continue.",
          variant: "neutral",
          duration: 3600,
        });
      }
      render(false, false);
    }
  }, 1000);

  if (rates && rates.subscribe) {
    unsubRates = rates.subscribe((ev) => {
      if (ev === "offline-change") render(false, false);
    });
  }
  if (store && store.subscribe) {
    unsubStore = store.subscribe((ev) => {
      if (ev && (ev.reason === "wallets" || ev.reason === "transactions")) {
        render(false, false);
      }
    });
  }

  document.addEventListener("keydown", handleKeydown);

  return {
    destroy() {
      if (tickTimer) window.clearInterval(tickTimer);
      if (unsubRates) unsubRates();
      if (unsubStore) unsubStore();
      document.removeEventListener("keydown", handleKeydown);
    },
  };
}
