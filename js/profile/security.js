/* ==========================================================================
   Xionex Profile — Security Section (/js/profile/security.js)
   - Security overview card ("Your account security: Good/Strong") + .btn-link tips
   - Collapsible Change Password inline panel (show/hide aria-pressed, shared
     strength meter, live rules shown before typing, no-reuse check, Caps Lock
     warning, 3-attempt 30s lock + "Forgot password?" link, Ctrl+Enter save)
   - Two-step verification switch -> demo authenticator modal (grouped demo
     secret + 6 boxes + demo toast -> 8 Plex Mono backup codes with Copy,
     Download, required "I saved these" button; Esc cancels safely; turning
     off requires password)
   - Sign-in alerts switch (on by default) + tooltip
   ========================================================================== */

import { evaluatePasswordStrength } from "../shared/strength.js";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function generateBackupCodes() {
  const out = [];
  for (let i = 0; i < 8; i += 1) {
    const a = String(Math.floor(1000 + Math.random() * 9000));
    const b = String(Math.floor(1000 + Math.random() * 9000));
    out.push(`${a}-${b}`);
  }
  return out;
}

export function renderSecuritySection(container, helpers = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  let pwOpen = Boolean(helpers.autoOpenPassword);
  let curPw = "";
  let newPw = "";
  let confPw = "";
  let showCur = false;
  let showNew = false;
  let showConf = false;
  let capsOn = false;
  let updating = false;
  let curErr = "";
  let lockTimer = null;

  const clearLockTimer = () => {
    if (lockTimer) {
      window.clearInterval(lockTimer);
      lockTimer = null;
    }
  };

  const evaluateForm = () => {
    const st = evaluatePasswordStrength(newPw);
    const allRulesMet = st.rules.length && st.rules.upper && st.rules.lower && st.rules.number && st.rules.symbol;
    const sameAsCurrent = Boolean(curPw && newPw && curPw === newPw);
    const matchesConfirm = Boolean(newPw && confPw && newPw === confPw);
    const lockedSecs = store ? store.getPasswordLockoutSeconds() : 0;

    let reason = "";
    if (lockedSecs > 0) reason = `Locked for ${lockedSecs}s after 3 wrong attempts.`;
    else if (!curPw) reason = "Enter your current password.";
    else if (sameAsCurrent) reason = "Choose a password you haven't used before.";
    else if (!allRulesMet) reason = "Meet all 4 password rules above.";
    else if (!matchesConfirm) reason = "Confirm new password must match.";

    return {
      st,
      allRulesMet,
      sameAsCurrent,
      matchesConfirm,
      lockedSecs,
      valid: !reason,
      reason,
    };
  };

  const syncPasswordLive = () => {
    const ev = evaluateForm();
    const fill = container.querySelector("[data-pw-strength-fill]");
    const label = container.querySelector("[data-pw-strength-label]");
    const colors = ["var(--color-danger)", "var(--color-danger)", "var(--color-warning)", "var(--color-champagne)", "var(--color-accent)"];
    if (fill) {
      fill.style.width = newPw ? `${Math.max(18, ev.st.score * 25)}%` : "0%";
      fill.style.backgroundColor = colors[ev.st.score] || colors[0];
    }
    if (label) label.textContent = newPw ? ev.st.label : "Not entered";

    const rMap = {
      length: ev.st.rules.length,
      case: ev.st.rules.upper && ev.st.rules.lower,
      number: ev.st.rules.number,
      symbol: ev.st.rules.symbol,
    };
    Object.entries(rMap).forEach(([k, met]) => {
      const el = container.querySelector(`[data-pw-rule="${k}"]`);
      if (el) el.classList.toggle("is-met", met);
    });

    const reuseEl = container.querySelector("[data-pw-reuse-err]");
    if (reuseEl) reuseEl.hidden = !ev.sameAsCurrent;

    const matchEl = container.querySelector("[data-pw-match-err]");
    if (matchEl) matchEl.hidden = !(confPw.length > 0 && !ev.matchesConfirm);

    const capsEl = container.querySelector("[data-pw-caps]");
    if (capsEl) capsEl.hidden = !capsOn;

    const saveBtn = container.querySelector("[data-pw-save]");
    const reasonEl = container.querySelector("[data-pw-reason]");
    if (saveBtn) saveBtn.disabled = !ev.valid || updating;
    if (reasonEl) reasonEl.textContent = ev.valid ? "Ctrl+Enter to update" : ev.reason;
  };

  const submitPasswordChange = async () => {
    const ev = evaluateForm();
    if (!ev.valid || updating || !store) return;
    updating = true;
    curErr = "";
    render();

    await new Promise((r) => window.setTimeout(r, 420));
    const res = await store.changePassword(curPw, newPw);
    updating = false;

    if (!res.ok) {
      curErr = res.error || "That password isn't right.";
      render();
      if (res.locked) {
        clearLockTimer();
        lockTimer = window.setInterval(() => {
          const left = store.getPasswordLockoutSeconds();
          const el = container.querySelector("[data-pw-cur-err-text]");
          if (left <= 0) {
            clearLockTimer();
            curErr = "";
            render();
          } else if (el) {
            el.textContent = `Too many wrong attempts. Locked for ${left}s.`;
          }
        }, 1000);
      }
      return;
    }

    curPw = "";
    newPw = "";
    confPw = "";
    curErr = "";
    pwOpen = false;
    render();
    // BACKEND HOOK
    if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.notifications) {
      window.XionexBackend.notifications.recordEvent("security", "Password updated", "Your account password was changed.");
    }
    if (ui && ui.toast) {
      ui.toast.show({
        title: "Password updated",
        message: "Your new password is stored with SHA-256 + salt (demo).",
        variant: "accent",
        duration: 3600,
      });
    }
  };

  /* ------------------------------------------------------------------------
     Two-Step Verification Demo Setup Modal
     ------------------------------------------------------------------------ */
  const openTwoStepSetupModal = () => {
    const modal = document.getElementById("two-step-modal");
    if (!modal) return;
    const titleEl = modal.querySelector("[data-ts-title]");
    const bodyEl = modal.querySelector("[data-ts-body]");
    const footerEl = modal.querySelector("[data-ts-footer]");
    const closeBtns = modal.querySelectorAll("[data-ts-cancel]");

    const demoCode = String(Math.floor(100000 + Math.random() * 900000));
    const demoSecret = "XION 4829 DEMO 7315";
    const backupCodes = generateBackupCodes();
    let step = "verify"; // "verify" | "backup"
    let errMsg = "";

    const closeSafe = () => {
      if (ui && ui.modal) ui.modal.close();
      else {
        modal.classList.remove("is-open");
        modal.hidden = true;
      }
      render(); // leaves switch off if cancelled
    };

    closeBtns.forEach((b) => (b.onclick = closeSafe));

    const renderModalStep = () => {
      if (step === "backup") {
        if (titleEl) titleEl.textContent = "Save your backup codes";
        bodyEl.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:12px;">
            <p class="text-muted" style="font-size:var(--type-body-s);">
              Store these 8 demo backup codes in a safe place. Each code can be used once if you lose access to your authenticator.
            </p>
            <div class="prof-backup-grid" data-heuristic="H5">
              ${backupCodes.map((c) => `<span class="prof-backup-code">${c}</span>`).join("")}
            </div>
            <div style="display:flex; gap:8px; justify-content:center;">
              <button type="button" class="btn-link" data-ts-copy>Copy</button>
              <button type="button" class="btn-link" data-ts-download>Download</button>
            </div>
          </div>
        `;
        footerEl.innerHTML = `
          <button type="button" class="btn btn--primary" data-ts-saved data-heuristic="H5">I saved these</button>
        `;
        bodyEl.querySelector("[data-ts-copy]").onclick = () => {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(backupCodes.join("\n")).catch(() => {});
          }
          if (ui && ui.toast) {
            ui.toast.show({ title: "Backup codes copied", message: "8 demo codes copied.", variant: "accent", duration: 2400 });
          }
        };
        bodyEl.querySelector("[data-ts-download]").onclick = () => {
          const blob = new Blob([`XIONEX DEMO BACKUP CODES\n\n${backupCodes.join("\n")}\n`], { type: "text/plain" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "xionex-demo-backup-codes.txt";
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
        footerEl.querySelector("[data-ts-saved]").onclick = () => {
          store.updateProfile({ security: { twoStep: true } });
          // BACKEND HOOK
          if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.notifications) {
            window.XionexBackend.notifications.recordEvent("security", "Two-step verification turned on", "Two-step verification is now active on your account.");
          }
          store.addNotification({
            title: "Two-step verification enabled",
            message: "Demo authenticator and 8 backup codes are now active.",
          });
          closeSafe();
          if (ui && ui.toast) {
            ui.toast.show({ title: "Two-step verification enabled", message: "Your account security improved.", variant: "accent", duration: 3200 });
          }
        };
        return;
      }

      if (titleEl) titleEl.textContent = "Set up two-step verification";
      bodyEl.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:12px;">
          <span class="chip chip--sm" style="align-self:flex-start;" data-heuristic="H2">Demo, not a real authenticator</span>
          <p class="text-muted" style="font-size:var(--type-body-s);">
            Enter this demo setup key in an authenticator app, then enter the 6-digit demo code shown in the toast.
          </p>
          <div class="prof-secret-box" aria-label="Demo authenticator secret key">${demoSecret}</div>
          <div class="otp-grid" data-ts-boxes>
            ${[1, 2, 3, 4, 5, 6]
              .map((n) => `<input type="text" inputmode="numeric" maxlength="1" class="otp-box" aria-label="Digit ${n}">`)
              .join("")}
          </div>
          <p class="field__feedback field__feedback--error" role="alert" ${errMsg ? "" : "hidden"}>${escapeHtml(errMsg)}</p>
        </div>
      `;
      footerEl.innerHTML = `
        <button type="button" class="btn btn--ghost" data-ts-step-cancel data-heuristic="H3">Cancel</button>
        <button type="button" class="btn btn--primary" data-ts-verify>Verify &amp; continue</button>
      `;

      const boxes = Array.from(bodyEl.querySelectorAll(".otp-box"));
      boxes.forEach((box, idx) => {
        box.oninput = () => {
          box.value = box.value.replace(/\D/g, "").slice(-1);
          if (box.value && boxes[idx + 1]) boxes[idx + 1].focus();
        };
        box.onkeydown = (e) => {
          if (e.key === "Backspace" && !box.value && boxes[idx - 1]) boxes[idx - 1].focus();
        };
        box.onpaste = (e) => {
          e.preventDefault();
          const digits = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
          digits.split("").forEach((ch, i) => {
            if (boxes[i]) boxes[i].value = ch;
          });
        };
      });

      footerEl.querySelector("[data-ts-step-cancel]").onclick = closeSafe;
      footerEl.querySelector("[data-ts-verify]").onclick = () => {
        const entered = boxes.map((b) => b.value).join("");
        if (entered !== demoCode) {
          errMsg = "That code isn't right. Check the demo toast and try again.";
          renderModalStep();
          return;
        }
        errMsg = "";
        step = "backup";
        renderModalStep();
      };
      requestAnimationFrame(() => boxes[0] && boxes[0].focus());
    };

    if (ui && ui.modal) ui.modal.open(modal);
    else {
      modal.hidden = false;
      modal.classList.add("is-open");
    }
    if (ui && ui.toast) {
      ui.toast.show({
        title: `Demo authenticator code: ${demoCode}`,
        message: "Use this 6-digit code to finish two-step setup.",
        variant: "accent",
        duration: 10000,
      });
    }
    renderModalStep();
  };

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;
    const sec = p.security || { twoStep: false, signInAlerts: true, passwordChangedAt: p.createdAt };
    const scorePoints = (sec.twoStep ? 1 : 0) + (sec.signInAlerts ? 1 : 0) + 1;
    const scoreLabel = scorePoints >= 3 ? "Strong" : scorePoints === 2 ? "Good" : "Fair";

    const improvements = [];
    if (!sec.twoStep) {
      improvements.push({ label: "Turn on two-step verification", action: "2fa" });
    }
    if (!sec.signInAlerts) {
      improvements.push({ label: "Enable sign-in alerts", action: "alerts" });
    }
    improvements.push({ label: "Review active devices", action: "devices" });

    const lastChangedStr = store.formatDate(sec.passwordChangedAt || p.createdAt);

    container.innerHTML = `
      <div class="prof-sec-stack">
        <!-- Security Overview Card -->
        <section class="prof-card" aria-labelledby="sec-overview-title" data-heuristic="H2">
          <div class="widget-panel__head">
            <h2 id="sec-overview-title" class="eyebrow">Your account security: ${scoreLabel}</h2>
            <span class="chip chip--sm ${scoreLabel === "Strong" ? "chip--completed" : "chip--pending"}">${scoreLabel}</span>
          </div>
          <p class="text-muted" style="font-size:var(--type-body-s);">
            Based on two-step verification (${sec.twoStep ? "On" : "Off"}), sign-in alerts (${sec.signInAlerts ? "On" : "Off"}), and password last changed <span class="num">${escapeHtml(lastChangedStr)}</span>.
          </p>
          <div style="display:flex; flex-direction:column; align-items:flex-start; gap:2px;">
            ${improvements
              .map(
                (imp) => `
                  <button type="button" class="btn-link" style="padding-left:0;" data-sec-improve="${imp.action}">
                    <span>${escapeHtml(imp.label)}</span>
                    <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                  </button>
                `
              )
              .join("")}
          </div>
        </section>

        <!-- Password & Two-Step & Alerts Card -->
        <section class="prof-card" aria-labelledby="sec-controls-title" data-heuristic="H4">
          <div class="widget-panel__head">
            <h2 id="sec-controls-title" class="eyebrow">Sign-in &amp; protection</h2>
          </div>

          <div class="prof-rows">
            <!-- Change Password Row (Collapsed until opened — H8) -->
            <div class="prof-row" data-heuristic="H8">
              <div class="prof-row__left">
                <span class="prof-row__label">Password</span>
                ${
                  pwOpen
                    ? `
                      <form id="prof-pw-form" class="prof-inline-editor" novalidate style="margin-top:6px;">
                        <p class="text-muted" style="font-size:0.75rem;" data-heuristic="H6">
                          Rules: minimum 8 characters, upper &amp; lowercase letters, a number, and a symbol.
                        </p>

                        <div class="field">
                          <label for="sec-cur-pw" class="field__label"><span>Current password</span></label>
                          <div class="prof-pw-field">
                            <input id="sec-cur-pw" type="${showCur ? "text" : "password"}" class="input" autocomplete="current-password" value="${escapeHtml(curPw)}" data-pw-cur data-heuristic="H5">
                            <button type="button" class="prof-pw-toggle" aria-pressed="${showCur}" data-pw-toggle="cur">${showCur ? "Hide" : "Show"}</button>
                          </div>
                          ${
                            curErr
                              ? `
                                <p class="field__feedback field__feedback--error" role="alert" data-heuristic="H9">
                                  <span data-pw-cur-err-text>${escapeHtml(curErr)}</span>
                                  <a href="./support.html?category=sign+in&new=1" class="btn-link" style="min-height:24px; padding:0 4px;">Forgot password?</a>
                                </p>
                              `
                              : ""
                          }
                        </div>

                        <div class="field">
                          <label for="sec-new-pw" class="field__label">
                            <span>New password</span>
                            <span class="text-muted" style="font-size:0.75rem;" data-pw-strength-label data-heuristic="H1">Not entered</span>
                          </label>
                          <div class="prof-pw-field">
                            <input id="sec-new-pw" type="${showNew ? "text" : "password"}" class="input" autocomplete="new-password" value="${escapeHtml(newPw)}" data-pw-new>
                            <button type="button" class="prof-pw-toggle" aria-pressed="${showNew}" data-pw-toggle="new">${showNew ? "Hide" : "Show"}</button>
                          </div>
                          <div class="prof-strength-track" aria-hidden="true" data-heuristic="H4">
                            <div class="prof-strength-fill" data-pw-strength-fill></div>
                          </div>
                          <div class="prof-rules-grid" data-heuristic="H6">
                            <span class="prof-rule-item" data-pw-rule="length">&bull; Min 8 characters</span>
                            <span class="prof-rule-item" data-pw-rule="case">&bull; Upper &amp; lowercase</span>
                            <span class="prof-rule-item" data-pw-rule="number">&bull; At least 1 number</span>
                            <span class="prof-rule-item" data-pw-rule="symbol">&bull; At least 1 symbol</span>
                          </div>
                          <p class="field__feedback field__feedback--error" role="alert" data-pw-reuse-err data-heuristic="H5" hidden>
                            Choose a password you haven't used before.
                          </p>
                          <p class="text-muted" style="font-size:0.75rem; color:var(--color-warning);" data-pw-caps hidden>
                            Caps Lock is on.
                          </p>
                        </div>

                        <div class="field">
                          <label for="sec-conf-pw" class="field__label"><span>Confirm new password</span></label>
                          <div class="prof-pw-field">
                            <input id="sec-conf-pw" type="${showConf ? "text" : "password"}" class="input" autocomplete="new-password" value="${escapeHtml(confPw)}" data-pw-conf>
                            <button type="button" class="prof-pw-toggle" aria-pressed="${showConf}" data-pw-toggle="conf">${showConf ? "Hide" : "Show"}</button>
                          </div>
                          <p class="field__feedback field__feedback--error" role="alert" data-pw-match-err hidden>
                            Passwords don't match yet.
                          </p>
                        </div>

                        <div class="prof-editor-actions" style="justify-content:space-between;">
                          <span class="text-muted" style="font-size:0.75rem;" data-pw-reason></span>
                          <div style="display:inline-flex; gap:8px;">
                            <button type="button" class="btn btn--ghost btn--sm" data-pw-cancel data-heuristic="H3">Cancel</button>
                            <button type="submit" class="btn btn--primary btn--sm" data-pw-save data-heuristic="H7" disabled>
                              ${updating ? `<span class="spinner" aria-hidden="true"></span><span>Updating&hellip;</span>` : `<span>Update password</span>`}
                            </button>
                          </div>
                        </div>
                      </form>
                    `
                    : `
                      <div class="prof-row__val">
                        <span class="num">Last changed ${escapeHtml(lastChangedStr)}</span>
                      </div>
                    `
                }
              </div>
              ${
                !pwOpen
                  ? `<div class="prof-row__actions"><button type="button" class="btn-link" data-pw-open>Change password</button></div>`
                  : ""
              }
            </div>

            <!-- Two-Step Verification Switch -->
            <div class="prof-row">
              <div class="prof-row__left">
                <span class="prof-row__label">Two-step verification</span>
                <div class="prof-row__val" style="font-size:var(--type-body-s); font-weight:400; color:var(--color-text-secondary);">
                  ${sec.twoStep ? "Enabled (demo authenticator + backup codes)" : "Add a 6-digit code step when signing in."}
                </div>
              </div>
              <div class="prof-row__actions">
                <button
                  type="button"
                  role="switch"
                  class="switch"
                  aria-checked="${Boolean(sec.twoStep)}"
                  aria-label="Toggle two-step verification"
                  data-sec-2fa
                  data-heuristic="H4"
                >
                  <span class="switch__thumb" aria-hidden="true"></span>
                </button>
              </div>
            </div>

            <!-- Sign-in Alerts Switch -->
            <div class="prof-row">
              <div class="prof-row__left">
                <span class="prof-row__label">
                  <span>Sign-in alerts</span>
                  <button
                    type="button"
                    class="help-tip-btn"
                    aria-label="About sign-in alerts"
                    data-tooltip="Notifies you immediately when a new device signs in to your Xionex account."
                    data-heuristic="H10"
                  >?</button>
                </span>
                <div class="prof-row__val" style="font-size:var(--type-body-s); font-weight:400; color:var(--color-text-secondary);">
                  Get alerted on new device sign-ins.
                </div>
              </div>
              <div class="prof-row__actions">
                <button
                  type="button"
                  role="switch"
                  class="switch"
                  aria-checked="${Boolean(sec.signInAlerts)}"
                  aria-label="Toggle sign-in alerts"
                  data-sec-alerts
                  data-heuristic="H4"
                >
                  <span class="switch__thumb" aria-hidden="true"></span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;

    bindEvents(sec);
    if (pwOpen) syncPasswordLive();
  };

  const bindEvents = (sec) => {
    container.querySelectorAll("[data-sec-improve]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = btn.getAttribute("data-sec-improve");
        if (act === "2fa") openTwoStepSetupModal();
        else if (act === "alerts") store.updateProfile({ security: { signInAlerts: true } });
        else if (act === "devices" && helpers.goSection) helpers.goSection("devices");
      });
    });

    const openPwBtn = container.querySelector("[data-pw-open]");
    if (openPwBtn) {
      openPwBtn.addEventListener("click", () => {
        pwOpen = true;
        render();
        const inp = container.querySelector("[data-pw-cur]");
        if (inp) inp.focus();
      });
    }

    const pwForm = container.querySelector("#prof-pw-form");
    if (pwForm) {
      pwForm.addEventListener("submit", (e) => {
        e.preventDefault();
        submitPasswordChange();
      });
      pwForm.addEventListener("keydown", (e) => {
        if (typeof e.getModifierState === "function") {
          capsOn = e.getModifierState("CapsLock");
          syncPasswordLive();
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          submitPasswordChange();
        }
      });
    }

    const curInp = container.querySelector("[data-pw-cur]");
    const newInp = container.querySelector("[data-pw-new]");
    const confInp = container.querySelector("[data-pw-conf]");
    if (curInp) {
      curInp.addEventListener("input", () => {
        curPw = curInp.value;
        syncPasswordLive();
      });
    }
    if (newInp) {
      newInp.addEventListener("input", () => {
        newPw = newInp.value;
        syncPasswordLive();
      });
    }
    if (confInp) {
      confInp.addEventListener("input", () => {
        confPw = confInp.value;
        syncPasswordLive();
      });
    }

    container.querySelectorAll("[data-pw-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const which = btn.getAttribute("data-pw-toggle");
        if (which === "cur") showCur = !showCur;
        if (which === "new") showNew = !showNew;
        if (which === "conf") showConf = !showConf;
        render();
      });
    });

    const cancelPw = container.querySelector("[data-pw-cancel]");
    if (cancelPw) {
      cancelPw.addEventListener("click", () => {
        pwOpen = false;
        curPw = "";
        newPw = "";
        confPw = "";
        curErr = "";
        render();
      });
    }

    const twoStepBtn = container.querySelector("[data-sec-2fa]");
    if (twoStepBtn) {
      twoStepBtn.addEventListener("click", async () => {
        if (!sec.twoStep) {
          openTwoStepSetupModal();
        } else if (helpers.requestReauth) {
          const ok = await helpers.requestReauth("Confirm your password to turn off two-step verification.");
          if (ok) {
            store.updateProfile({ security: { twoStep: false } });
            // BACKEND HOOK
            if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.notifications) {
              window.XionexBackend.notifications.recordEvent("security", "Two-step verification turned off", "Two-step verification was turned off.");
            }
            if (ui && ui.toast) {
              ui.toast.show({ title: "Two-step verification turned off", message: "You can re-enable it anytime.", variant: "neutral", duration: 3000 });
            }
          }
        }
      });
    }

    const alertsBtn = container.querySelector("[data-sec-alerts]");
    if (alertsBtn) {
      alertsBtn.addEventListener("click", () => {
        store.updateProfile({ security: { signInAlerts: !sec.signInAlerts } });
      });
    }
  };

  render();

  return {
    refresh: render,
    openPasswordPanel() {
      pwOpen = true;
      render();
      const inp = container.querySelector("[data-pw-cur]");
      if (inp) inp.focus();
    },
    isEditing: () => pwOpen && Boolean(curPw || newPw || confPw),
    discardEdit() {
      pwOpen = false;
      curPw = "";
      newPw = "";
      confPw = "";
      render();
    },
    destroy() {
      clearLockTimer();
    },
  };
}
