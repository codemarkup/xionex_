/* ==========================================================================
   Xionex Profile Orchestrator (/js/profile.js — ES Module)
   - Frosted Profile Header Card (72px avatar, Change/Remove photo with crop
     preview + 6s Undo, masked email, Member since, tier chip, progress ring)
   - Sticky 7-section tablist (arrow keys, [ ] shortcuts, remembered section,
     #hash deep links) + Discard Changes guard
   - Shared Re-authentication modal (SHA-256 + 3-attempt 30s lockout)
   - Shared 6-box Verification Code modal (demo toast, paste, 30s Resend)
   - 700ms skeleton shimmer (reduced-motion & Pause-animations safe)
   ========================================================================== */

import { maskEmail } from "./shared/mask.js";
import { escapeHtml, safeUrl } from "./shared/escape.js";
import { renderDetailsSection } from "./profile/details.js";
import { renderVerificationSection } from "./profile/verification.js";
import { renderSecuritySection } from "./profile/security.js";
import { renderDevicesSection } from "./profile/devices.js";
import { renderPreferencesSection } from "./profile/preferences.js";
import { renderPrivacySection } from "./profile/privacy.js";

const SKELETON_MS = 700;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

const SECTIONS = [
  { id: "details", label: "Personal details" },
  { id: "verification", label: "Verification" },
  { id: "security", label: "Security" },
  { id: "devices", label: "Devices and activity" },
  { id: "preferences", label: "Preferences" },
  { id: "notifications", label: "Notifications" },
  { id: "privacy", label: "Privacy and data" },
];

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

function initialsOf(name) {
  const parts = String(name || "U").trim().split(/\s+/);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "U";
}

function isTypingContext(target) {
  if (!target) return false;
  const tag = (target.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !store.getSession()) return;

  const skeletonEl = document.querySelector("[data-prof-skeleton]");
  const workspaceEl = document.querySelector("[data-prof-workspace]");
  const offlineBannerEl = document.querySelector("[data-prof-offline]");
  const headerSlot = document.querySelector("[data-prof-header]");
  const tablistEl = document.querySelector("[data-prof-tablist]");
  const panelEl = document.querySelector("[data-prof-panel]");
  if (!workspaceEl || !headerSlot || !tablistEl || !panelEl) return;

  const syncOffline = () => {
    if (offlineBannerEl) offlineBannerEl.hidden = navigator.onLine;
  };
  syncOffline();
  window.addEventListener("online", () => {
    syncOffline();
    if (activeHandle && typeof activeHandle.refresh === "function") activeHandle.refresh();
  });
  window.addEventListener("offline", () => {
    syncOffline();
    if (activeHandle && typeof activeHandle.refresh === "function") activeHandle.refresh();
  });

  const prefs = store.getPreferences();
  const hashSec = window.location.hash.replace(/^#/, "");
  const initialSec = SECTIONS.some((s) => s.id === hashSec)
    ? hashSec
    : SECTIONS.some((s) => s.id === prefs.lastProfileSection)
    ? prefs.lastProfileSection
    : "details";

  let activeSection = initialSec;
  let activeHandle = null;

  /* ------------------------------------------------------------------------
     1. Re-authentication Password Modal (Promise-based)
     ------------------------------------------------------------------------ */
  const requestReauth = (copyText) =>
    new Promise((resolve) => {
      const modal = document.getElementById("reauth-modal");
      if (!modal) return resolve(false);
      const form = modal.querySelector("#reauth-form");
      const copyEl = modal.querySelector("[data-reauth-copy]");
      const input = modal.querySelector("[data-reauth-input]");
      const errEl = modal.querySelector("[data-reauth-err]");
      const submitBtn = modal.querySelector("[data-reauth-submit]");
      const cancelBtns = modal.querySelectorAll("[data-reauth-cancel]");

      if (copyEl && copyText) {
        copyEl.innerHTML = `${escapeHtml(copyText)} <span class="text-muted">(Demo: <span class="code">DemoPass123!</span>)</span>`;
      }
      if (input) input.value = "";
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }

      let lockTimer = null;
      const cleanup = (result) => {
        if (lockTimer) window.clearInterval(lockTimer);
        if (ui && ui.modal) ui.modal.close();
        else {
          modal.classList.remove("is-open");
          modal.hidden = true;
        }
        form.onsubmit = null;
        cancelBtns.forEach((b) => (b.onclick = null));
        resolve(result);
      };

      cancelBtns.forEach((b) => (b.onclick = () => cleanup(false)));

      form.onsubmit = async (e) => {
        e.preventDefault();
        const pw = input ? input.value : "";
        const res = await store.verifyPassword(pw);
        if (res.ok) {
          cleanup(true);
          return;
        }
        if (errEl) {
          errEl.hidden = false;
          errEl.textContent = res.error || "Incorrect password.";
        }
        if (res.locked && submitBtn) {
          submitBtn.disabled = true;
          lockTimer = window.setInterval(() => {
            const left = store.getPasswordLockoutSeconds();
            if (left <= 0) {
              window.clearInterval(lockTimer);
              lockTimer = null;
              submitBtn.disabled = false;
              if (errEl) errEl.hidden = true;
            } else if (errEl) {
              errEl.textContent = `Too many wrong attempts. Try again in ${left}s.`;
            }
          }, 1000);
        }
      };

      if (ui && ui.modal) ui.modal.open(modal);
      else {
        modal.hidden = false;
        modal.classList.add("is-open");
      }
      requestAnimationFrame(() => input && input.focus());
    });

  /* ------------------------------------------------------------------------
     2. 6-Digit Verification Code Modal (Email / Phone changes)
     ------------------------------------------------------------------------ */
  const requestVerifyCode = ({ kind, target }) =>
    new Promise((resolve) => {
      const modal = document.getElementById("verify-code-modal");
      if (!modal) return resolve(false);
      const copyEl = modal.querySelector("[data-vcode-copy]");
      const boxes = Array.from(modal.querySelectorAll(".otp-box"));
      const errEl = modal.querySelector("[data-vcode-err]");
      const resendBtn = modal.querySelector("[data-vcode-resend]");
      const submitBtn = modal.querySelector("[data-vcode-submit]");
      const cancelBtns = modal.querySelectorAll("[data-vcode-cancel]");

      let expectedCode = String(Math.floor(100000 + Math.random() * 900000));
      let resendSecs = 30;
      let resendTimer = null;

      const announceDemoCode = () => {
        if (ui && ui.toast) {
          ui.toast.show({
            title: `Demo code: ${expectedCode}`,
            message: `Simulated verification code for ${target}.`,
            variant: "accent",
            duration: 9000,
          });
        }
      };

      const startResendCooldown = () => {
        if (resendTimer) window.clearInterval(resendTimer);
        resendSecs = 30;
        if (resendBtn) {
          resendBtn.disabled = true;
          resendBtn.textContent = `Resend code (${resendSecs}s)`;
        }
        resendTimer = window.setInterval(() => {
          resendSecs -= 1;
          if (resendSecs <= 0) {
            window.clearInterval(resendTimer);
            resendTimer = null;
            if (resendBtn) {
              resendBtn.disabled = false;
              resendBtn.textContent = "Resend code";
            }
          } else if (resendBtn) {
            resendBtn.textContent = `Resend code (${resendSecs}s)`;
          }
        }, 1000);
      };

      if (copyEl) {
        copyEl.textContent = `Enter the 6-digit demo code sent to ${target} to verify your ${kind}.`;
      }
      boxes.forEach((b) => (b.value = ""));
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }

      boxes.forEach((box, idx) => {
        box.oninput = () => {
          const digit = box.value.replace(/\D/g, "").slice(-1);
          box.value = digit;
          if (digit && boxes[idx + 1]) boxes[idx + 1].focus();
        };
        box.onkeydown = (e) => {
          if (e.key === "Backspace" && !box.value && boxes[idx - 1]) {
            boxes[idx - 1].focus();
          }
        };
        box.onpaste = (e) => {
          e.preventDefault();
          const pasted = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
          pasted.split("").forEach((ch, i) => {
            if (boxes[i]) boxes[i].value = ch;
          });
          const focusIdx = Math.min(5, pasted.length);
          if (boxes[focusIdx]) boxes[focusIdx].focus();
        };
      });

      const cleanup = (ok) => {
        if (resendTimer) window.clearInterval(resendTimer);
        if (ui && ui.modal) ui.modal.close();
        else {
          modal.classList.remove("is-open");
          modal.hidden = true;
        }
        resolve(ok);
      };

      if (resendBtn) {
        resendBtn.onclick = () => {
          expectedCode = String(Math.floor(100000 + Math.random() * 900000));
          announceDemoCode();
          startResendCooldown();
        };
      }
      cancelBtns.forEach((b) => (b.onclick = () => cleanup(false)));
      if (submitBtn) {
        submitBtn.onclick = () => {
          const entered = boxes.map((b) => b.value).join("");
          if (entered !== expectedCode) {
            if (errEl) {
              errEl.hidden = false;
              errEl.textContent = "That code isn't right. Check the demo toast and try again.";
            }
            return;
          }
          cleanup(true);
        };
      }

      if (ui && ui.modal) ui.modal.open(modal);
      else {
        modal.hidden = false;
        modal.classList.add("is-open");
      }
      announceDemoCode();
      startResendCooldown();
      requestAnimationFrame(() => boxes[0] && boxes[0].focus());
    });

  /* ------------------------------------------------------------------------
     3. Discard Changes Guard when Switching Sections
     ------------------------------------------------------------------------ */
  const confirmDiscardIfEditing = (onProceed) => {
    if (!activeHandle || !activeHandle.isEditing || !activeHandle.isEditing()) {
      onProceed();
      return;
    }
    const modal = document.getElementById("discard-profile-modal");
    if (!modal) {
      activeHandle.discardEdit();
      onProceed();
      return;
    }
    const keepBtn = modal.querySelector("[data-prof-keep]");
    const discBtn = modal.querySelector("[data-prof-discard]");
    const closeM = () => {
      if (ui && ui.modal) ui.modal.close();
      else {
        modal.classList.remove("is-open");
        modal.hidden = true;
      }
    };
    if (keepBtn) keepBtn.onclick = closeM;
    if (discBtn) {
      discBtn.onclick = () => {
        closeM();
        activeHandle.discardEdit();
        onProceed();
      };
    }
    if (ui && ui.modal) ui.modal.open(modal);
    else {
      modal.hidden = false;
      modal.classList.add("is-open");
    }
    requestAnimationFrame(() => keepBtn && keepBtn.focus());
  };

  /* ------------------------------------------------------------------------
     4. Photo Upload + Circular Crop Preview + Remove with Undo
     ------------------------------------------------------------------------ */
  const openPhotoCrop = (file) => {
    const typeOk = file.type === "image/png" || file.type === "image/jpeg" || /\.(png|jpe?g)$/i.test(file.name);
    if (!typeOk) {
      if (ui && ui.toast) {
        ui.toast.show({
          title: "Unsupported image format",
          message: "Choose a PNG or JPG image.",
          variant: "danger",
          duration: 3600,
        });
      }
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      if (ui && ui.toast) {
        ui.toast.show({
          title: `Photo is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB)`,
          message: "Maximum is 2 MB. Choose a smaller image.",
          variant: "danger",
          duration: 4000,
        });
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const modal = document.getElementById("photo-crop-modal");
      if (!modal) return;
      const img = modal.querySelector("[data-crop-img]");
      const saveBtn = modal.querySelector("[data-crop-save]");
      const cancelBtns = modal.querySelectorAll("[data-crop-cancel]");
      if (img) img.src = dataUrl;

      const closeM = () => {
        if (ui && ui.modal) ui.modal.close();
        else {
          modal.classList.remove("is-open");
          modal.hidden = true;
        }
      };
      cancelBtns.forEach((b) => (b.onclick = closeM));
      if (saveBtn) {
        saveBtn.onclick = () => {
          const res = store.updateProfile({ photoDataUrl: dataUrl });
          closeM();
          if (res.ok && ui && ui.toast) {
            ui.toast.show({
              title: "Profile photo updated",
              message: "You can undo this for 6 seconds.",
              variant: "accent",
              duration: 6000,
              actionLabel: "Undo",
              onAction: () => store.updateProfile({ photoDataUrl: res.previous.photoDataUrl }),
            });
          }
        };
      }
      if (ui && ui.modal) ui.modal.open(modal);
      else {
        modal.hidden = false;
        modal.classList.add("is-open");
      }
    };
    reader.readAsDataURL(file);
  };

  /* ------------------------------------------------------------------------
     5. Frosted Header Card
     ------------------------------------------------------------------------ */
  const renderHeader = () => {
    const p = store.getProfile();
    if (!p) return;

    const v = p.verification || {};
    const doneCount = [
      v.emailVerified,
      v.phoneVerified && Boolean(p.phone),
      p.tier === "Verified" || p.tier === "Premium",
      v.firstDeposit,
    ].filter(Boolean).length;

    const r = 16;
    const C = 2 * Math.PI * r;
    const offset = C * (1 - doneCount / 4);
    const memberSince = store.formatDate(p.createdAt).split(",")[0];

    headerSlot.innerHTML = `
      <section class="prof-header-card" aria-label="Account overview" data-heuristic="H1">
        <div class="prof-header__left">
          <div class="prof-avatar" aria-hidden="true">
            ${
              safeUrl(p.photoDataUrl)
                ? `<img src="${escapeHtml(safeUrl(p.photoDataUrl))}" alt="">`
                : `<span>${escapeHtml(initialsOf(p.fullName))}</span>`
            }
          </div>
          <div class="prof-header__info">
            <h2 class="prof-header__name">${escapeHtml(p.fullName)}</h2>
            <div class="prof-header__meta">
              <div
                class="xid-chip"
                data-tooltip="Your Xionex ID can't be changed."
                data-heuristic="H5"
              >
                <span class="xid-chip__code" data-prof-xid data-heuristic="H6">${escapeHtml(p.xionexId || "XNX-0000-0000")}</span>
                <button
                  type="button"
                  class="xid-chip__copy"
                  aria-label="Copy your Xionex ID"
                  data-prof-copy-xid
                  data-heuristic="H1"
                >
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="9" y="9" width="13" height="13" rx="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                </button>
              </div>
              <span class="code" data-heuristic="H6">${escapeHtml(maskEmail(p.email))}</span>
              <span>&middot;</span>
              <span class="num">Member since ${escapeHtml(memberSince)}</span>
              <span class="chip chip--sm ${p.tier === "Basic" ? "" : "chip--completed"}" data-heuristic="H2">
                <svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg>
                <span>${escapeHtml(p.tier)}</span>
              </span>
            </div>
            <div class="prof-header__photo-actions">
              <button type="button" class="btn-link" style="min-height:30px; padding-left:0;" data-prof-change-photo>Change photo</button>
              <input type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" hidden data-prof-photo-input>
              ${
                p.photoDataUrl
                  ? `<button type="button" class="btn-link" style="min-height:30px; color:var(--color-text-muted);" data-prof-remove-photo data-heuristic="H3">Remove photo</button>`
                  : ""
              }
            </div>
          </div>
        </div>

        <button type="button" class="prof-progress-btn" data-prof-go-verify data-heuristic="H1">
          <svg class="prof-ring" viewBox="0 0 40 40" aria-hidden="true">
            <circle class="prof-ring__track" cx="20" cy="20" r="${r}"></circle>
            <circle class="prof-ring__fill" cx="20" cy="20" r="${r}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
          </svg>
          <span style="display:flex; flex-direction:column; gap:2px;">
            <strong class="num" style="font-size:var(--type-body-s);">${doneCount} of 4 complete</strong>
            <span class="text-muted" style="font-size:0.75rem;">View verification &rarr;</span>
          </span>
        </button>
      </section>
    `;

    const chBtn = headerSlot.querySelector("[data-prof-change-photo]");
    const fInp = headerSlot.querySelector("[data-prof-photo-input]");
    if (chBtn && fInp) {
      chBtn.addEventListener("click", () => fInp.click());
      fInp.addEventListener("change", () => {
        if (fInp.files && fInp.files[0]) openPhotoCrop(fInp.files[0]);
        fInp.value = "";
      });
    }

    const rmBtn = headerSlot.querySelector("[data-prof-remove-photo]");
    if (rmBtn) {
      rmBtn.addEventListener("click", () => {
        const res = store.updateProfile({ photoDataUrl: null });
        if (res.ok && ui && ui.toast) {
          ui.toast.show({
            title: "Profile photo removed",
            message: "You can undo this for 6 seconds.",
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => store.updateProfile({ photoDataUrl: res.previous.photoDataUrl }),
          });
        }
      });
    }

    const copyXid = headerSlot.querySelector("[data-prof-copy-xid]");
    if (copyXid && p.xionexId) {
      copyXid.addEventListener("click", () => {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(p.xionexId).catch(() => {});
        }
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Copied",
            message: `${p.xionexId} copied to clipboard.`,
            variant: "accent",
            duration: 2400,
          });
        }
      });
    }

    const goVer = headerSlot.querySelector("[data-prof-go-verify]");
    if (goVer) goVer.addEventListener("click", () => selectSection("verification"));
  };

  /* ------------------------------------------------------------------------
     6. Section Menu (role="tablist") & Active Panel Mounting
     ------------------------------------------------------------------------ */
  const renderTablist = () => {
    tablistEl.innerHTML = SECTIONS.map(
      (s) => `
        <button
          type="button"
          class="prof-tab"
          role="tab"
          id="tab-${s.id}"
          aria-selected="${activeSection === s.id}"
          aria-controls="panel-${s.id}"
          tabindex="${activeSection === s.id ? "0" : "-1"}"
          data-prof-tab="${s.id}"
        >
          <span>${escapeHtml(s.label)}</span>
        </button>
      `
    ).join("");

    const tabs = Array.from(tablistEl.querySelectorAll("[data-prof-tab]"));
    tabs.forEach((btn, idx) => {
      btn.addEventListener("click", () => selectSection(btn.getAttribute("data-prof-tab")));
      btn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          e.preventDefault();
          const next = tabs[(idx + 1) % tabs.length];
          selectSection(next.getAttribute("data-prof-tab"), true);
        } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
          e.preventDefault();
          const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
          selectSection(prev.getAttribute("data-prof-tab"), true);
        }
      });
    });
  };

  const mountActiveSection = () => {
    if (activeHandle && typeof activeHandle.destroy === "function") {
      activeHandle.destroy();
      activeHandle = null;
    }

    panelEl.id = `panel-${activeSection}`;
    panelEl.setAttribute("aria-labelledby", `tab-${activeSection}`);

    if (activeSection === "details") {
      activeHandle = renderDetailsSection(panelEl, {
        requestReauth,
        requestVerifyCode,
      });
    } else if (activeSection === "verification") {
      activeHandle = renderVerificationSection(panelEl, {
        goSection: (sec) => selectSection(sec),
      });
    } else if (activeSection === "security") {
      activeHandle = renderSecuritySection(panelEl, {
        requestReauth,
        goSection: (sec) => selectSection(sec),
      });
    } else if (activeSection === "devices") {
      activeHandle = renderDevicesSection(panelEl, {
        openChangePassword: () => {
          selectSection("security");
          if (activeHandle && typeof activeHandle.openPasswordPanel === "function") {
            activeHandle.openPasswordPanel();
          }
        },
      });
    } else if (activeSection === "preferences") {
      activeHandle = renderPreferencesSection(panelEl, "preferences");
    } else if (activeSection === "notifications") {
      activeHandle = renderPreferencesSection(panelEl, "notifications");
    } else {
      activeHandle = renderPrivacySection(panelEl);
    }
  };

  const selectSection = (nextId, focusTab = false) => {
    if (!SECTIONS.some((s) => s.id === nextId) || nextId === activeSection) return;
    confirmDiscardIfEditing(() => {
      activeSection = nextId;
      store.updatePreferences({ lastProfileSection: nextId });
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${nextId}`);
      renderTablist();
      mountActiveSection();
      if (focusTab) {
        const t = tablistEl.querySelector(`[data-prof-tab="${nextId}"]`);
        if (t) t.focus();
      } else {
        requestAnimationFrame(() => {
          const h = panelEl.querySelector("h2");
          if (h) {
            if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
            h.focus();
          }
        });
      }
    });
  };

  /* ------------------------------------------------------------------------
     7. Keyboard Shortcuts ("[" / "]" sections, "E" edit first row)
     ------------------------------------------------------------------------ */
  document.addEventListener("keydown", (e) => {
    if (isTypingContext(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const idx = SECTIONS.findIndex((s) => s.id === activeSection);
    if (e.key === "[") {
      e.preventDefault();
      selectSection(SECTIONS[(idx - 1 + SECTIONS.length) % SECTIONS.length].id);
    } else if (e.key === "]") {
      e.preventDefault();
      selectSection(SECTIONS[(idx + 1) % SECTIONS.length].id);
    } else if (e.key.toLowerCase() === "e" && activeHandle && typeof activeHandle.startFirstEdit === "function") {
      e.preventDefault();
      activeHandle.startFirstEdit();
    }
  });

  store.subscribe(() => {
    renderHeader();
    if (activeHandle && typeof activeHandle.refresh === "function" && (!activeHandle.isEditing || !activeHandle.isEditing())) {
      activeHandle.refresh();
    }
  });

  document.addEventListener("xionex:open-change-password", () => {
    selectSection("security");
    if (activeHandle && typeof activeHandle.openPasswordPanel === "function") {
      activeHandle.openPasswordPanel();
    }
  });

  document.addEventListener("xionex:signout-others", () => {
    selectSection("devices");
    window.setTimeout(() => {
      if (activeHandle && typeof activeHandle.triggerSignOutOthers === "function") {
        activeHandle.triggerSignOutOthers();
      }
    }, 420);
  });

  document.addEventListener("xionex:download-data", () => {
    selectSection("privacy");
    window.setTimeout(() => {
      if (activeHandle && typeof activeHandle.triggerDownload === "function") {
        activeHandle.triggerDownload();
      }
    }, 80);
  });

  /* ------------------------------------------------------------------------
     8. Initial 700ms Skeleton Reveal
     ------------------------------------------------------------------------ */
  const reveal = () => {
    if (skeletonEl) {
      skeletonEl.hidden = true;
      skeletonEl.setAttribute("aria-busy", "false");
    }
    workspaceEl.hidden = false;
    renderHeader();
    renderTablist();
    mountActiveSection();

    const params = new URLSearchParams(window.location.search);
    const act = params.get("action");
    if (act === "password") {
      selectSection("security");
      if (activeHandle && typeof activeHandle.openPasswordPanel === "function") {
        activeHandle.openPasswordPanel();
      }
    } else if (act === "signout-others") {
      selectSection("devices");
      window.setTimeout(() => {
        if (activeHandle && typeof activeHandle.triggerSignOutOthers === "function") {
          activeHandle.triggerSignOutOthers();
        }
      }, 420);
    } else if (act === "download") {
      selectSection("privacy");
      window.setTimeout(() => {
        if (activeHandle && typeof activeHandle.triggerDownload === "function") {
          activeHandle.triggerDownload();
        }
      }, 80);
    }
  };

  if (isMotionOff()) reveal();
  else window.setTimeout(reveal, SKELETON_MS);
});
