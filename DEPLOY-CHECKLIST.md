# Xionex Pre-Deployment & Viva Checklist

## 1. Files Modified / Added for Production Switch
- `backend/config.js` — Exact `ALLOWED_BACKEND_HOSTS = ["localhost", "127.0.0.1", "xionex.vercel.app"]` (no wildcards), session-persisted `?backend=off` / `?backend=on` safety net.
- `js/config/rates-config.js` — Gates `TWELVE_DATA_KEY` to `""` in backend mode (rates come exclusively from `RATES_EDGE_URL`, falling back to jsDelivr then pages.dev); gates `RATES_EDGE_URL` to `""` in non-backend mode (zero Supabase calls off allowed hosts).
- `vercel.json` — Security headers (`Content-Security-Policy-Report-Only`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `X-Frame-Options: DENY`) and `Cache-Control` (`no-cache` for HTML, `immutable` for `/backend/vendor/*` and `/js/vendor/*`).
- `DEPLOY-CHECKLIST.md` — This deployment and viva runbook.

## 2. Final `ALLOWED_BACKEND_HOSTS`
```js
export const ALLOWED_BACKEND_HOSTS = ["localhost", "127.0.0.1", "xionex.vercel.app"];
```
- **Exact matches only**: Vercel preview URLs (`*-*.vercel.app`) and any other domain automatically run in pure-frontend `localStorage` mode with zero `supabase.co` requests and without downloading `/backend/vendor/supabase.js`.

## 3. Required Supabase Dashboard Settings
1. **Authentication → URL Configuration**:
   - **Site URL**: `https://xionex.vercel.app`
   - **Redirect URLs**:
     - `https://xionex.vercel.app/**`
     - `http://localhost:4173/**`
2. **Authentication → Providers → Email**:
   - **Confirm email**: OFF (for instant viva signup/login flow) — or ON only if SMTP is configured.
   - **Minimum password length**: 8+ characters (matches client validation: upper, lower, number, symbol).
3. **Edge Functions → `get-rates`**:
   - **Secret**: `TWELVE_DATA_KEY` set in Supabase Edge Function Secrets (never exposed to browser in backend mode).
   - **JWT Verification**: **OFF** (public reference rate endpoint called with publishable `apikey` header).
   - **Verify server-side 1-hour cache**: ensure `get-rates` returns the cached `fetchedAt` timestamp within 1 hour instead of re-calling Twelve Data on every request.

## 4. Required Vercel Project Settings
- **Framework Preset**: `Other`
- **Build Command**: *(empty / none — static HTML/CSS/JS)*
- **Output Directory**: `.` *(project root)*
- **Environment Variables**: *(none required — only the public Supabase URL and publishable key live in `backend/config.js`)*

## 5. 30-Second Rollback Plan
1. **Instant browser safety net (0 seconds)**: Append `?backend=off` to any URL (e.g., `https://xionex.vercel.app/?backend=off`). This disables Supabase for the entire browser session (`sessionStorage`) and runs Xionex in 100% pure-frontend `localStorage` mode with zero network dependencies. Append `?backend=on` to re-enable.
2. **Vercel instant rollback (< 30 seconds)**: Vercel Dashboard → Project `xionex` → **Deployments** → click `...` on the previous known-good deployment → **Promote to Production**.

## 6. Viva Safety Plan
- Pre-create two verified test accounts on `https://xionex.vercel.app` before the viva (Account A funded with PKR & USD, Account B ready to receive).
- Keep a backup tab open at `https://xionex.vercel.app/?backend=off` in case venue Wi-Fi blocks Supabase.
- Useful viva debug flags (affect current browser session only; never bypass server checks; `?debug=funds` is disabled in backend mode):
  - `?debug=fail` — forces server-side Failed transaction state with full balance preservation.
  - `?debug=alert` — triggers a rate alert notification on Exchange.
  - `?debug=fast` — accelerates demo verification / closure timers.
  - `?debug=incident` / `?debug=statusfail` — demonstrates Support degraded/error states.
  - `Shift+O` — simulates offline rates banner & cached fallback.
  - `Ctrl+Shift+H` — toggles Evaluator Mode (Nielsen heuristic badges).
