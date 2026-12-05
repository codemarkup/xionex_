/* ==========================================================================
   Xionex Profile — Preferences & Notifications Sections
   (/js/profile/preferences.js)
   - Preferences: Default wallet (funded), Display currency (config/currencies.js),
     Date/time format with live preview, Hide balance by default (synced with B),
     Pause animations (synced with html.is-motion-paused), Language (disabled:
     "More languages are planned"), instant save + "Saved" + 6s Undo toast,
     "Reset to defaults" with Undo.
   - Notifications: Transfer updates, Rate alerts, Support replies, Security
     alerts (ON & disabled with tooltip), "Send me a test notification".
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const DEFAULT_USER_PREFS = {
  defaultWallet: "PKR",
  displayCurrency: "PKR",
  dateFormat: "DD MMM YYYY",
  hideBalance: false,
  pauseAnimations: false,
};

export function renderPreferencesSection(container, mode = "preferences") {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const currencies = window.Xionex && window.Xionex.currencies;

  let savedFlag = false;
  let savedTimer = null;

  const flashSaved = () => {
    savedFlag = true;
    if (savedTimer) window.clearTimeout(savedTimer);
    const pill = container.querySelector("[data-pref-saved]");
    if (pill) {
      pill.hidden = false;
      pill.textContent = "Saved";
    }
    savedTimer = window.setTimeout(() => {
      savedFlag = false;
      const p = container.querySelector("[data-pref-saved]");
      if (p) p.hidden = true;
    }, 2400);
  };

  const applyPrefChange = (patch, label) => {
    const prof = store.getProfile();
    const prevPrefs = { ...(prof.preferences || DEFAULT_USER_PREFS) };
    const nextPrefs = { ...prevPrefs, ...patch };
    store.updateProfile({ preferences: nextPrefs });

    // Sync shared shell preferences
    const shellPatch = {};
    if (typeof patch.hideBalance === "boolean") shellPatch.hideBalance = patch.hideBalance;
    if (patch.defaultWallet) shellPatch.lastWalletCode = patch.defaultWallet;
    if (Object.keys(shellPatch).length) store.updatePreferences(shellPatch);

    if (typeof patch.pauseAnimations === "boolean") {
      document.documentElement.classList.toggle("is-motion-paused", patch.pauseAnimations);
      try {
        localStorage.setItem("xionex_pause_animations", patch.pauseAnimations ? "1" : "0");
      } catch {
        // Ignore
      }
    }

    render();
    flashSaved();

    if (ui && ui.toast) {
      ui.toast.show({
        title: `${label} saved`,
        message: "Applied across your workspace.",
        variant: "accent",
        duration: 6000,
        actionLabel: "Undo",
        onAction: () => {
          store.updateProfile({ preferences: prevPrefs });
          store.updatePreferences({ hideBalance: prevPrefs.hideBalance, lastWalletCode: prevPrefs.defaultWallet });
          document.documentElement.classList.toggle("is-motion-paused", Boolean(prevPrefs.pauseAnimations));
          try {
            localStorage.setItem("xionex_pause_animations", prevPrefs.pauseAnimations ? "1" : "0");
          } catch {
            // Ignore
          }
          render();
        },
      });
    }
  };

  const renderPreferences = (p) => {
    const pref = { ...DEFAULT_USER_PREFS, ...(p.preferences || {}) };
    const shellPrefs = store.getPreferences();
    const hideBal = Boolean(shellPrefs.hideBalance);
    const wallets = store.getWallets();
    const fundedWallets = wallets.filter((w) => Number(w.balance) > 0);
    const walletChoices = fundedWallets.length ? fundedWallets : wallets.slice(0, 1);
    const allCurrencies = currencies ? currencies.getAll() : [{ code: "PKR", name: "Pakistani Rupee" }, { code: "USD", name: "US Dollar" }];
    const sampleDate = new Date("2026-12-04T15:30:00");
    const previewStr = store.formatDate(sampleDate, pref.dateFormat);

    container.innerHTML = `
      <section class="prof-card" aria-labelledby="prof-pref-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <h2 id="prof-pref-title" class="eyebrow" tabindex="-1">Preferences</h2>
            <span class="chip chip--sm chip--completed" aria-live="polite" data-pref-saved data-heuristic="H1" ${savedFlag ? "" : "hidden"}>Saved</span>
          </div>
          <button type="button" class="btn-link" data-pref-reset data-heuristic="H3">Reset to defaults</button>
        </div>

        <div class="prof-rows" data-heuristic="H6">
          <!-- Default Wallet -->
          <div class="prof-row">
            <div class="prof-row__left">
              <label for="pref-default-wallet" class="prof-row__label">Default wallet</label>
              <span class="prof-row__hint">Pre-selected funded wallet for Send and Exchange.</span>
            </div>
            <div class="prof-row__actions">
              <select id="pref-default-wallet" class="select" style="min-width:160px;" data-pref-wallet>
                ${walletChoices
                  .map(
                    (w) =>
                      `<option value="${escapeHtml(w.currency)}" ${pref.defaultWallet === w.currency ? "selected" : ""}>${escapeHtml(w.currency)} (${escapeHtml(currencies ? currencies.format(w.balance, w.currency) : w.balance)})</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <!-- Display Currency -->
          <div class="prof-row">
            <div class="prof-row__left">
              <label for="pref-display-curr" class="prof-row__label">Display currency for totals</label>
              <span class="prof-row__hint">Used for dashboard portfolio totals.</span>
            </div>
            <div class="prof-row__actions">
              <select id="pref-display-curr" class="select" style="min-width:160px;" data-pref-display>
                ${allCurrencies
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.code)}" ${pref.displayCurrency === c.code ? "selected" : ""}>${escapeHtml(c.code)} — ${escapeHtml(c.name)}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <!-- Date & Time Format + Live Preview -->
          <div class="prof-row">
            <div class="prof-row__left">
              <label for="pref-date-fmt" class="prof-row__label">Date and time format</label>
              <span class="prof-row__hint num" data-pref-date-preview data-heuristic="H6">Preview: ${escapeHtml(previewStr)}</span>
            </div>
            <div class="prof-row__actions">
              <select id="pref-date-fmt" class="select" style="min-width:190px;" data-pref-date>
                <option value="DD MMM YYYY" ${pref.dateFormat === "DD MMM YYYY" ? "selected" : ""}>4 Dec 2026, 3:30 pm</option>
                <option value="DD/MM/YYYY" ${pref.dateFormat === "DD/MM/YYYY" ? "selected" : ""}>04/12/2026 15:30</option>
              </select>
            </div>
          </div>

          <!-- Hide Balance by Default (shared with B shortcut) -->
          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">Hide balance by default</span>
              <span class="prof-row__hint">Shared with the dashboard <span class="kbd">B</span> shortcut.</span>
            </div>
            <div class="prof-row__actions">
              <button type="button" role="switch" class="switch" aria-checked="${hideBal}" aria-label="Hide balance by default" data-pref-hide data-heuristic="H7">
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <!-- Pause Animations (shared with footer / shell) -->
          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">Pause animations</span>
              <span class="prof-row__hint">Reduces transitions and chart motion across all pages.</span>
            </div>
            <div class="prof-row__actions">
              <button type="button" role="switch" class="switch" aria-checked="${Boolean(pref.pauseAnimations)}" aria-label="Pause animations" data-pref-motion data-heuristic="H7">
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <!-- Language (English only, disabled with reason) -->
          <div class="prof-row">
            <div class="prof-row__left">
              <label for="pref-lang" class="prof-row__label">Language</label>
              <span class="prof-row__hint">More languages are planned.</span>
            </div>
            <div class="prof-row__actions">
              <select id="pref-lang" class="select" style="min-width:160px;" disabled>
                <option selected>English</option>
              </select>
            </div>
          </div>
        </div>
      </section>
    `;

    container.querySelector("[data-pref-wallet]").addEventListener("change", (e) => {
      applyPrefChange({ defaultWallet: e.target.value }, "Default wallet");
    });
    container.querySelector("[data-pref-display]").addEventListener("change", (e) => {
      applyPrefChange({ displayCurrency: e.target.value }, "Display currency");
    });
    container.querySelector("[data-pref-date]").addEventListener("change", (e) => {
      applyPrefChange({ dateFormat: e.target.value }, "Date format");
    });
    container.querySelector("[data-pref-hide]").addEventListener("click", () => {
      applyPrefChange({ hideBalance: !hideBal }, "Balance privacy");
    });
    container.querySelector("[data-pref-motion]").addEventListener("click", () => {
      applyPrefChange({ pauseAnimations: !pref.pauseAnimations }, "Motion preference");
    });
    container.querySelector("[data-pref-reset]").addEventListener("click", () => {
      applyPrefChange({ ...DEFAULT_USER_PREFS }, "Default preferences");
    });
  };

  const renderNotifications = (p) => {
    const np = {
      transfers: true,
      rateAlerts: true,
      supportReplies: true,
      securityAlerts: true,
      ...(p.notificationPrefs || {}),
    };

    const toggleNotif = (key, label) => {
      const prev = { ...np };
      const next = { ...np, [key]: !np[key] };
      store.updateProfile({ notificationPrefs: next });
      render();
      flashSaved();
      if (ui && ui.toast) {
        ui.toast.show({
          title: `${label} ${next[key] ? "enabled" : "muted"}`,
          message: "You can undo this for 6 seconds.",
          variant: "neutral",
          duration: 6000,
          actionLabel: "Undo",
          onAction: () => {
            store.updateProfile({ notificationPrefs: prev });
            render();
          },
        });
      }
    };

    container.innerHTML = `
      <section class="prof-card" aria-labelledby="prof-notif-title" data-heuristic="H4">
        <div class="widget-panel__head">
          <div style="display:inline-flex; align-items:center; gap:10px;">
            <h2 id="prof-notif-title" class="eyebrow" tabindex="-1">Notifications</h2>
            <span class="chip chip--sm chip--completed" aria-live="polite" data-pref-saved data-heuristic="H1" ${savedFlag ? "" : "hidden"}>Saved</span>
          </div>
          <button type="button" class="btn-link" data-notif-test>Send me a test notification</button>
        </div>

        <div class="prof-rows">
          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">Transfer updates</span>
              <span class="prof-row__hint">Pending, completed, and failed send or exchange alerts.</span>
            </div>
            <div class="prof-row__actions">
              <button type="button" role="switch" class="switch" aria-checked="${Boolean(np.transfers)}" aria-label="Toggle transfer updates" data-np-key="transfers">
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">Rate alerts</span>
              <span class="prof-row__hint">Alerts when an exchange pair hits your target rate.</span>
            </div>
            <div class="prof-row__actions">
              <button type="button" role="switch" class="switch" aria-checked="${Boolean(np.rateAlerts)}" aria-label="Toggle rate alerts" data-np-key="rateAlerts">
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">Support replies</span>
              <span class="prof-row__hint">Updates when demo support replies to your SP-0000NN requests.</span>
            </div>
            <div class="prof-row__actions">
              <button type="button" role="switch" class="switch" aria-checked="${Boolean(np.supportReplies)}" aria-label="Toggle support replies" data-np-key="supportReplies">
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>

          <div class="prof-row">
            <div class="prof-row__left">
              <span class="prof-row__label">
                <span>Security alerts</span>
                <button
                  type="button"
                  class="help-tip-btn"
                  aria-label="Why security alerts cannot be disabled"
                  data-tooltip="We always send these to keep your account safe."
                  data-heuristic="H10"
                >?</button>
              </span>
              <span class="prof-row__hint">Password changes, two-step setup, and new device sign-ins.</span>
            </div>
            <div class="prof-row__actions">
              <button
                type="button"
                role="switch"
                class="switch"
                aria-checked="true"
                aria-label="Security alerts (always on)"
                data-tooltip="We always send these to keep your account safe."
                data-np-security
                data-heuristic="H5"
                disabled
              >
                <span class="switch__thumb" aria-hidden="true"></span>
              </button>
            </div>
          </div>
        </div>
      </section>
    `;

    const labels = {
      transfers: "Transfer updates",
      rateAlerts: "Rate alerts",
      supportReplies: "Support replies",
    };
    container.querySelectorAll("[data-np-key]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-np-key");
        toggleNotif(k, labels[k] || k);
      });
    });

    const testBtn = container.querySelector("[data-notif-test]");
    if (testBtn) {
      testBtn.addEventListener("click", () => {
        store.addNotification({
          title: "Test notification",
          message: "Your Xionex bell and toast alerts are working.",
          category: "securityAlerts",
        });
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Test notification",
            message: "Added to your top-bar notification bell.",
            variant: "accent",
            duration: 3200,
          });
        }
      });
    }
  };

  const render = () => {
    const p = store ? store.getProfile() : null;
    if (!p) return;
    if (mode === "notifications") renderNotifications(p);
    else renderPreferences(p);
  };

  render();

  return {
    refresh: render,
    isEditing: () => false,
    discardEdit: () => {},
    destroy() {
      if (savedTimer) window.clearTimeout(savedTimer);
    },
  };
}
