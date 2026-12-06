/* ==========================================================================
   Xionex Exchange — Review Card & 10s Undo Window (/js/exchange/review.js)
   - Replaces converter content in-place (250ms slide+fade, focus to heading)
   - Echo line, grouped review sections with Edit links, both balances after
   - Live rate-lock countdown; expiry blocks submit, refresh detects rate delta
     and requires explicit "Accept new rate" when rate changed
   - One-line hint: "Money stays in your own wallets." (no checkbox, no OTP)
   - Shared 10s Undo bar (.undo-bar): Esc focuses Undo, never submits; nothing
     written to store until timer finishes; idempotency key blocks double submit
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

function formatTimer(secs) {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function renderExchangeReview(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  if (!state.idempotencyKey) {
    state.idempotencyKey = `ex-idem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  let isFirstRender = true;
  let submitting = false;
  let undoActive = false;
  let undoBarEl = null;
  let undoTimer = null;
  let tick = null;
  let errorMsg = "";
  let rateChangePrompt = null; // { oldRate, newRate, newLock }
  let liveAnnouncement = "";

  const parseRaw = (v) => {
    const n = Number.parseFloat(String(v || "").replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
  };

  const getQuote = (overrideRate) => {
    const raw = state.side === "get" ? parseRaw(state.getInput) : parseRaw(state.payInput);
    const rate =
      Number.isFinite(Number(overrideRate)) && Number(overrideRate) > 0
        ? Number(overrideRate)
        : state.rateLock
        ? state.rateLock.rate
        : null;
    const q = store ? store.quoteExchange(state.fromCode, state.toCode, raw, state.side, rate) : null;
    if (q) state.quote = q;
    return q;
  };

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

  const handleUndoKeydown = (event) => {
    if (!undoActive) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      const undoBtn = undoBarEl && undoBarEl.querySelector("[data-undo-exchange]");
      if (undoBtn) undoBtn.focus();
    }
  };

  const commitExchange = () => {
    if (submitting || !store) return;
    const lock = state.rateLock;
    const q = getQuote(lock ? lock.rate : undefined);
    if (!q) return;

    submitting = true;
    const fromW = store.getWallet(state.fromCode);
    const toW = store.getWallet(state.toCode);
    state.preExchangeBalances = {
      fromCode: state.fromCode,
      fromBalance: fromW ? Number(fromW.balance) || 0 : 0,
      toCode: state.toCode,
      toBalance: toW ? Number(toW.balance) || 0 : 0,
    };

    // BACKEND HOOK: route Exchange commit through Supabase exchange RPC when enabled
    if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
      const forceFail = new URLSearchParams(window.location.search).getAll("debug").includes("fail");
      window.XionexBackend.money
        .exchange({
          from: state.fromCode,
          to: state.toCode,
          pay: q.youPay,
          rate: lock ? lock.rate : q.midRate,
          key: state.idempotencyKey,
          forceFail,
        })
        .then(async (res) => {
          if (!res.ok) {
            submitting = false;
            if (res.code === "not_authenticated") {
              if (store) store.setAuthNotice("Please sign in to continue");
              window.location.replace("./login.html");
              return;
            }
            if (res.code === "network_error") {
              await window.XionexBackend.money.getWallets();
              errorMsg = "Couldn't exchange right now. Your wallet balance was not debited — try again.";
            } else if (res.code === "insufficient_balance") {
              const balStr = `${state.fromCode} ${fmt(fromW ? fromW.balance : 0, state.fromCode)}`;
              errorMsg = `You have ${balStr}. Enter ${balStr} or less, or Add money.`;
            } else {
              errorMsg = res.error || "Exchange failed.";
            }
            render();
            return;
          }
          const tx = res.transaction || {
            ref: (res.data && res.data.reference) || "XN-000001",
            type: "Exchange",
            status: forceFail ? "Failed" : "Completed",
            currency: state.fromCode,
            targetCurrency: state.toCode,
            amount: -q.youPay,
            receiveAmount: q.youGet,
            fee: q.fee,
            rate: lock ? lock.rate : q.midRate,
            createdAt: new Date().toISOString(),
          };
          state.completedRef = tx.ref;
          callbacks.onSubmitted(tx);
        });
      return;
    }

    const res = store.exchange({
      fromCode: state.fromCode,
      toCode: state.toCode,
      amount: state.side === "get" ? q.youGet : q.youPay,
      side: state.side,
      rate: lock ? lock.rate : q.midRate,
      idempotencyKey: state.idempotencyKey,
    });

    if (!res.ok) {
      submitting = false;
      errorMsg = res.error || "Exchange failed.";
      render();
      return;
    }

    state.completedRef = res.transaction.ref;
    callbacks.onSubmitted(res.transaction);
  };

  const startUndoWindow = (q) => {
    if (undoActive || submitting || !store) return;
    undoActive = true;

    const confirmBtn = container.querySelector("[data-ex-rev-confirm]");
    if (confirmBtn) confirmBtn.disabled = true;

    const payLabel = `${state.fromCode} ${fmt(q.youPay, state.fromCode)}`;

    undoBarEl = document.createElement("div");
    undoBarEl.className = "undo-bar";
    undoBarEl.setAttribute("role", "status");
    undoBarEl.setAttribute("aria-live", "polite");
    undoBarEl.setAttribute("data-heuristic", "H3");
    undoBarEl.innerHTML = `
      <div class="undo-bar__inner">
        <span class="undo-bar__text num">Exchanging ${escapeHtml(payLabel)} to ${escapeHtml(state.toCode)}&hellip;</span>
        <button type="button" class="btn btn--secondary btn--sm" data-undo-exchange>Undo</button>
      </div>
      <div class="undo-bar__track" aria-hidden="true">
        <div class="undo-bar__fill" data-undo-fill></div>
      </div>
    `;

    document.body.appendChild(undoBarEl);
    document.addEventListener("keydown", handleUndoKeydown, true);

    const undoBtn = undoBarEl.querySelector("[data-undo-exchange]");
    const fillEl = undoBarEl.querySelector("[data-undo-fill]");

    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        clearUndoBar();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Exchange cancelled. Nothing changed.",
            message: "Your exchange details are still intact.",
            variant: "neutral",
            duration: 3600,
          });
        }
        render();
      });
    }

    const totalMs = 10000;
    const startedAt = Date.now();

    undoTimer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const ratio = Math.max(0, 1 - elapsed / totalMs);
      if (fillEl) fillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;

      if (elapsed >= totalMs) {
        clearUndoBar();
        commitExchange();
      }
    }, 60);
  };

  const render = () => {
    const lock = state.rateLock || (store && store.lockRate(state.fromCode, state.toCode, 30000));
    state.rateLock = lock;
    const activeRate = rateChangePrompt ? rateChangePrompt.newRate : lock ? lock.rate : undefined;
    const q = getQuote(activeRate);
    const secs = lock ? Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000)) : 0;
    const expired = secs <= 0 && !rateChangePrompt;
    const needsAccept = Boolean(rateChangePrompt);
    const payLabel = `${state.fromCode} ${fmt(q ? q.youPay : 0, state.fromCode)}`;
    const getLabel = `${state.toCode} ${fmt(q ? q.youGet : 0, state.toCode)}`;
    const enterCls = isFirstRender ? " send-step-enter" : "";
    isFirstRender = false;

    const blocked = expired || needsAccept || submitting || undoActive;

    container.innerHTML = `
      <section class="ex-card${enterCls}" aria-label="Review exchange">
        <div class="sr-only" aria-live="polite" data-ex-rev-live>${escapeHtml(liveAnnouncement)}</div>
        <h2 class="send-step-heading" tabindex="-1">Review exchange</h2>
        <p class="review-echo" data-heuristic="H6">
          You're exchanging <strong class="num">${escapeHtml(payLabel)}</strong> for <strong class="num">${escapeHtml(getLabel)}</strong>
        </p>

        ${
          needsAccept
            ? `
              <div class="alert-banner" role="alert" data-heuristic="H9">
                <div class="alert-banner__body">
                  <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                    <path d="M12 8v4"></path>
                    <path d="M12 16h.01"></path>
                  </svg>
                  <span class="num">
                    Rate changed from 1 ${escapeHtml(state.fromCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(rateChangePrompt.oldRate) : rateChangePrompt.oldRate} ${escapeHtml(state.toCode)}
                    to <strong>1 ${escapeHtml(state.fromCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(rateChangePrompt.newRate) : rateChangePrompt.newRate} ${escapeHtml(state.toCode)}</strong>.
                  </span>
                </div>
                <button type="button" class="btn btn--primary btn--sm" data-ex-accept-rate data-heuristic="H3">Accept new rate</button>
              </div>
            `
            : expired
            ? `
              <div class="alert-banner" role="alert" data-heuristic="H9">
                <div class="alert-banner__body">
                  <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                    <path d="M12 8v4"></path>
                    <path d="M12 16h.01"></path>
                  </svg>
                  <span>The rate expired.</span>
                </div>
                <button type="button" class="btn btn--secondary btn--sm" data-ex-rev-refresh data-heuristic="H3">Refresh rate</button>
              </div>
            `
            : `
              <div class="rate-bridge" data-heuristic="H1">
                <span class="num">1 ${escapeHtml(state.fromCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(lock.rate) : lock.rate} ${escapeHtml(state.toCode)}</span>
                <span class="num" data-ex-rev-timer>Rate locked for ${formatTimer(secs)}</span>
              </div>
            `
        }

        <div class="review-group">
          <div class="review-group__head">
            <h3 class="review-group__title">Amount and fee</h3>
            <button type="button" class="btn-quiet" data-ex-edit="amount" data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">You pay</span>
              <span class="send-summary__val num">${escapeHtml(payLabel)}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Fee (0.25%, min 0.50)</span>
              <span class="send-summary__val num">${escapeHtml(state.fromCode)} ${escapeHtml(fmt(q ? q.fee : 0, state.fromCode))}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Total from your wallet</span>
              <span class="send-summary__total-val num">${escapeHtml(state.fromCode)} ${escapeHtml(fmt(q ? q.total : 0, state.fromCode))}</span>
            </div>
          </div>
        </div>

        <div class="review-group">
          <div class="review-group__head">
            <h3 class="review-group__title">Rate and payout</h3>
            <button type="button" class="btn-quiet" data-ex-edit="rate" data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">Exchange rate</span>
              <span class="send-summary__val num">1 ${escapeHtml(state.fromCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(activeRate || (q ? q.midRate : 1)) : Number(activeRate || (q ? q.midRate : 1))} ${escapeHtml(state.toCode)}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">You get</span>
              <span class="send-summary__val num" style="color:var(--color-accent); font-weight:600;">${escapeHtml(getLabel)}</span>
            </div>
          </div>
        </div>

        <div class="review-group">
          <div class="review-group__head">
            <h3 class="review-group__title">Balance after</h3>
            <button type="button" class="btn-quiet" data-ex-edit="wallets" data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">${escapeHtml(state.fromCode)} wallet</span>
              <span class="send-summary__val num text-muted">${escapeHtml(state.fromCode)} ${escapeHtml(fmt(q ? q.balanceAfterFrom : 0, state.fromCode))}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">${escapeHtml(state.toCode)} wallet</span>
              <span class="send-summary__val num text-muted">${escapeHtml(state.toCode)} ${escapeHtml(fmt(q ? q.balanceAfterTo : 0, state.toCode))}</span>
            </div>
          </div>
        </div>

        <p class="text-muted" style="font-size:var(--type-caption);" data-heuristic="H10">
          Money stays in your own wallets.
        </p>

        <p class="field__feedback field__feedback--error" role="alert" ${errorMsg ? "" : "hidden"}>${escapeHtml(errorMsg)}</p>

        <div class="send-actions">
          <button type="button" class="btn btn--ghost" data-ex-rev-back data-heuristic="H3" ${undoActive ? "disabled" : ""}>Back</button>
          <button type="button" class="btn btn--primary" data-ex-rev-confirm data-heuristic="H5" ${blocked ? "disabled" : ""}>
            Exchange ${escapeHtml(payLabel)} to ${escapeHtml(state.toCode)}
          </button>
        </div>
      </section>
    `;

    container.querySelectorAll("[data-ex-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (undoActive) return;
        callbacks.onBack();
      });
    });

    const backBtn = container.querySelector("[data-ex-rev-back]");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        if (undoActive) return;
        callbacks.onBack();
      });
    }

    const refBtn = container.querySelector("[data-ex-rev-refresh]");
    if (refBtn && store) {
      refBtn.addEventListener("click", () => {
        const oldRate = lock ? Number(lock.rate) : 0;
        const freshLock = store.lockRate(state.fromCode, state.toCode, 30000);
        const newRate = freshLock ? Number(freshLock.rate) : oldRate;
        const fR = (v) => (window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(v) : String(v));
        if (oldRate > 0 && Math.abs(newRate - oldRate) > 1e-6) {
          rateChangePrompt = { oldRate, newRate, newLock: freshLock };
          liveAnnouncement = `Rate updated from ${fR(oldRate)} to ${fR(newRate)}. Accept the new rate to continue.`;
        } else {
          state.rateLock = freshLock;
          rateChangePrompt = null;
          liveAnnouncement = `Rate refreshed at ${fR(newRate)}.`;
          callbacks.onStateChange();
        }
        render();
      });
    }

    const acceptBtn = container.querySelector("[data-ex-accept-rate]");
    if (acceptBtn) {
      acceptBtn.addEventListener("click", () => {
        if (rateChangePrompt && rateChangePrompt.newLock) {
          state.rateLock = rateChangePrompt.newLock;
        }
        const fR = (v) => (window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(v) : String(v));
        liveAnnouncement = `Accepted new rate of ${fR(state.rateLock.rate)}.`;
        rateChangePrompt = null;
        callbacks.onStateChange();
        render();
      });
    }

    const confirmBtn = container.querySelector("[data-ex-rev-confirm]");
    if (confirmBtn && store) {
      confirmBtn.addEventListener("click", () => {
        if (blocked) return;
        const quoteNow = getQuote(state.rateLock ? state.rateLock.rate : undefined);
        if (!quoteNow) return;
        startUndoWindow(quoteNow);
      });
    }
  };

  render();

  tick = window.setInterval(() => {
    if (rateChangePrompt || undoActive) return;
    const lock = state.rateLock;
    if (!lock) return;
    const secs = Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000));
    const el = container.querySelector("[data-ex-rev-timer]");
    if (el && secs > 0) el.textContent = `Rate locked for ${formatTimer(secs)}`;
    else if (secs <= 0 && el) {
      liveAnnouncement = "The rate expired. Refresh rate to continue.";
      render();
    }
  }, 1000);

  return {
    destroy() {
      clearUndoBar();
      if (tick) window.clearInterval(tick);
    },
  };
}
