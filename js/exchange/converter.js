/* ==========================================================================
   Xionex Exchange — Converter Card (/js/exchange/converter.js — ES Module)
   - "You pay" (Sora 700, right-aligned, funded wallet picker)
   - Round swap button (180deg rotate 250ms; auto-swap prevents same-currency)
   - "You get" (EDITABLE Sora 700, all 7 currencies from config/currencies.js,
     reverse quote side="get" with caption "Calculated from what you want to receive")
   - Live rate line + 30s SVG lock ring + auto-refresh toast & aria-live
   - Quick chips (25%, 50%, Max subtracting 0.25%/min 0.50 fee), popular pair chips,
     Reset link, pre-typing limits line
   - Pristine-field validation, Add money inline recovery, duplicate 5-min warning,
     offline/stale block, rate-changed block, disabled Continue with visible reason
   - Keyboard: "/" focus pay, "S" swap, "M" Max, Enter review (no Alt)
   ========================================================================== */

const POPULAR_PAIRS = [
  { from: "USD", to: "PKR" },
  { from: "AED", to: "PKR" },
  { from: "GBP", to: "PKR" },
  { from: "PKR", to: "USD" },
];

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getCurrencyMeta(code) {
  return window.Xionex && window.Xionex.currencies
    ? window.Xionex.currencies.get(code)
    : { code, decimals: 2, flag: "" };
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

export function sanitiseExchangeInput(raw, maxDecimals = 2) {
  let clean = String(raw || "").replace(/,/g, "").replace(/[^0-9.]/g, "");
  const dot = clean.indexOf(".");
  if (dot !== -1) {
    const intPart = clean.slice(0, dot);
    const decPart = clean.slice(dot + 1).replace(/\./g, "").slice(0, maxDecimals);
    const strippedInt = intPart.replace(/^0+(?=\d)/, "") || "0";
    clean = maxDecimals > 0 ? `${strippedInt}.${decPart}` : strippedInt;
  } else {
    clean = clean.replace(/^0+(?=\d)/, "");
  }
  return clean;
}

/**
 * Computes maximum payable amount so (youPay + max(0.50, youPay * 0.0025)) <= balance.
 */
export function computeMaxPayable(balance, decimals = 2) {
  const bal = Math.max(0, Number(balance) || 0);
  if (bal <= 0.5) return 0;
  const factor = Math.pow(10, decimals);
  const floorTo = (n) => Math.max(0, Math.floor(n * factor) / factor);
  const candPct = floorTo(bal / 1.0025);
  const candMin = floorTo(bal - 0.5);
  const candidate = Math.min(candPct, candMin);
  const fee = Math.max(0.5, Number((candidate * 0.0025).toFixed(2)));
  if (candidate + fee > bal) return floorTo(Math.max(0, bal - fee));
  return candidate;
}

function findRecentDuplicateExchange(store, fromCode, toCode, youPay) {
  if (!store || !youPay || youPay <= 0) return null;
  const fiveMinAgo = Date.now() - 5 * 60 * 1000;
  const txs = store.getTransactions({ type: "Exchange" });
  const match = txs.find((tx) => {
    if (tx.status === "Failed") return false;
    const ts = new Date(tx.createdAt).getTime();
    if (ts < fiveMinAgo) return false;
    return (
      tx.currency === fromCode &&
      tx.targetCurrency === toCode &&
      Math.abs(Math.abs(Number(tx.amount)) - youPay) < 0.01
    );
  });
  if (!match) return null;
  const minsAgo = Math.max(1, Math.round((Date.now() - new Date(match.createdAt).getTime()) / 60000));
  return { tx: match, minsAgo };
}

export function renderConverterCard(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const rates = window.Xionex && window.Xionex.rates;
  const ui = window.Xionex && window.Xionex.ui;

  let openMenu = null; // "from" | "to" | null
  let touched = Boolean(state.payInput || state.getInput);
  let submitAttempted = false;
  let swapRotated = false;
  let duplicateAcknowledged = false;
  let pendingRateChange = null; // { fromRate, toRate }
  let lockInterval = null;
  let unsubStore = null;
  let unsubRates = null;

  const isOffline = () => Boolean((rates && rates.isOffline()) || !navigator.onLine);

  const ensureRateLock = (force) => {
    if (!store) return null;
    const cur = state.rateLock;
    const samePair = cur && cur.from === state.fromCode && cur.to === state.toCode;
    if (force || !samePair || !cur) {
      state.rateLock = store.lockRate(state.fromCode, state.toCode, 30000);
    }
    return state.rateLock;
  };

  ensureRateLock(false);

  const parseRaw = (v) => {
    const n = Number.parseFloat(String(v || "").replace(/,/g, ""));
    return Number.isFinite(n) ? n : 0;
  };

  const getCurrentQuote = () => {
    if (!store) return { midRate: 1, fee: 0, youPay: 0, youGet: 0, total: 0 };
    const lock = ensureRateLock(false);
    const rawAmt = state.side === "get" ? parseRaw(state.getInput) : parseRaw(state.payInput);
    const q = store.quoteExchange(
      state.fromCode,
      state.toCode,
      rawAmt,
      state.side,
      lock ? lock.rate : null
    );
    state.quote = q;
    return q;
  };

  const evaluate = () => {
    const q = getCurrentQuote();
    const fromW = store ? store.getWallet(state.fromCode) : null;
    const bal = fromW ? Number(fromW.balance) || 0 : 0;
    const offline = isOffline();
    const limits = store ? store.getLimits() : { maxPerTransferPkr: 500000, dailyPkr: 1000000 };
    const remainingDaily = store ? store.getRemainingDailyLimit() : 1000000;
    const hasVal = q.youPay > 0 || (state.side === "get" && parseRaw(state.getInput) > 0);

    let fieldError = "";
    let errorKind = "";
    if (!hasVal) {
      fieldError = "Minimum is 1.00. Enter 1.00 or more.";
      errorKind = "empty";
    } else if (q.youPay < 1) {
      fieldError = "Minimum is 1.00. Enter 1.00 or more.";
      errorKind = "min";
    } else if (q.total > bal) {
      const balStr = fmt(bal, state.fromCode);
      fieldError = `You have ${state.fromCode} ${balStr}. Enter ${state.fromCode} ${balStr} or less, or `;
      errorKind = "balance";
    } else if (store) {
      const pkrEq = store.toPkrEquivalent(q.youPay, state.fromCode);
      if (pkrEq > limits.maxPerTransferPkr) {
        fieldError = `Per-exchange limit is PKR ${fmt(limits.maxPerTransferPkr, "PKR")}. Lower the amount to continue.`;
        errorKind = "max";
      } else if (pkrEq > remainingDaily) {
        fieldError = `Daily limit is PKR ${fmt(limits.dailyPkr, "PKR")} (PKR ${fmt(remainingDaily, "PKR")} left today).`;
        errorKind = "daily";
      }
    }

    const dup = hasVal && !fieldError ? findRecentDuplicateExchange(store, state.fromCode, state.toCode, q.youPay) : null;
    const dupBlocked = Boolean(dup && !duplicateAcknowledged);
    const rateBlocked = Boolean(pendingRateChange);

    let blockReason = "";
    if (offline) blockReason = "Live rates are offline. Retry to refresh before continuing.";
    else if (rateBlocked) blockReason = "Accept the updated exchange rate to continue.";
    else if (!hasVal) blockReason = "Enter an amount to continue.";
    else if (fieldError) blockReason = errorKind === "balance" ? "Amount exceeds your wallet balance." : "Fix the amount above to continue.";
    else if (dupBlocked) blockReason = "Confirm the duplicate exchange warning to continue.";

    return {
      q,
      bal,
      offline,
      limits,
      remainingDaily,
      hasVal,
      fieldError,
      errorKind,
      dup,
      dupBlocked,
      rateBlocked,
      canContinue: !blockReason,
      blockReason,
    };
  };

  const syncDynamic = () => {
    const ev = evaluate();
    const payInput = container.querySelector("[data-ex-pay-input]");
    const getInput = container.querySelector("[data-ex-get-input]");

    if (state.side === "pay" && getInput && document.activeElement !== getInput) {
      const nextGet = ev.q.youGet > 0 ? fmt(ev.q.youGet, state.toCode) : "";
      if (getInput.value !== nextGet) getInput.value = nextGet;
      state.getInput = ev.q.youGet > 0 ? String(ev.q.youGet) : "";
    } else if (state.side === "get" && payInput && document.activeElement !== payInput) {
      const nextPay = ev.q.youPay > 0 ? fmt(ev.q.youPay, state.fromCode) : "";
      if (payInput.value !== nextPay) payInput.value = nextPay;
      state.payInput = ev.q.youPay > 0 ? String(ev.q.youPay) : "";
    }

    const revCaption = container.querySelector("[data-ex-reverse-caption]");
    if (revCaption) revCaption.hidden = !(state.side === "get" && ev.hasVal);

    const showErr = Boolean(ev.fieldError && (submitAttempted || (touched && ev.errorKind !== "empty")));
    const payBox = container.querySelector("[data-ex-pay-box]");
    const errEl = container.querySelector("[data-ex-error]");
    if (payBox) payBox.classList.toggle("is-error", showErr);
    if (payInput) {
      if (showErr) payInput.setAttribute("aria-invalid", "true");
      else payInput.removeAttribute("aria-invalid");
    }
    if (errEl) {
      if (!showErr) {
        errEl.hidden = true;
        errEl.innerHTML = "";
      } else {
        errEl.hidden = false;
        const addLink =
          ev.errorKind === "balance"
            ? `<button type="button" style="color:var(--color-accent); text-decoration:underline; font-weight:600;" data-ex-inline-add>Add money</button>.`
            : "";
        errEl.innerHTML = `
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M12 8v4"></path>
            <path d="M12 16h.01"></path>
          </svg>
          <span>${escapeHtml(ev.fieldError)}${addLink}</span>
        `;
        const addBtn = errEl.querySelector("[data-ex-inline-add]");
        if (addBtn && callbacks.onOpenAddMoney) {
          addBtn.addEventListener("click", () => callbacks.onOpenAddMoney(state.fromCode));
        }
      }
    }

    const offEl = container.querySelector("[data-ex-offline]");
    if (offEl) offEl.hidden = !ev.offline;

    const rateBanner = container.querySelector("[data-ex-rate-change]");
    if (rateBanner) {
      rateBanner.hidden = !pendingRateChange;
      if (pendingRateChange) {
        const txt = rateBanner.querySelector("[data-ex-rate-change-text]");
        if (txt) {
          const fRate = (v) => (rates && rates.formatRate ? rates.formatRate(v) : String(v));
          txt.textContent = `The rate changed from ${fRate(pendingRateChange.fromRate)} to ${fRate(pendingRateChange.toRate)}.`;
        }
      }
    }

    const dupEl = container.querySelector("[data-ex-dup]");
    if (dupEl) {
      dupEl.hidden = !ev.dupBlocked;
      if (ev.dupBlocked && ev.dup) {
        const txt = dupEl.querySelector("[data-ex-dup-text]");
        if (txt) {
          txt.textContent = `You exchanged the same ${state.fromCode} amount to ${state.toCode} ${ev.dup.minsAgo} ${ev.dup.minsAgo === 1 ? "minute" : "minutes"} ago. Continue only if this is intentional.`;
        }
      }
    }

    const contBtn = container.querySelector("[data-ex-review-btn]");
    const reasonEl = container.querySelector("[data-ex-continue-reason]");
    if (contBtn) contBtn.disabled = !ev.canContinue;
    if (reasonEl) {
      reasonEl.hidden = ev.canContinue;
      reasonEl.textContent = ev.blockReason;
    }
  };

  const updateLockRing = () => {
    const lock = state.rateLock;
    if (!lock) return;
    const totalSecs = 30;
    const secsLeft = Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000));
    const timerEl = container.querySelector("[data-ex-lock-timer]");
    const arcEl = container.querySelector("[data-ex-lock-arc]");
    const rateEl = container.querySelector("[data-ex-rate-text]");

    if (timerEl) timerEl.textContent = `Rate locked for ${formatTimer(secsLeft)}`;
    if (arcEl) {
      const C = 2 * Math.PI * 7;
      arcEl.style.strokeDasharray = C.toFixed(2);
      arcEl.style.strokeDashoffset = (C * (1 - secsLeft / totalSecs)).toFixed(2);
    }

    if (secsLeft <= 0 && !isOffline() && store) {
      const oldRate = Number(lock.rate);
      const nextLock = store.lockRate(state.fromCode, state.toCode, 30000);
      state.rateLock = nextLock;
      const newRate = Number(nextLock.rate);

      const fRate = (v) => (rates && rates.formatRate ? rates.formatRate(v) : String(v));
      const changed = Math.abs(newRate - oldRate) > 1e-6;
      if (rateEl) rateEl.textContent = `1 ${state.fromCode} = ${fRate(newRate)} ${state.toCode}`;
      const announceEl = container.querySelector("[data-ex-rate-announce]");
      if (changed && announceEl) announceEl.textContent = `Rate updated to ${fRate(newRate)}`;

      if (changed && ui && ui.toast) {
        ui.toast.show({
          title: `Rate updated to ${fRate(newRate)}`,
          message: `1 ${state.fromCode} = ${fRate(newRate)} ${state.toCode} locked for 30 seconds.`,
          variant: "neutral",
          duration: 3000,
        });
      }

      if (changed && (parseRaw(state.payInput) > 0 || parseRaw(state.getInput) > 0)) {
        pendingRateChange = { fromRate: oldRate, toRate: newRate };
      }
      syncDynamic();
      callbacks.onStateChange();
      if (callbacks.onRateRefresh) callbacks.onRateRefresh();
    }
  };

  const doSwap = () => {
    swapRotated = !swapRotated;
    const prevFrom = state.fromCode;
    state.fromCode = state.toCode;
    state.toCode = prevFrom;
    state.side = "pay";
    pendingRateChange = null;
    duplicateAcknowledged = false;
    ensureRateLock(true);
    getCurrentQuote();
    render();
    callbacks.onPairChange();
  };

  const fillFraction = (ratio) => {
    const fromW = store ? store.getWallet(state.fromCode) : null;
    const bal = fromW ? Number(fromW.balance) || 0 : 0;
    const meta = getCurrencyMeta(state.fromCode);
    const maxPay = computeMaxPayable(bal, meta.decimals);
    const nextVal = ratio === 1 ? maxPay : Math.floor(maxPay * ratio * 100) / 100;
    state.side = "pay";
    state.payInput = nextVal > 0 ? String(nextVal) : "";
    touched = true;
    duplicateAcknowledged = false;
    const payInput = container.querySelector("[data-ex-pay-input]");
    if (payInput) payInput.value = nextVal > 0 ? fmt(nextVal, state.fromCode) : "";
    syncDynamic();
    callbacks.onStateChange();
  };

  const render = () => {
    const wallets = store ? store.getWallets() : [];
    const fromW = store ? store.getWallet(state.fromCode) : { currency: state.fromCode, balance: 0 };
    const toW = store ? store.getWallet(state.toCode) : { currency: state.toCode, balance: 0 };
    const fromMeta = getCurrencyMeta(state.fromCode);
    const toMeta = getCurrencyMeta(state.toCode);
    const lock = ensureRateLock(false);
    const secsLeft = lock ? Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000)) : 30;
    const limits = store ? store.getLimits() : { maxPerTransferPkr: 500000, dailyPkr: 1000000 };
    const remainingDaily = store ? store.getRemainingDailyLimit() : 1000000;

    // Build Popular Pairs + remembered last pair if distinct
    const prefs = store ? store.getPreferences() : {};
    const pairs = POPULAR_PAIRS.slice();
    if (
      prefs.lastExchangeFrom &&
      prefs.lastExchangeTo &&
      prefs.lastExchangeFrom !== prefs.lastExchangeTo &&
      !pairs.some((p) => p.from === prefs.lastExchangeFrom && p.to === prefs.lastExchangeTo)
    ) {
      pairs.push({ from: prefs.lastExchangeFrom, to: prefs.lastExchangeTo });
    }

    const fromOptsHtml = wallets
      .map((w) => {
        const m = getCurrencyMeta(w.currency);
        const bal = Number(w.balance) || 0;
        const empty = bal <= 0;
        return `
          <button
            type="button"
            class="wallet-picker__opt"
            role="option"
            aria-selected="${w.currency === state.fromCode}"
            data-pick-from="${w.currency}"
            ${empty ? "disabled" : ""}
          >
            <span style="display:inline-flex; align-items:center; gap:8px;">
              ${m.flag}
              <span>
                <strong style="display:block; font-size:var(--type-body-s); color:var(--color-text);">${w.currency}</strong>
                <span style="font-size:0.75rem; color:var(--color-text-muted);">${empty ? "No balance. Add money" : `${w.currency} ${fmt(bal, w.currency)}`}</span>
              </span>
            </span>
          </button>
        `;
      })
      .join("");

    const toOptsHtml = wallets
      .map((w) => {
        const m = getCurrencyMeta(w.currency);
        const bal = Number(w.balance) || 0;
        return `
          <button
            type="button"
            class="wallet-picker__opt"
            role="option"
            aria-selected="${w.currency === state.toCode}"
            data-pick-to="${w.currency}"
          >
            <span style="display:inline-flex; align-items:center; gap:8px;">
              ${m.flag}
              <span>
                <strong style="display:block; font-size:var(--type-body-s); color:var(--color-text);">${w.currency}</strong>
                <span style="font-size:0.75rem; color:var(--color-text-muted);">${w.currency} ${fmt(bal, w.currency)}</span>
              </span>
            </span>
          </button>
        `;
      })
      .join("");

    container.innerHTML = `
      <section class="ex-card ex-card--focal" aria-label="Currency converter" data-heuristic="H8">
        <!-- Offline Banner (H1, H9) -->
        <div class="alert-banner" role="alert" data-ex-offline data-heuristic="H1" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2 20h20L12 3Z"></path>
              <path d="M12 9v4"></path>
              <path d="M12 17h.01"></path>
            </svg>
            <span>Couldn't load live rates. Showing last known rate.</span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-ex-retry-rates data-heuristic="H9">Retry</button>
        </div>

        <!-- Rate Changed Banner (H3, H5, H9) -->
        <div class="alert-banner" role="alert" data-ex-rate-change data-heuristic="H5" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
            <span class="num" data-ex-rate-change-text></span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-ex-accept-rate data-heuristic="H3">Accept new rate</button>
        </div>

        <!-- Popular Pair Chips + Reset (H3, H6) -->
        <div class="ex-chips-row">
          <div class="ex-pair-chips" role="group" aria-label="Popular pairs" data-heuristic="H6">
            ${pairs
              .map(
                (p) => `
                  <button
                    type="button"
                    class="chip chip--sm"
                    aria-pressed="${p.from === state.fromCode && p.to === state.toCode}"
                    data-pair-chip="${p.from}:${p.to}"
                  >${p.from} &rarr; ${p.to}</button>
                `
              )
              .join("")}
          </div>
          <button type="button" class="btn-quiet" data-ex-reset data-heuristic="H3">
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
            <span>Reset</span>
          </button>
        </div>

        <!-- "You pay" Row (H2, H5, H6) -->
        <div class="money-box" data-ex-pay-box data-heuristic="H2">
          <div class="money-box__head">
            <label for="ex-pay-input" class="money-box__label">You pay</label>
            <span class="text-muted num" style="font-size:0.75rem;">
              Available: ${escapeHtml(state.fromCode)} ${escapeHtml(fmt(fromW ? fromW.balance : 0, state.fromCode))}
            </span>
          </div>

          <div class="money-box__row">
            <input
              id="ex-pay-input"
              class="money-box__input"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0.00"
              value="${escapeHtml(parseRaw(state.payInput) > 0 ? fmt(parseRaw(state.payInput), state.fromCode) : state.payInput || "")}"
              aria-describedby="ex-amount-error"
              data-ex-pay-input
              data-heuristic="H5"
            >

            <div class="wallet-picker" data-ex-picker="from" data-heuristic="H6">
              <button
                type="button"
                class="wallet-picker__trigger"
                aria-haspopup="listbox"
                aria-expanded="${openMenu === "from"}"
                aria-label="Choose wallet to pay from"
                data-ex-trigger="from"
              >
                ${fromMeta.flag}
                <span class="wallet-picker__info">
                  <span class="wallet-picker__code">${escapeHtml(state.fromCode)}</span>
                  <span class="wallet-picker__bal">${escapeHtml(fmt(fromW ? fromW.balance : 0, state.fromCode))}</span>
                </span>
                <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
              </button>
              <div class="wallet-picker__menu" role="listbox" aria-label="Pay from wallet" data-ex-menu="from" ${openMenu === "from" ? "" : "hidden"}>
                ${fromOptsHtml}
              </div>
            </div>
          </div>

          <div class="amount-presets" role="group" aria-label="Quick amount percentages" data-heuristic="H7">
            <button type="button" class="chip chip--sm" data-ex-pct="0.25">25%</button>
            <button type="button" class="chip chip--sm" data-ex-pct="0.5">50%</button>
            <button type="button" class="chip chip--sm" data-ex-pct="1" data-tooltip="Fill maximum payable amount after 0.25% fee (Shortcut: M)">Max<span class="shortcut-hint-mobile-hide"> &middot; M</span></button>
          </div>

          <p id="ex-amount-error" class="field__feedback field__feedback--error" role="alert" data-ex-error data-heuristic="H9" hidden></p>
        </div>

        <!-- Swap Button + Live Rate + 30s Lock Ring (H1, H3, H5, H10) -->
        <div class="ex-swap-bridge" data-heuristic="H1">
          <button
            type="button"
            class="ex-swap-btn${swapRotated ? " is-rotated" : ""}"
            aria-label="Swap currencies"
            data-tooltip="Swap currencies (Shortcut: S)"
            data-ex-swap
            data-heuristic="H3"
          >
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 16V4m0 0-3 3m3-3 3 3"></path>
              <path d="M17 8v12m0 0 3-3m-3 3-3-3"></path>
            </svg>
          </button>

          <span class="rate-bridge__left">
            <span class="num" style="color:var(--color-text); font-weight:500;" data-ex-rate-text>
              1 ${escapeHtml(state.fromCode)} = ${rates && rates.formatRate ? rates.formatRate(lock ? lock.rate : 1) : Number(lock ? lock.rate : 1)} ${escapeHtml(state.toCode)}
            </span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="What is the mid-market rate?"
              data-tooltip="Interbank mid-market reference rate. It can differ from the rate shown by a local money changer."
              data-heuristic="H10"
            >?</button>
          </span>

          <span class="rate-bridge__right">
            <svg class="lock-ring" viewBox="0 0 18 18" aria-hidden="true">
              <circle class="lock-ring__track" cx="9" cy="9" r="7"></circle>
              <circle class="lock-ring__arc" cx="9" cy="9" r="7" data-ex-lock-arc></circle>
            </svg>
            <span class="num" style="font-size:var(--type-caption); color:var(--color-text-muted);" data-ex-lock-timer>
              Rate locked for ${formatTimer(secsLeft)}
            </span>
          </span>
        </div>
        <span class="sr-only" aria-live="polite" data-ex-rate-announce></span>

        <!-- "You get" Row (EDITABLE Reverse Quote — H2, H6, H7) -->
        <div class="money-box" data-heuristic="H2">
          <div class="money-box__head">
            <label for="ex-get-input" class="money-box__label">You get</label>
            <span class="ex-reverse-caption" data-ex-reverse-caption data-heuristic="H7" hidden>
              Calculated from what you want to receive
            </span>
          </div>

          <div class="money-box__row">
            <input
              id="ex-get-input"
              class="money-box__input"
              style="color: var(--color-accent);"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0.00"
              value="${escapeHtml(parseRaw(state.getInput) > 0 ? fmt(parseRaw(state.getInput), state.toCode) : state.getInput || "")}"
              data-ex-get-input
              data-heuristic="H7"
            >

            <div class="wallet-picker" data-ex-picker="to" data-heuristic="H6">
              <button
                type="button"
                class="wallet-picker__trigger"
                aria-haspopup="listbox"
                aria-expanded="${openMenu === "to"}"
                aria-label="Choose wallet to receive into"
                data-ex-trigger="to"
              >
                ${toMeta.flag}
                <span class="wallet-picker__info">
                  <span class="wallet-picker__code">${escapeHtml(state.toCode)}</span>
                  <span class="wallet-picker__bal">${escapeHtml(fmt(toW ? toW.balance : 0, state.toCode))}</span>
                </span>
                <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
              </button>
              <div class="wallet-picker__menu" role="listbox" aria-label="Receive into wallet" data-ex-menu="to" ${openMenu === "to" ? "" : "hidden"}>
                ${toOptsHtml}
              </div>
            </div>
          </div>
        </div>

        <!-- Limits Line Shown Before Typing (H5, H10) -->
        <div class="limits-bar" data-heuristic="H5">
          <span class="limits-bar__left num">
            <span>Min 1.00 &middot; Max ${escapeHtml(fmt(limits.maxPerTransferPkr, "PKR"))} PKR per exchange &middot; ${escapeHtml(fmt(remainingDaily, "PKR"))} left today</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="About exchange limits"
              data-tooltip="Exchange limits share your daily PKR 10,00,000 limit and depend on your verification level."
              data-heuristic="H10"
            >?</button>
          </span>
        </div>

        <!-- Duplicate Warning (H5) -->
        <div class="alert-banner" role="status" data-ex-dup data-heuristic="H5" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2 20h20L12 3Z"></path>
              <path d="M12 9v4"></path>
              <path d="M12 17h.01"></path>
            </svg>
            <span data-ex-dup-text></span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-ex-ack-dup>I understand</button>
        </div>

        <!-- Primary Action + Visible Disabled Reason -->
        <div class="send-actions send-actions--end">
          <div class="send-continue-wrap">
            <button type="button" class="btn btn--primary" data-ex-review-btn data-heuristic="H5">
              Review exchange
            </button>
            <span class="send-continue-reason" aria-live="polite" data-ex-continue-reason></span>
          </div>
        </div>
      </section>
    `;

    bindEvents();
    updateLockRing();
    syncDynamic();
  };

  const bindEvents = () => {
    const payInput = container.querySelector("[data-ex-pay-input]");
    const getInput = container.querySelector("[data-ex-get-input]");

    if (payInput) {
      payInput.addEventListener("keydown", (e) => {
        if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault();
        if (e.key === "Enter") {
          e.preventDefault();
          submitAttempted = true;
          const ev = evaluate();
          syncDynamic();
          if (ev.canContinue) callbacks.onReview();
        }
      });
      payInput.addEventListener("focus", () => {
        const clean = sanitiseExchangeInput(payInput.value, getCurrencyMeta(state.fromCode).decimals);
        if (payInput.value !== clean) payInput.value = clean;
      });
      payInput.addEventListener("input", () => {
        const meta = getCurrencyMeta(state.fromCode);
        const clean = sanitiseExchangeInput(payInput.value, meta.decimals);
        if (payInput.value !== clean) payInput.value = clean;
        state.side = "pay";
        state.payInput = clean;
        duplicateAcknowledged = false;
        syncDynamic();
        callbacks.onStateChange();
      });
      payInput.addEventListener("blur", () => {
        const num = parseRaw(payInput.value);
        if (num > 0) {
          payInput.value = fmt(num, state.fromCode);
          state.payInput = String(num);
        } else if (!payInput.value.trim() && !submitAttempted) {
          return;
        }
        touched = true;
        syncDynamic();
        callbacks.onStateChange();
      });
    }

    if (getInput) {
      getInput.addEventListener("keydown", (e) => {
        if (["-", "+", "e", "E"].includes(e.key)) e.preventDefault();
        if (e.key === "Enter") {
          e.preventDefault();
          submitAttempted = true;
          const ev = evaluate();
          syncDynamic();
          if (ev.canContinue) callbacks.onReview();
        }
      });
      getInput.addEventListener("focus", () => {
        const clean = sanitiseExchangeInput(getInput.value, getCurrencyMeta(state.toCode).decimals);
        if (getInput.value !== clean) getInput.value = clean;
      });
      getInput.addEventListener("input", () => {
        const meta = getCurrencyMeta(state.toCode);
        const clean = sanitiseExchangeInput(getInput.value, meta.decimals);
        if (getInput.value !== clean) getInput.value = clean;
        state.side = "get";
        state.getInput = clean;
        duplicateAcknowledged = false;
        syncDynamic();
        callbacks.onStateChange();
      });
      getInput.addEventListener("blur", () => {
        const num = parseRaw(getInput.value);
        if (num > 0) {
          getInput.value = fmt(num, state.toCode);
          state.getInput = String(num);
        } else if (!getInput.value.trim() && !submitAttempted) {
          return;
        }
        touched = true;
        syncDynamic();
        callbacks.onStateChange();
      });
    }

    // Wallet pickers (auto-swap prevents same-currency!)
    container.querySelectorAll("[data-ex-trigger]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const side = btn.getAttribute("data-ex-trigger");
        openMenu = openMenu === side ? null : side;
        container.querySelectorAll("[data-ex-menu]").forEach((m) => {
          const isMatch = m.getAttribute("data-ex-menu") === openMenu;
          m.hidden = !isMatch;
        });
        container.querySelectorAll("[data-ex-trigger]").forEach((t) => {
          t.setAttribute("aria-expanded", String(t.getAttribute("data-ex-trigger") === openMenu));
        });
      });
    });

    container.querySelectorAll("[data-pick-from]").forEach((opt) => {
      opt.addEventListener("click", () => {
        if (opt.disabled) return;
        const picked = opt.getAttribute("data-pick-from");
        openMenu = null;
        if (picked === state.toCode) {
          doSwap();
          return;
        }
        state.fromCode = picked;
        pendingRateChange = null;
        duplicateAcknowledged = false;
        ensureRateLock(true);
        getCurrentQuote();
        render();
        callbacks.onPairChange();
      });
    });

    container.querySelectorAll("[data-pick-to]").forEach((opt) => {
      opt.addEventListener("click", () => {
        const picked = opt.getAttribute("data-pick-to");
        openMenu = null;
        if (picked === state.fromCode) {
          doSwap();
          return;
        }
        state.toCode = picked;
        pendingRateChange = null;
        duplicateAcknowledged = false;
        ensureRateLock(true);
        getCurrentQuote();
        render();
        callbacks.onPairChange();
      });
    });

    const swapBtn = container.querySelector("[data-ex-swap]");
    if (swapBtn) swapBtn.addEventListener("click", doSwap);

    container.querySelectorAll("[data-ex-pct]").forEach((btn) => {
      btn.addEventListener("click", () => fillFraction(Number(btn.getAttribute("data-ex-pct"))));
    });

    container.querySelectorAll("[data-pair-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [f, t] = btn.getAttribute("data-pair-chip").split(":");
        state.fromCode = f;
        state.toCode = t;
        state.side = "pay";
        pendingRateChange = null;
        duplicateAcknowledged = false;
        ensureRateLock(true);
        getCurrentQuote();
        render();
        callbacks.onPairChange();
      });
    });

    const resetBtn = container.querySelector("[data-ex-reset]");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.payInput = "";
        state.getInput = "";
        state.quote = null;
        state.side = "pay";
        touched = false;
        submitAttempted = false;
        duplicateAcknowledged = false;
        pendingRateChange = null;
        render();
        callbacks.onStateChange();
      });
    }

    const acceptRateBtn = container.querySelector("[data-ex-accept-rate]");
    if (acceptRateBtn) {
      acceptRateBtn.addEventListener("click", () => {
        pendingRateChange = null;
        callbacks.onStateChange();
        syncDynamic();
      });
    }

    const retryBtn = container.querySelector("[data-ex-retry-rates]");
    if (retryBtn && rates) {
      retryBtn.addEventListener("click", () => {
        if (rates.isOffline()) rates.setOffline(false);
        rates.fetchRates().finally(() => {
          ensureRateLock(true);
          syncDynamic();
          callbacks.onStateChange();
          if (callbacks.onRateRefresh) callbacks.onRateRefresh();
        });
      });
    }

    const ackDupBtn = container.querySelector("[data-ex-ack-dup]");
    if (ackDupBtn) {
      ackDupBtn.addEventListener("click", () => {
        duplicateAcknowledged = true;
        syncDynamic();
      });
    }

    const reviewBtn = container.querySelector("[data-ex-review-btn]");
    if (reviewBtn) {
      reviewBtn.addEventListener("click", () => {
        submitAttempted = true;
        const ev = evaluate();
        syncDynamic();
        if (!ev.canContinue) {
          if (payInput) payInput.focus();
          return;
        }
        callbacks.onReview();
      });
    }
  };

  const handleDocClick = (e) => {
    if (!openMenu) return;
    if (!e.target.closest("[data-ex-picker]")) {
      openMenu = null;
      container.querySelectorAll("[data-ex-menu]").forEach((m) => (m.hidden = true));
      container.querySelectorAll("[data-ex-trigger]").forEach((t) => t.setAttribute("aria-expanded", "false"));
    }
  };

  // Keyboard: "/" focus pay, "S" swap, "M" Max (no Alt shortcuts!)
  const handleKeydown = (e) => {
    if (e.key === "Escape" && openMenu) {
      openMenu = null;
      container.querySelectorAll("[data-ex-menu]").forEach((m) => (m.hidden = true));
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (e.key === "/") {
      e.preventDefault();
      e.stopImmediatePropagation();
      const pay = container.querySelector("[data-ex-pay-input]");
      if (pay) pay.focus();
    } else if ((e.key === "s" || e.key === "S") && !e.shiftKey) {
      e.preventDefault();
      doSwap();
    } else if ((e.key === "m" || e.key === "M") && !e.shiftKey) {
      e.preventDefault();
      fillFraction(1);
    }
  };

  document.addEventListener("click", handleDocClick);
  document.addEventListener("keydown", handleKeydown, true);

  render();
  lockInterval = window.setInterval(updateLockRing, 1000);
  if (store) unsubStore = store.subscribe(() => render());
  if (rates) unsubRates = rates.subscribe(() => syncDynamic());

  return {
    refresh: render,
    destroy() {
      if (lockInterval) window.clearInterval(lockInterval);
      if (unsubStore) unsubStore();
      if (unsubRates) unsubRates();
      document.removeEventListener("click", handleDocClick);
      document.removeEventListener("keydown", handleKeydown, true);
    },
  };
}
