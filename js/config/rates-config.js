/* ==========================================================================
   Xionex Market Rates Configuration (/js/config/rates-config.js)
   - In backend mode (ALLOWED_BACKEND_HOSTS, unless ?backend=off):
     rates come ONLY from RATES_EDGE_URL -> jsDelivr -> pages.dev;
     TWELVE_DATA_KEY evaluates to "" and is unreadable by backend code paths.
   - In non-backend mode (preview URLs / other hosts):
     direct Twelve Data (free-tier key) -> jsDelivr -> pages.dev;
     RATES_EDGE_URL evaluates to "" (zero Supabase requests).
   ========================================================================== */

import { USE_SUPABASE } from "../../backend/config.js";

// Ensure landing page (which does not load boot.js) still reflects backend mode
if (typeof window !== "undefined" && !window.XionexBackend) {
  window.XionexBackend = {
    enabled: USE_SUPABASE,
    ready: Promise.resolve(false),
  };
}

// Free-tier Twelve Data API key (exposed ONLY in non-backend mode)
export const TWELVE_DATA_KEY = USE_SUPABASE ? "" : "b169445e49114f859c890f06c8db0f2a";

// Supabase Edge Function URL (exposed ONLY in backend mode)
export const RATES_EDGE_URL = USE_SUPABASE
  ? "https://qklgmflpmxzfqhjcbver.supabase.co/functions/v1/get-rates"
  : "";

export const RATES_CONFIG = {
  currencies: ["USD", "PKR", "AED", "SAR", "GBP", "EUR", "CAD"],
  quoteCurrencies: ["PKR", "AED", "SAR", "GBP", "EUR", "CAD"],
  timeoutMs: 4000,
  historyTimeoutMs: 8000,
  refreshIntervalMs: 60 * 60 * 1000, // 60 minutes
  tdCooldownMs: 60 * 60 * 1000, // 60 minutes after 429/quota error
  tdMaxCreditsPerHour: 40,
  tdMaxCreditsPerMinute: 6,
  maxDriftRatio: 0.1, // Reject values > 10% away from previous good value
  cacheKey: "xionex:rates:v3",
  lockKey: "xionex:rates:lock",
  quotaKey: "xionex:rates:td_quota:v1",
  historyPrefix: "xionex:rates:hist:v1:",
  twelveDataBase: "https://api.twelvedata.com",
  fallback1Url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
  fallback2Url: "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
  historyPrimaryTemplate: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{date}/v1/currencies/usd.json",
  historyMirrorTemplate: "https://{date}.currency-api.pages.dev/v1/currencies/usd.json",
  midMarketTooltip:
    "Interbank mid-market reference rate. It can differ from the rate shown by a local money changer.",
};
