/* ==========================================================================
   Xionex Shared Authentication Module (Simulated)
   - Stores users in localStorage with SHA-256 + per-user random salt
   - Never stores plain-text passwords
   - Simulated 800ms network latency
   - 5-attempt lockout for 30 seconds with live countdown
   - Reuses Xionex.rates and Xionex.ui
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const USERS_KEY = "xionex_auth_users_v1";
  const SESSION_KEY = "xionex_auth_session_v1";
  const REMEMBER_EMAIL_KEY = "xionex_auth_remembered_email";
  const LOCKOUT_KEY = "xionex_auth_lockout_v1";

  const NETWORK_LATENCY_MS = 800;
  const MAX_FAILED_ATTEMPTS = 5;
  const LOCKOUT_DURATION_MS = 30 * 1000;
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  const WRONG_CREDENTIALS_MSG =
    "Email or password doesn't match. Check them, or reset your password.";

  /* ------------------------------------------------------------------------
     1. Crypto Helpers (SHA-256 via Web Crypto API + Per-User Salt)
     ------------------------------------------------------------------------ */
  function generateSalt() {
    const bytes = new Uint8Array(16);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function hashPassword(password, salt) {
    const payload = `${salt}:${password}`;
    if (
      global.crypto &&
      global.crypto.subtle &&
      typeof global.crypto.subtle.digest === "function"
    ) {
      const data = new TextEncoder().encode(payload);
      const digest = await global.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0")
      ).join("");
    }
    throw new Error("Web Crypto SHA-256 requires a secure context (HTTPS or localhost).");
  }

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  /* ------------------------------------------------------------------------
     2. Storage Helpers (Users, Session, Remembered Email, Lockout)
     ------------------------------------------------------------------------ */
  function readUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeUsers(users) {
    try {
      localStorage.setItem(USERS_KEY, JSON.stringify(users));
    } catch {
      // Ignore storage quota restrictions
    }
  }

  function genXidForAuth(users) {
    const existing = (users || []).map((u) => u.xionexId).filter(Boolean);
    if (Xionex.xid && typeof Xionex.xid.generateXid === "function") {
      return Xionex.xid.generateXid(existing);
    }
    let seven = "";
    for (let i = 0; i < 7; i += 1) seven += String(Math.floor(Math.random() * 10));
    if (seven.startsWith("0000")) seven = `4${seven.slice(1)}`;
    let sum = 0;
    for (let i = 0; i < 7; i += 1) {
      let d = Number(seven[6 - i]);
      if (i % 2 === 0) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    const chk = (10 - (sum % 10)) % 10;
    return `XNX-${seven.slice(0, 4)}-${seven.slice(4)}${chk}`;
  }

  async function ensureDemoUser() {
    const users = readUsers();
    const exists = users.some((u) => u.email === "demo@xionex.com");
    if (exists) return;

    const salt = generateSalt();
    const passwordHash = await hashPassword("DemoPass123!", salt);
    users.push({
      email: "demo@xionex.com",
      name: "Demo User",
      xionexId: genXidForAuth(users),
      salt,
      passwordHash,
      createdAt: new Date().toISOString(),
    });
    writeUsers(users);
  }

  async function registerUser(profile) {
    // BACKEND HOOK: real Supabase Auth signUp (no local password hashing or local account creation)
    if (global.XionexBackend && global.XionexBackend.enabled) {
      const ready = await global.XionexBackend.ready;
      if (!ready || !global.XionexBackend.auth) {
        const netErr = new Error("You appear to be offline. Check your connection and try again.");
        netErr.code = "NETWORK_ERROR";
        throw netErr;
      }
      const res = await global.XionexBackend.auth.signUp({
        email: profile.email,
        password: profile.password,
        data: {
          full_name: String(profile.name || "").trim(),
          phone: profile.phone || "",
          cnic: profile.cnic || "",
          dob: profile.dob || "",
          gender: profile.gender || "",
          country: profile.country || "Pakistan",
        },
      });
      if (!res.ok) {
        const err = new Error(res.message || "Unable to create account.");
        err.code = res.code || "SIGNUP_FAILED";
        throw err;
      }
      if (res.profile && Xionex.store && Xionex.store.hydrateFromBackendProfile) {
        Xionex.store.hydrateFromBackendProfile(res.profile);
      }
      const p = res.profile || {};
      return {
        email: p.email || String(profile.email || "").trim().toLowerCase(),
        name: p.full_name || String(profile.name || "").trim(),
        xionexId: p.xionex_id || "",
        phone: p.phone || profile.phone || "",
        country: p.country || profile.country || "Pakistan",
      };
    }

    await ensureDemoUser();
    const normalized = String(profile.email || "").trim().toLowerCase();
    const users = readUsers();
    if (users.some((u) => u.email === normalized)) {
      const err = new Error("This email already has an account.");
      err.code = "DUPLICATE_EMAIL";
      throw err;
    }
    const salt = generateSalt();
    const passwordHash = await hashPassword(profile.password, salt);
    const xionexId = genXidForAuth(users);
    const record = {
      email: normalized,
      name: String(profile.name || "").trim() || normalized.split("@")[0],
      xionexId,
      phone: profile.phone || "",
      cnic: profile.cnic || "",
      dob: profile.dob || "",
      gender: profile.gender || "",
      country: profile.country || "Pakistan",
      salt,
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    users.push(record);
    writeUsers(users);
    return {
      email: record.email,
      name: record.name,
      xionexId: record.xionexId,
      phone: record.phone,
      country: record.country,
    };
  }

  async function isEmailRegistered(email) {
    await ensureDemoUser();
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) return false;
    return readUsers().some((u) => u.email === normalized);
  }

  function getLockoutState() {
    try {
      const raw = localStorage.getItem(LOCKOUT_KEY);
      if (!raw) return { failures: 0, lockedUntil: 0 };
      const parsed = JSON.parse(raw);
      return {
        failures: Number(parsed.failures) || 0,
        lockedUntil: Number(parsed.lockedUntil) || 0,
      };
    } catch {
      return { failures: 0, lockedUntil: 0 };
    }
  }

  function saveLockoutState(state) {
    try {
      localStorage.setItem(LOCKOUT_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage restrictions
    }
  }

  function clearLockoutState() {
    saveLockoutState({ failures: 0, lockedUntil: 0 });
  }

  function getRemainingLockoutSeconds() {
    const { lockedUntil } = getLockoutState();
    const diff = lockedUntil - Date.now();
    if (diff <= 0) return 0;
    return Math.ceil(diff / 1000);
  }

  function recordFailedAttempt() {
    const state = getLockoutState();
    const nextFailures = state.failures + 1;
    if (nextFailures >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = Date.now() + LOCKOUT_DURATION_MS;
      saveLockoutState({ failures: nextFailures, lockedUntil });
      return { locked: true, remainingSeconds: 30, failures: nextFailures };
    }
    saveLockoutState({ failures: nextFailures, lockedUntil: 0 });
    return { locked: false, remainingSeconds: 0, failures: nextFailures };
  }

  function saveSession(user) {
    const payload = {
      email: user.email,
      name: user.name,
      signedInAt: new Date().toISOString(),
      lastActivity: Date.now(),
    };
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
      localStorage.setItem("xionex:session", JSON.stringify(payload));
    } catch {
      // Ignore storage restrictions
    }
  }

  function getSession() {
    try {
      const nsRaw = localStorage.getItem("xionex:session");
      if (nsRaw) return JSON.parse(nsRaw);
      const raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function signOut() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem("xionex:session");
    } catch {
      // Ignore storage restrictions
    }
  }

  function saveRememberedEmail(email, shouldRemember) {
    try {
      if (shouldRemember && email) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim().toLowerCase());
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  function getRememberedEmail() {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || "";
    } catch {
      return "";
    }
  }

  /* ------------------------------------------------------------------------
     3. Simulated Async Sign-In (800ms Latency + SHA-256 Verification)
     ------------------------------------------------------------------------ */
  async function signIn(email, password, rememberMe) {
    // BACKEND HOOK: real Supabase Auth signIn (keeps client-side 5-attempt 30s lockout, never falls back)
    if (global.XionexBackend && global.XionexBackend.enabled) {
      const remaining = getRemainingLockoutSeconds();
      if (remaining > 0) {
        return {
          ok: false,
          code: "LOCKED",
          remainingSeconds: remaining,
          message: `Too many failed sign-in attempts. Wait ${remaining}s before trying again.`,
        };
      }
      const ready = await global.XionexBackend.ready;
      if (!ready || !global.XionexBackend.auth) {
        return {
          ok: false,
          code: "NETWORK_ERROR",
          message: "You appear to be offline. Check your connection and try again.",
        };
      }
      const normalized = String(email || "").trim().toLowerCase();
      const res = await global.XionexBackend.auth.signIn(normalized, password);
      if (!res.ok) {
        if (res.code === "NETWORK_ERROR" || res.code === "RATE_LIMIT") {
          return { ok: false, code: res.code, message: res.message };
        }
        const attempt = recordFailedAttempt();
        if (attempt.locked) {
          return {
            ok: false,
            code: "LOCKED",
            remainingSeconds: attempt.remainingSeconds,
            message: `Too many failed sign-in attempts. Sign-in is locked for ${attempt.remainingSeconds} seconds.`,
          };
        }
        return { ok: false, code: "INVALID_CREDENTIALS", message: WRONG_CREDENTIALS_MSG };
      }

      clearLockoutState();
      saveRememberedEmail(normalized, rememberMe);
      const bp = res.profile || {
        id: res.user && res.user.id,
        email: normalized,
        full_name: (res.user && res.user.user_metadata && res.user.user_metadata.full_name) || normalized.split("@")[0],
      };
      if (Xionex.store && Xionex.store.hydrateFromBackendProfile) {
        Xionex.store.hydrateFromBackendProfile(bp);
      } else {
        saveSession({ email: normalized, name: bp.full_name || normalized.split("@")[0] });
      }
      return { ok: true, user: { email: normalized, name: bp.full_name || normalized.split("@")[0] } };
    }

    await ensureDemoUser();

    const remaining = getRemainingLockoutSeconds();
    if (remaining > 0) {
      return {
        ok: false,
        code: "LOCKED",
        remainingSeconds: remaining,
        message: `Too many failed sign-in attempts. Wait ${remaining}s before trying again.`,
      };
    }

    await delay(NETWORK_LATENCY_MS);

    const normalized = String(email || "").trim().toLowerCase();
    const users = readUsers();
    const user = users.find((u) => u.email === normalized);

    let matched = false;
    if (user && user.salt && user.passwordHash) {
      const candidateHash = await hashPassword(password, user.salt);
      matched = candidateHash === user.passwordHash;
    }

    if (!matched) {
      const attempt = recordFailedAttempt();
      if (attempt.locked) {
        return {
          ok: false,
          code: "LOCKED",
          remainingSeconds: attempt.remainingSeconds,
          message: `Too many failed sign-in attempts. Sign-in is locked for ${attempt.remainingSeconds} seconds.`,
        };
      }
      return {
        ok: false,
        code: "INVALID_CREDENTIALS",
        message: WRONG_CREDENTIALS_MSG,
      };
    }

    clearLockoutState();
    saveRememberedEmail(normalized, rememberMe);
    saveSession({ email: user.email, name: user.name });

    return {
      ok: true,
      user: { email: user.email, name: user.name },
    };
  }

  /* ------------------------------------------------------------------------
     4. Left Panel Frosted Live-Rate Card + 24-Point Sparkline (Reuses rates.js)
     ------------------------------------------------------------------------ */
  function initAuthRateCard() {
    const card = document.querySelector("[data-auth-rate-card]");
    const rateValueEl = document.querySelector("[data-auth-rate-value]");
    const updatedEl = document.querySelector("[data-auth-rate-updated]");
    const statusTextEl = document.querySelector("[data-auth-rate-status]");
    const deltaEl = document.querySelector("[data-auth-rate-delta]");
    const sparkSvg = document.querySelector("[data-auth-sparkline]");
    const flagFromEl = document.querySelector("[data-auth-flag-from]");
    const flagToEl = document.querySelector("[data-auth-flag-to]");
    if (!card || !Xionex.rates) return;

    const usd = Xionex.rates.getCurrency("USD");
    const pkr = Xionex.rates.getCurrency("PKR");
    if (flagFromEl && usd) flagFromEl.innerHTML = usd.flag;
    if (flagToEl && pkr) flagToEl.innerHTML = pkr.flag;

    const arrowUp =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
    const arrowDown =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    const arrowFlat =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>';

    // Seed 24 historical points anchored to the current USD->PKR mid-market rate
    const initialRate = Xionex.rates.getRate("USD", "PKR") || 0;
    const offsets = [
      -0.42, -0.36, -0.45, -0.28, -0.31, -0.19, -0.24, -0.15,
      -0.21, -0.11, -0.06, -0.14, -0.08, -0.02, -0.09, 0.04,
      -0.03, 0.06, 0.02, 0.09, 0.05, 0.08, 0.03, 0,
    ];
    const history = offsets.map((o) => Number((initialRate + o).toFixed(4)));
    let hasAnimatedSpark = false;

    const renderDelta = () => {
      if (!deltaEl) return;
      const first = history[0];
      const latest = history[history.length - 1];
      const pct = first ? ((latest - first) / first) * 100 : 0;
      const dir = pct > 0.005 ? "up" : pct < -0.005 ? "down" : "flat";
      const sign = dir === "up" ? "+" : dir === "down" ? "-" : "";
      const icon = dir === "up" ? arrowUp : dir === "down" ? arrowDown : arrowFlat;

      deltaEl.className = `auth-rate-card__delta${
        dir === "up"
          ? " auth-rate-card__delta--up"
          : dir === "down"
          ? " auth-rate-card__delta--down"
          : ""
      }`;
      deltaEl.innerHTML = `${icon}<span>${sign}${Math.abs(pct).toFixed(2)}% (24h)</span>`;
    };

    const renderRate = (pushPoint) => {
      const rate = Xionex.rates.getRate("USD", "PKR");
      const offline = Xionex.rates.isOffline() || !navigator.onLine;
      card.classList.toggle("is-offline", offline);

      if (rate) {
        if (pushPoint) {
          history.push(rate);
          if (history.length > 24) history.shift();
        }
        if (rateValueEl) {
          rateValueEl.textContent = Xionex.rates.formatRate(rate, "PKR");
        }
      }

      if (statusTextEl) {
        statusTextEl.textContent = offline ? "Offline" : "Reference";
      }

      renderDelta();

      if (sparkSvg && Xionex.fx && typeof Xionex.fx.renderSparkline === "function") {
        Xionex.fx.renderSparkline(sparkSvg, history, !hasAnimatedSpark);
        hasAnimatedSpark = true;
      }
    };

    const renderUpdated = () => {
      if (!updatedEl) return;
      updatedEl.textContent = Xionex.rates.getStatusLabel
        ? Xionex.rates.getStatusLabel()
        : "Updated hourly";
    };

    renderRate(false);
    renderUpdated();
    Xionex.rates.subscribe((eventType) => {
      renderRate(eventType === "update");
      renderUpdated();
    });
  }

  /* ------------------------------------------------------------------------
     5. Login Page Controller
     ------------------------------------------------------------------------ */
  function initLoginPage() {
    const form = document.querySelector("[data-login-form]");
    if (!form) return;

    const emailInput = form.querySelector("[data-login-email]");
    const passwordInput = form.querySelector("[data-login-password]");
    const togglePwBtn = form.querySelector("[data-toggle-password]");
    const rememberCheck = form.querySelector("[data-remember-email]");
    const submitBtn = form.querySelector("[data-login-submit]");
    const spinner = form.querySelector("[data-login-spinner]");
    const submitLabel = form.querySelector("[data-login-submit-label]");

    const emailErrorEl = form.querySelector("[data-email-error]");
    const emailErrorText = form.querySelector("[data-email-error-text]");
    const passwordErrorEl = form.querySelector("[data-password-error]");
    const passwordErrorText = form.querySelector("[data-password-error-text]");
    const capsWarningEl = form.querySelector("[data-caps-warning]");

    const errorSummaryEl = document.querySelector("[data-error-summary]");
    const errorSummaryTitle = document.querySelector("[data-error-summary-title]");
    const errorSummaryText = document.querySelector("[data-error-summary-text]");
    const lockoutBannerEl = document.querySelector("[data-lockout-banner]");
    const lockoutTextEl = document.querySelector("[data-lockout-text]");
    const offlineBannerEl = document.querySelector("[data-offline-banner]");
    const successBannerEl = document.querySelector("[data-signin-success]");
    const forgotLink = form.querySelector("[data-forgot-password]");
    const fillDemoBtn = document.querySelector("[data-fill-demo]");

    let emailDirty = false;
    let emailTouched = false;
    let hasSubmitted = false;
    let isSubmitting = false;
    let lockoutTimer = null;

    // Seed demo user in background
    ensureDemoUser().catch(() => {});

    // Display redirect notice if redirected from dashboard session guard
    try {
      const notice = sessionStorage.getItem("xionex:auth_notice");
      if (notice) {
        sessionStorage.removeItem("xionex:auth_notice");
        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Sign in required",
            message: notice,
            variant: "warning",
            duration: 4500,
          });
        }
      }
    } catch {
      // Ignore storage restrictions
    }

    // Ensure pristine fields never show errors on page load
    emailInput.classList.remove("is-error");
    emailInput.removeAttribute("aria-invalid");
    if (emailErrorEl) emailErrorEl.hidden = true;
    passwordInput.classList.remove("is-error");
    passwordInput.removeAttribute("aria-invalid");
    if (passwordErrorEl) passwordErrorEl.hidden = true;

    // H6: Restore remembered email ONLY (never password)
    const remembered = getRememberedEmail();
    if (remembered && emailInput) {
      emailInput.value = remembered;
      if (rememberCheck) rememberCheck.checked = true;
    }

    // H1: Offline banner via navigator.onLine
    const updateOnlineStatus = () => {
      if (!offlineBannerEl) return;
      offlineBannerEl.hidden = navigator.onLine;
    };
    window.addEventListener("online", updateOnlineStatus);
    window.addEventListener("offline", updateOnlineStatus);
    updateOnlineStatus();

    // H3: Esc clears focus from open tooltips
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        const active = document.activeElement;
        if (active && active.hasAttribute("data-tooltip")) {
          active.blur();
        }
      }
    });

    // H3: Show/hide password toggle with aria-label & aria-pressed
    if (togglePwBtn && passwordInput) {
      const eyeOpen =
        '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>';
      const eyeOff =
        '<path d="M10.6 10.6a2 2 0 1 0 2.8 2.8"></path><path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a18.2 18.2 0 0 1-3.2 4.3"></path><path d="M6.6 6.6A17.8 17.8 0 0 0 2 12s3.5 7 10 7c1.6 0 3.1-.4 4.4-1"></path><path d="M2 2l20 20"></path>';

      togglePwBtn.addEventListener("click", () => {
        const showing = passwordInput.type === "text";
        passwordInput.type = showing ? "password" : "text";
        togglePwBtn.setAttribute("aria-pressed", String(!showing));
        togglePwBtn.setAttribute(
          "aria-label",
          showing ? "Show password" : "Hide password"
        );
        const svg = togglePwBtn.querySelector("svg");
        if (svg) svg.innerHTML = showing ? eyeOpen : eyeOff;
      });
    }

    // H1: Caps Lock warning on password field
    const checkCapsLock = (event) => {
      if (!capsWarningEl || typeof event.getModifierState !== "function") return;
      capsWarningEl.hidden = !event.getModifierState("CapsLock");
    };
    if (passwordInput) {
      passwordInput.addEventListener("keydown", checkCapsLock);
      passwordInput.addEventListener("keyup", checkCapsLock);
      passwordInput.addEventListener("blur", () => {
        if (capsWarningEl) capsWarningEl.hidden = true;
      });
    }

    // Inline field error helpers
    const setEmailError = (msg) => {
      const hasErr = Boolean(msg);
      emailInput.classList.toggle("is-error", hasErr);
      emailInput.setAttribute("aria-invalid", String(hasErr));
      if (emailErrorEl) emailErrorEl.hidden = !hasErr;
      if (emailErrorText) emailErrorText.textContent = msg || "";
    };

    const setPasswordError = (msg) => {
      const hasErr = Boolean(msg);
      passwordInput.classList.toggle("is-error", hasErr);
      passwordInput.setAttribute("aria-invalid", String(hasErr));
      if (passwordErrorEl) passwordErrorEl.hidden = !hasErr;
      if (passwordErrorText) passwordErrorText.textContent = msg || "";
    };

    const showErrorSummary = (title, message) => {
      if (!errorSummaryEl) return;
      if (errorSummaryTitle) errorSummaryTitle.textContent = title;
      if (errorSummaryText) errorSummaryText.textContent = message;
      errorSummaryEl.hidden = false;
      errorSummaryEl.focus();
    };

    const hideErrorSummary = () => {
      if (errorSummaryEl) errorSummaryEl.hidden = true;
    };

    // H5: Email format validation
    const validateEmailField = () => {
      const val = emailInput.value.trim();
      if (!val) {
        setEmailError("Enter your email address (for example, name@domain.com).");
        return false;
      }
      if (!val.includes("@")) {
        setEmailError("Include an '@' in your email address (for example, name@domain.com).");
        return false;
      }
      if (!EMAIL_REGEX.test(val)) {
        setEmailError("Enter a complete email address like name@domain.com.");
        return false;
      }
      setEmailError("");
      return true;
    };

    const validatePasswordField = () => {
      if (!passwordInput.value) {
        setPasswordError("Enter your password to sign in.");
        return false;
      }
      setPasswordError("");
      return true;
    };

    // Validate email on blur (never on a pristine field or window blur) and while typing after first blur (H5)
    emailInput.addEventListener("blur", () => {
      // Ignore browser window/tab blur while autofocused
      if (document.activeElement === emailInput) return;
      // Never show an error on a completely pristine empty field
      if (!emailDirty && !hasSubmitted && !emailInput.value.trim()) return;

      emailTouched = true;
      validateEmailField();
    });

    emailInput.addEventListener("input", () => {
      emailDirty = true;
      if (emailTouched) validateEmailField();
    });

    passwordInput.addEventListener("input", () => {
      if (passwordInput.value) setPasswordError("");
    });

    // Ghost "Use demo account" button — fills credentials and announces with a toast
    if (fillDemoBtn) {
      fillDemoBtn.addEventListener("click", async () => {
        // BACKEND HOOK: in Supabase mode sign in real demo user without seeding local accounts
        const supaOn = Boolean(global.XionexBackend && global.XionexBackend.enabled);
        if (!supaOn) await ensureDemoUser().catch(() => {});
        emailInput.value = "demo@xionex.com";
        passwordInput.value = "DemoPass123!";
        emailDirty = true;
        emailTouched = true;
        setEmailError("");
        setPasswordError("");
        hideErrorSummary();

        if (supaOn && form && typeof form.requestSubmit === "function") {
          form.requestSubmit();
          return;
        }

        if (submitBtn && !submitBtn.disabled) {
          submitBtn.focus();
        }

        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Demo account filled",
            message: "Loaded demo@xionex.com. Press Sign in to continue.",
            variant: "accent",
            duration: 3600,
          });
        }
      });
    }

    // Lockout countdown ticker (H1, H9)
    const syncLockoutUI = () => {
      const remaining = getRemainingLockoutSeconds();
      if (remaining > 0) {
        if (lockoutBannerEl) lockoutBannerEl.hidden = false;
        if (lockoutTextEl) {
          lockoutTextEl.textContent = `Too many failed sign-in attempts. Wait ${remaining}s before trying again.`;
        }
        submitBtn.disabled = true;
        if (submitLabel && !isSubmitting) {
          submitLabel.textContent = `Locked (${remaining}s)`;
        }
        if (!lockoutTimer) {
          lockoutTimer = window.setInterval(syncLockoutUI, 1000);
        }
      } else {
        if (lockoutTimer) {
          window.clearInterval(lockoutTimer);
          lockoutTimer = null;
        }
        if (getLockoutState().lockedUntil > 0) {
          clearLockoutState();
        }
        if (lockoutBannerEl) lockoutBannerEl.hidden = true;
        if (!isSubmitting) {
          submitBtn.disabled = false;
          if (submitLabel) submitLabel.textContent = "Sign in";
        }
      }
    };

    syncLockoutUI();

    // H10: Forgot password link helpful feedback in demo mode
    if (forgotLink) {
      forgotLink.addEventListener("click", (event) => {
        event.preventDefault();
        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Demo password reset",
            message:
              "Demo credentials: demo@xionex.com / DemoPass123!. No real emails are sent in demo mode.",
            variant: "neutral",
            duration: 5000,
          });
        }
      });
    }

    // Form submit (H1, H5, H7, H9)
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (isSubmitting) return;

      const remaining = getRemainingLockoutSeconds();
      if (remaining > 0) {
        syncLockoutUI();
        showErrorSummary(
          "Sign-in temporarily locked",
          `Too many failed attempts. Please wait ${remaining} seconds and try again.`
        );
        return;
      }

      emailTouched = true;
      hasSubmitted = true;
      const emailOk = validateEmailField();
      const passwordOk = validatePasswordField();

      if (!emailOk || !passwordOk) {
        const msg = !emailOk
          ? "Check your email address and try again."
          : "Enter your password to continue.";
        showErrorSummary("Please fix the highlighted fields", msg);
        return;
      }

      hideErrorSummary();
      isSubmitting = true;
      submitBtn.disabled = true;
      submitBtn.classList.add("is-loading");
      if (spinner) spinner.hidden = false;
      if (submitLabel) submitLabel.textContent = "Signing in…";

      try {
        const result = await signIn(
          emailInput.value,
          passwordInput.value,
          Boolean(rememberCheck && rememberCheck.checked)
        );

        if (!result.ok) {
          isSubmitting = false;
          submitBtn.classList.remove("is-loading");
          if (spinner) spinner.hidden = true;

          if (result.code === "LOCKED") {
            syncLockoutUI();
            showErrorSummary("Sign-in temporarily locked", result.message);
          } else {
            submitBtn.disabled = false;
            if (submitLabel) submitLabel.textContent = "Sign in";
            showErrorSummary("Could not sign in", result.message);
          }
          return;
        }

        // Brief "Signed in" success state before redirect to dashboard.html
        if (spinner) spinner.hidden = true;
        if (submitLabel) submitLabel.textContent = "Signed in";
        if (successBannerEl) successBannerEl.hidden = false;

        window.setTimeout(() => {
          window.location.href = "./dashboard.html";
        }, 650);
      } catch (err) {
        isSubmitting = false;
        submitBtn.disabled = false;
        submitBtn.classList.remove("is-loading");
        if (spinner) spinner.hidden = true;
        if (submitLabel) submitLabel.textContent = "Sign in";
        showErrorSummary(
          "Unable to sign in",
          err && err.message ? err.message : "Something went wrong. Please try again."
        );
      }
    });
  }

  /* ------------------------------------------------------------------------
     6. 3-Step Signup Page Controller (signup.html)
     ------------------------------------------------------------------------ */
  const SIGNUP_DRAFT_KEY = "xionex_signup_draft_v1";
  const SIGNUP_LATENCY_MS = 1000;

  const DIAL_CODES = [
    { code: "+92", country: "Pakistan", currency: "PKR", example: "300 1234567" },
    { code: "+971", country: "United Arab Emirates", currency: "AED", example: "50 1234567" },
    { code: "+44", country: "United Kingdom", currency: "GBP", example: "7700 900123" },
    { code: "+1", country: "United States", currency: "USD", example: "415 5550192" },
    { code: "+966", country: "Saudi Arabia", currency: "SAR", example: "55 1234567" },
    { code: "+49", country: "Germany", currency: "EUR", example: "151 23456789" },
    { code: "+1", country: "Canada", currency: "CAD", example: "416 5550192" },
  ];

  const COUNTRIES = [
    "Pakistan",
    "United Arab Emirates",
    "United Kingdom",
    "United States",
    "Saudi Arabia",
    "Canada",
    "Germany",
    "France",
    "Netherlands",
    "China",
    "Singapore",
    "Australia",
    "Qatar",
    "Bahrain",
    "Oman",
    "Turkey",
    "Malaysia",
  ];

  const STEP_META = {
    1: { label: "Account", fields: ["fullName", "email", "phone"] },
    2: { label: "Identity", fields: ["cnic", "dob", "gender", "country"] },
    3: { label: "Security", fields: ["password", "confirmPassword", "terms"] },
  };

  function formatPhoneDigits(digits, dialCode) {
    const clean = String(digits || "").replace(/\D/g, "");
    if (dialCode === "+92") {
      // Strip optional leading 0 for Pakistani mobile (0300 -> 300)
      const normalized = clean.startsWith("0") ? clean.slice(1) : clean;
      const capped = normalized.slice(0, 10);
      if (capped.length <= 3) return capped;
      return `${capped.slice(0, 3)} ${capped.slice(3)}`;
    }
    const capped = clean.slice(0, 12);
    if (capped.length <= 3) return capped;
    if (capped.length <= 7) return `${capped.slice(0, 3)} ${capped.slice(3)}`;
    return `${capped.slice(0, 3)} ${capped.slice(3, 7)} ${capped.slice(7)}`;
  }

  function formatCnicDigits(raw) {
    const digits = String(raw || "").replace(/\D/g, "").slice(0, 13);
    if (digits.length <= 5) return digits;
    if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
    return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
  }

  function getMaxAdultDobIso() {
    const now = new Date();
    const y = now.getFullYear() - 18;
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function isAtLeast18(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
    const [y, m, d] = isoDate.split("-").map(Number);
    const dob = new Date(y, m - 1, d);
    if (Number.isNaN(dob.getTime())) return false;
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age -= 1;
    }
    return age >= 18 && age <= 120;
  }

  function evaluatePassword(pw) {
    const val = String(pw || "");
    const rules = {
      length: val.length >= 8,
      case: /[a-z]/.test(val) && /[A-Z]/.test(val),
      number: /\d/.test(val),
      symbol: /[^A-Za-z0-9]/.test(val),
    };
    const score = Object.values(rules).filter(Boolean).length;
    const levels = [
      { label: "Not set", cls: "" },
      { label: "Weak", cls: "weak" },
      { label: "Fair", cls: "fair" },
      { label: "Good", cls: "good" },
      { label: "Strong", cls: "strong" },
    ];
    return {
      rules,
      score,
      valid: score === 4,
      level: val.length === 0 ? levels[0] : levels[Math.max(1, score)],
    };
  }

  function initSignupPage() {
    const form = document.querySelector("[data-signup-form]");
    if (!form) return;

    const flowEl = document.querySelector("[data-signup-flow]");
    const successEl = document.querySelector("[data-signup-success]");
    const scrollBox = document.querySelector("[data-signup-scroll]");
    const stepCaption = document.querySelector("[data-step-caption]");
    const clearBtn = document.querySelector("[data-clear-form]");
    const offlineBannerEl = document.querySelector("[data-offline-banner]");
    const summaryEl = document.querySelector("[data-signup-error-summary]");
    const summaryTitle = document.querySelector("[data-signup-summary-title]");
    const summaryText = document.querySelector("[data-signup-summary-text]");

    const backBtn = form.querySelector("[data-step-back]");
    const nextBtn = form.querySelector("[data-step-next]");
    const nextLabel = form.querySelector("[data-step-next-label]");
    const spinner = form.querySelector("[data-signup-spinner]");
    const continueHint = form.querySelector("[data-continue-hint]");
    const emailCheckingEl = form.querySelector("[data-email-checking]");

    const cardPreviewName = document.querySelector("[data-card-preview-name]");
    const cardMemberSince = document.querySelector("[data-card-member-since]");
    const setupProgressText = document.querySelector("[data-setup-progress-text]");

    // Field elements map
    const inputs = {
      fullName: form.querySelector('[data-field="fullName"]'),
      email: form.querySelector('[data-field="email"]'),
      phone: form.querySelector('[data-field="phone"]'),
      cnic: form.querySelector('[data-field="cnic"]'),
      dob: form.querySelector('[data-field="dob"]'),
      gender: form.querySelector('[data-field="gender"]'),
      country: form.querySelector('[data-field="country"]'),
      password: form.querySelector('[data-field="password"]'),
      confirmPassword: form.querySelector('[data-field="confirmPassword"]'),
      terms: form.querySelector('[data-field="terms"]'),
    };

    // Comboboxes
    const dialTrigger = form.querySelector("[data-dial-trigger]");
    const dialMenu = form.querySelector("[data-dial-menu]");
    const dialList = form.querySelector("[data-dial-list]");
    const dialFlagEl = form.querySelector("[data-dial-flag]");
    const dialCodeEl = form.querySelector("[data-dial-code]");

    const countryTrigger = form.querySelector("[data-country-trigger]");
    const countryMenu = form.querySelector("[data-country-menu]");
    const countrySearch = form.querySelector("[data-country-search]");
    const countryList = form.querySelector("[data-country-list]");
    const countryDisplay = form.querySelector("[data-country-display]");

    // Form state (passwords NEVER stored in sessionStorage)
    const state = {
      step: 1,
      dialCode: "+92",
      fullName: "",
      email: "",
      phone: "",
      cnic: "",
      dob: "",
      gender: "",
      country: "Pakistan",
      password: "",
      confirmPassword: "",
      terms: false,
      emailDuplicate: false,
      emailChecking: false,
    };

    const dirty = {};
    const errored = {};
    let isSubmitting = false;
    let emailCheckSeq = 0;

    // Seed demo user in background so duplicate-email check works against demo@xionex.com
    ensureDemoUser().catch(() => {});

    // Set "MEMBER SINCE" to current month/year on the 3D live preview card
    if (cardMemberSince) {
      const now = new Date();
      const month = now.toLocaleString("en-US", { month: "short" }).toUpperCase();
      cardMemberSince.textContent = `${month} ${now.getFullYear()}`;
    }

    // Set 18+ max date on DOB input (H5)
    if (inputs.dob) {
      inputs.dob.setAttribute("max", getMaxAdultDobIso());
    }

    // Offline banner via navigator.onLine (H1)
    const syncOnline = () => {
      if (offlineBannerEl) offlineBannerEl.hidden = navigator.onLine;
    };
    window.addEventListener("online", syncOnline);
    window.addEventListener("offline", syncOnline);
    syncOnline();

    /* ----------------------------------------------------------------------
       Draft Persistence (sessionStorage — NEVER stores passwords)
       ---------------------------------------------------------------------- */
    function saveDraft() {
      try {
        sessionStorage.setItem(
          SIGNUP_DRAFT_KEY,
          JSON.stringify({
            step: state.step,
            dialCode: state.dialCode,
            fullName: state.fullName,
            email: state.email,
            phone: state.phone,
            cnic: state.cnic,
            dob: state.dob,
            gender: state.gender,
            country: state.country,
            terms: state.terms,
          })
        );
      } catch {
        // Ignore storage restrictions
      }
    }

    function clearDraft() {
      try {
        sessionStorage.removeItem(SIGNUP_DRAFT_KEY);
      } catch {
        // Ignore storage restrictions
      }
    }

    function loadDraft() {
      try {
        const raw = sessionStorage.getItem(SIGNUP_DRAFT_KEY);
        if (!raw) return false;
        const saved = JSON.parse(raw);
        if (!saved || typeof saved !== "object") return false;
        const hasAnyValue = Boolean(
          saved.fullName || saved.email || saved.phone || saved.cnic || saved.dob || saved.gender
        );
        if (!hasAnyValue) return false;

        state.step = [1, 2, 3].includes(saved.step) ? saved.step : 1;
        state.dialCode = DIAL_CODES.some((d) => d.code === saved.dialCode) ? saved.dialCode : "+92";
        state.fullName = typeof saved.fullName === "string" ? saved.fullName : "";
        state.email = typeof saved.email === "string" ? saved.email : "";
        state.phone = typeof saved.phone === "string" ? saved.phone : "";
        state.cnic = typeof saved.cnic === "string" ? saved.cnic : "";
        state.dob = typeof saved.dob === "string" ? saved.dob : "";
        state.gender = typeof saved.gender === "string" ? saved.gender : "";
        state.country = COUNTRIES.includes(saved.country) ? saved.country : "Pakistan";
        state.terms = Boolean(saved.terms);
        return true;
      } catch {
        return false;
      }
    }

    /* ----------------------------------------------------------------------
       Error Helpers (Never on pristine fields!)
       ---------------------------------------------------------------------- */
    function setFieldError(name, message, isHtml) {
      const errWrap = form.querySelector(`[data-error="${name}"]`);
      const errText = form.querySelector(`[data-error-text="${name}"]`);
      const el = name === "country" ? countryTrigger : inputs[name];
      const hasErr = Boolean(message);

      if (el) {
        el.classList.toggle("is-error", hasErr);
        if (hasErr) {
          el.setAttribute("aria-invalid", "true");
        } else {
          el.removeAttribute("aria-invalid");
        }
      }

      if (errWrap) errWrap.hidden = !hasErr;
      if (errText) {
        if (isHtml) {
          errText.innerHTML = message || "";
        } else {
          errText.textContent = message || "";
        }
      }
    }

    function hideErrorSummary() {
      if (summaryEl) summaryEl.hidden = true;
    }

    function showErrorSummary(title, text) {
      if (!summaryEl) return;
      if (summaryTitle) summaryTitle.textContent = title;
      if (summaryText) summaryText.textContent = text;
      summaryEl.hidden = false;
    }

    /* ----------------------------------------------------------------------
       Validation Rules per Field (Actionable H9 messages)
       ---------------------------------------------------------------------- */
    function getFieldError(name) {
      switch (name) {
        case "fullName": {
          const v = state.fullName.trim();
          if (!v) return { msg: "Enter your full legal name." };
          if (v.length < 2) return { msg: "Enter at least 2 characters for your full name." };
          return { msg: "" };
        }
        case "email": {
          const v = state.email.trim();
          if (!v) return { msg: "Enter your email address (for example, name@domain.com)." };
          if (!v.includes("@")) return { msg: "Include an '@' in your email address (name@domain.com)." };
          if (!EMAIL_REGEX.test(v)) return { msg: "Enter a valid email like name@domain.com." };
          if (state.emailDuplicate) {
            return {
              msg: 'This email already has an account. <a class="auth-link" href="./login.html">Sign in instead.</a>',
              isHtml: true,
            };
          }
          return { msg: "" };
        }
        case "phone": {
          const digits = state.phone.replace(/\D/g, "");
          if (!digits) return { msg: "Enter your mobile number." };
          if (state.dialCode === "+92") {
            if (digits.length !== 10) {
              return { msg: `Pakistani mobile needs 10 digits (3XX XXXXXXX). You've entered ${digits.length}.` };
            }
            if (!digits.startsWith("3")) {
              return { msg: "Pakistani mobile numbers start with 3 (for example, 300 1234567)." };
            }
          } else if (digits.length < 7) {
            return { msg: `Phone number needs at least 7 digits. You've entered ${digits.length}.` };
          }
          return { msg: "" };
        }
        case "cnic": {
          const digits = state.cnic.replace(/\D/g, "");
          if (!digits) return { msg: "Enter your 13-digit CNIC (00000-0000000-0)." };
          if (digits.length !== 13) {
            return { msg: `CNIC needs 13 digits. You've entered ${digits.length}.` };
          }
          return { msg: "" };
        }
        case "dob": {
          if (!state.dob) return { msg: "Select your date of birth." };
          if (!isAtLeast18(state.dob)) {
            return { msg: "You must be at least 18 years old to open a Xionex wallet." };
          }
          return { msg: "" };
        }
        case "gender": {
          if (!state.gender) return { msg: "Select an option to continue." };
          return { msg: "" };
        }
        case "country": {
          if (!state.country || !COUNTRIES.includes(state.country)) {
            return { msg: "Select your country of residence from the list." };
          }
          return { msg: "" };
        }
        case "password": {
          if (!state.password) return { msg: "Create a password that meets all four rules above." };
          const check = evaluatePassword(state.password);
          if (!check.valid) {
            return { msg: "Use 8+ characters with upper & lowercase letters, a number, and a symbol." };
          }
          return { msg: "" };
        }
        case "confirmPassword": {
          if (!state.confirmPassword) return { msg: "Re-enter your password to confirm it matches." };
          if (state.confirmPassword !== state.password) {
            return { msg: "Passwords don't match. Re-enter the exact same password." };
          }
          return { msg: "" };
        }
        case "terms": {
          if (!state.terms) return { msg: "Accept the Terms of Service and Privacy Policy to continue." };
          return { msg: "" };
        }
        default:
          return { msg: "" };
      }
    }

    function validateField(name, showUI) {
      const res = getFieldError(name);
      if (showUI) {
        if (res.msg) errored[name] = true;
        setFieldError(name, res.msg, res.isHtml);
      }
      return !res.msg;
    }

    function isStepValid(stepNum) {
      const fields = STEP_META[stepNum].fields;
      if (stepNum === 1 && state.emailChecking) return false;
      return fields.every((f) => !getFieldError(f).msg);
    }

    /* ----------------------------------------------------------------------
       Live Previews, Strength Meter, Stepper & Setup Checklist Sync
       ---------------------------------------------------------------------- */
    const checkSvg =
      '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>';
    const dotSvg =
      '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg>';

    function syncLiveCardPreview() {
      if (!cardPreviewName) return;
      const clean = state.fullName.trim().toUpperCase();
      cardPreviewName.textContent = clean ? clean.slice(0, 22) : "YOUR NAME";
    }

    function syncSetupChecklist() {
      let doneCount = 0;
      [1, 2, 3].forEach((stepNum) => {
        const done = isStepValid(stepNum);
        if (done) doneCount += 1;
        const item = document.querySelector(`[data-setup-item="${stepNum}"]`);
        const iconSlot = document.querySelector(`[data-setup-icon="${stepNum}"]`);
        const statusSlot = document.querySelector(`[data-setup-status="${stepNum}"]`);
        if (item) item.classList.toggle("is-done", done);
        if (iconSlot) iconSlot.innerHTML = done ? checkSvg : dotSvg;
        if (statusSlot) statusSlot.textContent = done ? "Ready" : "Pending";
      });
      if (setupProgressText) {
        setupProgressText.textContent = `${doneCount} / 3 complete`;
      }
    }

    function syncPasswordMeter() {
      const res = evaluatePassword(state.password);
      const labelEl = form.querySelector("[data-strength-label]");
      if (labelEl) {
        labelEl.textContent = res.level.label;
        labelEl.className = `strength__label${res.level.cls ? ` strength__label--${res.level.cls}` : ""}`;
      }

      [1, 2, 3, 4].forEach((idx) => {
        const bar = form.querySelector(`[data-strength-bar="${idx}"]`);
        if (!bar) return;
        bar.className = "strength__bar";
        if (state.password.length > 0 && idx <= Math.max(1, res.score)) {
          bar.classList.add(`is-${res.level.cls}`);
        }
      });

      const ruleCheckSvg = '<path d="m5 12 5 5L20 7"></path>';
      const ruleEmptySvg = '<circle cx="12" cy="12" r="8"></circle>';
      Object.entries(res.rules).forEach(([key, met]) => {
        const li = form.querySelector(`[data-pw-rule="${key}"]`);
        if (!li) return;
        li.classList.toggle("is-met", met);
        const svg = li.querySelector("svg");
        if (svg) svg.innerHTML = met ? ruleCheckSvg : ruleEmptySvg;
      });
    }

    function syncReviewSummary() {
      const map = {
        fullName: state.fullName.trim() || "—",
        email: state.email.trim() || "—",
        phone: state.phone ? `${state.dialCode} ${state.phone}` : "—",
        cnic: state.cnic || "—",
        dob: state.dob || "—",
        identityMeta:
          state.gender && state.country
            ? `${state.gender} · ${state.country}`
            : state.country || "—",
      };
      Object.entries(map).forEach(([key, val]) => {
        const el = form.querySelector(`[data-review-val="${key}"]`);
        if (el) el.textContent = val;
      });
    }

    function syncStepperAndNav() {
      if (stepCaption) {
        stepCaption.textContent = `Step ${state.step} of 3 · ${STEP_META[state.step].label}`;
      }

      [1, 2, 3].forEach((num) => {
        const item = document.querySelector(`[data-stepper-item="${num}"]`);
        const node = document.querySelector(`[data-stepper-node="${num}"]`);
        const st = document.querySelector(`[data-stepper-state="${num}"]`);
        const isCurrent = num === state.step;
        const isComplete = num < state.step && isStepValid(num);

        if (item) {
          item.classList.toggle("is-active", isCurrent);
          item.classList.toggle("is-complete", isComplete);
          if (isCurrent) {
            item.setAttribute("aria-current", "step");
          } else {
            item.removeAttribute("aria-current");
          }
        }
        if (node) {
          node.innerHTML = isComplete ? checkSvg : String(num);
        }
        if (st) {
          st.textContent = isComplete ? "Done" : isCurrent ? "Current" : "Next";
        }
      });

      if (backBtn) backBtn.hidden = state.step === 1;

      const stepValid = isStepValid(state.step);
      if (!isSubmitting) {
        if (nextBtn) nextBtn.disabled = !stepValid;
        if (nextLabel) {
          nextLabel.textContent = state.step === 3 ? "Create account" : "Continue";
        }
      }
      if (continueHint) {
        continueHint.hidden = stepValid || isSubmitting;
        if (!stepValid) {
          continueHint.textContent =
            state.step === 3
              ? "Set a strong password and accept terms to create your account"
              : "Complete the highlighted fields to continue";
        }
      }

      syncSetupChecklist();
      syncReviewSummary();
    }

    function goToStep(targetStep, direction) {
      const nextStep = Math.max(1, Math.min(3, targetStep));
      const prevStep = state.step;
      state.step = nextStep;
      hideErrorSummary();

      [1, 2, 3].forEach((num) => {
        const panel = form.querySelector(`[data-step-panel="${num}"]`);
        if (!panel) return;
        panel.hidden = num !== nextStep;
        panel.classList.remove("is-entering-next", "is-entering-prev");
        if (num === nextStep && prevStep !== nextStep) {
          panel.classList.add(direction === "prev" ? "is-entering-prev" : "is-entering-next");
        }
      });

      saveDraft();
      syncStepperAndNav();

      if (scrollBox) scrollBox.scrollTop = 0;

      // H7: Autofocus first field of active step
      const firstFieldName = STEP_META[nextStep].fields[0];
      const focusTarget = firstFieldName === "country" ? countryTrigger : inputs[firstFieldName];
      if (focusTarget) {
        requestAnimationFrame(() => focusTarget.focus());
      }
    }

    /* ----------------------------------------------------------------------
       Async Email Duplicate Check ("Checking email…" — H1, H9)
       ---------------------------------------------------------------------- */
    async function runDuplicateEmailCheck() {
      const val = state.email.trim();
      if (!EMAIL_REGEX.test(val)) {
        state.emailDuplicate = false;
        state.emailChecking = false;
        if (emailCheckingEl) emailCheckingEl.hidden = true;
        return;
      }

      const seq = ++emailCheckSeq;
      state.emailChecking = true;
      if (emailCheckingEl) emailCheckingEl.hidden = false;
      syncStepperAndNav();

      await delay(320);
      // BACKEND HOOK: skip client-side email enumeration in Supabase mode; signUp handles duplicates
      const exists =
        global.XionexBackend && global.XionexBackend.enabled
          ? false
          : await isEmailRegistered(val);
      if (seq !== emailCheckSeq) return;

      state.emailChecking = false;
      state.emailDuplicate = exists;
      if (emailCheckingEl) emailCheckingEl.hidden = true;

      if (exists) {
        errored.email = true;
        validateField("email", true);
      } else if (errored.email) {
        validateField("email", true);
      }
      syncStepperAndNav();
    }

    /* ----------------------------------------------------------------------
       Dial-Code & Searchable Country Comboboxes (H5, H6, Esc H3)
       ---------------------------------------------------------------------- */
    function renderDialTrigger() {
      const item = DIAL_CODES.find((d) => d.code === state.dialCode) || DIAL_CODES[0];
      const currencyMeta = Xionex.rates && Xionex.rates.getCurrency(item.currency);
      if (dialFlagEl && currencyMeta) dialFlagEl.innerHTML = currencyMeta.flag;
      if (dialCodeEl) dialCodeEl.textContent = item.code;
      if (inputs.phone) inputs.phone.placeholder = item.example;
    }

    function renderDialList() {
      if (!dialList) return;
      dialList.innerHTML = DIAL_CODES.map((item) => {
        const meta = Xionex.rates && Xionex.rates.getCurrency(item.currency);
        const flag = meta ? meta.flag : "";
        const selected = item.code === state.dialCode;
        return `
          <button type="button" class="combo__option" role="option" aria-selected="${selected}" data-pick-dial="${item.code}">
            <span class="combo__option-left">${flag}<span class="num">${item.code}</span></span>
            <span class="text-muted">${item.country}</span>
          </button>
        `;
      }).join("");
    }

    function closeDialMenu(restoreFocus) {
      if (!dialMenu || dialMenu.hidden) return;
      dialMenu.hidden = true;
      if (dialTrigger) {
        dialTrigger.setAttribute("aria-expanded", "false");
        if (restoreFocus) dialTrigger.focus();
      }
    }

    function renderCountryList(query) {
      if (!countryList) return;
      const q = (query || "").trim().toLowerCase();
      const matches = q ? COUNTRIES.filter((c) => c.toLowerCase().includes(q)) : COUNTRIES;
      if (!matches.length) {
        countryList.innerHTML = '<div class="combo__empty">No matching country.</div>';
        return;
      }
      countryList.innerHTML = matches
        .map((name) => {
          const selected = name === state.country;
          return `
            <button type="button" class="combo__option" role="option" aria-selected="${selected}" data-pick-country="${name}">
              <span>${name}</span>
              ${selected ? '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>' : ""}
            </button>
          `;
        })
        .join("");
    }

    function closeCountryMenu(restoreFocus) {
      if (!countryMenu || countryMenu.hidden) return;
      countryMenu.hidden = true;
      if (countryTrigger) {
        countryTrigger.setAttribute("aria-expanded", "false");
        if (restoreFocus) countryTrigger.focus();
      }
    }

    if (dialTrigger && dialMenu && dialList) {
      renderDialTrigger();
      renderDialList();

      dialTrigger.addEventListener("click", () => {
        const opening = dialMenu.hidden;
        closeCountryMenu(false);
        dialMenu.hidden = !opening;
        dialTrigger.setAttribute("aria-expanded", String(opening));
        if (opening) renderDialList();
      });

      dialList.addEventListener("click", (event) => {
        const opt = event.target.closest("[data-pick-dial]");
        if (!opt) return;
        state.dialCode = opt.getAttribute("data-pick-dial");
        state.phone = formatPhoneDigits(state.phone, state.dialCode);
        if (inputs.phone) inputs.phone.value = state.phone;
        renderDialTrigger();
        closeDialMenu(true);
        if (errored.phone) validateField("phone", true);
        saveDraft();
        syncStepperAndNav();
      });
    }

    if (countryTrigger && countryMenu && countrySearch && countryList) {
      renderCountryList("");

      countryTrigger.addEventListener("click", () => {
        const opening = countryMenu.hidden;
        closeDialMenu(false);
        countryMenu.hidden = !opening;
        countryTrigger.setAttribute("aria-expanded", String(opening));
        if (opening) {
          countrySearch.value = "";
          renderCountryList("");
          requestAnimationFrame(() => countrySearch.focus());
        }
      });

      countrySearch.addEventListener("input", () => {
        renderCountryList(countrySearch.value);
      });

      countrySearch.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeCountryMenu(true);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          const first = countryList.querySelector(".combo__option");
          if (first) first.focus();
        } else if (event.key === "Enter") {
          const first = countryList.querySelector(".combo__option");
          if (first) {
            event.preventDefault();
            first.click();
          }
        }
      });

      countryList.addEventListener("click", (event) => {
        const opt = event.target.closest("[data-pick-country]");
        if (!opt) return;
        state.country = opt.getAttribute("data-pick-country");
        if (inputs.country) inputs.country.value = state.country;
        if (countryDisplay) countryDisplay.textContent = state.country;
        dirty.country = true;
        validateField("country", true);
        closeCountryMenu(true);
        saveDraft();
        syncStepperAndNav();
      });

      countryList.addEventListener("keydown", (event) => {
        const opts = Array.from(countryList.querySelectorAll(".combo__option"));
        const idx = opts.indexOf(document.activeElement);
        if (event.key === "Escape") {
          event.preventDefault();
          closeCountryMenu(true);
        } else if (event.key === "ArrowDown" && opts.length) {
          event.preventDefault();
          opts[(idx + 1) % opts.length].focus();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          if (idx <= 0) countrySearch.focus();
          else opts[idx - 1].focus();
        }
      });
    }

    document.addEventListener("click", (event) => {
      if (dialMenu && !dialMenu.hidden && !event.target.closest("[data-dial-combo]")) {
        closeDialMenu(false);
      }
      if (countryMenu && !countryMenu.hidden && !event.target.closest("[data-country-combo]")) {
        closeCountryMenu(false);
      }
    });

    /* ----------------------------------------------------------------------
       Field Bindings (Masks, Live Validation After First Error, Never Pristine)
       ---------------------------------------------------------------------- */
    function bindBlurValidation(name) {
      const el = inputs[name];
      if (!el) return;
      el.addEventListener("blur", () => {
        if (document.activeElement === el) return;
        if (!dirty[name] && !errored[name]) return;
        validateField(name, true);
        if (name === "email") runDuplicateEmailCheck();
        syncStepperAndNav();
      });
    }

    if (inputs.fullName) {
      inputs.fullName.addEventListener("input", () => {
        dirty.fullName = true;
        state.fullName = inputs.fullName.value;
        syncLiveCardPreview();
        if (errored.fullName) validateField("fullName", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("fullName");
    }

    if (inputs.email) {
      inputs.email.addEventListener("input", () => {
        dirty.email = true;
        state.email = inputs.email.value;
        state.emailDuplicate = false;
        if (errored.email) validateField("email", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("email");
    }

    if (inputs.phone) {
      inputs.phone.addEventListener("keydown", (event) => {
        if (event.key === "+") {
          event.preventDefault();
          return;
        }
        if (
          event.key.length === 1 &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !/[0-9\s]/.test(event.key)
        ) {
          event.preventDefault();
        }
      });
      inputs.phone.addEventListener("input", () => {
        dirty.phone = true;
        const formatted = formatPhoneDigits(inputs.phone.value, state.dialCode);
        inputs.phone.value = formatted;
        state.phone = formatted;
        if (errored.phone) validateField("phone", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("phone");
    }

    if (inputs.cnic) {
      inputs.cnic.addEventListener("input", () => {
        dirty.cnic = true;
        const masked = formatCnicDigits(inputs.cnic.value);
        inputs.cnic.value = masked;
        state.cnic = masked;
        if (errored.cnic) validateField("cnic", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("cnic");
    }

    if (inputs.dob) {
      inputs.dob.addEventListener("change", () => {
        dirty.dob = true;
        state.dob = inputs.dob.value;
        validateField("dob", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("dob");
    }

    if (inputs.gender) {
      inputs.gender.addEventListener("change", () => {
        dirty.gender = true;
        state.gender = inputs.gender.value;
        validateField("gender", true);
        saveDraft();
        syncStepperAndNav();
      });
      bindBlurValidation("gender");
    }

    if (inputs.password) {
      inputs.password.addEventListener("input", () => {
        dirty.password = true;
        state.password = inputs.password.value;
        syncPasswordMeter();
        if (errored.password) validateField("password", true);
        if (dirty.confirmPassword || errored.confirmPassword) {
          validateField("confirmPassword", true);
        }
        syncStepperAndNav();
      });
      bindBlurValidation("password");
    }

    if (inputs.confirmPassword) {
      inputs.confirmPassword.addEventListener("input", () => {
        dirty.confirmPassword = true;
        state.confirmPassword = inputs.confirmPassword.value;
        validateField("confirmPassword", true);
        syncStepperAndNav();
      });
      bindBlurValidation("confirmPassword");
    }

    if (inputs.terms) {
      inputs.terms.addEventListener("change", () => {
        dirty.terms = true;
        state.terms = inputs.terms.checked;
        if (errored.terms || state.terms) validateField("terms", true);
        saveDraft();
        syncStepperAndNav();
      });
    }

    // Show/hide password toggles (H3)
    const eyeOpen =
      '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>';
    const eyeOff =
      '<path d="M10.6 10.6a2 2 0 1 0 2.8 2.8"></path><path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a18.2 18.2 0 0 1-3.2 4.3"></path><path d="M6.6 6.6A17.8 17.8 0 0 0 2 12s3.5 7 10 7c1.6 0 3.1-.4 4.4-1"></path><path d="M2 2l20 20"></path>';

    form.querySelectorAll("[data-signup-toggle-pw]").forEach((btn) => {
      const targetName = btn.getAttribute("data-signup-toggle-pw");
      const targetInput = inputs[targetName];
      if (!targetInput) return;

      btn.addEventListener("click", () => {
        const showing = targetInput.type === "text";
        targetInput.type = showing ? "password" : "text";
        btn.setAttribute("aria-pressed", String(!showing));
        btn.setAttribute(
          "aria-label",
          `${showing ? "Show" : "Hide"} ${targetName === "confirmPassword" ? "confirm password" : "password"}`
        );
        const svg = btn.querySelector("svg");
        if (svg) svg.innerHTML = showing ? eyeOpen : eyeOff;
      });
    });

    // Legal Modal Triggers (Terms & Privacy — H10)
    document.querySelectorAll("[data-open-legal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const which = btn.getAttribute("data-open-legal");
        const titleEl = document.querySelector("[data-legal-title]");
        if (titleEl) {
          titleEl.textContent =
            which === "privacy" ? "Privacy Policy" : "Terms of Service";
        }
        if (Xionex.ui && Xionex.ui.modal) {
          Xionex.ui.modal.open("#legal-modal");
        }
      });
    });

    // Review "Edit" Jump Buttons (H3)
    form.querySelectorAll("[data-jump-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stepNum = Number(btn.getAttribute("data-jump-step"));
        if (stepNum === 1 || stepNum === 2) {
          goToStep(stepNum, "prev");
        }
      });
    });

    /* ----------------------------------------------------------------------
       Step Advance / Error Summary / Final Submit (1s delay + SHA-256)
       ---------------------------------------------------------------------- */
    function validateCurrentStepAndFocusFirstInvalid() {
      const fields = STEP_META[state.step].fields;
      let firstInvalidField = null;
      let invalidCount = 0;

      fields.forEach((f) => {
        dirty[f] = true;
        const ok = validateField(f, true);
        if (!ok) {
          invalidCount += 1;
          if (!firstInvalidField) firstInvalidField = f;
        }
      });

      if (invalidCount > 0) {
        showErrorSummary(
          "Please fix the highlighted fields",
          `${invalidCount} ${invalidCount === 1 ? "field needs" : "fields need"} attention before continuing.`
        );
        const focusEl =
          firstInvalidField === "country" ? countryTrigger : inputs[firstInvalidField];
        if (focusEl && typeof focusEl.focus === "function") {
          focusEl.focus();
        }
        syncStepperAndNav();
        return false;
      }

      hideErrorSummary();
      return true;
    }

    async function handleAdvanceOrSubmit() {
      if (isSubmitting) return;

      if (state.step === 1) {
        if (!validateCurrentStepAndFocusFirstInvalid()) return;
        await runDuplicateEmailCheck();
        if (state.emailDuplicate) {
          showErrorSummary(
            "Email already registered",
            "This email already has an account. Sign in instead or use a different email."
          );
          if (inputs.email) inputs.email.focus();
          return;
        }
        goToStep(2, "next");
        return;
      }

      if (state.step === 2) {
        if (!validateCurrentStepAndFocusFirstInvalid()) return;
        goToStep(3, "next");
        return;
      }

      // Step 3: Final submit
      if (!validateCurrentStepAndFocusFirstInvalid()) return;

      isSubmitting = true;
      hideErrorSummary();
      if (nextBtn) {
        nextBtn.disabled = true;
        nextBtn.classList.add("is-loading");
      }
      if (backBtn) backBtn.disabled = true;
      if (spinner) spinner.hidden = false;
      if (nextLabel) nextLabel.textContent = "Creating account…";
      if (continueHint) continueHint.hidden = true;

      try {
        await delay(SIGNUP_LATENCY_MS);

        const created = await registerUser({
          name: state.fullName.trim(),
          email: state.email.trim(),
          phone: `${state.dialCode} ${state.phone}`,
          cnic: state.cnic,
          dob: state.dob,
          gender: state.gender,
          country: state.country,
          password: state.password,
        });

        clearDraft();

        // Populate Success Screen
        const successMap = {
          xionexId: created.xionexId || "",
          fullName: created.name,
          email: created.email,
          phone: created.phone,
          country: created.country,
        };
        Object.entries(successMap).forEach(([k, v]) => {
          const el = document.querySelector(`[data-success-val="${k}"]`);
          if (el) el.textContent = v;
        });

        const copyXidBtn = document.querySelector("[data-copy-signup-xid]");
        if (copyXidBtn && created.xionexId) {
          copyXidBtn.onclick = () => {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(created.xionexId).catch(() => {});
            }
            if (Xionex.ui && Xionex.ui.toast) {
              Xionex.ui.toast.show({
                title: "Copied",
                message: `${created.xionexId} copied to clipboard.`,
                variant: "accent",
                duration: 2400,
              });
            }
          };
        }

        if (flowEl) flowEl.hidden = true;
        if (successEl) successEl.hidden = false;
        if (scrollBox) scrollBox.scrollTop = 0;

        const continueSignIn = document.querySelector("[data-continue-signin]");
        if (continueSignIn) continueSignIn.focus();
      } catch (err) {
        isSubmitting = false;
        if (nextBtn) nextBtn.classList.remove("is-loading");
        if (backBtn) backBtn.disabled = false;
        if (spinner) spinner.hidden = true;
        if (nextLabel) nextLabel.textContent = "Create account";

        if (err && err.code === "DUPLICATE_EMAIL") {
          state.emailDuplicate = true;
          errored.email = true;
          goToStep(1, "prev");
          validateField("email", true);
          showErrorSummary(
            "Email already registered",
            "This email already has an account. Sign in instead."
          );
          if (inputs.email) inputs.email.focus();
        } else {
          showErrorSummary(
            "Unable to create account",
            err && err.message ? err.message : "Something went wrong. Please try again."
          );
        }
        syncStepperAndNav();
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      handleAdvanceOrSubmit();
    });

    if (backBtn) {
      backBtn.addEventListener("click", () => {
        if (state.step > 1 && !isSubmitting) {
          goToStep(state.step - 1, "prev");
        }
      });
    }

    // Keyboard shortcuts: Enter advances, Alt+Right next, Alt+Left back, Esc closes dropdowns (H3, H7)
    form.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.tagName === "INPUT") {
        // Let Enter submit/advance cleanly (even when Continue button is disabled so H9 summary triggers!)
        if (event.target.classList.contains("combo__search")) return;
        event.preventDefault();
        handleAdvanceOrSubmit();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        closeDialMenu(true);
        closeCountryMenu(true);
        const active = document.activeElement;
        if (active && active.hasAttribute("data-tooltip")) active.blur();
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          handleAdvanceOrSubmit();
        } else if (event.key === "ArrowLeft" && state.step > 1 && !isSubmitting) {
          event.preventDefault();
          goToStep(state.step - 1, "prev");
        }
      }
    });

    /* ----------------------------------------------------------------------
       Clear Form with 5-Second Undo Toast (H3)
       ---------------------------------------------------------------------- */
    function applyStateToDOM() {
      if (inputs.fullName) inputs.fullName.value = state.fullName;
      if (inputs.email) inputs.email.value = state.email;
      if (inputs.phone) inputs.phone.value = state.phone;
      if (inputs.cnic) inputs.cnic.value = state.cnic;
      if (inputs.dob) inputs.dob.value = state.dob;
      if (inputs.gender) inputs.gender.value = state.gender;
      if (inputs.country) inputs.country.value = state.country;
      if (countryDisplay) countryDisplay.textContent = state.country;
      if (inputs.password) inputs.password.value = state.password;
      if (inputs.confirmPassword) inputs.confirmPassword.value = state.confirmPassword;
      if (inputs.terms) inputs.terms.checked = state.terms;

      renderDialTrigger();
      syncLiveCardPreview();
      syncPasswordMeter();
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        const snapshot = {
          step: state.step,
          dialCode: state.dialCode,
          fullName: state.fullName,
          email: state.email,
          phone: state.phone,
          cnic: state.cnic,
          dob: state.dob,
          gender: state.gender,
          country: state.country,
          terms: state.terms,
        };

        state.step = 1;
        state.dialCode = "+92";
        state.fullName = "";
        state.email = "";
        state.phone = "";
        state.cnic = "";
        state.dob = "";
        state.gender = "";
        state.country = "Pakistan";
        state.password = "";
        state.confirmPassword = "";
        state.terms = false;
        state.emailDuplicate = false;

        Object.keys(dirty).forEach((k) => delete dirty[k]);
        Object.keys(errored).forEach((k) => delete errored[k]);
        Object.keys(inputs).forEach((k) => setFieldError(k, ""));
        hideErrorSummary();
        clearDraft();
        applyStateToDOM();
        goToStep(1, "prev");

        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Form cleared",
            message: "All signup fields have been reset.",
            variant: "neutral",
            duration: 5000,
            actionLabel: "Undo",
            onAction: () => {
              Object.assign(state, snapshot);
              applyStateToDOM();
              saveDraft();
              goToStep(snapshot.step, "next");
            },
          });
        }
      });
    }

    /* ----------------------------------------------------------------------
       Initial Mount & Draft Restoration Toast
       ---------------------------------------------------------------------- */
    const restored = loadDraft();
    applyStateToDOM();
    [1, 2, 3].forEach((num) => {
      const panel = form.querySelector(`[data-step-panel="${num}"]`);
      if (panel) panel.hidden = num !== state.step;
    });
    syncStepperAndNav();

    if (restored && Xionex.ui && Xionex.ui.toast) {
      Xionex.ui.toast.show({
        title: "Draft restored",
        message: "Picked up where you left off. Passwords are never saved in drafts.",
        variant: "accent",
        duration: 3600,
      });
    }
  }

  /* ------------------------------------------------------------------------
     7. Placeholder Dashboard Controller (dashboard.html)
     ------------------------------------------------------------------------ */
  function initDashboardPage() {
    const emailSlot = document.querySelector("[data-session-email]");
    const signOutBtn = document.querySelector("[data-sign-out]");
    if (!emailSlot && !signOutBtn) return;

    const session = getSession();
    if (emailSlot) {
      emailSlot.textContent = session ? session.email : "demo@xionex.com (guest preview)";
    }

    if (signOutBtn) {
      signOutBtn.addEventListener("click", () => {
        signOut();
        window.location.href = "./login.html";
      });
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", () => {
    if (Xionex.rates) Xionex.rates.init();
    if (Xionex.ui) Xionex.ui.init();

    initAuthRateCard();
    initLoginPage();
    initSignupPage();
    initDashboardPage();
  });

  Xionex.auth = {
    hashPassword,
    registerUser,
    isEmailRegistered,
    signIn,
    signOut,
    getSession,
  };
})(window);
