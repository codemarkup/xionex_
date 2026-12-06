// Supabase Edge Function: get-rates
// Caches 7-currency USD reference rates in public.fx_rates for 60 minutes,
// uses refreshing_at lock to prevent concurrent provider bursts, syncs
// public.fx_reference on refresh, and always returns consistent ISO 8601 fetchedAt.

const QUOTE_CURRENCIES = ["PKR", "AED", "SAR", "GBP", "EUR", "CAD"] as const;
const CACHE_TTL_MS = 60 * 60 * 1000; // 60 minutes
const LOCK_TTL_MS = 60 * 1000; // 60 seconds

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json",
};

export interface FxRatesRow {
  id: number;
  per_usd: Record<string, number>;
  source: string;
  fetched_at: string;
  refreshing_at: string | null;
}

export interface RatesRepo {
  getRow(): Promise<FxRatesRow | null>;
  tryAcquireLock(nowIso: string, staleBeforeIso: string): Promise<boolean>;
  saveRefreshedRow(perUsd: Record<string, number>, source: string, fetchedAtIso: string): Promise<void>;
  releaseLock(): Promise<void>;
}

export interface HandlerDeps {
  repo: RatesRepo;
  fetchProvider: () => Promise<{ perUsd: Record<string, number>; source: string } | null>;
  now?: () => number;
}

function toIso(ts: string | number | Date): string {
  const d = new Date(ts);
  return Number.isFinite(d.getTime()) ? d.toISOString() : new Date().toISOString();
}

function formatResponse(row: FxRatesRow): Response {
  return new Response(
    JSON.stringify({
      perUsd: row.per_usd,
      source: row.source,
      fetchedAt: toIso(row.fetched_at),
    }),
    { status: 200, headers: CORS_HEADERS }
  );
}

export async function handleGetRates(req: Request, deps: HandlerDeps): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  const nowMs = (deps.now || Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const staleLockIso = new Date(nowMs - LOCK_TTL_MS).toISOString();

  const cached = await deps.repo.getRow();
  if (cached && cached.per_usd && cached.fetched_at) {
    const ageMs = nowMs - new Date(cached.fetched_at).getTime();
    if (Number.isFinite(ageMs) && ageMs < CACHE_TTL_MS) {
      // Cached path: return row untouched, zero provider calls, zero DB writes
      return formatResponse(cached);
    }
  }

  // Older than 60 minutes (or empty): attempt atomic lock via refreshing_at
  const locked = await deps.repo.tryAcquireLock(nowIso, staleLockIso);
  if (!locked) {
    // Locked path: another caller is refreshing; return cached row untouched
    if (cached && cached.per_usd && cached.fetched_at) {
      return formatResponse(cached);
    }
    return new Response(JSON.stringify({ error: "rates_refreshing" }), {
      status: 503,
      headers: CORS_HEADERS,
    });
  }

  try {
    const fresh = await deps.fetchProvider();
    if (fresh && fresh.perUsd && QUOTE_CURRENCIES.every((c) => Number(fresh.perUsd[c]) > 0)) {
      const fullPerUsd: Record<string, number> = { USD: 1 };
      for (const c of QUOTE_CURRENCIES) fullPerUsd[c] = Number(fresh.perUsd[c]);
      await deps.repo.saveRefreshedRow(fullPerUsd, fresh.source, nowIso);
      return formatResponse({
        id: 1,
        per_usd: fullPerUsd,
        source: fresh.source,
        fetched_at: nowIso,
        refreshing_at: null,
      });
    }
    // Provider returned invalid/empty payload: release lock, keep old fetched_at
    await deps.repo.releaseLock();
    if (cached && cached.per_usd && cached.fetched_at) {
      return formatResponse(cached);
    }
    return new Response(JSON.stringify({ error: "provider_unavailable" }), {
      status: 502,
      headers: CORS_HEADERS,
    });
  } catch {
    // Failure path: release lock, keep old row & original fetched_at untouched
    try {
      await deps.repo.releaseLock();
    } catch {
      // Ignore lock release failure
    }
    if (cached && cached.per_usd && cached.fetched_at) {
      return formatResponse(cached);
    }
    return new Response(JSON.stringify({ error: "provider_unavailable" }), {
      status: 502,
      headers: CORS_HEADERS,
    });
  }
}

async function fetchFromTwelveData(apiKey: string): Promise<{ perUsd: Record<string, number>; source: string } | null> {
  if (!apiKey) return null;
  const symbols = QUOTE_CURRENCIES.map((c) => `USD/${c}`).join(",");
  const url = `https://api.twelvedata.com/exchange_rate?symbol=${encodeURIComponent(symbols)}&apikey=${encodeURIComponent(apiKey)}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || json.status === "error") return null;
    const perUsd: Record<string, number> = { USD: 1 };
    for (const c of QUOTE_CURRENCIES) {
      const entry = json[`USD/${c}`];
      const v = Number(entry && (entry.rate ?? entry.price));
      if (!Number.isFinite(v) || v <= 0) return null;
      perUsd[c] = v;
    }
    return { perUsd, source: "Twelve Data" };
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchFromFallbackCurrencyApi(): Promise<{ perUsd: Record<string, number>; source: string } | null> {
  const urls = [
    "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
  ];
  for (const url of urls) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) continue;
      const json = await res.json();
      const usd = json && json.usd;
      if (!usd) continue;
      const perUsd: Record<string, number> = { USD: 1 };
      let ok = true;
      for (const c of QUOTE_CURRENCIES) {
        const v = Number(usd[c.toLowerCase()]);
        if (!Number.isFinite(v) || v <= 0) { ok = false; break; }
        perUsd[c] = v;
      }
      if (ok) return { perUsd, source: "Currency API" };
    } catch {
      // Try next fallback
    } finally {
      clearTimeout(t);
    }
  }
  return null;
}

// Deno runtime bootstrap (Supabase Edge Functions)
if (typeof (globalThis as Record<string, unknown>).Deno !== "undefined") {
  // @ts-ignore Deno runtime import
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.1");
  // @ts-ignore Deno global
  const DenoRef = (globalThis as any).Deno;
  const supabase = createClient(
    DenoRef.env.get("SUPABASE_URL") ?? "",
    DenoRef.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
  );
  const tdKey = DenoRef.env.get("TWELVE_DATA_KEY") ?? "";

  const repo: RatesRepo = {
    async getRow() {
      const { data } = await supabase
        .from("fx_rates")
        .select("id, per_usd, source, fetched_at, refreshing_at")
        .eq("id", 1)
        .maybeSingle();
      return data ?? null;
    },
    async tryAcquireLock(nowIso, staleBeforeIso) {
      const { data } = await supabase
        .from("fx_rates")
        .update({ refreshing_at: nowIso })
        .eq("id", 1)
        .or(`refreshing_at.is.null,refreshing_at.lt.${staleBeforeIso}`)
        .select("id");
      return Array.isArray(data) && data.length > 0;
    },
    async saveRefreshedRow(perUsd, source, fetchedAtIso) {
      await supabase
        .from("fx_rates")
        .upsert({ id: 1, per_usd: perUsd, source, fetched_at: fetchedAtIso, refreshing_at: null });
      // Keep public.fx_reference synced for server RPC rate-range checks
      const rows = QUOTE_CURRENCIES.map((c) => ({ currency: c, per_usd: perUsd[c] }));
      await supabase.from("fx_reference").upsert(rows, { onConflict: "currency" });
    },
    async releaseLock() {
      await supabase.from("fx_rates").update({ refreshing_at: null }).eq("id", 1);
    },
  };

  DenoRef.serve((req: Request) =>
    handleGetRates(req, {
      repo,
      fetchProvider: async () => (await fetchFromTwelveData(tdKey)) || (await fetchFromFallbackCurrencyApi()),
    })
  );
}
