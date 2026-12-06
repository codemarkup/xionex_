/* ==========================================================================
   Xionex Withdraw — Step 3: Review, Security Code & 10s Undo Bar
   (/js/withdraw/review.js — ES Module)
   - Echo line: "You're withdrawing PKR 20,000.00 to JazzCash 0300 ••••567 (Saad M.)"
   - Grouped rows with Edit links keeping data
   - Rate lock visible for foreign wallets (expired requires Refresh rate)
   - 6-box security code (demo code in toast, 3-attempt -> 30s lock, 30s resend)
   - Primary button "Withdraw <CUR> <AMT>" + Ctrl+Enter shortcut; no checkbox
   - 10s Undo bar: nothing written until countdown ends; Esc focuses Undo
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

function shortHolderName(full) {
  const parts = String(full || "").trim().split(/\s+/);
  if (parts.length <= 1) return parts[0] || "";
  return `${parts[0]} ${parts[1].charAt(0)}.`;
}

function generateDemoCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function renderReviewStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const pm = window.Xionex && window.Xionex.payoutMethods;
  const rates = window.Xionex && window.Xionex.rates;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !pm) return { destroy() {} };

  if (!state.idempotencyKey) {
    state.idempotencyKey = `wd-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  const acc =
    (state.payoutAccountId && store.getPayoutAccount(state.payoutAccountId)) ||
    state.payoutAccountSnapshot;
  const method = pm.get((acc && acc.methodId) || state.methodId || "jazzcash");

  let activeCode = generateDemoCode();
  let wrongAttempts = 0;
  let lockUntil = 0;
  let resendAvailableAt = Date.now() + 30 * 1000;
  let otpDigits = ["", "", "", "", "", ""];
  let otpError = "";
  let undoActive = false;
  let undoTimer = null;
  let undoBarEl = null;
  let submitted = false;
  let tickTimer = null;

  const showDemoCodeToast = () => {
    if (ui && ui.toast) {
      ui.toast.show({
        title: `Demo code: ${activeCode}`,
        message: "Enter this 6-digit security code to confirm your demo withdrawal.",
        variant: "accent",
        duration: 9000,
      });
    }
  };
  showDemoCodeToast();

  const getActiveRate = () => {
    if (state.walletCode === "PKR") return 1;
    return (state.rateLock && state.rateLock.rate) || (rates && rates.getRate(state.walletCode, "PKR")) || 0;
  };

  const isRateExpired = () =>
    state.walletCode !== "PKR" &&
    Boolean(state.rateLock && Date.now() >= state.rateLock.expiresAt);

  const getQuote = () =>
    store.quoteWithdraw(state.walletCode, Number(state.amount) || 0, method ? method.id : "jazzcash", getActiveRate());

  const clearUndoBar = () => {
    undoActive = false;
    if (undoTimer) {
      window.clearInterval(undoTimer);
      undoTimer = null;
    }
    if (undoBarEl) {
      undoBarEl.remove();
      undoBarEl = null;
    }
    document.removeEventListener("keydown", handleUndoKeydown, true);
  };

  const handleUndoKeydown = (e) => {
    if (!undoActive) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const undoBtn = undoBarEl && undoBarEl.querySelector("[data-wd-undo]");
      if (undoBtn) undoBtn.focus();
    }
  };

  const commitWithdrawal = (q) => {
    if (submitted) return;
    submitted = true;
    // BACKEND HOOK
    if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
      state.idempotencyKey = state.idempotencyKey || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
      const forceFail = new URLSearchParams(window.location.search).get("debug") === "fail";
      const payoutLabel = `${method ? method.name : "Account"} ${acc ? acc.accountMasked : ""}`.trim();
      window.XionexBackend.money.withdraw({
        from: state.walletCode,
        amount: Number(state.amount) || 0,
        method: method && method.type === "bank" ? "bank" : "mobile",
        payoutLabel,
        rate: q.rate,
        key: state.idempotencyKey,
        forceFail,
      }).then((res) => {
        if (!res || !res.ok || !res.transaction) {
          submitted = false;
          if (res && res.code === "network_error") window.XionexBackend.money.getWallets();
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Couldn't submit withdrawal",
              message: (res && res.error) || "Please check your balance and try again.",
              variant: "error",
              duration: 4000,
            });
          }
          render(false);
          return;
        }
        state.completedRef = res.transaction.ref;
        callbacks.onCompleted(res.transaction.ref);
      });
      return;
    }
    const res = store.withdraw({
      walletCode: state.walletCode,
      amount: Number(state.amount) || 0,
      payoutAccountId: state.payoutAccountId,
      payoutAccountSnapshot: acc,
      methodId: method ? method.id : "jazzcash",
      rate: q.rate,
      fees: { exchangeFee: q.exchangeFee, withdrawFee: q.withdrawFee },
      idempotencyKey: state.idempotencyKey,
    });
    if (!res || !res.ok) {
      submitted = false;
      if (ui && ui.toast) {
        ui.toast.show({
          title: "Couldn't submit withdrawal",
          message: (res && res.error) || "Please check your balance and try again.",
          variant: "error",
          duration: 4000,
        });
      }
      render(false);
      return;
    }
    state.completedRef = res.transaction.ref;
    callbacks.onCompleted(res.transaction.ref);
  };

  const startUndoWindow = (q) => {
    if (undoActive || submitted) return;
    undoActive = true;

    const btn = container.querySelector("[data-step3-submit]");
    if (btn) btn.disabled = true;

    const label = `${state.walletCode} ${fmt(q.amount, state.walletCode)}`;
    const dest = `${method ? method.name : "Account"} ${acc ? acc.accountMasked : ""}`;

    undoBarEl = document.createElement("div");
    undoBarEl.className = "undo-bar";
    undoBarEl.setAttribute("role", "status");
    undoBarEl.setAttribute("aria-live", "polite");
    undoBarEl.setAttribute("data-heuristic", "H3");
    undoBarEl.innerHTML = `
      <div class="undo-bar__inner">
        <span class="undo-bar__text num">Withdrawing ${escapeHtml(label)} to ${escapeHtml(dest)}&hellip; (<span data-wd-undo-secs>10</span>s)</span>
        <button type="button" class="btn btn--secondary btn--sm" data-wd-undo>Undo</button>
      </div>
      <div class="undo-bar__track" aria-hidden="true">
        <div class="undo-bar__fill" data-wd-undo-fill></div>
      </div>
    `;
    document.body.appendChild(undoBarEl);
    document.addEventListener("keydown", handleUndoKeydown, true);

    const startTs = Date.now();
    const durationMs = 10000;
    const fillEl = undoBarEl.querySelector("[data-wd-undo-fill]");
    const secsEl = undoBarEl.querySelector("[data-wd-undo-secs]");
    const undoBtn = undoBarEl.querySelector("[data-wd-undo]");

    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        clearUndoBar();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Withdrawal cancelled",
            message: "Withdrawal cancelled. Nothing was withdrawn.",
            variant: "neutral",
            duration: 3600,
          });
        }
        render(false);
      });
    }

    undoTimer = window.setInterval(() => {
      const elapsed = Date.now() - startTs;
      const pct = Math.max(0, 1 - elapsed / durationMs);
      if (fillEl) fillEl.style.transform = `scaleX(${pct.toFixed(4)})`;
      if (secsEl) secsEl.textContent = String(Math.max(0, Math.ceil((durationMs - elapsed) / 1000)));
      if (elapsed >= durationMs) {
        clearUndoBar();
        commitWithdrawal(q);
      }
    }, 100);
  };

  const attemptSubmit = () => {
    if (undoActive || submitted) return;
    if (isRateExpired()) {
      otpError = "Refresh the expired rate before withdrawing.";
      render(false);
      return;
    }
    if (Date.now() < lockUntil) {
      const rem = Math.ceil((lockUntil - Date.now()) / 1000);
      otpError = `Too many incorrect codes. Try again in ${rem}s.`;
      render(false);
      return;
    }
    const entered = otpDigits.join("");
    if (entered.length < 6) {
      otpError = "Enter all 6 digits of your security code.";
      render(false);
      return;
    }
    if (entered !== activeCode) {
      wrongAttempts += 1;
      const left = Math.max(0, 3 - wrongAttempts);
      otpDigits = ["", "", "", "", "", ""];
      if (wrongAttempts >= 3) {
        lockUntil = Date.now() + 30 * 1000;
        wrongAttempts = 0;
        otpError = "Too many wrong codes. Security code locked for 30 seconds.";
      } else {
        otpError = `Incorrect security code. ${left} ${left === 1 ? "attempt" : "attempts"} left.`;
      }
      render(false);
      const firstBox = container.querySelector('[data-otp-idx="0"]');
      if (firstBox) firstBox.focus();
      return;
    }
    otpError = "";
    startUndoWindow(getQuote());
  };

  const handleGlobalKeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !undoActive && !submitted) {
      e.preventDefault();
      attemptSubmit();
    }
  };

  const render = (focusHeading = false) => {
    const q = getQuote();
    const expired = isRateExpired();
    const isForeign = state.walletCode !== "PKR";
    const isLocked = Date.now() < lockUntil;
    const lockSecs = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
    const resendSecs = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));
    const rateSecs =
      isForeign && state.rateLock
        ? Math.max(0, Math.ceil((state.rateLock.expiresAt - Date.now()) / 1000))
        : 0;
    const holderShort = acc ? shortHolderName(acc.holderName) : "";
    const echoAmt = `${state.walletCode} ${fmt(q.amount, state.walletCode)}`;
    const echoMethod = method ? method.name : "Account";
    const echoMask = acc ? acc.accountMasked : "";

    container.innerHTML = `
      <h2 class="wd-step-heading" tabindex="-1" data-step-heading>Review your withdrawal</h2>
      <p class="wd-step-sub">Check every detail before confirming. You'll still have 10 seconds to undo.</p>

      <div class="wd-echo-banner" data-heuristic="H6">
        You're withdrawing <strong class="num">${escapeHtml(echoAmt)}</strong> to
        <strong>${escapeHtml(echoMethod)}</strong>
        <span class="wd-mono">${escapeHtml(echoMask)}</span>${holderShort ? ` (${escapeHtml(holderShort)})` : ""}.
      </div>

      ${
        isForeign
          ? `
            <div class="wd-rate-bar" aria-live="polite" style="margin-bottom:12px;" data-heuristic="H1">
              <span class="wd-rate-bar__left">
                <span>Locked rate: <strong class="num">1 ${escapeHtml(state.walletCode)} = ${fmt(q.rate, "PKR")} PKR</strong></span>
              </span>
              ${
                expired
                  ? `<button type="button" class="btn btn--secondary btn--sm" data-wd-refresh-rate data-heuristic="H5">Refresh rate</button>`
                  : `<span class="num text-muted" data-wd-rev-countdown>Expires in 0:${String(rateSecs).padStart(2, "0")}</span>`
              }
            </div>
          `
          : ""
      }

      <div class="wd-review-group">
        <div class="wd-review-group__head">
          <h3 class="wd-review-group__title">Destination</h3>
          <button type="button" class="btn-link" style="font-size:var(--text-xs);" data-edit-step="1" data-heuristic="H3">Edit</button>
        </div>
        <div class="wd-summary-rows">
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Method</span>
            <span class="wd-summary-row__v">${escapeHtml(echoMethod)}</span>
          </div>
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Account</span>
            <span class="wd-summary-row__v wd-mono">${escapeHtml(echoMask)}</span>
          </div>
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Account holder</span>
            <span class="wd-summary-row__v">${escapeHtml(acc ? acc.holderName : "")}</span>
          </div>
        </div>
      </div>

      <div class="wd-review-group">
        <div class="wd-review-group__head">
          <h3 class="wd-review-group__title">Amount and fees</h3>
          <button type="button" class="btn-link" style="font-size:var(--text-xs);" data-edit-step="2" data-heuristic="H3">Edit</button>
        </div>
        <div class="wd-summary-rows">
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Withdraw amount</span>
            <span class="wd-summary-row__v">${escapeHtml(state.walletCode)} ${fmt(q.amount, state.walletCode)}</span>
          </div>
          ${
            q.exchangeFee > 0
              ? `
                <div class="wd-summary-row">
                  <span class="wd-summary-row__k">Exchange fee (0.25%)</span>
                  <span class="wd-summary-row__v">${escapeHtml(state.walletCode)} ${fmt(q.exchangeFee, state.walletCode)}</span>
                </div>
              `
              : ""
          }
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Withdrawal fee</span>
            <span class="wd-summary-row__v">PKR ${fmt(q.withdrawFee, "PKR")}</span>
          </div>
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Total from your wallet</span>
            <span class="wd-summary-row__v">${escapeHtml(state.walletCode)} ${fmt(q.totalDebit, state.walletCode)}</span>
          </div>
          <div class="wd-summary-row wd-summary-row--strong">
            <span class="wd-summary-row__k">You get in PKR</span>
            <span class="wd-summary-row__v">PKR ${fmt(q.youGet, "PKR")}</span>
          </div>
          <div class="wd-summary-row">
            <span class="wd-summary-row__k">Arrives</span>
            <span class="wd-summary-row__v">${escapeHtml(q.speedText)}</span>
          </div>
        </div>
      </div>

      <div class="wd-review-group" data-heuristic="H5">
        <div class="wd-review-group__head">
          <h3 class="wd-review-group__title">Security code</h3>
          <button
            type="button"
            class="btn-link"
            style="font-size:var(--text-xs);"
            data-wd-resend-code
            ${resendSecs > 0 ? "disabled" : ""}
          >
            ${resendSecs > 0 ? `Resend in ${resendSecs}s` : "Resend code"}
          </button>
        </div>
        <p class="wd-field-hint" style="margin:0 0 10px;">
          Enter the 6-digit demo code shown in the notification banner.
        </p>
        <div class="otp-boxes" role="group" aria-label="6-digit security code" data-heuristic="H4">
          ${otpDigits
            .map(
              (d, i) => `
              <input
                type="text"
                inputmode="numeric"
                maxlength="1"
                class="otp-box"
                value="${escapeHtml(d)}"
                aria-label="Digit ${i + 1} of 6"
                data-otp-idx="${i}"
                ${isLocked || undoActive ? "disabled" : ""}
              >
            `
            )
            .join("")}
        </div>
        ${
          otpError
            ? `<p class="wd-field-err" role="alert" data-heuristic="H9" style="margin-top:8px;"><span>${escapeHtml(otpError)}</span></p>`
            : isLocked
            ? `<p class="wd-field-err" role="alert" style="margin-top:8px;"><span>Locked for ${lockSecs}s after 3 incorrect attempts.</span></p>`
            : ""
        }
      </div>

      <div class="wd-step-footer">
        <button type="button" class="btn btn--ghost" data-step3-back ${undoActive ? "disabled" : ""} data-heuristic="H3">Back</button>
        <button
          type="button"
          class="btn btn--primary"
          data-step3-submit
          ${expired || isLocked || undoActive || submitted ? "disabled" : ""}
          data-heuristic="H5"
        >
          Withdraw ${escapeHtml(echoAmt)}
        </button>
      </div>
    `;

    // Edit links
    container.querySelectorAll("[data-edit-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (undoActive) return;
        const step = Number(btn.getAttribute("data-edit-step")) || 1;
        callbacks.onJumpToStep(step);
      });
    });

    // Refresh expired rate
    const refreshBtn = container.querySelector("[data-wd-refresh-rate]");
    if (refreshBtn && rates) {
      refreshBtn.addEventListener("click", () => {
        const nextRate = rates.getRate(state.walletCode, "PKR") || 0;
        state.rateLock = {
          from: state.walletCode,
          to: "PKR",
          rate: nextRate,
          lockedAt: Date.now(),
          expiresAt: Date.now() + 30 * 1000,
        };
        otpError = "";
        callbacks.onStateChange();
        render(false);
      });
    }

    // OTP boxes behavior
    const boxes = Array.from(container.querySelectorAll("[data-otp-idx]"));
    boxes.forEach((box, idx) => {
      box.addEventListener("input", () => {
        const digit = box.value.replace(/\D/g, "").slice(-1);
        box.value = digit;
        otpDigits[idx] = digit;
        otpError = "";
        if (digit && idx < boxes.length - 1) {
          boxes[idx + 1].focus();
        }
      });
      box.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !box.value && idx > 0) {
          boxes[idx - 1].focus();
        } else if (e.key === "ArrowLeft" && idx > 0) {
          boxes[idx - 1].focus();
        } else if (e.key === "ArrowRight" && idx < boxes.length - 1) {
          boxes[idx + 1].focus();
        }
      });
      box.addEventListener("paste", (e) => {
        const raw = (e.clipboardData || window.clipboardData).getData("text");
        const clean = String(raw || "").replace(/\D/g, "").slice(0, 6);
        if (!clean) return;
        e.preventDefault();
        for (let i = 0; i < 6; i += 1) {
          otpDigits[i] = clean[i] || "";
          if (boxes[i]) boxes[i].value = otpDigits[i];
        }
        const focusIdx = Math.min(clean.length, 5);
        if (boxes[focusIdx]) boxes[focusIdx].focus();
      });
    });

    // Resend code
    const resendBtn = container.querySelector("[data-wd-resend-code]");
    if (resendBtn) {
      resendBtn.addEventListener("click", () => {
        if (Date.now() < resendAvailableAt) return;
        activeCode = generateDemoCode();
        resendAvailableAt = Date.now() + 30 * 1000;
        otpDigits = ["", "", "", "", "", ""];
        otpError = "";
        showDemoCodeToast();
        render(false);
      });
    }

    // Back / Submit
    const backBtn = container.querySelector("[data-step3-back]");
    if (backBtn) backBtn.addEventListener("click", () => callbacks.onBack());

    const submitBtn = container.querySelector("[data-step3-submit]");
    if (submitBtn) submitBtn.addEventListener("click", attemptSubmit);

    if (focusHeading) {
      const h = container.querySelector("[data-step-heading]");
      if (h) h.focus();
    }
  };

  render(true);

  tickTimer = window.setInterval(() => {
    const resendBtn = container.querySelector("[data-wd-resend-code]");
    const resendSecs = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));
    if (resendBtn) {
      if (resendSecs > 0) {
        resendBtn.disabled = true;
        resendBtn.textContent = `Resend in ${resendSecs}s`;
      } else {
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend code";
      }
    }
    if (state.walletCode !== "PKR" && state.rateLock) {
      const secs = Math.max(0, Math.ceil((state.rateLock.expiresAt - Date.now()) / 1000));
      const cdEl = container.querySelector("[data-wd-rev-countdown]");
      if (cdEl) cdEl.textContent = `Expires in 0:${String(secs).padStart(2, "0")}`;
      if (secs === 0 && cdEl) render(false);
    }
    if (lockUntil > 0 && Date.now() >= lockUntil) {
      lockUntil = 0;
      otpError = "";
      render(false);
    }
  }, 1000);

  document.addEventListener("keydown", handleGlobalKeydown);

  return {
    destroy() {
      clearUndoBar();
      if (tickTimer) window.clearInterval(tickTimer);
      document.removeEventListener("keydown", handleGlobalKeydown);
    },
  };
}
