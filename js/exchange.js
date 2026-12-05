/* ==========================================================================
   Xionex Exchange Orchestrator (/js/exchange.js — ES Module)
   - Coordinates Converter / Review / Result, Pair Chart, Live Summary Card,
     Rate Alerts, and Recent Exchanges
   - 700ms first-load skeleton shimmer + staggered card reveal (60ms stagger,
     reduced-motion & Pause-animations safe)
   - Query-string prefill (?from=USD&to=PKR&amount=100), ?debug=alert trigger,
     dashboard handoff, and remembered last pair
   - Inline Add Money modal recovery without losing form state
   ========================================================================== */

import { renderConverterCard } from "./exchange/converter.js";
import { renderSummaryCard } from "./exchange/summary.js";
import { renderChartCard } from "./exchange/chart.js";
import { renderAlertsCard } from "./exchange/alerts.js";
import { renderRecentExchangesCard } from "./exchange/recent.js";
import { renderExchangeReview } from "./exchange/review.js";
import { renderExchangeResult } from "./exchange/result.js";

const SKELETON_MS = 700;
const STAGGER_MS = 60;
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function isMotionOff() {
  return (
    reducedMotionQuery.matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
}

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const currencies = window.Xionex && window.Xionex.currencies;
  if (!store || !store.getSession()) return;

  const skeletonEl = document.querySelector("[data-ex-skeleton]");
  const gridEl = document.querySelector("[data-ex-grid]");
  const converterSlot = gridEl && gridEl.querySelector('[data-ex-slot="converter"]');
  const summarySlot = gridEl && gridEl.querySelector('[data-ex-slot="summary"]');
  const chartSlot = gridEl && gridEl.querySelector('[data-ex-slot="chart"]');
  const alertsSlot = gridEl && gridEl.querySelector('[data-ex-slot="alerts"]');
  const recentSlot = gridEl && gridEl.querySelector('[data-ex-slot="recent"]');
  const mobileBarTotal = document.querySelector("[data-ex-mobile-total]");
  const mobileDrawer = document.querySelector("[data-ex-mobile-drawer]");
  const mobileToggle = document.querySelector("[data-ex-mobile-toggle]");
  const mobileSheet = document.querySelector("[data-ex-mobile-summary]");

  if (!converterSlot) return;

  const prefs = store.getPreferences();
  const state = {
    mode: "convert", // "convert" | "review" | "result"
    fromCode: prefs.lastExchangeFrom || "PKR",
    toCode: prefs.lastExchangeTo || "USD",
    side: "pay",
    payInput: "",
    getInput: "",
    chartRange: "7d",
    rateLock: null,
    idempotencyKey: null,
    completedRef: null,
  };

  // Query string prefill (?from=USD&to=PKR&amount=100)
  const params = new URLSearchParams(window.location.search);
  const qFrom = (params.get("from") || "").toUpperCase();
  const qTo = (params.get("to") || "").toUpperCase();
  const qAmt = params.get("amount");

  if (qFrom && currencies && currencies.get(qFrom)) state.fromCode = qFrom;
  if (qTo && currencies && currencies.get(qTo)) state.toCode = qTo;
  if (qAmt && Number.parseFloat(qAmt) > 0) state.payInput = String(qAmt);

  let hasExplicitPrefill = Boolean(qFrom);

  // Dashboard watchlist handoff
  try {
    const raw = sessionStorage.getItem("xionex:exchange_prefill");
    if (raw) {
      sessionStorage.removeItem("xionex:exchange_prefill");
      const h = JSON.parse(raw);
      if (h.from && currencies && currencies.get(h.from)) {
        state.fromCode = h.from;
        hasExplicitPrefill = true;
      }
      if (h.to && currencies && currencies.get(h.to)) state.toCode = h.to;
    }
  } catch {
    // Ignore
  }

  // Ensure from != to and prefer a funded wallet when no explicit pair was requested
  if (!hasExplicitPrefill) {
    const fromW = store.getWallet(state.fromCode);
    if (!fromW || Number(fromW.balance) <= 0) {
      const funded = store.getWallets().find((w) => Number(w.balance) > 0);
      if (funded) state.fromCode = funded.currency;
    }
  }
  if (state.fromCode === state.toCode) {
    state.toCode = state.fromCode === "PKR" ? "USD" : "PKR";
  }

  let activeMainHandle = null;
  let summaryHandle = null;
  let chartHandle = null;
  let alertsHandle = null;
  let recentHandle = null;

  const refreshSummary = () => {
    if (summaryHandle) summaryHandle.refresh();
  };

  /* ------------------------------------------------------------------------
     Inline Add Money Modal (Preserves Converter State)
     ------------------------------------------------------------------------ */
  const initInlineAddMoney = () => {
    const backdrop = document.getElementById("add-money-modal");
    if (!backdrop) return () => {};
    const form = backdrop.querySelector("[data-add-money-form]");
    const select = backdrop.querySelector("[data-add-currency]");
    const amountInput = backdrop.querySelector("[data-add-amount]");
    const errEl = backdrop.querySelector("[data-add-error]");
    const submitBtn = backdrop.querySelector("[data-add-submit]");
    const spinner = backdrop.querySelector("[data-add-spinner]");
    const label = backdrop.querySelector("[data-add-submit-label]");

    if (select && currencies) {
      select.innerHTML = currencies
        .getAll()
        .map((c) => `<option value="${c.code}">${c.code} — ${c.name}</option>`)
        .join("");
    }

    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const n = Number.parseFloat(String(amountInput.value || "").replace(/,/g, ""));
        if (!Number.isFinite(n) || n < 1 || n > 1000000) {
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = "Enter an amount between 1 and 1,000,000.";
          }
          return;
        }
        if (errEl) errEl.hidden = true;
        const code = select ? select.value : state.fromCode;
        if (submitBtn) submitBtn.disabled = true;
        if (spinner) spinner.hidden = false;
        if (label) label.textContent = "Adding money…";

        window.setTimeout(() => {
          const tx = store.deposit({
            currency: code,
            amount: Number(n.toFixed(2)),
            note: "Demo top-up during exchange",
          });
          if (submitBtn) submitBtn.disabled = false;
          if (spinner) spinner.hidden = true;
          if (label) label.textContent = "Add demo money";
          if (ui && ui.modal) ui.modal.close();
          if (tx && ui && ui.toast) {
            ui.toast.show({
              title: "Money added (Demo)",
              message: `${code} ${fmt(n, code)} added (${tx.ref}).`,
              variant: "accent",
              duration: 3200,
            });
          }
          refreshSummary();
        }, 360);
      });
    }

    return (defaultCode) => {
      if (select && defaultCode) select.value = defaultCode;
      if (amountInput) amountInput.value = "500";
      if (errEl) errEl.hidden = true;
      if (ui && ui.modal) ui.modal.open(backdrop);
    };
  };

  const openAddMoney = initInlineAddMoney();

  /* ------------------------------------------------------------------------
     Mode Mounting (Convert / Review / Result)
     ------------------------------------------------------------------------ */
  const renderMainMode = (focusHeading = false) => {
    if (activeMainHandle && typeof activeMainHandle.destroy === "function") {
      activeMainHandle.destroy();
      activeMainHandle = null;
    }

    if (state.mode === "convert") {
      activeMainHandle = renderConverterCard(converterSlot, state, {
        onStateChange: () => refreshSummary(),
        onRateRefresh: () => {
          refreshSummary();
          if (chartHandle) chartHandle.refresh();
        },
        onPairChange: () => {
          store.updatePreferences({
            lastExchangeFrom: state.fromCode,
            lastExchangeTo: state.toCode,
          });
          refreshSummary();
          if (chartHandle) chartHandle.refresh();
          if (alertsHandle) alertsHandle.refresh();
        },
        onOpenAddMoney: openAddMoney,
        onReview: () => {
          state.idempotencyKey = null;
          state.mode = "review";
          renderMainMode(true);
        },
      });
    } else if (state.mode === "review") {
      activeMainHandle = renderExchangeReview(converterSlot, state, {
        onStateChange: () => {
          refreshSummary();
          if (chartHandle) chartHandle.refresh();
        },
        onBack: () => {
          state.mode = "convert";
          renderMainMode(false);
        },
        onSubmitted: () => {
          state.mode = "result";
          renderMainMode(true);
          if (recentHandle) recentHandle.refresh();
        },
      });
    } else {
      activeMainHandle = renderExchangeResult(converterSlot, state, {
        onAgain: () => {
          state.completedRef = null;
          state.idempotencyKey = null;
          state.preExchangeBalances = null;
          state.mode = "convert";
          state.rateLock = store.lockRate(state.fromCode, state.toCode, 30000);
          renderMainMode(false);
        },
        onTryAgain: () => {
          state.completedRef = null;
          state.idempotencyKey = null;
          state.mode = "review";
          renderMainMode(true);
        },
      });
    }

    refreshSummary();

    if (focusHeading) {
      requestAnimationFrame(() => {
        const h = converterSlot.querySelector(".send-step-heading");
        if (h) h.focus();
      });
    }
  };

  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener("click", () => {
      const opening = mobileDrawer.hidden;
      mobileDrawer.hidden = !opening;
      mobileToggle.setAttribute("aria-expanded", String(opening));
      mobileToggle.textContent = opening ? "Hide" : "Details";
    });
  }

  store.subscribe(() => {
    refreshSummary();
    if (recentHandle) recentHandle.refresh();
  });

  /* ------------------------------------------------------------------------
     Initial Skeleton Shimmer (700ms) -> Staggered Card Reveal
     ------------------------------------------------------------------------ */
  const reveal = () => {
    if (skeletonEl) {
      skeletonEl.hidden = true;
      skeletonEl.setAttribute("aria-busy", "false");
    }
    if (gridEl) gridEl.hidden = false;

    if (summarySlot) {
      summaryHandle = renderSummaryCard(summarySlot, state, {
        total: mobileBarTotal,
        drawer: mobileDrawer,
        sheet: mobileSheet,
      });
    }

    renderMainMode(false);

    if (alertsSlot) {
      alertsHandle = renderAlertsCard(alertsSlot, state);
    }

    if (chartSlot) {
      chartHandle = renderChartCard(chartSlot, state, {
        onSetAlert: (from, to, rate) => {
          if (alertsHandle && typeof alertsHandle.openWithRate === "function") {
            alertsHandle.openWithRate(from, to, rate);
          }
          if (alertsSlot) {
            alertsSlot.scrollIntoView({
              behavior: isMotionOff() ? "auto" : "smooth",
              block: "nearest",
            });
          }
        },
      });
    }

    if (recentSlot) {
      recentHandle = renderRecentExchangesCard(recentSlot, {
        onRepeat: ({ from, to, amount }) => {
          if (currencies && currencies.get(from) && currencies.get(to) && from !== to) {
            state.fromCode = from;
            state.toCode = to;
            state.side = "pay";
            state.payInput = String(amount);
            state.getInput = "";
            state.mode = "convert";
            state.rateLock = store.lockRate(from, to, 30000);
            store.updatePreferences({ lastExchangeFrom: from, lastExchangeTo: to });
            renderMainMode(false);
            if (chartHandle) chartHandle.refresh();
            if (alertsHandle) alertsHandle.refresh();
            refreshSummary();
            if (converterSlot) {
              converterSlot.scrollIntoView({
                behavior: isMotionOff() ? "auto" : "smooth",
                block: "nearest",
              });
              requestAnimationFrame(() => {
                const inp = converterSlot.querySelector("[data-ex-pay-input]");
                if (inp) inp.focus();
              });
            }
          }
        },
      });
    }

    // Staggered card reveal (once on load, 60ms stagger; instant if motion off)
    const slots = gridEl ? Array.from(gridEl.querySelectorAll(".ex-slot")) : [];
    if (isMotionOff()) {
      slots.forEach((s) => s.classList.add("is-revealed"));
    } else {
      slots.forEach((s, idx) => {
        window.setTimeout(() => s.classList.add("is-revealed"), idx * STAGGER_MS);
      });
    }

    // ?debug=alert triggers an immediate alert check so reviewers can inspect the reached state right away
    if (params.get("debug") === "alert" && typeof store.checkRateAlerts === "function") {
      window.setTimeout(() => {
        store.checkRateAlerts();
        if (alertsHandle) alertsHandle.refresh();
      }, 250);
    }
  };

  if (isMotionOff()) reveal();
  else window.setTimeout(reveal, SKELETON_MS);
});
