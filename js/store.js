/* ==========================================================================
   Xionex Reactive Client Store (localStorage, namespaced "xionex:")
   - Per-user wallets (one per currency in js/config/currencies.js)
   - Transactions with XN-0000XX references & mixed statuses
   - Notifications, preferences, and active session
   - Demo data seeded ONLY if signed-in user has no wallets yet
   - Pub/sub subscribe(callback) + cross-tab storage synchronization
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const NS = "xionex:";
  const SESSION_KEY = `${NS}session`;
  const AUTH_NOTICE_KEY = `${NS}auth_notice`;

  const PREFS_SCHEMA_VERSION = 9;
  const SEED_SCHEMA_VERSION = 9;
  const PROFILE_SCHEMA_VERSION = 9;
  const AUTH_USERS_KEY = "xionex_auth_users_v1";

  const TIER_LIMITS = {
    Basic: { maxPerTransferPkr: 500000, dailyPkr: 1000000 },
    Verified: { maxPerTransferPkr: 2000000, dailyPkr: 5000000 },
    Premium: { maxPerTransferPkr: 10000000, dailyPkr: 25000000 },
  };

  const TRANSFER_LIMITS = {
    minPkr: 1,
    maxPerTransferPkr: 500000,
    dailyPkr: 1000000,
    cancelWindowMs: 30 * 1000,
    rateLockMs: 60 * 1000,
    exchangeRateLockMs: 30 * 1000,
    settleDelayMs: 3000,
    exchangeSettleDelayMs: 1500,
  };

  const DEFAULT_PREFS = {
    schemaVersion: PREFS_SCHEMA_VERSION,
    hideBalance: false,
    showEmptyWallets: false,
    widgetOrder: [
      "hero",
      "rates-watch",
      "wallets",
      "activity",
      "allocation",
      "profile-progress",
    ],
    hiddenWidgets: [],
    activityFilters: { q: "", type: "All", status: "All" },
    sidebarCollapsed: false,
    tourSeen: false,
    lastRecipientId: null,
    lastWalletCode: null,
    lastExchangeFrom: "USD",
    lastExchangeTo: "PKR",
    lastSupportTopic: "All",
    lastSupportCategory: "",
    lastProfileSection: "details",
    lastPayoutAccountId: null,
    lastPayoutMethodId: null,
  };

  const listeners = new Set();

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  function userKey(bucket, email) {
    // BACKEND HOOK: separate localStorage namespace "xionex:sb:<userId>:" in Supabase mode
    if (global.XionexBackend && global.XionexBackend.enabled) {
      const sess = readJson(SESSION_KEY, null);
      if (sess && sess.uid) return `${NS}sb:${sess.uid}:${bucket}`;
    }
    const clean = String(email || "").trim().toLowerCase();
    return `${NS}${bucket}:${clean}`;
  }

  function notify(reason) {
    const snapshot = {
      reason,
      session: getSession(),
    };
    listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch (err) {
        console.error("[Xionex.store] subscriber error:", err);
      }
    });
  }

  /* ------------------------------------------------------------------------
     1. Date Formatting ("3 Dec 2026, 8:15 pm" via Intl.DateTimeFormat)
     ------------------------------------------------------------------------ */
  const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  function formatDate(input, overrideFormat) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return "—";
    let fmtPref = overrideFormat || "DD MMM YYYY";
    if (!overrideFormat) {
      try {
        const s = getSession();
        if (s && s.email) {
          const prof = readJson(userKey("profile", s.email), null);
          if (prof && prof.preferences && prof.preferences.dateFormat) {
            fmtPref = prof.preferences.dateFormat;
          }
        }
      } catch {
        // Ignore
      }
    }
    if (fmtPref === "DD/MM/YYYY") {
      const dd = String(d.getDate()).padStart(2, "0");
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const yyyy = d.getFullYear();
      const hh = String(d.getHours()).padStart(2, "0");
      const min = String(d.getMinutes()).padStart(2, "0");
      return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    }
    return dateFormatter
      .format(d)
      .replace(/\b(AM|PM|a\.m\.|p\.m\.)\b/gi, (m) =>
        m.toLowerCase().replace(/\./g, "")
      );
  }

  /* ------------------------------------------------------------------------
     2. Session Management & Flash Redirect Notice
     ------------------------------------------------------------------------ */
  function getSession() {
    const stored = readJson(SESSION_KEY, null);
    if (stored && stored.email) return stored;

    // Fallback bridge from legacy auth.js sessionStorage key if present
    try {
      const legacy = sessionStorage.getItem("xionex_auth_session_v1");
      if (legacy) {
        const parsed = JSON.parse(legacy);
        if (parsed && parsed.email) {
          const synced = {
            email: parsed.email,
            name: parsed.name || parsed.email.split("@")[0],
            signedInAt: parsed.signedInAt || new Date().toISOString(),
            lastActivity: Date.now(),
          };
          writeJson(SESSION_KEY, synced);
          return synced;
        }
      }
    } catch {
      // Ignore storage access errors
    }
    return null;
  }

  function setSession(user) {
    if (!user || !user.email) return null;
    const record = {
      // BACKEND HOOK: carry Supabase uid and real xionexId on session
      uid: user.uid || null,
      xionexId: user.xionexId || null,
      email: String(user.email).trim().toLowerCase(),
      name: String(user.name || "").trim() || user.email.split("@")[0],
      signedInAt: user.signedInAt || new Date().toISOString(),
      lastActivity: Date.now(),
    };
    writeJson(SESSION_KEY, record);
    ensureUserSeeded(record.email);
    notify("session");
    return record;
  }

  function touchActivity() {
    const session = getSession();
    if (!session) return;
    session.lastActivity = Date.now();
    writeJson(SESSION_KEY, session);
  }

  function clearSession() {
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem("xionex_auth_session_v1");
    } catch {
      // Ignore storage errors
    }
    notify("session-cleared");
  }

  function setAuthNotice(message) {
    try {
      sessionStorage.setItem(AUTH_NOTICE_KEY, String(message || ""));
    } catch {
      // Ignore
    }
  }

  function consumeAuthNotice() {
    try {
      const msg = sessionStorage.getItem(AUTH_NOTICE_KEY) || "";
      if (msg) sessionStorage.removeItem(AUTH_NOTICE_KEY);
      return msg;
    } catch {
      return "";
    }
  }

  /* ------------------------------------------------------------------------
     3. Realistic Per-User Demo Seeding (ONLY when user has no wallets yet)
     ------------------------------------------------------------------------ */
  function maskedWalletNumber(index) {
    const suffix = String(11 + index * 13).padStart(4, "0");
    return `•••• ${suffix}`;
  }

  function buildDemoTransactions() {
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    const rUsdPkr = Number(((Xionex.rates && Xionex.rates.getRate("USD", "PKR")) || 0).toFixed(2));
    const rAedPkr = Number(((Xionex.rates && Xionex.rates.getRate("AED", "PKR")) || 0).toFixed(2));
    const rUsdAed = Number(((Xionex.rates && Xionex.rates.getRate("USD", "AED")) || 0).toFixed(4));

    const ex1Receive = Number((250 * rUsdPkr).toFixed(2));
    const ex1Fee = Number(Math.max(0.5, 250 * 0.0025).toFixed(2));
    const ex2Receive = Number((500 * rAedPkr).toFixed(2));
    const ex2Fee = Number(Math.max(0.5, 500 * 0.0025).toFixed(2));
    const send1Receive = Number((120 * rUsdAed).toFixed(2));

    return [
      {
        ref: "XN-000024",
        type: "Deposit",
        amount: 500,
        currency: "PKR",
        status: "Completed",
        counterparty: "Local Bank Rail",
        note: "Initial demo balance",
        createdAt: new Date(now - 2 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000023",
        type: "Send",
        amount: -120,
        currency: "USD",
        targetCurrency: "AED",
        receiveAmount: send1Receive,
        rate: rUsdAed,
        fee: 0.6,
        status: "Pending",
        counterparty: "Bilal Ahmed · Dubai",
        note: "Clearing on local rail",
        createdAt: new Date(now - 6 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000022",
        type: "Exchange",
        amount: -250,
        currency: "USD",
        targetCurrency: "PKR",
        receiveAmount: ex1Receive,
        rate: rUsdPkr,
        fee: ex1Fee,
        status: "Completed",
        counterparty: "USD → PKR Desk",
        note: "Mid-market conversion",
        createdAt: new Date(now - 1 * day - 3 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000021",
        type: "Fee",
        amount: -ex1Fee,
        currency: "USD",
        status: "Completed",
        counterparty: "Xionex Fee",
        linkedRef: "XN-000022",
        note: "Transparent 0.25% exchange fee",
        createdAt: new Date(now - 1 * day - 3 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000019",
        type: "Exchange",
        amount: -500,
        currency: "AED",
        targetCurrency: "PKR",
        receiveAmount: ex2Receive,
        rate: rAedPkr,
        fee: ex2Fee,
        status: "Completed",
        counterparty: "AED → PKR Desk",
        note: "Mid-market conversion",
        createdAt: new Date(now - 2 * day - 4 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000027",
        type: "Withdrawal",
        amount: -20000,
        currency: "PKR",
        payoutPKR: 20000,
        totalDebit: 20200,
        rate: 1,
        exchangeFee: 0,
        withdrawFee: 200,
        fee: 200,
        status: "Completed",
        counterparty: "JazzCash · 0300 ••••567",
        payoutAccountId: "pa-demo-1",
        payoutMethodId: "jazzcash",
        payoutMethodName: "JazzCash",
        accountMasked: "0300 ••••567",
        holderName: "Saad Mehmood",
        speedText: "Within minutes",
        note: "Withdrawal to JazzCash",
        createdAt: new Date(now - 5 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000026",
        type: "Fee",
        amount: -200,
        currency: "PKR",
        status: "Completed",
        counterparty: "Xionex Fee",
        linkedRef: "XN-000027",
        note: "Withdrawal fee for XN-000027",
        createdAt: new Date(now - 5 * hour).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000025",
        type: "Withdrawal",
        amount: -50000,
        currency: "PKR",
        payoutPKR: 50000,
        totalDebit: 50050,
        rate: 1,
        exchangeFee: 0,
        withdrawFee: 50,
        fee: 50,
        status: "Completed",
        counterparty: "HBL · PK•• •••• 4821",
        payoutAccountId: "pa-demo-2",
        payoutMethodId: "hbl",
        payoutMethodName: "HBL",
        accountMasked: "PK•• •••• 4821",
        holderName: "Saad Mehmood",
        speedText: "Same day",
        note: "Withdrawal to HBL",
        createdAt: new Date(now - 2 * day).toISOString(),
        isDemo: true,
      },
      {
        ref: "XN-000020",
        type: "Send",
        amount: -45,
        currency: "GBP",
        targetCurrency: "GBP",
        receiveAmount: 45,
        rate: 1,
        fee: 0,
        status: "Failed",
        counterparty: "Omar Farooq · London",
        note: "Recipient account check failed",
        createdAt: new Date(now - 3 * day).toISOString(),
        isDemo: true,
      },
    ];
  }

  function ensureUserSeeded(email) {
    if (!email) return;
    const wKey = userKey("wallets", email);
    const sKey = userKey("seedVersion", email);
    const existing = readJson(wKey, null);
    const seedVer = Number(readJson(sKey, 0)) || 0;

    if (Array.isArray(existing) && existing.length > 0) {
      if (seedVer < SEED_SCHEMA_VERSION) {
        const tKey = userKey("transactions", email);
        const curTxs = readJson(tKey, []);
        const freshDemo = buildDemoTransactions();
        const demoRefs = new Set(freshDemo.map((d) => d.ref));
        const userTxs = curTxs.filter((t) => !demoRefs.has(t.ref));
        writeJson(tKey, [...userTxs, ...freshDemo]);
        writeJson(sKey, SEED_SCHEMA_VERSION);
      }
      ensurePayoutAccountsSeeded(email);
      return;
    }

    const currencies = Xionex.currencies
      ? Xionex.currencies.getAll()
      : [
          { code: "USD" },
          { code: "PKR" },
          { code: "AED" },
          { code: "SAR" },
          { code: "GBP" },
          { code: "EUR" },
          { code: "CAD" },
        ];

    // BACKEND HOOK: ZERO START in Supabase mode — never seed demo financial or list data
    if (global.XionexBackend && global.XionexBackend.enabled) {
      const pKey = userKey("prefs", email);
      if (!readJson(pKey, null)) writeJson(pKey, { ...DEFAULT_PREFS });
      return;
    }

    const wallets = currencies.map((c, idx) => ({
      currency: c.code,
      balance: c.code === "PKR" ? 500 : 0,
      walletNumber: maskedWalletNumber(idx),
      isDemo: true,
    }));
    writeJson(wKey, wallets);

    const demoTransactions = buildDemoTransactions();
    writeJson(userKey("transactions", email), demoTransactions);
    writeJson(sKey, SEED_SCHEMA_VERSION);

    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    const demoNotifications = [
      {
        id: "ntf-1",
        title: "Transfer XN-000023 pending",
        message: "USD 120.00 to Bilal Ahmed is clearing on the Dubai rail.",
        read: false,
        createdAt: new Date(now - 6 * hour).toISOString(),
        isDemo: true,
      },
      {
        id: "ntf-2",
        title: "Deposit completed",
        message: "PKR 500.00 was credited to wallet •••• 0024.",
        read: false,
        createdAt: new Date(now - 2 * hour).toISOString(),
        isDemo: true,
      },
      {
        id: "ntf-3",
        title: "Security reminder",
        message: "Your session automatically locks after 15 minutes of inactivity.",
        read: true,
        createdAt: new Date(now - 1 * day).toISOString(),
        isDemo: true,
      },
    ];
    writeJson(userKey("notifications", email), demoNotifications);

    const pKey = userKey("prefs", email);
    if (!readJson(pKey, null)) {
      writeJson(pKey, { ...DEFAULT_PREFS });
    }

    ensureRecipientsSeeded(email);
    ensurePayoutAccountsSeeded(email);
  }

  function ensureRecipientsSeeded(email) {
    // BACKEND HOOK: zero start in Supabase mode (no demo recipients)
    if (global.XionexBackend && global.XionexBackend.enabled) return;
    if (!email) return;
    const rKey = userKey("recipients", email);
    const existing = readJson(rKey, null);
    if (Array.isArray(existing)) return;

    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    const demoRecipients = [
      {
        id: "rec-bilal-ae",
        type: "bank",
        name: "Bilal Ahmed",
        bankName: "Emirates NBD",
        accountMasked: "•••• 3456",
        iban: "AE070331234567890123456",
        country: "AE",
        currency: "AED",
        createdAt: new Date(now - 14 * day).toISOString(),
        lastSentAt: new Date(now - 6 * hour).toISOString(),
        isDemo: true,
      },
      {
        id: "rec-ayesha-pk",
        type: "wallet",
        name: "Ayesha Khan",
        email: "ayesha.khan@xionex.demo",
        phone: "+92 300 4128901",
        accountMasked: "•••• 8901",
        country: "PK",
        currency: "PKR",
        createdAt: new Date(now - 21 * day).toISOString(),
        lastSentAt: new Date(now - 2 * day).toISOString(),
        isDemo: true,
      },
      {
        id: "rec-daniel-gb",
        type: "bank",
        name: "Daniel Moore",
        bankName: "Barclays UK",
        accountMasked: "•••• 6819",
        iban: "GB29NWBK60161331926819",
        country: "GB",
        currency: "GBP",
        createdAt: new Date(now - 30 * day).toISOString(),
        lastSentAt: new Date(now - 5 * day).toISOString(),
        isDemo: true,
      },
    ];
    writeJson(rKey, demoRecipients);
  }

  let debugFundsApplied = false;

  function applyDebugFundsIfRequested(email) {
    // BACKEND HOOK: disable ?debug=funds in Supabase mode (use Add money RPC for test funds)
    if (global.XionexBackend && global.XionexBackend.enabled) return;
    if (debugFundsApplied || !email) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (!params.getAll("debug").includes("funds")) return;
      debugFundsApplied = true;
      const wKey = userKey("wallets", email);
      const wallets = readJson(wKey, []);
      if (!Array.isArray(wallets) || !wallets.length) return;
      let changed = false;
      wallets.forEach((w) => {
        if (w.currency === "PKR" && Number(w.balance) !== 250000) {
          w.balance = 250000;
          changed = true;
        }
        if (w.currency === "USD" && Number(w.balance) !== 2000) {
          w.balance = 2000;
          changed = true;
        }
      });
      if (changed) writeJson(wKey, wallets);
    } catch {
      // Ignore
    }
  }

  function ensureAlertsSeeded(email) {
    // BACKEND HOOK: zero start in Supabase mode (no demo alerts)
    if (global.XionexBackend && global.XionexBackend.enabled) return;
    if (!email) return;
    const aKey = userKey("alerts", email);
    const existing = readJson(aKey, null);
    if (Array.isArray(existing)) return;
    const nowIso = new Date().toISOString();
    writeJson(aKey, [
      {
        id: "alrt-demo-1",
        from: "USD",
        to: "PKR",
        direction: "above",
        target: 280.0,
        enabled: true,
        createdAt: nowIso,
        triggeredAt: null,
        isDemo: true,
      },
    ]);
  }

  function ensureTicketsSeeded(email) {
    // BACKEND HOOK: zero start in Supabase mode (no demo tickets)
    if (global.XionexBackend && global.XionexBackend.enabled) return;
    if (!email) return;
    const tKey = userKey("tickets", email);
    const existing = readJson(tKey, null);
    if (Array.isArray(existing)) return;

    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    writeJson(tKey, [
      {
        id: "tkt-demo-2",
        reference: "SP-000012",
        category: "Sending money",
        subject: "Checking clearing time for XN-000023",
        message: "Hi team, my transfer XN-000023 to Dubai is still showing Pending. Could you confirm when it clears?",
        relatedReference: "XN-000023",
        status: "Waiting for you",
        createdAt: new Date(now - 5 * hour).toISOString(),
        updatedAt: new Date(now - 45 * 60 * 1000).toISOString(),
        unread: true,
        messages: [
          {
            from: "you",
            text: "Hi team, my transfer XN-000023 to Dubai is still showing Pending. Could you confirm when it clears?",
            at: new Date(now - 5 * hour).toISOString(),
          },
          {
            from: "support",
            text: "Hello! We checked XN-000023 on the simulated Dubai rail. Could you confirm the recipient's bank branch name so we can finish the demo check?",
            at: new Date(now - 45 * 60 * 1000).toISOString(),
          },
        ],
        attachments: [],
        rating: null,
        isDemo: true,
      },
      {
        id: "tkt-demo-1",
        reference: "SP-000011",
        category: "Exchange and rates",
        subject: "Question about 0.25% exchange fee on XN-000022",
        message: "I converted USD 250 to PKR and wanted to check how the USD 0.63 fee was calculated.",
        relatedReference: "XN-000022",
        status: "Resolved",
        createdAt: new Date(now - 1 * day - 2 * hour).toISOString(),
        updatedAt: new Date(now - 1 * day).toISOString(),
        unread: false,
        messages: [
          {
            from: "you",
            text: "I converted USD 250 to PKR and wanted to check how the USD 0.63 fee was calculated.",
            at: new Date(now - 1 * day - 2 * hour).toISOString(),
          },
          {
            from: "support",
            text: "Thanks for reaching out! Exchanges carry a transparent 0.25% fee (minimum 0.50) with zero hidden spread: 0.25% of USD 250.00 is USD 0.63. Hope that helps!",
            at: new Date(now - 1 * day).toISOString(),
          },
        ],
        attachments: [],
        rating: 5,
        isDemo: true,
      },
    ]);
  }

  function readAuthUsers() {
    try {
      const raw = localStorage.getItem(AUTH_USERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeAuthUsers(users) {
    try {
      localStorage.setItem(AUTH_USERS_KEY, JSON.stringify(users));
    } catch {
      // Ignore
    }
  }

  async function sha256Salted(password, salt) {
    const payload = `${salt}:${password}`;
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === "function") {
      const data = new TextEncoder().encode(payload);
      const digest = await global.crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    }
    throw new Error("Web Crypto SHA-256 requires a secure context.");
  }

  function genSaltHex() {
    const bytes = new Uint8Array(16);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function fallbackLuhnCheck(sevenDigits) {
    const s = String(sevenDigits || "").replace(/\D/g, "");
    if (s.length !== 7) return 0;
    let sum = 0;
    for (let i = 0; i < 7; i += 1) {
      let d = Number(s[6 - i]);
      if (i % 2 === 0) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    return (10 - (sum % 10)) % 10;
  }

  function generateUniqueXid(existingIds) {
    if (Xionex.xid && typeof Xionex.xid.generateXid === "function") {
      return Xionex.xid.generateXid(existingIds);
    }
    const used = new Set(existingIds || []);
    for (let a = 0; a < 100; a += 1) {
      let seven = "";
      for (let i = 0; i < 7; i += 1) seven += String(Math.floor(Math.random() * 10));
      if (seven.startsWith("0000")) seven = `4${seven.slice(1)}`;
      const cand = `XNX-${seven.slice(0, 4)}-${seven.slice(4)}${fallbackLuhnCheck(seven)}`;
      if (!used.has(cand)) return cand;
    }
    const f = String(Date.now()).slice(-7).padStart(7, "4");
    return `XNX-${f.slice(0, 4)}-${f.slice(4)}${fallbackLuhnCheck(f)}`;
  }

  function normalizeXidStr(raw) {
    if (Xionex.xid && typeof Xionex.xid.normalizeXid === "function") {
      return Xionex.xid.normalizeXid(raw);
    }
    const m = /^(?:XNX[\s-]*)?(\d{4})[\s-]*(\d{4})$/.exec(String(raw || "").trim().toUpperCase());
    return m ? `XNX-${m[1]}-${m[2]}` : "";
  }

  function maskEmailAddr(raw) {
    if (Xionex.xid && typeof Xionex.xid.maskEmail === "function") {
      return Xionex.xid.maskEmail(raw);
    }
    const email = String(raw || "").trim();
    const at = email.indexOf("@");
    if (at <= 0) return email;
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    return local.length <= 2 ? `${local[0] || "*"}••@${domain}` : `${local.slice(0, 2)}•••${local.slice(-1)}@${domain}`;
  }

  function ensureAllAuthUsersHaveXid() {
    const users = readAuthUsers();
    const existingIds = users.map((u) => u.xionexId).filter(Boolean);
    let changed = false;
    users.forEach((u) => {
      if (!u.xionexId || !normalizeXidStr(u.xionexId)) {
        u.xionexId = generateUniqueXid(existingIds);
        existingIds.push(u.xionexId);
        changed = true;
      }
    });
    if (changed) writeAuthUsers(users);
    return users;
  }

  function ensureProfileSeeded(email) {
    if (!email) return;
    const users = ensureAllAuthUsersHaveXid();
    const pKey = userKey("profile", email);
    const existing = readJson(pKey, null);

    let authUser = users.find((u) => u.email === email);
    if (!authUser) {
      const session = getSession() || {};
      const existingIds = users.map((u) => u.xionexId).filter(Boolean);
      // BACKEND HOOK: never invent a client-side Xionex ID in Supabase mode
      const isBackend = Boolean(global.XionexBackend && global.XionexBackend.enabled);
      const assignedXid =
        (session && session.xionexId) ||
        (existing && existing.xionexId) ||
        (isBackend ? "" : generateUniqueXid(existingIds));
      authUser = {
        email,
        name: session.name || email.split("@")[0],
        xionexId: assignedXid,
        createdAt: new Date().toISOString(),
      };
      users.push(authUser);
      writeAuthUsers(users);
    }

    if (existing && existing.schemaVersion === PROFILE_SCHEMA_VERSION && existing.xionexId) return;

    if (existing) {
      // Migrate existing profile preserving user edits and assigning immutable xionexId
      const migrated = {
        ...existing,
        schemaVersion: PROFILE_SCHEMA_VERSION,
        xionexId: existing.xionexId || authUser.xionexId,
        discoverableByEmail:
          typeof existing.discoverableByEmail === "boolean" ? existing.discoverableByEmail : true,
      };
      writeJson(pKey, migrated);
      return;
    }

    const session = getSession() || {};
    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;

    const fullName = authUser.name || session.name || email.split("@")[0];
    const phone = authUser.phone || "300 4829104";
    const cnic = authUser.cnic || "35202-4829104-1";
    const dob = authUser.dob || "1996-05-14";
    const gender = authUser.gender || "";
    const country = authUser.country || "Pakistan";
    const createdAt = authUser.createdAt || new Date(now - 14 * day).toISOString();

    const txs = readJson(userKey("transactions", email), []);
    const hasDeposit = txs.some((t) => t.type === "Deposit" && t.status === "Completed");

    writeJson(pKey, {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      xionexId: authUser.xionexId,
      discoverableByEmail: true,
      fullName,
      email,
      phone,
      cnic,
      dob,
      gender,
      country,
      photoDataUrl: null,
      createdAt,
      tier: "Basic",
      verification: {
        emailVerified: true,
        phoneVerified: Boolean(phone),
        identityDetails: Boolean(cnic && dob),
        firstDeposit: hasDeposit,
      },
      pendingVerification: {
        email: null,
        phone: null,
      },
      verificationReview: null,
      security: {
        twoStep: false,
        signInAlerts: true,
        passwordChangedAt: createdAt,
      },
      sessions: [
        {
          id: "sess-1",
          device: "Windows Desktop",
          browser: "Chrome 131",
          location: "Lahore, PK",
          lastActiveAt: new Date(now - 2 * 60 * 1000).toISOString(),
          current: true,
          isDemo: true,
        },
        {
          id: "sess-2",
          device: "iPhone 15 Pro",
          browser: "Safari Mobile",
          location: "Lahore, PK",
          lastActiveAt: new Date(now - 3 * hour).toISOString(),
          current: false,
          isDemo: true,
        },
        {
          id: "sess-3",
          device: "MacBook Air",
          browser: "Edge 131",
          location: "Islamabad, PK",
          lastActiveAt: new Date(now - 2 * day).toISOString(),
          current: false,
          isDemo: true,
        },
      ],
      signInHistory: [
        { id: "sh-1", at: new Date(now - 25 * 60 * 1000).toISOString(), device: "Windows Desktop · Chrome", location: "Lahore, PK", result: "Success", isDemo: true },
        { id: "sh-2", at: new Date(now - 5 * hour).toISOString(), device: "iPhone 15 Pro · Safari", location: "Lahore, PK", result: "Success", isDemo: true },
        { id: "sh-3", at: new Date(now - 1 * day - 2 * hour).toISOString(), device: "Unknown Linux · Firefox", location: "Frankfurt, DE", result: "Blocked", isDemo: true },
        { id: "sh-4", at: new Date(now - 2 * day).toISOString(), device: "MacBook Air · Edge", location: "Islamabad, PK", result: "Success", isDemo: true },
        { id: "sh-5", at: new Date(now - 4 * day).toISOString(), device: "Windows Desktop · Chrome", location: "Lahore, PK", result: "Success", isDemo: true },
        { id: "sh-6", at: new Date(now - 6 * day).toISOString(), device: "iPhone 15 Pro · Safari", location: "Karachi, PK", result: "Success", isDemo: true },
      ],
      preferences: {
        defaultWallet: "PKR",
        displayCurrency: "PKR",
        dateFormat: "DD MMM YYYY",
        hideBalance: false,
        pauseAnimations: false,
      },
      notificationPrefs: {
        transfers: true,
        rateAlerts: true,
        supportReplies: true,
        securityAlerts: true,
      },
      closure: null,
      isDemo: true,
    });
  }

  function requireEmail() {
    const s = getSession();
    if (!s || !s.email) return null;
    ensureUserSeeded(s.email);
    ensureRecipientsSeeded(s.email);
    ensureAlertsSeeded(s.email);
    ensureTicketsSeeded(s.email);
    ensureProfileSeeded(s.email);
    applyDebugFundsIfRequested(s.email);
    return s.email;
  }

  /* ------------------------------------------------------------------------
     4. Public Data API
     ------------------------------------------------------------------------ */
  function getWallets() {
    const email = requireEmail();
    if (!email) return [];
    // BACKEND HOOK: read live wallets from Supabase money adapter cache
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.money) {
      const live = global.XionexBackend.money.getCachedWallets();
      if (Array.isArray(live) && live.length) return live;
      const codes = ["USD", "PKR", "AED", "SAR", "GBP", "EUR", "CAD"];
      return codes.map((c, idx) => ({
        currency: c,
        balance: 0,
        walletNumber: maskedWalletNumber(idx),
        isDemo: false,
      }));
    }
    return readJson(userKey("wallets", email), []);
  }

  function getWallet(currency) {
    return getWallets().find((w) => w.currency === currency) || null;
  }

  function getPrimaryWalletNumber() {
    const pkr = getWallet("PKR");
    if (pkr) return pkr.walletNumber;
    const first = getWallets()[0];
    return first ? first.walletNumber : "•••• 0011";
  }

  function nextReferenceNumber(list) {
    let maxNum = 24;
    list.forEach((tx) => {
      const m = /^XN-(\d+)$/.exec(tx.ref || "");
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    });
    return `XN-${String(maxNum + 1).padStart(6, "0")}`;
  }

  function getTransactions(filters) {
    const email = requireEmail();
    if (!email) return [];
    // BACKEND HOOK: read live transactions from Supabase money adapter cache
    const list =
      global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.money
        ? global.XionexBackend.money.getCachedTransactions()
        : readJson(userKey("transactions", email), []);
    if (!filters) return list;

    const q = String(filters.q || "").trim().toLowerCase();
    const type = filters.type && filters.type !== "All" ? filters.type : "";
    const status = filters.status && filters.status !== "All" ? filters.status : "";

    return list.filter((tx) => {
      if (type && tx.type !== type) return false;
      if (status && tx.status !== status) return false;
      if (q) {
        const hay = `${tx.ref} ${tx.type} ${tx.currency} ${tx.counterparty || ""} ${tx.note || ""} ${tx.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function hasPendingTransactions() {
    return getTransactions({ status: "Pending" }).length > 0;
  }

  function addTransaction(payload) {
    const email = requireEmail();
    if (!email) return null;

    const tKey = userKey("transactions", email);
    const list = readJson(tKey, []);
    const record = {
      ref: payload.ref || nextReferenceNumber(list),
      type: payload.type || "Send",
      amount: Number(payload.amount) || 0,
      currency: payload.currency || "PKR",
      targetCurrency: payload.targetCurrency || undefined,
      status: payload.status || "Completed",
      counterparty: payload.counterparty || "Xionex Wallet",
      note: payload.note || "",
      createdAt: payload.createdAt || new Date().toISOString(),
      isDemo: payload.isDemo !== undefined ? Boolean(payload.isDemo) : true,
    };

    list.unshift(record);
    writeJson(tKey, list);

    // Apply balance delta if Completed and requested
    if (payload.applyBalance !== false && record.status === "Completed") {
      const wKey = userKey("wallets", email);
      const wallets = readJson(wKey, []);
      const target = wallets.find((w) => w.currency === record.currency);
      if (target) {
        target.balance = Number((target.balance + record.amount).toFixed(2));
        writeJson(wKey, wallets);
      }
    }

    notify("transactions");
    return record;
  }

  function deposit({ currency = "PKR", amount = 0, note = "Added money", idempotencyKey }) {
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    // BACKEND HOOK: route Add money through Supabase deposit RPC
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.money) {
      const key = idempotencyKey || global.XionexBackend.money.newIdempotencyKey();
      global.XionexBackend.money.deposit(currency, numeric, key).then((res) => {
        if (!res.ok && Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Could not add money",
            message: res.error || "Please try again.",
            variant: "error",
            duration: 4200,
          });
        }
      });
      return {
        ref: "PENDING",
        type: "Deposit",
        amount: numeric,
        currency,
        status: "Completed",
        note,
        createdAt: new Date().toISOString(),
      };
    }
    const tx = addTransaction({
      type: "Deposit",
      amount: numeric,
      currency,
      status: "Completed",
      counterparty: "Local Bank Rail",
      note,
      applyBalance: true,
    });
    if (tx) {
      addNotification({
        title: "Money added",
        message: `${currency} ${Xionex.currencies ? Xionex.currencies.format(numeric, currency) : numeric.toFixed(2)} added (${tx.ref}).`,
      });
    }
    return tx;
  }

  function getNotifications() {
    // BACKEND HOOK
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.notifications) {
      return global.XionexBackend.notifications.getCached();
    }
    const email = requireEmail();
    if (!email) return [];
    return readJson(userKey("notifications", email), []);
  }

  function getUnreadCount() {
    // BACKEND HOOK
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.notifications) {
      return global.XionexBackend.notifications.unreadCount();
    }
    return getNotifications().filter((n) => !n.read).length;
  }

  function addNotification({ title, message, category }) {
    // BACKEND HOOK: in Supabase mode, DB triggers + explicit recordEvent create notifications
    if (global.XionexBackend && global.XionexBackend.enabled) return null;
    const email = requireEmail();
    if (!email) return null;
    const prof = readJson(userKey("profile", email), null);
    const np = (prof && prof.notificationPrefs) || {};
    const tLower = String(title || "").toLowerCase();
    const resolvedCat =
      category ||
      (tLower.includes("password") || tLower.includes("two-step") || tLower.includes("signed out")
        ? "securityAlerts"
        : tLower.includes("rate alert")
        ? "rateAlerts"
        : tLower.includes("support") || tLower.includes("reply")
        ? "supportReplies"
        : tLower.includes("transfer") || tLower.includes("exchange") || tLower.includes("money")
        ? "transfers"
        : "securityAlerts");
    if (resolvedCat !== "securityAlerts" && np[resolvedCat] === false) {
      return null;
    }
    const nKey = userKey("notifications", email);
    const list = readJson(nKey, []);
    const item = {
      id: `ntf-${Date.now()}`,
      title: title || "Update",
      message: message || "",
      category: resolvedCat,
      read: false,
      createdAt: new Date().toISOString(),
      isDemo: true,
    };
    list.unshift(item);
    writeJson(nKey, list.slice(0, 25));
    notify("notifications");
    return item;
  }

  function markNotificationRead(id) {
    // BACKEND HOOK
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.notifications) {
      global.XionexBackend.notifications.markRead(id);
      return;
    }
    const email = requireEmail();
    if (!email) return;
    const nKey = userKey("notifications", email);
    const list = readJson(nKey, []);
    const item = list.find((n) => n.id === id);
    if (item && !item.read) {
      item.read = true;
      writeJson(nKey, list);
      notify("notifications");
    }
  }

  function markAllNotificationsRead() {
    // BACKEND HOOK
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.notifications) {
      global.XionexBackend.notifications.markAllRead();
      return;
    }
    const email = requireEmail();
    if (!email) return;
    const nKey = userKey("notifications", email);
    const list = readJson(nKey, []);
    list.forEach((n) => {
      n.read = true;
    });
    writeJson(nKey, list);
    notify("notifications");
  }

  function getPreferences() {
    const email = requireEmail();
    if (!email) return { ...DEFAULT_PREFS };
    const pKey = userKey("prefs", email);
    const stored = readJson(pKey, null);
    if (!stored || stored.schemaVersion !== PREFS_SCHEMA_VERSION) {
      // Bump schema version & discard old incompatible preferences cleanly
      const fresh = {
        ...DEFAULT_PREFS,
        schemaVersion: PREFS_SCHEMA_VERSION,
        widgetOrder: DEFAULT_PREFS.widgetOrder.slice(),
        hiddenWidgets: [],
      };
      writeJson(pKey, fresh);
      return fresh;
    }
    return {
      ...DEFAULT_PREFS,
      ...stored,
    };
  }

  /* ------------------------------------------------------------------------
     5. Recipients, Limits, FX Quote, Rate Lock & Atomic Send Transfers
     ------------------------------------------------------------------------ */
  function getRecipients() {
    const email = requireEmail();
    if (!email) return [];
    return readJson(userKey("recipients", email), []);
  }

  function getRecipient(id) {
    if (!id) return null;
    return getRecipients().find((r) => r.id === id) || null;
  }

  function maskIdentifier(raw) {
    const clean = String(raw || "").replace(/\s+/g, "");
    if (clean.length <= 4) return `•••• ${clean || "0000"}`;
    return `•••• ${clean.slice(-4)}`;
  }

  function addRecipient(payload) {
    const email = requireEmail();
    if (!email) return null;
    const rKey = userKey("recipients", email);
    const list = readJson(rKey, []);
    const nowIso = new Date().toISOString();
    const record = {
      id: payload.id || `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: payload.type === "bank" ? "bank" : "wallet",
      name: String(payload.name || "").trim(),
      xionexId: payload.xionexId ? String(payload.xionexId).trim().toUpperCase() : undefined,
      email: payload.email ? String(payload.email).trim().toLowerCase() : undefined,
      phone: payload.phone ? String(payload.phone).trim() : undefined,
      bankName: payload.bankName ? String(payload.bankName).trim() : undefined,
      iban: payload.iban ? String(payload.iban).replace(/\s+/g, "").toUpperCase() : undefined,
      accountMasked:
        payload.accountMasked ||
        maskIdentifier(payload.iban || payload.accountNumber || payload.phone || payload.email),
      country: payload.country || "PK",
      currency: payload.currency || "PKR",
      createdAt: payload.createdAt || nowIso,
      lastSentAt: payload.lastSentAt || null,
      isDemo: payload.isDemo !== undefined ? Boolean(payload.isDemo) : false,
    };

    list.unshift(record);
    writeJson(rKey, list);
    notify("recipients");
    return record;
  }

  function removeRecipient(id) {
    const email = requireEmail();
    if (!email || !id) return null;
    const rKey = userKey("recipients", email);
    const list = readJson(rKey, []);
    const idx = list.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    writeJson(rKey, list);
    notify("recipients");
    return removed;
  }

  function restoreRecipient(record) {
    const email = requireEmail();
    if (!email || !record || !record.id) return null;
    const rKey = userKey("recipients", email);
    const list = readJson(rKey, []);
    if (list.some((r) => r.id === record.id)) return record;
    list.unshift(record);
    writeJson(rKey, list);
    notify("recipients");
    return record;
  }

  function toPkrEquivalent(amount, currency) {
    const num = Number(amount) || 0;
    if (currency === "PKR") return num;
    const rate = Xionex.rates ? Xionex.rates.getRate(currency, "PKR") : 1;
    return num * (rate || 1);
  }

  function getTierLimits(tierName) {
    if (tierName && TIER_LIMITS[tierName]) {
      return { ...TIER_LIMITS[tierName] };
    }
    const email = requireEmail();
    if (!email) return { ...TIER_LIMITS.Basic };
    const prof = readJson(userKey("profile", email), null);
    const tier = prof && TIER_LIMITS[prof.tier] ? prof.tier : "Basic";
    return { ...TIER_LIMITS[tier] };
  }

  function getLimits() {
    const tierLim = getTierLimits();
    return {
      ...TRANSFER_LIMITS,
      maxPerTransferPkr: tierLim.maxPerTransferPkr,
      dailyPkr: tierLim.dailyPkr,
    };
  }

  function getRemainingDailyLimit() {
    const txs = getTransactions();
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let usedPkr = 0;

    txs.forEach((tx) => {
      if ((tx.type !== "Send" && tx.type !== "Exchange" && tx.type !== "Withdrawal") || tx.status === "Failed") return;
      const ts = new Date(tx.createdAt).getTime();
      if (ts >= startOfDay) {
        usedPkr += toPkrEquivalent(Math.abs(Number(tx.amount) || 0), tx.currency);
      }
    });

    const dailyLimit = getTierLimits().dailyPkr || TRANSFER_LIMITS.dailyPkr;
    return Math.max(0, Number((dailyLimit - usedPkr).toFixed(2)));
  }

  function quote(from, to, amount, recipientType) {
    const youSend = Math.max(0, Number(amount) || 0);
    const sameCurrency = from === to;
    const midRate = sameCurrency
      ? 1
      : (Xionex.rates && Xionex.rates.getRate(from, to)) || 1;

    const isFreeWallet = recipientType === "wallet" && sameCurrency;
    const feePercent = isFreeWallet ? 0 : 0.35;
    const rawFee = isFreeWallet ? 0 : Math.max(0.5, youSend * 0.0035);
    const fee = youSend > 0 ? Number(rawFee.toFixed(2)) : 0;
    const total = Number((youSend + fee).toFixed(2));
    const theyGet = Number((youSend * midRate).toFixed(2));

    const wallet = getWallet(from);
    const currentBal = wallet ? Number(wallet.balance) || 0 : 0;
    const balanceAfter = Number((currentBal - total).toFixed(2));

    let deliveryEstimate = "Within 1 business day";
    if (recipientType === "wallet") {
      deliveryEstimate = "Instantly";
    } else {
      deliveryEstimate = "Within 1 business day";
    }

    return {
      from,
      to,
      midRate,
      fee,
      feePercent,
      youSend,
      theyGet,
      total,
      balanceAfter,
      deliveryEstimate,
    };
  }

  function lockRate(fromOrPair, to, durationMs) {
    let from = fromOrPair;
    let target = to;
    if (typeof fromOrPair === "string" && fromOrPair.includes("/") && !to) {
      const parts = fromOrPair.split("/");
      from = parts[0];
      target = parts[1];
    }
    const rate =
      from === target
        ? 1
        : (Xionex.rates && Xionex.rates.getRate(from, target)) || 1;
    const now = Date.now();
    const ttl = Number(durationMs) || TRANSFER_LIMITS.rateLockMs;
    return {
      from,
      to: target,
      rate,
      lockedAt: now,
      expiresAt: now + ttl,
    };
  }

  /* ------------------------------------------------------------------------
     6. Exchange Quotes, Atomic Exchange, Pair History & Live Rate Alerts
     ------------------------------------------------------------------------ */
  function quoteExchange(from, to, amount, side = "pay", overrideRate = null) {
    const inputNum = Math.max(0, Number(amount) || 0);
    const hasOverride = Number.isFinite(Number(overrideRate)) && Number(overrideRate) > 0;
    const midRate =
      from === to
        ? 1
        : hasOverride
        ? Number(overrideRate)
        : (Xionex.rates && Xionex.rates.getRate(from, to)) || 1;

    let youPay = 0;
    let youGet = 0;
    if (side === "get") {
      youGet = inputNum;
      youPay = midRate > 0 ? Number((youGet / midRate).toFixed(2)) : 0;
    } else {
      youPay = inputNum;
      youGet = Number((youPay * midRate).toFixed(2));
    }

    const feePercent = 0.25;
    const fee = youPay > 0 ? Number(Math.max(0.5, youPay * 0.0025).toFixed(2)) : 0;
    const total = Number((youPay + fee).toFixed(2));

    const fromWallet = getWallet(from);
    const toWallet = getWallet(to);
    const fromBal = fromWallet ? Number(fromWallet.balance) || 0 : 0;
    const toBal = toWallet ? Number(toWallet.balance) || 0 : 0;

    return {
      from,
      to,
      side,
      midRate,
      fee,
      feePercent,
      youPay,
      youGet,
      total,
      balanceAfterFrom: Number((fromBal - total).toFixed(2)),
      balanceAfterTo: Number((toBal + youGet).toFixed(2)),
    };
  }

  function getPairHistory(from, to, range = "7d", overrideCurrent = null) {
    const counts = { "24h": 48, "7d": 56, "30d": 60, "90d": 90 };
    const count = counts[range] || 56;
    const hasOverride = Number.isFinite(Number(overrideCurrent)) && Number(overrideCurrent) > 0;
    const current =
      from === to
        ? 1
        : hasOverride
        ? Number(overrideCurrent)
        : (Xionex.rates && Xionex.rates.getRate(from, to)) || 1;

    // Deterministic seeded wave per (from, to, range)
    let seed = 0;
    const keyStr = `${from}:${to}:${range}`;
    for (let i = 0; i < keyStr.length; i += 1) {
      seed = (seed * 31 + keyStr.charCodeAt(i)) % 100000;
    }
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const volMap = { "24h": 0.004, "7d": 0.011, "30d": 0.022, "90d": 0.036 };
    const vol = volMap[range] || 0.011;
    const now = Date.now();
    const spanMs =
      range === "24h"
        ? 24 * 3600 * 1000
        : range === "7d"
        ? 7 * 24 * 3600 * 1000
        : range === "30d"
        ? 30 * 24 * 3600 * 1000
        : 90 * 24 * 3600 * 1000;

    const rawOffsets = [];
    let walk = 0;
    for (let i = 0; i < count; i += 1) {
      walk += (nextRand() - 0.49) * vol * 0.35;
      rawOffsets.push(walk);
    }
    const endOffset = rawOffsets[count - 1];

    const points = rawOffsets.map((off, idx) => {
      const val = Number((current * (1 + (off - endOffset))).toFixed(4));
      const ts = new Date(now - spanMs + (idx / (count - 1)) * spanMs);
      const label =
        range === "24h"
          ? ts.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
          : ts.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
      return { label, value: idx === count - 1 ? Number(current.toFixed(4)) : val };
    });

    const values = points.map((p) => p.value);
    const high = Math.max(...values);
    const low = Math.min(...values);
    const average = Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(4));
    const first = values[0] || current;
    const changePercent = first > 0 ? Number((((current - first) / first) * 100).toFixed(2)) : 0;

    return { points, high, low, average, changePercent };
  }

  function getAlerts() {
    const email = requireEmail();
    if (!email) return [];
    return readJson(userKey("alerts", email), []);
  }

  function addAlert({ from, to, direction, target }) {
    const email = requireEmail();
    const numeric = Number(target);
    if (!email || !from || !to || from === to || !Number.isFinite(numeric) || numeric <= 0) {
      return null;
    }
    const aKey = userKey("alerts", email);
    const list = readJson(aKey, []);
    const item = {
      id: `alrt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      from,
      to,
      direction: direction === "below" ? "below" : "above",
      target: Number(numeric.toFixed(4)),
      enabled: true,
      createdAt: new Date().toISOString(),
      triggeredAt: null,
    };
    list.unshift(item);
    writeJson(aKey, list);
    notify("alerts");
    return item;
  }

  function toggleAlert(id) {
    const email = requireEmail();
    if (!email || !id) return null;
    const aKey = userKey("alerts", email);
    const list = readJson(aKey, []);
    const item = list.find((a) => a.id === id);
    if (!item) return null;
    item.enabled = !item.enabled;
    if (item.enabled) item.triggeredAt = null;
    writeJson(aKey, list);
    notify("alerts");
    return item;
  }

  function removeAlert(id) {
    const email = requireEmail();
    if (!email || !id) return null;
    const aKey = userKey("alerts", email);
    const list = readJson(aKey, []);
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    writeJson(aKey, list);
    notify("alerts");
    return removed;
  }

  function restoreAlert(record) {
    const email = requireEmail();
    if (!email || !record || !record.id) return null;
    const aKey = userKey("alerts", email);
    const list = readJson(aKey, []);
    if (list.some((a) => a.id === record.id)) return record;
    list.unshift(record);
    writeJson(aKey, list);
    notify("alerts");
    return record;
  }

  function checkRateAlerts() {
    const email = getSession() ? getSession().email : null;
    if (!email || !Xionex.rates) return;
    const aKey = userKey("alerts", email);
    const list = readJson(aKey, []);
    let changed = false;

    list.forEach((alrt) => {
      if (!alrt.enabled) return;
      const rate = Xionex.rates.getRate(alrt.from, alrt.to);
      if (!rate) return;
      const met =
        (alrt.direction === "above" && rate >= alrt.target) ||
        (alrt.direction === "below" && rate <= alrt.target);
      if (met) {
        alrt.enabled = false;
        alrt.triggeredAt = new Date().toISOString();
        changed = true;
        addNotification({
          title: "Rate alert reached",
          message: `1 ${alrt.from} reached ${rate.toFixed(2)} ${alrt.to}`,
        });
      }
    });

    // Optional hidden ?debug=alert flag forces the first enabled alert to trigger once
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.getAll("debug").includes("alert")) {
        const firstActive = list.find((a) => a.enabled);
        if (firstActive) {
          const curRate = Xionex.rates.getRate(firstActive.from, firstActive.to) || firstActive.target;
          firstActive.enabled = false;
          firstActive.triggeredAt = new Date().toISOString();
          changed = true;
          addNotification({
            title: "Rate alert reached",
            message: `1 ${firstActive.from} reached ${Number(curRate).toFixed(2)} ${firstActive.to}`,
          });
        }
      }
    } catch {
      // Ignore
    }

    if (changed) {
      writeJson(aKey, list);
      notify("alerts");
    }
  }

  function exchange({ fromCode, toCode, amount, side = "pay", rate, idempotencyKey }) {
    const email = requireEmail();
    if (!email) return { ok: false, error: "Please sign in to exchange currencies." };
    if (!fromCode || !toCode || fromCode === toCode) {
      return { ok: false, error: "Choose two different currencies to exchange." };
    }

    const idemKey = userKey("idempotency", email);
    const idemMap = readJson(idemKey, {});
    if (idempotencyKey && idemMap[idempotencyKey]) {
      const existingRef = idemMap[idempotencyKey];
      const existingTx = getTransactions().find((t) => t.ref === existingRef);
      if (existingTx) return { ok: true, transaction: existingTx, duplicate: true };
    }

    const q = quoteExchange(fromCode, toCode, amount, side);
    const lockedRate = Number(rate) || q.midRate;
    const youPay = side === "get" ? Number((q.youGet / lockedRate).toFixed(2)) : q.youPay;
    const youGet = side === "get" ? q.youGet : Number((youPay * lockedRate).toFixed(2));
    const fee = youPay > 0 ? Number(Math.max(0.5, youPay * 0.0025).toFixed(2)) : 0;
    const totalDebit = Number((youPay + fee).toFixed(2));

    if (!Number.isFinite(youPay) || youPay < 1) {
      return { ok: false, error: "Minimum is 1.00. Enter 1.00 or more." };
    }

    const wKey = userKey("wallets", email);
    const wallets = readJson(wKey, []);
    const fromW = wallets.find((w) => w.currency === fromCode);
    const toW = wallets.find((w) => w.currency === toCode);
    if (!fromW || !toW) return { ok: false, error: "Selected wallet not found." };
    if (Number(fromW.balance) < totalDebit) {
      return { ok: false, error: `Insufficient balance in ${fromCode}.` };
    }

    const pkrEq = toPkrEquivalent(youPay, fromCode);
    if (pkrEq > TRANSFER_LIMITS.maxPerTransferPkr) {
      return { ok: false, error: "Per-exchange limit is PKR 5,00,000 equivalent." };
    }
    if (pkrEq > getRemainingDailyLimit()) {
      return { ok: false, error: "Amount exceeds your remaining daily limit." };
    }

    const tKey = userKey("transactions", email);
    const txList = readJson(tKey, []);
    const mainRef = nextReferenceNumber(txList);
    const nowIso = new Date().toISOString();

    const mainTx = {
      ref: mainRef,
      type: "Exchange",
      amount: -youPay,
      currency: fromCode,
      targetCurrency: toCode,
      receiveAmount: youGet,
      rate: lockedRate,
      fee,
      status: "Pending",
      counterparty: `${fromCode} → ${toCode} Desk`,
      note: "Mid-market conversion",
      createdAt: nowIso,
      isDemo: true,
    };

    txList.unshift(mainTx);
    writeJson(tKey, txList);

    if (idempotencyKey) {
      idemMap[idempotencyKey] = mainRef;
      writeJson(idemKey, idemMap);
    }

    updatePreferences({ lastExchangeFrom: fromCode, lastExchangeTo: toCode });
    notify("transactions");

    window.setTimeout(() => {
      const curList = readJson(tKey, []);
      const target = curList.find((t) => t.ref === mainRef);
      if (!target || target.status !== "Pending") return;

      if (isDebugFailEnabled()) {
        // Nothing debited on failure
        target.status = "Failed";
        target.note = "The rate service didn't respond. No money left your wallet.";
        writeJson(tKey, curList);
        addNotification({
          title: `Exchange ${mainRef} failed`,
          message: `The rate service didn't respond. No money left your wallet.`,
        });
        notify("transactions");
        return;
      }

      const curWallets = readJson(wKey, []);
      const fw = curWallets.find((w) => w.currency === fromCode);
      const tw = curWallets.find((w) => w.currency === toCode);
      if (fw && tw) {
        fw.balance = Number((Number(fw.balance) - totalDebit).toFixed(2));
        tw.balance = Number((Number(tw.balance) + youGet).toFixed(2));
        writeJson(wKey, curWallets);
      }

      target.status = "Completed";
      if (fee > 0) {
        const feeRef = nextReferenceNumber(curList);
        curList.unshift({
          ref: feeRef,
          type: "Fee",
          amount: -fee,
          currency: fromCode,
          status: "Completed",
          counterparty: "Xionex Fee",
          linkedRef: mainRef,
          note: `Exchange fee for ${mainRef}`,
          createdAt: new Date().toISOString(),
          isDemo: true,
        });
      }
      writeJson(tKey, curList);

      addNotification({
        title: `Exchange ${mainRef} completed`,
        message: `Converted ${fromCode} ${Xionex.currencies ? Xionex.currencies.format(youPay, fromCode) : youPay.toFixed(2)} to ${toCode} ${Xionex.currencies ? Xionex.currencies.format(youGet, toCode) : youGet.toFixed(2)}.`,
      });
      notify("transactions");
    }, TRANSFER_LIMITS.exchangeSettleDelayMs);

    return { ok: true, transaction: mainTx, duplicate: false };
  }

  // Subscribe to rates.js ticks to evaluate rate alerts automatically
  if (Xionex.rates && typeof Xionex.rates.subscribe === "function") {
    Xionex.rates.subscribe((evt) => {
      if (evt === "update") checkRateAlerts();
    });
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      if (Xionex.rates && typeof Xionex.rates.subscribe === "function") {
        Xionex.rates.subscribe((evt) => {
          if (evt === "update") checkRateAlerts();
        });
      }
    });
  }

  function isDebugFailEnabled() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.getAll("debug").includes("fail");
    } catch {
      return false;
    }
  }

  function sendTransfer({
    walletCode,
    amount,
    recipientId,
    recipientSnapshot,
    receiveCurrency,
    rate,
    fee,
    note,
    purpose,
    idempotencyKey,
  }) {
    const email = requireEmail();
    if (!email) return { ok: false, error: "Please sign in to send money." };

    // Idempotency check
    const idemKey = userKey("idempotency", email);
    const idemMap = readJson(idemKey, {});
    if (idempotencyKey && idemMap[idempotencyKey]) {
      const existingRef = idemMap[idempotencyKey];
      const existingTx = getTransactions().find((t) => t.ref === existingRef);
      if (existingTx) {
        return { ok: true, transaction: existingTx, duplicate: true };
      }
    }

    const sendAmt = Number(amount);
    const sendFee = Number(fee) || 0;
    const totalDebit = Number((sendAmt + sendFee).toFixed(2));

    if (!Number.isFinite(sendAmt) || sendAmt <= 0) {
      return { ok: false, error: "Enter a valid transfer amount." };
    }

    const wKey = userKey("wallets", email);
    const wallets = readJson(wKey, []);
    const wallet = wallets.find((w) => w.currency === walletCode);
    if (!wallet || Number(wallet.balance) < totalDebit) {
      return { ok: false, error: "Insufficient balance in the selected wallet." };
    }

    const pkrEq = toPkrEquivalent(sendAmt, walletCode);
    if (pkrEq < TRANSFER_LIMITS.minPkr || pkrEq > TRANSFER_LIMITS.maxPerTransferPkr) {
      return { ok: false, error: "Amount exceeds per-transfer limit (PKR 500,000 equivalent)." };
    }
    if (pkrEq > getRemainingDailyLimit()) {
      return { ok: false, error: "Amount exceeds your remaining daily limit." };
    }

    const recipient = getRecipient(recipientId) || recipientSnapshot || null;
    const recipientName = recipient ? recipient.name : "Recipient";
    const targetCurr = receiveCurrency || (recipient && recipient.currency) || walletCode;
    const lockedRate = Number(rate) || (walletCode === targetCurr ? 1 : 1);
    const receiveAmount = Number((sendAmt * lockedRate).toFixed(2));

    const tKey = userKey("transactions", email);
    const txList = readJson(tKey, []);
    const mainRef = nextReferenceNumber(txList);
    const nowIso = new Date().toISOString();
    const canCancelUntil = Date.now() + TRANSFER_LIMITS.cancelWindowMs;

    const mainTx = {
      ref: mainRef,
      type: "Send",
      amount: -sendAmt,
      currency: walletCode,
      targetCurrency: targetCurr,
      receiveAmount,
      rate: lockedRate,
      fee: sendFee,
      status: "Pending",
      counterparty: recipientName,
      recipientId: recipient ? recipient.id : undefined,
      accountMasked: recipient ? recipient.accountMasked : undefined,
      purpose: purpose || "Personal transfer",
      note: note || purpose || "Clearing on local rail",
      createdAt: nowIso,
      canCancelUntil,
      isDemo: true,
    };

    txList.unshift(mainTx);

    let feeTx = null;
    if (sendFee > 0) {
      const feeRef = nextReferenceNumber(txList);
      feeTx = {
        ref: feeRef,
        type: "Fee",
        amount: -sendFee,
        currency: walletCode,
        status: "Completed",
        counterparty: "Xionex Fee",
        linkedRef: mainRef,
        note: `Transfer fee for ${mainRef}`,
        createdAt: nowIso,
        isDemo: true,
      };
      txList.unshift(feeTx);
    }

    // Atomically deduct balance + write transactions + idempotency + recipient timestamp
    wallet.balance = Number((Number(wallet.balance) - totalDebit).toFixed(2));
    writeJson(wKey, wallets);
    writeJson(tKey, txList);

    if (idempotencyKey) {
      idemMap[idempotencyKey] = mainRef;
      writeJson(idemKey, idemMap);
    }

    if (recipient && recipient.id) {
      const rKey = userKey("recipients", email);
      const rList = readJson(rKey, []);
      const rMatch = rList.find((r) => r.id === recipient.id);
      if (rMatch) {
        rMatch.lastSentAt = nowIso;
        writeJson(rKey, rList);
      }
      updatePreferences({ lastRecipientId: recipient.id, lastWalletCode: walletCode });
    } else {
      updatePreferences({ lastWalletCode: walletCode });
    }

    addNotification({
      title: `Transfer ${mainRef} submitted`,
      message: `${walletCode} ${Xionex.currencies ? Xionex.currencies.format(sendAmt, walletCode) : sendAmt.toFixed(2)} to ${recipientName} is clearing.`,
    });

    notify("transactions");

    // Simulated 3s settlement (with 10% simulated failure when ?debug=fail is present)
    window.setTimeout(() => {
      const currentList = readJson(tKey, []);
      const target = currentList.find((t) => t.ref === mainRef);
      if (!target || target.status !== "Pending") return;

      const shouldFail = isDebugFailEnabled();
      if (shouldFail) {
        target.status = "Failed";
        target.note = "The receiving bank didn't respond";
        target.canCancelUntil = 0;

        // Refund balance atomically
        const curWallets = readJson(wKey, []);
        const w = curWallets.find((item) => item.currency === walletCode);
        if (w) {
          w.balance = Number((Number(w.balance) + totalDebit).toFixed(2));
          writeJson(wKey, curWallets);
        }
        writeJson(tKey, currentList);
        addNotification({
          title: `Transfer ${mainRef} failed`,
          message: `The receiving bank didn't respond. ${walletCode} ${Xionex.currencies ? Xionex.currencies.format(totalDebit, walletCode) : totalDebit.toFixed(2)} stayed in your wallet.`,
        });
      } else {
        target.status = "Completed";
        target.canCancelUntil = 0;
        writeJson(tKey, currentList);

        // Atomic incoming credit if recipient is a registered local Xionex user
        const candidateXid =
          (recipient && recipient.xionexId) ||
          (recipientSnapshot && recipientSnapshot.xionexId) ||
          (recipient && recipient.accountMasked && normalizeXidStr(recipient.accountMasked)) ||
          (recipientSnapshot && recipientSnapshot.accountMasked && normalizeXidStr(recipientSnapshot.accountMasked)) ||
          null;
        const candidateEmail =
          (recipient && recipient.email) ||
          (recipientSnapshot && recipientSnapshot.email) ||
          null;
        const regTarget =
          (candidateXid && findUserByXid(candidateXid)) ||
          (candidateEmail && findUserByEmail(candidateEmail, true)) ||
          null;
        if (regTarget && regTarget.email && regTarget.email !== email) {
          ensureUserSeeded(regTarget.email);
          const rwKey = userKey("wallets", regTarget.email);
          const rtKey = userKey("transactions", regTarget.email);
          const rnKey = userKey("notifications", regTarget.email);
          const rmrKey = userKey("money_requests", regTarget.email);
          const rWallets = readJson(rwKey, []);
          let rWallet = rWallets.find((w) => w.currency === targetCurr);
          if (!rWallet) {
            rWallet = { currency: targetCurr, balance: 0, accountNumber: `XN-${targetCurr}-DEMO` };
            rWallets.push(rWallet);
          }
          rWallet.balance = Number((Number(rWallet.balance || 0) + receiveAmount).toFixed(2));
          writeJson(rwKey, rWallets);

          const rTxList = readJson(rtKey, []);
          const recvRef = nextReferenceNumber(rTxList);
          const sess = getSession();
          const senderName = (sess && (sess.fullName || sess.name)) || email;
          const nowIso = new Date().toISOString();
          rTxList.unshift({
            id: `tx-in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            ref: recvRef,
            type: "Received",
            title: `Received from ${senderName}`,
            amount: receiveAmount,
            currency: targetCurr,
            status: "Completed",
            counterparty: senderName,
            note: note || `Received from ${senderName}`,
            createdAt: nowIso,
            isDemo: true,
          });
          writeJson(rtKey, rTxList);

          // Mark matching waiting money request as Paid on the receiving user
          const rReqs = readJson(rmrKey, []);
          const matchedReq = rReqs.find(
            (r) =>
              r.status === "Waiting" &&
              r.currency === targetCurr &&
              r.amount &&
              Math.abs(Number(r.amount) - receiveAmount) < 0.01
          );
          if (matchedReq) {
            matchedReq.status = "Paid";
            matchedReq.paidBy = senderName;
            matchedReq.paidAt = nowIso;
            writeJson(rmrKey, rReqs);
          }

          const rNotifs = readJson(rnKey, []);
          rNotifs.unshift({
            id: `ntf-${Date.now()}-rcv`,
            title: `You received ${targetCurr} ${Xionex.currencies ? Xionex.currencies.format(receiveAmount, targetCurr) : receiveAmount.toFixed(2)}`,
            message: `From ${senderName} (${recvRef}).`,
            read: false,
            createdAt: nowIso,
            isDemo: true,
          });
          writeJson(rnKey, rNotifs.slice(0, 25));
        }

        addNotification({
          title: `Transfer ${mainRef} completed`,
          message: `${targetCurr} ${Xionex.currencies ? Xionex.currencies.format(receiveAmount, targetCurr) : receiveAmount.toFixed(2)} delivered to ${recipientName}.`,
        });
      }
      notify("transactions");
    }, TRANSFER_LIMITS.settleDelayMs);

    return { ok: true, transaction: mainTx, feeTransaction: feeTx, duplicate: false };
  }

  function cancelTransfer(reference) {
    const email = requireEmail();
    if (!email || !reference) return { ok: false, error: "Transfer not found." };

    const tKey = userKey("transactions", email);
    const txList = readJson(tKey, []);
    const tx = txList.find((t) => t.ref === reference);
    if (!tx) return { ok: false, error: "Transfer not found." };
    if (tx.status !== "Pending") {
      return { ok: false, error: "Only pending transfers can be cancelled." };
    }
    if (tx.canCancelUntil && Date.now() > tx.canCancelUntil) {
      return { ok: false, error: "The 30-second cancellation window has closed." };
    }

    tx.status = "Failed";
    tx.note = "Cancelled by you within 30 seconds.";
    tx.canCancelUntil = 0;

    // Refund principal + fee
    const refundAmt = Number((Math.abs(Number(tx.amount) || 0) + (Number(tx.fee) || 0)).toFixed(2));
    const wKey = userKey("wallets", email);
    const wallets = readJson(wKey, []);
    const wallet = wallets.find((w) => w.currency === tx.currency);
    if (wallet) {
      wallet.balance = Number((Number(wallet.balance) + refundAmt).toFixed(2));
      writeJson(wKey, wallets);
    }

    writeJson(tKey, txList);
    addNotification({
      title: `Transfer ${reference} cancelled`,
      message: `${tx.currency} ${Xionex.currencies ? Xionex.currencies.format(refundAmt, tx.currency) : refundAmt.toFixed(2)} returned to your wallet.`,
    });
    notify("transactions");
    return { ok: true, transaction: tx };
  }

  /* ------------------------------------------------------------------------
     6b. Saved Payout Accounts & Atomic Withdrawals
     ------------------------------------------------------------------------ */
  const WITHDRAW_MIN_PKR = 500;

  function ensurePayoutAccountsSeeded(email) {
    // BACKEND HOOK: zero start in Supabase mode (no demo payout accounts)
    if (global.XionexBackend && global.XionexBackend.enabled) return;
    if (!email) return;
    const key = userKey("payout_accounts", email);
    const existing = readJson(key, null);
    if (Array.isArray(existing)) return;

    const now = Date.now();
    const hour = 60 * 60 * 1000;
    const day = 24 * hour;
    const sess = getSession();
    const holder = (sess && (sess.fullName || sess.name)) || "Saad Mehmood";
    const displayHolder = holder.toLowerCase() === "demo user" ? "Saad Mehmood" : holder;

    const seeded = [
      {
        id: "pa-demo-1",
        methodId: "jazzcash",
        holderName: displayHolder,
        accountMasked: "0300 ••••567",
        accountFull: "hash:jc-demo-03001234567",
        createdAt: new Date(now - 14 * day).toISOString(),
        lastUsedAt: new Date(now - 5 * hour).toISOString(),
        isDemo: true,
      },
      {
        id: "pa-demo-2",
        methodId: "hbl",
        holderName: displayHolder,
        accountMasked: "PK•• •••• 4821",
        accountFull: "hash:hbl-demo-pk36habb4821",
        createdAt: new Date(now - 9 * day).toISOString(),
        lastUsedAt: new Date(now - 2 * day).toISOString(),
        isDemo: true,
      },
    ];
    writeJson(key, seeded);
  }

  function getPayoutAccounts() {
    const email = requireEmail();
    if (!email) return [];
    ensurePayoutAccountsSeeded(email);
    const list = readJson(userKey("payout_accounts", email), []);
    return list.sort((a, b) => {
      const ta = new Date(a.lastUsedAt || a.createdAt || 0).getTime();
      const tb = new Date(b.lastUsedAt || b.createdAt || 0).getTime();
      return tb - ta;
    });
  }

  function getPayoutAccount(id) {
    if (!id) return null;
    return getPayoutAccounts().find((a) => a.id === id) || null;
  }

  function addPayoutAccount(payload) {
    const email = requireEmail();
    if (!email) return null;
    ensurePayoutAccountsSeeded(email);
    const key = userKey("payout_accounts", email);
    const list = readJson(key, []);
    const nowIso = new Date().toISOString();
    const account = {
      id: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      methodId: String(payload.methodId || "jazzcash").toLowerCase(),
      holderName: String(payload.holderName || "").trim(),
      accountMasked: String(payload.accountMasked || "").trim(),
      accountFull: String(payload.accountFull || ""),
      createdAt: nowIso,
      lastUsedAt: null,
    };
    list.unshift(account);
    writeJson(key, list);
    notify("payout-accounts");
    return account;
  }

  function removePayoutAccount(id) {
    const email = requireEmail();
    if (!email || !id) return null;
    const key = userKey("payout_accounts", email);
    const list = readJson(key, []);
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    writeJson(key, list);
    notify("payout-accounts");
    return removed;
  }

  function restorePayoutAccount(account) {
    const email = requireEmail();
    if (!email || !account || !account.id) return null;
    const key = userKey("payout_accounts", email);
    const list = readJson(key, []);
    if (!list.some((a) => a.id === account.id)) {
      list.unshift(account);
      writeJson(key, list);
      notify("payout-accounts");
    }
    return account;
  }

  function resolvePayoutMethod(methodIdOrType) {
    if (Xionex.payoutMethods && methodIdOrType) {
      const m = Xionex.payoutMethods.get(methodIdOrType);
      if (m) return m;
    }
    const isBank =
      methodIdOrType === "bank" ||
      ["hbl", "meezan", "ubl", "allied", "mcb"].includes(String(methodIdOrType || "").toLowerCase());
    return {
      id: isBank ? "hbl" : "jazzcash",
      name: isBank ? "Bank" : "Mobile wallet",
      type: isBank ? "bank" : "mobile",
      speedText: isBank ? "Same day" : "Within minutes",
    };
  }

  function quoteWithdraw(walletCode, amount, methodIdOrType, overrideRate) {
    const code = String(walletCode || "PKR").toUpperCase();
    const amt = Math.max(0, Number(amount) || 0);
    const isPkr = code === "PKR";
    const method = resolvePayoutMethod(methodIdOrType);
    const methodType = method.type === "bank" ? "bank" : "mobile";

    const hasOverride = Number.isFinite(Number(overrideRate)) && Number(overrideRate) > 0;
    const rate = isPkr
      ? 1
      : hasOverride
      ? Number(overrideRate)
      : (Xionex.rates && Xionex.rates.getRate(code, "PKR")) || 0;

    const payoutPKR = amt > 0 ? Number((amt * rate).toFixed(2)) : 0;
    const exchangeFee =
      !isPkr && amt > 0 ? Number(Math.max(0.5, amt * 0.0025).toFixed(2)) : 0;

    let withdrawFee = 0;
    if (payoutPKR > 0) {
      if (methodType === "mobile") {
        withdrawFee = Number(Math.min(500, Math.max(25, payoutPKR * 0.01)).toFixed(2));
      } else {
        withdrawFee = payoutPKR <= 100000 ? 50 : 100;
      }
    }

    const withdrawFeeInWallet =
      payoutPKR > 0
        ? isPkr
          ? withdrawFee
          : Number((withdrawFee / rate).toFixed(2))
        : 0;

    const totalDebit = amt > 0 ? Number((amt + exchangeFee + withdrawFeeInWallet).toFixed(2)) : 0;
    const wallet = getWallet(code);
    const currentBal = wallet ? Number(wallet.balance) || 0 : 0;
    const balanceAfter = Number((currentBal - totalDebit).toFixed(2));

    return {
      walletCode: code,
      amount: amt,
      payoutPKR,
      youGet: payoutPKR,
      exchangeFee,
      withdrawFee,
      withdrawFeeInWallet,
      totalDebit,
      rate,
      speedText: method.speedText || (methodType === "bank" ? "Same day" : "Within minutes"),
      balanceAfter,
      methodType,
    };
  }

  function getMaxWithdrawAmount(walletCode, methodIdOrType, overrideRate) {
    const code = String(walletCode || "PKR").toUpperCase();
    const wallet = getWallet(code);
    const bal = wallet ? Math.max(0, Number(wallet.balance) || 0) : 0;
    if (bal <= 0) return 0;

    // Binary search largest 2-decimal amount whose totalDebit <= bal
    let lo = 0;
    let hi = bal;
    for (let i = 0; i < 36; i += 1) {
      const mid = Math.floor(((lo + hi) / 2) * 100) / 100;
      if (mid <= lo) break;
      const q = quoteWithdraw(code, mid, methodIdOrType, overrideRate);
      if (q.totalDebit <= bal + 1e-9) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return Number(lo.toFixed(2));
  }

  function withdraw(payload) {
    const email = requireEmail();
    if (!email) return { ok: false, error: "Please sign in again." };

    const {
      walletCode = "PKR",
      amount,
      payoutAccountId = null,
      payoutAccountSnapshot = null,
      methodId = null,
      rate: lockedRate = null,
      idempotencyKey = null,
    } = payload || {};

    const code = String(walletCode || "PKR").toUpperCase();
    const amt = Number(amount) || 0;

    // Idempotency check
    const idemKey = userKey("withdraw_idem", email);
    const idemMap = readJson(idemKey, {});
    if (idempotencyKey && idemMap[idempotencyKey]) {
      const existingTx = getTransactions().find((t) => t.ref === idemMap[idempotencyKey]);
      if (existingTx) return { ok: true, transaction: existingTx, duplicate: true };
    }

    const savedAcc = payoutAccountId ? getPayoutAccount(payoutAccountId) : null;
    const acc = savedAcc || payoutAccountSnapshot;
    const resolvedMethodId = (acc && acc.methodId) || methodId || "jazzcash";
    const method = resolvePayoutMethod(resolvedMethodId);

    const q = quoteWithdraw(code, amt, method.id, lockedRate);
    if (amt <= 0) return { ok: false, error: "Enter a withdrawal amount." };
    if (q.payoutPKR < WITHDRAW_MIN_PKR) {
      return { ok: false, error: `Minimum withdrawal is PKR ${WITHDRAW_MIN_PKR}.` };
    }

    const tierLim = getTierLimits();
    if (q.payoutPKR > tierLim.maxPerTransferPkr) {
      return {
        ok: false,
        error: `Maximum per withdrawal is PKR ${Xionex.currencies ? Xionex.currencies.format(tierLim.maxPerTransferPkr, "PKR") : tierLim.maxPerTransferPkr}.`,
      };
    }

    const remainingDaily = getRemainingDailyLimit();
    if (q.payoutPKR > remainingDaily + 0.01) {
      return {
        ok: false,
        error: `This exceeds your remaining daily limit of PKR ${Xionex.currencies ? Xionex.currencies.format(remainingDaily, "PKR") : remainingDaily}.`,
      };
    }

    const wKey = userKey("wallets", email);
    const wallets = readJson(wKey, []);
    const wallet = wallets.find((w) => w.currency === code);
    if (!wallet || Number(wallet.balance) + 0.001 < q.totalDebit) {
      return { ok: false, error: `Insufficient ${code} balance for this withdrawal and fees.` };
    }

    const tKey = userKey("transactions", email);
    const txList = readJson(tKey, []);
    const mainRef = nextReferenceNumber(txList);
    const nowIso = new Date().toISOString();
    const accountMasked = (acc && acc.accountMasked) || "••••";
    const holderName = (acc && acc.holderName) || "";
    const totalFeeInWallet = Number((q.exchangeFee + q.withdrawFeeInWallet).toFixed(2));

    const mainTx = {
      id: `tx-wd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ref: mainRef,
      type: "Withdrawal",
      amount: -Number(amt.toFixed(2)),
      currency: code,
      targetCurrency: "PKR",
      payoutPKR: q.payoutPKR,
      receiveAmount: q.payoutPKR,
      totalDebit: q.totalDebit,
      rate: q.rate,
      exchangeFee: q.exchangeFee,
      withdrawFee: q.withdrawFee,
      withdrawFeeInWallet: q.withdrawFeeInWallet,
      fee: totalFeeInWallet,
      status: "Pending",
      canCancelUntil: Date.now() + TRANSFER_LIMITS.cancelWindowMs,
      counterparty: `${method.name} · ${accountMasked}`,
      payoutAccountId: savedAcc ? savedAcc.id : null,
      payoutMethodId: method.id,
      payoutMethodName: method.name,
      payoutMethodType: method.type,
      accountMasked,
      holderName,
      speedText: q.speedText,
      note: `Withdrawal to ${method.name}`,
      createdAt: nowIso,
      isDemo: true,
    };

    txList.unshift(mainTx);

    let feeTx = null;
    if (totalFeeInWallet > 0) {
      const feeRef = nextReferenceNumber(txList);
      feeTx = {
        id: `tx-wdfee-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ref: feeRef,
        type: "Fee",
        amount: -totalFeeInWallet,
        currency: code,
        status: "Completed",
        counterparty: "Xionex Fee",
        linkedRef: mainRef,
        note: `Withdrawal fee for ${mainRef}`,
        createdAt: nowIso,
        isDemo: true,
      };
      txList.unshift(feeTx);
    }

    wallet.balance = Number((Number(wallet.balance) - q.totalDebit).toFixed(2));
    writeJson(wKey, wallets);
    writeJson(tKey, txList);

    if (idempotencyKey) {
      idemMap[idempotencyKey] = mainRef;
      writeJson(idemKey, idemMap);
    }

    if (savedAcc) {
      const paKey = userKey("payout_accounts", email);
      const paList = readJson(paKey, []);
      const paMatch = paList.find((a) => a.id === savedAcc.id);
      if (paMatch) {
        paMatch.lastUsedAt = nowIso;
        writeJson(paKey, paList);
      }
      updatePreferences({
        lastPayoutAccountId: savedAcc.id,
        lastPayoutMethodId: method.id,
        lastWalletCode: code,
      });
    } else {
      updatePreferences({
        lastPayoutMethodId: method.id,
        lastWalletCode: code,
      });
    }

    const fmtPkr = Xionex.currencies ? Xionex.currencies.format(q.payoutPKR, "PKR") : q.payoutPKR.toFixed(2);
    addNotification({
      title: `Withdrawal ${mainRef} submitted`,
      message: `PKR ${fmtPkr} to ${method.name} (${accountMasked}) is on its way.`,
    });
    notify("transactions");

    const settleDelay = method.type === "bank" ? 6000 : 3000;
    window.setTimeout(() => {
      const curList = readJson(tKey, []);
      const target = curList.find((t) => t.ref === mainRef);
      if (!target || target.status !== "Pending") return;

      if (isDebugFailEnabled()) {
        target.status = "Failed";
        target.note =
          method.type === "bank"
            ? "The receiving bank didn't accept the payout."
            : "The mobile wallet partner couldn't complete the payout.";
        target.canCancelUntil = 0;

        const curWallets = readJson(wKey, []);
        const w = curWallets.find((item) => item.currency === code);
        if (w) {
          w.balance = Number((Number(w.balance) + q.totalDebit).toFixed(2));
          writeJson(wKey, curWallets);
        }
        writeJson(tKey, curList);

        const fmtDebit = Xionex.currencies ? Xionex.currencies.format(q.totalDebit, code) : q.totalDebit.toFixed(2);
        addNotification({
          title: `Withdrawal ${mainRef} failed`,
          message: `${code} ${fmtDebit} is back in your wallet.`,
        });
      } else {
        target.status = "Completed";
        target.canCancelUntil = 0;
        writeJson(tKey, curList);
        addNotification({
          title: `Withdrawal ${mainRef} completed`,
          message: `PKR ${fmtPkr} sent to ${method.name} (${accountMasked}).`,
        });
      }
      notify("transactions");
    }, settleDelay);

    return { ok: true, transaction: mainTx, feeTransaction: feeTx, duplicate: false };
  }

  function cancelWithdrawal(reference) {
    const email = requireEmail();
    if (!email || !reference) return { ok: false, error: "Withdrawal not found." };

    const tKey = userKey("transactions", email);
    const txList = readJson(tKey, []);
    const tx = txList.find((t) => t.ref === reference && t.type === "Withdrawal");
    if (!tx) return { ok: false, error: "Withdrawal not found." };
    if (tx.status !== "Pending") {
      return { ok: false, error: "Only pending withdrawals can be cancelled." };
    }
    if (tx.canCancelUntil && Date.now() > tx.canCancelUntil) {
      return { ok: false, error: "The 30-second cancellation window has closed." };
    }

    tx.status = "Failed";
    tx.note = "Cancelled by you within 30 seconds — full amount returned to your wallet.";
    tx.canCancelUntil = 0;

    const refundAmt = Number(
      (Number(tx.totalDebit) || Math.abs(Number(tx.amount) || 0) + (Number(tx.fee) || 0)).toFixed(2)
    );
    const wKey = userKey("wallets", email);
    const wallets = readJson(wKey, []);
    const wallet = wallets.find((w) => w.currency === tx.currency);
    if (wallet) {
      wallet.balance = Number((Number(wallet.balance) + refundAmt).toFixed(2));
      writeJson(wKey, wallets);
    }

    writeJson(tKey, txList);
    addNotification({
      title: `Withdrawal ${reference} cancelled`,
      message: `${tx.currency} ${Xionex.currencies ? Xionex.currencies.format(refundAmt, tx.currency) : refundAmt.toFixed(2)} returned to your wallet.`,
    });
    notify("transactions");
    return { ok: true, transaction: tx };
  }

  function updatePreferences(patch) {
    const email = requireEmail();
    if (!email) return { ...DEFAULT_PREFS };
    const next = { ...getPreferences(), ...(patch || {}) };
    writeJson(userKey("prefs", email), next);
    notify("preferences");
    return next;
  }

  /* ------------------------------------------------------------------------
     7. Support Tickets, Recent Help Searches & Article Feedback
     ------------------------------------------------------------------------ */
  function nextTicketReference(list) {
    let maxNum = 10;
    list.forEach((t) => {
      const m = /^SP-(\d+)$/.exec(t.reference || "");
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    });
    return `SP-${String(maxNum + 1).padStart(6, "0")}`;
  }

  function getTickets() {
    const email = requireEmail();
    if (!email) return [];
    const list = readJson(userKey("tickets", email), []);
    return list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  const typingTickets = new Set();

  function isDebugFastEnabled() {
    try {
      return new URLSearchParams(window.location.search).getAll("debug").includes("fast");
    } catch {
      return false;
    }
  }

  function isTicketTyping(ticketId) {
    return typingTickets.has(ticketId);
  }

  function getCategoryDemoReply(ticket) {
    const cat = String(ticket.category || "").toLowerCase();
    const refPart = ticket.relatedReference ? ` (${ticket.relatedReference})` : "";
    if (cat.includes("fail")) {
      return `Demo reply: We checked the simulated rail${refPart}. No money left your wallet, and you can retry safely from Send or Exchange. Would you like to confirm the recipient details?`;
    }
    if (cat.includes("fee") || cat.includes("wrong") || cat.includes("amount")) {
      return `Demo reply: We reviewed the fee calculation${refPart}. Exchanges use a transparent 0.25% fee (min 0.50) and international sends use 0.35% (min 0.50) at the mid-market rate. Does that match your receipt?`;
    }
    if (cat.includes("arriv")) {
      return `Demo reply: Simulated bank-rail payouts settle within 1 business day (a few seconds in demo mode). Could you confirm whether the status in Recent activity is still Pending?`;
    }
    if (cat.includes("exchange") || cat.includes("rate")) {
      return `Demo reply: Your mid-market rate locks for 30 seconds across the converter, summary, and review panel. Which currency pair were you converting?`;
    }
    if (cat.includes("suspicious") || cat.includes("security")) {
      return `Demo reply: We've flagged your security note${refPart}. Remember this is a demo workspace with no real funds at risk. Have you signed out of any shared devices?`;
    }
    if (cat.includes("sign in")) {
      return `Demo reply: You can sign in anytime with demo@xionex.com / Demo1234! or the quick demo button. Are you seeing a specific error message?`;
    }
    return `Demo reply: Thanks for sharing those details${refPart}. Could you let us know if you'd like to add any extra information so we can mark this resolved?`;
  }

  function scheduleDemoSupportFlow(ticket) {
    if (!ticket || !ticket.id) return;
    const fast = isDebugFastEnabled();
    const ackMs = fast ? 350 : 3000;
    const replyMs = fast ? 1100 : 8000;
    const ticketId = ticket.id;

    window.setTimeout(() => {
      const cur = getTickets().find((t) => t.id === ticketId);
      if (!cur || cur.status === "Resolved") return;
      addMessage(ticketId, {
        from: "support",
        text: `Demo acknowledgement: We received ${cur.reference} and moved it to In review.`,
        nextStatus: "In review",
        silent: true,
      });
      typingTickets.add(ticketId);
      notify("tickets");

      window.setTimeout(() => {
        typingTickets.delete(ticketId);
        const latest = getTickets().find((t) => t.id === ticketId);
        if (!latest || latest.status === "Resolved") {
          notify("tickets");
          return;
        }
        addMessage(ticketId, {
          from: "support",
          text: getCategoryDemoReply(latest),
          nextStatus: "Waiting for you",
        });
        addNotification({
          title: `New demo reply on ${latest.reference}`,
          message: latest.subject,
        });
      }, replyMs - ackMs);
    }, ackMs);
  }

  function addTicket(payload = {}) {
    const email = requireEmail();
    if (!email) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);

    if (payload.idempotencyKey) {
      const existing = list.find((t) => t.idempotencyKey === payload.idempotencyKey);
      if (existing) return existing;
    }

    const nowIso = new Date().toISOString();
    const ref = nextTicketReference(list);
    const messageText = String(payload.message || "").trim();
    const record = {
      id: payload.id || `tkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      idempotencyKey: payload.idempotencyKey || undefined,
      reference: ref,
      category: String(payload.category || "Something else").trim(),
      subject: String(payload.subject || "Support request").trim(),
      message: messageText,
      relatedReference: payload.relatedReference ? String(payload.relatedReference).trim().toUpperCase() : "",
      preferredContact: payload.preferredContact === "email" ? "email" : "app",
      status: "Open",
      createdAt: nowIso,
      updatedAt: nowIso,
      unread: false,
      messages: messageText
        ? [
            {
              from: "you",
              text: messageText,
              attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
              at: nowIso,
            },
          ]
        : [],
      attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
      rating: null,
      ratingComment: "",
      isDemo: true,
    };
    list.unshift(record);
    writeJson(tKey, list);
    addNotification({
      title: `Support request ${ref} opened`,
      message: `${record.subject} — typically replies within 2 hours (demo).`,
    });
    notify("tickets");
    scheduleDemoSupportFlow(record);
    return record;
  }

  function addMessage(ticketId, { from = "you", text = "", attachments = [], nextStatus = null } = {}) {
    const email = requireEmail();
    const body = String(text || "").trim();
    if (!email || !ticketId || !body) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    const ticket = list.find((t) => t.id === ticketId || t.reference === ticketId);
    if (!ticket) return null;
    const nowIso = new Date().toISOString();
    const msg = {
      from: from === "support" ? "support" : "you",
      text: body,
      attachments: Array.isArray(attachments) ? attachments : [],
      at: nowIso,
    };
    ticket.messages = Array.isArray(ticket.messages) ? ticket.messages : [];
    ticket.messages.push(msg);
    ticket.updatedAt = nowIso;
    if (nextStatus) {
      ticket.status = nextStatus;
      if (msg.from === "support") ticket.unread = true;
    } else if (msg.from === "support") {
      ticket.unread = true;
      ticket.status = "Waiting for you";
    } else {
      ticket.status = "In review";
      ticket.unread = false;
    }
    writeJson(tKey, list);
    notify("tickets");
    return ticket;
  }

  function setRating(ticketId, rating, comment = "") {
    const email = requireEmail();
    const stars = Math.min(5, Math.max(1, Number(rating) || 0));
    if (!email || !ticketId || !stars) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    const ticket = list.find((t) => t.id === ticketId || t.reference === ticketId);
    if (!ticket) return null;
    ticket.rating = stars;
    ticket.ratingComment = String(comment || "").trim();
    ticket.status = "Resolved";
    ticket.unread = false;
    ticket.updatedAt = new Date().toISOString();
    writeJson(tKey, list);
    notify("tickets");
    return ticket;
  }

  function setStatus(ticketId, status) {
    const email = requireEmail();
    const allowed = ["Open", "In review", "Waiting for you", "Resolved"];
    if (!email || !ticketId || !allowed.includes(status)) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    const ticket = list.find((t) => t.id === ticketId || t.reference === ticketId);
    if (!ticket) return null;
    ticket.status = status;
    ticket.updatedAt = new Date().toISOString();
    writeJson(tKey, list);
    notify("tickets");
    return ticket;
  }

  function withdrawTicket(ticketId) {
    const email = requireEmail();
    if (!email || !ticketId) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    const idx = list.findIndex((t) => t.id === ticketId || t.reference === ticketId);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    writeJson(tKey, list);
    notify("tickets");
    return removed;
  }

  function restoreTicket(ticket) {
    const email = requireEmail();
    if (!email || !ticket) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    if (!list.some((t) => t.id === ticket.id)) {
      list.unshift(ticket);
      writeJson(tKey, list);
      notify("tickets");
    }
    return ticket;
  }

  function markRead(ticketId) {
    const email = requireEmail();
    if (!email || !ticketId) return null;
    const tKey = userKey("tickets", email);
    const list = readJson(tKey, []);
    const ticket = list.find((t) => t.id === ticketId || t.reference === ticketId);
    if (!ticket) return null;
    if (ticket.unread) {
      ticket.unread = false;
      writeJson(tKey, list);
      notify("tickets");
    }
    return ticket;
  }

  function getRecentSearches() {
    const email = requireEmail();
    if (!email) return [];
    const list = readJson(userKey("help_searches", email), []);
    return Array.isArray(list) ? list.slice(0, 5) : [];
  }

  function addRecentSearch(term) {
    const email = requireEmail();
    const clean = String(term || "").trim().slice(0, 80);
    if (!email || clean.length < 2) return getRecentSearches();
    const sKey = userKey("help_searches", email);
    const prev = readJson(sKey, []);
    const next = [clean, ...prev.filter((x) => String(x).toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    writeJson(sKey, next);
    notify("help_searches");
    return next;
  }

  function getArticleFeedback() {
    const email = requireEmail();
    if (!email) return {};
    return readJson(userKey("help_feedback", email), {});
  }

  function setArticleFeedback(articleId, vote, comment = "") {
    const email = requireEmail();
    if (!email || !articleId) return {};
    const fKey = userKey("help_feedback", email);
    const map = readJson(fKey, {});
    map[articleId] = {
      vote: vote === "yes" ? "yes" : "no",
      comment: String(comment || "").trim(),
      at: new Date().toISOString(),
    };
    writeJson(fKey, map);
    notify("help_feedback");
    return map;
  }

  /* ------------------------------------------------------------------------
     8. User Profile, Tier Limits, Password Verification & Change
     ------------------------------------------------------------------------ */
  let pwFailCount = 0;
  let pwLockedUntil = 0;

  function getPasswordLockoutSeconds() {
    const diff = pwLockedUntil - Date.now();
    return diff > 0 ? Math.ceil(diff / 1000) : 0;
  }

  function getProfile() {
    const email = requireEmail();
    if (!email) return null;
    return readJson(userKey("profile", email), null);
  }

  function updateProfile(partial = {}) {
    const email = requireEmail();
    if (!email) return { ok: false, error: "Not signed in." };
    const pKey = userKey("profile", email);
    const prev = readJson(pKey, null);
    if (!prev) return { ok: false, error: "Profile not found." };

    const safePartial = { ...partial };
    delete safePartial.xionexId; // Strictly immutable

    const next = {
      ...prev,
      ...safePartial,
      verification: partial.verification
        ? { ...prev.verification, ...partial.verification }
        : prev.verification,
      pendingVerification: partial.pendingVerification
        ? { ...prev.pendingVerification, ...partial.pendingVerification }
        : prev.pendingVerification,
      security: partial.security
        ? { ...prev.security, ...partial.security }
        : prev.security,
      preferences: partial.preferences
        ? { ...prev.preferences, ...partial.preferences }
        : prev.preferences,
      notificationPrefs: partial.notificationPrefs
        ? { ...prev.notificationPrefs, ...partial.notificationPrefs }
        : prev.notificationPrefs,
    };

    // Sync session display name if fullName changed
    if (partial.fullName && partial.fullName !== prev.fullName) {
      const sess = getSession();
      if (sess) setSession({ ...sess, name: partial.fullName });
    }

    writeJson(pKey, next);
    notify("profile");

    // BACKEND HOOK: persist editable profile fields to Supabase public.profiles
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.profile) {
      const dbPatch = {};
      if (safePartial.fullName !== undefined) dbPatch.full_name = safePartial.fullName;
      if (safePartial.phone !== undefined) dbPatch.phone = safePartial.phone;
      if (safePartial.cnic !== undefined) dbPatch.cnic = safePartial.cnic;
      if (safePartial.dob !== undefined) dbPatch.dob = safePartial.dob;
      if (safePartial.gender !== undefined) dbPatch.gender = safePartial.gender;
      if (safePartial.country !== undefined) dbPatch.country = safePartial.country;
      if (safePartial.discoverableByEmail !== undefined) {
        dbPatch.discoverable_by_email = Boolean(safePartial.discoverableByEmail);
      }
      if (Object.keys(dbPatch).length > 0) {
        global.XionexBackend.profile.update(dbPatch).then((res) => {
          if (res && !res.ok && Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: "Could not save profile",
              message: res.error || "Please try again.",
              variant: "error",
              duration: 4200,
            });
          } else if (res && res.ok && res.profile) {
            hydrateFromBackendProfile(res.profile);
          }
        });
      }
    }

    return { ok: true, previous: prev, profile: next };
  }

  // BACKEND HOOK: hydrate local profile cache + directory mirror from real Supabase profile
  function hydrateFromBackendProfile(bp) {
    if (!bp || !bp.id) return null;
    const email = String(bp.email || "").trim().toLowerCase();
    const curSess = getSession();
    const nextSess = {
      uid: bp.id,
      xionexId: bp.xionex_id || (curSess && curSess.xionexId) || null,
      email: email || (curSess && curSess.email) || "",
      name: bp.full_name || (email ? email.split("@")[0] : "User"),
      signedInAt: (curSess && curSess.signedInAt) || new Date().toISOString(),
      lastActivity: Date.now(),
    };
    writeJson(SESSION_KEY, nextSess);
    ensureUserSeeded(nextSess.email);

    const pKey = userKey("profile", nextSess.email);
    const existing = readJson(pKey, {}) || {};
    const realXid = bp.xionex_id || nextSess.xionexId || existing.xionexId || "";
    const merged = {
      ...existing,
      schemaVersion: PROFILE_SCHEMA_VERSION,
      xionexId: realXid,
      fullName: bp.full_name || "",
      email: nextSess.email,
      phone: bp.phone || "",
      cnic: bp.cnic || "",
      dob: bp.dob || "",
      gender: bp.gender || "",
      country: bp.country || "Pakistan",
      discoverableByEmail: bp.discoverable_by_email !== false,
      tier: bp.tier || existing.tier || "Basic",
      verification: {
        ...(existing.verification || {}),
        tier: bp.tier || (existing.verification && existing.verification.tier) || "Basic",
        identityDetails: Boolean(bp.full_name && (bp.cnic || bp.dob)),
      },
      sessions: [
        {
          id: "sess-current",
          device: "Current browser",
          location: bp.country || "Pakistan",
          lastActive: new Date().toISOString(),
          current: true,
        },
      ],
      signInHistory: [],
      createdAt: bp.created_at || existing.createdAt || new Date().toISOString(),
    };
    writeJson(pKey, merged);

    // Mirror non-secret identity into local directory so Send-by-Xionex-ID works in-browser
    if (merged.xionexId && nextSess.email) {
      const dir = readJson(AUTH_USERS_KEY, []);
      const idx = dir.findIndex((u) => String(u.email || "").toLowerCase() === nextSess.email);
      const entry = {
        email: nextSess.email,
        name: merged.fullName,
        xionexId: merged.xionexId,
        discoverableByEmail: merged.discoverableByEmail,
      };
      if (idx >= 0) dir[idx] = { ...dir[idx], ...entry };
      else dir.push(entry);
      writeJson(AUTH_USERS_KEY, dir);
    }

    notify("profile");
    notify("session");
    return merged;
  }

  async function verifyPassword(candidate) {
    const email = requireEmail();
    if (!email) return { ok: false, error: "Not signed in." };

    const lockedSecs = getPasswordLockoutSeconds();
    if (lockedSecs > 0) {
      return {
        ok: false,
        locked: true,
        remainingSeconds: lockedSecs,
        error: `Too many wrong attempts. Try again in ${lockedSecs}s.`,
      };
    }

    const users = readAuthUsers();
    let user = users.find((u) => u.email === email);
    if (!user && email === "demo@xionex.com") {
      const salt = genSaltHex();
      const passwordHash = await sha256Salted("DemoPass123!", salt);
      user = { email, name: "Demo User", salt, passwordHash, createdAt: new Date().toISOString() };
      users.push(user);
      writeAuthUsers(users);
    }

    let match = false;
    if (user && user.salt && user.passwordHash) {
      const hashed = await sha256Salted(String(candidate || ""), user.salt);
      match = hashed === user.passwordHash;
    }
    // Allow DemoPass123! or Demo1234! for demo@xionex.com if user signed in via demo button
    if (!match && email === "demo@xionex.com" && (candidate === "DemoPass123!" || candidate === "Demo1234!")) {
      match = true;
    }

    if (!match) {
      pwFailCount += 1;
      if (pwFailCount >= 3) {
        pwLockedUntil = Date.now() + 30 * 1000;
        pwFailCount = 0;
        return {
          ok: false,
          locked: true,
          remainingSeconds: 30,
          error: "Too many wrong attempts. Locked for 30 seconds.",
        };
      }
      const left = 3 - pwFailCount;
      return {
        ok: false,
        locked: false,
        attemptsLeft: left,
        error: `That password isn't right. ${left} ${left === 1 ? "attempt" : "attempts"} left.`,
      };
    }

    pwFailCount = 0;
    pwLockedUntil = 0;
    return { ok: true };
  }

  async function changePassword(currentPassword, nextPassword) {
    const check = await verifyPassword(currentPassword);
    if (!check.ok) return check;
    const email = requireEmail();
    const users = readAuthUsers();
    let user = users.find((u) => u.email === email);
    const salt = genSaltHex();
    const passwordHash = await sha256Salted(String(nextPassword || ""), salt);
    if (user) {
      user.salt = salt;
      user.passwordHash = passwordHash;
    } else {
      users.push({ email, name: getProfile()?.fullName || "User", salt, passwordHash, createdAt: new Date().toISOString() });
    }
    writeAuthUsers(users);
    const nowIso = new Date().toISOString();
    updateProfile({ security: { passwordChangedAt: nowIso } });
    addNotification({
      title: "Password updated",
      message: `Your account password was changed on ${formatDate(nowIso)}.`,
    });
    return { ok: true, changedAt: nowIso };
  }

  function removeSession(sessionId) {
    const email = requireEmail();
    if (!email || !sessionId) return null;
    const pKey = userKey("profile", email);
    const prof = readJson(pKey, null);
    if (!prof || !Array.isArray(prof.sessions)) return null;
    const idx = prof.sessions.findIndex((s) => s.id === sessionId && !s.current);
    if (idx === -1) return null;
    const [removed] = prof.sessions.splice(idx, 1);
    writeJson(pKey, prof);
    notify("profile");
    return removed;
  }

  function restoreSession(sessionObj) {
    const email = requireEmail();
    if (!email || !sessionObj) return null;
    const pKey = userKey("profile", email);
    const prof = readJson(pKey, null);
    if (!prof || !Array.isArray(prof.sessions)) return null;
    if (!prof.sessions.some((s) => s.id === sessionObj.id)) {
      prof.sessions.push(sessionObj);
      writeJson(pKey, prof);
      notify("profile");
    }
    return sessionObj;
  }

  function signOutOtherSessions() {
    const email = requireEmail();
    if (!email) return [];
    const pKey = userKey("profile", email);
    const prof = readJson(pKey, null);
    if (!prof || !Array.isArray(prof.sessions)) return [];
    const removed = prof.sessions.filter((s) => !s.current);
    prof.sessions = prof.sessions.filter((s) => s.current);
    writeJson(pKey, prof);
    if (removed.length) {
      addNotification({
        title: `Signed out of ${removed.length} other ${removed.length === 1 ? "device" : "devices"}`,
        message: "Only this device remains active in your demo workspace.",
      });
    }
    notify("profile");
    return removed;
  }

  function exportUserData() {
    const email = requireEmail();
    if (!email) return null;
    const prof = getProfile();
    const maskedCnic =
      prof && prof.cnic
        ? `${String(prof.cnic).replace(/\D/g, "").slice(0, 5)}-•••••••-${String(prof.cnic).replace(/\D/g, "").slice(12)}`
        : "Not provided";
    return {
      exportedAt: new Date().toISOString(),
      demoNotice: "Xionex demo workspace export — no real money or live banking data.",
      profile: prof ? { ...prof, cnic: maskedCnic } : null,
      wallets: getWallets(),
      transactions: getTransactions(),
      recipients: getRecipients(),
      tickets: getTickets(),
    };
  }

  function clearUserDemoData() {
    const email = requireEmail();
    if (!email) return;
    const suffix = email.trim().toLowerCase();
    const keysToRemove = [];
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(NS) && k.endsWith(`:${suffix}`)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore
    }
    clearSession();
  }

  function scheduleClosure() {
    const email = requireEmail();
    if (!email) return null;
    const fast = isDebugFastEnabled();
    const now = Date.now();
    const effectiveMs = fast ? now + 60 * 1000 : now + 7 * 24 * 60 * 60 * 1000;
    const closure = {
      requestedAt: new Date(now).toISOString(),
      effectiveAt: new Date(effectiveMs).toISOString(),
      isFastDemo: fast,
    };
    updateProfile({ closure });
    addNotification({
      title: "Account closure scheduled",
      message: `Scheduled for ${formatDate(closure.effectiveAt)}. You can cancel anytime before then.`,
      category: "securityAlerts",
    });
    return closure;
  }

  function cancelClosure() {
    const res = updateProfile({ closure: null });
    if (res.ok) {
      addNotification({
        title: "Account closure cancelled",
        message: "Your Xionex demo account remains active.",
        category: "securityAlerts",
      });
    }
    return res;
  }

  function completeClosureNow() {
    const email = requireEmail();
    if (!email) return;
    // Remove auth user + demo data + session
    const users = readAuthUsers().filter((u) => u.email !== email);
    writeAuthUsers(users);
    clearUserDemoData();
    setAuthNotice("Your demo account has been closed and local data removed.");
  }

  /* ------------------------------------------------------------------------
     9. Xionex ID Directory, Rate-Limited Recipient Lookup & Money Requests
     ------------------------------------------------------------------------ */
  const lookupTimestamps = [];
  const LOOKUP_WINDOW_MS = 60 * 1000;
  const LOOKUP_MAX_PER_MIN = 5;

  function toShortDisplayName(fullName) {
    const parts = String(fullName || "Xionex User").trim().split(/\s+/);
    if (parts.length === 1) return parts[0];
    return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
  }

  function getXionexId() {
    const sess = getSession();
    if (global.XionexBackend && global.XionexBackend.enabled && sess && sess.xionexId) {
      return sess.xionexId;
    }
    const prof = getProfile();
    return prof ? prof.xionexId : "";
  }

  function findUserByXid(rawXid) {
    const norm = normalizeXidStr(rawXid);
    if (!norm) return null;
    const users = ensureAllAuthUsersHaveXid();
    const u = users.find((item) => normalizeXidStr(item.xionexId) === norm);
    if (!u) return null;
    const prof = readJson(userKey("profile", u.email), null);
    return {
      email: u.email,
      name: (prof && prof.fullName) || u.name || u.email.split("@")[0],
      country: (prof && prof.country) || u.country || "Pakistan",
      xionexId: u.xionexId,
      discoverableByEmail: prof ? prof.discoverableByEmail !== false : true,
    };
  }

  function findUserByEmail(rawEmail, ignoreDiscoverable = false) {
    const clean = String(rawEmail || "").trim().toLowerCase();
    if (!clean || !clean.includes("@")) return null;
    const users = ensureAllAuthUsersHaveXid();
    const u = users.find((item) => String(item.email || "").toLowerCase() === clean);
    if (!u) return null;
    const prof = readJson(userKey("profile", u.email), null);
    const discoverable = prof ? prof.discoverableByEmail !== false : true;
    if (!ignoreDiscoverable && !discoverable) return null;
    return {
      email: u.email,
      name: (prof && prof.fullName) || u.name || u.email.split("@")[0],
      country: (prof && prof.country) || u.country || "Pakistan",
      xionexId: u.xionexId,
      discoverableByEmail: discoverable,
    };
  }

  function lookupRecipient(query) {
    const now = Date.now();
    while (lookupTimestamps.length && now - lookupTimestamps[0] > LOOKUP_WINDOW_MS) {
      lookupTimestamps.shift();
    }
    if (lookupTimestamps.length >= LOOKUP_MAX_PER_MIN) {
      const retryAfterSeconds = Math.max(1, Math.ceil((LOOKUP_WINDOW_MS - (now - lookupTimestamps[0])) / 1000));
      return {
        ok: false,
        found: false,
        code: "RATE_LIMITED",
        retryAfterSeconds,
        message: `Too many lookups (5 per minute). Try again in ${retryAfterSeconds}s.`,
      };
    }
    lookupTimestamps.push(now);

    const q = String(query || "").trim();
    if (!q) return { ok: true, found: false };

    let match = null;
    const norm = normalizeXidStr(q);
    if (norm) {
      match = findUserByXid(norm);
    } else if (q.includes("@")) {
      match = findUserByEmail(q, false);
    }

    if (!match) {
      return { ok: true, found: false };
    }

    // Minimal privacy-safe projection ONLY
    return {
      ok: true,
      found: true,
      displayName: toShortDisplayName(match.name),
      country: match.country,
      xid: match.xionexId,
      maskedEmail: maskEmailAddr(match.email),
    };
  }

  function nextMoneyRequestRef(list) {
    let maxNum = 0;
    list.forEach((r) => {
      const m = /^RQ-(\d+)$/.exec(r.reference || "");
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    });
    return `RQ-${String(maxNum + 1).padStart(6, "0")}`;
  }

  function getMoneyRequests() {
    const email = requireEmail();
    if (!email) return [];
    const rKey = userKey("money_requests", email);
    const list = readJson(rKey, []);
    const now = Date.now();
    let changed = false;
    list.forEach((req) => {
      if (req.status === "Waiting" && req.expiresAt && now > new Date(req.expiresAt).getTime()) {
        req.status = "Expired";
        changed = true;
      }
    });
    if (changed) writeJson(rKey, list);
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  function createMoneyRequest({ amount = null, currency = "PKR", note = "", expiresAt = null } = {}) {
    const email = requireEmail();
    if (!email) return null;
    const rKey = userKey("money_requests", email);
    const list = readJson(rKey, []);
    const nowIso = new Date().toISOString();
    const record = {
      id: `mr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      reference: nextMoneyRequestRef(list),
      ownerXid: getXionexId(),
      amount: amount && Number(amount) > 0 ? Number(Number(amount).toFixed(2)) : null,
      currency: currency ? String(currency).toUpperCase() : null,
      note: String(note || "").trim().slice(0, 140),
      createdAt: nowIso,
      expiresAt: expiresAt || null,
      status: "Waiting",
      paidBy: null,
      isDemo: true,
    };
    list.unshift(record);
    writeJson(rKey, list);
    notify("money_requests");
    return record;
  }

  function cancelMoneyRequest(id) {
    const email = requireEmail();
    if (!email || !id) return null;
    const rKey = userKey("money_requests", email);
    const list = readJson(rKey, []);
    const idx = list.findIndex((r) => r.id === id || r.reference === id);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    writeJson(rKey, list);
    notify("money_requests");
    return removed;
  }

  function restoreMoneyRequest(record) {
    const email = requireEmail();
    if (!email || !record) return null;
    const rKey = userKey("money_requests", email);
    const list = readJson(rKey, []);
    if (!list.some((r) => r.id === record.id)) {
      list.unshift(record);
      writeJson(rKey, list);
      notify("money_requests");
    }
    return record;
  }

  function getRemainingReceiveLimit() {
    const tierLim = getTierLimits();
    const dailyCap = Number(tierLim.dailyPkr) || 1000000;
    const txs = getTransactions();
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let receivedTodayPkr = 0;

    txs.forEach((tx) => {
      if (tx.type !== "Received" || tx.status === "Failed") return;
      const ts = new Date(tx.createdAt).getTime();
      if (ts >= startOfDay) {
        receivedTodayPkr += toPkrEquivalent(Math.abs(Number(tx.amount) || 0), tx.currency);
      }
    });

    return {
      tier: (getProfile() && getProfile().tier) || "Basic",
      maxPerTransferPkr: Number(tierLim.maxPerTransferPkr) || 500000,
      dailyPkr: dailyCap,
      receivedTodayPkr: Number(receivedTodayPkr.toFixed(2)),
      remainingTodayPkr: Math.max(0, Number((dailyCap - receivedTodayPkr).toFixed(2))),
    };
  }

  function simulateIncomingTransfer({
    fromName = "Bilal A.",
    amount = 500,
    currency = "PKR",
    note = "Xionex instant payment",
    requestId = null,
  } = {}) {
    const email = requireEmail();
    if (!email) return null;
    const cur = String(currency || "PKR").toUpperCase();
    const amt = Number(Number(amount).toFixed(2));
    if (!Number.isFinite(amt) || amt <= 0) return null;

    const wKey = userKey("wallets", email);
    const tKey = userKey("transactions", email);
    const rKey = userKey("money_requests", email);
    const wallets = getWallets();
    const txs = readJson(tKey, []);
    const nowIso = new Date().toISOString();

    let wallet = wallets.find((w) => w.currency === cur);
    if (!wallet) {
      wallet = { currency: cur, balance: 0, accountNumber: `XN-${cur}-DEMO` };
      wallets.push(wallet);
    }
    wallet.balance = Number((Number(wallet.balance || 0) + amt).toFixed(2));
    writeJson(wKey, wallets);

    const ref = nextReferenceNumber(txs);
    const tx = {
      id: `tx-in-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ref,
      type: "Received",
      title: `Received from ${fromName}`,
      counterparty: fromName,
      currency: cur,
      amount: amt,
      fee: 0,
      status: "Completed",
      note: String(note || "").trim().slice(0, 140),
      createdAt: nowIso,
      isDemo: true,
    };
    txs.unshift(tx);
    writeJson(tKey, txs);

    // Match open waiting request if applicable
    let paidRequest = null;
    const reqs = readJson(rKey, []);
    const match = reqs.find((r) => {
      if (r.status !== "Waiting") return false;
      if (requestId && (r.id === requestId || r.reference === requestId)) return true;
      if (r.currency === cur && r.amount && Math.abs(Number(r.amount) - amt) < 0.01) return true;
      return false;
    });
    if (match) {
      match.status = "Paid";
      match.paidBy = fromName;
      match.paidAt = nowIso;
      paidRequest = { ...match };
      writeJson(rKey, reqs);
    }

    const fmtAmt = Xionex.currencies ? Xionex.currencies.format(amt, cur) : amt.toFixed(2);
    addNotification({
      title: `You received ${cur} ${fmtAmt}`,
      message: `From ${fromName} · ${ref}`,
    });

    notify("incoming_transfer");
    return { tx, paidRequest };
  }

  function subscribe(callback) {
    if (typeof callback !== "function") return () => {};
    listeners.add(callback);
    return () => listeners.delete(callback);
  }

  // Keep open tabs synchronized when xionex:* keys change
  window.addEventListener("storage", (event) => {
    if (event.key && event.key.startsWith(NS)) {
      notify("storage-sync");
    }
  });

  // BACKEND HOOK: bridge XionexBackend.money updates into store subscribers
  if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.ready) {
    global.XionexBackend.ready.then((ok) => {
      if (ok && global.XionexBackend.money && global.XionexBackend.money.subscribe) {
        global.XionexBackend.money.subscribe((ev) => {
          notify((ev && ev.reason) || "transactions");
        });
      }
      // BACKEND HOOK
      if (ok && global.XionexBackend.notifications && global.XionexBackend.notifications.subscribe) {
        global.XionexBackend.notifications.subscribe(() => {
          notify("notifications");
        });
      }
    });
  }

  Xionex.store = {
    getSession,
    setSession,
    touchActivity,
    clearSession,
    setAuthNotice,
    consumeAuthNotice,
    getWallets,
    getWallet,
    getPrimaryWalletNumber,
    getTransactions,
    hasPendingTransactions,
    addTransaction,
    deposit,
    getNotifications,
    getUnreadCount,
    addNotification,
    markNotificationRead,
    markAllNotificationsRead,
    getPreferences,
    updatePreferences,
    getRecipients,
    getRecipient,
    addRecipient,
    removeRecipient,
    restoreRecipient,
    getLimits,
    getTierLimits,
    getRemainingDailyLimit,
    toPkrEquivalent,
    quote,
    quoteExchange,
    lockRate,
    getPairHistory,
    getAlerts,
    addAlert,
    toggleAlert,
    removeAlert,
    restoreAlert,
    checkRateAlerts,
    exchange,
    sendTransfer,
    cancelTransfer,
    getPayoutAccounts,
    getPayoutAccount,
    addPayoutAccount,
    removePayoutAccount,
    restorePayoutAccount,
    quoteWithdraw,
    getMaxWithdrawAmount,
    withdraw,
    cancelWithdrawal,
    WITHDRAW_MIN_PKR,
    getTickets,
    addTicket,
    addMessage,
    setStatus,
    setRating,
    isTicketTyping,
    withdrawTicket,
    restoreTicket,
    markRead,
    getRecentSearches,
    addRecentSearch,
    getArticleFeedback,
    setArticleFeedback,
    getProfile,
    updateProfile,
    hydrateFromBackendProfile,
    verifyPassword,
    changePassword,
    getPasswordLockoutSeconds,
    removeSession,
    restoreSession,
    signOutOtherSessions,
    exportUserData,
    clearUserDemoData,
    scheduleClosure,
    cancelClosure,
    completeClosureNow,
    getXionexId,
    findUserByXid,
    findUserByEmail,
    lookupRecipient,
    getMoneyRequests,
    createMoneyRequest,
    cancelMoneyRequest,
    restoreMoneyRequest,
    getRemainingReceiveLimit,
    simulateIncomingTransfer,
    TIER_LIMITS,
    formatDate,
    subscribe,
  };
})(window);
