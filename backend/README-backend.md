# Xionex Supabase Backend (`/backend`)

Isolated Supabase Auth & `public.profiles` integration for local development.
- `config.js`: Supabase URL, publishable key, `SEED_DEMO_FINANCIAL_DATA`, and `USE_SUPABASE` (auto-enabled ONLY on `localhost`/`127.0.0.1`; always `false` on Vercel or any other host).
- `vendor/supabase.js`: Pinned `@supabase/supabase-js@2.49.1` UMD build (skipped completely when disabled).
- `supabase-client.js`, `auth-adapter.js`, `profile-adapter.js`, `boot.js`: Exposes `window.XionexBackend`.

## Turning it off
- Append `?backend=off` on localhost, or set `USE_SUPABASE = false` in `config.js`.
- Deployed hosts (`*.vercel.app`) stay 100% in pure-frontend localStorage mode with zero Supabase requests.

## Frontend hooks (`// BACKEND HOOK` / `<!-- BACKEND HOOK -->`)
- HTML (`login.html`, `signup.html`, and all 7 app pages): `<script type="module" src="./backend/boot.js"></script>`.
- `js/auth.js`: `signIn`, `registerUser`, `runDuplicateEmailCheck`, demo fill button, and offline error mapping.
- `js/store.js`: `userKey`, `setSession`, `ensureUserSeeded`, `hydrateFromBackendProfile`, `updateProfile`.
- `js/app.js`: `enforceSessionGuard`, `performSignOut`, `onAuthChange` cross-tab listener.
