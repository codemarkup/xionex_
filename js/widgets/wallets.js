/* ==========================================================================
   Xionex Dashboard Widget: Wallets Strip (/js/widgets/wallets.js)
   - Full-width horizontal cards for funded wallets (scroll-snap, arrow-key nav)
   - Zero-balance wallets collapse into "N empty wallets · Show" (persisted + Undo toast)
   - Hover/focus-within reveals Add money & Send quick actions (Send disabled if 0)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function getLastTxHint(currency, allTx) {
    const match = allTx.find(
      (tx) => tx.currency === currency || tx.targetCurrency === currency
    );
    if (!match) return "No activity yet";
    const dateStr = Xionex.store ? Xionex.store.formatDate(match.createdAt) : "";
    return `${match.type} · ${dateStr}`;
  }

  function mount(slotEl) {
    if (!slotEl || !Xionex.store) return;

    let loaded = false;
    let failed = false;

    const renderSkeleton = () => {
      slotEl.innerHTML = `
        <div class="widget-skeleton" style="min-height: 150px;" aria-busy="true" aria-label="Loading wallets" data-heuristic="H1">
          <span class="skeleton" style="width: 140px; height: 14px;"></span>
          <div style="display:flex; gap:14px;">
            <span class="skeleton" style="width: 240px; height: 108px;"></span>
            <span class="skeleton" style="width: 240px; height: 108px;"></span>
          </div>
        </div>
      `;
    };

    const renderError = () => {
      slotEl.innerHTML = `
        <section class="widget-panel" aria-label="Wallets error">
          <div class="widget-panel__head">
            <span class="eyebrow">Wallets</span>
          </div>
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load wallets.</span>
            </div>
            <p class="widget-error__copy">Retry to sync your multi-currency balances.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-wallets-retry>Retry</button>
          </div>
        </section>
      `;
      const btn = slotEl.querySelector("[data-wallets-retry]");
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

    const buildWalletCard = (wallet, allTx, hideBalance) => {
      const meta = Xionex.currencies ? Xionex.currencies.get(wallet.currency) : null;
      const flag = meta ? meta.flag : "";
      const isEmpty = Number(wallet.balance) <= 0;
      const formattedNumber = Xionex.currencies
        ? Xionex.currencies.format(wallet.balance, wallet.currency)
        : Number(wallet.balance).toFixed(2);
      const amountLabel = hideBalance ? "hidden" : `${wallet.currency} ${formattedNumber}`;
      const hint = getLastTxHint(wallet.currency, allTx);

      return `
        <article
          class="wallet-card${isEmpty ? " wallet-card--empty" : ""}"
          role="listitem"
          tabindex="0"
          data-wallet-card="${wallet.currency}"
          aria-label="${wallet.currency} wallet ${wallet.walletNumber}, balance ${amountLabel}"
          data-heuristic="H6"
        >
          <div class="wallet-card__top">
            <span class="wallet-card__id">
              ${flag}
              <span class="wallet-card__code">${wallet.currency}</span>
            </span>
            <span class="wallet-card__mask" data-heuristic="H2">${wallet.walletNumber}</span>
          </div>

          <div>
            <p class="wallet-card__balance-wrap">
              <span class="wallet-card__currency">${wallet.currency}</span>
              <span class="wallet-card__balance">${hideBalance ? "••••••" : formattedNumber}</span>
            </p>
            <p class="wallet-card__hint" data-heuristic="H2">${hint}</p>
          </div>

          <div class="wallet-card__actions" data-heuristic="H7">
            <button
              type="button"
              class="btn btn--secondary btn--sm"
              data-wallet-add="${wallet.currency}"
            >
              Add money
            </button>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              data-wallet-send="${wallet.currency}"
              ${isEmpty ? 'disabled data-tooltip="Add money to this wallet before sending." data-heuristic="H5"' : ""}
            >
              Send
            </button>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              data-wallet-withdraw="${wallet.currency}"
              ${isEmpty ? 'disabled data-tooltip="Add money to this wallet before withdrawing." data-heuristic="H5"' : ""}
            >
              Withdraw
            </button>
          </div>
        </article>
      `;
    };

    const renderContent = () => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;

      const wallets = Xionex.store.getWallets();
      const txs = Xionex.store.getTransactions();
      const prefs = Xionex.store.getPreferences();
      const hideBalance = Boolean(prefs.hideBalance);
      const showEmpty = Boolean(prefs.showEmptyWallets);

      const funded = wallets.filter((w) => Number(w.balance) > 0);
      const empty = wallets.filter((w) => Number(w.balance) <= 0);
      const visibleWallets = showEmpty ? [...funded, ...empty] : funded;
      const defaultAddCurrency = empty[0] ? empty[0].currency : "USD";

      slotEl.innerHTML = `
        <section class="widget-panel wallets-strip" aria-labelledby="wallets-strip-title">
          <div class="widget-panel__head">
            <h2 id="wallets-strip-title" class="eyebrow">Your wallets</h2>
            <span class="widget-panel__caption">${funded.length} funded &middot; ${wallets.length} currencies</span>
          </div>

          <div class="wallets-rail" role="list" aria-label="Currency wallets" data-wallets-rail>
            ${visibleWallets.map((w) => buildWalletCard(w, txs, hideBalance)).join("")}
            <button
              type="button"
              class="wallet-card--add"
              role="listitem"
              data-wallet-add="${defaultAddCurrency}"
              data-heuristic="H7"
            >
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14"></path>
                <path d="M5 12h14"></path>
              </svg>
              <span>+ Add a wallet</span>
            </button>
          </div>

          ${
            empty.length > 0
              ? `
                <button
                  type="button"
                  class="wallets-toggle-empty"
                  aria-expanded="${showEmpty}"
                  data-toggle-empty-wallets
                  data-heuristic="H8"
                >
                  ${showEmpty ? `Hide ${empty.length} empty ${empty.length === 1 ? "wallet" : "wallets"}` : `Show ${empty.length} empty ${empty.length === 1 ? "wallet" : "wallets"}`}
                </button>
              `
              : ""
          }
        </section>
      `;

      // Arrow-key navigation across wallet cards (H7)
      const rail = slotEl.querySelector("[data-wallets-rail]");
      if (rail) {
        rail.addEventListener("keydown", (event) => {
          const cards = Array.from(rail.querySelectorAll("[data-wallet-card]"));
          const current = event.target.closest("[data-wallet-card]");
          const idx = cards.indexOf(current);
          if (idx === -1) return;

          if (event.key === "ArrowRight") {
            event.preventDefault();
            cards[(idx + 1) % cards.length].focus();
          } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            cards[(idx - 1 + cards.length) % cards.length].focus();
          } else if (event.key === "Home") {
            event.preventDefault();
            cards[0].focus();
          } else if (event.key === "End") {
            event.preventDefault();
            cards[cards.length - 1].focus();
          }
        });
      }

      // Quick actions: Add money & Send
      slotEl.querySelectorAll("[data-wallet-add]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const code = btn.getAttribute("data-wallet-add");
          if (Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
            Xionex.widgets.hero.openAddMoney(code);
          }
        });
      });

      slotEl.querySelectorAll("[data-wallet-send]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (btn.disabled) return;
          const code = btn.getAttribute("data-wallet-send");
          try {
            sessionStorage.setItem("xionex:send_currency", code);
          } catch {
            // Ignore
          }
          if (Xionex.app) Xionex.app.navigateTo("./send.html");
        });
      });

      slotEl.querySelectorAll("[data-wallet-withdraw]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (btn.disabled) return;
          const code = btn.getAttribute("data-wallet-withdraw");
          const route = `./withdraw.html?wallet=${encodeURIComponent(code)}`;
          if (Xionex.app) Xionex.app.navigateTo(route);
          else window.location.href = route;
        });
      });

      // Toggle empty wallets with persistence (H6) + Undo toast (H3)
      const toggleBtn = slotEl.querySelector("[data-toggle-empty-wallets]");
      if (toggleBtn) {
        toggleBtn.addEventListener("click", () => {
          const prev = Boolean(Xionex.store.getPreferences().showEmptyWallets);
          const next = !prev;
          Xionex.store.updatePreferences({ showEmptyWallets: next });

          if (Xionex.ui && Xionex.ui.toast) {
            Xionex.ui.toast.show({
              title: next ? "Empty wallets shown" : "Empty wallets hidden",
              message: "Preference saved for your dashboard.",
              variant: "neutral",
              duration: 4500,
              actionLabel: "Undo",
              onAction: () => {
                Xionex.store.updatePreferences({ showEmptyWallets: prev });
              },
            });
          }
        });
      }
    };

    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent();
    }, isMotionOff() ? 0 : 700);

    Xionex.store.subscribe(() => {
      if (loaded && !failed) renderContent();
    });

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "wallets") {
        failed = true;
        renderError();
      }
    });
  }

  Xionex.widgets.wallets = { mount };
})(window);
