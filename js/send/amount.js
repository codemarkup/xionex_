/* ==========================================================================
   Xionex Send Money — Step 2: Amount (/js/send/amount.js — ES Module)
   - "You send" card (Sora 700, right-aligned, tabular-nums, funded wallet picker)
   - "They get" card (read-only odometer roll + receiving currency chip)
   - Live rate line + SVG 60s countdown ring ("Rate locked for 0:52") + auto-refresh
   - Quick chips: 25%, 50%, Max (subtracts fee; "M" shortcut)
   - Pre-typing limits line + tooltip + Profile link
   - Collapsible "More options" (Purpose + 140-char Note with live counter)
   - Silent paste/input sanitiser, pristine-field validation, Add money recovery,
     rate-changed block, offline/stale block, 5-min duplicate warning, large-amount
     notice, and explicit disabled-Continue reason.
   ========================================================================== */

import { escapeHtml } from "./validators.js";

const PURPOSES = ["Family support", "Rent", "Education", "Business", "Other"];
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function isMotionOff() {
  return (
    reducedMotionQuery.matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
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
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

/**
 * Silently sanitises user input / pasted values like "1,250.50":
 * - Removes commas, letters, negatives, spaces
 * - Keeps at most 1 decimal point & currency max decimals
 * - Strips redundant leading zeros ("0050" -> "50", keeps "0" and "0.5")
 */
export function sanitiseAmountInput(raw, maxDecimals = 2) {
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
 * Computes maximum sendable amount from wallet balance so (amount + fee) <= balance.
 */
export function computeMaxSendable(balance, walletCode, receiveCurrency, recipientType, decimals = 2) {
  const bal = Math.max(0, Number(balance) || 0);
  if (bal <= 0) return 0;

  const isFree = recipientType === "wallet" && walletCode === receiveCurrency;
  const factor = Math.pow(10, decimals);
  const floorTo = (n) => Math.max(0, Math.floor(n * factor) / factor);

  if (isFree) return floorTo(bal);
  if (bal <= 0.5) return 0;

  // Fee = max(0.50, amount * 0.0035). Solve both branches and pick valid max.
  const candPercent = floorTo(bal / 1.0035);
  const candMinFee = floorTo(bal - 0.5);
  const candidate = Math.min(candPercent, candMinFee);
  // Final safety check
  const fee = Math.max(0.5, Number((candidate * 0.0035).toFixed(2)));
  if (candidate + fee > bal) {
    return floorTo(Math.max(0, bal - fee));
  }
  return candidate;
}

function renderOdometer(el, text, animate) {
  if (!el) return;
  if (!animate || isMotionOff()) {
    el.textContent = text;
    return;
  }
  el.innerHTML = "";
  const frag = document.createDocumentFragment();
  for (const ch of String(text)) {
    if (ch >= "0" && ch <= "9") {
      const target = Number(ch);
      const wrap = document.createElement("span");
      wrap.className = "hero-odo__digit";
      const strip = document.createElement("span");
      strip.className = "hero-odo__strip";
      for (let d = 0; d <= 9; d += 1) {
        const cell = document.createElement("span");
        cell.textContent = String(d);
        strip.appendChild(cell);
      }
      strip.style.transform = `translateY(${-((target + 7) % 10) * 1.05}em)`;
      wrap.appendChild(strip);
      frag.appendChild(wrap);
      requestAnimationFrame(() => {
        strip.style.transform = `translateY(${-target * 1.05}em)`;
      });
    } else {
      const sep = document.createElement("span");
      sep.textContent = ch;
      frag.appendChild(sep);
    }
  }
  el.appendChild(frag);
}

function pickDefaultWallet(store) {
  if (!store) return "PKR";
  const wallets = store.getWallets();
  const prefs = store.getPreferences();

  if (prefs.lastWalletCode) {
    const last = wallets.find((w) => w.currency === prefs.lastWalletCode && Number(w.balance) > 0);
    if (last) return last.currency;
  }

  const funded = wallets
    .filter((w) => Number(w.balance) > 0)
    .sort(
      (a, b) =>
        store.toPkrEquivalent(b.balance, b.currency) -
        store.toPkrEquivalent(a.balance, a.currency)
    );
  return funded[0] ? funded[0].currency : "PKR";
}

function findRecentDuplicate(store, recipient, amount, walletCode) {
  if (!store || !recipient || !amount) return null;
  const num = Number.parseFloat(amount);
  if (!Number.isFinite(num) || num <= 0) return null;

  const fiveMinAgo = Date.now() - 5 * 60 * 1000;
  const txs = store.getTransactions({ type: "Send" });
  const match = txs.find((tx) => {
    if (tx.status === "Failed") return false;
    const ts = new Date(tx.createdAt).getTime();
    if (ts < fiveMinAgo) return false;
    const sameRec =
      (tx.recipientId && tx.recipientId === recipient.id) ||
      String(tx.counterparty || "").toLowerCase() === String(recipient.name || "").toLowerCase();
    const sameAmt = Math.abs(Math.abs(Number(tx.amount)) - num) < 0.005 && tx.currency === walletCode;
    return sameRec && sameAmt;
  });
  if (!match) return null;
  const minsAgo = Math.max(1, Math.round((Date.now() - new Date(match.createdAt).getTime()) / 60000));
  return { tx: match, minsAgo };
}

export function renderAmountStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const rates = window.Xionex && window.Xionex.rates;
  const ui = window.Xionex && window.Xionex.ui;

  const recipient = state.recipientSnapshot || (store && store.getRecipient(state.recipientId));
  const isXionexWalletRecipient = Boolean(
    recipient && (recipient.type === "wallet" || recipient.xionexId)
  );

  // Default wallet = last used funded wallet, else largest funded balance
  if (!state.walletCode || (store && Number((store.getWallet(state.walletCode) || {}).balance || 0) <= 0)) {
    state.walletCode = pickDefaultWallet(store);
  }

  let receiveCurrency =
    isXionexWalletRecipient && !state.qrRequestedCurrency
      ? state.walletCode
      : state.receiveCurrency || (recipient && recipient.currency) || "PKR";
  state.receiveCurrency = receiveCurrency;

  const syncReceiveCurrency = () => {
    if (isXionexWalletRecipient && !state.qrRequestedCurrency) {
      receiveCurrency = state.walletCode;
      state.receiveCurrency = receiveCurrency;
    }
  };

  let walletMenuOpen = false;
  let moreOptionsOpen = Boolean(state.moreOptionsOpen);
  let amountTouched = Boolean(state.amount);
  let submitAttempted = false;
  let duplicateAcknowledged = false;
  let pendingRateChange = null; // { fromRate, toRate } when rate changed on expiry
  let lastTheyGetStr = "";
  let lockInterval = null;
  let unsubStore = null;
  let unsubRates = null;
  let isFirstRender = true;

  const isOffline = () => Boolean((rates && rates.isOffline()) || !navigator.onLine);

  const ensureRateLock = (force) => {
    if (!store) return null;
    const cur = state.rateLock;
    const samePair = cur && cur.from === state.walletCode && cur.to === receiveCurrency;
    if (force || !samePair || !cur) {
      state.rateLock = store.lockRate(state.walletCode, receiveCurrency);
    }
    return state.rateLock;
  };

  ensureRateLock(false);

  const evaluateState = () => {
    const wallet = store ? store.getWallet(state.walletCode) : null;
    const bal = wallet ? Number(wallet.balance) || 0 : 0;
    const meta = getCurrencyMeta(state.walletCode);
    const num = Number.parseFloat(state.amount);
    const hasVal = Boolean(String(state.amount || "").trim()) && Number.isFinite(num);
    const offline = isOffline() && state.walletCode !== receiveCurrency;
    const limits = store ? store.getLimits() : { minPkr: 1, maxPerTransferPkr: 500000, dailyPkr: 1000000 };
    const remainingDaily = store ? store.getRemainingDailyLimit() : 1000000;

    let fieldError = "";
    let errorKind = "";
    if (!hasVal || num <= 0) {
      fieldError = "Minimum is 1.00. Enter 1.00 or more.";
      errorKind = "empty";
    } else if (num < 1) {
      fieldError = "Minimum is 1.00. Enter 1.00 or more.";
      errorKind = "min";
    } else if (store) {
      const q = store.quote(state.walletCode, receiveCurrency, num, recipient ? recipient.type : "wallet");
      const pkrEq = store.toPkrEquivalent(num, state.walletCode);
      if (q.total > bal) {
        const balStr = fmt(bal, state.walletCode);
        fieldError = `You have ${state.walletCode} ${balStr}. Enter ${state.walletCode} ${balStr} or less, or `;
        errorKind = "balance";
      } else if (pkrEq > limits.maxPerTransferPkr) {
        fieldError = `Per-transfer limit is PKR ${fmt(limits.maxPerTransferPkr, "PKR")}. Lower the amount to continue.`;
        errorKind = "max";
      } else if (pkrEq > remainingDaily) {
        fieldError = `Daily limit is PKR ${fmt(limits.dailyPkr, "PKR")} (PKR ${fmt(remainingDaily, "PKR")} left today). Lower the amount to continue.`;
        errorKind = "daily";
      }
    }

    const dup = hasVal && !fieldError ? findRecentDuplicate(store, recipient, state.amount, state.walletCode) : null;
    const dupBlocked = Boolean(dup && !duplicateAcknowledged);
    const rateBlocked = Boolean(pendingRateChange);

    const pkrEq = hasVal && store ? store.toPkrEquivalent(num, state.walletCode) : 0;
    const isLarge = hasVal && !fieldError && pkrEq > limits.dailyPkr * 0.25;

    let blockReason = "";
    if (offline) blockReason = "Live rates are offline. Retry to refresh before continuing.";
    else if (rateBlocked) blockReason = "Accept the updated exchange rate to continue.";
    else if (!hasVal) blockReason = "Enter an amount to continue.";
    else if (fieldError) blockReason = errorKind === "balance" ? "Amount exceeds your wallet balance." : "Fix the amount above to continue.";
    else if (dupBlocked) blockReason = "Confirm the duplicate transfer warning to continue.";

    return {
      wallet,
      bal,
      meta,
      num: hasVal ? num : 0,
      hasVal,
      offline,
      limits,
      remainingDaily,
      fieldError,
      errorKind,
      dup,
      dupBlocked,
      rateBlocked,
      isLarge,
      canContinue: !blockReason,
      blockReason,
    };
  };

  const renderDynamic = (animateOdo) => {
    const ev = evaluateState();
    const q = store
      ? store.quote(state.walletCode, receiveCurrency, ev.num, recipient ? recipient.type : "wallet")
      : { midRate: 1, theyGet: 0, fee: 0, total: 0 };

    // Update "They get" odometer
    const theyGetEl = container.querySelector("[data-they-get-val]");
    const nextTheyGet = fmt(q.theyGet, receiveCurrency);
    if (theyGetEl && (nextTheyGet !== lastTheyGetStr || !theyGetEl.textContent)) {
      renderOdometer(theyGetEl, nextTheyGet, animateOdo && lastTheyGetStr !== "");
      lastTheyGetStr = nextTheyGet;
    }

    // Field error (pristine-field rule)
    const showErr = Boolean(ev.fieldError && (submitAttempted || (amountTouched && ev.errorKind !== "empty")));
    const boxEl = container.querySelector("[data-you-send-box]");
    const inputEl = container.querySelector("[data-send-amount]");
    const errEl = container.querySelector("[data-amount-error]");
    if (boxEl) boxEl.classList.toggle("is-error", showErr);
    if (inputEl) {
      if (showErr) inputEl.setAttribute("aria-invalid", "true");
      else inputEl.removeAttribute("aria-invalid");
    }
    if (errEl) {
      if (!showErr) {
        errEl.hidden = true;
        errEl.innerHTML = "";
      } else {
        errEl.hidden = false;
        const addLink =
          ev.errorKind === "balance"
            ? `<button type="button" style="color:var(--color-accent); text-decoration:underline; font-weight:600;" data-inline-add-money>Add money</button>.`
            : "";
        errEl.innerHTML = `
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M12 8v4"></path>
            <path d="M12 16h.01"></path>
          </svg>
          <span>${escapeHtml(ev.fieldError)}${addLink}</span>
        `;
        const addBtn = errEl.querySelector("[data-inline-add-money]");
        if (addBtn && callbacks.onOpenAddMoney) {
          addBtn.addEventListener("click", () => callbacks.onOpenAddMoney(state.walletCode));
        }
      }
    }

    // Offline banner
    const offlineEl = container.querySelector("[data-offline-banner]");
    if (offlineEl) offlineEl.hidden = !ev.offline;

    // Rate-changed banner
    const rateBanner = container.querySelector("[data-rate-change-banner]");
    if (rateBanner) {
      rateBanner.hidden = !pendingRateChange;
      if (pendingRateChange) {
        const textEl = rateBanner.querySelector("[data-rate-change-text]");
        if (textEl) {
          const fR = (v) => (rates && rates.formatRate ? rates.formatRate(v) : String(v));
          textEl.textContent = `The rate changed from ${fR(pendingRateChange.fromRate)} to ${fR(pendingRateChange.toRate)}.`;
        }
      }
    }

    // Duplicate transfer warning
    const dupEl = container.querySelector("[data-dup-warning]");
    if (dupEl) {
      dupEl.hidden = !ev.dupBlocked;
      if (ev.dupBlocked && ev.dup) {
        const textEl = dupEl.querySelector("[data-dup-text]");
        if (textEl) {
          textEl.textContent = `You sent the same amount to ${recipient ? recipient.name : "this recipient"} ${ev.dup.minsAgo} ${ev.dup.minsAgo === 1 ? "minute" : "minutes"} ago. Continue only if this is intentional.`;
        }
      }
    }

    // Large transfer calm notice
    const largeEl = container.querySelector("[data-large-notice]");
    if (largeEl) largeEl.hidden = !ev.isLarge;

    // Continue button + visible reason
    const contBtn = container.querySelector("[data-step2-continue]");
    const reasonEl = container.querySelector("[data-continue-reason]");
    if (contBtn) contBtn.disabled = !ev.canContinue;
    if (reasonEl) {
      reasonEl.hidden = ev.canContinue;
      reasonEl.textContent = ev.blockReason;
    }
  };

  const updateLockRing = () => {
    const lock = state.rateLock;
    if (!lock || state.walletCode === receiveCurrency) return;
    const totalSecs = 60;
    const secsLeft = Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000));
    const timerEl = container.querySelector("[data-lock-timer]");
    const arcEl = container.querySelector("[data-lock-arc]");
    const rateEl = container.querySelector("[data-bridge-rate]");

    if (timerEl) timerEl.textContent = `Rate locked for ${formatTimer(secsLeft)}`;
    if (arcEl) {
      const C = 2 * Math.PI * 7;
      arcEl.style.strokeDasharray = C.toFixed(2);
      arcEl.style.strokeDashoffset = (C * (1 - secsLeft / totalSecs)).toFixed(2);
    }

    if (secsLeft <= 0 && !isOffline() && store) {
      const oldRate = Number(lock.rate);
      const nextLock = store.lockRate(state.walletCode, receiveCurrency);
      state.rateLock = nextLock;
      const newRate = Number(nextLock.rate);

      const fR = (v) => (rates && rates.formatRate ? rates.formatRate(v) : String(v));
      const changed = Math.abs(newRate - oldRate) > 1e-6;
      if (rateEl) rateEl.textContent = `1 ${state.walletCode} = ${fR(newRate)} ${receiveCurrency}`;

      const announceEl = container.querySelector("[data-rate-announce]");
      if (changed && announceEl) announceEl.textContent = `Rate updated to ${fR(newRate)}`;

      if (changed && ui && ui.toast) {
        ui.toast.show({
          title: `Rate updated to ${fR(newRate)}`,
          message: `1 ${state.walletCode} = ${fR(newRate)} ${receiveCurrency} locked for 60 seconds.`,
          variant: "neutral",
          duration: 3200,
        });
      }

      if (changed && Number.parseFloat(state.amount) > 0) {
        pendingRateChange = { fromRate: oldRate, toRate: newRate };
      }

      callbacks.onStateChange();
      renderDynamic(true);
    }
  };

  const fillFraction = (ratio) => {
    const wallet = store ? store.getWallet(state.walletCode) : null;
    const bal = wallet ? Number(wallet.balance) || 0 : 0;
    const meta = getCurrencyMeta(state.walletCode);
    const maxAmt = computeMaxSendable(
      bal,
      state.walletCode,
      receiveCurrency,
      recipient ? recipient.type : "wallet",
      meta.decimals
    );
    const nextVal = ratio === 1 ? maxAmt : Math.floor(maxAmt * ratio * 100) / 100;
    state.amount = nextVal > 0 ? String(nextVal) : "";
    amountTouched = true;
    duplicateAcknowledged = false;
    const input = container.querySelector("[data-send-amount]");
    if (input) input.value = state.amount;
    callbacks.onStateChange();
    renderDynamic(true);
  };

  const render = () => {
    const wallets = store ? store.getWallets() : [];
    const curWallet = store ? store.getWallet(state.walletCode) : { currency: state.walletCode, balance: 0 };
    const sendMeta = getCurrencyMeta(state.walletCode);
    const recvMeta = getCurrencyMeta(receiveCurrency);
    const lock = ensureRateLock(false);
    const secsLeft = lock ? Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000)) : 60;
    const limits = store ? store.getLimits() : { minPkr: 1, maxPerTransferPkr: 500000, dailyPkr: 1000000 };
    const remainingDaily = store ? store.getRemainingDailyLimit() : 1000000;
    const noteText = state.note || "";

    const walletOptsHtml = wallets
      .map((w) => {
        const m = getCurrencyMeta(w.currency);
        const bal = Number(w.balance) || 0;
        const empty = bal <= 0;
        return `
          <button
            type="button"
            class="wallet-picker__opt"
            role="option"
            aria-selected="${w.currency === state.walletCode}"
            data-pick-wallet="${w.currency}"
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

    const purposeOpts = PURPOSES.map(
      (p) => `<option value="${escapeHtml(p)}" ${(state.purpose || PURPOSES[0]) === p ? "selected" : ""}>${escapeHtml(p)}</option>`
    ).join("");

    const enterCls = isFirstRender ? " send-step-enter" : "";
    isFirstRender = false;

    container.innerHTML = `
      <div class="send-step-stage${enterCls}">
        <h2 class="send-step-heading" tabindex="-1">Enter amount</h2>
        <!-- Offline / Stale Rates Banner (H1, H9) -->
        <div class="alert-banner" role="alert" data-offline-banner data-heuristic="H1" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2 20h20L12 3Z"></path>
              <path d="M12 9v4"></path>
              <path d="M12 17h.01"></path>
            </svg>
            <span>Couldn't load live rates. Showing last known rate.</span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-retry-rates data-heuristic="H9">Retry</button>
        </div>

        <!-- Rate Changed While Idle Banner (H3, H5, H9) -->
        <div class="alert-banner" role="alert" data-rate-change-banner data-heuristic="H5" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
            <span class="num" data-rate-change-text></span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-accept-rate data-heuristic="H3">Accept new rate</button>
        </div>

        <!-- QR Requested Amount Notice (H5) -->
        ${
          state.qrRequestedAmount
            ? `
          <div class="qr-amount-notice" role="status" data-heuristic="H5">
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 16v-4"></path>
              <path d="M12 8h.01"></path>
            </svg>
            <span>This amount came from the QR code. Check it before sending.</span>
          </div>
        `
            : ""
        }

        <!-- "You send" Card (H2, H5, H6) -->
        <div class="money-box" data-you-send-box data-heuristic="H2">
          <div class="money-box__head">
            <label for="send-amount-input" class="money-box__label">${state.qrRequestedAmount ? "Requested amount" : "You send"}</label>
            <span class="text-muted num" style="font-size:0.75rem;">
              Available: ${escapeHtml(state.walletCode)} ${escapeHtml(fmt(curWallet ? curWallet.balance : 0, state.walletCode))}
            </span>
          </div>

          <div class="money-box__row">
            <input
              id="send-amount-input"
              class="money-box__input"
              type="text"
              inputmode="decimal"
              autocomplete="off"
              placeholder="0.00"
              value="${escapeHtml(state.amount || "")}"
              aria-describedby="send-amount-error"
              data-send-amount
              data-heuristic="H5"
            >

            <div class="wallet-picker" data-wallet-picker data-heuristic="H6">
              <button
                type="button"
                class="wallet-picker__trigger"
                aria-haspopup="listbox"
                aria-expanded="${walletMenuOpen}"
                aria-label="Choose sending wallet"
                data-wallet-trigger
              >
                ${sendMeta.flag}
                <span class="wallet-picker__info">
                  <span class="wallet-picker__code">${escapeHtml(state.walletCode)}</span>
                  <span class="wallet-picker__bal">${escapeHtml(fmt(curWallet ? curWallet.balance : 0, state.walletCode))}</span>
                </span>
                <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m6 9 6 6 6-6"></path>
                </svg>
              </button>

              <div class="wallet-picker__menu" role="listbox" aria-label="Your wallets" data-wallet-menu ${walletMenuOpen ? "" : "hidden"}>
                ${walletOptsHtml}
              </div>
            </div>
          </div>

          <div class="amount-presets" role="group" aria-label="Quick amount percentages" data-heuristic="H7">
            <button type="button" class="chip chip--sm" data-pct="0.25">25%</button>
            <button type="button" class="chip chip--sm" data-pct="0.5">50%</button>
            <button type="button" class="chip chip--sm" data-pct="1" data-tooltip="Fill maximum sendable amount after fee (Shortcut: M)">Max<span class="shortcut-hint-mobile-hide"> · M</span></button>
          </div>

          <p id="send-amount-error" class="field__feedback field__feedback--error" role="alert" data-amount-error data-heuristic="H9" hidden></p>
        </div>

        <!-- Limits Line Shown Before Typing (H5, H10) -->
        <div class="limits-bar" data-heuristic="H5">
          <span class="limits-bar__left num">
            <span>Min 1.00 &middot; Max ${escapeHtml(fmt(limits.maxPerTransferPkr, "PKR"))} per transfer &middot; ${escapeHtml(fmt(remainingDaily, "PKR"))} left today</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="About transfer limits"
              data-tooltip="Transfer limits depend on your verification level. Complete identity details in Profile to raise them."
              data-heuristic="H10"
            >?</button>
          </span>
          <a href="./profile.html#verification" style="color:var(--color-accent); font-weight:500;" data-limits-profile>Profile</a>
        </div>

        <!-- Live Rate Line + 60s Countdown Ring (H1, H10) -->
        <div class="rate-bridge" data-heuristic="H1">
          <span class="rate-bridge__left">
            <span class="num" style="color:var(--color-text); font-weight:500;" data-bridge-rate>
              1 ${escapeHtml(state.walletCode)} = ${rates && rates.formatRate ? rates.formatRate(lock ? lock.rate : 1) : Number(lock ? lock.rate : 1)} ${escapeHtml(receiveCurrency)}
            </span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="What is the mid-market rate?"
              data-tooltip="Interbank mid-market reference rate. It can differ from the rate shown by a local money changer."
              data-heuristic="H10"
            >?</button>
          </span>

          ${
            state.walletCode !== receiveCurrency
              ? `
                <span class="rate-bridge__right">
                  <svg class="lock-ring" viewBox="0 0 18 18" aria-hidden="true">
                    <circle class="lock-ring__track" cx="9" cy="9" r="7"></circle>
                    <circle class="lock-ring__arc" cx="9" cy="9" r="7" data-lock-arc></circle>
                  </svg>
                  <span class="num" data-lock-timer>Rate locked for ${formatTimer(secsLeft)}</span>
                  <button
                    type="button"
                    class="help-tip-btn"
                    aria-label="How rate lock works"
                    data-tooltip="Your exchange rate is locked for 60 seconds so the amount they get won't change unexpectedly."
                    data-heuristic="H10"
                  >?</button>
                </span>
              `
              : `<span class="text-muted">No currency conversion</span>`
          }
        </div>
        <span class="sr-only" aria-live="polite" data-rate-announce></span>

        <!-- "They get" Card (Read-only Odometer + Currency Chip — H1, H2) -->
        <div class="money-box" data-heuristic="H2">
          <div class="money-box__head">
            <span class="money-box__label">They get</span>
            <span class="text-muted" style="font-size:0.75rem;">${escapeHtml(recipient ? recipient.name : "Recipient")}</span>
          </div>
          <div class="money-box__row">
            <div class="money-box__readonly hero-odo" aria-live="polite" data-they-get-val data-heuristic="H1">0.00</div>
            <span class="chip" data-heuristic="H4">
              ${recvMeta.flag}
              <span>${escapeHtml(receiveCurrency)}</span>
            </span>
          </div>
        </div>

        <!-- Duplicate Transfer Warning (H5, H9) -->
        <div class="alert-banner" role="status" data-dup-warning data-heuristic="H5" hidden>
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2 20h20L12 3Z"></path>
              <path d="M12 9v4"></path>
              <path d="M12 17h.01"></path>
            </svg>
            <span data-dup-text></span>
          </div>
          <button type="button" class="btn btn--secondary btn--sm" data-ack-dup>I understand</button>
        </div>

        <!-- Large Amount Calm Notice (> 25% daily limit) -->
        <div class="send-notice" role="status" data-large-notice hidden>
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M12 16v-4"></path>
            <path d="M12 8h.01"></path>
          </svg>
          <span>Large transfers may take longer to clear.</span>
        </div>

        <!-- Collapsible "More options" (Collapsed by default — H3, H8) -->
        <div class="more-options" data-heuristic="H8">
          <button
            type="button"
            class="more-options__toggle"
            aria-expanded="${moreOptionsOpen}"
            aria-controls="send-more-options-body"
            data-more-toggle
            data-heuristic="H3"
          >
            <span>More options (purpose &amp; note)</span>
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 9 6 6 6-6"></path>
            </svg>
          </button>

          <div id="send-more-options-body" class="more-options__body" ${moreOptionsOpen ? "" : "hidden"}>
            <div class="field">
              <label for="send-purpose" class="field__label"><span>Purpose</span></label>
              <select id="send-purpose" class="select" data-send-purpose>
                ${purposeOpts}
              </select>
            </div>
            <div class="field">
              <label for="send-note" class="field__label">
                <span>Note</span>
                <span class="text-muted num" style="font-size:0.75rem;" data-note-count>${noteText.length} / 140</span>
              </label>
              <input
                id="send-note"
                class="input"
                type="text"
                maxlength="140"
                placeholder="Optional note for your receipt"
                value="${escapeHtml(noteText)}"
                data-send-note
              >
            </div>
          </div>
        </div>

        <!-- Actions: Back always visible, Continue disabled with visible reason -->
        <div class="send-actions">
          <button type="button" class="btn btn--ghost" data-step2-back data-heuristic="H3">
            Back
          </button>
          <div class="send-continue-wrap">
            <button type="button" class="btn btn--primary" data-step2-continue data-heuristic="H5">
              Continue
            </button>
            <span class="send-continue-reason" aria-live="polite" data-continue-reason></span>
          </div>
        </div>
      </div>
    `;

    bindEvents();
    updateLockRing();
    lastTheyGetStr = "";
    renderDynamic(false);
  };

  const bindEvents = () => {
    const input = container.querySelector("[data-send-amount]");
    const walletTrigger = container.querySelector("[data-wallet-trigger]");
    const walletMenu = container.querySelector("[data-wallet-menu]");
    const moreToggle = container.querySelector("[data-more-toggle]");
    const moreBody = container.querySelector("#send-more-options-body");
    const purposeSel = container.querySelector("[data-send-purpose]");
    const noteInput = container.querySelector("[data-send-note]");
    const noteCount = container.querySelector("[data-note-count]");
    const backBtn = container.querySelector("[data-step2-back]");
    const contBtn = container.querySelector("[data-step2-continue]");
    const acceptRateBtn = container.querySelector("[data-accept-rate]");
    const retryRatesBtn = container.querySelector("[data-retry-rates]");
    const ackDupBtn = container.querySelector("[data-ack-dup]");
    const profileLink = container.querySelector("[data-limits-profile]");

    if (input) {
      input.addEventListener("keydown", (event) => {
        if (["-", "+", "e", "E"].includes(event.key)) {
          event.preventDefault();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          submitAttempted = true;
          const ev = evaluateState();
          renderDynamic(false);
          if (ev.canContinue) callbacks.onContinue();
        }
      });

      input.addEventListener("input", () => {
        const meta = getCurrencyMeta(state.walletCode);
        const clean = sanitiseAmountInput(input.value, meta.decimals);
        if (input.value !== clean) input.value = clean;
        state.amount = clean;
        duplicateAcknowledged = false;
        callbacks.onStateChange();
        renderDynamic(true);
      });

      input.addEventListener("blur", () => {
        if (!input.value.trim() && !submitAttempted) return;
        amountTouched = true;
        renderDynamic(false);
      });
    }

    if (walletTrigger && walletMenu) {
      walletTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        walletMenuOpen = !walletMenuOpen;
        walletMenu.hidden = !walletMenuOpen;
        walletTrigger.setAttribute("aria-expanded", String(walletMenuOpen));
      });

      walletMenu.querySelectorAll("[data-pick-wallet]").forEach((opt) => {
        opt.addEventListener("click", () => {
          if (opt.disabled) return;
          state.walletCode = opt.getAttribute("data-pick-wallet");
          syncReceiveCurrency();
          walletMenuOpen = false;
          pendingRateChange = null;
          duplicateAcknowledged = false;
          ensureRateLock(true);
          callbacks.onStateChange();
          render();
        });
      });
    }

    container.querySelectorAll("[data-pct]").forEach((btn) => {
      btn.addEventListener("click", () => {
        fillFraction(Number(btn.getAttribute("data-pct")));
      });
    });

    if (moreToggle && moreBody) {
      moreToggle.addEventListener("click", () => {
        moreOptionsOpen = !moreOptionsOpen;
        state.moreOptionsOpen = moreOptionsOpen;
        moreBody.hidden = !moreOptionsOpen;
        moreToggle.setAttribute("aria-expanded", String(moreOptionsOpen));
      });
    }

    if (purposeSel) {
      purposeSel.addEventListener("change", () => {
        state.purpose = purposeSel.value;
        callbacks.onStateChange();
      });
    }

    if (noteInput) {
      noteInput.addEventListener("input", () => {
        state.note = noteInput.value.slice(0, 140);
        if (noteCount) noteCount.textContent = `${state.note.length} / 140`;
        callbacks.onStateChange();
      });
    }

    if (acceptRateBtn) {
      acceptRateBtn.addEventListener("click", () => {
        pendingRateChange = null;
        callbacks.onStateChange();
        renderDynamic(true);
      });
    }

    if (retryRatesBtn && rates) {
      retryRatesBtn.addEventListener("click", () => {
        if (rates.isOffline()) rates.setOffline(false);
        rates.fetchRates().finally(() => {
          ensureRateLock(true);
          callbacks.onStateChange();
          renderDynamic(true);
        });
      });
    }

    if (ackDupBtn) {
      ackDupBtn.addEventListener("click", () => {
        duplicateAcknowledged = true;
        renderDynamic(false);
      });
    }

    if (profileLink && window.Xionex && window.Xionex.app) {
      profileLink.addEventListener("click", (e) => {
        e.preventDefault();
        window.Xionex.app.navigateTo("./profile.html#verification");
      });
    }

    if (backBtn) backBtn.addEventListener("click", () => callbacks.onBack());

    if (contBtn) {
      contBtn.addEventListener("click", () => {
        submitAttempted = true;
        const ev = evaluateState();
        renderDynamic(false);
        if (!ev.canContinue) {
          if (input) input.focus();
          return;
        }
        callbacks.onContinue();
      });
    }
  };

  // Close wallet dropdown on outside click or Esc
  const handleDocClick = (e) => {
    if (!walletMenuOpen) return;
    if (!e.target.closest("[data-wallet-picker]")) {
      walletMenuOpen = false;
      const menu = container.querySelector("[data-wallet-menu]");
      const trig = container.querySelector("[data-wallet-trigger]");
      if (menu) menu.hidden = true;
      if (trig) trig.setAttribute("aria-expanded", "false");
    }
  };

  const handleKeydown = (e) => {
    if (e.key === "Escape" && walletMenuOpen) {
      walletMenuOpen = false;
      const menu = container.querySelector("[data-wallet-menu]");
      const trig = container.querySelector("[data-wallet-trigger]");
      if (menu) menu.hidden = true;
      if (trig) {
        trig.setAttribute("aria-expanded", "false");
        trig.focus();
      }
      return;
    }

    // "M" fills Max (never uses Alt; ignored while typing in inputs/selects)
    if (
      (e.key === "m" || e.key === "M") &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      fillFraction(1);
    }
  };

  document.addEventListener("click", handleDocClick);
  document.addEventListener("keydown", handleKeydown);

  render();

  lockInterval = window.setInterval(updateLockRing, 1000);
  if (store) {
    unsubStore = store.subscribe((ev) => {
      // Refresh available balance seamlessly after inline Add Money (ignore unrelated tx/pref polls)
      if (ev && ev.reason && ev.reason !== "wallets") return;
      render();
    });
  }
  if (rates) {
    unsubRates = rates.subscribe(() => renderDynamic(false));
  }

  return {
    destroy() {
      if (lockInterval) window.clearInterval(lockInterval);
      if (unsubStore) unsubStore();
      if (unsubRates) unsubRates();
      document.removeEventListener("click", handleDocClick);
      document.removeEventListener("keydown", handleKeydown);
    },
  };
}
