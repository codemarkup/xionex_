/* ==========================================================================
   Xionex Dashboard Widget: Recent Activity Table & Detail Drawer
   (/js/widgets/activity.js)
   - Search field + Type chips (All, Deposit, Send, Exchange, Fee)
     + Status chips (Completed, Pending, Failed) + Clear filters button
   - Filter state persisted in store.js (H6)
   - Rows grouped by date ("Today", "Yesterday", then "3 Dec 2026")
   - Semantic <table> with keyboard-focusable rows (Enter/Space/Click -> Drawer)
   - Newest first + "Load more" pagination + "View all" toggle
   - Real empty state & filtered empty state
   - Right-side Detail Drawer (250ms slide, focus trap, Esc/Close, copy ref toast,
     status explanation, Repeat transfer, Report a problem, Failed reason + Try again)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  const TYPE_OPTIONS = ["All", "Deposit", "Received", "Send", "Exchange", "Withdrawal", "Fee"];
  // BACKEND HOOK
  const STATUS_OPTIONS = ["Completed", "Pending", "Failed", "Cancelled"];
  const PAGE_SIZE = 4;

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  const groupDateFormatter = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");
  }

  function getDateGroupLabel(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Earlier";

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diffDays = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));

    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Yesterday";
    return groupDateFormatter.format(d);
  }

  function getTypeIcon(type) {
    switch (type) {
      case "Deposit":
      case "Received":
        return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7 7 17"></path><path d="M15 17H7V9"></path></svg>';
      case "Send":
        return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7"></path><path d="M9 7h8v8"></path></svg>';
      case "Exchange":
        return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 16V4m0 0-3 3m3-3 3 3"></path><path d="M17 8v12m0 0 3-3m-3 3-3-3"></path></svg>';
      case "Withdrawal":
        return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5"></path><path d="m5 12 7-7 7 7"></path><path d="M4 21h16"></path></svg>';
      case "Fee":
      default:
        return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2Z"></path><path d="M8 9h8"></path><path d="M8 13h5"></path></svg>';
    }
  }

  function getStatusChipHtml(status) {
    const clean = String(status || "Completed");
    if (clean === "Completed") {
      return `
        <span class="chip chip--sm chip--completed">
          <svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"></path></svg>
          <span>Completed</span>
        </span>
      `;
    }
    if (clean === "Pending") {
      return `
        <span class="chip chip--sm chip--pending">
          <svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>
          <span>Pending</span>
        </span>
      `;
    }
    // BACKEND HOOK
    if (clean === "Cancelled") {
      return `
        <span class="chip chip--sm">
          <svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg>
          <span>Cancelled</span>
        </span>
      `;
    }
    return `
      <span class="chip chip--sm chip--failed">
        <svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 8v4"></path><path d="M12 16h.01"></path></svg>
        <span>Failed</span>
      </span>
    `;
  }

  function getStatusExplanation(tx) {
    if (tx.status === "Completed") {
      return "Settled and reflected in your wallet balance at the locked mid-market rate.";
    }
    if (tx.status === "Pending") {
      // BACKEND HOOK
    if (tx.status === "Cancelled") {
      return "Cancelled within the 30-second window. The full amount and fee were refunded to your wallet.";
    }
    return tx.type === "Withdrawal"
        ? "On its way to your payout account. You can cancel within 30 seconds of submitting."
        : "Clearing on the payout rail. Most transfers finish within minutes.";
    }
    // BACKEND HOOK
    if (tx.status === "Cancelled") {
      return "Cancelled within the 30-second window. The full amount and fee were refunded to your wallet.";
    }
    return tx.type === "Withdrawal"
      ? "This withdrawal could not be completed and your money is back in your wallet."
      : "This transfer could not be completed and no funds were deducted from your wallet.";
  }

  function formatTxAmount(tx, hideBalance) {
    if (hideBalance) return "••••••";
    const num = Number(tx.amount) || 0;
    const isPositive = num >= 0;
    const absFormatted = Xionex.currencies
      ? Xionex.currencies.format(Math.abs(num), tx.currency)
      : Math.abs(num).toFixed(2);
    const sign = isPositive ? "+" : "-";
    return `${sign}${tx.currency} ${absFormatted}`;
  }

  function estimateTxFee(tx) {
    if (tx.type === "Deposit" || tx.type === "Received" || tx.type === "Fee") {
      return `${tx.currency} 0.00`;
    }
    const fee =
      typeof tx.fee === "number" && Number.isFinite(tx.fee)
        ? tx.fee
        : Math.max(0.5, Number((Math.abs(Number(tx.amount) || 0) * 0.0025).toFixed(2)));
    const formatted = Xionex.currencies
      ? Xionex.currencies.format(fee, tx.currency)
      : fee.toFixed(2);
    return tx.type === "Exchange" ? `${tx.currency} ${formatted} (0.25%)` : `${tx.currency} ${formatted}`;
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    } catch {
      // Ignore copy failure
    }
  }

  /* ------------------------------------------------------------------------
     Transaction Detail Drawer Controller (#tx-detail-drawer)
     ------------------------------------------------------------------------ */
  function createDetailDrawer() {
    const backdrop = document.getElementById("tx-detail-drawer");
    if (!backdrop) return { open: () => {}, close: () => {} };

    const titleEl = backdrop.querySelector("[data-tx-drawer-title]");
    const bodyEl = backdrop.querySelector("[data-tx-drawer-body]");
    const footerEl = backdrop.querySelector("[data-tx-drawer-footer]");
    const closeBtns = backdrop.querySelectorAll("[data-drawer-close]");

    let isOpen = false;
    let lastFocused = null;
    let renderTimer = null;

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

    const close = (restoreFocus) => {
      if (!isOpen) return;
      isOpen = false;
      if (renderTimer) {
        window.clearTimeout(renderTimer);
        renderTimer = null;
      }
      backdrop.classList.remove("is-open");
      document.body.classList.remove("is-scroll-locked");
      document.removeEventListener("keydown", handleKeydown);
      window.setTimeout(() => {
        if (!isOpen) backdrop.hidden = true;
      }, isMotionOff() ? 0 : 260);
      if (restoreFocus && lastFocused && typeof lastFocused.focus === "function") {
        lastFocused.focus();
      }
      lastFocused = null;
    };

    const navigateWithPrefill = (storageKey, payload, route) => {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage errors
      }
      close(false);
      if (Xionex.app && Xionex.app.navigateTo) {
        Xionex.app.navigateTo(route);
      } else {
        window.location.href = route;
      }
    };

    const renderTx = (tx) => {
      const prefs = Xionex.store ? Xionex.store.getPreferences() : {};
      const hideBalance = Boolean(prefs.hideBalance);
      const wallet = Xionex.store ? Xionex.store.getWallet(tx.currency) : null;
      const walletLabel = wallet
        ? `${tx.currency} Wallet · ${wallet.walletNumber}`
        : `${tx.currency} Wallet`;
      const isPositive = (Number(tx.amount) || 0) >= 0;
      const amountStr = formatTxAmount(tx, hideBalance);
      const feeStr = hideBalance ? "••••••" : estimateTxFee(tx);
      const dateStr = Xionex.store ? Xionex.store.formatDate(tx.createdAt) : tx.createdAt;

      if (titleEl) {
        titleEl.textContent = tx.counterparty || tx.type;
      }

      const failedBlock =
        tx.status === "Failed"
          ? `
            <div class="alert-banner alert-banner--error" role="alert" data-heuristic="H9">
              <div class="alert-banner__body">
                <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"></circle>
                  <path d="M12 8v4"></path>
                  <path d="M12 16h.01"></path>
                </svg>
                <div>
                  <strong style="display:block; margin-bottom:2px;">Why this failed</strong>
                  <span>${escapeHtml(tx.note || "Recipient account check failed. Verify details and try again.")}</span>
                </div>
              </div>
            </div>
          `
          : "";

      if (bodyEl) {
        bodyEl.innerHTML = `
          <div class="detail-hero">
            <span class="eyebrow">${escapeHtml(tx.type)}</span>
            <div class="detail-hero__amount ${isPositive ? "activity-amount--pos" : "activity-amount--neg"}">
              ${escapeHtml(amountStr)}
            </div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${getStatusChipHtml(tx.status)}
              <span class="text-muted" style="font-size:11px;">${escapeHtml(tx.note || "Standard rail")}</span>
            </div>
            <p class="text-muted" style="font-size: var(--text-xs); line-height: 1.5; margin-top: 2px;">
              ${escapeHtml(getStatusExplanation(tx))}
            </p>
          </div>

          ${failedBlock}

          <div class="detail-ledger" aria-label="Transaction details">
            <div class="detail-ledger__row">
              <span class="text-muted">Reference</span>
              <span class="detail-ref-wrap">
                <span class="code" style="color:var(--color-text);">${escapeHtml(tx.ref)}</span>
                <button
                  type="button"
                  class="btn btn--ghost btn--sm"
                  style="min-height:24px; padding:0 8px; font-size:0.75rem;"
                  data-copy-ref="${escapeHtml(tx.ref)}"
                  data-heuristic="H7"
                >
                  Copy
                </button>
              </span>
            </div>
            <div class="detail-ledger__row">
              <span class="text-muted">Date</span>
              <span class="num" style="color:var(--color-text);">${escapeHtml(dateStr)}</span>
            </div>
            <div class="detail-ledger__row">
              <span class="text-muted">Wallet</span>
              <span class="code" style="color:var(--color-text);">${escapeHtml(walletLabel)}</span>
            </div>
            <div class="detail-ledger__row">
              <span class="text-muted">Amount</span>
              <span class="num" style="font-weight:600; color:var(--color-text);">${escapeHtml(amountStr)}</span>
            </div>
            ${
              tx.receiveAmount > 0 && tx.targetCurrency
                ? `
                  <div class="detail-ledger__row">
                    <span class="text-muted">Received</span>
                    <span class="num" style="font-weight:600; color:var(--color-accent);">+${escapeHtml(tx.targetCurrency)} ${escapeHtml(Xionex.currencies ? Xionex.currencies.format(tx.receiveAmount, tx.targetCurrency) : Number(tx.receiveAmount).toFixed(2))}</span>
                  </div>
                `
                : ""
            }
            ${
              tx.rate && tx.targetCurrency && tx.targetCurrency !== tx.currency
                ? `
                  <div class="detail-ledger__row">
                    <span class="text-muted">Rate</span>
                    <span class="num" style="color:var(--color-text);">1 ${escapeHtml(tx.currency)} = ${Xionex.rates ? Xionex.rates.formatRate(tx.rate) : Number(tx.rate)} ${escapeHtml(tx.targetCurrency)}</span>
                  </div>
                `
                : ""
            }
            <div class="detail-ledger__row">
              <span class="text-muted">Fee</span>
              <span class="num" style="color:var(--color-text);">${escapeHtml(feeStr)}</span>
            </div>
            <div class="detail-ledger__row">
              <span class="text-muted">Status</span>
              <span>${getStatusChipHtml(tx.status)}</span>
            </div>
          </div>
        `;

        const copyBtn = bodyEl.querySelector("[data-copy-ref]");
        if (copyBtn) {
          copyBtn.addEventListener("click", () => {
            copyText(tx.ref).then(() => {
              if (Xionex.ui && Xionex.ui.toast) {
                Xionex.ui.toast.show({
                  title: "Reference copied",
                  message: `${tx.ref} copied to clipboard.`,
                  variant: "accent",
                  duration: 2400,
                });
              }
            });
          });
        }
      }

      if (footerEl) {
        const tryAgainHtml =
          tx.status === "Failed"
            ? `<button type="button" class="btn btn--primary btn--sm" data-tx-try-again data-heuristic="H9">Try again</button>`
            : "";

        footerEl.innerHTML = `
          <button type="button" class="btn btn--ghost btn--sm" data-tx-report data-heuristic="H10">
            Report a problem
          </button>
          <button type="button" class="btn btn--secondary btn--sm" data-tx-repeat data-heuristic="H6">
            Repeat transfer
          </button>
          ${tryAgainHtml}
        `;

        const reportBtn = footerEl.querySelector("[data-tx-report]");
        if (reportBtn) {
          reportBtn.addEventListener("click", () => {
            navigateWithPrefill(
              "xionex:support_prefill",
              {
                ref: tx.ref,
                type: tx.type,
                amount: tx.amount,
                currency: tx.currency,
                status: tx.status,
                note: tx.note,
              },
              "./support.html"
            );
          });
        }

        const repeatHandler = () => {
          navigateWithPrefill(
            "xionex:send_prefill",
            {
              recipient: tx.counterparty,
              amount: Math.abs(Number(tx.amount) || 0),
              currency: tx.currency,
              note: tx.note,
              fromRef: tx.ref,
            },
            "./send.html"
          );
        };

        const repeatBtn = footerEl.querySelector("[data-tx-repeat]");
        if (repeatBtn) repeatBtn.addEventListener("click", repeatHandler);

        const tryAgainBtn = footerEl.querySelector("[data-tx-try-again]");
        if (tryAgainBtn) tryAgainBtn.addEventListener("click", repeatHandler);
      }
    };

    const open = (tx, triggerEl) => {
      if (!tx) return;
      lastFocused = triggerEl || document.activeElement;
      isOpen = true;

      if (titleEl) titleEl.textContent = tx.ref;
      if (footerEl) footerEl.innerHTML = "";
      if (bodyEl && !isMotionOff()) {
        bodyEl.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:12px;" aria-busy="true" aria-label="Loading receipt" data-heuristic="H1">
            <span class="skeleton" style="width:100%; height:96px;"></span>
            <span class="skeleton" style="width:100%; height:180px;"></span>
          </div>
        `;
      }

      backdrop.hidden = false;
      document.body.classList.add("is-scroll-locked");
      requestAnimationFrame(() => {
        backdrop.classList.add("is-open");
        const focusTarget = backdrop.querySelector("[data-drawer-close]");
        if (focusTarget) focusTarget.focus();
      });
      document.addEventListener("keydown", handleKeydown);

      if (renderTimer) window.clearTimeout(renderTimer);
      renderTimer = window.setTimeout(() => {
        if (isOpen) renderTx(tx);
      }, isMotionOff() ? 0 : 180);
    };

    closeBtns.forEach((btn) => btn.addEventListener("click", () => close(true)));
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) close(true);
    });

    return { open, close, isOpen: () => isOpen };
  }

  /* ------------------------------------------------------------------------
     Activity Widget Mount
     ------------------------------------------------------------------------ */
  function mount(slotEl) {
    if (!slotEl || !Xionex.store) return;

    const drawer = createDetailDrawer();
    let loaded = false;
    let failed = false;
    let visibleCount = PAGE_SIZE;
    let viewAllExpanded = false;
    let shellMounted = false;

    const getFilters = () => {
      const prefs = Xionex.store.getPreferences();
      const saved = prefs.activityFilters || {};
      return {
        q: String(saved.q || ""),
        type: TYPE_OPTIONS.includes(saved.type) ? saved.type : "All",
        status:
          saved.status === "All" || STATUS_OPTIONS.includes(saved.status)
            ? saved.status
            : "All",
      };
    };

    const setFilters = (patch) => {
      const current = getFilters();
      const next = { ...current, ...patch };
      visibleCount = viewAllExpanded ? Infinity : PAGE_SIZE;
      Xionex.store.updatePreferences({ activityFilters: next });
    };

    const isFilterActive = (f) =>
      Boolean(f.q.trim() || f.type !== "All" || f.status !== "All");

    const renderSkeleton = () => {
      shellMounted = false;
      slotEl.innerHTML = `
        <div class="widget-skeleton" aria-busy="true" aria-label="Loading recent activity" data-heuristic="H1">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="skeleton" style="width: 140px; height: 14px;"></span>
            <span class="skeleton" style="width: 64px; height: 22px;"></span>
          </div>
          <span class="skeleton" style="width: 100%; height: 36px;"></span>
          <div style="display:flex; gap:8px;">
            <span class="skeleton" style="width: 54px; height: 26px;"></span>
            <span class="skeleton" style="width: 72px; height: 26px;"></span>
            <span class="skeleton" style="width: 60px; height: 26px;"></span>
          </div>
          <span class="skeleton" style="width: 100%; height: 48px;"></span>
          <span class="skeleton" style="width: 100%; height: 48px;"></span>
          <span class="skeleton" style="width: 100%; height: 48px;"></span>
        </div>
      `;
    };

    const renderError = () => {
      shellMounted = false;
      slotEl.innerHTML = `
        <section class="widget-panel" aria-label="Recent activity error">
          <div class="widget-panel__head">
            <span class="eyebrow">Recent activity</span>
          </div>
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load activity.</span>
            </div>
            <p class="widget-error__copy">Your ledger is safe. Retry to reload your latest transactions.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-activity-retry>Retry</button>
          </div>
        </section>
      `;
      const btn = slotEl.querySelector("[data-activity-retry]");
      if (btn) {
        btn.addEventListener("click", () => {
          failed = false;
          renderSkeleton();
          window.setTimeout(() => {
            loaded = true;
            renderContent();
          }, isMotionOff() ? 0 : 420);
        });
      }
    };

    const ensureShell = () => {
      if (shellMounted) return;
      shellMounted = true;
      const f = getFilters();

      slotEl.innerHTML = `
        <section class="widget-panel" aria-labelledby="activity-title" data-heuristic="H4">
          <div class="widget-panel__head">
            <h2 id="activity-title" class="eyebrow">Recent activity</h2>
            <div style="display:inline-flex; align-items:center; gap:12px;">
              <span class="widget-panel__caption" data-activity-count aria-live="polite"></span>
              <button type="button" class="btn-quiet" data-activity-view-all>
                View all
              </button>
            </div>
          </div>

          <div class="activity-controls">
            <div class="activity-search-row">
              <div class="activity-search-wrap">
                <svg class="icon icon--sm activity-search-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="11" cy="11" r="7"></circle>
                  <path d="m20 20-3.5-3.5"></path>
                </svg>
                <input
                  type="search"
                  class="input activity-search-input"
                  placeholder="Search reference, recipient, currency…"
                  aria-label="Search recent activity"
                  value="${escapeHtml(f.q)}"
                  data-activity-search
                  data-heuristic="H6"
                >
              </div>
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                style="min-height:36px;"
                data-activity-clear
                data-heuristic="H5"
                hidden
              >
                Clear filters
              </button>
            </div>

            <div class="activity-filter-rows" data-heuristic="H6">
              <div class="activity-chips" role="group" aria-label="Filter by transaction type" data-activity-type-chips></div>
              <div class="activity-chips" role="group" aria-label="Filter by status" data-activity-status-chips></div>
            </div>
          </div>

          <div data-activity-body></div>
        </section>
      `;

      const searchInput = slotEl.querySelector("[data-activity-search]");
      if (searchInput) {
        searchInput.addEventListener("input", () => {
          setFilters({ q: searchInput.value });
        });
      }

      const clearBtn = slotEl.querySelector("[data-activity-clear]");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          if (searchInput) searchInput.value = "";
          setFilters({ q: "", type: "All", status: "All" });
        });
      }

      const viewAllBtn = slotEl.querySelector("[data-activity-view-all]");
      if (viewAllBtn) {
        viewAllBtn.addEventListener("click", () => {
          viewAllExpanded = !viewAllExpanded;
          visibleCount = viewAllExpanded ? Infinity : PAGE_SIZE;
          renderDynamic();
        });
      }
    };

    const renderDynamic = () => {
      if (!shellMounted) return;

      const f = getFilters();
      const prefs = Xionex.store.getPreferences();
      const hideBalance = Boolean(prefs.hideBalance);
      const allTx = Xionex.store
        .getTransactions()
        .slice()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      const filteredTx = Xionex.store
        .getTransactions(f)
        .slice()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      const searchInput = slotEl.querySelector("[data-activity-search]");
      if (searchInput && document.activeElement !== searchInput && searchInput.value !== f.q) {
        searchInput.value = f.q;
      }

      const clearBtn = slotEl.querySelector("[data-activity-clear]");
      const activeFilters = isFilterActive(f);
      if (clearBtn) clearBtn.hidden = !activeFilters;

      const countEl = slotEl.querySelector("[data-activity-count]");
      if (countEl) {
        countEl.textContent = activeFilters
          ? `${filteredTx.length} of ${allTx.length}`
          : `${allTx.length} total`;
      }

      const viewAllBtn = slotEl.querySelector("[data-activity-view-all]");
      if (viewAllBtn) {
        viewAllBtn.textContent = viewAllExpanded ? "Show less" : "View all";
        viewAllBtn.hidden = filteredTx.length <= PAGE_SIZE;
      }

      const typeWrap = slotEl.querySelector("[data-activity-type-chips]");
      if (typeWrap) {
        typeWrap.innerHTML =
          '<span class="activity-chips__label">Type</span>' +
          TYPE_OPTIONS.map(
            (t) => `
              <button
                type="button"
                class="chip chip--sm"
                aria-pressed="${f.type === t}"
                data-filter-type="${t}"
              >${t}</button>
            `
          ).join("");
        typeWrap.querySelectorAll("[data-filter-type]").forEach((btn) => {
          btn.addEventListener("click", () => {
            setFilters({ type: btn.getAttribute("data-filter-type") });
          });
        });
      }

      const statusWrap = slotEl.querySelector("[data-activity-status-chips]");
      if (statusWrap) {
        statusWrap.innerHTML =
          '<span class="activity-chips__label">Status</span>' +
          STATUS_OPTIONS.map(
            (s) => `
              <button
                type="button"
                class="chip chip--sm"
                aria-pressed="${f.status === s}"
                data-filter-status="${s}"
              >${s}</button>
            `
          ).join("");
        statusWrap.querySelectorAll("[data-filter-status]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const clicked = btn.getAttribute("data-filter-status");
            setFilters({ status: f.status === clicked ? "All" : clicked });
          });
        });
      }

      const bodyWrap = slotEl.querySelector("[data-activity-body]");
      if (!bodyWrap) return;

      // 1. Real Empty State
      if (allTx.length === 0) {
        bodyWrap.innerHTML = `
          <div class="activity-empty">
            <p>No activity yet. Add money to get started.</p>
            <button type="button" class="btn btn--primary btn--sm" data-empty-add-money>
              Add money
            </button>
          </div>
        `;
        const addBtn = bodyWrap.querySelector("[data-empty-add-money]");
        if (addBtn) {
          addBtn.addEventListener("click", () => {
            if (Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
              Xionex.widgets.hero.openAddMoney("PKR");
            }
          });
        }
        return;
      }

      // 2. Filtered Empty State
      if (filteredTx.length === 0) {
        bodyWrap.innerHTML = `
          <div class="activity-empty" role="status" data-heuristic="H9">
            <p>No transactions match these filters.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-empty-clear-filters>
              Clear filters
            </button>
          </div>
        `;
        const clr = bodyWrap.querySelector("[data-empty-clear-filters]");
        if (clr) {
          clr.addEventListener("click", () => {
            if (searchInput) searchInput.value = "";
            setFilters({ q: "", type: "All", status: "All" });
          });
        }
        return;
      }

      // 3. Paginated Rows Grouped by Date
      const shown = filteredTx.slice(0, visibleCount);
      const remaining = filteredTx.length - shown.length;

      const groups = [];
      shown.forEach((tx) => {
        const label = getDateGroupLabel(tx.createdAt);
        let group = groups.find((g) => g.label === label);
        if (!group) {
          group = { label, items: [] };
          groups.push(group);
        }
        group.items.push(tx);
      });

      const tbodyHtml = groups
        .map(
          (group) => `
            <tr class="activity-table__group-row">
              <th colspan="4" scope="colgroup">${escapeHtml(group.label)}</th>
            </tr>
            ${group.items
              .map((tx) => {
                const isPos = (Number(tx.amount) || 0) >= 0;
                const amtStr = formatTxAmount(tx, hideBalance);
                return `
                  <tr
                    class="activity-row"
                    tabindex="0"
                    data-tx-ref="${escapeHtml(tx.ref)}"
                    aria-label="${escapeHtml(tx.counterparty || tx.type)}, ${escapeHtml(tx.ref)}, ${escapeHtml(amtStr)}, ${escapeHtml(tx.status)}. Press Enter for details."
                  >
                    <td>
                      <div class="activity-cell__main">
                        <span class="activity-type-icon${tx.type === "Deposit" || tx.type === "Received" ? " activity-type-icon--deposit" : ""}">
                          ${getTypeIcon(tx.type)}
                        </span>
                        <div class="activity-cell__title">
                          <span class="activity-cell__name">${escapeHtml(tx.counterparty || tx.type)}</span>
                          <span class="activity-cell__sub">${escapeHtml(tx.type)}${tx.note ? ` · ${escapeHtml(tx.note)}` : ""}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="code text-muted" style="font-size:0.75rem;" data-heuristic="H2">${escapeHtml(tx.ref)}</span>
                    </td>
                    <td>${getStatusChipHtml(tx.status)}</td>
                    <td class="activity-amount ${isPos ? "activity-amount--pos" : "activity-amount--neg"}">
                      ${escapeHtml(amtStr)}
                    </td>
                  </tr>
                `;
              })
              .join("")}
          `
        )
        .join("");

      bodyWrap.innerHTML = `
        <div class="activity-table-wrap">
          <table class="activity-table" aria-label="Recent transactions">
            <thead>
              <tr>
                <th scope="col">Activity</th>
                <th scope="col">Reference</th>
                <th scope="col">Status</th>
                <th scope="col" style="text-align:right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${tbodyHtml}
            </tbody>
          </table>
        </div>
        ${
          remaining > 0
            ? `
              <div class="activity-load-more">
                <button type="button" class="btn btn--secondary btn--sm" data-activity-load-more>
                  Load more (${remaining} remaining)
                </button>
              </div>
            `
            : ""
        }
      `;

      bodyWrap.querySelectorAll(".activity-row").forEach((row) => {
        const ref = row.getAttribute("data-tx-ref");
        const openRow = () => {
          const found = allTx.find((t) => t.ref === ref);
          if (found) drawer.open(found, row);
        };
        row.addEventListener("click", openRow);
        row.addEventListener("keydown", (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openRow();
          }
        });
      });

      const loadMoreBtn = bodyWrap.querySelector("[data-activity-load-more]");
      if (loadMoreBtn) {
        loadMoreBtn.addEventListener("click", () => {
          visibleCount += PAGE_SIZE;
          renderDynamic();
        });
      }
    };

    const renderContent = () => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;
      ensureShell();
      renderDynamic();
    };

    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent();
    }, isMotionOff() ? 0 : 680);

    Xionex.store.subscribe(() => {
      if (loaded && !failed) renderContent();
    });

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "activity") {
        failed = true;
        renderError();
      }
    });
  }

  // BACKEND HOOK: open transaction drawer by reference (from notification click or ?tx=)
  function openByRef(ref) {
    if (!ref || !Xionex.store) return false;
    const tx = Xionex.store.getTransactions().find((t) => t.ref === ref);
    if (!tx) return false;
    openTxDrawer(tx);
    return true;
  }

  Xionex.widgets.activity = { mount, openByRef };
})(window);
