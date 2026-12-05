/* ==========================================================================
   Xionex Withdraw Orchestrator (/js/withdraw.js — ES Module)
   - Coordinates 4-step flow: Method -> Amount -> Review -> Done
   - 700ms shimmer skeleton (respects reduced motion & Pause animations)
   - Sticky Withdrawal summary card + <1100px collapsible bottom strip
   - sessionStorage draft autosave (never codes) + "Draft restored" toast
   - "Leave this withdrawal?" modal (Esc = Keep editing) + beforeunload
   - URL prefill (?wallet=&amount=&account=) + quick Add money modal
   ========================================================================== */

import { renderMethodStep } from "./withdraw/methods.js";
import { renderAmountStep } from "./withdraw/amount.js";
import { renderReviewStep } from "./withdraw/review.js";
import { renderResultStep } from "./withdraw/result.js";

const DRAFT_KEY = "xionex:withdraw_draft_v1";
const SKELETON_MS = 700;
const STEPS = [
  { id: 1, title: "Method" },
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

function createInitialState() {
  return {
    step: 1,
    selectionMode: null, // "saved" | "new"
    payoutAccountId: null,
    payoutAccountSnapshot: null,
    methodId: null,
    walletCode: "PKR",
    amount: "",
    rateLock: null,
    idempotencyKey: null,
    completedRef: null,
    breakdownOpen: false,
    newAccountDraft: {
      holderName: "",
      accountNumber: "",
      saveForNext: true,
    },
  };
}

function saveDraft(state) {
  if (state.step === 4) return;
  try {
    sessionStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        step: Math.min(state.step, 3),
        selectionMode: state.selectionMode,
        payoutAccountId: state.payoutAccountId,
        payoutAccountSnapshot: state.payoutAccountSnapshot,
        methodId: state.methodId,
        walletCode: state.walletCode,
        amount: state.amount,
        newAccountDraft: state.newAccountDraft,
      })
    );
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
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isDirty(state) {
  if (state.step === 4) return false;
  const nd = state.newAccountDraft || {};
  return Boolean(state.step > 1 || state.amount || nd.accountNumber);
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const pm = window.Xionex && window.Xionex.payoutMethods;
  if (!store || !store.getSession()) return;

  const skeletonEl = document.querySelector("[data-wd-skeleton]");
  const workspaceEl = document.querySelector("[data-wd-workspace]");
  const stepHost = document.querySelector("[data-wd-step-host]");
  const stepperEl = document.querySelector("[data-wd-stepper]");
  const stepCounterEl = document.querySelector("[data-wd-step-counter]");
  const summaryHost = document.querySelector("[data-wd-summary]");
  const mobileBarTotal = document.querySelector("[data-wd-mobile-total]");
  const mobileDrawer = document.querySelector("[data-wd-mobile-drawer]");
  const mobileToggle = document.querySelector("[data-wd-mobile-toggle]");
  const mobileSheet = document.querySelector("[data-wd-mobile-summary]");

  if (!stepHost) return;

  let state = createInitialState();
  let activeHandle = null;
  let pendingLeaveRoute = null;
  let bypassBeforeUnload = false;

  // 1. Restore draft
  let restoredDraft = false;
  const savedDraft = loadDraft();
  if (savedDraft && (savedDraft.payoutAccountId || savedDraft.methodId || savedDraft.amount)) {
    state = { ...state, ...savedDraft };
    restoredDraft = true;
  }

  // 2. URL prefill (?wallet=&amount=&account=)
  const params = new URLSearchParams(window.location.search);
  const qWallet = params.get("wallet");
  const qAmount = params.get("amount");
  const qAccount = params.get("account");

  if (qWallet && store.getWallet(qWallet.toUpperCase())) {
    state.walletCode = qWallet.toUpperCase();
  }
  if (qAmount && Number.parseFloat(qAmount) > 0) {
    state.amount = String(qAmount);
  }
  if (qAccount) {
    const matchAcc = store.getPayoutAccount(qAccount);
    if (matchAcc) {
      state.selectionMode = "saved";
      state.payoutAccountId = matchAcc.id;
      state.payoutAccountSnapshot = matchAcc;
      state.methodId = matchAcc.methodId;
    }
  }

  // 3. Remembered method / default funded wallet
  if (!state.selectionMode) {
    const prefs = store.getPreferences();
    const lastAcc = prefs.lastPayoutAccountId ? store.getPayoutAccount(prefs.lastPayoutAccountId) : null;
    if (lastAcc) {
      state.selectionMode = "saved";
      state.payoutAccountId = lastAcc.id;
      state.payoutAccountSnapshot = lastAcc;
      state.methodId = lastAcc.methodId;
    }
  }

  const curWallet = store.getWallet(state.walletCode);
  if (!curWallet || Number(curWallet.balance) <= 0) {
    const firstFunded = store.getWallets().find((w) => Number(w.balance) > 0);
    if (firstFunded) state.walletCode = firstFunded.currency;
  }

  /* ------------------------------------------------------------------------
     Stepper & Sticky Withdrawal Summary Renderer
     ------------------------------------------------------------------------ */
  const renderStepper = () => {
    if (stepCounterEl) stepCounterEl.textContent = `Step ${state.step} of 4`;
    if (!stepperEl) return;
    stepperEl.innerHTML = STEPS.map((s) => {
      const done = s.id < state.step;
      const active = s.id === state.step;
      return `
        <li class="stepper__item${done ? " is-complete" : ""}${active ? " is-active" : ""}" ${active ? 'aria-current="step"' : ""}>
          <span class="stepper__dot" aria-hidden="true">${done ? "&#10003;" : s.id}</span>
          <span class="stepper__label">${s.title}</span>
        </li>
      `;
    }).join("");
  };

  const buildSummaryMarkup = () => {
    const acc =
      (state.payoutAccountId && store.getPayoutAccount(state.payoutAccountId)) ||
      state.payoutAccountSnapshot;
    const method = pm && pm.get((acc && acc.methodId) || state.methodId);

    if (!method) {
      return `<p class="wd-summary-empty">Choose where to send your money</p>`;
    }

    const amt = Number(state.amount) || 0;
    const lockedRate =
      state.walletCode !== "PKR" && state.rateLock ? state.rateLock.rate : null;
    const q = store.quoteWithdraw(state.walletCode, amt, method.id, lockedRate);
    const wallet = store.getWallet(state.walletCode);
    const curBal = wallet ? Number(wallet.balance) || 0 : 0;
    const lowAfter = amt > 0 && curBal > 0 && q.balanceAfter >= 0 && q.balanceAfter < curBal * 0.1;

    return `
      <div class="wd-summary-rows">
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Destination</span>
          <span class="wd-summary-row__v">${escapeHtml(method.name)}${acc && acc.accountMasked ? ` · <span class="wd-mono">${escapeHtml(acc.accountMasked)}</span>` : ""}</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Withdraw amount</span>
          <span class="wd-summary-row__v" data-sum-amount>${amt > 0 ? `${escapeHtml(state.walletCode)} ${fmt(q.amount, state.walletCode)}` : "—"}</span>
        </div>
        ${
          state.walletCode !== "PKR" && amt > 0
            ? `
              <div class="wd-summary-row">
                <span class="wd-summary-row__k">Exchange fee (0.25%)</span>
                <span class="wd-summary-row__v" data-sum-exfee>${escapeHtml(state.walletCode)} ${fmt(q.exchangeFee, state.walletCode)}</span>
              </div>
            `
            : ""
        }
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">
            Withdrawal fee
            <button
              type="button"
              class="help-tip-btn"
              aria-label="About withdrawal fee"
              data-tooltip="${escapeHtml(method.feeRule)}. See Help for full fee details."
              data-heuristic="H10"
            >?</button>
          </span>
          <span class="wd-summary-row__v" data-sum-wdfee>${amt > 0 ? `PKR ${fmt(q.withdrawFee, "PKR")}` : escapeHtml(method.feeRule)}</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Total from your wallet</span>
          <span class="wd-summary-row__v" data-sum-total>${amt > 0 ? `${escapeHtml(state.walletCode)} ${fmt(q.totalDebit, state.walletCode)}` : "—"}</span>
        </div>
        ${
          state.walletCode !== "PKR"
            ? `
              <div class="wd-summary-row">
                <span class="wd-summary-row__k">Rate</span>
                <span class="wd-summary-row__v">1 ${escapeHtml(state.walletCode)} = ${fmt(q.rate, "PKR")} PKR</span>
              </div>
            `
            : ""
        }
        <div class="wd-summary-row wd-summary-row--strong">
          <span class="wd-summary-row__k">You get in PKR</span>
          <span class="wd-summary-row__v" data-sum-get>${amt > 0 ? `PKR ${fmt(q.youGet, "PKR")}` : "—"}</span>
        </div>
        <div class="wd-summary-row">
          <span class="wd-summary-row__k">Arrives</span>
          <span class="wd-summary-row__v">${escapeHtml(q.speedText)}</span>
        </div>
        <div class="wd-summary-row${lowAfter ? " wd-summary-row--warn" : ""}" data-heuristic="H1">
          <span class="wd-summary-row__k">Balance after</span>
          <span class="wd-summary-row__v">${amt > 0 ? `${escapeHtml(state.walletCode)} ${fmt(Math.max(0, q.balanceAfter), state.walletCode)}` : `${escapeHtml(state.walletCode)} ${fmt(curBal, state.walletCode)}`}</span>
        </div>
      </div>

      <div class="wd-summary-breakdown" data-heuristic="H8">
        <button
          type="button"
          class="btn-link"
          style="font-size:var(--text-xs);"
          aria-expanded="${state.breakdownOpen ? "true" : "false"}"
          data-wd-toggle-breakdown
        >
          ${state.breakdownOpen ? "Hide breakdown" : "Show breakdown"}
        </button>
        <div class="wd-summary-breakdown__panel" ${state.breakdownOpen ? "" : "hidden"}>
          <span>Fee rule: ${escapeHtml(method.feeRule)}</span>
          ${state.walletCode !== "PKR" ? `<span>Exchange fee: 0.25% (minimum 0.50 in ${escapeHtml(state.walletCode)})</span>` : `<span>No exchange fee for PKR wallet withdrawals.</span>`}
          <a href="./support.html?article=withdraw-fees-timing" class="btn-link" style="font-size:var(--text-xs);" data-heuristic="H10">Read withdrawal fees &amp; timing</a>
        </div>
      </div>
    `;
  };

  const renderSummary = () => {
    const html = buildSummaryMarkup();
    if (summaryHost) {
      summaryHost.innerHTML = html;
      const toggle = summaryHost.querySelector("[data-wd-toggle-breakdown]");
      if (toggle) {
        toggle.addEventListener("click", () => {
          state.breakdownOpen = !state.breakdownOpen;
          renderSummary();
        });
      }
    }
    if (mobileDrawer) mobileDrawer.innerHTML = html;
    if (mobileBarTotal) {
      const amt = Number(state.amount) || 0;
      const method = pm && pm.get(state.methodId);
      if (!method) {
        mobileBarTotal.textContent = "Choose where to send your money";
      } else if (amt > 0) {
        const q = store.quoteWithdraw(state.walletCode, amt, method.id, state.rateLock ? state.rateLock.rate : null);
        mobileBarTotal.textContent = `You get PKR ${fmt(q.youGet, "PKR")}`;
      } else {
        mobileBarTotal.textContent = `To ${method.name}`;
      }
    }
    if (mobileSheet) mobileSheet.hidden = state.step === 4;
  };

  /* ------------------------------------------------------------------------
     Quick Add Money Modal (Preserves Withdrawal State)
     ------------------------------------------------------------------------ */
  const openAddMoneyModal = (currencyCode) => {
    const modal = document.getElementById("wd-add-money-modal");
    if (!modal || !ui || !ui.modal) return;
    const curEl = modal.querySelector("[data-wd-add-cur]");
    const input = modal.querySelector("[data-wd-add-input]");
    const errEl = modal.querySelector("[data-wd-add-err]");
    const form = modal.querySelector("[data-wd-add-form]");
    if (curEl) curEl.textContent = currencyCode;
    if (input) input.value = currencyCode === "PKR" ? "25000" : "500";
    if (errEl) errEl.hidden = true;

    const onSubmit = (e) => {
      e.preventDefault();
      const val = Number(String(input.value || "").replace(/,/g, ""));
      if (!Number.isFinite(val) || val <= 0) {
        if (errEl) {
          errEl.textContent = "Enter a positive amount to add.";
          errEl.hidden = false;
        }
        return;
      }
      store.deposit(currencyCode, val, "Quick top-up from Withdraw");
      ui.modal.close("#wd-add-money-modal");
      if (ui.toast) {
        ui.toast.show({
          title: "Money added",
          message: `${currencyCode} ${fmt(val, currencyCode)} added to your wallet.`,
          variant: "accent",
          duration: 3000,
        });
      }
      renderSummary();
    };

    if (form) {
      form.onsubmit = onSubmit;
    }
    ui.modal.open("#wd-add-money-modal");
  };

  /* ------------------------------------------------------------------------
     Step Router
     ------------------------------------------------------------------------ */
  const mountStep = (nextStep) => {
    if (activeHandle && typeof activeHandle.destroy === "function") {
      activeHandle.destroy();
      activeHandle = null;
    }
    state.step = nextStep;
    saveDraft(state);
    renderStepper();
    renderSummary();

    // Retrigger 250ms step animation
    stepHost.style.animation = "none";
    void stepHost.offsetHeight;
    stepHost.style.animation = "";

    const callbacks = {
      onStateChange: () => {
        saveDraft(state);
        renderSummary();
      },
      onNext: () => mountStep(Math.min(4, state.step + 1)),
      onBack: () => mountStep(Math.max(1, state.step - 1)),
      onJumpToStep: (target) => mountStep(target),
      onOpenAddMoney: openAddMoneyModal,
      onCompleted: (ref) => {
        state.completedRef = ref;
        clearDraft();
        mountStep(4);
      },
      onReset: () => {
        clearDraft();
        state = createInitialState();
        const firstFunded = store.getWallets().find((w) => Number(w.balance) > 0);
        if (firstFunded) state.walletCode = firstFunded.currency;
        mountStep(1);
      },
      onTryAgain: () => {
        state.idempotencyKey = null;
        state.completedRef = null;
        mountStep(2);
      },
    };

    if (state.step === 1) {
      activeHandle = renderMethodStep(stepHost, state, callbacks);
    } else if (state.step === 2) {
      activeHandle = renderAmountStep(stepHost, state, callbacks);
    } else if (state.step === 3) {
      activeHandle = renderReviewStep(stepHost, state, callbacks);
    } else {
      activeHandle = renderResultStep(stepHost, state, callbacks);
    }
  };

  // Mobile bottom summary toggle
  if (mobileToggle && mobileDrawer) {
    mobileToggle.addEventListener("click", () => {
      const open = mobileDrawer.hidden;
      mobileDrawer.hidden = !open;
      mobileToggle.setAttribute("aria-expanded", String(open));
      mobileToggle.textContent = open ? "Hide" : "Details";
    });
  }

  // Leave protection modal + beforeunload
  const leaveKeepBtn = document.querySelector("[data-wd-leave-keep]");
  const leaveSaveBtn = document.querySelector("[data-wd-leave-save]");
  const leaveDiscardBtn = document.querySelector("[data-wd-leave-discard]");

  if (leaveKeepBtn) {
    leaveKeepBtn.addEventListener("click", () => {
      pendingLeaveRoute = null;
      if (ui && ui.modal) ui.modal.close("#leave-withdraw-modal");
    });
  }
  if (leaveSaveBtn) {
    leaveSaveBtn.addEventListener("click", () => {
      saveDraft(state);
      const dest = pendingLeaveRoute;
      pendingLeaveRoute = null;
      bypassBeforeUnload = true;
      if (ui && ui.modal) ui.modal.close("#leave-withdraw-modal");
      if (dest && window.Xionex.app) window.Xionex.app.navigateTo(dest, { bypassGuard: true });
    });
  }
  if (leaveDiscardBtn) {
    leaveDiscardBtn.addEventListener("click", () => {
      clearDraft();
      const dest = pendingLeaveRoute;
      pendingLeaveRoute = null;
      bypassBeforeUnload = true;
      if (ui && ui.modal) ui.modal.close("#leave-withdraw-modal");
      if (dest && window.Xionex.app) window.Xionex.app.navigateTo(dest, { bypassGuard: true });
    });
  }

  if (window.Xionex.app && window.Xionex.app.setLeaveGuard) {
    window.Xionex.app.setLeaveGuard((route) => {
      if (!isDirty(state)) return false;
      pendingLeaveRoute = route;
      if (ui && ui.modal) ui.modal.open("#leave-withdraw-modal");
      return true;
    });
  }

  window.addEventListener("beforeunload", (e) => {
    if (bypassBeforeUnload || !isDirty(state)) return;
    e.preventDefault();
    e.returnValue = "";
  });

  // Initial skeleton (700ms, instant when reduced motion or Pause animations)
  const finishBoot = () => {
    if (skeletonEl) skeletonEl.hidden = true;
    if (workspaceEl) workspaceEl.hidden = false;
    mountStep(state.step || 1);
    if (restoredDraft && ui && ui.toast) {
      ui.toast.show({
        title: "Draft restored",
        message: "Picked up where you left off.",
        variant: "neutral",
        duration: 2800,
      });
    }
  };

  renderStepper();
  if (isMotionOff()) {
    finishBoot();
  } else {
    window.setTimeout(finishBoot, SKELETON_MS);
  }
});
