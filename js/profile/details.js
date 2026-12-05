/* ==========================================================================
   Xionex Profile — Personal Details Section (/js/profile/details.js)
   - Inline row editing (only ONE row open at a time — H8)
   - Full name, Email, Phone (+92 flag, 3XX XXXXXXX), CNIC (masked + 15s Show
     behind password modal), Date of birth (18+ cap), Gender (no default +
     "Prefer not to say"), Country (searchable select)
   - Shared validators & masks (/js/shared/validators.js, /js/shared/mask.js)
   - Email & Phone changes: password re-auth -> 6-digit code modal (demo toast,
     30s Resend, "Pending verification" until confirmed)
   - Saving… -> "Saved 4 Dec 2026, 3:30 pm" (3s) + 6s Undo toast
   - ?debug=savefail keeps typed values: "Couldn't save. Your changes are kept. [Retry]"
   - "Why we ask for this" hint + tooltip under CNIC and Date of birth
   ========================================================================== */

import {
  COUNTRIES,
  formatPkPhone,
  validatePkPhone,
  formatCnic,
  validateCnic,
  validateEmail,
  validateFullName,
  getMaxDobDate,
  validateDob,
} from "../shared/validators.js";
import { maskCnic } from "../shared/mask.js";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSaveFailDebug() {
  try {
    return new URLSearchParams(window.location.search).getAll("debug").includes("savefail");
  } catch {
    return false;
  }
}

export function renderDetailsSection(container, helpers = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const pkFlag =
    window.Xionex && window.Xionex.currencies && window.Xionex.currencies.get("PKR")
      ? window.Xionex.currencies.get("PKR").flag
      : "";

  let editingRow = null; // "fullName" | "email" | "phone" | "cnic" | "dob" | "gender" | "country" | null
  let draftVal = "";
  let countryQuery = "";
  let touched = false;
  let fieldError = "";
  let saving = false;
  let saveFailMsg = "";
  let savedBanner = {}; // { [rowKey]: "Saved 4 Dec 2026, 3:30 pm" }
  let cnicRevealSecs = 0;
  let cnicTimer = null;

  const clearCnicTimer = () => {
    if (cnicTimer) {
      window.clearInterval(cnicTimer);
      cnicTimer = null;
    }
    cnicRevealSecs = 0;
  };

  const startCnicReveal = () => {
    clearCnicTimer();
    cnicRevealSecs = 15;
    render();
    cnicTimer = window.setInterval(() => {
      cnicRevealSecs -= 1;
      const el = container.querySelector("[data-cnic-countdown]");
      if (cnicRevealSecs <= 0) {
        clearCnicTimer();
        render();
      } else if (el) {
        el.textContent = `Hiding in ${cnicRevealSecs}s`;
      }
    }, 1000);
  };

  const validateDraft = (rowKey, val) => {
    if (rowKey === "fullName") return validateFullName(val);
    if (rowKey === "email") return validateEmail(val);
    if (rowKey === "phone") return validatePkPhone(val);
    if (rowKey === "cnic") return validateCnic(val);
    if (rowKey === "dob") return validateDob(val);
    if (rowKey === "gender") {
      return val ? { valid: true, value: val } : { valid: false, error: "Choose an option or 'Prefer not to say'." };
    }
    if (rowKey === "country") {
      return val ? { valid: true, value: val } : { valid: false, error: "Choose your country of residence." };
    }
    return { valid: true, value: val };
  };

  const commitSave = (rowKey, finalValue) => {
    saving = true;
    saveFailMsg = "";
    render();

    window.setTimeout(() => {
      if (isSaveFailDebug()) {
        saving = false;
        saveFailMsg = "Couldn't save. Your changes are kept.";
        render();
        return;
      }

      const patch = {};
      if (rowKey === "fullName") patch.fullName = finalValue;
      if (rowKey === "cnic") {
        patch.cnic = finalValue;
        patch.verification = { identityDetails: Boolean(finalValue && store.getProfile()?.dob) };
      }
      if (rowKey === "dob") {
        patch.dob = finalValue;
        patch.verification = { identityDetails: Boolean(finalValue && store.getProfile()?.cnic) };
      }
      if (rowKey === "gender") patch.gender = finalValue;
      if (rowKey === "country") patch.country = finalValue;

      const res = store.updateProfile(patch);
      saving = false;
      if (!res.ok) {
        saveFailMsg = res.error || "Couldn't save. Your changes are kept.";
        render();
        return;
      }

      const prevVal = res.previous[rowKey];
      const nowLabel = `Saved ${store.formatDate(new Date().toISOString())}`;
      savedBanner[rowKey] = nowLabel;
      editingRow = null;
      draftVal = "";
      touched = false;
      fieldError = "";
      render();

      window.setTimeout(() => {
        if (savedBanner[rowKey] === nowLabel) {
          delete savedBanner[rowKey];
          render();
        }
      }, 3000);

      if (ui && ui.toast) {
        ui.toast.show({
          title: "Details updated",
          message: "You can undo this change for 6 seconds.",
          variant: "accent",
          duration: 6000,
          actionLabel: "Undo",
          onAction: () => {
            store.updateProfile({ [rowKey]: prevVal });
          },
        });
      }
    }, 380);
  };

  const attemptSave = async () => {
    if (!editingRow || saving) return;
    touched = true;
    const check = validateDraft(editingRow, draftVal);
    if (!check.valid) {
      fieldError = check.error;
      render();
      const inp = container.querySelector("[data-prof-edit-input]");
      if (inp) inp.focus();
      return;
    }
    fieldError = "";

    const finalVal = check.formatted || check.value || draftVal;
    const rowKey = editingRow;

    // Email & Phone changes require password re-auth + 6-digit code
    if (rowKey === "email" || rowKey === "phone") {
      if (!helpers.requestReauth || !helpers.requestVerifyCode) return;
      const reauthOk = await helpers.requestReauth(
        `Confirm your password to change your ${rowKey}.`
      );
      if (!reauthOk) return;

      // Mark pending verification immediately until 6-digit code is verified
      store.updateProfile({
        pendingVerification: {
          [rowKey]: finalVal,
        },
      });
      editingRow = null;
      draftVal = "";
      render();

      const verified = await helpers.requestVerifyCode({
        kind: rowKey,
        target: rowKey === "phone" ? `+92 ${finalVal}` : finalVal,
      });

      if (verified) {
        const res = store.updateProfile({
          [rowKey]: finalVal,
          pendingVerification: { [rowKey]: null },
          verification: rowKey === "email" ? { emailVerified: true } : { phoneVerified: true },
        });
        const nowLabel = `Saved ${store.formatDate(new Date().toISOString())}`;
        savedBanner[rowKey] = nowLabel;
        render();
        window.setTimeout(() => {
          delete savedBanner[rowKey];
          render();
        }, 3000);
        if (ui && ui.toast) {
          ui.toast.show({
            title: `${rowKey === "email" ? "Email" : "Phone"} verified & updated`,
            message: "You can undo this change for 6 seconds.",
            variant: "accent",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              store.updateProfile({ [rowKey]: res.previous[rowKey] });
            },
          });
        }
      }
      return;
    }

    commitSave(rowKey, finalVal);
  };

  const renderInlineEditor = (rowKey) => {
    const showErr = Boolean(fieldError && touched);
    const errId = `prof-err-${rowKey}`;

    let controlHtml = "";
    if (rowKey === "phone") {
      controlHtml = `
        <div class="prof-phone-group">
          <span class="prof-dial-pill" aria-label="Pakistan country code +92">${pkFlag}<span>+92</span></span>
          <input
            type="tel"
            inputmode="numeric"
            class="input num"
            placeholder="3XX XXXXXXX"
            value="${escapeHtml(draftVal)}"
            aria-invalid="${showErr}"
            aria-describedby="${errId}"
            data-prof-edit-input
            data-heuristic="H5"
          >
        </div>
      `;
    } else if (rowKey === "cnic") {
      controlHtml = `
        <input
          type="text"
          inputmode="numeric"
          class="input code"
          placeholder="35202-1234567-1"
          value="${escapeHtml(draftVal)}"
          aria-invalid="${showErr}"
          aria-describedby="${errId}"
          data-prof-edit-input
          data-heuristic="H5"
        >
      `;
    } else if (rowKey === "dob") {
      controlHtml = `
        <input
          type="date"
          class="input num"
          max="${getMaxDobDate()}"
          value="${escapeHtml(draftVal)}"
          aria-invalid="${showErr}"
          aria-describedby="${errId}"
          data-prof-edit-input
          data-heuristic="H5"
        >
      `;
    } else if (rowKey === "gender") {
      const opts = ["Male", "Female", "Non-binary", "Prefer not to say"];
      controlHtml = `
        <select class="select" aria-invalid="${showErr}" aria-describedby="${errId}" data-prof-edit-input data-heuristic="H5">
          <option value="" ${!draftVal ? "selected" : ""} disabled>Select an option…</option>
          ${opts.map((o) => `<option value="${o}" ${draftVal === o ? "selected" : ""}>${o}</option>`).join("")}
        </select>
      `;
    } else if (rowKey === "country") {
      const filtered = COUNTRIES.filter((c) => c.toLowerCase().includes(countryQuery.toLowerCase()));
      controlHtml = `
        <input
          type="search"
          class="input"
          placeholder="Search country…"
          value="${escapeHtml(countryQuery)}"
          data-prof-country-filter
        >
        <select class="select" size="4" aria-invalid="${showErr}" aria-describedby="${errId}" data-prof-edit-input>
          ${filtered.map((c) => `<option value="${escapeHtml(c)}" ${draftVal === c ? "selected" : ""}>${escapeHtml(c)}</option>`).join("")}
        </select>
      `;
    } else {
      controlHtml = `
        <input
          type="${rowKey === "email" ? "email" : "text"}"
          class="input"
          value="${escapeHtml(draftVal)}"
          aria-invalid="${showErr}"
          aria-describedby="${errId}"
          data-prof-edit-input
        >
      `;
    }

    return `
      <div class="prof-inline-editor" data-prof-editor="${rowKey}">
        ${controlHtml}
        <p id="${errId}" class="field__feedback field__feedback--error" role="alert" data-heuristic="H9" ${showErr ? "" : "hidden"}>
          ${
            showErr
              ? `<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>${escapeHtml(fieldError)}</span>`
              : ""
          }
        </p>
        ${
          saveFailMsg
            ? `
              <div class="alert-banner" role="alert" data-heuristic="H9">
                <div class="alert-banner__body"><span>${escapeHtml(saveFailMsg)}</span></div>
                <button type="button" class="btn btn--secondary btn--sm" data-prof-retry>Retry</button>
              </div>
            `
            : ""
        }
        <div class="prof-editor-actions">
          <button type="button" class="btn btn--ghost btn--sm" data-prof-cancel data-heuristic="H3" ${saving ? "disabled" : ""}>Cancel</button>
          <button type="button" class="btn btn--primary btn--sm" data-prof-save data-heuristic="H7" ${saving ? "disabled" : ""}>
            ${saving ? `<span class="spinner" aria-hidden="true"></span><span>Saving&hellip;</span>` : `<span>Save</span>`}
          </button>
        </div>
      </div>
    `;
  };

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;

    const pendEmail = p.pendingVerification && p.pendingVerification.email;
    const pendPhone = p.pendingVerification && p.pendingVerification.phone;

    const rows = [
      {
        key: "fullName",
        label: "Full name",
        display: p.fullName || "Not set",
        raw: p.fullName || "",
      },
      {
        key: "email",
        label: "Email",
        display: p.email || "Not set",
        raw: p.email || "",
        pending: pendEmail,
      },
      {
        key: "phone",
        label: "Phone",
        display: p.phone ? `+92 ${formatPkPhone(p.phone)}` : "Not added",
        raw: p.phone ? formatPkPhone(p.phone) : "",
        pending: pendPhone ? `+92 ${formatPkPhone(pendPhone)}` : null,
      },
      {
        key: "cnic",
        label: "CNIC",
        display: cnicRevealSecs > 0 ? p.cnic : maskCnic(p.cnic),
        isCode: true,
        raw: p.cnic || "",
        canShow: Boolean(p.cnic),
        whyTip: "Required by local financial regulations to verify identity and unlock higher transfer limits.",
      },
      {
        key: "dob",
        label: "Date of birth",
        display: p.dob || "Not set",
        raw: p.dob || "",
        whyTip: "We check your date of birth to confirm you are at least 18 years old.",
      },
      {
        key: "gender",
        label: "Gender",
        display: p.gender || "Not selected",
        raw: p.gender || "",
      },
      {
        key: "country",
        label: "Country",
        display: p.country || "Pakistan",
        raw: p.country || "Pakistan",
      },
    ];

    container.innerHTML = `
      <section class="prof-card" aria-labelledby="prof-details-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="prof-details-title" class="eyebrow">Personal details</h2>
          <span class="text-muted shortcut-hint-mobile-hide" style="font-size:0.75rem;">Press <span class="kbd">E</span> to edit</span>
        </div>

        <div class="prof-rows" data-heuristic="H6">
          ${rows
            .map((r) => {
              const isEd = editingRow === r.key;
              return `
                <div class="prof-row" data-prof-row="${r.key}">
                  <div class="prof-row__left">
                    <span class="prof-row__label">
                      <span>${escapeHtml(r.label)}</span>
                      ${
                        savedBanner[r.key]
                          ? `<span class="chip chip--sm chip--completed" data-heuristic="H1">${escapeHtml(savedBanner[r.key])}</span>`
                          : ""
                      }
                      ${
                        r.pending
                          ? `<span class="chip chip--sm chip--pending" data-heuristic="H1">Pending verification</span>`
                          : ""
                      }
                    </span>

                    ${
                      isEd
                        ? renderInlineEditor(r.key)
                        : `
                          <div class="prof-row__val">
                            <span class="${r.isCode ? "code" : "num"}">${escapeHtml(r.display)}</span>
                            ${
                              r.key === "cnic" && cnicRevealSecs > 0
                                ? `<span class="text-muted num" style="font-size:0.75rem;" data-cnic-countdown>Hiding in ${cnicRevealSecs}s</span>`
                                : ""
                            }
                            ${
                              r.pending
                                ? `<button type="button" class="btn-link" style="min-height:28px; padding:0 6px;" data-verify-pending="${r.key}">Enter code for ${escapeHtml(r.pending)}</button>`
                                : ""
                            }
                          </div>
                        `
                    }

                    ${
                      r.whyTip
                        ? `
                          <span class="prof-row__hint" data-heuristic="H10">
                            <span>Why we ask for this</span>
                            <button type="button" class="help-tip-btn" aria-label="Why we ask for ${escapeHtml(r.label)}" data-tooltip="${escapeHtml(r.whyTip)}">?</button>
                          </span>
                        `
                        : ""
                    }
                  </div>

                  ${
                    !isEd
                      ? `
                        <div class="prof-row__actions">
                          ${
                            r.canShow && cnicRevealSecs === 0
                              ? `<button type="button" class="btn-link" data-cnic-show data-heuristic="H5">Show</button>`
                              : ""
                          }
                          <button type="button" class="btn-link" data-prof-edit="${r.key}" data-heuristic="H8">Edit</button>
                        </div>
                      `
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      </section>
    `;

    bindEvents(p);
  };

  const bindEvents = (p) => {
    container.querySelectorAll("[data-prof-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-prof-edit");
        editingRow = key;
        draftVal = p[key] || "";
        countryQuery = "";
        touched = false;
        fieldError = "";
        saveFailMsg = "";
        render();
        const inp = container.querySelector("[data-prof-edit-input]");
        if (inp) inp.focus();
      });
    });

    const showBtn = container.querySelector("[data-cnic-show]");
    if (showBtn && helpers.requestReauth) {
      showBtn.addEventListener("click", async () => {
        const ok = await helpers.requestReauth("Confirm your password to reveal your full CNIC for 15 seconds.");
        if (ok) startCnicReveal();
      });
    }

    container.querySelectorAll("[data-verify-pending]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const kind = btn.getAttribute("data-verify-pending");
        const target = p.pendingVerification && p.pendingVerification[kind];
        if (!target || !helpers.requestVerifyCode) return;
        const ok = await helpers.requestVerifyCode({
          kind,
          target: kind === "phone" ? `+92 ${target}` : target,
        });
        if (ok) {
          store.updateProfile({
            [kind]: target,
            pendingVerification: { [kind]: null },
            verification: kind === "email" ? { emailVerified: true } : { phoneVerified: true },
          });
          render();
        }
      });
    });

    const editInp = container.querySelector("[data-prof-edit-input]");
    if (editInp) {
      if (editingRow === "phone") {
        editInp.addEventListener("keydown", (event) => {
          if (event.key === "+") {
            event.preventDefault();
            return;
          }
          if (
            event.key.length === 1 &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !/[0-9\s]/.test(event.key)
          ) {
            event.preventDefault();
          }
        });
      }

      editInp.addEventListener("input", () => {
        if (editingRow === "phone") {
          const masked = formatPkPhone(editInp.value);
          if (editInp.value !== masked) editInp.value = masked;
          draftVal = masked;
        } else if (editingRow === "cnic") {
          const masked = formatCnic(editInp.value);
          if (editInp.value !== masked) editInp.value = masked;
          draftVal = masked;
        } else {
          draftVal = editInp.value;
        }
        if (touched) {
          const c = validateDraft(editingRow, draftVal);
          fieldError = c.valid ? "" : c.error;
          const errEl = container.querySelector(`#prof-err-${editingRow}`);
          editInp.setAttribute("aria-invalid", String(!c.valid));
          if (errEl) {
            errEl.hidden = c.valid;
            errEl.textContent = c.valid ? "" : c.error;
          }
        }
      });

      editInp.addEventListener("blur", () => {
        touched = true;
        const c = validateDraft(editingRow, draftVal);
        fieldError = c.valid ? "" : c.error;
        const errEl = container.querySelector(`#prof-err-${editingRow}`);
        editInp.setAttribute("aria-invalid", String(!c.valid));
        if (errEl) {
          errEl.hidden = c.valid;
          errEl.innerHTML = c.valid
            ? ""
            : `<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>${escapeHtml(fieldError)}</span>`;
        }
      });

      editInp.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          attemptSave();
        } else if (e.key === "Escape") {
          e.preventDefault();
          editingRow = null;
          draftVal = "";
          fieldError = "";
          render();
        }
      });
    }

    const countryFilter = container.querySelector("[data-prof-country-filter]");
    if (countryFilter) {
      countryFilter.addEventListener("input", () => {
        countryQuery = countryFilter.value;
        render();
        const f = container.querySelector("[data-prof-country-filter]");
        if (f) {
          f.focus();
          f.setSelectionRange(countryQuery.length, countryQuery.length);
        }
      });
    }

    const cancelBtn = container.querySelector("[data-prof-cancel]");
    if (cancelBtn) {
      cancelBtn.addEventListener("click", () => {
        editingRow = null;
        draftVal = "";
        fieldError = "";
        saveFailMsg = "";
        render();
      });
    }

    const saveBtn = container.querySelector("[data-prof-save]");
    if (saveBtn) saveBtn.addEventListener("click", attemptSave);

    const retryBtn = container.querySelector("[data-prof-retry]");
    if (retryBtn) retryBtn.addEventListener("click", attemptSave);
  };

  render();

  return {
    refresh: render,
    isEditing: () => Boolean(editingRow),
    discardEdit: () => {
      editingRow = null;
      draftVal = "";
      fieldError = "";
      render();
    },
    startFirstEdit: () => {
      const p = store ? store.getProfile() : null;
      if (!p || editingRow) return;
      editingRow = "fullName";
      draftVal = p.fullName || "";
      touched = false;
      fieldError = "";
      render();
      const inp = container.querySelector("[data-prof-edit-input]");
      if (inp) inp.focus();
    },
    destroy() {
      clearCnicTimer();
    },
  };
}
