/* ==========================================================================
   Xionex Withdraw — Step 1: Payout Method & Account (/js/withdraw/methods.js)
   - Saved payout accounts first (radio-group, arrow keys, kebab remove + 6s Undo)
   - Available methods as selectable cards (JazzCash, Easypaisa, 5 PK banks)
   - Inline account form when adding a new method (holder name match check,
     mobile 03XX / IBAN PK mod-97 validation, Save switch)
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getUserDisplayName(store) {
  const sess = store && store.getSession ? store.getSession() : null;
  const raw = (sess && (sess.fullName || sess.name)) || "";
  if (!raw || raw.toLowerCase() === "demo user") return "Saad Mehmood";
  return raw;
}

function formatLastUsed(iso, store) {
  if (!iso) return "Added recently";
  return `Last used ${store && store.formatDate ? store.formatDate(iso) : iso.slice(0, 10)}`;
}

export function renderMethodStep(container, state, callbacks) {
  const store = window.Xionex && window.Xionex.store;
  const pm = window.Xionex && window.Xionex.payoutMethods;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !pm) return { destroy() {} };

  const xionexName = getUserDisplayName(store);
  let touched = { holderName: false, accountNumber: false };
  let submitAttempted = false;
  let unsub = null;

  if (!state.newAccountDraft) {
    state.newAccountDraft = {
      holderName: xionexName,
      accountNumber: "",
      saveForNext: true,
    };
  }
  if (!state.newAccountDraft.holderName) {
    state.newAccountDraft.holderName = xionexName;
  }

  const getSelectedMethod = () => {
    if (state.selectionMode === "saved" && state.payoutAccountId) {
      const acc = store.getPayoutAccount(state.payoutAccountId);
      if (acc) return pm.get(acc.methodId);
    }
    return state.methodId ? pm.get(state.methodId) : null;
  };

  const validateNewForm = () => {
    const method = state.methodId ? pm.get(state.methodId) : null;
    if (!method) {
      return { valid: false, holderErr: "", holderWarn: "", accErr: "", accRes: null };
    }
    const holder = String(state.newAccountDraft.holderName || "").trim();
    let holderErr = "";
    let holderWarn = "";
    if (holder.length < 2) {
      holderErr = "Enter the account holder's full name (at least 2 characters).";
    } else if (holder.toLowerCase() !== xionexName.toLowerCase()) {
      holderWarn = `This doesn't match your Xionex name (${xionexName}). Payouts to a different name may be rejected — update the name to match your account.`;
    }

    const accRes = method.validator(state.newAccountDraft.accountNumber || "");
    const accErr = accRes.valid ? "" : accRes.error;
    return {
      valid: !holderErr && accRes.valid,
      holderErr,
      holderWarn,
      accErr,
      accRes,
    };
  };

  const canContinue = () => {
    if (state.selectionMode === "saved" && state.payoutAccountId) {
      return Boolean(store.getPayoutAccount(state.payoutAccountId));
    }
    if (state.selectionMode === "new" && state.methodId) {
      return validateNewForm().valid;
    }
    return false;
  };

  const getDisabledReason = () => {
    if (!state.selectionMode || (!state.payoutAccountId && !state.methodId)) {
      return "Select a saved account or choose a payout method above.";
    }
    if (state.selectionMode === "new") {
      const v = validateNewForm();
      if (v.holderErr) return v.holderErr;
      if (v.accErr) return v.accErr;
    }
    return "";
  };

  const handleContinue = () => {
    submitAttempted = true;
    if (state.selectionMode === "saved" && state.payoutAccountId) {
      const acc = store.getPayoutAccount(state.payoutAccountId);
      if (!acc) return;
      state.methodId = acc.methodId;
      state.payoutAccountSnapshot = acc;
      callbacks.onStateChange();
      callbacks.onNext();
      return;
    }

    if (state.selectionMode === "new" && state.methodId) {
      const method = pm.get(state.methodId);
      const v = validateNewForm();
      if (!v.valid || !method) {
        touched.holderName = true;
        touched.accountNumber = true;
        render(false);
        const firstErr = container.querySelector('[aria-invalid="true"]');
        if (firstErr) firstErr.focus();
        return;
      }

      const holderName = String(state.newAccountDraft.holderName || "").trim();
      const accountMasked = v.accRes.masked;
      const accountFull = pm.hashAccountNumber(v.accRes.normalized);

      if (state.newAccountDraft.saveForNext) {
        const saved = store.addPayoutAccount({
          methodId: method.id,
          holderName,
          accountMasked,
          accountFull,
        });
        if (saved) {
          state.selectionMode = "saved";
          state.payoutAccountId = saved.id;
          state.payoutAccountSnapshot = saved;
        }
      } else {
        state.payoutAccountId = null;
        state.payoutAccountSnapshot = {
          id: null,
          methodId: method.id,
          holderName,
          accountMasked,
          accountFull,
        };
      }

      callbacks.onStateChange();
      callbacks.onNext();
    }
  };

  const render = (focusHeading = false) => {
    const savedAccounts = store.getPayoutAccounts();
    const methods = pm.getAll();
    const selectedMethod = state.selectionMode === "new" ? pm.get(state.methodId) : null;
    const validation = state.selectionMode === "new" ? validateNewForm() : null;
    const showHolderErr = Boolean(validation && validation.holderErr && (touched.holderName || submitAttempted));
    const showAccErr = Boolean(validation && validation.accErr && (touched.accountNumber || submitAttempted));
    const showHolderWarn = Boolean(validation && !showHolderErr && validation.holderWarn);
    const ready = canContinue();
    const reason = ready ? "" : getDisabledReason();

    container.innerHTML = `
      <h2 class="wd-step-heading" tabindex="-1" data-step-heading>Where should we send your money?</h2>
      <p class="wd-step-sub">Choose a saved account or add a Pakistani mobile wallet or bank account.</p>

      ${
        savedAccounts.length > 0
          ? `
            <div data-heuristic="H6">
              <h3 class="wd-group-title">Saved accounts</h3>
              <div class="wd-saved-list" role="radiogroup" aria-label="Saved payout accounts" data-saved-radiogroup>
                ${savedAccounts
                  .map((acc) => {
                    const m = pm.get(acc.methodId);
                    const isSel = state.selectionMode === "saved" && state.payoutAccountId === acc.id;
                    return `
                      <div
                        class="wd-saved-card${isSel ? " is-selected" : ""}"
                        role="radio"
                        aria-checked="${isSel}"
                        tabindex="${isSel ? "0" : "-1"}"
                        data-saved-acc="${escapeHtml(acc.id)}"
                      >
                        <div class="wd-saved-card__left">
                          ${m ? m.badgeSvg : ""}
                          <div class="wd-saved-card__meta">
                            <span class="wd-saved-card__name">${escapeHtml(m ? m.name : acc.methodId)} &middot; ${escapeHtml(acc.holderName)}</span>
                            <span class="wd-saved-card__sub">
                              <span class="wd-mono" data-heuristic="H2">${escapeHtml(acc.accountMasked)}</span>
                              <span aria-hidden="true">&middot;</span>
                              <span>${escapeHtml(formatLastUsed(acc.lastUsedAt, store))}</span>
                            </span>
                          </div>
                        </div>
                        <div class="wd-saved-card__actions">
                          <button
                            type="button"
                            class="wd-kebab-btn"
                            aria-label="Remove ${escapeHtml(m ? m.name : acc.methodId)} ${escapeHtml(acc.accountMasked)}"
                            data-remove-acc="${escapeHtml(acc.id)}"
                            data-tooltip="Remove saved account"
                            data-heuristic="H3"
                          >
                            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.5" fill="currentColor"></circle>
                              <circle cx="12" cy="12" r="1.5" fill="currentColor"></circle>
                              <circle cx="12" cy="19" r="1.5" fill="currentColor"></circle>
                            </svg>
                          </button>
                        </div>
                      </div>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `
          : ""
      }

      <div data-heuristic="H6">
        <h3 class="wd-group-title">Add a payout method</h3>
        <div class="wd-methods-grid" role="radiogroup" aria-label="Available payout methods" data-methods-radiogroup>
          ${methods
            .map((m) => {
              const isSel = state.selectionMode === "new" && state.methodId === m.id;
              return `
                <button
                  type="button"
                  class="wd-method-card${isSel ? " is-selected" : ""}"
                  role="radio"
                  aria-checked="${isSel}"
                  data-method-card="${escapeHtml(m.id)}"
                >
                  ${m.badgeSvg}
                  <span class="wd-method-card__body">
                    <span class="wd-method-card__name">${escapeHtml(m.name)}</span>
                    <span class="wd-method-card__rule">${escapeHtml(m.feeRule)} &middot; ${escapeHtml(m.speedText)}</span>
                  </span>
                </button>
              `;
            })
            .join("")}
        </div>
      </div>

      ${
        selectedMethod
          ? `
            <div class="wd-inline-form" data-inline-method-form data-heuristic="H5">
              <h3 class="wd-inline-form__title">${escapeHtml(selectedMethod.name)} details</h3>

              <div class="field">
                <label for="wd-holder-name" class="field__label">
                  <span>Account holder name</span>
                </label>
                <input
                  id="wd-holder-name"
                  type="text"
                  class="input${showHolderErr ? " is-error" : ""}"
                  value="${escapeHtml(state.newAccountDraft.holderName || "")}"
                  autocomplete="name"
                  aria-invalid="${showHolderErr ? "true" : "false"}"
                  data-wd-holder
                >
                <p class="wd-field-hint">Must match your Xionex account name (${escapeHtml(xionexName)}) so payouts aren't returned.</p>
                ${
                  showHolderErr
                    ? `<p class="wd-field-err" role="alert" data-heuristic="H9"><span>${escapeHtml(validation.holderErr)}</span></p>`
                    : ""
                }
                ${
                  showHolderWarn
                    ? `<p class="wd-field-warn" role="status" data-heuristic="H5"><span>${escapeHtml(validation.holderWarn)}</span></p>`
                    : ""
                }
              </div>

              <div class="field">
                <label for="wd-account-num" class="field__label">
                  <span>${escapeHtml(selectedMethod.accountLabel)}</span>
                </label>
                <input
                  id="wd-account-num"
                  type="text"
                  class="input wd-mono${showAccErr ? " is-error" : ""}"
                  inputmode="${selectedMethod.type === "mobile" ? "numeric" : "text"}"
                  placeholder="${escapeHtml(selectedMethod.placeholder)}"
                  value="${escapeHtml(state.newAccountDraft.accountNumber || "")}"
                  autocomplete="off"
                  spellcheck="false"
                  aria-invalid="${showAccErr ? "true" : "false"}"
                  data-wd-account
                >
                <p class="wd-field-hint">${escapeHtml(selectedMethod.hint)}</p>
                ${
                  showAccErr
                    ? `
                      <p class="wd-field-err" role="alert" data-heuristic="H9">
                        <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;margin-top:1px;">
                          <circle cx="12" cy="12" r="9"></circle>
                          <path d="M12 8v4"></path>
                          <path d="M12 16h.01"></path>
                        </svg>
                        <span>${escapeHtml(validation.accErr)}</span>
                      </p>
                    `
                    : ""
                }
              </div>

              <div class="wd-switch-row">
                <label for="wd-save-switch" style="font-size: var(--text-sm); color: var(--color-text); cursor: pointer;">
                  Save for next time
                </label>
                <button
                  id="wd-save-switch"
                  type="button"
                  role="switch"
                  class="switch"
                  aria-checked="${state.newAccountDraft.saveForNext ? "true" : "false"}"
                  data-wd-save-switch
                  data-heuristic="H4"
                >
                  <span class="switch__thumb"></span>
                </button>
              </div>
            </div>
          `
          : ""
      }

      <div class="wd-step-footer">
        <div>
          ${reason ? `<p class="wd-disabled-reason" data-heuristic="H5">${escapeHtml(reason)}</p>` : ""}
        </div>
        <button
          type="button"
          class="btn btn--primary"
          ${ready ? "" : "disabled"}
          data-step1-continue
          data-heuristic="H5"
        >
          Continue
        </button>
      </div>
    `;

    // Ensure at least first saved radio is tabbable if none selected
    const savedRadios = Array.from(container.querySelectorAll("[data-saved-acc]"));
    if (savedRadios.length && !savedRadios.some((el) => el.getAttribute("tabindex") === "0")) {
      savedRadios[0].setAttribute("tabindex", "0");
    }

    // Bind saved account selection + arrow keys
    const savedGroup = container.querySelector("[data-saved-radiogroup]");
    if (savedGroup) {
      savedRadios.forEach((el, idx) => {
        const selectSaved = () => {
          const id = el.getAttribute("data-saved-acc");
          const acc = store.getPayoutAccount(id);
          if (!acc) return;
          state.selectionMode = "saved";
          state.payoutAccountId = acc.id;
          state.payoutAccountSnapshot = acc;
          state.methodId = acc.methodId;
          callbacks.onStateChange();
          render(false);
        };

        el.addEventListener("click", (e) => {
          if (e.target.closest("[data-remove-acc]")) return;
          selectSaved();
        });

        el.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowRight") {
            e.preventDefault();
            const next = savedRadios[(idx + 1) % savedRadios.length];
            next.click();
            next.focus();
          } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
            e.preventDefault();
            const prev = savedRadios[(idx - 1 + savedRadios.length) % savedRadios.length];
            prev.click();
            prev.focus();
          } else if (e.key === " " || e.key === "Enter") {
            if (e.target.closest("[data-remove-acc]")) return;
            e.preventDefault();
            selectSaved();
          }
        });
      });
    }

    // Bind kebab remove with 6s Undo toast
    container.querySelectorAll("[data-remove-acc]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-remove-acc");
        const removed = store.removePayoutAccount(id);
        if (!removed) return;
        if (state.payoutAccountId === id) {
          state.payoutAccountId = null;
          state.payoutAccountSnapshot = null;
          state.selectionMode = null;
        }
        callbacks.onStateChange();
        render(false);

        if (ui && ui.toast) {
          const m = pm.get(removed.methodId);
          ui.toast.show({
            title: "Saved account removed",
            message: `${m ? m.name : removed.methodId} (${removed.accountMasked}) removed.`,
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              store.restorePayoutAccount(removed);
              state.selectionMode = "saved";
              state.payoutAccountId = removed.id;
              state.payoutAccountSnapshot = removed;
              state.methodId = removed.methodId;
              callbacks.onStateChange();
              render(false);
            },
          });
        }
      });
    });

    // Bind new method cards
    container.querySelectorAll("[data-method-card]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMethodId = btn.getAttribute("data-method-card");
        const changed = state.methodId !== nextMethodId || state.selectionMode !== "new";
        state.selectionMode = "new";
        state.payoutAccountId = null;
        state.payoutAccountSnapshot = null;
        state.methodId = nextMethodId;
        if (changed) {
          state.newAccountDraft.accountNumber = "";
          touched = { holderName: false, accountNumber: false };
          submitAttempted = false;
        }
        callbacks.onStateChange();
        render(false);
        const accInput = container.querySelector("[data-wd-account]");
        if (accInput) accInput.focus();
      });
    });

    // Bind inline form inputs
    const holderInput = container.querySelector("[data-wd-holder]");
    if (holderInput) {
      holderInput.addEventListener("input", () => {
        state.newAccountDraft.holderName = holderInput.value;
        callbacks.onStateChange();
        const contBtn = container.querySelector("[data-step1-continue]");
        if (contBtn) contBtn.disabled = !canContinue();
      });
      holderInput.addEventListener("blur", () => {
        touched.holderName = true;
        render(false);
      });
    }

    const accInput = container.querySelector("[data-wd-account]");
    if (accInput && selectedMethod) {
      accInput.addEventListener("input", () => {
        const formatted = selectedMethod.format(accInput.value);
        if (accInput.value !== formatted) {
          accInput.value = formatted;
        }
        state.newAccountDraft.accountNumber = formatted;
        callbacks.onStateChange();
        const contBtn = container.querySelector("[data-step1-continue]");
        if (contBtn) contBtn.disabled = !canContinue();
      });
      accInput.addEventListener("blur", () => {
        touched.accountNumber = true;
        render(false);
      });
      accInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handleContinue();
        }
      });
    }

    const saveSwitch = container.querySelector("[data-wd-save-switch]");
    if (saveSwitch) {
      saveSwitch.addEventListener("click", () => {
        state.newAccountDraft.saveForNext = !state.newAccountDraft.saveForNext;
        saveSwitch.setAttribute("aria-checked", String(state.newAccountDraft.saveForNext));
        callbacks.onStateChange();
      });
    }

    const contBtn = container.querySelector("[data-step1-continue]");
    if (contBtn) {
      contBtn.addEventListener("click", handleContinue);
    }

    if (focusHeading) {
      const h = container.querySelector("[data-step-heading]");
      if (h) h.focus();
    }
  };

  render(true);

  if (store && store.subscribe) {
    unsub = store.subscribe((ev) => {
      if (ev && ev.reason === "payout-accounts") render(false);
    });
  }

  return {
    destroy() {
      if (unsub) unsub();
    },
  };
}
