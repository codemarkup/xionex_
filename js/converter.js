/* ==========================================================================
   Xionex Currency Converter & Live Rate Ticker Controller
   Implements:
   - Searchable currency dropdowns with inline SVG flags & Esc/keyboard nav
   - Strict numeric validation with upfront $10-$10,000 limits (H5) & actionable errors (H9)
   - Quick-amount chips, popular-pair chips, Swap/Reset, / and S shortcuts (H3, H6, H7)
   - localStorage persistence for last pair + amount (H6, H7)
   - 600ms async rate fetch with skeleton + spinner (H1) & offline fallback banner (H9)
   - Live rate ticker marquee with directional arrows + "Updated Xs ago" (H1)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const STORAGE_KEY = "xionex_converter_state_v1";
  const MIN_USD = 10;
  const MAX_USD = 10000;
  const DEFAULT_STATE = {
    from: "USD",
    to: "PKR",
    amountStr: "500",
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      const rates = Xionex.rates;
      const from = rates.getCurrency(parsed.from) ? parsed.from : DEFAULT_STATE.from;
      const to =
        rates.getCurrency(parsed.to) && parsed.to !== from
          ? parsed.to
          : from === "PKR"
          ? "USD"
          : "PKR";
      const amountStr =
        typeof parsed.amountStr === "string" ? parsed.amountStr : DEFAULT_STATE.amountStr;
      return { from, to, amountStr };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          from: state.from,
          to: state.to,
          amountStr: state.amountStr,
        })
      );
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  /**
   * Sanitizes user input so only positive decimal numbers are allowed (H5).
   */
  function sanitizeNumericInput(raw) {
    let cleaned = String(raw).replace(/[^0-9.]/g, "");
    const firstDot = cleaned.indexOf(".");
    if (firstDot !== -1) {
      cleaned =
        cleaned.slice(0, firstDot + 1) +
        cleaned.slice(firstDot + 1).replace(/\./g, "");
      const [intPart, decPart] = cleaned.split(".");
      cleaned = `${intPart}.${decPart.slice(0, 2)}`;
    }
    return cleaned;
  }

  function initTicker() {
    const tickerEl = document.querySelector("[data-ticker]");
    const groupA = document.querySelector('[data-ticker-group="a"]');
    const groupB = document.querySelector('[data-ticker-group="b"]');
    const dotEl = document.querySelector("[data-ticker-dot]");
    const updatedEl = document.querySelector("[data-ticker-updated]");
    const statusLabelEl = document.querySelector("[data-ticker-status-label]");
    if (!tickerEl || !groupA || !groupB) return;

    const arrowUp =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
    const arrowDown =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    const arrowFlat =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>';

    const buildGroupMarkup = (pairs) =>
      pairs
        .map((item) => {
          const rateFormatted = Xionex.rates.formatRate(item.rate, item.to);
          const hasDelta = item.delta && item.delta.percent !== null && Number.isFinite(item.delta.percent);
          const dir = hasDelta ? item.delta.direction : "none";
          const pctAbs = hasDelta ? Math.abs(item.delta.percent).toFixed(2) : "";
          const sign = dir === "up" ? "+" : dir === "down" ? "-" : "";
          const cls =
            dir === "up"
              ? "ticker__delta ticker__delta--up"
              : dir === "down"
              ? "ticker__delta ticker__delta--down"
              : "ticker__delta";
          const icon =
            dir === "up" ? arrowUp : dir === "down" ? arrowDown : arrowFlat;
          const srDir =
            dir === "up" ? "up" : dir === "down" ? "down" : "unchanged";

          return `
            <div class="ticker__item">
              <span class="ticker__pair">${item.pair}</span>
              <span class="ticker__rate">${rateFormatted}</span>
              ${
                hasDelta
                  ? `<span class="${cls}" aria-label="${srDir} ${pctAbs}%">${icon}<span>${sign}${pctAbs}%</span></span>`
                  : ""
              }
            </div>
          `;
        })
        .join("");

    const renderPairs = () => {
      const snapshot = Xionex.rates.getSnapshot();
      const html = buildGroupMarkup(snapshot.ticker);
      groupA.innerHTML = html;
      groupB.innerHTML = html;

      tickerEl.classList.toggle("is-offline", snapshot.offline);
      if (dotEl) {
        const tip = snapshot.offline
          ? "Rates offline — showing last known rate"
          : "Updated hourly";
        dotEl.setAttribute("data-tooltip", tip);
        dotEl.setAttribute("aria-label", tip);
      }
      if (statusLabelEl) {
        statusLabelEl.textContent = Xionex.rates.getStatusLabel
          ? Xionex.rates.getStatusLabel()
          : snapshot.offline
          ? "Offline"
          : "Reference rates";
      }
    };

    renderPairs();

    Xionex.rates.subscribe(() => {
      renderPairs();
    });
  }

  function initConverter() {
    const root = document.querySelector("[data-converter]");
    if (!root || !Xionex.rates) return;

    const state = loadState();
    let isFetching = false;
    let openSide = null; // "from" | "to" | null
    let swapRotated = false;

    // DOM references
    const sendInput = root.querySelector("[data-send-input]");
    const sendBox = root.querySelector("[data-send-box]");
    const sendError = root.querySelector("[data-send-error]");
    const sendErrorText = root.querySelector("[data-send-error-text]");
    const limitsHint = root.querySelector("[data-limits-hint]");
    const receiveOdo = root.querySelector("[data-receive-odometer]");
    const rateText = root.querySelector("[data-rate-text]");
    const feeText = root.querySelector("[data-fee-text]");
    const deliveryText = root.querySelector("[data-delivery-text]");
    const fetchingState = root.querySelector("[data-fetching-state]");
    const rateDetailEls = Array.from(root.querySelectorAll("[data-rate-details]"));
    const ratesErrorBanner = root.querySelector("[data-rates-error]");
    const retryBtn = root.querySelector("[data-rates-retry]");
    const swapBtn = root.querySelector("[data-converter-swap]");
    const resetBtn = root.querySelector("[data-converter-reset]");
    const ctaBtn = root.querySelector("[data-converter-cta]");
    const ctaSpinner = root.querySelector("[data-cta-spinner]");
    const ctaLabel = root.querySelector("[data-cta-label]");
    const pairChips = Array.from(root.querySelectorAll("[data-pair]"));
    const quickChips = Array.from(root.querySelectorAll("[data-quick-amount]"));

    const sides = {
      from: {
        trigger: root.querySelector('[data-currency-trigger="from"]'),
        dropdown: root.querySelector('[data-currency-dropdown="from"]'),
        search: root.querySelector('[data-dropdown-search="from"]'),
        list: root.querySelector('[data-dropdown-list="from"]'),
      },
      to: {
        trigger: root.querySelector('[data-currency-trigger="to"]'),
        dropdown: root.querySelector('[data-currency-dropdown="to"]'),
        search: root.querySelector('[data-dropdown-search="to"]'),
        list: root.querySelector('[data-dropdown-list="to"]'),
      },
    };

    /* ----------------------------------------------------------------------
       Validation (H5, H9)
       ---------------------------------------------------------------------- */
    function validateAmount() {
      const raw = state.amountStr.trim();
      if (!raw || raw === ".") {
        return {
          valid: false,
          amount: 0,
          message: "Enter an amount to see what they receive.",
        };
      }

      const amount = Number.parseFloat(raw);
      if (!Number.isFinite(amount) || amount <= 0) {
        return {
          valid: false,
          amount: 0,
          message: "Enter a positive amount to continue.",
        };
      }

      const toUsd = Xionex.rates.getRate(state.from, "USD") || 1;
      const usdVal = amount * toUsd;

      if (usdVal < MIN_USD - 0.001) {
        if (state.from === "USD") {
          return {
            valid: false,
            amount,
            message: "Minimum is $10. Enter $10 or more.",
          };
        }
        const minLocal = Math.ceil(MIN_USD / toUsd);
        const formattedMin = Xionex.rates.formatAmount(minLocal, state.from, 0);
        return {
          valid: false,
          amount,
          message: `Minimum is $10 (about ${formattedMin} ${state.from}). Enter ${formattedMin} ${state.from} or more.`,
        };
      }

      if (usdVal > MAX_USD + 0.001) {
        if (state.from === "USD") {
          return {
            valid: false,
            amount,
            message: "Maximum is $10,000. Enter $10,000 or less.",
          };
        }
        const maxLocal = Math.floor(MAX_USD / toUsd);
        const formattedMax = Xionex.rates.formatAmount(maxLocal, state.from, 0);
        return {
          valid: false,
          amount,
          message: `Maximum is $10,000 (about ${formattedMax} ${state.from}). Enter ${formattedMax} ${state.from} or less.`,
        };
      }

      return { valid: true, amount, message: "" };
    }

    /* ----------------------------------------------------------------------
       Render UI
       ---------------------------------------------------------------------- */
    function renderCurrencyTriggers() {
      ["from", "to"].forEach((side) => {
        const meta = Xionex.rates.getCurrency(state[side]);
        const trigger = sides[side].trigger;
        if (!meta || !trigger) return;
        const flagSlot = trigger.querySelector("[data-trigger-flag]");
        const codeSlot = trigger.querySelector("[data-trigger-code]");
        if (flagSlot) flagSlot.innerHTML = meta.flag;
        if (codeSlot) codeSlot.textContent = meta.code;
      });
    }

    function renderChips() {
      const activePair = `${state.from}:${state.to}`;
      pairChips.forEach((chip) => {
        const match = chip.getAttribute("data-pair") === activePair;
        chip.classList.toggle("is-active", match);
        chip.setAttribute("aria-pressed", String(match));
      });

      const currentNum = Number.parseFloat(state.amountStr);
      quickChips.forEach((chip) => {
        const chipVal = Number(chip.getAttribute("data-quick-amount"));
        const match = Number.isFinite(currentNum) && currentNum === chipVal;
        chip.classList.toggle("is-active", match);
        chip.setAttribute("aria-pressed", String(match));
      });
    }

    function setFetchingUI(loading) {
      isFetching = loading;
      if (fetchingState) fetchingState.hidden = !loading;
      rateDetailEls.forEach((el) => {
        el.hidden = loading;
      });

      if (ctaSpinner) ctaSpinner.hidden = !loading;
      if (ctaBtn) ctaBtn.classList.toggle("is-loading", loading);
      if (ctaLabel) {
        ctaLabel.textContent = loading ? "Fetching rate…" : "Get started";
      }

      updateCTAState();
    }

    function updateCTAState() {
      const check = validateAmount();
      const hasRates = Xionex.rates.hasRates ? Xionex.rates.hasRates() : Boolean(Xionex.rates.getRate(state.from, state.to));
      if (ctaBtn) {
        ctaBtn.disabled = !check.valid || isFetching || !hasRates;
      }
      if (ratesErrorBanner && !hasRates && !isFetching) {
        ratesErrorBanner.hidden = false;
      }
    }

    function renderCalculation() {
      const check = validateAmount();
      const fromMeta = Xionex.rates.getCurrency(state.from);
      const calc = Xionex.rates.calculateTransfer(
        check.valid ? check.amount : 0,
        state.from,
        state.to
      );

      // Update limits hint (always visible upfront, H5)
      if (limitsHint) {
        limitsHint.textContent = "Min $10 · Max $10,000";
      }

      // Inline error state (H9)
      const showError = !check.valid;
      sendBox.classList.toggle("is-error", showError);
      sendInput.setAttribute("aria-invalid", String(showError));
      sendError.hidden = !showError;
      if (showError) {
        sendErrorText.textContent = check.message;
      }

      // Rate line with tabular figures
      if (rateText) {
        if (calc.rate) {
          const formattedRate = Xionex.rates.formatRate(calc.rate, state.to);
          rateText.textContent = `1 ${state.from} = ${formattedRate} ${state.to}`;
        } else {
          rateText.textContent = "Rate unavailable";
        }
      }

      // Fee line
      if (feeText) {
        if (check.valid) {
          const formattedFee = Xionex.rates.formatAmount(calc.fee, state.from);
          const sym = fromMeta && fromMeta.symbol.length <= 2 ? fromMeta.symbol : `${state.from} `;
          feeText.textContent = `${sym}${formattedFee} (${calc.feePercent.toFixed(2)}%)`;
        } else {
          feeText.textContent = "0.35% (min $0.99)";
        }
      }

      // Delivery estimate
      if (deliveryText) {
        deliveryText.textContent = calc.deliveryEstimate;
      }

      // Odometer output
      const outputFormatted = check.valid
        ? Xionex.rates.formatAmount(calc.receiveAmount, state.to)
        : "0.00";
      Xionex.animations.renderOdometer(receiveOdo, outputFormatted);

      renderChips();
      updateCTAState();
    }

    /* ----------------------------------------------------------------------
       Async Rate Refresh (600ms latency + Offline Banner H1/H9)
       ---------------------------------------------------------------------- */
    function refreshRatesAsync() {
      setFetchingUI(true);

      return Xionex.rates
        .fetchRates()
        .then(() => {
          if (ratesErrorBanner) ratesErrorBanner.hidden = true;
          setFetchingUI(false);
          renderCalculation();
        })
        .catch(() => {
          if (ratesErrorBanner) ratesErrorBanner.hidden = false;
          setFetchingUI(false);
          renderCalculation();
        });
    }

    /* ----------------------------------------------------------------------
       Searchable Currency Dropdowns (H6, H3 Esc, H5 Auto-Swap)
       ---------------------------------------------------------------------- */
    function renderDropdownOptions(side, query) {
      const listEl = sides[side].list;
      if (!listEl) return;

      const q = (query || "").trim().toLowerCase();
      const all = Xionex.rates.getCurrencies();
      const filtered = q
        ? all.filter(
            (c) =>
              c.code.toLowerCase().includes(q) ||
              c.name.toLowerCase().includes(q) ||
              c.country.toLowerCase().includes(q)
          )
        : all;

      if (!filtered.length) {
        listEl.innerHTML =
          '<div class="currency-dropdown__empty">No matching currency found.</div>';
        return;
      }

      const selectedCode = state[side];
      listEl.innerHTML = filtered
        .map((c) => {
          const isSelected = c.code === selectedCode;
          return `
            <button
              type="button"
              class="currency-option"
              role="option"
              aria-selected="${isSelected}"
              data-select-currency="${c.code}"
            >
              <span class="currency-option__left">
                ${c.flag}
                <span class="currency-option__text">
                  <span class="currency-option__code">${c.code}</span>
                  <span class="currency-option__name">${c.name}</span>
                </span>
              </span>
              ${
                isSelected
                  ? '<svg class="icon icon--sm currency-option__check" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>'
                  : ""
              }
            </button>
          `;
        })
        .join("");
    }

    function closeDropdowns(restoreFocus) {
      if (!openSide) return;
      const closingSide = openSide;
      openSide = null;

      sides[closingSide].dropdown.hidden = true;
      sides[closingSide].trigger.setAttribute("aria-expanded", "false");

      if (restoreFocus) {
        sides[closingSide].trigger.focus();
      }
    }

    function openDropdown(side) {
      if (openSide === side) {
        closeDropdowns(true);
        return;
      }

      closeDropdowns(false);
      openSide = side;

      const { trigger, dropdown, search } = sides[side];
      search.value = "";
      renderDropdownOptions(side, "");

      dropdown.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      requestAnimationFrame(() => search.focus());
    }

    function selectCurrency(side, code) {
      const otherSide = side === "from" ? "to" : "from";

      // H5: Disallow same From/To — auto-swap cleanly
      if (state[otherSide] === code) {
        const previous = state[side];
        state[side] = code;
        state[otherSide] = previous;
      } else {
        state[side] = code;
      }

      saveState(state);
      closeDropdowns(true);
      renderCurrencyTriggers();
      refreshRatesAsync();
    }

    function swapCurrencies() {
      const prevFrom = state.from;
      state.from = state.to;
      state.to = prevFrom;

      swapRotated = !swapRotated;
      if (swapBtn) {
        swapBtn.classList.toggle("is-rotated", swapRotated);
      }

      saveState(state);
      renderCurrencyTriggers();
      refreshRatesAsync();
    }

    function resetConverter() {
      state.from = DEFAULT_STATE.from;
      state.to = DEFAULT_STATE.to;
      state.amountStr = DEFAULT_STATE.amountStr;
      sendInput.value = state.amountStr;

      saveState(state);
      closeDropdowns(false);
      renderCurrencyTriggers();
      refreshRatesAsync();

      if (Xionex.ui && Xionex.ui.toast) {
        Xionex.ui.toast.show({
          title: "Converter reset",
          message: "Restored default USD to PKR (500 USD).",
          variant: "neutral",
          duration: 2400,
        });
      }
    }

    /* ----------------------------------------------------------------------
       Event Wiring
       ---------------------------------------------------------------------- */
    // Initial DOM sync
    sendInput.value = state.amountStr;
    renderCurrencyTriggers();
    renderCalculation();

    // Prevent minus, plus, scientific 'e' in amount field (H5)
    sendInput.addEventListener("keydown", (event) => {
      if (["-", "+", "e", "E"].includes(event.key)) {
        event.preventDefault();
      }
    });

    sendInput.addEventListener("input", () => {
      const sanitized = sanitizeNumericInput(sendInput.value);
      if (sendInput.value !== sanitized) {
        sendInput.value = sanitized;
      }
      state.amountStr = sanitized;
      saveState(state);
      renderCalculation();
    });

    // Dropdown triggers, search, selection & keyboard navigation
    ["from", "to"].forEach((side) => {
      const { trigger, dropdown, search, list } = sides[side];

      trigger.addEventListener("click", () => openDropdown(side));

      search.addEventListener("input", () => {
        renderDropdownOptions(side, search.value);
      });

      search.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeDropdowns(true);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          const firstOpt = list.querySelector(".currency-option");
          if (firstOpt) firstOpt.focus();
        } else if (event.key === "Enter") {
          const firstOpt = list.querySelector(".currency-option");
          if (firstOpt) {
            event.preventDefault();
            selectCurrency(side, firstOpt.getAttribute("data-select-currency"));
          }
        }
      });

      list.addEventListener("click", (event) => {
        const option = event.target.closest("[data-select-currency]");
        if (!option) return;
        selectCurrency(side, option.getAttribute("data-select-currency"));
      });

      list.addEventListener("keydown", (event) => {
        const options = Array.from(list.querySelectorAll(".currency-option"));
        const currentIdx = options.indexOf(document.activeElement);

        if (event.key === "Escape") {
          event.preventDefault();
          closeDropdowns(true);
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          if (options.length) {
            options[(currentIdx + 1) % options.length].focus();
          }
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          if (currentIdx <= 0) {
            search.focus();
          } else {
            options[currentIdx - 1].focus();
          }
        }
      });

      dropdown.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeDropdowns(true);
        }
      });
    });

    // Close dropdown on outside click
    document.addEventListener("click", (event) => {
      if (!openSide) return;
      const activeField = root.querySelector(`[data-currency-field="${openSide}"]`);
      if (activeField && !activeField.contains(event.target)) {
        closeDropdowns(false);
      }
    });

    // Popular-pair chips (H6)
    pairChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        const [from, to] = chip.getAttribute("data-pair").split(":");
        if (!from || !to) return;
        state.from = from;
        state.to = to;
        saveState(state);
        renderCurrencyTriggers();
        refreshRatesAsync();
      });
    });

    // Quick-amount chips (H7)
    quickChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        const val = chip.getAttribute("data-quick-amount");
        state.amountStr = val;
        sendInput.value = val;
        saveState(state);
        renderCalculation();
      });
    });

    // Swap & Reset (H3)
    if (swapBtn) swapBtn.addEventListener("click", swapCurrencies);
    if (resetBtn) resetBtn.addEventListener("click", resetConverter);

    // Retry button on offline/error banner (H9)
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        refreshRatesAsync();
      });
    }

    // Primary CTA ("Get started")
    if (ctaBtn) {
      ctaBtn.addEventListener("click", () => {
        const check = validateAmount();
        if (!check.valid || isFetching) return;

        const calc = Xionex.rates.calculateTransfer(
          check.amount,
          state.from,
          state.to
        );

        ctaBtn.disabled = true;
        ctaBtn.classList.add("is-loading");
        if (ctaSpinner) ctaSpinner.hidden = false;
        if (ctaLabel) ctaLabel.textContent = "Locking rate…";

        window.setTimeout(() => {
          ctaBtn.classList.remove("is-loading");
          if (ctaSpinner) ctaSpinner.hidden = true;
          if (ctaLabel) ctaLabel.textContent = "Get started";
          updateCTAState();

          if (Xionex.ui && Xionex.ui.toast) {
            const sentStr = Xionex.rates.formatAmount(check.amount, state.from);
            const recvStr = Xionex.rates.formatAmount(calc.receiveAmount, state.to);
            Xionex.ui.toast.show({
              title: "Quote ready",
              message: `${sentStr} ${state.from} → ${recvStr} ${state.to} at 1 ${state.from} = ${Xionex.rates.formatRate(calc.rate, state.to)} ${state.to}.`,
              variant: "accent",
              duration: 5000,
            });
          }
        }, 450);
      });
    }

    // Global keyboard shortcuts: "/" focuses amount, "Esc" closes dropdown (H3, H7)
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && openSide) {
        event.preventDefault();
        closeDropdowns(true);
        return;
      }

      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === "/") {
        event.preventDefault();
        sendInput.focus();
        sendInput.select();
      }
    });

    // React to 5s rate drift & Shift+O offline toggle
    Xionex.rates.subscribe((eventType) => {
      if (eventType === "offline-change") {
        if (Xionex.rates.isOffline()) {
          if (ratesErrorBanner) ratesErrorBanner.hidden = false;
        } else {
          refreshRatesAsync();
        }
        return;
      }

      if (eventType === "update" && !isFetching) {
        if (ratesErrorBanner) ratesErrorBanner.hidden = true;
        renderCalculation();
      }
    });

    // Run initial async fetch on load to demonstrate live rate sync (H1)
    refreshRatesAsync();
  }

  function init() {
    initConverter();
    initTicker();
  }

  Xionex.converter = {
    init,
  };
})(window);
