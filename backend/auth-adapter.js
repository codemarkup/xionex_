/* ==========================================================================
   Xionex Auth Adapter (/backend/auth-adapter.js)
   - Real Supabase Auth signUp, signIn, signOut, getSession, onAuthChange
   - Maps Supabase error codes to existing fix-oriented UI messages
   - Never logs, stores, or hashes passwords locally
   ========================================================================== */

import { getSupabaseClient } from "./supabase-client.js";
import { getProfile } from "./profile-adapter.js";
import { recordSignIn } from "./notifications-adapter.js";

const WRONG_CREDENTIALS_MSG =
  "Email or password doesn't match. Check them, or reset your password.";

function isNetworkFailure(err) {
  if (!navigator.onLine) return true;
  const msg = String((err && err.message) || err || "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("load failed") ||
    msg.includes("err_internet_disconnected")
  );
}

function mapSignUpError(error) {
  if (isNetworkFailure(error)) {
    return {
      code: "NETWORK_ERROR",
      message: "You appear to be offline. Check your connection and try again.",
    };
  }
  const errCode = String((error && error.code) || "").toLowerCase();
  const msg = String((error && error.message) || "").toLowerCase();

  if (
    errCode === "user_already_exists" ||
    msg.includes("already registered") ||
    msg.includes("already exists")
  ) {
    return {
      code: "DUPLICATE_EMAIL",
      message: "This email already has an account. Sign in instead.",
    };
  }
  if (errCode === "over_request_rate_limit" || msg.includes("rate limit") || error.status === 429) {
    return {
      code: "RATE_LIMIT",
      message: "Too many attempts. Try again in a minute.",
    };
  }
  if (errCode === "weak_password" || msg.includes("password")) {
    return {
      code: "WEAK_PASSWORD",
      message:
        "Choose a stronger password: use at least 8 characters with uppercase, lowercase, a number, and a symbol.",
    };
  }
  return {
    code: errCode || "SIGNUP_FAILED",
    message: "We couldn't create your account right now. Please review your details and try again.",
  };
}

function mapSignInError(error) {
  if (isNetworkFailure(error)) {
    return {
      code: "NETWORK_ERROR",
      message: "You appear to be offline. Check your connection and try again.",
    };
  }
  const errCode = String((error && error.code) || "").toLowerCase();
  const msg = String((error && error.message) || "").toLowerCase();

  if (errCode === "over_request_rate_limit" || msg.includes("rate limit") || error.status === 429) {
    return {
      code: "RATE_LIMIT",
      message: "Too many attempts. Try again in a minute.",
    };
  }
  if (
    errCode === "invalid_credentials" ||
    msg.includes("invalid login credentials") ||
    msg.includes("email not confirmed")
  ) {
    return {
      code: "INVALID_CREDENTIALS",
      message: WRONG_CREDENTIALS_MSG,
    };
  }
  return {
    code: errCode || "SIGNIN_FAILED",
    message: WRONG_CREDENTIALS_MSG,
  };
}

async function fetchProfileWithRetry(userId) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await getProfile(userId);
    if (res.ok && res.profile && res.profile.xionex_id) return res.profile;
    if (attempt < 3) {
      await new Promise((r) => window.setTimeout(r, 250));
    }
  }
  const last = await getProfile(userId);
  return last.ok ? last.profile : null;
}

export async function signUp({ email, password, data }) {
  try {
    const client = await getSupabaseClient();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const { data: resData, error } = await client.auth.signUp({
      email: cleanEmail,
      password,
      options: { data: data || {} },
    });

    if (error) {
      return { ok: false, ...mapSignUpError(error) };
    }

    // Supabase returns empty identities array when email already exists with enumeration protection
    if (
      resData &&
      resData.user &&
      Array.isArray(resData.user.identities) &&
      resData.user.identities.length === 0
    ) {
      return {
        ok: false,
        code: "DUPLICATE_EMAIL",
        message: "This email already has an account. Sign in instead.",
      };
    }

    const user = resData && resData.user;
    let profile = null;
    if (user && user.id && resData.session) {
      profile = await fetchProfileWithRetry(user.id);
    }

    return {
      ok: true,
      user,
      session: resData ? resData.session : null,
      profile,
    };
  } catch (err) {
    return { ok: false, ...mapSignUpError(err) };
  }
}

export async function signIn(email, password) {
  try {
    const client = await getSupabaseClient();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      return { ok: false, ...mapSignInError(error) };
    }

    const user = data && data.user;
    const profile = user && user.id ? await fetchProfileWithRetry(user.id) : null;
    recordSignIn().catch(() => {});
    return {
      ok: true,
      user,
      session: data ? data.session : null,
      profile,
    };
  } catch (err) {
    return { ok: false, ...mapSignInError(err) };
  }
}

export async function signOut() {
  try {
    const client = await getSupabaseClient();
    const { error } = await client.auth.signOut();
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Sign out failed." };
  }
}

export async function getSession() {
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error) {
      return {
        ok: false,
        code: isNetworkFailure(error) ? "NETWORK_ERROR" : error.code || "SESSION_ERROR",
        session: null,
        user: null,
        profile: null,
      };
    }
    const session = data && data.session ? data.session : null;
    const user = session ? session.user : null;
    const profile = user && user.id ? await fetchProfileWithRetry(user.id) : null;
    return { ok: true, session, user, profile };
  } catch (err) {
    return {
      ok: false,
      code: isNetworkFailure(err) ? "NETWORK_ERROR" : "SESSION_ERROR",
      session: null,
      user: null,
      profile: null,
    };
  }
}

export function onAuthChange(callback) {
  let subscription = null;
  let unsubscribed = false;

  getSupabaseClient()
    .then((client) => {
      if (unsubscribed) return;
      const { data } = client.auth.onAuthStateChange((event, session) => {
        try {
          callback(event, session);
        } catch (err) {
          console.error("[XionexBackend] onAuthChange listener error:", err);
        }
      });
      subscription = data && data.subscription;
    })
    .catch(() => {});

  return () => {
    unsubscribed = true;
    if (subscription && typeof subscription.unsubscribe === "function") {
      subscription.unsubscribe();
    }
  };
}
