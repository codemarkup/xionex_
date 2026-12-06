/* ==========================================================================
   Xionex Exchange — Live Summary Card (/js/exchange/summary.js — ES Module)
   - Reads strictly from the single-source quote object (state.quote)
   - Solid layered card (not frosted) + <1100px mobile bottom strip sync
   - Empty state: "Enter an amount to see the cost."
   - Exchange rate row shows rate only (no duplicate lock countdown)
   - Shared .btn-quiet affordance on "Show breakdown"
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function parseRaw(v) {
  const n = Number.parseFloat(String(v || "").replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function renderSummaryCard(container, state, mobileEls = {}) {
  const store = window.Xionex && window.Xionex.store;
  let breakdownOpen = false;
  let lastVals = {};

  const getQuote = () => {
    if (
      state.quote &&
      state.quote.from === state.fromCode &&
      state.quote.to === state.toCode
    ) {
      return state.quote;
    }
    if (!store) return { youPay: 0, fee: 0, total: 0, midRate: 1, youGet: 0, balanceAfterFrom: 0, balanceAfterTo: 0 };
    const raw = state.side === "get" ? parseRaw(state.getInput) : parseRaw(state.payInput);
    const rate = state.rateLock ? state.rateLock.rate : null;
    const q = store.quoteExchange(state.fromCode, state.toCode, raw, state.side, rate);
    state.quote = q;
    return q;
  };

  const buildInner = () => {
    if (!store) return "";
    const q = getQuote();
    const hasAmt = q.youPay > 0;

    if (!hasAmt) {
      lastVals = {};
      return `
        <div class="send-summary__empty" data-heuristic="H10">
          <p>Enter an amount to see the cost.</p>
          <p style="font-size:0.75rem;">Your mid-market rate, 0.25% transparent fee, and updated wallet balances will appear here.</p>
        </div>
      `;
    }

    const fromW = store.getWallet(state.fromCode);
    const fromBal = fromW ? Number(fromW.balance) || 0 : 0;
    const lowAfter = fromBal > 0 && q.balanceAfterFrom < fromBal * 0.1;

    const vals = {
      pay: `${state.fromCode} ${fmt(q.youPay, state.fromCode)}`,
      fee: `${state.fromCode} ${fmt(q.fee, state.fromCode)}`,
      total: `${state.fromCode} ${fmt(q.total, state.fromCode)}`,
      get: `${state.toCode} ${fmt(q.youGet, state.toCode)}`,
      balAfter: `${state.fromCode} ${fmt(Math.max(0, q.balanceAfterFrom), state.fromCode)} and ${state.toCode} ${fmt(q.balanceAfterTo, state.toCode)}`,
    };

    const flash = (k) => (lastVals[k] && lastVals[k] !== vals[k] ? " summary-val-flash" : "");
    lastVals = vals;

    return `
      <div class="send-summary__list">
        <div class="send-summary__row">
          <span class="send-summary__label">You pay</span>
          <span class="send-summary__val num${flash("pay")}">${escapeHtml(vals.pay)}</span>
        </div>

        <div class="send-summary__row">
          <span class="send-summary__label" style="display:inline-flex; align-items:center; gap:6px;">
            <span>Fee</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="What is this fee?"
              data-tooltip="What is this fee? 0.25% of the paid amount, minimum 0.50 in your paying currency, with no hidden spread."
              data-heuristic="H10"
            >?</button>
          </span>
          <span class="send-summary__val num${flash("fee")}">${escapeHtml(vals.fee)}</span>
        </div>

        <div class="send-summary__row">
          <span class="send-summary__label">Total from your wallet</span>
          <span class="send-summary__total-val num${flash("total")}">${escapeHtml(vals.total)}</span>
        </div>

        <div class="send-summary__row" data-heuristic="H1">
          <span class="send-summary__label" style="display:inline-flex; align-items:center; gap:6px;">
            <span>Exchange rate</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="About mid-market exchange rate"
              data-tooltip="Your mid-market rate is locked for 30 seconds in the converter so you know the exact conversion before confirming."
              data-heuristic="H10"
            >?</button>
          </span>
          <span class="send-summary__val num">
            1 ${escapeHtml(state.fromCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(q.midRate) : Number(q.midRate).toPrecision(4)} ${escapeHtml(state.toCode)}
          </span>
        </div>

        <div class="send-summary__row">
          <span class="send-summary__label">You get</span>
          <span class="send-summary__val num${flash("get")}" style="color:var(--color-accent); font-weight:600;" data-heuristic="H1">
            ${escapeHtml(vals.get)}
          </span>
        </div>

        <div class="send-summary__row">
          <span class="send-summary__label">Arrives</span>
          <span class="send-summary__val">Instantly</span>
        </div>

        <div class="send-summary__row" data-heuristic="H1">
          <span class="send-summary__label">Balance after</span>
          <span class="send-summary__val num${flash("balAfter")}${lowAfter ? " send-summary__val--warn" : " text-muted"}" ${lowAfter ? 'data-heuristic="H5"' : ""}>
            ${
              lowAfter
                ? '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
                : ""
            }
            <span>${escapeHtml(vals.balAfter)}${lowAfter ? " (low balance)" : ""}</span>
          </span>
        </div>
      </div>

      <div class="summary-breakdown" data-heuristic="H8">
        <button type="button" class="btn-quiet" aria-expanded="${breakdownOpen}" data-ex-breakdown data-heuristic="H3">
          <span>${breakdownOpen ? "Hide breakdown" : "Show breakdown"}</span>
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            ${breakdownOpen ? '<path d="m18 15-6-6-6 6"/>' : '<path d="m6 9 6 6 6-6"/>'}
          </svg>
        </button>
        <p class="summary-breakdown__copy num" ${breakdownOpen ? "" : "hidden"}>
          Total from your wallet = You pay (${escapeHtml(vals.pay)}) + 0.25% fee (${escapeHtml(vals.fee)}). Converted at the mid-market rate (${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(q.midRate) : Number(q.midRate).toPrecision(4)}) with zero hidden spread.
        </p>
      </div>
    `;
  };

  const render = () => {
    const inner = buildInner();
    if (container) {
      container.innerHTML = `
        <section class="ex-card" aria-labelledby="ex-summary-title" data-heuristic="H1">
          <div class="widget-panel__head">
            <h2 id="ex-summary-title" class="eyebrow">Exchange summary</h2>
          </div>
          ${inner}
        </section>
      `;
      const btn = container.querySelector("[data-ex-breakdown]");
      if (btn) {
        btn.addEventListener("click", () => {
          breakdownOpen = !breakdownOpen;
          render();
        });
      }
    }

    if (mobileEls.drawer) {
      mobileEls.drawer.innerHTML = inner;
      const btn = mobileEls.drawer.querySelector("[data-ex-breakdown]");
      if (btn) {
        btn.addEventListener("click", () => {
          breakdownOpen = !breakdownOpen;
          render();
        });
      }
    }

    if (mobileEls.total && store) {
      const q = getQuote();
      mobileEls.total.textContent =
        q.youPay > 0
          ? `Total: ${state.fromCode} ${fmt(q.total, state.fromCode)} → ${state.toCode} ${fmt(q.youGet, state.toCode)}`
          : "Enter an amount to see the cost.";
    }

    if (mobileEls.sheet) {
      mobileEls.sheet.hidden = state.mode === "result";
    }
  };

  render();

  return {
    refresh: render,
    destroy() {},
  };
}
