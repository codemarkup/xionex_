/* ==========================================================================
   Xionex Rate Data Service
   - Reads all 7 currencies from js/config/currencies.js (USD, PKR, AED, SAR, GBP, EUR, CAD)
   - Simulated mid-market drift every 5s
   - Async fetchRates() with 600ms latency
   - Hidden dev offline toggle: Shift+O
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const FETCH_LATENCY_MS = 600;
  const DRIFT_INTERVAL_MS = 5000;
  const FEE_RATE = 0.0035; // 0.35% transparent fee
  const MIN_FEE_USD = 0.99;

  // Base mid-market rates relative to 1 USD (matches js/config/currencies.js)
  const BASE_USD_RATES = {
    USD: 1,
    PKR: 278.45,
    AED: 3.6725,
    SAR: 3.7502,
    GBP: 0.7886,
    EUR: 0.9214,
    CAD: 1.3645,
  };

  const TICKER_PAIRS = [
    ["USD", "PKR"],
    ["AED", "PKR"],
    ["GBP", "PKR"],
    ["EUR", "PKR"],
    ["SAR", "PKR"],
    ["CAD", "PKR"],
    ["EUR", "USD"],
    ["GBP", "USD"],
  ];

  // Mutable live state
  let currentRates = { ...BASE_USD_RATES };
  let previousRates = { ...BASE_USD_RATES };
  let lastUpdated = Date.now();
  let simulateOffline = false;
  let driftTimer = null;
  let initialized = false;
  const listeners = new Set();

  function notify(eventType, payload) {
    listeners.forEach((fn) => {
      try {
        fn(eventType, payload);
      } catch (err) {
        console.error("[Xionex.rates] listener error:", err);
      }
    });
  }

  function applyDrift() {
    if (simulateOffline) {
      notify("offline-tick", getSnapshot());
      return;
    }

    previousRates = { ...currentRates };

    Object.keys(currentRates).forEach((code) => {
      if (code === "USD") return;
      const isPegged = code === "AED" || code === "SAR";
      const maxStep = isPegged ? 0.00015 : 0.0009;
      const base = BASE_USD_RATES[code];

      const pull = (base - currentRates[code]) * 0.05;
      const noise = (Math.random() * 2 - 1) * maxStep * currentRates[code];
      const next = currentRates[code] + noise + pull;

      currentRates[code] = Number(next.toFixed(4));
    });

    lastUpdated = Date.now();
    notify("update", getSnapshot());
  }

  function startDrift() {
    if (driftTimer) return;
    driftTimer = window.setInterval(applyDrift, DRIFT_INTERVAL_MS);
  }

  function getCurrencies() {
    return Xionex.currencies ? Xionex.currencies.getAll() : [];
  }

  function getCurrency(code) {
    return Xionex.currencies ? Xionex.currencies.get(code) : null;
  }

  function computeRate(ratesMap, fromCode, toCode) {
    const fromVal = ratesMap[fromCode];
    const toVal = ratesMap[toCode];
    if (!fromVal || !toVal) return null;
    return toVal / fromVal;
  }

  function getRate(fromCode, toCode) {
    return computeRate(currentRates, fromCode, toCode);
  }

  function getPairDelta(fromCode, toCode) {
    const now = computeRate(currentRates, fromCode, toCode);
    const prev = computeRate(previousRates, fromCode, toCode);
    if (!now || !prev) {
      return { percent: 0, direction: "flat" };
    }
    const percent = ((now - prev) / prev) * 100;
    const direction =
      percent > 0.0005 ? "up" : percent < -0.0005 ? "down" : "flat";
    return { percent, direction };
  }

  function getTickerPairs() {
    return TICKER_PAIRS.map(([from, to]) => ({
      from,
      to,
      pair: `${from}/${to}`,
      rate: getRate(from, to),
      delta: getPairDelta(from, to),
    }));
  }

  function getSnapshot() {
    return {
      rates: { ...currentRates },
      updatedAt: lastUpdated,
      offline: simulateOffline,
      ticker: getTickerPairs(),
    };
  }

  function fetchRates() {
    return new Promise((resolve, reject) => {
      window.setTimeout(() => {
        if (simulateOffline) {
          reject(new Error("OFFLINE_SIMULATED"));
          return;
        }
        lastUpdated = Date.now();
        resolve(getSnapshot());
      }, FETCH_LATENCY_MS);
    });
  }

  function formatAmount(amount, currencyCode, overrideDecimals) {
    if (Xionex.currencies) {
      return Xionex.currencies.format(amount, currencyCode, overrideDecimals);
    }
    return Number(amount || 0).toFixed(overrideDecimals ?? 2);
  }

  function formatRate(rate, toCode) {
    if (!Number.isFinite(rate)) return "0.00";
    if (toCode === "PKR") {
      return formatAmount(rate, "PKR", 2);
    }
    const decimals = rate >= 10 ? 2 : 4;
    return rate.toFixed(decimals);
  }

  function calculateTransfer(sendAmount, fromCode, toCode) {
    const rate = getRate(fromCode, toCode);
    const toUsdRate = getRate(fromCode, "USD");
    const usdEquivalent = sendAmount * (toUsdRate || 1);

    const minFeeInFrom = MIN_FEE_USD / (toUsdRate || 1);
    const rawFee = Math.max(sendAmount * FEE_RATE, minFeeInFrom);
    const fee = sendAmount > 0 ? Math.min(rawFee, sendAmount * 0.25) : 0;
    const netSend = Math.max(0, sendAmount - fee);
    const receiveAmount = netSend * (rate || 0);

    let deliveryEstimate = "Arrives in 1–3 minutes";
    if (toCode === "PKR" && (fromCode === "AED" || fromCode === "SAR")) {
      deliveryEstimate = "Arrives in seconds";
    } else if (toCode === "PKR") {
      deliveryEstimate = "Arrives in minutes";
    } else if (fromCode === "USD" && (toCode === "EUR" || toCode === "GBP")) {
      deliveryEstimate = "Arrives in under 2 minutes";
    }

    return {
      rate,
      fee,
      feePercent: FEE_RATE * 100,
      netSend,
      receiveAmount,
      usdEquivalent,
      deliveryEstimate,
    };
  }

  function getLastUpdated() {
    return lastUpdated;
  }

  function isOffline() {
    return simulateOffline;
  }

  function setOffline(nextState) {
    simulateOffline = Boolean(nextState);
    notify("offline-change", getSnapshot());
    return simulateOffline;
  }

  function toggleOffline() {
    return setOffline(!simulateOffline);
  }

  function subscribe(fn) {
    if (typeof fn === "function") {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
    return () => {};
  }

  function bindOfflineDevShortcut() {
    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === "O" || event.key === "o") {
          event.preventDefault();
          const nowOffline = toggleOffline();
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: nowOffline ? "Offline mode simulated" : "Live rates restored",
              message: nowOffline
                ? "Press Shift+O again to reconnect rate feeds."
                : "Reconnected to mid-market rate feed.",
              variant: nowOffline ? "warning" : "accent",
              duration: 3200,
            });
          }
        }
      }
    });
  }

  function init() {
    if (initialized) return;
    initialized = true;
    startDrift();
    bindOfflineDevShortcut();
  }

  Xionex.rates = {
    init,
    getCurrencies,
    getCurrency,
    getRate,
    getPairDelta,
    getTickerPairs,
    getSnapshot,
    fetchRates,
    formatAmount,
    formatRate,
    calculateTransfer,
    getLastUpdated,
    isOffline,
    setOffline,
    toggleOffline,
    subscribe,
  };
})(window);
