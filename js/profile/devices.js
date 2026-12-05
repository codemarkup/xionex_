/* ==========================================================================
   Xionex Profile — Devices & Activity Section (/js/profile/devices.js)
   - First-load skeleton shimmer + ?debug=activityfail ("Couldn't load activity. [Retry]")
   - Active sessions list: device icon, "Chrome 131 on Windows Desktop · Lahore, PK",
     relative last active (exact on hover), "This device" chip, "Sign out" with
     6s Undo toast on others, "Sign out of all other devices" confirmation modal
     stating count + toast; current device uses normal Sign out flow
   - Recent sign-in activity table: Date & time, Device, Place, Result chip
     (Success / Blocked with icon + text), "Not you?" .btn-link -> recovery modal
     (Change password, Sign out other devices, Support "Something looks suspicious")
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isMotionOff() {
  return (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
}

function formatRelative(iso, store) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 2) return "Active now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  return store ? store.formatDate(iso).split(",")[0] : `${days}d ago`;
}

function deviceIcon(deviceStr) {
  const lower = String(deviceStr || "").toLowerCase();
  if (lower.includes("iphone") || lower.includes("android") || lower.includes("mobile")) {
    return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01"/></svg>';
  }
  return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 20h8"/><path d="M12 18v2"/></svg>';
}

function resultChipHtml(result) {
  if (result === "Blocked") {
    return `<span class="chip chip--sm chip--failed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>Blocked</span></span>`;
  }
  return `<span class="chip chip--sm chip--completed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span>Success</span></span>`;
}

export function renderDevicesSection(container, helpers = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  let loading = !isMotionOff();
  let failed = (() => {
    try {
      return new URLSearchParams(window.location.search).getAll("debug").includes("activityfail");
    } catch {
      return false;
    }
  })();

  const openSignOutOthersModal = (otherCount) => {
    const modal = document.getElementById("signout-others-modal");
    if (!modal) return;
    const copyEl = modal.querySelector("[data-so-others-copy]");
    const confirmBtn = modal.querySelector("[data-so-others-confirm]");
    const cancelBtns = modal.querySelectorAll("[data-so-others-cancel]");

    if (copyEl) {
      copyEl.textContent = `This will end ${otherCount} other active ${otherCount === 1 ? "session" : "sessions"}. Your current device will stay signed in.`;
    }
    const closeM = () => {
      if (ui && ui.modal) ui.modal.close();
      else {
        modal.classList.remove("is-open");
        modal.hidden = true;
      }
    };
    cancelBtns.forEach((b) => (b.onclick = closeM));
    if (confirmBtn) {
      confirmBtn.onclick = () => {
        const removed = store.signOutOtherSessions();
        closeM();
        render();
        if (ui && ui.toast) {
          ui.toast.show({
            title: `Signed out of ${removed.length} other ${removed.length === 1 ? "device" : "devices"}`,
            message: "Only this device remains active.",
            variant: "accent",
            duration: 3400,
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

  const openNotYouModal = (entry) => {
    const modal = document.getElementById("not-you-modal");
    if (!modal) return;
    const copyEl = modal.querySelector("[data-ny-copy]");
    const pwBtn = modal.querySelector("[data-ny-pw]");
    const soBtn = modal.querySelector("[data-ny-signout-others]");
    const cancelBtns = modal.querySelectorAll("[data-ny-cancel]");

    if (copyEl) {
      copyEl.textContent = `Don't recognise "${entry.device}" (${entry.location}) on ${store.formatDate(entry.at)}? Take these steps to secure your account.`;
    }
    const closeM = () => {
      if (ui && ui.modal) ui.modal.close();
      else {
        modal.classList.remove("is-open");
        modal.hidden = true;
      }
    };
    cancelBtns.forEach((b) => (b.onclick = closeM));
    if (pwBtn) {
      pwBtn.onclick = () => {
        closeM();
        if (helpers.openChangePassword) helpers.openChangePassword();
      };
    }
    if (soBtn) {
      soBtn.onclick = () => {
        const removed = store.signOutOtherSessions();
        closeM();
        render();
        if (ui && ui.toast) {
          ui.toast.show({
            title: `Signed out of ${removed.length} other ${removed.length === 1 ? "device" : "devices"}`,
            message: "Now change your password to finish securing your account.",
            variant: "accent",
            duration: 3800,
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

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;

    if (loading) {
      container.innerHTML = `
        <div class="prof-sec-stack" aria-busy="true" aria-label="Loading devices and activity" data-heuristic="H1">
          <div class="widget-skeleton" style="min-height: 180px;">
            <span class="skeleton" style="width: 160px; height: 20px;"></span>
            <span class="skeleton" style="width: 100%; height: 48px;"></span>
            <span class="skeleton" style="width: 100%; height: 48px;"></span>
          </div>
          <div class="widget-skeleton" style="min-height: 220px;">
            <span class="skeleton" style="width: 180px; height: 20px;"></span>
            <span class="skeleton" style="width: 100%; height: 36px;"></span>
            <span class="skeleton" style="width: 100%; height: 36px;"></span>
          </div>
        </div>
      `;
      return;
    }

    const sessions = Array.isArray(p.sessions) ? p.sessions : [];
    const otherSessions = sessions.filter((s) => !s.current);
    const history = Array.isArray(p.signInHistory) ? p.signInHistory : [];

    container.innerHTML = `
      <div class="prof-sec-stack">
        <!-- Active Sessions Card -->
        <section class="prof-card" aria-labelledby="dev-sessions-title" data-heuristic="H6">
          <div class="widget-panel__head">
            <h2 id="dev-sessions-title" class="eyebrow">Active sessions</h2>
            <span class="chip chip--sm">Demo data</span>
          </div>

          <div class="prof-rows">
            ${sessions
              .map((s) => {
                const exact = store.formatDate(s.lastActiveAt);
                const rel = formatRelative(s.lastActiveAt, store);
                return `
                  <div class="prof-session-row">
                    <div class="prof-session-left">
                      <span class="prof-device-icon">${deviceIcon(s.device)}</span>
                      <div style="display:flex; flex-direction:column; gap:3px; min-width:0;">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                          <span style="font-size:var(--type-body-s); font-weight:500;">${escapeHtml(s.browser)} on ${escapeHtml(s.device)} &middot; ${escapeHtml(s.location)}</span>
                          ${s.current ? `<span class="chip chip--sm chip--completed" data-heuristic="H1">This device</span>` : ""}
                        </div>
                        <span class="text-muted num" style="font-size:0.75rem;" title="${escapeHtml(exact)}" data-tooltip="${escapeHtml(exact)}">${escapeHtml(rel)}</span>
                      </div>
                    </div>
                    ${
                      s.current
                        ? `<button type="button" class="btn-link" style="color:var(--color-text-muted);" data-dev-signout-current>Sign out</button>`
                        : `<button type="button" class="btn-link" data-dev-signout-one="${escapeHtml(s.id)}" data-heuristic="H3">Sign out</button>`
                    }
                  </div>
                `;
              })
              .join("")}
          </div>

          ${
            otherSessions.length
              ? `
                <div style="display:flex; justify-content:flex-end; padding-top:4px;">
                  <button type="button" class="btn btn--secondary btn--sm" data-dev-signout-all data-heuristic="H5">
                    Sign out of all other devices (${otherSessions.length})
                  </button>
                </div>
              `
              : `<p class="text-muted" style="font-size:0.75rem;">Only this device is signed in.</p>`
          }
        </section>

        <!-- Recent Sign-In Activity Card -->
        <section class="prof-card" aria-labelledby="dev-activity-title" data-heuristic="H4">
          <div class="widget-panel__head">
            <h2 id="dev-activity-title" class="eyebrow">Recent sign-in activity</h2>
            <span class="chip chip--sm">Demo data</span>
          </div>

          ${
            failed
              ? `
                <div class="alert-banner" role="alert" data-heuristic="H9">
                  <div class="alert-banner__body">
                    <span>Couldn't load activity.</span>
                  </div>
                  <button type="button" class="btn btn--secondary btn--sm" data-dev-retry>Retry</button>
                </div>
              `
              : `
                <div class="prof-activity-table-wrap">
                  <table class="prof-activity-table">
                    <thead>
                      <tr>
                        <th scope="col">Date and time</th>
                        <th scope="col">Device</th>
                        <th scope="col">Place</th>
                        <th scope="col">Result</th>
                        <th scope="col"><span class="sr-only">Action</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      ${history
                        .map(
                          (h, idx) => `
                            <tr>
                              <td class="num" style="white-space:nowrap;">${escapeHtml(store.formatDate(h.at))}</td>
                              <td>${escapeHtml(h.device)}</td>
                              <td class="text-muted">${escapeHtml(h.location)}</td>
                              <td>${resultChipHtml(h.result)}</td>
                              <td style="text-align:right;">
                                <button type="button" class="btn-link" style="min-height:32px;" data-dev-not-you="${idx}" data-heuristic="H9">Not you?</button>
                              </td>
                            </tr>
                          `
                        )
                        .join("")}
                    </tbody>
                  </table>
                </div>
              `
          }
        </section>
      </div>
    `;

    const curBtn = container.querySelector("[data-dev-signout-current]");
    if (curBtn) {
      curBtn.addEventListener("click", () => {
        const trigger = document.querySelector("[data-sign-out-trigger]");
        if (trigger) trigger.click();
      });
    }

    container.querySelectorAll("[data-dev-signout-one]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-dev-signout-one");
        const removed = store.removeSession(id);
        render();
        if (removed && ui && ui.toast) {
          ui.toast.show({
            title: `Signed out of ${removed.device}`,
            message: "You can undo this for 6 seconds.",
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              store.restoreSession(removed);
              render();
            },
          });
        }
      });
    });

    const allBtn = container.querySelector("[data-dev-signout-all]");
    if (allBtn) {
      allBtn.addEventListener("click", () => openSignOutOthersModal(otherSessions.length));
    }

    const retryBtn = container.querySelector("[data-dev-retry]");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        failed = false;
        render();
      });
    }

    container.querySelectorAll("[data-dev-not-you]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const entry = history[Number(btn.getAttribute("data-dev-not-you"))];
        if (entry) openNotYouModal(entry);
      });
    });
  };

  render();
  if (loading) {
    window.setTimeout(() => {
      loading = false;
      render();
    }, 360);
  }

  return {
    refresh: render,
    triggerSignOutOthers() {
      const p = store ? store.getProfile() : null;
      const count = p && Array.isArray(p.sessions) ? p.sessions.filter((s) => !s.current).length : 0;
      if (count > 0) openSignOutOthersModal(count);
    },
    isEditing: () => false,
    discardEdit: () => {},
    destroy: () => {},
  };
}
