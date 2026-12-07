/* ==========================================================================
   Xionex Shared App Shell Controller (js/app.js)
   Reused across dashboard.html, send.html, exchange.html, support.html, profile.html:
   - Session guard (redirects to login.html with "Please sign in to continue")
   - 15-min inactivity timeout with 14:00 60s countdown modal (Esc = Stay signed in)
   - Collapsible sidebar (240px <-> 72px rail, state persisted in store.js)
   - Live rates pill, notifications dropdown, avatar menu, skeleton loader (700ms)
   - Command Palette (Ctrl+K or "/"), G+H/S/E chords, B balance toggle, ? shortcuts
   - Sign-out confirmation when pending transactions exist (H5)
   - Evaluator Mode hook (Ctrl+Shift+H)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const INACTIVITY_WARNING_MS = 14 * 60 * 1000; // 14:00
  const EXPIRY_COUNTDOWN_SECONDS = 60;          // 15:00 total
  const SKELETON_DURATION_MS = 720;             // 600-900ms shimmer window

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function isMotionDisabled() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function isTypingContext(target) {
    if (!target) return false;
    const tag = target.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      Boolean(target.isContentEditable)
    );
  }

  function getInitials(name, email) {
    const clean = String(name || "").trim();
    if (clean) {
      const parts = clean.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
      }
      return clean.slice(0, 2).toUpperCase();
    }
    return String(email || "XN").slice(0, 2).toUpperCase();
  }

  let activeLeaveGuard = null;

  function setLeaveGuard(fn) {
    activeLeaveGuard = typeof fn === "function" ? fn : null;
  }

  function navigateTo(route, options) {
    const currentFile = window.location.pathname.split("/").pop() || "dashboard.html";
    if (route === `./${currentFile}` || route === currentFile) return;

    if (!(options && options.bypassGuard) && typeof activeLeaveGuard === "function") {
      const blocked = activeLeaveGuard(route);
      if (blocked) return;
    }

    // Known built pages navigate directly; upcoming pages check HEAD first
    const baseRoute = String(route || "").split(/[?#]/)[0];
    if (
      baseRoute === "./dashboard.html" ||
      baseRoute === "./send.html" ||
      baseRoute === "./receive.html" ||
      baseRoute === "./exchange.html" ||
      baseRoute === "./withdraw.html" ||
      baseRoute === "./support.html" ||
      baseRoute === "./profile.html" ||
      baseRoute === "./login.html"
    ) {
      window.location.href = route;
      return;
    }

    // Attempt navigation; in upcoming steps send/exchange/support/profile will exist
    fetch(route, { method: "HEAD" })
      .then((res) => {
        if (res.ok) {
          window.location.href = route;
        } else if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Coming in next step",
            message: `${route.replace("./", "")} will reuse this shared app shell.`,
            variant: "neutral",
            duration: 2800,
          });
        }
      })
      .catch(() => {
        window.location.href = route;
      });
  }

  /* ------------------------------------------------------------------------
     1. Session Guard & Sign-Out with Pending Transaction Check (H5)
     ------------------------------------------------------------------------ */
  // BACKEND HOOK: signOut calls Supabase auth.signOut() when enabled
  function performSignOut(notice) {
    const finish = () => {
      if (Xionex.store) {
        Xionex.store.clearSession();
        if (notice) Xionex.store.setAuthNotice(notice);
      }
      window.location.replace("./login.html");
    };
    if (global.XionexBackend && global.XionexBackend.enabled && global.XionexBackend.auth) {
      if (global.XionexBackend.money) {
        global.XionexBackend.money.stopPolling();
        global.XionexBackend.money.clearCache();
      }
      // BACKEND HOOK
      if (global.XionexBackend.notifications) {
        global.XionexBackend.notifications.stop();
        global.XionexBackend.notifications.clearCache();
      }
      global.XionexBackend.auth.signOut().finally(finish);
      return;
    }
    finish();
  }

  function requestSignOut() {
    const pending = Xionex.store ? Xionex.store.getTransactions({ status: "Pending" }) : [];
    if (pending.length > 0 && Xionex.ui && Xionex.ui.modal) {
      const copyEl = document.querySelector("[data-signout-pending-copy]");
      if (copyEl) {
        copyEl.textContent = `You have ${pending.length} pending ${
          pending.length === 1 ? "transaction" : "transactions"
        } still clearing (${pending[0].ref}). Signing out won't cancel it, and you can check its status when you sign back in.`;
      }
      Xionex.ui.modal.open("#signout-confirm-modal");
      return;
    }
    performSignOut("You have been signed out.");
  }

  function enforceSessionGuard() {
    if (!Xionex.store) return null;
    // BACKEND HOOK: verify real Supabase session & cross-tab sign-out when enabled
    if (global.XionexBackend && global.XionexBackend.enabled) {
      global.XionexBackend.ready.then(async (ok) => {
        if (!ok || !global.XionexBackend.auth) return;
        const res = await global.XionexBackend.auth.getSession();
        if (!res.ok && res.code === "NETWORK_ERROR") {
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: "Offline",
              message: "Couldn't reach Xionex servers. Check your connection.",
              variant: "error",
              duration: 5000,
            });
          }
          return;
        }
        if (!res.session || !res.user) {
          Xionex.store.clearSession();
          Xionex.store.setAuthNotice("Please sign in to continue");
          window.location.replace("./login.html");
          return;
        }
        if (res.profile && Xionex.store.hydrateFromBackendProfile) {
          Xionex.store.hydrateFromBackendProfile(res.profile);
        }
        if (global.XionexBackend.money) {
          global.XionexBackend.money.refreshAll();
          global.XionexBackend.money.startPolling();
        }
        // BACKEND HOOK
        if (global.XionexBackend.notifications) {
          global.XionexBackend.notifications.start();
        }
        global.XionexBackend.auth.onAuthChange((event) => {
          if (event === "SIGNED_OUT") {
            Xionex.store.clearSession();
            Xionex.store.setAuthNotice("Please sign in to continue");
            window.location.replace("./login.html");
          }
        });
      });
    }
    const session = Xionex.store.getSession();
    if (!session) {
      Xionex.store.setAuthNotice("Please sign in to continue");
      window.location.replace("./login.html");
      return null;
    }
    Xionex.store.touchActivity();
    return session;
  }

  /* ------------------------------------------------------------------------
     2. 15-Minute Inactivity Timeout (Warning Modal at 14:00, Esc = Stay)
     ------------------------------------------------------------------------ */
  function initInactivityGuard() {
    const modalBackdrop = document.querySelector("[data-expiry-modal]");
    const countdownBadge = document.querySelector("[data-expiry-countdown]");
    const countdownText = document.querySelector("[data-expiry-seconds]");
    const stayBtn = document.querySelector("[data-expiry-stay]");
    const signOutBtn = document.querySelector("[data-expiry-signout]");
    if (!modalBackdrop) return { triggerWarning: () => {} };

    let warningTimer = null;
    let countdownTimer = null;
    let secondsLeft = EXPIRY_COUNTDOWN_SECONDS;
    let isWarningOpen = false;
    let lastFocused = null;
    let lastTouchAt = Date.now();

    const renderCountdown = () => {
      if (countdownBadge) countdownBadge.textContent = `${secondsLeft}s`;
      if (countdownText) countdownText.textContent = String(secondsLeft);
    };

    const handleExpiryKeydown = (event) => {
      if (!isWarningOpen) return;
      // Esc does NOT dismiss silently — it explicitly counts as "Stay signed in"
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        staySignedIn(true);
        return;
      }
      if (Xionex.ui && Xionex.ui.trapFocus) {
        Xionex.ui.trapFocus(modalBackdrop, event);
      }
    };

    const closeExpiryModal = () => {
      isWarningOpen = false;
      if (countdownTimer) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
      modalBackdrop.classList.remove("is-open");
      document.body.classList.remove("is-scroll-locked");
      document.removeEventListener("keydown", handleExpiryKeydown, true);
      window.setTimeout(() => {
        if (!isWarningOpen) modalBackdrop.hidden = true;
      }, 220);
      if (lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    const scheduleWarning = () => {
      if (warningTimer) window.clearTimeout(warningTimer);
      warningTimer = window.setTimeout(openExpiryWarning, INACTIVITY_WARNING_MS);
    };

    const staySignedIn = (fromEsc) => {
      closeExpiryModal();
      if (Xionex.store) Xionex.store.touchActivity();
      scheduleWarning();
      if (Xionex.ui && Xionex.ui.toast) {
        Xionex.ui.toast.show({
          title: "Session extended",
          message: fromEsc
            ? "Pressed Esc — you stayed signed in for another 15 minutes."
            : "Your session has been extended for another 15 minutes.",
          variant: "accent",
          duration: 3000,
        });
      }
    };

    const openExpiryWarning = () => {
      if (isWarningOpen) return;
      isWarningOpen = true;
      secondsLeft = EXPIRY_COUNTDOWN_SECONDS;
      lastFocused = document.activeElement;
      renderCountdown();

      modalBackdrop.hidden = false;
      document.body.classList.add("is-scroll-locked");
      requestAnimationFrame(() => {
        modalBackdrop.classList.add("is-open");
        if (stayBtn) stayBtn.focus();
      });

      document.addEventListener("keydown", handleExpiryKeydown, true);

      countdownTimer = window.setInterval(() => {
        secondsLeft -= 1;
        renderCountdown();
        if (secondsLeft <= 0) {
          closeExpiryModal();
          performSignOut("Your session expired due to inactivity. Please sign in to continue.");
        }
      }, 1000);
    };

    const onActivity = () => {
      if (isWarningOpen) return;
      const now = Date.now();
      if (now - lastTouchAt < 5000) return;
      lastTouchAt = now;
      if (Xionex.store) Xionex.store.touchActivity();
      scheduleWarning();
    };

    ["mousemove", "mousedown", "keydown", "touchstart", "scroll"].forEach((evt) => {
      window.addEventListener(evt, onActivity, { passive: true });
    });

    if (stayBtn) stayBtn.addEventListener("click", () => staySignedIn(false));
    if (signOutBtn) {
      signOutBtn.addEventListener("click", () => {
        closeExpiryModal();
        performSignOut("You have been signed out.");
      });
    }

    scheduleWarning();

    return { triggerWarning: openExpiryWarning };
  }

  /* ------------------------------------------------------------------------
     3. Sidebar Collapse Toggle (240px <-> 72px rail, persisted in store.js)
     ------------------------------------------------------------------------ */
  function initSidebar() {
    const shell = document.querySelector("[data-app-shell]");
    const toggleBtn = document.querySelector("[data-sidebar-toggle]");
    if (!shell || !toggleBtn || !Xionex.store) return;

    const applyState = (collapsed) => {
      shell.classList.toggle("is-sidebar-collapsed", collapsed);
      toggleBtn.setAttribute("aria-expanded", String(!collapsed));
      toggleBtn.setAttribute(
        "aria-label",
        collapsed ? "Expand sidebar" : "Collapse sidebar"
      );
      toggleBtn.setAttribute(
        "data-tooltip",
        collapsed ? "Expand sidebar" : "Collapse sidebar"
      );
    };

    applyState(Boolean(Xionex.store.getPreferences().sidebarCollapsed));

    toggleBtn.addEventListener("click", () => {
      const next = !shell.classList.contains("is-sidebar-collapsed");
      applyState(next);
      Xionex.store.updatePreferences({ sidebarCollapsed: next });
    });

    // Intercept app sidebar routes cleanly (supports leave guards and unbuilt routes)
    document.querySelectorAll("[data-app-nav]").forEach((link) => {
      link.addEventListener("click", (event) => {
        const href = link.getAttribute("href");
        if (!href) return;
        const currentFile = window.location.pathname.split("/").pop() || "dashboard.html";
        if (href === `./${currentFile}` || href === currentFile) return;
        event.preventDefault();
        navigateTo(href);
      });
    });
  }

  /* ------------------------------------------------------------------------
     4. Topbar: Live Status Pill, Popovers (Notifications & Avatar)
     ------------------------------------------------------------------------ */
  function initLiveRatesPill() {
    const dot = document.querySelector("[data-live-dot]");
    const pill = document.querySelector("[data-live-pill]");
    const prefixEl = document.querySelector("[data-live-pill-prefix]");
    const ageEl = document.querySelector("[data-live-pill-age]");
    if ((!dot && !pill) || !Xionex.rates) return;

    const render = () => {
      const offline = Xionex.rates.isOffline() || !navigator.onLine;
      const statusLabel = Xionex.rates.getStatusLabel
        ? Xionex.rates.getStatusLabel()
        : offline
        ? "Rates offline"
        : "Updated hourly";

      if (dot) {
        dot.classList.toggle("is-offline", offline);
        const tip = offline ? "Rates offline · showing last known rate" : "Updated hourly";
        dot.setAttribute("data-tooltip", tip);
        dot.setAttribute("aria-label", tip);
      }

      if (pill) {
        pill.classList.toggle("is-offline", offline);
        if (prefixEl) prefixEl.textContent = statusLabel;
        if (ageEl) ageEl.textContent = "";
      }
    };

    render();
    Xionex.rates.subscribe(render);
    window.addEventListener("online", render);
    window.addEventListener("offline", render);
  }

  function initPopovers() {
    let openName = null;

    const closeAll = (restoreFocus) => {
      if (!openName) return;
      const closing = openName;
      openName = null;
      const trigger = document.querySelector(`[data-popover-trigger="${closing}"]`);
      const menu = document.querySelector(`[data-popover-menu="${closing}"]`);
      if (menu) menu.hidden = true;
      if (trigger) {
        trigger.setAttribute("aria-expanded", "false");
        if (restoreFocus) trigger.focus();
      }
    };

    document.querySelectorAll("[data-popover-trigger]").forEach((trigger) => {
      const name = trigger.getAttribute("data-popover-trigger");
      const menu = document.querySelector(`[data-popover-menu="${name}"]`);
      if (!menu) return;

      trigger.addEventListener("click", (event) => {
        event.stopPropagation();
        if (openName === name) {
          closeAll(false);
          return;
        }
        closeAll(false);
        openName = name;
        menu.hidden = false;
        trigger.setAttribute("aria-expanded", "true");
      });
    });

    document.addEventListener("click", (event) => {
      if (!openName) return;
      const root = document.querySelector(`[data-popover-root="${openName}"]`);
      if (root && !root.contains(event.target)) {
        closeAll(false);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && openName) {
        event.preventDefault();
        closeAll(true);
      }
    });

    const markAllBtn = document.querySelector("[data-mark-all-read]");
    if (markAllBtn) {
      markAllBtn.addEventListener("click", () => {
        if (Xionex.store) Xionex.store.markAllNotificationsRead();
      });
    }

    return { closeAll };
  }

  function renderNotifications() {
    if (!Xionex.store) return;
    const badge = document.querySelector("[data-notif-badge]");
    const listEl = document.querySelector("[data-notif-list]");
    const unread = Xionex.store.getUnreadCount();
    const items = Xionex.store.getNotifications();

    if (badge) {
      badge.hidden = unread === 0;
      // BACKEND HOOK
      badge.textContent = unread > 9 ? "9+" : String(unread);
    }

    if (!listEl) return;
    if (!items.length) {
      listEl.innerHTML = '<p class="palette__empty">No notifications yet.</p>';
      return;
    }

    // BACKEND HOOK: kind icons, relative time + exact hover date, reference navigation
    const isBackend = Boolean(global.XionexBackend && global.XionexBackend.enabled);
    const esc = (s) =>
      String(s == null ? "" : s)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;")
        .replace(/`/g, "&#96;");
    const relTime = (iso) => {
      const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
      if (diff < 45) return "Just now";
      if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
      if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
      return `${Math.floor(diff / 86400)} d ago`;
    };
    const kindIcon = (kind) => {
      if (!isBackend) return "";
      const icons = {
        deposit: '<path d="M17 7 7 17"/><path d="M15 17H7V9"/>',
        received: '<path d="M17 7 7 17"/><path d="M15 17H7V9"/>',
        send: '<path d="M7 17 17 7"/><path d="M9 7h8v8"/>',
        exchange: '<path d="M7 16V4m0 0-3 3m3-3 3 3"/><path d="M17 8v12m0 0 3-3m-3 3-3-3"/>',
        withdrawal: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/><path d="M4 21h16"/>',
        security: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        account: '<circle cx="12" cy="8" r="4"/><path d="M20 21a8 8 0 0 0-16 0"/>',
      };
      const path = icons[kind] || icons.account;
      return `<svg class="icon icon--sm" style="flex-shrink:0;margin-right:6px;" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
    };

    listEl.innerHTML = items
      .map((n) => {
        const exact = Xionex.store.formatDate(n.createdAt);
        const timeText = isBackend ? relTime(n.createdAt) : exact;
        return `
          <button type="button" class="notif-item" data-read-notif="${esc(n.id)}"${n.reference ? ` data-notif-ref="${esc(n.reference)}"` : ""}>
            <div class="notif-item__top">
              <span class="notif-item__title" style="display:inline-flex;align-items:center;">${kindIcon(n.kind)}${esc(n.title)}</span>
              ${n.read ? "" : '<span class="notif-item__dot" aria-label="Unread"></span>'}
            </div>
            <span class="notif-item__msg">${esc(n.message)}</span>
            <span class="notif-item__time" title="${esc(exact)}">${esc(timeText)}</span>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-read-notif]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Xionex.store.markNotificationRead(btn.getAttribute("data-read-notif"));
        // BACKEND HOOK
        const ref = btn.getAttribute("data-notif-ref");
        if (ref && isBackend) {
          if (Xionex.widgets && Xionex.widgets.activity && Xionex.widgets.activity.openByRef) {
            Xionex.widgets.activity.openByRef(ref);
          } else {
            window.location.href = `./dashboard.html?tx=${encodeURIComponent(ref)}`;
          }
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     5. Shell & Placeholder Hydration + Skeleton Loader (720ms)
     ------------------------------------------------------------------------ */
  function renderShellData() {
    if (!Xionex.store) return;
    const session = Xionex.store.getSession();
    if (!session) return;

    const prefs = Xionex.store.getPreferences();
    const wallets = Xionex.store.getWallets();
    const pkrWallet = Xionex.store.getWallet("PKR");
    const txs = Xionex.store.getTransactions();
    const pendingCount = Xionex.store.getTransactions({ status: "Pending" }).length;

    const initialsEl = document.querySelector("[data-user-initials]");
    const shortNameEl = document.querySelector("[data-user-short-name]");
    const emailLabelEl = document.querySelector("[data-user-email-label]");
    if (initialsEl) initialsEl.textContent = getInitials(session.name, session.email);
    if (shortNameEl) shortNameEl.textContent = session.name;
    if (emailLabelEl) emailLabelEl.textContent = session.email;

    const walletNum = Xionex.store.getPrimaryWalletNumber();
    const walletNumEl = document.querySelector("[data-wallet-number]");
    const slotWalletNumEl = document.querySelector("[data-slot-wallet-num]");
    if (walletNumEl) walletNumEl.textContent = `Wallet ${walletNum}`;
    if (slotWalletNumEl) slotWalletNumEl.textContent = walletNum;

    const lastDateEl = document.querySelector("[data-last-activity-date]");
    if (lastDateEl) {
      const latestIso = txs[0] ? txs[0].createdAt : session.signedInAt;
      lastDateEl.textContent = `Last activity ${Xionex.store.formatDate(latestIso)}`;
    }

    const balLabel = document.querySelector("[data-toggle-balance-label]");
    if (balLabel) balLabel.textContent = prefs.hideBalance ? "Show balance" : "Hide balance";

    const pkrBalEl = document.querySelector("[data-slot-pkr-balance]");
    if (pkrBalEl && pkrWallet) {
      pkrBalEl.textContent = prefs.hideBalance
        ? "PKR ••••••"
        : `PKR ${Xionex.currencies ? Xionex.currencies.format(pkrWallet.balance, "PKR") : pkrWallet.balance.toFixed(2)}`;
    }

    const curListEl = document.querySelector("[data-slot-currency-list]");
    if (curListEl && Xionex.currencies) {
      curListEl.textContent = Xionex.currencies.CODES.join(" · ");
    }

    const txSummaryEl = document.querySelector("[data-slot-tx-summary]");
    const latestRefEl = document.querySelector("[data-slot-latest-ref]");
    if (txSummaryEl) {
      txSummaryEl.textContent = `${txs.length} demo transactions (${pendingCount} pending)`;
    }
    if (latestRefEl && txs[0]) {
      latestRefEl.textContent = `Latest: ${txs[0].ref} · ${Xionex.store.formatDate(txs[0].createdAt)}`;
    }

    renderNotifications();
  }

  function initSkeletonReveal() {
    const skeleton = document.querySelector("[data-app-skeleton]");
    const ready = document.querySelector("[data-app-ready]");
    if (!skeleton || !ready) return;

    const reveal = () => {
      skeleton.hidden = true;
      skeleton.setAttribute("aria-busy", "false");
      ready.hidden = false;
    };

    if (isMotionDisabled()) {
      reveal();
      return;
    }

    window.setTimeout(reveal, SKELETON_DURATION_MS);
  }

  function toggleBalancePrivacy() {
    if (!Xionex.store) return;
    const current = Boolean(Xionex.store.getPreferences().hideBalance);
    const next = !current;
    Xionex.store.updatePreferences({ hideBalance: next });
    if (Xionex.ui && Xionex.ui.toast) {
      Xionex.ui.toast.show({
        title: next ? "Balances hidden" : "Balances visible",
        message: "Press B anytime to toggle balance privacy.",
        variant: "neutral",
        duration: 2400,
      });
    }
  }

  function handleQuickAddMoney() {
    if (Xionex.widgets && Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
      Xionex.widgets.hero.openAddMoney("PKR");
      return;
    }
    if (!Xionex.store) return;
    const tx = Xionex.store.deposit({
      currency: "PKR",
      amount: 250,
      note: "Quick demo top-up",
    });
    if (tx && Xionex.ui && Xionex.ui.toast) {
      Xionex.ui.toast.show({
        title: "Money added (Demo)",
        message: `Added PKR 250.00 to wallet (${tx.ref}).`,
        variant: "accent",
        duration: 3400,
      });
    }
  }

  const DEFAULT_WIDGET_ORDER = [
    "hero",
    "rates-watch",
    "wallets",
    "activity",
    "allocation",
    "profile-progress",
  ];

  const WIDGET_META = {
    hero: {
      title: "Balance & Portfolio",
      sub: "Total PKR balance, chart & quick actions",
    },
    "rates-watch": {
      title: "Live Rates Watchlist",
      sub: "5 PKR currency pairs with sparklines",
    },
    wallets: {
      title: "Currency Wallets",
      sub: "Funded & collapsed empty wallets",
    },
    allocation: {
      title: "Allocation Donut",
      sub: "Currency share in PKR terms",
    },
    activity: {
      title: "Recent Activity",
      sub: "Searchable ledger, filters & receipts",
    },
    "profile-progress": {
      title: "Complete Your Profile",
      sub: "Verification progress checklist",
    },
  };

  function getNormalizedWidgetOrder(prefs) {
    const raw = Array.isArray(prefs && prefs.widgetOrder)
      ? prefs.widgetOrder
      : DEFAULT_WIDGET_ORDER;
    const valid = raw.filter((id) => DEFAULT_WIDGET_ORDER.includes(id));
    DEFAULT_WIDGET_ORDER.forEach((id) => {
      if (!valid.includes(id)) valid.push(id);
    });
    return valid;
  }

  function applyWidgetPreferences() {
    const grid = document.querySelector("[data-widget-grid]");
    if (!grid || !Xionex.store) return;

    const prefs = Xionex.store.getPreferences();
    const order = getNormalizedWidgetOrder(prefs);
    const hiddenSet = new Set(Array.isArray(prefs.hiddenWidgets) ? prefs.hiddenWidgets : []);

    const isCustomOrder = order.some((id, idx) => id !== DEFAULT_WIDGET_ORDER[idx]);
    grid.classList.toggle("is-custom-order", isCustomOrder);

    order.forEach((id) => {
      const slot = grid.querySelector(`[data-widget-slot="${id}"]`);
      if (slot) slot.hidden = hiddenSet.has(id);
    });

    const currentDomOrder = Array.from(grid.children)
      .map((el) => el.getAttribute("data-widget-slot"))
      .filter(Boolean);
    const needsReorder =
      currentDomOrder.length !== order.length ||
      order.some((id, idx) => currentDomOrder[idx] !== id);

    if (needsReorder) {
      order.forEach((id) => {
        const slot = grid.querySelector(`[data-widget-slot="${id}"]`);
        if (slot) grid.appendChild(slot);
      });
    }
  }

  function initStaggeredWidgetReveal() {
    const slots = Array.from(document.querySelectorAll("[data-widget-grid] .widget-slot"));
    if (!slots.length) return;

    if (isMotionDisabled()) {
      slots.forEach((slot) => slot.classList.add("is-revealed"));
      return;
    }

    slots.forEach((slot, idx) => {
      window.setTimeout(() => {
        slot.classList.add("is-revealed");
      }, idx * 60);
    });
  }

  function mountDashboardWidgets() {
    if (!Xionex.widgets) return;
    const registry = {
      hero: Xionex.widgets.hero,
      "rates-watch": Xionex.widgets.ratesWatch,
      wallets: Xionex.widgets.wallets,
      allocation: Xionex.widgets.allocation,
      activity: Xionex.widgets.activity,
      "profile-progress": Xionex.widgets.profileProgress,
    };

    Object.entries(registry).forEach(([slotName, mod]) => {
      const slotEl = document.querySelector(`[data-widget-slot="${slotName}"]`);
      if (slotEl && mod && typeof mod.mount === "function") {
        mod.mount(slotEl);
      }
    });

    applyWidgetPreferences();
    initStaggeredWidgetReveal();
  }

  function initFailureSimulatorShortcut() {
    const targets = [
      "rates-watch",
      "allocation",
      "wallets",
      "activity",
      "profile-progress",
      "hero",
    ];
    let cursor = 0;

    document.addEventListener("keydown", (event) => {
      if (isTypingContext(event.target)) return;
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key === "F" || event.key === "f") {
          event.preventDefault();
          const widget = targets[cursor % targets.length];
          cursor += 1;
          window.dispatchEvent(
            new CustomEvent("xionex:simulate-failure", { detail: { widget } })
          );
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: "Simulated widget error",
              message: `Triggered isolated error on "${widget}". Other widgets stay functional.`,
              variant: "warning",
              duration: 3200,
            });
          }
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     6. Command Palette (Ctrl+K or "/") — Focus Trap & Restore
     ------------------------------------------------------------------------ */
  function initCommandPalette({ toggleEvaluator, openCustomise, startTour }) {
    const backdrop = document.querySelector("[data-palette]");
    const input = document.querySelector("[data-palette-input]");
    const listEl = document.querySelector("[data-palette-list]");
    const openBtn = document.querySelector("[data-palette-open]");
    if (!backdrop || !input || !listEl) return { open: () => {}, close: () => {} };

    let isOpen = false;
    let selectedIndex = 0;
    let filtered = [];
    let lastFocused = null;

    const getCommands = () => {
      const hidden = Boolean(
        Xionex.store && Xionex.store.getPreferences().hideBalance
      );
      return [
        {
          id: "home",
          label: "Go to Home",
          keywords: "dashboard overview wallet",
          keys: ["G", "H"],
          run: () => navigateTo("./dashboard.html"),
        },
        {
          id: "send",
          label: "Go to Send",
          keywords: "transfer money pay",
          keys: ["G", "S"],
          run: () => navigateTo("./send.html"),
        },
        {
          id: "add-money",
          label: "Add money",
          keywords: "deposit top up pkr",
          keys: [],
          run: handleQuickAddMoney,
        },
        {
          id: "exchange",
          label: "Exchange currencies",
          keywords: "convert fx mid-market swap",
          keys: ["G", "E"],
          run: () => navigateTo("./exchange.html"),
        },
        {
          id: "withdraw",
          label: "Withdraw money",
          keywords: "withdraw payout bank jazzcash easypaisa iban cash out pkr",
          keys: ["G", "W"],
          run: () => navigateTo("./withdraw.html"),
        },
        {
          id: "receive-money",
          label: "Receive money",
          keywords: "receive xionex id qr request money",
          keys: ["G", "R"],
          run: () => navigateTo("./receive.html"),
        },
        {
          id: "copy-xid",
          label: "Copy my Xionex ID",
          keywords: "xid id copy xnx share",
          keys: ["C"],
          run: () => {
            const xid = Xionex.store && Xionex.store.getXionexId ? Xionex.store.getXionexId() : "";
            if (!xid) return;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(xid).catch(() => {});
            }
            if (Xionex.ui && Xionex.ui.toast) {
              Xionex.ui.toast.show({
                title: "Copied",
                message: `${xid} copied to clipboard.`,
                variant: "accent",
                duration: 2400,
              });
            }
          },
        },
        {
          id: "scan-qr",
          label: "Scan QR code",
          keywords: "qr camera scan pay",
          keys: [],
          run: () => navigateTo("./receive.html#scan"),
        },
        {
          id: "balance",
          label: hidden ? "Show balance" : "Hide balance",
          keywords: "privacy mask amount",
          keys: ["B"],
          run: toggleBalancePrivacy,
        },
        {
          id: "customise",
          label: "Customise dashboard",
          keywords: "widgets layout reorder hide show",
          keys: [],
          run: openCustomise,
        },
        {
          id: "tour",
          label: "Replay dashboard tour",
          keywords: "guide walkthrough help onboarding",
          keys: [],
          run: startTour,
        },
        {
          id: "help",
          label: "Help & Support",
          keywords: "faq articles help center",
          keys: [],
          run: () => navigateTo("./support.html"),
        },
        {
          id: "contact-support",
          label: "Contact support",
          keywords: "new request ticket message support help",
          keys: ["N"],
          run: () => {
            if (document.body.getAttribute("data-page") === "support") {
              document.dispatchEvent(new CustomEvent("xionex:open-new-request"));
            } else {
              window.location.href = "./support.html?new=1";
            }
          },
        },
        {
          id: "ask-assistant",
          label: "Ask the assistant",
          keywords: "automated assistant chat bot help faq",
          keys: [],
          run: () => {
            if (document.body.getAttribute("data-page") === "support") {
              document.dispatchEvent(new CustomEvent("xionex:open-assistant"));
            } else {
              window.location.href = "./support.html?assistant=1";
            }
          },
        },
        {
          id: "profile",
          label: "Profile & settings",
          keywords: "account verification",
          keys: [],
          run: () => navigateTo("./profile.html"),
        },
        {
          id: "change-password",
          label: "Change password",
          keywords: "security password update",
          keys: [],
          run: () => {
            if (document.body.getAttribute("data-page") === "profile") {
              document.dispatchEvent(new CustomEvent("xionex:open-change-password"));
            } else {
              window.location.href = "./profile.html?action=password#security";
            }
          },
        },
        {
          id: "signout-others",
          label: "Sign out other devices",
          keywords: "sessions devices security sign out",
          keys: [],
          run: () => {
            if (document.body.getAttribute("data-page") === "profile") {
              document.dispatchEvent(new CustomEvent("xionex:signout-others"));
            } else {
              window.location.href = "./profile.html?action=signout-others#devices";
            }
          },
        },
        {
          id: "download-my-data",
          label: "Download my data",
          keywords: "export json privacy backup data",
          keys: [],
          run: () => {
            if (document.body.getAttribute("data-page") === "profile") {
              document.dispatchEvent(new CustomEvent("xionex:download-data"));
            } else {
              window.location.href = "./profile.html?action=download#privacy";
            }
          },
        },
        {
          id: "shortcuts",
          label: "Keyboard shortcuts",
          keywords: "keys hotkeys help",
          keys: ["?"],
          run: () => Xionex.ui && Xionex.ui.modal.open("#shortcuts-modal"),
        },
        {
          id: "evaluator",
          label: "Toggle Evaluator Mode",
          keywords: "heuristics h1 h10 audit",
          keys: ["Ctrl", "Shift", "H"],
          run: toggleEvaluator,
        },
        {
          id: "signout",
          label: "Sign out",
          keywords: "exit lock session",
          keys: [],
          run: requestSignOut,
        },
      ];
    };

    const renderList = () => {
      const q = input.value.trim().toLowerCase();
      const all = getCommands();
      filtered = q
        ? all.filter(
            (c) =>
              c.label.toLowerCase().includes(q) ||
              c.keywords.toLowerCase().includes(q)
          )
        : all;

      if (selectedIndex >= filtered.length) selectedIndex = 0;

      if (!filtered.length) {
        listEl.innerHTML = '<div class="palette__empty">No matching actions.</div>';
        return;
      }

      listEl.innerHTML = filtered
        .map(
          (cmd, idx) => `
            <button
              type="button"
              class="palette__item${idx === selectedIndex ? " is-selected" : ""}"
              role="option"
              aria-selected="${idx === selectedIndex}"
              data-palette-idx="${idx}"
            >
              <span class="palette__item-left">
                <span>${cmd.label}</span>
              </span>
              <span class="palette__item-keys">
                ${cmd.keys.map((k) => `<span class="kbd">${k}</span>`).join("")}
              </span>
            </button>
          `
        )
        .join("");
    };

    const executeSelected = () => {
      const cmd = filtered[selectedIndex];
      if (!cmd) return;
      close(false);
      cmd.run();
    };

    const handleKeydown = (event) => {
      if (!isOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (filtered.length) {
          selectedIndex = (selectedIndex + 1) % filtered.length;
          renderList();
        }
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        if (filtered.length) {
          selectedIndex = (selectedIndex - 1 + filtered.length) % filtered.length;
          renderList();
        }
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        executeSelected();
        return;
      }
      if (Xionex.ui && Xionex.ui.trapFocus) {
        Xionex.ui.trapFocus(backdrop, event);
      }
    };

    const open = () => {
      if (isOpen) return;
      document.querySelectorAll("[data-popover-menu]").forEach((m) => {
        m.hidden = true;
      });
      document.querySelectorAll("[data-popover-trigger]").forEach((t) => {
        t.setAttribute("aria-expanded", "false");
      });
      isOpen = true;
      lastFocused = document.activeElement;
      input.value = "";
      selectedIndex = 0;
      renderList();

      backdrop.hidden = false;
      requestAnimationFrame(() => {
        backdrop.classList.add("is-open");
        input.focus();
      });
      document.addEventListener("keydown", handleKeydown);
    };

    const close = (restoreFocus) => {
      if (!isOpen) return;
      isOpen = false;
      backdrop.classList.remove("is-open");
      document.removeEventListener("keydown", handleKeydown);
      window.setTimeout(() => {
        if (!isOpen) backdrop.hidden = true;
      }, 200);
      if (restoreFocus && lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    if (openBtn) openBtn.addEventListener("click", open);
    input.addEventListener("input", () => {
      selectedIndex = 0;
      renderList();
    });
    listEl.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-palette-idx]");
      if (!btn) return;
      selectedIndex = Number(btn.getAttribute("data-palette-idx"));
      executeSelected();
    });
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close(true);
    });

    return { open, close, isOpen: () => isOpen };
  }

  /* ------------------------------------------------------------------------
     7. Customise Dashboard Drawer (Show/Hide Switches, Move Up/Down, Reset)
     ------------------------------------------------------------------------ */
  function initCustomiseDrawer() {
    const backdrop = document.getElementById("customise-drawer");
    const listEl = backdrop ? backdrop.querySelector("[data-customise-list]") : null;
    const openBtn = document.querySelector("[data-customise-open]");
    const resetBtn = backdrop ? backdrop.querySelector("[data-customise-reset]") : null;
    const closeBtns = backdrop ? backdrop.querySelectorAll("[data-customise-close]") : [];
    if (!backdrop || !listEl || !Xionex.store) {
      return { open: () => {}, close: () => {}, isOpen: () => false };
    }

    let isOpen = false;
    let lastFocused = null;

    const renderList = (focusSelector) => {
      const prefs = Xionex.store.getPreferences();
      const order = getNormalizedWidgetOrder(prefs);
      const hiddenSet = new Set(Array.isArray(prefs.hiddenWidgets) ? prefs.hiddenWidgets : []);

      listEl.innerHTML = order
        .map((id, idx) => {
          const meta = WIDGET_META[id] || { title: id, sub: "" };
          const visible = !hiddenSet.has(id);
          return `
            <div class="customise-row">
              <div class="customise-row__left">
                <span class="customise-row__title">${meta.title}</span>
                <span class="customise-row__sub">${meta.sub}</span>
              </div>
              <div class="customise-row__controls">
                <button
                  type="button"
                  class="btn btn--ghost btn--icon"
                  style="width:28px; min-height:28px;"
                  aria-label="Move ${meta.title} up"
                  data-move-up="${id}"
                  ${idx === 0 ? "disabled" : ""}
                >
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>
                </button>
                <button
                  type="button"
                  class="btn btn--ghost btn--icon"
                  style="width:28px; min-height:28px;"
                  aria-label="Move ${meta.title} down"
                  data-move-down="${id}"
                  ${idx === order.length - 1 ? "disabled" : ""}
                >
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                </button>
                <button
                  type="button"
                  role="switch"
                  class="switch"
                  aria-checked="${visible}"
                  aria-label="Show ${meta.title}"
                  data-toggle-widget="${id}"
                >
                  <span class="switch__thumb" aria-hidden="true"></span>
                </button>
              </div>
            </div>
          `;
        })
        .join("");

      listEl.querySelectorAll("[data-move-up]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-move-up");
          const current = getNormalizedWidgetOrder(Xionex.store.getPreferences());
          const idx = current.indexOf(id);
          if (idx <= 0) return;
          const next = current.slice();
          [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
          Xionex.store.updatePreferences({ widgetOrder: next });
          applyWidgetPreferences();
          renderList(`[data-move-up="${id}"]`);
        });
      });

      listEl.querySelectorAll("[data-move-down]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-move-down");
          const current = getNormalizedWidgetOrder(Xionex.store.getPreferences());
          const idx = current.indexOf(id);
          if (idx < 0 || idx >= current.length - 1) return;
          const next = current.slice();
          [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
          Xionex.store.updatePreferences({ widgetOrder: next });
          applyWidgetPreferences();
          renderList(`[data-move-down="${id}"]`);
        });
      });

      listEl.querySelectorAll("[data-toggle-widget]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-toggle-widget");
          const meta = WIDGET_META[id] || { title: id };
          const prefsNow = Xionex.store.getPreferences();
          const prevHidden = Array.isArray(prefsNow.hiddenWidgets)
            ? prefsNow.hiddenWidgets.slice()
            : [];
          const isCurrentlyHidden = prevHidden.includes(id);
          const nextHidden = isCurrentlyHidden
            ? prevHidden.filter((x) => x !== id)
            : [...prevHidden, id];

          Xionex.store.updatePreferences({ hiddenWidgets: nextHidden });
          applyWidgetPreferences();
          renderList(`[data-toggle-widget="${id}"]`);

          if (!isCurrentlyHidden && Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: `${meta.title} hidden`,
              message: "You can re-enable it anytime in Customise.",
              variant: "neutral",
              duration: 5000,
              actionLabel: "Undo",
              onAction: () => {
                Xionex.store.updatePreferences({ hiddenWidgets: prevHidden });
                applyWidgetPreferences();
                if (isOpen) renderList();
              },
            });
          }
        });
      });

      if (focusSelector) {
        const target = listEl.querySelector(focusSelector);
        if (target && !target.disabled) target.focus();
      }
    };

    const handleKeydown = (event) => {
      if (!isOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
        return;
      }
      if (Xionex.ui && Xionex.ui.trapFocus) {
        Xionex.ui.trapFocus(backdrop, event);
      }
    };

    const open = () => {
      if (isOpen) return;
      document.querySelectorAll("[data-popover-menu]").forEach((m) => {
        m.hidden = true;
      });
      document.querySelectorAll("[data-popover-trigger]").forEach((t) => {
        t.setAttribute("aria-expanded", "false");
      });
      isOpen = true;
      lastFocused = document.activeElement;
      renderList();
      backdrop.hidden = false;
      document.body.classList.add("is-scroll-locked");
      requestAnimationFrame(() => {
        backdrop.classList.add("is-open");
        const closeBtn = backdrop.querySelector("[data-customise-close]");
        if (closeBtn) closeBtn.focus();
      });
      document.addEventListener("keydown", handleKeydown);
    };

    const close = (restoreFocus) => {
      if (!isOpen) return;
      isOpen = false;
      backdrop.classList.remove("is-open");
      document.body.classList.remove("is-scroll-locked");
      document.removeEventListener("keydown", handleKeydown);
      window.setTimeout(() => {
        if (!isOpen) backdrop.hidden = true;
      }, isMotionDisabled() ? 0 : 260);
      if (restoreFocus && lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    if (openBtn) openBtn.addEventListener("click", open);
    closeBtns.forEach((btn) => btn.addEventListener("click", () => close(true)));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close(true);
    });

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        const prev = Xionex.store.getPreferences();
        const prevOrder = getNormalizedWidgetOrder(prev);
        const prevHidden = Array.isArray(prev.hiddenWidgets) ? prev.hiddenWidgets.slice() : [];
        Xionex.store.updatePreferences({
          widgetOrder: DEFAULT_WIDGET_ORDER.slice(),
          hiddenWidgets: [],
        });
        applyWidgetPreferences();
        renderList();
        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Dashboard reset",
            message: "Default widget order and visibility restored.",
            variant: "accent",
            duration: 5000,
            actionLabel: "Undo",
            onAction: () => {
              Xionex.store.updatePreferences({
                widgetOrder: prevOrder,
                hiddenWidgets: prevHidden,
              });
              applyWidgetPreferences();
              if (isOpen) renderList();
            },
          });
        }
      });
    }

    return { open, close, isOpen: () => isOpen };
  }

  /* ------------------------------------------------------------------------
     7b. First-Visit 4-Step Coach-Mark Tour (Balance, Rates, Wallets, Palette)
     ------------------------------------------------------------------------ */
  function initFirstVisitTour() {
    const STEPS = [
      {
        selector: '[data-widget-slot="hero"]',
        title: "Total Balance & Portfolio",
        body: "See your combined balance across all 7 currencies in PKR, hide numbers with B, and inspect 24h, 7d, or 30d performance.",
      },
      {
        selector: '[data-widget-slot="rates-watch"]',
        title: "Live Mid-Market Rates",
        body: "Track 5 live PKR pairs with sparklines refreshed every 5 seconds. Select any pair to jump straight to Exchange prefilled.",
      },
      {
        selector: '[data-widget-slot="wallets"]',
        title: "Multi-Currency Wallets",
        body: "Hold up to 7 currencies with no hidden markup. Empty wallets stay neatly tucked away until you choose to reveal them.",
      },
      {
        selector: "[data-palette-open]",
        title: "Command Palette",
        body: "Press Ctrl+K or / from anywhere to jump to Send, Exchange, Customise dashboard, or toggle Evaluator Mode.",
      },
    ];

    let active = false;
    let stepIndex = 0;
    let backdropEl = null;
    let cardEl = null;
    let highlightedEl = null;
    let lastFocused = null;

    const clearHighlight = () => {
      if (highlightedEl) {
        highlightedEl.classList.remove("tour-highlight");
        highlightedEl = null;
      }
    };

    const positionCard = () => {
      if (!active || !cardEl) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cardRect = cardEl.getBoundingClientRect();
      const cw = cardRect.width || Math.min(340, vw - 32);
      const ch = cardRect.height || 180;
      const pad = 16;

      if (!highlightedEl) {
        cardEl.style.left = `${Math.max(pad, Math.round((vw - cw) / 2))}px`;
        cardEl.style.top = `${Math.max(pad, Math.round((vh - ch) / 2))}px`;
        return;
      }

      const r = highlightedEl.getBoundingClientRect();
      let top = r.bottom + 14;
      if (top + ch > vh - pad) {
        top = r.top - ch - 14;
      }
      top = Math.max(pad, Math.min(vh - ch - pad, Math.round(top)));

      let left = r.left;
      if (left + cw > vw - pad) {
        left = r.right - cw;
      }
      left = Math.max(pad, Math.min(vw - cw - pad, Math.round(left)));

      cardEl.style.top = `${top}px`;
      cardEl.style.left = `${left}px`;
    };

    const finish = (markSeen) => {
      if (!active) return;
      active = false;
      clearHighlight();
      if (backdropEl) backdropEl.remove();
      if (cardEl) cardEl.remove();
      backdropEl = null;
      cardEl = null;
      document.removeEventListener("keydown", handleKeydown, true);
      window.removeEventListener("resize", positionCard);
      window.removeEventListener("scroll", positionCard, true);

      if (markSeen && Xionex.store) {
        Xionex.store.updatePreferences({ tourSeen: true });
      }
      if (lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    const renderStep = () => {
      if (!active || !cardEl) return;
      const step = STEPS[stepIndex];
      clearHighlight();

      const target = document.querySelector(step.selector);
      if (target && !target.hidden) {
        highlightedEl = target;
        target.classList.add("tour-highlight");
        target.scrollIntoView({
          behavior: isMotionDisabled() ? "auto" : "smooth",
          block: "nearest",
        });
      }

      const isLast = stepIndex === STEPS.length - 1;
      cardEl.innerHTML = `
        <div class="tour-card__top">
          <span class="eyebrow" style="color:var(--color-champagne);">${stepIndex + 1} of ${STEPS.length}</span>
          <button type="button" class="btn btn--ghost btn--sm" style="min-height:24px; padding:0 6px; font-size:11px;" data-tour-skip>
            Skip
          </button>
        </div>
        <h3 class="tour-card__title">${step.title}</h3>
        <p class="tour-card__body">${step.body}</p>
        <div class="tour-card__foot">
          <button type="button" class="btn btn--ghost btn--sm" data-tour-back ${stepIndex === 0 ? "disabled" : ""}>
            Back
          </button>
          <div class="tour-card__btns">
            <button type="button" class="btn btn--primary btn--sm" data-tour-next>
              ${isLast ? "Done" : "Next"}
            </button>
          </div>
        </div>
      `;

      const skipBtn = cardEl.querySelector("[data-tour-skip]");
      const backBtn = cardEl.querySelector("[data-tour-back]");
      const nextBtn = cardEl.querySelector("[data-tour-next]");

      if (skipBtn) skipBtn.addEventListener("click", () => finish(true));
      if (backBtn) {
        backBtn.addEventListener("click", () => {
          if (stepIndex > 0) {
            stepIndex -= 1;
            renderStep();
          }
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener("click", () => {
          if (isLast) {
            finish(true);
          } else {
            stepIndex += 1;
            renderStep();
          }
        });
      }

      requestAnimationFrame(() => {
        positionCard();
        if (nextBtn) nextBtn.focus();
      });
    };

    const handleKeydown = (event) => {
      if (!active) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(true);
        return;
      }
      if (cardEl && Xionex.ui && Xionex.ui.trapFocus) {
        Xionex.ui.trapFocus(cardEl, event);
      }
    };

    const start = () => {
      if (active) return;
      active = true;
      stepIndex = 0;
      lastFocused = document.activeElement;

      backdropEl = document.createElement("div");
      backdropEl.className = "tour-backdrop";
      backdropEl.addEventListener("click", () => finish(true));

      cardEl = document.createElement("div");
      cardEl.className = "tour-card";
      cardEl.setAttribute("role", "dialog");
      cardEl.setAttribute("aria-modal", "true");
      cardEl.setAttribute("aria-label", "Dashboard quick tour");
      cardEl.setAttribute("data-heuristic", "H10");

      document.body.appendChild(backdropEl);
      document.body.appendChild(cardEl);
      document.addEventListener("keydown", handleKeydown, true);
      window.addEventListener("resize", positionCard);
      window.addEventListener("scroll", positionCard, true);

      renderStep();
    };

    document.querySelectorAll("[data-replay-tour]").forEach((btn) => {
      btn.addEventListener("click", () => {
        // Close avatar popover if open before launching tour
        document.querySelectorAll("[data-popover-menu]").forEach((m) => {
          m.hidden = true;
        });
        document.querySelectorAll("[data-popover-trigger]").forEach((t) => {
          t.setAttribute("aria-expanded", "false");
        });
        start();
      });
    });

    // Auto-start once on first visit after widgets finish their initial skeleton
    const prefs = Xionex.store ? Xionex.store.getPreferences() : { tourSeen: true };
    if (!prefs.tourSeen && document.querySelector("[data-widget-grid]")) {
      window.setTimeout(() => {
        const fresh = Xionex.store ? Xionex.store.getPreferences() : { tourSeen: true };
        if (!fresh.tourSeen && !document.body.classList.contains("is-scroll-locked")) {
          start();
        }
      }, isMotionDisabled() ? 180 : 960);
    }

    return { start, finish };
  }

  /* ------------------------------------------------------------------------
     8. Global Keyboard Shortcuts (Ctrl+K, "/", G+H/S/E, B, "?")
        Note: Ctrl+Shift+H Evaluator Mode is handled globally by js/ui.js
     ------------------------------------------------------------------------ */
  function initGlobalShortcuts(palette) {
    let gChordActive = false;
    let gChordTimer = null;

    const resetChord = () => {
      gChordActive = false;
      if (gChordTimer) {
        window.clearTimeout(gChordTimer);
        gChordTimer = null;
      }
    };

    document.addEventListener("keydown", (event) => {
      // Ctrl+K / Cmd+K: Command Palette (works even from inputs)
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey) {
        if (event.key === "k" || event.key === "K") {
          event.preventDefault();
          if (palette.isOpen()) palette.close(true);
          else palette.open();
          return;
        }
      }

      // All single-key / chord shortcuts disabled while typing in inputs
      if (isTypingContext(event.target) || palette.isOpen()) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const key = event.key.toLowerCase();

      if (gChordActive) {
        resetChord();
        if (key === "h") {
          event.preventDefault();
          navigateTo("./dashboard.html");
        } else if (key === "s") {
          event.preventDefault();
          navigateTo("./send.html");
        } else if (key === "r") {
          event.preventDefault();
          navigateTo("./receive.html");
        } else if (key === "e") {
          event.preventDefault();
          navigateTo("./exchange.html");
        } else if (key === "w") {
          event.preventDefault();
          navigateTo("./withdraw.html");
        }
        return;
      }

      if (event.key === "/") {
        const page = document.body.getAttribute("data-page");
        if (page === "support" || page === "exchange" || page === "withdraw") return;
        event.preventDefault();
        palette.open();
      } else if (key === "c" && !event.shiftKey) {
        const page = document.body.getAttribute("data-page");
        if (page === "dashboard" || page === "receive") {
          const xid = Xionex.store && Xionex.store.getXionexId ? Xionex.store.getXionexId() : "";
          if (xid) {
            event.preventDefault();
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(xid).catch(() => {});
            }
            if (Xionex.ui && Xionex.ui.toast) {
              Xionex.ui.toast.show({
                title: "Copied",
                message: `${xid} copied to clipboard.`,
                variant: "accent",
                duration: 2400,
              });
            }
          }
        }
      } else if (key === "g" && !event.shiftKey) {
        gChordActive = true;
        gChordTimer = window.setTimeout(resetChord, 900);
      } else if (key === "b" && !event.shiftKey) {
        event.preventDefault();
        toggleBalancePrivacy();
      } else if (event.key === "?") {
        event.preventDefault();
        if (Xionex.ui && Xionex.ui.modal) {
          Xionex.ui.modal.open("#shortcuts-modal");
        }
      }
    });
  }

  function initClosureBanner() {
    if (!Xionex.store) return;
    let bannerEl = null;
    let timer = null;

    const formatRemaining = (ms) => {
      const secs = Math.max(0, Math.ceil(ms / 1000));
      if (secs < 120) return `${secs}s`;
      const days = Math.floor(secs / 86400);
      const hrs = Math.floor((secs % 86400) / 3600);
      return `${days}d ${hrs}h`;
    };

    const syncBanner = () => {
      const prof = Xionex.store.getProfile && Xionex.store.getProfile();
      const closure = prof && prof.closure;
      const main = document.querySelector(".app-main");
      if (!main) return;

      if (prof && prof.preferences && typeof prof.preferences.pauseAnimations === "boolean") {
        document.documentElement.classList.toggle("is-motion-paused", prof.preferences.pauseAnimations);
      }

      if (!closure || !closure.effectiveAt) {
        if (bannerEl) {
          bannerEl.remove();
          bannerEl = null;
        }
        if (timer) {
          window.clearInterval(timer);
          timer = null;
        }
        return;
      }

      const targetMs = new Date(closure.effectiveAt).getTime();
      const leftMs = targetMs - Date.now();
      if (leftMs <= 0) {
        if (timer) window.clearInterval(timer);
        Xionex.store.completeClosureNow();
        window.location.replace("./index.html");
        return;
      }

      if (!bannerEl) {
        bannerEl = document.createElement("div");
        bannerEl.className = "alert-banner";
        bannerEl.setAttribute("role", "status");
        bannerEl.setAttribute("aria-live", "polite");
        bannerEl.setAttribute("data-closure-banner", "");
        bannerEl.setAttribute("data-heuristic", "H1");
        bannerEl.style.marginBottom = "14px";
        const contentWrap = main.querySelector(".app-content") || main;
        contentWrap.prepend(bannerEl);
      }

      const dateLabel = Xionex.store.formatDate(closure.effectiveAt).split(",")[0];
      bannerEl.innerHTML = `
        <div class="alert-banner__body">
          <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 2 20h20L12 3Z"></path>
            <path d="M12 9v4"></path>
            <path d="M12 17h.01"></path>
          </svg>
          <span class="num">
            Your account closes on <strong>${dateLabel}</strong> (<span data-closure-left>${formatRemaining(leftMs)}</span> remaining).
          </span>
        </div>
        <button type="button" class="btn btn--secondary btn--sm" data-cancel-closure data-heuristic="H3">Cancel closure</button>
      `;

      const cancelBtn = bannerEl.querySelector("[data-cancel-closure]");
      if (cancelBtn) {
        cancelBtn.onclick = () => {
          Xionex.store.cancelClosure();
          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: "Account closure cancelled",
              message: "Your account and data are restored.",
              variant: "accent",
              duration: 3600,
            });
          }
          syncBanner();
        };
      }

      if (!timer) {
        timer = window.setInterval(() => {
          const pNow = Xionex.store.getProfile && Xionex.store.getProfile();
          const cNow = pNow && pNow.closure;
          if (!cNow) return syncBanner();
          const rem = new Date(cNow.effectiveAt).getTime() - Date.now();
          if (rem <= 0) return syncBanner();
          const span = bannerEl && bannerEl.querySelector("[data-closure-left]");
          if (span) span.textContent = formatRemaining(rem);
        }, 1000);
      }
    };

    syncBanner();
    Xionex.store.subscribe(() => syncBanner());
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", () => {
    // Sync saved Pause Animations preference
    try {
      if (localStorage.getItem("xionex_pause_animations") === "1") {
        document.documentElement.classList.add("is-motion-paused");
      }
    } catch {
      // Ignore
    }

    const session = enforceSessionGuard();
    if (!session) return;

    if (Xionex.rates) Xionex.rates.init();
    if (Xionex.ui) Xionex.ui.init();

    const toggleEvaluator = () => {
      if (Xionex.ui && Xionex.ui.evaluator) {
        Xionex.ui.evaluator.toggle();
      }
    };

    const expiry = initInactivityGuard();
    if ("scrollRestoration" in history) {
      try { history.scrollRestoration = "manual"; } catch {}
    }
    const resetOuterScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    resetOuterScroll();
    window.addEventListener("pageshow", resetOuterScroll);
    const customise = initCustomiseDrawer();
    const tour = initFirstVisitTour();
    const palette = initCommandPalette({
      toggleEvaluator,
      openCustomise: customise.open,
      startTour: tour.start,
    });

    initSidebar();
    initLiveRatesPill();
    initPopovers();
    initGlobalShortcuts(palette);
    initClosureBanner();
    initFailureSimulatorShortcut();
    renderShellData();
    initSkeletonReveal();
    mountDashboardWidgets();

    // Subscribe to reactive store changes
    Xionex.store.subscribe(() => {
      renderShellData();
      applyWidgetPreferences();
    });

    // Bind sign-out triggers & confirmation button
    document.querySelectorAll("[data-sign-out-trigger]").forEach((btn) => {
      btn.addEventListener("click", requestSignOut);
    });
    const confirmSignOutBtn = document.querySelector("[data-confirm-signout]");
    if (confirmSignOutBtn) {
      confirmSignOutBtn.addEventListener("click", () => {
        if (Xionex.ui && Xionex.ui.modal) Xionex.ui.modal.close();
        performSignOut("You have been signed out.");
      });
    }

    // Bind quick balance toggle & Add money button
    const toggleBalBtn = document.querySelector("[data-toggle-balance]");
    if (toggleBalBtn) toggleBalBtn.addEventListener("click", toggleBalancePrivacy);

    const addMoneyBtn = document.querySelector("[data-quick-add-money]");
    if (addMoneyBtn) addMoneyBtn.addEventListener("click", handleQuickAddMoney);

    Xionex.app = {
      navigateTo,
      setLeaveGuard,
      requestSignOut,
      triggerExpiryWarning: expiry.triggerWarning,
      openPalette: palette.open,
      openCustomise: customise.open,
      startTour: tour.start,
      toggleEvaluator,
    };
  });
})(window);
