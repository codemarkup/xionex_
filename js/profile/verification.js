/* ==========================================================================
   Xionex Profile — Verification Section & 3-Step Verify Identity Drawer
   (/js/profile/verification.js)
   - Tier ladder (Basic, Verified, Premium) reading directly from store.getTierLimits()
     so Send and Exchange always show identical limits
   - 4-item checklist (Email verified, Phone added, Identity details, First deposit)
   - Simulated "Verify identity" drawer: 3 steps (CNIC front, CNIC back, Selfie)
     with rules before choosing, upload progress, Review -> In review -> Verified
     after 6s (3s with ?debug=fast) + bell notification
   ========================================================================== */

import { escapeHtml, safeUrl } from "../shared/escape.js";

function fmtPkr(n) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(n, "PKR", 0);
  }
  return Number(n || 0).toLocaleString("en-US");
}

function isFastDebug() {
  try {
    return new URLSearchParams(window.location.search).getAll("debug").includes("fast");
  } catch {
    return false;
  }
}

export function renderVerificationSection(container, helpers = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;

    const tiers = ["Basic", "Verified", "Premium"].map((name) => ({
      name,
      limits: store.getTierLimits(name),
      current: p.tier === name,
    }));

    const v = p.verification || {};
    const hasDeposit =
      Boolean(v.firstDeposit) ||
      store.getTransactions({ type: "Deposit" }).length > 0 ||
      store.getWallets().some((w) => Number(w.balance) > 0);

    const checklist = [
      {
        label: "Email verified",
        done: true,
        actionLabel: "Review email",
        action: () => helpers.goSection && helpers.goSection("details"),
      },
      {
        label: "Phone verified",
        done: true,
        actionLabel: "Add phone",
        action: () => helpers.goSection && helpers.goSection("details"),
      },
      {
        label: "Identity details",
        done: Boolean(p.tier === "Verified" || p.tier === "Premium"),
        actionLabel: p.verificationReview === "in_review" ? "In review…" : "Verify identity",
        action: () => openVerifyDrawer(),
      },
      {
        label: "First deposit",
        done: hasDeposit,
        actionLabel: "Add money",
        href: "./dashboard.html",
      },
    ];

    const canStartVerify = p.tier === "Basic" && p.verificationReview !== "in_review";

    container.innerHTML = `
      <section class="prof-card" aria-labelledby="prof-ver-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="prof-ver-title" class="eyebrow">Verification &amp; limits</h2>
          ${
            p.verificationReview === "in_review"
              ? `<span class="chip chip--sm chip--pending" data-heuristic="H1">In review…</span>`
              : `<span class="chip chip--sm chip--completed" data-heuristic="H2">${escapeHtml(p.tier)} tier</span>`
          }
        </div>

        <!-- Tier Ladder (exact match with Send & Exchange limits) -->
        <div class="prof-tier-grid" data-heuristic="H2">
          ${tiers
            .map(
              (t) => `
                <div class="prof-tier-card${t.current ? " is-current" : ""}">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
                    <span class="prof-tier-card__name">${t.name}</span>
                    ${t.current ? `<span class="chip chip--sm chip--completed">Current tier</span>` : ""}
                  </div>
                  <div class="prof-tier-card__limit num">Per transfer: PKR ${fmtPkr(t.limits.maxPerTransferPkr)}</div>
                  <div class="prof-tier-card__limit num">Daily limit: PKR ${fmtPkr(t.limits.dailyPkr)}</div>
                </div>
              `
            )
            .join("")}
        </div>

        <!-- Checklist (H6) -->
        <div class="prof-check-list" data-heuristic="H6">
          ${checklist
            .map(
              (item, idx) => `
                <div class="prof-check-row">
                  <span style="display:inline-flex; align-items:center; gap:10px; font-size:var(--type-body-s);">
                    <span class="chip chip--sm ${item.done ? "chip--completed" : ""}">
                      ${item.done ? "Done" : "Pending"}
                    </span>
                    <span>${escapeHtml(item.label)}</span>
                  </span>
                  ${
                    item.done
                      ? `<span class="text-muted" style="font-size:0.75rem;">Completed</span>`
                      : safeUrl(item.href)
                      ? `<a href="${escapeHtml(safeUrl(item.href))}" class="btn-link">${escapeHtml(item.actionLabel)}</a>`
                      : `<button type="button" class="btn-link" data-ver-check-idx="${idx}">${escapeHtml(item.actionLabel)}</button>`
                  }
                </div>
              `
            )
            .join("")}
        </div>

        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding-top:4px;">
          <p class="text-muted" style="font-size:0.75rem;">Documents are encrypted and reviewed securely.</p>
          ${
            canStartVerify
              ? `<button type="button" class="btn btn--primary" data-start-verify>Verify identity</button>`
              : p.verificationReview === "in_review"
              ? `<button type="button" class="btn btn--secondary" disabled>Verification in review&hellip;</button>`
              : `<span class="chip chip--sm chip--completed">Identity verified</span>`
          }
        </div>
      </section>
    `;

    const startBtn = container.querySelector("[data-start-verify]");
    if (startBtn) startBtn.addEventListener("click", openVerifyDrawer);

    container.querySelectorAll("[data-ver-check-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = checklist[Number(btn.getAttribute("data-ver-check-idx"))];
        if (item && item.action) item.action();
      });
    });
  };

  /* ------------------------------------------------------------------------
     3-Step Simulated "Verify identity" Right-Hand Drawer
     ------------------------------------------------------------------------ */
  const openVerifyDrawer = () => {
    const backdrop = document.getElementById("verify-id-drawer");
    if (!backdrop) return;
    const titleEl = backdrop.querySelector("[data-ver-drawer-title]");
    const bodyEl = backdrop.querySelector("[data-ver-drawer-body]");
    const footerEl = backdrop.querySelector("[data-ver-drawer-footer]");
    const closeBtns = backdrop.querySelectorAll("[data-ver-drawer-close]");

    const STEPS = [
      { key: "front", label: "Step 1 of 3 · CNIC front", desc: "Upload a clear demo image of the front of your CNIC." },
      { key: "back", label: "Step 2 of 3 · CNIC back", desc: "Upload a clear demo image of the back of your CNIC." },
      { key: "selfie", label: "Step 3 of 3 · Selfie", desc: "Upload a quick demo selfie to match your ID." },
      { key: "review", label: "Review & submit", desc: "Check all three demo files before submitting for instant review." },
    ];

    let stepIdx = 0;
    const files = { front: null, back: null, selfie: null };
    let fileErr = "";

    const closeDrawer = () => {
      backdrop.classList.remove("is-open");
      document.body.classList.remove("is-scroll-locked");
      window.setTimeout(() => {
        backdrop.hidden = true;
      }, 200);
    };

    closeBtns.forEach((b) => {
      b.onclick = closeDrawer;
    });

    const renderStep = () => {
      const s = STEPS[stepIdx];
      if (titleEl) titleEl.textContent = s.label;

      if (s.key === "review") {
        bodyEl.innerHTML = `
          <div style="display:flex; flex-direction:column; gap:12px;">
            <p class="text-muted" style="font-size:var(--type-body-s);">${escapeHtml(s.desc)}</p>
            ${["front", "back", "selfie"]
              .map(
                (k) => `
                  <div class="prof-check-row">
                    <span style="font-size:var(--type-body-s); text-transform:capitalize;">${k === "selfie" ? "Selfie" : `CNIC ${k}`}</span>
                    <span class="chip chip--sm chip--completed">${escapeHtml(files[k] ? files[k].name : "Ready")}</span>
                  </div>
                `
              )
              .join("")}
          </div>
        `;
        footerEl.innerHTML = `
          <button type="button" class="btn btn--ghost" data-vd-back>Back</button>
          <button type="button" class="btn btn--primary" data-vd-submit>Submit verification</button>
        `;
        footerEl.querySelector("[data-vd-back]").onclick = () => {
          stepIdx = 2;
          renderStep();
        };
        footerEl.querySelector("[data-vd-submit]").onclick = () => {
          store.updateProfile({ verificationReview: "in_review" });
          closeDrawer();
          render();
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Verification submitted",
              message: "In review — your tier will update shortly (demo).",
              variant: "neutral",
              duration: 3000,
            });
          }
          const delayMs = isFastDebug() ? 3000 : 6000;
          window.setTimeout(async () => {
            // BACKEND HOOK: upgrade tier server-side via request_verification_demo RPC
            if (window.XionexBackend && window.XionexBackend.enabled && window.XionexBackend.money) {
              await window.XionexBackend.money.requestVerificationDemo();
            }
            store.updateProfile({
              tier: "Verified",
              verificationReview: "verified",
              verification: { identityDetails: true },
            });
            store.addNotification({
              title: "Identity verified — Verified tier unlocked",
              message: "Your limits increased to PKR 2,000,000 per transfer and PKR 5,000,000 per day.",
            });
            if (ui && ui.toast) {
              ui.toast.show({
                title: "You're now Verified",
                message: "Send and Exchange limits updated immediately.",
                variant: "accent",
                duration: 4000,
              });
            }
          }, delayMs);
        };
        return;
      }

      const curFile = files[s.key];
      bodyEl.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:14px;">
          <p class="text-muted" style="font-size:var(--type-body-s);">${escapeHtml(s.desc)}</p>
          <p class="text-muted" style="font-size:0.75rem;" data-heuristic="H5">PNG or JPG &middot; up to 5 MB</p>
          <div style="display:flex; flex-direction:column; gap:10px; padding:16px; border:1px dashed var(--color-border-strong); border-radius:var(--radius-md); align-items:center;">
            <button type="button" class="btn btn--secondary btn--sm" data-vd-pick>Choose file</button>
            <input type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" hidden data-vd-file>
            ${
              curFile
                ? `<span class="chip chip--sm chip--completed">${escapeHtml(curFile.name)} (100%)</span>`
                : `<span class="text-muted" style="font-size:0.75rem;">No file chosen yet</span>`
            }
          </div>
          <p class="field__feedback field__feedback--error" role="alert" ${fileErr ? "" : "hidden"}>${escapeHtml(fileErr)}</p>
        </div>
      `;

      footerEl.innerHTML = `
        <button type="button" class="btn btn--ghost" data-vd-back>${stepIdx === 0 ? "Cancel" : "Back"}</button>
        <button type="button" class="btn btn--primary" data-vd-next ${curFile ? "" : "disabled"}>Continue</button>
      `;

      const pickBtn = bodyEl.querySelector("[data-vd-pick]");
      const fileInp = bodyEl.querySelector("[data-vd-file]");
      pickBtn.onclick = () => fileInp.click();
      fileInp.onchange = () => {
        const f = fileInp.files && fileInp.files[0];
        if (!f) return;
        fileErr = "";
        if (!/\.(png|jpe?g)$/i.test(f.name) && !f.type.startsWith("image/")) {
          fileErr = "Choose a PNG or JPG image.";
          renderStep();
          return;
        }
        if (f.size > 5 * 1024 * 1024) {
          fileErr = `File is too large (${(f.size / (1024 * 1024)).toFixed(1)} MB). Maximum is 5 MB.`;
          renderStep();
          return;
        }
        files[s.key] = { name: f.name, size: f.size };
        renderStep();
      };

      footerEl.querySelector("[data-vd-back]").onclick = () => {
        if (stepIdx === 0) closeDrawer();
        else {
          stepIdx -= 1;
          renderStep();
        }
      };
      footerEl.querySelector("[data-vd-next]").onclick = () => {
        if (!files[s.key]) return;
        stepIdx += 1;
        renderStep();
      };
    };

    backdrop.hidden = false;
    document.body.classList.add("is-scroll-locked");
    requestAnimationFrame(() => {
      backdrop.classList.add("is-open");
      if (titleEl) titleEl.focus();
    });
    renderStep();
  };

  render();

  return {
    refresh: render,
    isEditing: () => false,
    discardEdit: () => {},
    destroy: () => {},
  };
}
