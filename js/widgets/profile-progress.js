/* ==========================================================================
   Xionex Dashboard Widget: Complete-Your-Profile Card
   (/js/widgets/profile-progress.js)
   - Verification checklist: Email verified, Phone added, Identity details, First deposit
   - SVG progress ring + "3 of 4 complete" text
   - Incomplete items link directly to the right page or Add Money modal
   - Syncs sidebar verification summary for H4 consistency
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");
  }

  function safeUrl(raw) {
    const s = String(raw == null ? "" : raw).trim().replace(/[\u0000-\u001F\u007F]+/g, "");
    if (!s) return "#";
    if (s.startsWith("#") || s.startsWith("./") || s.startsWith("../") || (s.startsWith("/") && !s.startsWith("//"))) return s;
    const l = s.toLowerCase();
    if (l.startsWith("https://") || l.startsWith("http://") || l.startsWith("mailto:")) return s;
    return "#";
  }

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function hasRegisteredPhone(email) {
    if (!email) return false;
    if (email.toLowerCase() === "demo@xionex.com") return true;
    try {
      const raw = localStorage.getItem("xionex_users_v1");
      if (!raw) return true;
      const users = JSON.parse(raw);
      const match = Array.isArray(users)
        ? users.find((u) => u && String(u.email || "").toLowerCase() === email.toLowerCase())
        : null;
      return match ? Boolean(match.phone) : true;
    } catch {
      return true;
    }
  }

  function evaluateSteps() {
    const session = Xionex.store ? Xionex.store.getSession() : null;
    const prefs = Xionex.store ? Xionex.store.getPreferences() : {};
    const wallets = Xionex.store ? Xionex.store.getWallets() : [];
    const deposits = Xionex.store
      ? Xionex.store.getTransactions({ type: "Deposit", status: "Completed" })
      : [];

    const hasDeposit =
      deposits.length > 0 || wallets.some((w) => Number(w.balance) > 0);
    const emailDone = Boolean(session && session.email);
    const phoneDone = Boolean(
      prefs.phoneVerified || hasRegisteredPhone(session && session.email)
    );
    const identityDone = Boolean(prefs.identityVerified);

    return [
      {
        id: "email",
        label: "Email verified",
        done: emailDone,
        actionType: "route",
        href: "./profile.html#verification",
      },
      {
        id: "phone",
        label: "Phone added",
        done: phoneDone,
        actionType: "route",
        href: "./profile.html#verification",
      },
      {
        id: "identity",
        label: "Identity details",
        done: identityDone,
        actionType: "route",
        href: "./profile.html#verification",
      },
      {
        id: "deposit",
        label: "First deposit",
        done: hasDeposit,
        actionType: "add-money",
      },
    ];
  }

  function mount(slotEl) {
    if (!slotEl || !Xionex.store) return;

    let loaded = false;
    let failed = false;

    const renderSkeleton = () => {
      slotEl.innerHTML = `
        <div class="widget-skeleton" aria-busy="true" aria-label="Loading profile checklist" data-heuristic="H1">
          <div style="display:flex; align-items:center; gap:14px;">
            <span class="skeleton" style="width:56px; height:56px; border-radius:50%; flex-shrink:0;"></span>
            <div style="display:flex; flex-direction:column; gap:8px; flex:1;">
              <span class="skeleton" style="width:120px; height:14px;"></span>
              <span class="skeleton" style="width:90px; height:12px;"></span>
            </div>
          </div>
          <span class="skeleton" style="width:100%; height:34px;"></span>
          <span class="skeleton" style="width:100%; height:34px;"></span>
          <span class="skeleton" style="width:100%; height:34px;"></span>
        </div>
      `;
    };

    const renderError = () => {
      slotEl.innerHTML = `
        <section class="widget-panel" aria-label="Profile progress error">
          <div class="widget-panel__head">
            <span class="eyebrow">Complete your profile</span>
          </div>
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load verification checklist.</span>
            </div>
            <button type="button" class="btn btn--secondary btn--sm" data-profile-retry>Retry</button>
          </div>
        </section>
      `;
      const btn = slotEl.querySelector("[data-profile-retry]");
      if (btn) {
        btn.addEventListener("click", () => {
          failed = false;
          renderSkeleton();
          window.setTimeout(() => {
            loaded = true;
            renderContent();
          }, isMotionOff() ? 0 : 420);
        });
      }
    };

    const renderContent = () => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;

      const steps = evaluateSteps();
      const total = steps.length;
      const completed = steps.filter((s) => s.done).length;
      const pct = completed / total;

      const R = 22;
      const C = 2 * Math.PI * R;
      const dashOffset = (C * (1 - pct)).toFixed(2);

      const listHtml = steps
        .map((step) => {
          if (step.done) {
            return `
              <div class="profile-check-item is-done">
                <span class="profile-check-item__left">
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                    <path d="m8.5 12.5 2.3 2.3 4.7-5.1"></path>
                  </svg>
                  <span>${step.label}</span>
                </span>
                <span style="font-size:0.75rem; font-weight:500; color:var(--color-accent);">Done</span>
              </div>
            `;
          }

          if (step.actionType === "add-money") {
            return `
              <button
                type="button"
                class="profile-check-item"
                style="width:100%; text-align:left;"
                data-profile-add-money
              >
                <span class="profile-check-item__left">
                  <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                  </svg>
                  <span>${step.label}</span>
                </span>
                <span style="font-size:0.75rem; font-weight:500; color:var(--color-champagne);">Add &rarr;</span>
              </button>
            `;
          }

          return `
            <a
              class="profile-check-item"
              href="${escapeHtml(safeUrl(step.href))}"
              data-profile-route="${escapeHtml(safeUrl(step.href))}"
            >
              <span class="profile-check-item__left">
                <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9"></circle>
                </svg>
                <span>${step.label}</span>
              </span>
              <span style="font-size:0.75rem; font-weight:500; color:var(--color-champagne);">Finish &rarr;</span>
            </a>
          `;
        })
        .join("");

      slotEl.innerHTML = `
        <section class="widget-panel" aria-labelledby="profile-progress-title" data-heuristic="H6">
          <div class="profile-card__head">
            <div class="profile-ring" aria-hidden="true">
              <svg viewBox="0 0 56 56">
                <circle cx="28" cy="28" r="${R}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="5"></circle>
                <circle
                  cx="28"
                  cy="28"
                  r="${R}"
                  fill="none"
                  stroke="var(--color-accent)"
                  stroke-width="5"
                  stroke-linecap="round"
                  stroke-dasharray="${C.toFixed(2)}"
                  stroke-dashoffset="${dashOffset}"
                ></circle>
              </svg>
              <span class="profile-ring__num">${completed}/${total}</span>
            </div>

            <div>
              <h2 id="profile-progress-title" class="eyebrow">Complete your profile</h2>
              <p class="num" style="font-size: var(--type-caption); font-weight:500; color: var(--color-text); margin-top: 4px;">
                ${completed} of ${total} complete
              </p>
              <p class="text-muted" style="font-size: 11px; margin-top: 2px;">
                ${completed === total ? "Full transfer limits unlocked." : "Finish verification to unlock higher limits."}
              </p>
            </div>
          </div>

          <div class="profile-checklist">
            ${listHtml}
          </div>
        </section>
      `;

      slotEl.querySelectorAll("[data-profile-route]").forEach((link) => {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          const href = link.getAttribute("data-profile-route");
          if (Xionex.app && Xionex.app.navigateTo) {
            Xionex.app.navigateTo(href);
          } else {
            window.location.href = href;
          }
        });
      });

      const addBtn = slotEl.querySelector("[data-profile-add-money]");
      if (addBtn) {
        addBtn.addEventListener("click", () => {
          if (Xionex.widgets.hero && Xionex.widgets.hero.openAddMoney) {
            Xionex.widgets.hero.openAddMoney("PKR");
          }
        });
      }
    };

    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent();
    }, isMotionOff() ? 0 : 780);

    Xionex.store.subscribe(() => {
      if (loaded && !failed) renderContent();
    });

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "profile-progress") {
        failed = true;
        renderError();
      }
    });
  }

  Xionex.widgets.profileProgress = { mount };
})(window);
