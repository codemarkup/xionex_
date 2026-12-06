/* ==========================================================================
   Xionex Send Money — Step 1: Recipient (/js/send/recipients.js — ES Module)
   - 4-method segmented control (H8):
     1) "Xionex ID or email" (default) — auto-detect, check-digit validation,
        pasted xionex:// or https link parsing, 400ms debounced lookup,
        privacy-safe confirmation card (partial name + flag + XNX ID),
        self-send block, rate-limit countdown, Save switch, recent IDs.
     2) "Scan QR" — inline camera scanner (scanner.js), Stop / Upload image /
        Paste code / Simulate scan (demo), expired QR handling, Esc stops camera.
     3) "Saved" — existing saved recipients radio-group, search, Recent, Kebab Remove+Undo.
     4) "Bank account" — existing bank form (country combobox, IBAN mod-97, Save switch).
   ========================================================================== */

import {
  COUNTRIES,
  escapeHtml,
  getInitials,
} from "./validators.js";
import {
  isValidXid,
  normalizeXid,
  parsePayUri,
  buildPayUri,
} from "../shared/xid.js";
import * as scanner from "../shared/scanner.js";

const METHOD_STORAGE_KEY = "xionex:last_send_method";
const RECENT_XIDS_KEY = "xionex:recent_xids_v1";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const METHODS = [
  { id: "xid", label: "Xionex ID or email" },
  { id: "qr", label: "Scan QR" },
  { id: "saved", label: "Saved" },
];

function getFlagForCurrency(code) {
  const meta = window.Xionex && window.Xionex.currencies ? window.Xionex.currencies.get(code) : null;
  return meta ? meta.flag : "";
}

function getFlagForCountry(countryCodeOrName) {
  const raw = String(countryCodeOrName || "").trim().toLowerCase();
  const match = COUNTRIES.find(
    (c) => c.code.toLowerCase() === raw || c.name.toLowerCase() === raw
  );
  return getFlagForCurrency(match ? match.currency : "PKR");
}

function getCountryCode(countryCodeOrName) {
  const raw = String(countryCodeOrName || "").trim().toLowerCase();
  const match = COUNTRIES.find(
    (c) => c.code.toLowerCase() === raw || c.name.toLowerCase() === raw
  );
  return match ? match.code : "PK";
}

function getAllCurrencies() {
  return window.Xionex && window.Xionex.currencies ? window.Xionex.currencies.getAll() : [];
}

function formatShortDate(iso) {
  if (!iso) return "Not sent yet";
  if (window.Xionex && window.Xionex.store) {
    return window.Xionex.store.formatDate(iso).split(",")[0];
  }
  return "";
}

function loadRecentXids() {
  try {
    const raw = localStorage.getItem(RECENT_XIDS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.slice(0, 3) : [];
  } catch {
    return [];
  }
}

function saveRecentXid(entry) {
  if (!entry || !entry.xid) return;
  try {
    const list = loadRecentXids().filter((item) => item.xid !== entry.xid);
    list.unshift({ xid: entry.xid, displayName: entry.displayName || entry.xid });
    localStorage.setItem(RECENT_XIDS_KEY, JSON.stringify(list.slice(0, 3)));
  } catch {
    // Ignore storage errors
  }
}

function autoFormatXidInput(raw) {
  const val = String(raw || "");
  if (val.includes("@") || val.includes("://") || val.includes("/send.html")) {
    return val;
  }
  const upper = val.toUpperCase().replace(/\s+/g, "");
  // Only auto-format as Xionex ID if it starts with X, XN, XNX, or is pure digits
  if (!/^(X|XN|XNX|XNX-|\d)/.test(upper)) return val;
  const digits = upper.replace(/^XNX-?/, "").replace(/\D/g, "").slice(0, 8);
  if (!digits && /^X(N(X-?)?)?$/.test(upper)) return upper;
  if (digits.length === 0) return upper;
  if (digits.length <= 4) return `XNX-${digits}`;
  return `XNX-${digits.slice(0, 4)}-${digits.slice(4)}`;
}

function looksLikeXidInput(raw) {
  const s = String(raw || "").trim().toUpperCase();
  if (!s || s.includes("@")) return false;
  return /^XNX[- ]?\d/.test(s) || /^\d{4,}$/.test(s.replace(/[-\s]/g, ""));
}

function buildDemoScanPayload(store) {
  const myXid = store && store.getXionexId ? store.getXionexId() : "";
  // Prefer another registered local account if available so lookup succeeds naturally
  try {
    const users = JSON.parse(localStorage.getItem("xionex_auth_users_v1") || "[]");
    const other = users.find((u) => u && u.xionexId && u.xionexId !== myXid);
    if (other) {
      return buildPayUri({
        id: other.xionexId,
        cur: "PKR",
        amt: 500,
        note: "Dinner split (QR demo)",
      });
    }
  } catch {
    // Ignore
  }
  // Fallback to a saved Xionex recipient or a valid Luhn demo ID
  const demoId = "XNX-4829-1037";
  return buildPayUri({
    id: demoId,
    cur: "PKR",
    amt: 500,
    note: "Dinner split (QR demo)",
  });
}

export function renderRecipientStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const session = store ? store.getSession() : null;
  const urlParams = new URLSearchParams(window.location.search);
  const debugScan = urlParams.get("debug") === "scan";

  // Determine initial method (query prefill > saved method > default "xid")
  let initialMethod = state.recipientMethod || "";
  if (!initialMethod) {
    if (urlParams.get("scan") === "1" || debugScan) {
      initialMethod = "qr";
    } else if (urlParams.get("id")) {
      initialMethod = "xid";
    } else if (urlParams.get("recipient")) {
      initialMethod = "saved";
    } else {
      try {
        const stored = localStorage.getItem(METHOD_STORAGE_KEY);
        if (METHODS.some((m) => m.id === stored)) initialMethod = stored;
      } catch {
        // Ignore
      }
    }
  }
  if (!METHODS.some((m) => m.id === initialMethod)) initialMethod = "xid";

  let activeMethod = initialMethod;
  let searchQuery = state.recipientSearch || "";
  let openKebabId = null;

  // Xionex ID / email lookup state
  let lookupQuery = state.xidQuery || urlParams.get("id") || "";
  let lookupBusy = false;
  let lookupError = "";
  let lookupErrorKind = ""; // "checkdigit" | "unknown_id" | "unknown_email" | "self" | "rate_limit" | "expired"
  let lookupResult = state.xidLookupResult || null;
  let saveLookupRecipient = state.saveLookupRecipient !== false;
  let lookupHadError = false;
  let lookupDebounce = null;
  let rateLimitTimer = null;
  let rateLimitSecs = 0;

  // QR Scanner state
  let camState = "idle"; // "idle" | "starting" | "ready" | "scanning" | "stopped" | "error"
  let camError = "";
  let showPasteBox = false;
  let showDemoScanBtn = debugScan;

  // Bank account draft
  const formDraft = state.newRecipientDraft || {
    fullName: "",
    country: "PK",
    bankName: "",
    accountOrIban: "",
    currency: "PKR",
    saveToList: true,
  };
  state.newRecipientDraft = formDraft;

  const bankTouched = { fullName: false, bankName: false, accountOrIban: false };
  let bankSubmitAttempted = false;
  let isFirstRender = true;

  const stopCameraClean = () => {
    scanner.stop();
    if (camState === "starting" || camState === "ready" || camState === "scanning") {
      camState = "stopped";
    }
  };

  const clearTimers = () => {
    if (lookupDebounce) {
      window.clearTimeout(lookupDebounce);
      lookupDebounce = null;
    }
    if (rateLimitTimer) {
      window.clearInterval(rateLimitTimer);
      rateLimitTimer = null;
    }
  };

  const persistMethod = (methodId) => {
    activeMethod = methodId;
    state.recipientMethod = methodId;
    try {
      localStorage.setItem(METHOD_STORAGE_KEY, methodId);
    } catch {
      // Ignore
    }
  };

  const startRateLimitCountdown = (seconds) => {
    if (rateLimitTimer) window.clearInterval(rateLimitTimer);
    rateLimitSecs = Math.max(1, Number(seconds) || 30);
    lookupErrorKind = "rate_limit";
    lookupError = `Too many lookups. Try again in ${rateLimitSecs} seconds.`;
    rateLimitTimer = window.setInterval(() => {
      rateLimitSecs -= 1;
      if (rateLimitSecs <= 0) {
        window.clearInterval(rateLimitTimer);
        rateLimitTimer = null;
        lookupError = "";
        lookupErrorKind = "";
        renderLookupRegion();
      } else {
        lookupError = `Too many lookups. Try again in ${rateLimitSecs} seconds.`;
        const errText = container.querySelector("[data-xid-err-text]");
        if (errText) errText.textContent = lookupError;
      }
    }, 1000);
  };

  const isOwnAccount = (raw) => {
    const clean = String(raw || "").trim();
    const myXid = store && store.getXionexId ? store.getXionexId() : "";
    const myEmail = session && session.email ? session.email.toLowerCase() : "";
    const norm = normalizeXid(clean);
    if (norm && myXid && norm === myXid) return true;
    if (clean.includes("@") && myEmail && clean.toLowerCase() === myEmail) return true;
    return false;
  };

  const runLookup = (rawValue, { fromQr = false } = {}) => {
    const q = String(rawValue || "").trim();
    lookupResult = null;
    lookupError = "";
    lookupErrorKind = "";

    if (!q) {
      lookupBusy = false;
      renderLookupRegion();
      return;
    }

    // Check self-send first (H5)
    if (isOwnAccount(q)) {
      lookupBusy = false;
      lookupHadError = true;
      lookupErrorKind = "self";
      lookupError = "That's your own account. Use Exchange to move money between your wallets.";
      renderLookupRegion();
      return;
    }

    const isId = looksLikeXidInput(q);
    if (isId) {
      const norm = normalizeXid(q);
      if (!norm || !isValidXid(norm)) {
        lookupBusy = false;
        lookupHadError = true;
        lookupErrorKind = "checkdigit";
        lookupError = "That ID doesn't look right. Check the last digit.";
        renderLookupRegion();
        return;
      }
    } else if (q.includes("@")) {
      if (!EMAIL_RE.test(q)) {
        lookupBusy = false;
        lookupHadError = true;
        lookupErrorKind = "unknown_email";
        lookupError = "Enter a valid email address, like name@email.com.";
        renderLookupRegion();
        return;
      }
    } else {
      lookupBusy = false;
      lookupHadError = true;
      lookupErrorKind = "checkdigit";
      lookupError = "Enter a Xionex ID (XNX-4829-1037) or an email address.";
      renderLookupRegion();
      return;
    }

    lookupBusy = true;
    renderLookupRegion();

    // Brief realistic lookup state (180ms) so "Looking up…" is clearly visible (H1)
    // BACKEND HOOK: always wait for backend boot in Supabase mode (never fall back to localStorage)
    if (window.XionexBackend && window.XionexBackend.enabled) {
      Promise.resolve(window.XionexBackend.ready).then(() => {
        if (!window.XionexBackend.money) {
          lookupBusy = false;
          lookupHadError = true;
          lookupError = "Couldn't reach Xionex servers. Please refresh and try again.";
          renderLookupRegion();
          return;
        }
        window.XionexBackend.money.lookupRecipient(q).then((res) => {
          lookupBusy = false;
          if (!res.ok && res.code === "RATE_LIMITED") {
            lookupHadError = true;
            startRateLimitCountdown(res.retryAfterSeconds || 60);
            renderLookupRegion();
            return;
          }
          if (!res.ok && res.code === "SELF") {
            lookupHadError = true;
            lookupErrorKind = "self";
            lookupError = "That's your own account. Use Exchange to move money between your wallets.";
            renderLookupRegion();
            return;
          }
          if (!res.ok && res.code !== "NOT_FOUND" && res.error) {
            lookupHadError = true;
            lookupErrorKind = isId ? "unknown_id" : "unknown_email";
            lookupError = res.error;
            renderLookupRegion();
            return;
          }
          if (!res.ok || !res.user) {
            lookupHadError = true;
            lookupErrorKind = isId ? "unknown_id" : "unknown_email";
            lookupError = isId
              ? "No Xionex account has this ID. Check it with the person and try again."
              : "No Xionex account found for this email. Check the spelling or ask for their Xionex ID.";
            renderLookupRegion();
            return;
          }
          lookupHadError = false;
          lookupResult = {
            displayName: res.user.displayName,
            country: res.user.country || "Pakistan",
            xid: res.user.xionexId,
            maskedEmail: "",
          };
          state.xidLookupResult = lookupResult;
          renderLookupRegion();
        });
      });
      return;
    }

    window.setTimeout(() => {
      if (!store || typeof store.lookupRecipient !== "function") {
        lookupBusy = false;
        renderLookupRegion();
        return;
      }
      const res = store.lookupRecipient(q);
      lookupBusy = false;

      if (!res.ok && res.code === "RATE_LIMITED") {
        lookupHadError = true;
        startRateLimitCountdown(res.retryAfterSeconds);
        renderLookupRegion();
        return;
      }

      if (!res.found) {
        // For demo scan when no second local account exists, allow demo Ayesha K. preview
        if (fromQr && normalizeXid(q) === "XNX-4829-1037") {
          lookupResult = {
            displayName: "Ayesha K.",
            country: "Pakistan",
            xid: "XNX-4829-1037",
            maskedEmail: "ay•••a@xionex.com",
            isDemoFallback: true,
          };
          state.xidLookupResult = lookupResult;
          renderLookupRegion();
          return;
        }
        lookupHadError = true;
        if (isId) {
          lookupErrorKind = "unknown_id";
          lookupError = "No Xionex account has this ID. Check it with the person and try again.";
        } else {
          lookupErrorKind = "unknown_email";
          lookupError = "No Xionex account found for this email. Check the spelling or ask for their Xionex ID.";
        }
        renderLookupRegion();
        return;
      }

      lookupHadError = false;
      lookupResult = {
        displayName: res.displayName,
        country: res.country || "Pakistan",
        xid: res.xid,
        maskedEmail: res.maskedEmail || "",
      };
      state.xidLookupResult = lookupResult;
      renderLookupRegion();
    }, 180);
  };

  const applyPayUriPayload = (rawPayload, { fromQr = false } = {}) => {
    const parsed = parsePayUri(rawPayload);
    if (!parsed.ok) {
      if (parsed.code === "EXPIRED") {
        const expText = parsed.exp && store ? store.formatDate(parsed.exp) : "an earlier date";
        lookupErrorKind = "expired";
        lookupError = `This payment request expired on ${expText}. Ask them for a new one.`;
        lookupResult = null;
        renderLookupRegion();
        return false;
      }
      lookupErrorKind = "checkdigit";
      lookupError = parsed.message || "We couldn't read that payment code. Check the ID and try again.";
      lookupResult = null;
      renderLookupRegion();
      return false;
    }

    lookupQuery = parsed.id;
    state.xidQuery = parsed.id;
    if (parsed.amt) {
      state.amount = String(parsed.amt);
      if (fromQr) state.qrRequestedAmount = true;
    }
    if (parsed.cur) {
      state.qrRequestedCurrency = parsed.cur;
      state.receiveCurrency = parsed.cur;
      if (store && store.getWallet(parsed.cur)) {
        state.walletCode = parsed.cur;
      }
    } else {
      state.qrRequestedCurrency = null;
      state.receiveCurrency = null;
    }
    if (parsed.note) {
      state.note = parsed.note;
    }
    if (parsed.exp) {
      state.qrExpiresAt = parsed.exp;
    }
    callbacks.onStateChange();

    const inputEl = container.querySelector("[data-xid-input]");
    if (inputEl) inputEl.value = parsed.id;

    runLookup(parsed.id, { fromQr });
    return true;
  };

  const confirmXidRecipient = () => {
    if (!lookupResult || !store) return;
    const countryCode = getCountryCode(lookupResult.country);
    const recvCurr = state.qrRequestedCurrency || state.walletCode || "";

    saveRecentXid({ xid: lookupResult.xid, displayName: lookupResult.displayName });

    // Check if already in saved recipients
    const existing = store
      .getRecipients()
      .find((r) => r.xionexId === lookupResult.xid || r.accountMasked === lookupResult.xid);

    let snapshot = null;
    if (existing) {
      snapshot = { ...existing, xionexId: lookupResult.xid };
      state.recipientId = existing.id;
    } else if (saveLookupRecipient) {
      const added = store.addRecipient({
        name: lookupResult.displayName,
        type: "wallet",
        country: countryCode,
        currency: recvCurr,
        xionexId: lookupResult.xid,
        accountMasked: lookupResult.xid,
        bankName: "Xionex wallet",
      });
      snapshot = { ...added, xionexId: lookupResult.xid };
      state.recipientId = added.id;
    } else {
      snapshot = {
        id: `temp-xid-${Date.now()}`,
        name: lookupResult.displayName,
        type: "wallet",
        country: countryCode,
        currency: recvCurr,
        xionexId: lookupResult.xid,
        accountMasked: lookupResult.xid,
        bankName: "Xionex wallet",
        ephemeral: true,
      };
      state.recipientId = snapshot.id;
    }

    state.recipientSnapshot = snapshot;
    state.receiveCurrency = state.qrRequestedCurrency || null;
    state.saveLookupRecipient = saveLookupRecipient;
    callbacks.onStateChange();
    callbacks.onContinue();
  };

  const renderLookupRegion = () => {
    const region = container.querySelector("[data-xid-lookup-region]");
    if (!region) return;

    if (lookupBusy) {
      region.innerHTML = `
        <div class="xid-lookup-status" role="status" aria-live="polite" data-heuristic="H1">
          <span class="spinner" aria-hidden="true"></span>
          <span>Looking up&hellip;</span>
        </div>
      `;
      return;
    }

    if (lookupError) {
      region.innerHTML = `
        <div class="xid-lookup-error" role="alert" data-heuristic="H9">
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9"></circle>
            <path d="M12 8v4"></path>
            <path d="M12 16h.01"></path>
          </svg>
          <div>
            <span data-xid-err-text>${escapeHtml(lookupError)}</span>
            ${
              lookupErrorKind === "self"
                ? ` <a class="btn-link" href="./exchange.html" style="margin-left:6px;">Open Exchange</a>`
                : ""
            }
          </div>
        </div>
      `;
      return;
    }

    if (lookupResult) {
      const flag = getFlagForCountry(lookupResult.country);
      region.innerHTML = `
        <div class="xid-confirm-card" role="region" aria-label="Confirm recipient" data-heuristic="H4">
          <div class="xid-confirm-card__top">
            <span class="recipient-avatar" aria-hidden="true">${escapeHtml(getInitials(lookupResult.displayName))}</span>
            <div class="xid-confirm-card__meta">
              <span class="xid-confirm-card__name" data-heuristic="H2">
                <span>${escapeHtml(lookupResult.displayName)}</span>
                ${flag}
              </span>
              <span class="xid-confirm-card__id">
                Xionex ID <span class="code">${escapeHtml(lookupResult.xid)}</span>
              </span>
            </div>
          </div>

          <p class="xid-confirm-card__prompt" data-heuristic="H5">Is this who you want to pay?</p>

          <div class="xid-confirm-card__save">
            <span id="xid-save-label">Save to my recipients</span>
            <button
              type="button"
              role="switch"
              class="switch"
              aria-labelledby="xid-save-label"
              aria-checked="${saveLookupRecipient ? "true" : "false"}"
              data-xid-save-switch
            >
              <span class="switch__thumb" aria-hidden="true"></span>
            </button>
          </div>

          <div class="xid-confirm-card__actions">
            <button type="button" class="btn btn--primary" data-xid-confirm-yes>Yes, continue</button>
            <button type="button" class="btn btn--ghost btn--sm" data-xid-confirm-no data-heuristic="H3">Not them</button>
          </div>
        </div>
      `;

      const sw = region.querySelector("[data-xid-save-switch]");
      if (sw) {
        sw.addEventListener("click", () => {
          saveLookupRecipient = !saveLookupRecipient;
          sw.setAttribute("aria-checked", saveLookupRecipient ? "true" : "false");
        });
      }

      const yesBtn = region.querySelector("[data-xid-confirm-yes]");
      if (yesBtn) yesBtn.addEventListener("click", confirmXidRecipient);

      const noBtn = region.querySelector("[data-xid-confirm-no]");
      if (noBtn) {
        noBtn.addEventListener("click", () => {
          lookupResult = null;
          state.xidLookupResult = null;
          lookupQuery = "";
          state.xidQuery = "";
          lookupError = "";
          const inputEl = container.querySelector("[data-xid-input]");
          if (inputEl) {
            inputEl.value = "";
            inputEl.focus();
          }
          renderLookupRegion();
        });
      }
      return;
    }

    region.innerHTML = "";
  };

  const handleScannedPayload = (rawPayload) => {
    stopCameraClean();
    if (ui && ui.toast) {
      ui.toast.show({
        title: "QR code read",
        message: "Checking recipient details…",
        variant: "accent",
        duration: 2400,
      });
    }
    const ok = applyPayUriPayload(rawPayload, { fromQr: true });
    if (ok) {
      camState = "stopped";
      const reg = container.querySelector("[data-xid-lookup-region]");
      if (reg && typeof reg.scrollIntoView === "function") {
        reg.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
    renderScannerStatus();
  };

  const renderScannerStatus = () => {
    const statusEl = container.querySelector("[data-qr-status-text]");
    const errEl = container.querySelector("[data-qr-error]");
    const demoBtn = container.querySelector("[data-qr-demo-scan]");
    if (statusEl) {
      const labels = {
        idle: "Ready to scan a Xionex QR code",
        starting: "Starting camera…",
        ready: "Point your camera at a Xionex QR code",
        scanning: "Scanning…",
        stopped: "Camera stopped",
        error: "Camera unavailable",
      };
      statusEl.textContent = labels[camState] || labels.idle;
    }
    if (errEl) {
      errEl.hidden = !camError;
      const span = errEl.querySelector("span");
      if (span) span.textContent = camError;
    }
    if (demoBtn) {
      demoBtn.hidden = !showDemoScanBtn;
    }
  };

  const bootCamera = async () => {
    const videoEl = container.querySelector("[data-qr-video]");
    if (!videoEl) return;
    camError = "";
    camState = "starting";
    renderScannerStatus();

    const res = await scanner.startCamera(
      videoEl,
      (payload) => handleScannedPayload(payload),
      () => {
        camState = "stopped";
        renderScannerStatus();
      }
    );

    if (!res || !res.ok) {
      camState = "error";
      showDemoScanBtn = true;
      const code = res && res.code;
      if (code === "PERMISSION_DENIED") {
        camError = "Camera access is blocked. Allow it in your browser settings, or upload an image of the QR code.";
      } else if (code === "INSECURE_CONTEXT") {
        camError = "Camera requires HTTPS or localhost. Upload an image of the QR code or paste the code.";
      } else {
        camError = "No camera found on this device. Upload an image of the QR code or paste the code.";
      }
      renderScannerStatus();
      return;
    }

    camState = "ready";
    renderScannerStatus();
  };

  const renderMethodBody = () => {
    if (activeMethod === "xid") {
      const recents = loadRecentXids();
      return `
        <div class="xid-lookup-box" data-heuristic="H8">
          <div class="field">
            <div class="xid-lookup-head">
              <label for="send-xid-input" class="field__label">
                <span>Xionex ID or email</span>
              </label>
              <a
                class="btn-link"
                href="./support.html#article=find-xionex-id"
                data-tooltip="Ask the recipient for their XNX-DDDD-DDDD ID from their Receive page."
                data-heuristic="H10"
              >Where do I find an ID?</a>
            </div>
            <input
              id="send-xid-input"
              type="text"
              class="input input--mono"
              autocomplete="off"
              placeholder="XNX-4829-1037 or name@email.com"
              value="${escapeHtml(lookupQuery)}"
              aria-describedby="send-xid-hint"
              data-xid-input
              data-heuristic="H7"
            >
            <p id="send-xid-hint" class="text-muted" style="font-size:0.75rem; margin:0;">
              Example: XNX-4829-1037 or name@email.com &middot; You can also paste a xionex:// payment link
            </p>
          </div>

          <div data-xid-lookup-region></div>

          ${
            recents.length > 0
              ? `
            <div class="xid-recents" data-heuristic="H6">
              <span class="eyebrow">Recently used IDs</span>
              <div class="xid-recents__list">
                ${recents
                  .map(
                    (r) => `
                  <button type="button" class="xid-recent-pill" data-pick-recent-xid="${escapeHtml(r.xid)}">
                    <span>${escapeHtml(r.displayName)}</span>
                    <span class="xid-recent-pill__code">${escapeHtml(r.xid)}</span>
                  </button>
                `
                  )
                  .join("")}
              </div>
            </div>
          `
              : ""
          }
        </div>
      `;
    }

    if (activeMethod === "qr") {
      return `
        <div class="qr-scanner-panel" data-heuristic="H8">
          <div class="xid-lookup-head">
            <div class="qr-scanner-status" role="status" aria-live="polite" data-heuristic="H1">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
                <path d="M14 14h3v3h-3zM18 18h3v3h-3z"></path>
              </svg>
              <span data-qr-status-text>Starting camera&hellip;</span>
            </div>
            <a class="btn-link" href="./support.html#article=pay-with-qr" data-heuristic="H10">How QR pay works</a>
          </div>

          <div class="qr-scanner-viewport">
            <video playsinline muted data-qr-video></video>
            <div class="qr-scanner-reticle" aria-hidden="true"></div>
          </div>

          <div class="xid-lookup-error" role="alert" data-qr-error data-heuristic="H9" hidden>
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
            <span></span>
          </div>

          <div class="qr-scanner-actions">
            <button type="button" class="btn btn--secondary btn--sm" data-qr-stop data-heuristic="H3">Stop</button>
            <button type="button" class="btn btn--secondary btn--sm" data-qr-upload-btn>Upload an image</button>
            <input type="file" accept="image/*" hidden data-qr-file-input>
            <button type="button" class="btn btn--ghost btn--sm" data-qr-paste-toggle>Paste a code</button>
            <button type="button" class="btn btn--primary btn--sm" data-qr-demo-scan data-heuristic="H7" ${showDemoScanBtn ? "" : "hidden"}>
              Simulate scan (demo)
            </button>
          </div>

          <div class="qr-paste-box" data-qr-paste-box ${showPasteBox ? "" : "hidden"}>
            <input
              type="text"
              class="input input--mono"
              placeholder="Paste xionex://pay?... or XNX-4829-1037"
              aria-label="Paste QR code payload"
              data-qr-paste-input
            >
            <button type="button" class="btn btn--primary btn--sm" data-qr-paste-apply>Use code</button>
          </div>

          <div data-xid-lookup-region></div>
        </div>
      `;
    }

    if (activeMethod === "saved") {
      const list = store ? store.getRecipients() : [];
      const q = searchQuery.trim().toLowerCase();
      const recent = list
        .filter((r) => Boolean(r.lastSentAt))
        .slice()
        .sort((a, b) => new Date(b.lastSentAt) - new Date(a.lastSentAt))
        .slice(0, 3);

      const filtered = q
        ? list.filter((r) => {
            const hay = `${r.name} ${r.currency} ${r.bankName || ""} ${r.xionexId || ""} ${r.email || ""} ${r.accountMasked}`.toLowerCase();
            return hay.includes(q);
          })
        : list;

      const selectedId = state.recipientId;

      return `
        <div class="xid-lookup-box" data-heuristic="H8">
          <div class="send-search-wrap">
            <svg class="icon icon--sm send-search-wrap__icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7"></circle>
              <path d="m20 20-3.5-3.5"></path>
            </svg>
            <input
              type="search"
              class="input send-search-input"
              placeholder="Search saved recipients by name, ID or bank…"
              aria-label="Search saved recipients"
              value="${escapeHtml(searchQuery)}"
              data-rec-search
              data-heuristic="H7"
            >
          </div>

          ${
            recent.length > 0 && !q
              ? `
            <div class="send-subsection" data-heuristic="H6">
              <h3 class="eyebrow">Recent</h3>
              <div class="send-recent-grid" role="group" aria-label="Recent recipients">
                ${recent
                  .map(
                    (r) => `
                  <button
                    type="button"
                    class="recent-chip"
                    role="radio"
                    aria-checked="${selectedId === r.id}"
                    data-select-recipient="${escapeHtml(r.id)}"
                  >
                    <span class="recipient-avatar" aria-hidden="true">${escapeHtml(getInitials(r.name))}</span>
                    <span class="recent-chip__text">
                      <span class="recent-chip__name">${escapeHtml(r.name)}</span>
                      <span class="recent-chip__date">${escapeHtml(formatShortDate(r.lastSentAt))}</span>
                    </span>
                  </button>
                `
                  )
                  .join("")}
              </div>
            </div>
          `
              : ""
          }

          ${
            filtered.length === 0
              ? `<div class="activity-empty" role="status"><p>No saved recipients found.</p></div>`
              : `
            <div class="recipient-list" role="radiogroup" aria-label="Saved recipients" data-recipient-radiogroup data-heuristic="H4">
              ${filtered
                .map((r, idx) => {
                  const isSelected = selectedId === r.id;
                  const isTabTarget = isSelected || (!selectedId && idx === 0);
                  const flag = getFlagForCurrency(r.currency);
                  const subText = r.type === "bank" ? r.bankName || "Bank account" : "Xionex wallet";
                  const idOrMask = r.xionexId || r.accountMasked;
                  return `
                    <div
                      class="recipient-row"
                      role="radio"
                      aria-checked="${isSelected}"
                      tabindex="${isTabTarget ? "0" : "-1"}"
                      data-recipient-row="${escapeHtml(r.id)}"
                    >
                      <div class="recipient-row__left">
                        <span class="recipient-radio" aria-hidden="true"></span>
                        <span class="recipient-avatar" aria-hidden="true">${escapeHtml(getInitials(r.name))}</span>
                        <div class="recipient-row__info">
                          <span class="recipient-row__name">${escapeHtml(r.name)}</span>
                          <span class="recipient-row__meta">
                            <span>${escapeHtml(subText)}</span>
                            <span aria-hidden="true">&middot;</span>
                            <span class="code">${escapeHtml(idOrMask)}</span>
                            <span aria-hidden="true">&middot;</span>
                            <span class="num">${escapeHtml(formatShortDate(r.lastSentAt))}</span>
                          </span>
                        </div>
                      </div>

                      <div class="recipient-row__right">
                        ${flag}
                        <span class="chip chip--sm">${escapeHtml(r.currency)}</span>
                        <div class="kebab-wrap">
                          <button
                            type="button"
                            class="kebab-btn"
                            aria-label="More options for ${escapeHtml(r.name)}"
                            aria-haspopup="menu"
                            aria-expanded="${openKebabId === r.id}"
                            data-kebab-toggle="${escapeHtml(r.id)}"
                            data-heuristic="H3"
                          >
                            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.5"></circle>
                              <circle cx="12" cy="12" r="1.5"></circle>
                              <circle cx="12" cy="19" r="1.5"></circle>
                            </svg>
                          </button>
                          <div class="kebab-menu" role="menu" ${openKebabId === r.id ? "" : "hidden"}>
                            <button type="button" class="kebab-menu__item kebab-menu__item--danger" role="menuitem" data-remove-recipient="${escapeHtml(r.id)}">
                              Remove
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
          }

          <div class="send-step-actions">
            <button type="button" class="btn btn--primary" data-saved-continue ${selectedId ? "" : "disabled"}>
              Continue
            </button>
          </div>
        </div>
      `;
    }

    return "";
  };

  const render = () => {
    if (activeMethod !== "qr") stopCameraClean();

    const enterCls = isFirstRender ? " send-step-enter" : "";
    isFirstRender = false;

    container.innerHTML = `
      <div class="send-step-stage${enterCls}">
        <h2 class="send-step-heading" tabindex="-1">Choose a recipient</h2>

        <div class="send-method-tabs" role="tablist" aria-label="Recipient method" data-heuristic="H8">
          ${METHODS.map(
            (m) => `
            <button
              type="button"
              role="tab"
              class="send-method-tab"
              aria-selected="${activeMethod === m.id ? "true" : "false"}"
              data-send-method="${m.id}"
            >${m.label}</button>
          `
          ).join("")}
        </div>

        ${renderMethodBody()}
      </div>
    `;

    // Wire 4-method tabs
    container.querySelectorAll("[data-send-method]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.getAttribute("data-send-method");
        if (!next || next === activeMethod) return;
        stopCameraClean();
        clearTimers();
        persistMethod(next);
        render();
      });
    });

    // Wire active method
    if (activeMethod === "xid") {
      const input = container.querySelector("[data-xid-input]");
      if (input) {
        input.addEventListener("input", () => {
          const formatted = autoFormatXidInput(input.value);
          if (formatted !== input.value) input.value = formatted;
          lookupQuery = input.value;
          state.xidQuery = lookupQuery;
          lookupResult = null;
          state.xidLookupResult = null;

          if (lookupDebounce) window.clearTimeout(lookupDebounce);
          const trimmed = lookupQuery.trim();
          if (!trimmed) {
            lookupError = "";
            renderLookupRegion();
            return;
          }

          // Pasted link detection (H7)
          if (trimmed.startsWith("xionex://") || trimmed.includes("/send.html?")) {
            applyPayUriPayload(trimmed, { fromQr: false });
            return;
          }

          // Live check-digit validation after first error, or debounced lookup when complete
          if (looksLikeXidInput(trimmed)) {
            const norm = normalizeXid(trimmed);
            if (norm) {
              lookupDebounce = window.setTimeout(() => runLookup(norm), 400);
            } else if (lookupHadError) {
              lookupErrorKind = "checkdigit";
              lookupError = "That ID doesn't look right. Check the last digit.";
              renderLookupRegion();
            } else {
              lookupError = "";
              renderLookupRegion();
            }
          } else if (EMAIL_RE.test(trimmed)) {
            lookupDebounce = window.setTimeout(() => runLookup(trimmed), 400);
          } else if (lookupHadError && trimmed.includes("@")) {
            lookupError = "Enter a valid email address, like name@email.com.";
            renderLookupRegion();
          }
        });

        input.addEventListener("blur", () => {
          const trimmed = input.value.trim();
          if (!trimmed || lookupResult) return;
          if (trimmed.startsWith("xionex://") || trimmed.includes("/send.html?")) {
            applyPayUriPayload(trimmed, { fromQr: false });
            return;
          }
          runLookup(trimmed);
        });
      }

      container.querySelectorAll("[data-pick-recent-xid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const xid = btn.getAttribute("data-pick-recent-xid") || "";
          lookupQuery = xid;
          state.xidQuery = xid;
          if (input) input.value = xid;
          runLookup(xid);
        });
      });

      renderLookupRegion();
      if (lookupQuery && !lookupResult && !lookupError && !lookupBusy) {
        runLookup(lookupQuery);
      }
    } else if (activeMethod === "qr") {
      const stopBtn = container.querySelector("[data-qr-stop]");
      const uploadBtn = container.querySelector("[data-qr-upload-btn]");
      const fileInput = container.querySelector("[data-qr-file-input]");
      const pasteToggle = container.querySelector("[data-qr-paste-toggle]");
      const pasteBox = container.querySelector("[data-qr-paste-box]");
      const pasteInput = container.querySelector("[data-qr-paste-input]");
      const pasteApply = container.querySelector("[data-qr-paste-apply]");
      const demoBtn = container.querySelector("[data-qr-demo-scan]");

      if (stopBtn) {
        stopBtn.addEventListener("click", () => {
          stopCameraClean();
          renderScannerStatus();
        });
      }

      if (uploadBtn && fileInput) {
        uploadBtn.addEventListener("click", () => fileInput.click());
        fileInput.addEventListener("change", async () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) return;
          const res = await scanner.decodeImage(file);
          fileInput.value = "";
          if (!res || !res.ok || !res.value) {
            camError = "We couldn't read that QR code. Try a clearer photo or paste the ID.";
            renderScannerStatus();
            return;
          }
          handleScannedPayload(res.value);
        });
      }

      if (pasteToggle && pasteBox) {
        pasteToggle.addEventListener("click", () => {
          showPasteBox = !showPasteBox;
          pasteBox.hidden = !showPasteBox;
          if (showPasteBox && pasteInput) pasteInput.focus();
        });
      }

      if (pasteApply && pasteInput) {
        pasteApply.addEventListener("click", () => {
          const val = pasteInput.value.trim();
          if (!val) return;
          handleScannedPayload(val);
        });
      }

      if (demoBtn) {
        demoBtn.addEventListener("click", () => {
          const payload = buildDemoScanPayload(store);
          const res = scanner.demoScan(payload);
          if (res && res.ok && res.value) {
            handleScannedPayload(res.value);
          }
        });
      }

      renderLookupRegion();
      bootCamera();
    } else if (activeMethod === "saved") {
      const searchInput = container.querySelector("[data-rec-search]");
      if (searchInput) {
        searchInput.addEventListener("input", () => {
          searchQuery = searchInput.value;
          state.recipientSearch = searchQuery;
          render();
          const refreshed = container.querySelector("[data-rec-search]");
          if (refreshed) {
            refreshed.focus();
            refreshed.setSelectionRange(searchQuery.length, searchQuery.length);
          }
        });
      }

      const selectSaved = (id, { allowDeselect = true } = {}) => {
        if (allowDeselect && state.recipientId && state.recipientId === id) {
          state.recipientId = null;
          state.recipientSnapshot = null;
          callbacks.onStateChange();
          render();
          return;
        }
        const rec = store.getRecipient(id);
        if (!rec) return;
        state.recipientId = rec.id;
        state.recipientSnapshot = rec;
        state.qrRequestedCurrency = null;
        state.receiveCurrency = rec.type === "wallet" || rec.xionexId ? null : rec.currency;
        callbacks.onStateChange();
        render();
      };

      container.querySelectorAll("[data-select-recipient]").forEach((btn) => {
        btn.addEventListener("click", () => selectSaved(btn.getAttribute("data-select-recipient")));
      });

      container.querySelectorAll("[data-recipient-row]").forEach((row) => {
        row.addEventListener("click", (e) => {
          if (e.target.closest(".kebab-wrap")) return;
          selectSaved(row.getAttribute("data-recipient-row"));
        });
        row.addEventListener("keydown", (e) => {
          if (e.key === " ") {
            e.preventDefault();
            selectSaved(row.getAttribute("data-recipient-row"));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const rowId = row.getAttribute("data-recipient-row");
            if (state.recipientId !== rowId) {
              selectSaved(rowId, { allowDeselect: false });
            }
            if (state.recipientId) callbacks.onContinue();
          }
        });
      });

      container.querySelectorAll("[data-kebab-toggle]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.getAttribute("data-kebab-toggle");
          openKebabId = openKebabId === id ? null : id;
          render();
        });
      });

      container.querySelectorAll("[data-remove-recipient]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.getAttribute("data-remove-recipient");
          const removed = store.removeRecipient(id);
          openKebabId = null;
          if (state.recipientId === id) {
            state.recipientId = null;
            state.recipientSnapshot = null;
          }
          callbacks.onStateChange();
          render();
          if (removed && ui && ui.toast) {
            ui.toast.show({
              title: `${removed.name} removed`,
              message: "You can undo this within 6 seconds.",
              variant: "neutral",
              duration: 6000,
              actionLabel: "Undo",
              onAction: () => {
                store.restoreRecipient(removed);
                render();
              },
            });
          }
        });
      });

      const contBtn = container.querySelector("[data-saved-continue]");
      if (contBtn) {
        contBtn.addEventListener("click", () => {
          if (state.recipientId) callbacks.onContinue();
        });
      }
    }
  };

  // Keyboard shortcuts: "/" focuses ID/email or Saved search; Esc stops camera (H3, H7)
  const onKeydown = (event) => {
    const tag = document.activeElement && document.activeElement.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (event.key === "/" && !typing && !event.ctrlKey && !event.metaKey) {
      const target =
        activeMethod === "xid"
          ? container.querySelector("[data-xid-input]")
          : activeMethod === "saved"
          ? container.querySelector("[data-rec-search]")
          : null;
      if (target) {
        event.preventDefault();
        target.focus();
      }
    } else if (event.key === "Escape" && activeMethod === "qr") {
      stopCameraClean();
      renderScannerStatus();
    }
  };
  document.addEventListener("keydown", onKeydown);

  render();

  return {
    destroy: () => {
      stopCameraClean();
      clearTimers();
      document.removeEventListener("keydown", onKeydown);
    },
  };
}
