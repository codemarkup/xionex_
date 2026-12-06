/* ==========================================================================
   Xionex Market Rate Data Service (/js/rates.js)
   - Backend mode (localhost): Supabase Edge Function (RATES_EDGE_URL) ->
     jsDelivr -> pages.dev -> localStorage cache ("xionex:rates:v3")
   - Non-backend mode (Vercel, etc.): Twelve Data -> jsDelivr -> pages.dev ->
     localStorage cache ("xionex:rates:v3")
   - 4s timeout per source, 8s timeout for daily history, cross-tab lock
     ("xionex:rates:lock"), 60m refresh & 429 cooldown, 40 credits/hr cap
   - Shared formatRate(value): >=100 -> 2dp, >=1 -> 4dp, <1 -> 4 sig figs
   - Hidden dev offline toggle: Shift+O
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const FEE_RATE = 0.0035;
  const MIN_FEE_USD = 0.99;
  const QUOTE_CURRENCIES = ["PKR", "AED", "SAR", "GBP", "EUR", "CAD"];
  const MID_MARKET_TOOLTIP =
    "Interbank mid-market reference rate. It can differ from the rate shown by a local money changer.";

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

  const DEFAULT_CFG = {
    currencies: ["USD", ...QUOTE_CURRENCIES],
    quoteCurrencies: QUOTE_CURRENCIES,
    timeoutMs: 4000,
    historyTimeoutMs: 8000,
    refreshIntervalMs: 60 * 60 * 1000,
    tdCooldownMs: 60 * 60 * 1000,
    tdMaxCreditsPerHour: 40,
    tdMaxCreditsPerMinute: 6,
    maxDriftRatio: 0.1,
    cacheKey: "xionex:rates:v3",
    lockKey: "xionex:rates:lock",
    quotaKey: "xionex:rates:td_quota:v1",
    historyPrefix: "xionex:rates:hist:v1:",
    twelveDataBase: "https://api.twelvedata.com",
    fallback1Url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    fallback2Url: "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
    historyPrimaryTemplate: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{date}/v1/currencies/usd.json",
    historyMirrorTemplate: "https://{date}.currency-api.pages.dev/v1/currencies/usd.json",
    midMarketTooltip: MID_MARKET_TOOLTIP,
  };

  const TAB_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let configPromise = null;
  function loadConfig() {
    if (configPromise) return configPromise;
    configPromise = import("./config/rates-config.js")
      .then((mod) => ({
        key: mod.TWELVE_DATA_KEY || "",
        edgeUrl: mod.RATES_EDGE_URL || "",
        cfg: { ...DEFAULT_CFG, ...(mod.RATES_CONFIG || {}) },
      }))
      .catch(() => ({ key: "", edgeUrl: "", cfg: { ...DEFAULT_CFG } }));
    return configPromise;
  }

  let backendPubKeyPromise = null;
  function loadBackendPublishableKey() {
    if (backendPubKeyPromise) return backendPubKeyPromise;
    backendPubKeyPromise = import("../backend/config.js")
      .then((mod) => (mod && mod.SUPABASE_PUBLISHABLE_KEY) || "")
      .catch(() => "");
    return backendPubKeyPromise;
  }

  function isBackendMode() {
    return Boolean(global.XionexBackend && global.XionexBackend.enabled);
  }

  // Live state (no hard-coded fallback rates)
  let currentRates = null;
  let sourceByPair = {};
  let yesterdayRates = null;
  let lastUpdated = 0; // Local cache timestamp (controls 60m refresh budget)
  let displayUpdatedAt = 0; // Safe display timestamp (may come from Edge Function fetchedAt)
  let simulateOffline = false;
  let fetchFailed = false;
  let inFlightPromise = null;
  let refreshTimer = null;
  let initialized = false;
  const listeners = new Set();

  function safeReadJson(key, fallback) {
    try {
      const raw = global.localStorage && global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeWriteJson(key, val) {
    try {
      if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage quota errors
    }
  }

  function safeRemove(key) {
    try {
      if (global.localStorage) global.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }

  function notify(eventType, payload) {
    listeners.forEach((fn) => {
      try {
        fn(eventType, payload);
      } catch (err) {
        console.error("[Xionex.rates] listener error:", err);
      }
    });
  }

  function isValidNumber(val, prevVal, maxDriftRatio) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return false;
    if (Number.isFinite(prevVal) && prevVal > 0 && maxDriftRatio > 0) {
      if (Math.abs(n - prevVal) / prevVal > maxDriftRatio) return false;
    }
    return true;
  }

  function parseSafeTimestamp(raw, fallbackNow) {
    if (!raw) return fallbackNow;
    const ms = typeof raw === "number" ? raw : new Date(raw).getTime();
    if (!Number.isFinite(ms) || ms <= 0 || ms > fallbackNow + 60 * 1000) {
      return fallbackNow;
    }
    return ms;
  }

  function readCache(cacheKey = DEFAULT_CFG.cacheKey) {
    const c = safeReadJson(cacheKey, null);
    if (!c || !c.perUsd || !c.fetchedAt) return null;
    const perUsd = { USD: 1 };
    for (const code of QUOTE_CURRENCIES) {
      const v = Number(c.perUsd[code]);
      if (!Number.isFinite(v) || v <= 0) return null;
      perUsd[code] = v;
    }
    const fetchedAt = Number(c.fetchedAt) || 0;
    const displayAt = parseSafeTimestamp(c.displayUpdatedAt, fetchedAt);
    return {
      fetchedAt,
      displayUpdatedAt: displayAt,
      perUsd,
      sourceByPair: c.sourceByPair && typeof c.sourceByPair === "object" ? { ...c.sourceByPair } : {},
    };
  }

  function writeCache(fetchedAt, perUsd, sources, cacheKey = DEFAULT_CFG.cacheKey, displayAt = fetchedAt) {
    safeWriteJson(cacheKey, { fetchedAt, displayUpdatedAt: displayAt, perUsd, sourceByPair: sources });
  }

  function hydrateFromCache(cacheKey = DEFAULT_CFG.cacheKey) {
    const cached = readCache(cacheKey);
    if (cached) {
      currentRates = cached.perUsd;
      sourceByPair = cached.sourceByPair;
      lastUpdated = cached.fetchedAt;
      displayUpdatedAt = cached.displayUpdatedAt || cached.fetchedAt;
      return cached;
    }
    return null;
  }

  // Hydrate immediately from localStorage cache if available (zero flicker across pages)
  hydrateFromCache();

  function getQuotaState(quotaKey) {
    const now = Date.now();
    const q = safeReadJson(quotaKey, { hourStart: now, credits: 0, cooldownUntil: 0 });
    if (now - (q.hourStart || 0) >= 60 * 60 * 1000) {
      q.hourStart = now;
      q.credits = 0;
    }
    return q;
  }

  function recordTdCredits(quotaKey, count) {
    const q = getQuotaState(quotaKey);
    q.credits = (q.credits || 0) + count;
    safeWriteJson(quotaKey, q);
  }

  function setTdCooldown(quotaKey, ms) {
    const q = getQuotaState(quotaKey);
    q.cooldownUntil = Date.now() + ms;
    safeWriteJson(quotaKey, q);
  }

  function canCallTwelveData(cfg) {
    const q = getQuotaState(cfg.quotaKey);
    if (q.cooldownUntil && Date.now() < q.cooldownUntil) return false;
    if ((q.credits || 0) >= cfg.tdMaxCreditsPerHour) return false;
    return true;
  }

  function acquireTabLock(lockKey) {
    const now = Date.now();
    const existing = safeReadJson(lockKey, null);
    if (existing && existing.owner !== TAB_ID && now - (existing.ts || 0) < 15000) {
      return false;
    }
    safeWriteJson(lockKey, { owner: TAB_ID, ts: now });
    const check = safeReadJson(lockKey, null);
    return Boolean(check && check.owner === TAB_ID);
  }

  function releaseTabLock(lockKey) {
    const existing = safeReadJson(lockKey, null);
    if (existing && existing.owner === TAB_ID) {
      safeRemove(lockKey);
    }
  }

  async function fetchJsonWithTimeout(url, timeoutMs, headers) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const opts = { signal: ctrl ? ctrl.signal : undefined, cache: "no-store" };
      if (headers) opts.headers = headers;
      const res = await fetch(url, opts);
      if (res.status === 429) {
        const err = new Error("RATE_LIMITED");
        err.status = 429;
        throw err;
      }
      if (!res.ok) {
        const err = new Error(`HTTP_${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function isQuotaErrorPayload(json) {
    if (!json || typeof json !== "object") return false;
    const code = Number(json.code);
    const msg = String(json.message || "").toLowerCase();
    return (
      code === 429 ||
      msg.includes("credit") ||
      msg.includes("limit") ||
      msg.includes("quota") ||
      msg.includes("too many")
    );
  }

  function parseTwelveDataBatch(json, prevRates, maxDrift) {
    const found = {};
    if (!json || typeof json !== "object" || json.status === "error") return found;
    for (const code of QUOTE_CURRENCIES) {
      const sym = `USD/${code}`;
      const entry = json[sym];
      if (!entry || entry.status === "error") continue;
      const rawVal = entry.rate !== undefined ? entry.rate : entry.price;
      const prev = prevRates ? prevRates[code] : null;
      if (isValidNumber(rawVal, prev, maxDrift)) {
        found[code] = Number(rawVal);
      }
    }
    return found;
  }

  async function fetchFromEdgeFunction(edgeUrl, cfg, prevRates) {
    if (!edgeUrl) return null;
    try {
      const pubKey = await loadBackendPublishableKey();
      const headers = pubKey ? { apikey: pubKey } : undefined;
      const json = await fetchJsonWithTimeout(edgeUrl, cfg.timeoutMs, headers);
      if (!json || !json.perUsd || typeof json.perUsd !== "object") return null;
      const perUsd = { USD: 1 };
      for (const code of QUOTE_CURRENCIES) {
        const val = json.perUsd[code];
        const prev = prevRates ? prevRates[code] : null;
        if (!isValidNumber(val, prev, cfg.maxDriftRatio)) return null;
        perUsd[code] = Number(val);
      }
      const source = String(json.source || "Twelve Data");
      const now = Date.now();
      const displayAt = parseSafeTimestamp(json.fetchedAt, now);
      const sources = {};
      QUOTE_CURRENCIES.forEach((c) => {
        sources[c] = source;
      });
      return { perUsd, sources, fetchedAt: now, displayUpdatedAt: displayAt };
    } catch {
      console.warn("[Xionex.rates] Edge rate service unavailable; falling back to daily reference sources.");
      return null;
    }
  }

  async function fetchFromTwelveData(key, cfg, prevRates) {
    if (!key || !canCallTwelveData(cfg)) return { rates: {}, warned: false };
    const symbols = QUOTE_CURRENCIES.map((c) => `USD/${c}`).join(",");
    let warned = false;

    const tryBatchEndpoint = async (endpoint) => {
      const url = `${cfg.twelveDataBase}/${endpoint}?symbol=${encodeURIComponent(symbols)}&apikey=${encodeURIComponent(key)}`;
      recordTdCredits(cfg.quotaKey, QUOTE_CURRENCIES.length);
      const json = await fetchJsonWithTimeout(url, cfg.timeoutMs);
      if (isQuotaErrorPayload(json)) {
        setTdCooldown(cfg.quotaKey, cfg.tdCooldownMs);
        throw Object.assign(new Error("TD_QUOTA"), { isQuota: true });
      }
      if (json && json.status === "error") {
        throw new Error(json.message || "TD_ERROR");
      }
      return parseTwelveDataBatch(json, prevRates, cfg.maxDriftRatio);
    };

    try {
      const rates = await tryBatchEndpoint("exchange_rate");
      if (Object.keys(rates).length > 0) return { rates, warned };
    } catch (err) {
      if (err && (err.status === 429 || err.isQuota)) {
        setTdCooldown(cfg.quotaKey, cfg.tdCooldownMs);
        console.warn("[Xionex.rates] Twelve Data quota reached; switching to fallback for 60 minutes.");
        return { rates: {}, warned: true };
      }
      try {
        const rates = await tryBatchEndpoint("price");
        if (Object.keys(rates).length > 0) return { rates, warned };
      } catch (err2) {
        if (err2 && (err2.status === 429 || err2.isQuota)) {
          setTdCooldown(cfg.quotaKey, cfg.tdCooldownMs);
          console.warn("[Xionex.rates] Twelve Data quota reached; switching to fallback for 60 minutes.");
          return { rates: {}, warned: true };
        }
        const msg = String((err2 && err2.message) || (err && err.message) || "").toLowerCase();
        if (msg.includes("apikey") || msg.includes("api key") || msg.includes("invalid")) {
          console.warn("[Xionex.rates] Twelve Data unavailable; using fallback market sources.");
          return { rates: {}, warned: true };
        }
        const singleRates = {};
        let used = 0;
        for (const code of QUOTE_CURRENCIES) {
          if (used >= cfg.tdMaxCreditsPerMinute || !canCallTwelveData(cfg)) break;
          try {
            recordTdCredits(cfg.quotaKey, 1);
            used += 1;
            const url = `${cfg.twelveDataBase}/exchange_rate?symbol=${encodeURIComponent(`USD/${code}`)}&apikey=${encodeURIComponent(key)}`;
            const j = await fetchJsonWithTimeout(url, cfg.timeoutMs);
            if (isQuotaErrorPayload(j)) {
              setTdCooldown(cfg.quotaKey, cfg.tdCooldownMs);
              break;
            }
            const rawVal = j && (j.rate !== undefined ? j.rate : j.price);
            if (isValidNumber(rawVal, prevRates ? prevRates[code] : null, cfg.maxDriftRatio)) {
              singleRates[code] = Number(rawVal);
            }
          } catch {
            // Continue to next pair
          }
        }
        if (Object.keys(singleRates).length === 0) {
          console.warn("[Xionex.rates] Twelve Data unavailable; using fallback market sources.");
          warned = true;
        }
        return { rates: singleRates, warned };
      }
    }
    return { rates: {}, warned };
  }

  function parseCurrencyApiPayload(json, prevRates, maxDrift) {
    const usd = json && json.usd;
    if (!usd || typeof usd !== "object") return null;
    const out = {};
    for (const code of QUOTE_CURRENCIES) {
      const raw = usd[code.toLowerCase()];
      const prev = prevRates ? prevRates[code] : null;
      if (isValidNumber(raw, prev, maxDrift)) {
        out[code] = Number(raw);
      }
    }
    return Object.keys(out).length === QUOTE_CURRENCIES.length ? out : null;
  }

  async function fetchFromFallbackCurrencyApi(cfg, prevRates) {
    for (const url of [cfg.fallback1Url, cfg.fallback2Url]) {
      try {
        const json = await fetchJsonWithTimeout(url, cfg.timeoutMs);
        const parsed = parseCurrencyApiPayload(json, prevRates, cfg.maxDriftRatio);
        if (parsed) return parsed;
      } catch {
        // Try next mirror
      }
    }
    return null;
  }

  function formatUtcDate(dateObj) {
    const y = dateObj.getUTCFullYear();
    const m = String(dateObj.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function daysAgoUtc(days) {
    const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return formatUtcDate(d);
  }

  async function fetchDailyRatesForDate(dateStr, cfg) {
    try {
      const cacheKey = `${cfg.historyPrefix}${dateStr}`;
      const cached = safeReadJson(cacheKey, null);
      if (cached && cached.PKR) return cached;

      const primaryUrl = cfg.historyPrimaryTemplate.replace("{date}", dateStr);
      const mirrorUrl = cfg.historyMirrorTemplate.replace("{date}", dateStr);
      let shouldTryMirror = false;

      try {
        const json = await fetchJsonWithTimeout(primaryUrl, cfg.timeoutMs);
        const parsed = parseCurrencyApiPayload(json, null, 0);
        if (parsed) {
          const full = { USD: 1, ...parsed };
          safeWriteJson(cacheKey, full);
          return full;
        }
      } catch (err) {
        const status = err && err.status;
        // 404 on jsDelivr means this date has no file -> skip mirror cleanly, log nothing
        if (status === 404) return null;
        // Only try mirror on network error (no status) or 5xx error
        if (!status || status >= 500) shouldTryMirror = true;
      }

      if (shouldTryMirror) {
        try {
          const json = await fetchJsonWithTimeout(mirrorUrl, cfg.timeoutMs);
          const parsed = parseCurrencyApiPayload(json, null, 0);
          if (parsed) {
            const full = { USD: 1, ...parsed };
            safeWriteJson(cacheKey, full);
            return full;
          }
        } catch {
          return null;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async function loadYesterdayRates(cfg) {
    for (const offset of [1, 2]) {
      const rates = await fetchDailyRatesForDate(daysAgoUtc(offset), cfg);
      if (rates) {
        yesterdayRates = rates;
        notify("update", getSnapshot());
        return rates;
      }
    }
    yesterdayRates = null;
    return null;
  }

  async function fetchRates({ force = false } = {}) {
    if (simulateOffline) {
      fetchFailed = true;
      notify("offline-tick", getSnapshot());
      return Promise.reject(new Error("OFFLINE_SIMULATED"));
    }

    const { key, edgeUrl, cfg } = await loadConfig();

    // Always check shared localStorage cache first (another tab may have refreshed)
    const cached = readCache(cfg.cacheKey);
    if (cached && (!currentRates || cached.fetchedAt > lastUpdated)) {
      currentRates = cached.perUsd;
      sourceByPair = cached.sourceByPair;
      lastUpdated = cached.fetchedAt;
    }

    if (!force && currentRates && lastUpdated && Date.now() - lastUpdated < cfg.refreshIntervalMs) {
      if (!yesterdayRates) loadYesterdayRates(cfg).catch(() => {});
      return getSnapshot();
    }

    if (inFlightPromise) return inFlightPromise;

    inFlightPromise = (async () => {
      // Cross-tab leader lock so multiple open tabs do not each fetch simultaneously
      let ownsLock = acquireTabLock(cfg.lockKey);
      if (!ownsLock && !force) {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          await new Promise((r) => setTimeout(r, 350));
          const refreshed = readCache(cfg.cacheKey);
          if (refreshed && Date.now() - refreshed.fetchedAt < cfg.refreshIntervalMs) {
            currentRates = refreshed.perUsd;
            sourceByPair = refreshed.sourceByPair;
            lastUpdated = refreshed.fetchedAt;
            fetchFailed = false;
            notify("update", getSnapshot());
            return getSnapshot();
          }
        }
        ownsLock = acquireTabLock(cfg.lockKey);
      }

      try {
        const prev = currentRates ? { ...currentRates } : null;
        const merged = { USD: 1 };
        const sources = {};
        const localFetchNow = Date.now();
        let displayAt = localFetchNow;
        let warned = false;

        if (isBackendMode() && edgeUrl) {
          // Backend mode: Edge Function first -> keyless fallbacks (NEVER direct Twelve Data)
          const edgeRes = await fetchFromEdgeFunction(edgeUrl, cfg, prev);
          if (edgeRes) {
            Object.assign(merged, edgeRes.perUsd);
            Object.assign(sources, edgeRes.sources);
            displayAt = parseSafeTimestamp(edgeRes.displayUpdatedAt, localFetchNow);
          } else {
            warned = true;
          }
        } else {
          // Non-backend mode: Twelve Data primary -> keyless fallbacks (NO Supabase)
          const tdRes = await fetchFromTwelveData(key, cfg, prev);
          warned = tdRes.warned;
          for (const code of Object.keys(tdRes.rates)) {
            merged[code] = tdRes.rates[code];
            sources[code] = "Twelve Data";
          }
        }

        const missing = QUOTE_CURRENCIES.filter((c) => !merged[c]);
        if (missing.length > 0) {
          const fb = await fetchFromFallbackCurrencyApi(cfg, prev);
          if (fb) {
            for (const code of missing) {
              if (fb[code]) {
                merged[code] = fb[code];
                sources[code] = "Currency API";
              }
            }
          }
        }

        const complete = QUOTE_CURRENCIES.every((c) => Number.isFinite(merged[c]) && merged[c] > 0);
        if (complete) {
          currentRates = merged;
          sourceByPair = sources;
          lastUpdated = localFetchNow;
          displayUpdatedAt = displayAt;
          fetchFailed = false;
          writeCache(localFetchNow, currentRates, sourceByPair, cfg.cacheKey, displayAt);
          notify("update", getSnapshot());
          loadYesterdayRates(cfg).catch(() => {});
          return getSnapshot();
        }

        if (!warned) {
          console.warn("[Xionex.rates] Couldn't load market rates from primary or fallback sources.");
        }
        fetchFailed = true;
        notify("offline-change", getSnapshot());
        throw new Error("RATES_UNAVAILABLE");
      } finally {
        if (ownsLock) releaseTabLock(cfg.lockKey);
      }
    })().finally(() => {
      inFlightPromise = null;
    });

    return inFlightPromise;
  }

  async function getDailyRatesForDates(dateStrings) {
    const { cfg } = await loadConfig();
    const results = {};
    const unique = Array.from(new Set(dateStrings || []));
    const BATCH = 6;
    for (let i = 0; i < unique.length; i += BATCH) {
      const slice = unique.slice(i, i + BATCH);
      const fetched = await Promise.all(slice.map((d) => fetchDailyRatesForDate(d, cfg)));
      slice.forEach((d, idx) => {
        if (fetched[idx]) results[d] = fetched[idx];
      });
    }
    return results;
  }

  async function getHistory(fromCode, toCode, range = "7d") {
    const { cfg } = await loadConfig();
    const from = String(fromCode || "USD").toUpperCase();
    const to = String(toCode || "PKR").toUpperCase();
    const normalizedRange = range === "30d" || range === "90d" ? range : "7d";

    const dates = [];
    if (normalizedRange === "7d") {
      for (let d = 7; d >= 1; d -= 1) dates.push(daysAgoUtc(d));
    } else if (normalizedRange === "30d") {
      for (let d = 30; d >= 1; d -= 1) dates.push(daysAgoUtc(d));
    } else {
      for (let d = 90; d >= 3; d -= 3) dates.push(daysAgoUtc(d));
    }

    const timeoutMs = cfg.historyTimeoutMs || 8000;
    let timedOut = false;
    let dailyMap = null;
    try {
      dailyMap = await Promise.race([
        getDailyRatesForDates(dates),
        new Promise((_, reject) =>
          setTimeout(() => {
            timedOut = true;
            reject(new Error("HISTORY_TIMEOUT"));
          }, timeoutMs)
        ),
      ]);
    } catch {
      return null;
    }
    if (timedOut || !dailyMap) return null;

    const points = [];
    const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

    for (const dateStr of dates) {
      const r = dailyMap[dateStr];
      if (!r || !r[from] || !r[to]) continue;
      // Unrounded cross/inverse rate: perUsd[to] / perUsd[from]
      const val = r[to] / r[from];
      if (!Number.isFinite(val) || val <= 0) continue;
      const dObj = new Date(`${dateStr}T00:00:00Z`);
      points.push({
        date: dateStr,
        label: dateFmt.format(dObj),
        value: val,
      });
    }

    // Append current reference rate as today's latest point if available
    const cur = getRate(from, to);
    if (Number.isFinite(cur) && cur > 0) {
      const todayStr = formatUtcDate(new Date());
      const lastPt = points[points.length - 1];
      if (!lastPt || lastPt.date !== todayStr) {
        points.push({ date: todayStr, label: "Today", value: cur });
      } else {
        lastPt.value = cur;
      }
    }

    if (points.length === 0) return null;
    const vals = points.map((p) => p.value);
    const high = Math.max(...vals);
    const low = Math.min(...vals);
    const average = vals.reduce((s, v) => s + v, 0) / vals.length;
    const first = vals[0];
    const last = vals[vals.length - 1];
    const changePercent = first > 0 ? ((last - first) / first) * 100 : 0;

    return {
      from,
      to,
      range: normalizedRange,
      points,
      high,
      low,
      average,
      changePercent,
    };
  }

  function getCurrencies() {
    return Xionex.currencies ? Xionex.currencies.getAll() : [];
  }

  function getCurrency(code) {
    return Xionex.currencies ? Xionex.currencies.get(code) : null;
  }

  function computeRate(ratesMap, fromCode, toCode) {
    if (!ratesMap) return null;
    if (fromCode === toCode) return 1;
    const fromVal = ratesMap[fromCode];
    const toVal = ratesMap[toCode];
    if (!fromVal || !toVal) return null;
    return toVal / fromVal;
  }

  function hasRates() {
    return Boolean(currentRates && currentRates.PKR);
  }

  function getRate(fromCode, toCode) {
    return computeRate(currentRates, fromCode, toCode);
  }

  function getPairDelta(fromCode, toCode) {
    const now = computeRate(currentRates, fromCode, toCode);
    const prev = computeRate(yesterdayRates, fromCode, toCode);
    if (!now || !prev) {
      return { percent: null, direction: "none" };
    }
    const percent = ((now - prev) / prev) * 100;
    const direction = percent > 0.005 ? "up" : percent < -0.005 ? "down" : "flat";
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

  function getPrimarySource() {
    const vals = Object.values(sourceByPair || {});
    if (!vals.length) return "Market";
    const unique = Array.from(new Set(vals));
    if (unique.length === 1) return unique[0];
    return unique.includes("Twelve Data") ? "Twelve Data" : unique[0];
  }

  function getSourceByPair() {
    return { ...sourceByPair };
  }

  function formatTimeShort(ts) {
    if (!ts) return "";
    try {
      return new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
        .format(new Date(ts))
        .toLowerCase();
    } catch {
      return "";
    }
  }

  function getStatusLabel() {
    if (!hasRates()) return "Rates unavailable";
    const t = formatTimeShort(displayUpdatedAt || lastUpdated);
    const src = getPrimarySource();
    if (simulateOffline || fetchFailed) {
      return t ? `Updated ${t} · Cached` : "Showing cached rates";
    }
    return t ? `Updated ${t} · ${src}` : `Updated · ${src}`;
  }

  function getSnapshot() {
    return {
      rates: currentRates ? { ...currentRates } : null,
      sourceByPair: { ...sourceByPair },
      updatedAt: lastUpdated,
      offline: isOffline(),
      hasRates: hasRates(),
      ticker: getTickerPairs(),
    };
  }

  function formatAmount(amount, currencyCode, overrideDecimals) {
    if (Xionex.currencies) {
      return Xionex.currencies.format(amount, currencyCode, overrideDecimals);
    }
    return Number(amount || 0).toFixed(overrideDecimals ?? 2);
  }

  /**
   * Shared rate formatter (display only; never used in calculations):
   * - value >= 100 -> 2 decimals (e.g. 276.28984 -> "276.29")
   * - value >= 1   -> 4 decimals (e.g. 3.67255   -> "3.6726")
   * - value < 1    -> 4 significant digits (e.g. 0.003619 -> "0.003619", 0.2723 -> "0.2723")
   * - Never returns "0.00" for a non-zero input
   */
  function formatRate(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return "—";
    if (n >= 100) return n.toFixed(2);
    if (n >= 1) return n.toFixed(4);
    const sig = n.toPrecision(4);
    if (sig.includes("e") || sig.includes("E")) {
      const exp = Math.floor(Math.log10(n));
      const decimals = Math.max(4, Math.abs(exp) + 3);
      return n.toFixed(decimals);
    }
    return sig;
  }

  function calculateTransfer(sendAmount, fromCode, toCode) {
    const rate = getRate(fromCode, toCode);
    const toUsdRate = getRate(fromCode, "USD");
    const usdEquivalent = rate && toUsdRate ? sendAmount * toUsdRate : 0;

    const minFeeInFrom = toUsdRate ? MIN_FEE_USD / toUsdRate : 0;
    const rawFee = Math.max(sendAmount * FEE_RATE, minFeeInFrom);
    const fee = sendAmount > 0 && rate ? Math.min(rawFee, sendAmount * 0.25) : 0;
    const netSend = Math.max(0, sendAmount - fee);
    const receiveAmount = rate ? netSend * rate : 0;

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
    return simulateOffline || fetchFailed || !hasRates();
  }

  function setOffline(nextState) {
    simulateOffline = Boolean(nextState);
    if (!simulateOffline) {
      fetchFailed = false;
      fetchRates({ force: false }).catch(() => {});
    }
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
    if (typeof document === "undefined") return;
    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === "O" || event.key === "o") {
          event.preventDefault();
          const nowOffline = toggleOffline();
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: nowOffline ? "Offline mode simulated" : "Market rates restored",
              message: nowOffline
                ? "Press Shift+O again to reconnect rate feeds."
                : "Reconnected to market reference rates.",
              variant: nowOffline ? "warning" : "accent",
              duration: 3200,
            });
          }
        }
      }
    });
  }

  function scheduleRefresh() {
    if (refreshTimer) return;
    refreshTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      fetchRates({ force: false }).catch(() => {});
    }, DEFAULT_CFG.refreshIntervalMs);

    if (typeof window !== "undefined") {
      window.addEventListener("focus", () => {
        if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
        fetchRates({ force: false }).catch(() => {});
      });
      window.addEventListener("storage", (e) => {
        if (e && e.key === DEFAULT_CFG.cacheKey) {
          const cached = hydrateFromCache();
          if (cached) {
            fetchFailed = false;
            notify("update", getSnapshot());
          }
        }
      });
    }
  }

  function init() {
    if (initialized) return;
    initialized = true;
    bindOfflineDevShortcut();
    scheduleRefresh();
    fetchRates({ force: false }).catch(() => {});
  }

  Xionex.rates = {
    init,
    getCurrencies,
    getCurrency,
    getRate,
    hasRates,
    getPairDelta,
    getTickerPairs,
    getSnapshot,
    fetchRates,
    formatAmount,
    formatRate,
    calculateTransfer,
    getLastUpdated,
    getStatusLabel,
    getPrimarySource,
    getSourceByPair,
    getHistory,
    getDailyRatesForDates,
    isOffline,
    setOffline,
    toggleOffline,
    subscribe,
    MID_MARKET_TOOLTIP,
  };
})(window);
