/* ==========================================================================
   Xionex Backend Configuration (/backend/config.js)
   - Publishable/anon key ONLY (never put service_role or secret keys here)
   - Active ONLY on exact ALLOWED_BACKEND_HOSTS (no wildcards; preview URLs
     and all other hostnames run in pure-frontend localStorage mode)
   - ?backend=off disables backend for the session on ANY host (stored in
     sessionStorage); ?backend=on re-enables only on allowed hosts
   ========================================================================== */

export const SUPABASE_URL = "https://qklgmflpmxzfqhjcbver.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_ZuIaiBLp4kciK3t6ARJHJw_mumJVshj";
export const SEED_DEMO_FINANCIAL_DATA = false;

export const ALLOWED_BACKEND_HOSTS = ["localhost", "127.0.0.1", "xionex.vercel.app"];

const OVERRIDE_KEY = "xionex:backend_override";

export function isSupabaseEnabled(hostnameOverride, searchOverride) {
  try {
    const host =
      typeof hostnameOverride === "string"
        ? hostnameOverride
        : typeof window !== "undefined" && window.location
        ? window.location.hostname
        : "";
    const search =
      typeof searchOverride === "string"
        ? searchOverride
        : typeof window !== "undefined" && window.location
        ? window.location.search
        : "";

    const params = new URLSearchParams(search);
    const flag = params.get("backend");
    const hasStorage = typeof sessionStorage !== "undefined" && typeof hostnameOverride !== "string";

    if (flag === "off") {
      if (hasStorage) {
        try {
          sessionStorage.setItem(OVERRIDE_KEY, "off");
        } catch {
          // Ignore storage restrictions
        }
      }
      return false;
    }

    if (flag === "on") {
      if (hasStorage) {
        try {
          sessionStorage.removeItem(OVERRIDE_KEY);
        } catch {
          // Ignore
        }
      }
      return ALLOWED_BACKEND_HOSTS.includes(host);
    }

    if (hasStorage) {
      try {
        if (sessionStorage.getItem(OVERRIDE_KEY) === "off") return false;
      } catch {
        // Ignore
      }
    }

    return ALLOWED_BACKEND_HOSTS.includes(host);
  } catch {
    return false;
  }
}

export const USE_SUPABASE = isSupabaseEnabled();
