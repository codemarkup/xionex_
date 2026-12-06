/* ==========================================================================
   Xionex Send Money Orchestrator (/js/send.js — ES Module)
   - Coordinates 4-step flow: Recipient -> Amount -> Review -> Done
   - First-load shimmer skeleton (700ms, reduced-motion & Pause-animations safe)
   - Sticky Transfer Summary + <1100px collapsible bottom sheet strip
   - URL prefill (?recipient=&amount=&wallet=), dashboard handoff & last recipient
   - sessionStorage draft persistence ("Draft restored" toast on refresh)
   - Leave protection modal ("Leave this transfer?", Esc = Keep editing) + beforeunload
   ========================================================================== */

import { renderRecipientStep } from "./send/recipients.js";
import { renderAmountStep } from "./send/amount.js";
import { renderReviewStep } from "./send/review.js";
import { renderResultStep } from "./send/result.js";
import { escapeHtml } from "./send/validators.js";

const DRAFT_KEY = "xionex:send_draft_v1";
const SKELETON_MS = 700;
const STEPS = [
  { id: 1, title: "Recipient" },
  { id: 2, title: "Amount" },
  { id: 3, title: "Review" },
  { id: 4, title: "Done" },
];

const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function isMotionOff() {
  return (
    reducedMotionQuery.matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
}

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function createInitialState() {
  return {
    step: 1,
    recipientId: null,
    recipientSnapshot: null,
    receiveCurrency: "PKR",
    walletCode: "PKR",
    amount: "",
    purpose: "Family support",
    note: "",
    rateLock: null,
    idempotencyKey: null,
    completedRef: null,
    recipientSearch: "",
    showNewRecipient: false,
    newRecipientType: "wallet",
    newRecipientDraft: {
      fullName: "",
      walletId: "",
      country: "PK",
      bankName: "",
      accountOrIban: "",
      currency: "PKR",
      saveToList: true,
    },
  };
}

function saveDraft(state) {
  if (state.step === 4) return;
  try {
    const safeDraft = {
      step: state.step,
      recipientId: state.recipientId,
      recipientSnapshot: state.recipientSnapshot,
      receiveCurrency: state.receiveCurrency,
      walletCode: state.walletCode,
      amount: state.amount,
      purpose: state.purpose,
      note: state.note,
      showNewRecipient: state.showNewRecipient,
      newRecipientType: state.newRecipientType,
      newRecipientDraft: state.newRecipientDraft,
    };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(safeDraft));
  } catch {
    // Ignore storage errors
  }
}

function clearDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore
  }
}

function loadDraft() {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function isStateDirty(state) {
  if (state.step === 4) return false;
  const nd = state.newRecipientDraft || {};
  return Boolean(
    state.step > 1 ||
      state.amount ||
      state.note ||
      (state.showNewRecipient && (nd.fullName || nd.walletId || nd.bankName || nd.accountOrIban))
  );
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !store.getSession()) return;

  const skeletonEl = document.querySelector("[data-send-skeleton]");
  const workspaceEl = document.querySelector("[data-send-workspace]");
  const stepHost = document.querySelector("[data-send-step-host]");
  const stepperEl = document.querySelector("[data-send-stepper]");
  const stepCounterEl = document.querySelector("[data-send-step-counter]");
  const summaryHost = document.querySelector("[data-send-summary]");
  const mobileBarTotal = document.querySelector("[data-mobile-summary-total]");
  const mobileDrawer = document.querySelector("[data-mobile-summary-drawer]");
  const mobileToggle = document.querySelector("[data-mobile-summary-toggle]");
  const mobileSheet = document.querySelector("[data-mobile-summary]");

  if (!stepHost) return;

  let state = createInitialState();
  let activeStepHandle = null;
  let pendingLeaveRoute = null;
  let bypassBeforeUnload = false;

  // 1. Hydrate from Draft, Query Params (?recipient=&amount=&wallet=), Dashboard Handoff, or Last Recipient
  let restoredDraft = false;
  const savedDraft = loadDraft();
  if (savedDraft && (savedDraft.recipientId || savedDraft.amount || savedDraft.showNewRecipient)) {
    state = { ...state, ...savedDraft };
    restoredDraft = true;
  }

  // Query string prefill takes priority over saved draft
  const params = new URLSearchParams(window.location.search);
  const qRec = params.get("recipient");
  const qAmt = params.get("amount") || params.get("amt");
  const qWallet = params.get("wallet") || params.get("cur");
  const qNote = params.get("note");
  const qId = params.get("id");

  if (qRec) {
    const match = store.getRecipient(qRec);
    if (match) {
      state.recipientId = match.id;
      state.recipientSnapshot = match;
      state.receiveCurrency = match.currency;
    }
  }
  if (qId) {
    state.xidQuery = qId;
    state.recipientMethod = "xid";
  }
  if (qAmt && Number.parseFloat(qAmt) > 0) state.amount = String(qAmt);
  if (qWallet && store.getWallet(qWallet.toUpperCase())) {
    state.walletCode = qWallet.toUpperCase();
    state.receiveCurrency = qWallet.toUpperCase();
  }
  if (qNote) state.note = String(qNote).slice(0, 140);

  // Dashboard handoff (Repeat transfer / Wallet quick action)
  try {
    const handoffRaw = sessionStorage.getItem("xionex:send_prefill");
    if (handoffRaw) {
      sessionStorage.removeItem("xionex:send_prefill");
      const h = JSON.parse(handoffRaw);
      if (h.currency && store.getWallet(h.currency)) state.walletCode = h.currency;
      if (h.amount) state.amount = String(h.amount);
      if (h.note) state.note = String(h.note);
      if (h.recipient) {
        const byName = store
          .getRecipients()
          .find((r) => r.name.toLowerCase() === String(h.recipient).toLowerCase());
        if (byName) {
          state.recipientId = byName.id;
          state.recipientSnapshot = byName;
          state.receiveCurrency = byName.currency;
        }
      }
    }
    const walletHandoff = sessionStorage.getItem("xionex:send_currency");
    if (walletHandoff && store.getWallet(walletHandoff)) {
      sessionStorage.removeItem("xionex:send_currency");
      state.walletCode = walletHandoff;
    }
  } catch {
    // Ignore
  }

  // Fallback to remembered last recipient if none chosen yet
  if (!state.recipientId) {
    const lastId = store.getPreferences().lastRecipientId;
    const lastRec = lastId ? store.getRecipient(lastId) : null;
    if (lastRec) {
      state.recipientId = lastRec.id;
      state.recipientSnapshot = lastRec;
      state.receiveCurrency = lastRec.currency;
    }
  }

  // Default wallet to first funded wallet if PKR is empty
  const curWallet = store.getWallet(state.walletCode);
  if (!curWallet || Number(curWallet.balance) <= 0) {
    const funded = store.getWallets().find((w) => Number(w.balance) > 0);
    if (funded) state.walletCode = funded.currency;
  }

  /* ------------------------------------------------------------------------
     Stepper & Transfer Summary Rendering
     ------------------------------------------------------------------------ */
  const renderStepper = () => {
    if (stepCounterEl) stepCounterEl.textContent = `Step ${state.step} of ${STEPS.length}`;
    if (!stepperEl) return;

    stepperEl.innerHTML = STEPS.map((s) => {
      const isComplete = s.id < state.step || (state.step === 4 && s.id === 4);
      const isCurrent = s.id === state.step && state.step < 4;
      const cls = isComplete ? " is-complete" : isCurrent ? " is-active" : "";
      const nodeContent = isComplete
        ? '<svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>'
        : String(s.id);
      const statusLabel = isComplete ? "Done" : isCurrent ? "Current" : "Upcoming";

      return `
        <li class="stepper__item${cls}" ${s.id === state.step ? 'aria-current="step"' : ""}>
          <span class="stepper__node" aria-hidden="true">${nodeContent}</span>
          <span class="stepper__text">
            <span class="stepper__title">${s.title}</span>
            <span class="stepper__state">${statusLabel}</span>
          </span>
        </li>
      `;
    }).join("");
  };

  let breakdownOpen = false;
  let lastSummarySnapshot = {};

  const buildSummaryMarkup = () => {
    const rec = state.recipientSnapshot || store.getRecipient(state.recipientId);
    if (!rec) {
      return `
        <div class="send-summary__empty">
          <p>Choose a recipient to start.</p>
          <p style="font-size:0.75rem;">Your mid-market quote, transparent fee, and arrival estimate will appear here.</p>
        </div>
      `;
    }

    const amt = Number.parseFloat(state.amount) || 0;
    const recvCurr = state.receiveCurrency || rec.currency || "PKR";
    const q = store.quote(state.walletCode, recvCurr, amt, rec.type);
    const wallet = store.getWallet(state.walletCode);
    const currentBal = wallet ? Number(wallet.balance) || 0 : 0;
    const lowAfter = amt > 0 && currentBal > 0 && q.balanceAfter < currentBal * 0.1;
    const lock = state.rateLock;
    const secs = lock && state.walletCode !== recvCurr
      ? Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000))
      : null;

    const vals = {
      send: amt > 0 ? `${state.walletCode} ${fmt(q.youSend, state.walletCode)}` : "—",
      fee: amt > 0 ? (q.fee === 0 ? "Free (0.00)" : `${state.walletCode} ${fmt(q.fee, state.walletCode)}`) : "—",
      total: amt > 0 ? `${state.walletCode} ${fmt(q.total, state.walletCode)}` : `${state.walletCode} 0.00`,
      theyGet: amt > 0 ? `${recvCurr} ${fmt(q.theyGet, recvCurr)}` : "—",
      balAfter: amt > 0 ? `${state.walletCode} ${fmt(Math.max(0, q.balanceAfter), state.walletCode)}` : `${state.walletCode} ${fmt(currentBal, state.walletCode)}`,
    };

    const flash = (key) => (lastSummarySnapshot[key] && lastSummarySnapshot[key] !== vals[key] ? " summary-val-flash" : "");
    lastSummarySnapshot = vals;

    return `
      <div class="send-summary__list">
        <div class="send-summary__row">
          <span class="send-summary__label">Recipient</span>
          <span class="send-summary__val">
            ${escapeHtml(rec.name)} &middot; <span class="code">${escapeHtml(rec.accountMasked)}</span>
          </span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label">You send</span>
          <span class="send-summary__val num${flash("send")}">${escapeHtml(vals.send)}</span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label" style="display:inline-flex; align-items:center; gap:6px;">
            <span>Fee</span>
            <button
              type="button"
              class="help-tip-btn"
              aria-label="What is this fee?"
              data-tooltip="0.35% of the transfer amount, minimum 0.50 in your sending currency. Free for wallet-to-wallet in the same currency."
              data-heuristic="H10"
            >?</button>
          </span>
          <span class="send-summary__val num${flash("fee")}">${escapeHtml(vals.fee)}</span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label">Total to pay</span>
          <span class="send-summary__total-val num${flash("total")}">${escapeHtml(vals.total)}</span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label">Exchange rate</span>
          <span class="send-summary__val num">
            1 ${escapeHtml(state.walletCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(q.midRate) : Number(q.midRate)} ${escapeHtml(recvCurr)}${secs !== null ? ` · ${secs}s` : ""}
          </span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label">They get</span>
          <span class="send-summary__val num${flash("theyGet")}" style="color:var(--color-accent); font-weight:600;">
            ${escapeHtml(vals.theyGet)}
          </span>
        </div>
        <div class="send-summary__row">
          <span class="send-summary__label">Arrives</span>
          <span class="send-summary__val" data-heuristic="H2">${escapeHtml(q.deliveryEstimate)}</span>
        </div>
        <div class="send-summary__row" data-heuristic="H1">
          <span class="send-summary__label">Balance after transfer</span>
          <span class="send-summary__val num${flash("balAfter")}${lowAfter ? " send-summary__val--warn" : " text-muted"}">
            ${
              lowAfter
                ? '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
                : ""
            }
            <span>${escapeHtml(vals.balAfter)}</span>
          </span>
        </div>
      </div>

      <div class="summary-breakdown">
        <button type="button" class="btn-quiet" aria-expanded="${breakdownOpen}" data-toggle-breakdown>
          <span>${breakdownOpen ? "Hide breakdown" : "Show breakdown"}</span>
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
            ${breakdownOpen ? '<path d="m18 15-6-6-6 6"/>' : '<path d="m6 9 6 6 6-6"/>'}
          </svg>
        </button>
        <p class="summary-breakdown__copy num" ${breakdownOpen ? "" : "hidden"}>
          Total to pay = You send (${escapeHtml(vals.send)}) + Transparent fee (${escapeHtml(vals.fee)}). Converted at the mid-market rate with zero hidden spread.
        </p>
      </div>
    `;
  };

  const renderSummary = () => {
    const markup = buildSummaryMarkup();
    if (summaryHost) {
      summaryHost.innerHTML = markup;
      const btn = summaryHost.querySelector("[data-toggle-breakdown]");
      if (btn) {
        btn.addEventListener("click", () => {
          breakdownOpen = !breakdownOpen;
          renderSummary();
        });
      }
    }
    if (mobileDrawer) {
      mobileDrawer.innerHTML = markup;
      const btn = mobileDrawer.querySelector("[data-toggle-breakdown]");
      if (btn) {
        btn.addEventListener("click", () => {
          breakdownOpen = !breakdownOpen;
          renderSummary();
        });
      }
    }

    const rec = state.recipientSnapshot || store.getRecipient(state.recipientId);
    const amt = Number.parseFloat(state.amount) || 0;
    if (mobileBarTotal) {
      if (!rec) {
        mobileBarTotal.textContent = "Choose a recipient";
      } else if (amt > 0) {
        const q = store.quote(state.walletCode, state.receiveCurrency || rec.currency, amt, rec.type);
        mobileBarTotal.textContent = `Total: ${state.walletCode} ${fmt(q.total, state.walletCode)}`;
      } else {
        mobileBarTotal.textContent = `To ${rec.name}`;
      }
    }
    if (mobileSheet) mobileSheet.hidden = state.step === 4;
  };

  /* ------------------------------------------------------------------------
     Inline Add Money Modal Controller (Returns to Step 2 without losing state)
     ------------------------------------------------------------------------ */
  const initInlineAddMoney = () => {
    const backdrop = document.getElementById("add-money-modal");
    if (!backdrop) return () => {};
    const form = backdrop.querySelector("[data-add-money-form]");
    const select = backdrop.querySelector("[data-add-currency]");
    const amountInput = backdrop.querySelector("[data-add-amount]");
    const errEl = backdrop.querySelector("[data-add-error]");
    const submitBtn = backdrop.querySelector("[data-add-submit]");
    const spinner = backdrop.querySelector("[data-add-spinner]");
    const label = backdrop.querySelector("[data-add-submit-label]");

    if (select && window.Xionex && window.Xionex.currencies) {
      select.innerHTML = window.Xionex.currencies
        .getAll()
        .map((c) => `<option value="${c.code}">${c.code} — ${c.name}</option>`)
        .join("");
    }

    if (form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const n = Number.parseFloat(String(amountInput.value || "").replace(/,/g, ""));
        if (!Number.isFinite(n) || n < 1 || n > 1000000) {
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = "Enter an amount between 1 and 1,000,000.";
          }
          amountInput.focus();
          return;
        }
        if (errEl) errEl.hidden = true;
        const code = select ? select.value : state.walletCode;
        if (submitBtn) submitBtn.disabled = true;
        if (spinner) spinner.hidden = false;
        if (label) label.textContent = "Adding money…";

        window.setTimeout(() => {
          const tx = store.deposit({ currency: code, amount: Number(n.toFixed(2)), note: "Demo top-up during transfer" });
          if (submitBtn) submitBtn.disabled = false;
          if (spinner) spinner.hidden = true;
          if (label) label.textContent = "Add demo money";
          if (ui && ui.modal) ui.modal.close();
          if (tx && ui && ui.toast) {
            ui.toast.show({
              title: "Money added (Demo)",
              message: `${code} ${fmt(n, code)} added (${tx.ref}).`,
              variant: "accent",
              duration: 3200,
            });
          }
          renderSummary();
        }, 380);
      });
    }

    return (defaultCode) => {
      if (select && defaultCode) select.value = defaultCode;
      if (amountInput) amountInput.value = "500";
      if (errEl) errEl.hidden = true;
      if (ui && ui.modal) ui.modal.open(backdrop);
    };
  };

  const openAddMoney = initInlineAddMoney();

  const focusStepHeading = () => {
    requestAnimationFrame(() => {
      const heading = stepHost.querySelector(".send-step-heading");
      if (heading && typeof heading.focus === "function") {
        heading.focus();
      }
    });
  };

  /* ------------------------------------------------------------------------
     Step Mounting
     ------------------------------------------------------------------------ */
  const renderStep = (shouldFocusHeading = false) => {
    if (activeStepHandle && typeof activeStepHandle.destroy === "function") {
      activeStepHandle.destroy();
      activeStepHandle = null;
    }

    renderStepper();
    renderSummary();

    const onStateChange = () => {
      saveDraft(state);
      renderSummary();
    };

    if (state.step === 1) {
      activeStepHandle = renderRecipientStep(stepHost, state, {
        onStateChange,
        onContinue: () => {
          state.step = 2;
          saveDraft(state);
          renderStep(true);
        },
      });
    } else if (state.step === 2) {
      activeStepHandle = renderAmountStep(stepHost, state, {
        onStateChange,
        onOpenAddMoney: openAddMoney,
        onBack: () => {
          state.step = 1;
          saveDraft(state);
          renderStep(true);
        },
        onContinue: () => {
          state.idempotencyKey = null;
          state.step = 3;
          saveDraft(state);
          renderStep(true);
        },
      });
    } else if (state.step === 3) {
      activeStepHandle = renderReviewStep(stepHost, state, {
        onStateChange,
        onBack: () => {
          state.step = 2;
          saveDraft(state);
          renderStep(true);
        },
        onEditStep: (targetStep) => {
          state.step = targetStep;
          saveDraft(state);
          renderStep(true);
        },
        onSuccess: () => {
          clearDraft();
          state.step = 4;
          renderStep(true);
        },
      });
    } else {
      activeStepHandle = renderResultStep(stepHost, state, {
        onSendAgain: () => {
          clearDraft();
          state.completedRef = null;
          state.idempotencyKey = null;
          state.step = 2;
          saveDraft(state);
          renderStep(true);
        },
        onTryAgain: () => {
          state.completedRef = null;
          state.idempotencyKey = null;
          state.step = 3;
          saveDraft(state);
          renderStep(true);
        },
      });
    }

    if (shouldFocusHeading) {
      focusStepHeading();
    }
  };

  /* ------------------------------------------------------------------------
     Mobile Bottom Sheet Toggle (< 1100px)
     ------------------------------------------------------------------------ */
  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener("click", () => {
      const opening = mobileDrawer.hidden;
      mobileDrawer.hidden = !opening;
      mobileToggle.setAttribute("aria-expanded", String(opening));
      mobileToggle.textContent = opening ? "Hide" : "Details";
    });
  }

  /* ------------------------------------------------------------------------
     "/" Shortcut on Step 1 -> Focus Recipient Search (Before Global Palette)
     ------------------------------------------------------------------------ */
  document.addEventListener(
    "keydown",
    (event) => {
      if (state.step !== 1 || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (activeStepHandle && typeof activeStepHandle.focusSearch === "function") {
        activeStepHandle.focusSearch();
      }
    },
    true
  );

  /* ------------------------------------------------------------------------
     Leave Protection Modal ("Leave this transfer?", Esc = Keep editing) + beforeunload
     ------------------------------------------------------------------------ */
  const leaveModal = document.getElementById("leave-transfer-modal");
  const keepBtn = document.querySelector("[data-leave-keep]");
  const saveLeaveBtn = document.querySelector("[data-leave-save]");
  const discardLeaveBtn = document.querySelector("[data-leave-discard]");

  const openLeaveModal = (targetRoute) => {
    pendingLeaveRoute = targetRoute;
    if (ui && ui.modal && leaveModal) {
      ui.modal.open(leaveModal);
      if (keepBtn) keepBtn.focus();
      return true;
    }
    return false;
  };

  if (window.Xionex && window.Xionex.app && window.Xionex.app.setLeaveGuard) {
    window.Xionex.app.setLeaveGuard((route) => {
      if (!isStateDirty(state)) return false;
      return openLeaveModal(route);
    });
  }

  if (keepBtn) {
    keepBtn.addEventListener("click", () => {
      pendingLeaveRoute = null;
      if (ui && ui.modal) ui.modal.close();
    });
  }

  if (saveLeaveBtn) {
    saveLeaveBtn.addEventListener("click", () => {
      saveDraft(state);
      const dest = pendingLeaveRoute || "./dashboard.html";
      pendingLeaveRoute = null;
      bypassBeforeUnload = true;
      if (ui && ui.modal) ui.modal.close();
      if (window.Xionex && window.Xionex.app) {
        window.Xionex.app.navigateTo(dest, { bypassGuard: true });
      } else {
        window.location.href = dest;
      }
    });
  }

  if (discardLeaveBtn) {
    discardLeaveBtn.addEventListener("click", () => {
      clearDraft();
      const dest = pendingLeaveRoute || "./dashboard.html";
      pendingLeaveRoute = null;
      bypassBeforeUnload = true;
      if (ui && ui.modal) ui.modal.close();
      if (window.Xionex && window.Xionex.app) {
        window.Xionex.app.navigateTo(dest, { bypassGuard: true });
      } else {
        window.location.href = dest;
      }
    });
  }

  window.addEventListener("beforeunload", (event) => {
    if (bypassBeforeUnload || !isStateDirty(state)) return;
    event.preventDefault();
    event.returnValue = "";
  });

  /* ------------------------------------------------------------------------
     Initial Skeleton Shimmer (700ms) -> Reveal Workspace
     ------------------------------------------------------------------------ */
  const reveal = () => {
    if (skeletonEl) {
      skeletonEl.hidden = true;
      skeletonEl.setAttribute("aria-busy", "false");
    }
    if (workspaceEl) workspaceEl.hidden = false;
    renderStep();

    if (restoredDraft && ui && ui.toast) {
      ui.toast.show({
        title: "Draft restored",
        message: "Picked up where you left off.",
        variant: "accent",
        duration: 3200,
      });
    }
  };

  if (isMotionOff()) {
    reveal();
  } else {
    window.setTimeout(reveal, SKELETON_MS);
  }
});
