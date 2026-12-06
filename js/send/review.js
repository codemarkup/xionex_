/* ==========================================================================
   Xionex Send Money — Step 3: Review & 10-Second Undo Window
   (/js/send/review.js — ES Module)
   - 3 grouped sections with "Edit" links (Recipient, Amount and fee, Details)
   - Recipient echo: "You're sending PKR 500.00 to Bilal Ahmed (•••• 3456, UAE)"
   - Live rate-lock countdown; expired banner "The rate expired. [Refresh rate]"
   - 6-digit Security Code (6 separate IBM Plex Mono boxes, auto-advance,
     backspace, paste, demo toast, 3-attempt -> 30s lock, 30s Resend code, never stored)
   - Primary CTA "Send <CUR> <AMT>" (no confirmation checkbox)
   - 10-second Undo window bar (nothing written to store until timer finishes;
     Esc focuses Undo; Undo returns to Review with toast)
   ========================================================================== */

import { escapeHtml, getCountry } from "./validators.js";

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function formatTimer(secs) {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function generateDemoCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export function renderReviewStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const recipient = state.recipientSnapshot || (store && store.getRecipient(state.recipientId));
  const receiveCurrency = state.receiveCurrency || (recipient && recipient.currency) || "PKR";

  if (!state.idempotencyKey) {
    state.idempotencyKey = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // Security code lives ONLY in memory — never written to sessionStorage/localStorage
  let activeCode = generateDemoCode();
  let wrongAttempts = 0;
  let lockUntil = 0;
  let resendAvailableAt = Date.now() + 30 * 1000;
  let otpError = "";
  let undoActive = false;
  let undoTimer = null;
  let undoBarEl = null;
  let tickInterval = null;
  let isFirstRender = true;

  const showDemoCodeToast = () => {
    if (ui && ui.toast) {
      ui.toast.show({
        title: `Demo code: ${activeCode}`,
        message: "Enter this 6-digit security code to confirm your demo transfer.",
        variant: "accent",
        duration: 8000,
      });
    }
  };

  showDemoCodeToast();

  const getQuote = () =>
    store
      ? store.quote(
          state.walletCode,
          receiveCurrency,
          Number(state.amount) || 0,
          recipient ? recipient.type : "wallet"
        )
      : null;

  const clearUndoBar = () => {
    undoActive = false;
    if (undoTimer) {
      window.clearInterval(undoTimer);
      undoTimer = null;
    }
    if (undoBarEl) {
      undoBarEl.remove();
      undoBarEl = null;
    }
    document.removeEventListener("keydown", handleUndoKeydown, true);
  };

  const handleUndoKeydown = (event) => {
    if (!undoActive) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      const undoBtn = undoBarEl && undoBarEl.querySelector("[data-undo-send]");
      if (undoBtn) undoBtn.focus();
    }
  };

  const startUndoWindow = (q) => {
    if (undoActive || !store) return;
    undoActive = true;

    const sendBtn = container.querySelector("[data-step3-send]");
    if (sendBtn) sendBtn.disabled = true;

    const amtLabel = `${state.walletCode} ${fmt(q.youSend, state.walletCode)}`;
    const recName = recipient ? recipient.name : "Recipient";

    undoBarEl = document.createElement("div");
    undoBarEl.className = "undo-bar";
    undoBarEl.setAttribute("role", "status");
    undoBarEl.setAttribute("aria-live", "polite");
    undoBarEl.setAttribute("data-heuristic", "H3");
    undoBarEl.innerHTML = `
      <div class="undo-bar__inner">
        <span class="undo-bar__text num">Sending ${escapeHtml(amtLabel)} to ${escapeHtml(recName)}&hellip;</span>
        <button type="button" class="btn btn--secondary btn--sm" data-undo-send>Undo</button>
      </div>
      <div class="undo-bar__track" aria-hidden="true">
        <div class="undo-bar__fill" data-undo-fill></div>
      </div>
    `;

    document.body.appendChild(undoBarEl);
    document.addEventListener("keydown", handleUndoKeydown, true);

    const undoBtn = undoBarEl.querySelector("[data-undo-send]");
    const fillEl = undoBarEl.querySelector("[data-undo-fill]");

    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        clearUndoBar();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Transfer cancelled. Nothing was sent.",
            message: "All your transfer details are still intact.",
            variant: "neutral",
            duration: 3600,
          });
        }
        render();
      });
    }

    const totalMs = 10000;
    const startedAt = Date.now();

    undoTimer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const ratio = Math.max(0, 1 - elapsed / totalMs);
      if (fillEl) fillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;

      if (elapsed >= totalMs) {
        clearUndoBar();
        // BACKEND HOOK
        if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
          state.idempotencyKey = state.idempotencyKey || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
          const forceFail = new URLSearchParams(window.location.search).get("debug") === "fail";
          window.XionexBackend.money.sendTransfer({
            from: state.walletCode,
            amount: q.youSend,
            recipientXid: recipient && recipient.xionexId ? recipient.xionexId : null,
            recipientName: recipient ? recipient.name : "",
            receiveCurrency,
            rate: state.walletCode !== receiveCurrency ? (state.rateLock ? state.rateLock.rate : q.midRate) : null,
            note: state.note || "",
            key: state.idempotencyKey,
            forceFail,
          }).then((res) => {
            if (!res || !res.ok || !res.transaction) {
              if (res && res.code === "network_error") window.XionexBackend.money.getWallets();
              otpError = (res && res.error) || "Could not complete transfer.";
              render();
              return;
            }
            state.completedRef = res.transaction.ref;
            callbacks.onSuccess(res.transaction);
          });
          return;
        }
        const res = store.sendTransfer({
          walletCode: state.walletCode,
          amount: q.youSend,
          recipientId: state.recipientId,
          recipientSnapshot: recipient,
          receiveCurrency,
          rate: state.rateLock ? state.rateLock.rate : q.midRate,
          fee: q.fee,
          note: state.note,
          purpose: state.purpose,
          idempotencyKey: state.idempotencyKey,
        });

        if (!res.ok) {
          otpError = res.error || "Could not complete transfer.";
          render();
          return;
        }

        state.completedRef = res.transaction.ref;
        callbacks.onSuccess(res.transaction);
      }
    }, 100);
  };

  const render = () => {
    const q = getQuote();
    const lock = state.rateLock || (store && store.lockRate(state.walletCode, receiveCurrency));
    state.rateLock = lock;

    const rateSecs = lock ? Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000)) : 0;
    const rateExpired = state.walletCode !== receiveCurrency && rateSecs <= 0;
    const lockSecs = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
    const isLocked = lockSecs > 0;
    const resendSecs = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));

    const countryName = recipient ? getCountry(recipient.country).name : "";
    const sendLabel = `${state.walletCode} ${fmt(q ? q.youSend : 0, state.walletCode)}`;

    const enterCls = isFirstRender ? " send-step-enter" : "";
    isFirstRender = false;

    container.innerHTML = `
      <div class="send-step-stage${enterCls}">
        <h2 class="send-step-heading" tabindex="-1">Review and confirm</h2>

        <!-- Recipient Echo (H2, H5) -->
        <p class="review-echo num" data-heuristic="H5">
          You're sending <strong>${escapeHtml(sendLabel)}</strong> to
          <strong>${escapeHtml(recipient ? recipient.name : "Recipient")}</strong>
          (${
            recipient && recipient.xionexId
              ? `<span class="code">${escapeHtml(recipient.xionexId)}</span>`
              : `<span class="code">${escapeHtml(recipient ? recipient.accountMasked : "•••• 0000")}</span>${countryName ? `, ${escapeHtml(countryName)}` : ""}`
          }).
        </p>

        <!-- Rate Lock Status or Expired Banner (H1, H5, H9) -->
        ${
          rateExpired
            ? `
              <div class="alert-banner" role="alert" data-heuristic="H9">
                <div class="alert-banner__body">
                  <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                    <path d="M12 8v4"></path>
                    <path d="M12 16h.01"></path>
                  </svg>
                  <span>The rate expired. Refresh to lock a fresh mid-market rate before sending.</span>
                </div>
                <button type="button" class="btn btn--secondary btn--sm" data-review-refresh data-heuristic="H3">Refresh rate</button>
              </div>
            `
            : state.walletCode !== receiveCurrency
            ? `
              <div class="rate-bridge" data-heuristic="H1">
                <span class="num">1 ${escapeHtml(state.walletCode)} = ${window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(lock.rate) : lock.rate} ${escapeHtml(receiveCurrency)}</span>
                <span class="num" data-review-lock-secs>Rate locked for ${formatTimer(rateSecs)}</span>
              </div>
            `
            : ""
        }

        <!-- Section 1: Recipient -->
        <section class="review-section" aria-label="Recipient details">
          <div class="review-section__head">
            <h3 class="eyebrow">Recipient</h3>
            <button type="button" class="review-edit-btn" data-edit-step="1" data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">Name</span>
              <span class="send-summary__val">${escapeHtml(recipient ? recipient.name : "—")}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Account</span>
              <span class="send-summary__val">
                ${escapeHtml(recipient && recipient.type === "bank" ? recipient.bankName || "Bank account" : "Xionex wallet")}
                &middot; <span class="code" data-heuristic="H2">${escapeHtml(recipient ? recipient.accountMasked : "•••• 0000")}</span>
              </span>
            </div>
          </div>
        </section>

        <!-- Section 2: Amount and fee -->
        <section class="review-section" aria-label="Amount and fee details">
          <div class="review-section__head">
            <h3 class="eyebrow">Amount and fee</h3>
            <button type="button" class="review-edit-btn" data-edit-step="2" data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">You send</span>
              <span class="send-summary__val num">${escapeHtml(sendLabel)}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Fee</span>
              <span class="send-summary__val num">${q && q.fee === 0 ? "Free (0.00)" : `${escapeHtml(state.walletCode)} ${escapeHtml(fmt(q ? q.fee : 0, state.walletCode))}`}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Total to pay</span>
              <span class="send-summary__total-val num">${escapeHtml(state.walletCode)} ${escapeHtml(fmt(q ? q.total : 0, state.walletCode))}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">They get</span>
              <span class="send-summary__val num" style="color:var(--color-accent); font-weight:600;">
                ${escapeHtml(receiveCurrency)} ${escapeHtml(fmt(q ? q.theyGet : 0, receiveCurrency))}
              </span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Arrives</span>
              <span class="send-summary__val">${escapeHtml(q ? q.deliveryEstimate : "In minutes")}</span>
            </div>
          </div>
        </section>

        <!-- Section 3: Details -->
        <section class="review-section" aria-label="Transfer details">
          <div class="review-section__head">
            <h3 class="eyebrow">Details</h3>
            <button type="button" class="review-edit-btn" data-edit-details data-heuristic="H3">Edit</button>
          </div>
          <div class="send-summary__list">
            <div class="send-summary__row">
              <span class="send-summary__label">Purpose</span>
              <span class="send-summary__val">${escapeHtml(state.purpose || "Family support")}</span>
            </div>
            <div class="send-summary__row">
              <span class="send-summary__label">Note</span>
              <span class="send-summary__val">${state.note ? escapeHtml(state.note) : "None"}</span>
            </div>
          </div>
        </section>

        <!-- 6-Digit Security Code (IBM Plex Mono, never stored — H5, H9, H10) -->
        <div class="otp-block" data-heuristic="H5">
          <div class="otp-block__head">
            <label for="otp-0" class="eyebrow">Security code</label>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              style="min-height:28px; padding:0 8px;"
              data-resend-code
              ${resendSecs > 0 ? "disabled" : ""}
            >
              ${resendSecs > 0 ? `Resend code (${resendSecs}s)` : "Resend code"}
            </button>
          </div>
          <p class="text-muted" style="font-size:var(--type-caption);" data-heuristic="H10">
            Enter the 6-digit code shown in the demo toast to authorise this transfer.
          </p>

          <div class="otp-group" role="group" aria-label="6-digit security code" data-otp-group>
            ${[0, 1, 2, 3, 4, 5]
              .map(
                (i) => `
                  <input
                    id="otp-${i}"
                    type="text"
                    class="otp-box${otpError ? " is-error" : ""}"
                    inputmode="numeric"
                    maxlength="1"
                    autocomplete="${i === 0 ? "one-time-code" : "off"}"
                    aria-label="Digit ${i + 1} of 6"
                    data-otp-idx="${i}"
                    ${isLocked || undoActive ? "disabled" : ""}
                  >
                `
              )
              .join("")}
          </div>

          <p class="field__feedback field__feedback--error" role="alert" data-otp-error data-heuristic="H9" ${otpError || isLocked ? "" : "hidden"}>
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"></circle>
              <path d="M12 8v4"></path>
              <path d="M12 16h.01"></path>
            </svg>
            <span data-otp-error-text>${escapeHtml(isLocked ? `Too many wrong codes. Transfer locked for ${lockSecs}s.` : otpError)}</span>
          </p>
        </div>

        <!-- Primary Action: "Send <CUR> <AMT>" + Secondary "Back" (NO confirm checkbox) -->
        <div class="send-actions">
          <button type="button" class="btn btn--ghost" data-step3-back data-heuristic="H3" ${undoActive ? "disabled" : ""}>
            Back
          </button>
          <button
            type="button"
            class="btn btn--primary"
            data-step3-send
            data-heuristic="H5"
            ${rateExpired || isLocked || undoActive ? "disabled" : ""}
          >
            Send ${escapeHtml(sendLabel)}
          </button>
        </div>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    const boxes = Array.from(container.querySelectorAll("[data-otp-idx]"));

    const getEnteredCode = () => boxes.map((b) => b.value.trim()).join("");

    boxes.forEach((box, idx) => {
      box.addEventListener("input", () => {
        const digit = box.value.replace(/\D/g, "").slice(-1);
        box.value = digit;
        if (digit && idx < boxes.length - 1) boxes[idx + 1].focus();
        if (otpError) {
          otpError = "";
          boxes.forEach((b) => b.classList.remove("is-error"));
          const err = container.querySelector("[data-otp-error]");
          if (err && Date.now() >= lockUntil) err.hidden = true;
        }
      });

      box.addEventListener("keydown", (event) => {
        if (event.key === "Backspace" && !box.value && idx > 0) {
          boxes[idx - 1].focus();
          boxes[idx - 1].value = "";
        } else if (event.key === "ArrowLeft" && idx > 0) {
          event.preventDefault();
          boxes[idx - 1].focus();
        } else if (event.key === "ArrowRight" && idx < boxes.length - 1) {
          event.preventDefault();
          boxes[idx + 1].focus();
        } else if (event.key === "Enter") {
          event.preventDefault();
          const sendBtn = container.querySelector("[data-step3-send]");
          if (sendBtn && !sendBtn.disabled) sendBtn.click();
        }
      });

      box.addEventListener("paste", (event) => {
        event.preventDefault();
        const pasted = (event.clipboardData || window.clipboardData)
          .getData("text")
          .replace(/\D/g, "")
          .slice(0, 6);
        if (!pasted) return;
        pasted.split("").forEach((d, i) => {
          if (boxes[i]) boxes[i].value = d;
        });
        const focusIdx = Math.min(pasted.length, boxes.length - 1);
        if (boxes[focusIdx]) boxes[focusIdx].focus();
      });
    });

    container.querySelectorAll("[data-edit-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const stepNum = Number(btn.getAttribute("data-edit-step"));
        if (callbacks.onEditStep) callbacks.onEditStep(stepNum);
      });
    });

    const editDetailsBtn = container.querySelector("[data-edit-details]");
    if (editDetailsBtn) {
      editDetailsBtn.addEventListener("click", () => {
        state.moreOptionsOpen = true;
        if (callbacks.onEditStep) callbacks.onEditStep(2);
      });
    }

    const refreshBtn = container.querySelector("[data-review-refresh]");
    if (refreshBtn && store) {
      refreshBtn.addEventListener("click", () => {
        state.rateLock = store.lockRate(state.walletCode, receiveCurrency);
        callbacks.onStateChange();
        render();
      });
    }

    const resendBtn = container.querySelector("[data-resend-code]");
    if (resendBtn) {
      resendBtn.addEventListener("click", () => {
        if (Date.now() < resendAvailableAt) return;
        activeCode = generateDemoCode();
        resendAvailableAt = Date.now() + 30 * 1000;
        wrongAttempts = 0;
        otpError = "";
        showDemoCodeToast();
        render();
      });
    }

    const backBtn = container.querySelector("[data-step3-back]");
    if (backBtn) backBtn.addEventListener("click", () => callbacks.onBack());

    const sendBtn = container.querySelector("[data-step3-send]");
    if (sendBtn) {
      sendBtn.addEventListener("click", () => {
        if (undoActive || Date.now() < lockUntil) return;
        const lock = state.rateLock;
        if (state.walletCode !== receiveCurrency && (!lock || Date.now() >= lock.expiresAt)) {
          render();
          return;
        }

        const entered = getEnteredCode();
        if (entered.length < 6) {
          otpError = "Enter all 6 digits of the security code.";
          render();
          const firstEmpty = container.querySelectorAll("[data-otp-idx]")[entered.length];
          if (firstEmpty) firstEmpty.focus();
          return;
        }

        if (entered !== activeCode) {
          wrongAttempts += 1;
          if (wrongAttempts >= 3) {
            lockUntil = Date.now() + 30 * 1000;
            wrongAttempts = 0;
            otpError = "Too many wrong codes. Transfer locked for 30s.";
          } else {
            const left = 3 - wrongAttempts;
            otpError = `That code isn't right. ${left} ${left === 1 ? "attempt" : "attempts"} left.`;
          }
          render();
          const firstBox = container.querySelector("#otp-0");
          if (firstBox && !firstBox.disabled) firstBox.focus();
          return;
        }

        const q = getQuote();
        if (q) startUndoWindow(q);
      });
    }
  };

  render();

  tickInterval = window.setInterval(() => {
    // Rate lock countdown
    const lock = state.rateLock;
    if (lock && state.walletCode !== receiveCurrency) {
      const secs = Math.max(0, Math.ceil((lock.expiresAt - Date.now()) / 1000));
      const el = container.querySelector("[data-review-lock-secs]");
      if (el && secs > 0) el.textContent = `Rate locked for ${formatTimer(secs)}`;
      else if (secs <= 0 && el) render();
    }

    // Resend timer
    const resendBtn = container.querySelector("[data-resend-code]");
    if (resendBtn) {
      const rSecs = Math.max(0, Math.ceil((resendAvailableAt - Date.now()) / 1000));
      if (rSecs > 0) {
        resendBtn.disabled = true;
        resendBtn.textContent = `Resend code (${rSecs}s)`;
      } else if (resendBtn.disabled) {
        resendBtn.disabled = false;
        resendBtn.textContent = "Resend code";
      }
    }

    // 30s wrong-code lockout countdown
    if (lockUntil > 0) {
      const lSecs = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
      const errText = container.querySelector("[data-otp-error-text]");
      if (lSecs > 0 && errText) {
        errText.textContent = `Too many wrong codes. Transfer locked for ${lSecs}s.`;
      } else if (lSecs <= 0) {
        lockUntil = 0;
        otpError = "";
        render();
      }
    }
  }, 1000);

  return {
    destroy() {
      clearUndoBar();
      if (tickInterval) window.clearInterval(tickInterval);
    },
  };
}
