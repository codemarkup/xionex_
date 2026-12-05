/* ==========================================================================
   Xionex Receive Page Entrypoint (/js/receive.js)
   - Coordinates skeleton shimmer (600-900ms, respects reduced motion & Pause animations)
   - Mounts ID card, Request money panel, Ways to receive, Receive limits,
     and Incoming activity
   - Handles offline banner, store subscriptions, and R keyboard shortcut
   ========================================================================== */

import { mountIdCard } from "./receive/idcard.js";
import { mountRequestPanel } from "./receive/request.js";
import { mountIncomingActivity } from "./receive/incoming.js";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function shouldSkipMotion() {
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paused = document.documentElement.getAttribute("data-pause-animations") === "true";
  return prefersReduced || paused;
}

function renderWaysCard(container, store, ui, announce) {
  if (!container || !store) return;

  const render = () => {
    const profile = store.getProfile() || {};
    const discoverable = profile.discoverableByEmail !== false;

    container.innerHTML = `
      <section class="recv-card" aria-labelledby="recv-ways-heading" data-heuristic="H2">
        <div class="recv-card__head">
          <h2 id="recv-ways-heading" class="recv-card__title">Ways to receive</h2>
          <a class="btn-link" href="./support.html#article=send-how-it-works" data-heuristic="H10">How receiving works</a>
        </div>

        <ul class="recv-ways-list" role="list">
          <li class="recv-way-item">
            <span class="recv-way-item__icon" aria-hidden="true">
              <svg class="icon icon--sm" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="M7 10h4M7 14h10"></path></svg>
            </span>
            <div>
              <p class="recv-way-item__title">Share your Xionex ID</p>
              <p class="recv-way-item__desc">Send your permanent ID to anyone on Xionex for instant transfers.</p>
            </div>
          </li>
          <li class="recv-way-item">
            <span class="recv-way-item__icon" aria-hidden="true">
              <svg class="icon icon--sm" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect><path d="M14 14h3v3h-3zM18 18h3v3h-3z"></path></svg>
            </span>
            <div>
              <p class="recv-way-item__title">Share your QR code</p>
              <p class="recv-way-item__desc">Let people scan in person or save a PNG to send in chat.</p>
            </div>
          </li>
          <li class="recv-way-item">
            <span class="recv-way-item__icon" aria-hidden="true">
              <svg class="icon icon--sm" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path></svg>
            </span>
            <div>
              <p class="recv-way-item__title">Share your email</p>
              <p class="recv-way-item__desc">Others can look you up by email when email discovery is on.</p>
            </div>
          </li>
        </ul>

        <div class="recv-discover-row">
          <div class="recv-discover-row__label">
            <span id="recv-discover-email-label">Let people find me by email</span>
            <button
              type="button"
              class="recv-info-dot"
              aria-label="About finding by email"
              data-tooltip="People can enter your email to pay you, but we never show your full email to strangers."
              data-heuristic="H10"
            >
              <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 16v-4"></path>
                <path d="M12 8h.01"></path>
              </svg>
            </button>
          </div>

          <button
            type="button"
            class="switch"
            role="switch"
            aria-labelledby="recv-discover-email-label"
            aria-checked="${discoverable ? "true" : "false"}"
            data-discover-switch
            data-heuristic="H4"
          >
            <span class="switch__thumb" aria-hidden="true"></span>
          </button>
        </div>
      </section>
    `;

    const sw = container.querySelector("[data-discover-switch]");
    if (sw) {
      sw.addEventListener("click", () => {
        const currentVal = sw.getAttribute("aria-checked") === "true";
        const nextVal = !currentVal;
        store.updateProfile({ discoverableByEmail: nextVal });
        sw.setAttribute("aria-checked", nextVal ? "true" : "false");

        if (!nextVal) {
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Email discovery turned off",
              message: "People can still pay you using your Xionex ID or QR code.",
              variant: "neutral",
              duration: 6000,
              actionLabel: "Undo",
              onAction: () => {
                store.updateProfile({ discoverableByEmail: true });
                render();
              },
            });
          }
          if (announce) announce("Email discovery turned off.");
        } else {
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Email discovery turned on",
              message: "People can find you by email to pay you.",
              variant: "accent",
              duration: 2400,
            });
          }
          if (announce) announce("Email discovery turned on.");
        }
      });
    }
  };

  render();
  return { render };
}

function renderLimitsCard(container, store) {
  if (!container || !store) return { render: () => {} };
  const currencies = window.Xionex && window.Xionex.currencies;

  const fmtPkr = (val) => {
    if (currencies && typeof currencies.format === "function") {
      return `PKR ${currencies.format(val, "PKR")}`;
    }
    return `PKR ${Number(val || 0).toLocaleString("en-PK")}`;
  };

  const render = () => {
    const info = store.getRemainingReceiveLimit
      ? store.getRemainingReceiveLimit()
      : { tier: "Basic", maxPerTransferPkr: 500000, dailyPkr: 1000000, receivedTodayPkr: 0, remainingTodayPkr: 1000000 };

    const usedPct = info.dailyPkr > 0 ? Math.min(100, Math.round((info.receivedTodayPkr / info.dailyPkr) * 100)) : 0;

    container.innerHTML = `
      <section class="recv-card" aria-labelledby="recv-limits-heading" data-heuristic="H5">
        <div class="recv-card__head">
          <div style="display:flex; align-items:center; gap:6px;">
            <h2 id="recv-limits-heading" class="recv-card__title">Receive limits</h2>
            <button
              type="button"
              class="recv-info-dot"
              aria-label="Why are there limits?"
              data-tooltip="Limits protect your account and match your verification tier. Higher tiers unlock larger transfers."
              data-heuristic="H10"
            >
              <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 16v-4"></path>
                <path d="M12 8h.01"></path>
              </svg>
            </button>
          </div>
          <span class="chip chip--sm">${escapeHtml(info.tier)} tier</span>
        </div>

        <div class="recv-limits-grid">
          <div class="recv-limit-stat">
            <span class="recv-limit-stat__label">Per transfer</span>
            <span class="recv-limit-stat__val">${escapeHtml(fmtPkr(info.maxPerTransferPkr))}</span>
          </div>
          <div class="recv-limit-stat">
            <span class="recv-limit-stat__label">Daily limit</span>
            <span class="recv-limit-stat__val">${escapeHtml(fmtPkr(info.dailyPkr))}</span>
          </div>
        </div>

        <div class="recv-limit-bar" role="progressbar" aria-valuenow="${usedPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Daily receive limit used">
          <div class="recv-limit-bar__fill" style="width:${usedPct}%;"></div>
        </div>

        <div class="recv-limits-foot">
          <span>Remaining today: <strong style="color:var(--color-text);">${escapeHtml(fmtPkr(info.remainingTodayPkr))}</strong></span>
          <a class="btn-link" href="./profile.html#verification" data-heuristic="H10">Increase limits</a>
        </div>
      </section>
    `;
  };

  render();
  return { render };
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !store.getSession()) return;

  const liveEl = document.querySelector("[data-recv-live]");
  const announce = (text) => {
    if (!liveEl) return;
    liveEl.textContent = "";
    window.setTimeout(() => {
      liveEl.textContent = text;
    }, 30);
  };

  // Offline banner (H9)
  const offlineBanner = document.querySelector("[data-recv-offline]");
  const syncOffline = () => {
    if (offlineBanner) offlineBanner.hidden = navigator.onLine !== false;
  };
  syncOffline();
  window.addEventListener("online", syncOffline);
  window.addEventListener("offline", syncOffline);

  const skelEl = document.querySelector("[data-recv-skeleton]");
  const contentEl = document.querySelector("[data-recv-content]");

  const mountAll = () => {
    if (skelEl) skelEl.hidden = true;
    if (contentEl) contentEl.hidden = false;

    const idSlot = document.querySelector('[data-recv-slot="idcard"]');
    const reqSlot = document.querySelector('[data-recv-slot="request"]');
    const waysSlot = document.querySelector('[data-recv-slot="ways"]');
    const limitsSlot = document.querySelector('[data-recv-slot="limits"]');
    const incomingSlot = document.querySelector('[data-recv-slot="incoming"]');

    const idCardApi = mountIdCard(idSlot, { announce });
    let incomingApi = null;
    const reqApi = mountRequestPanel(reqSlot, {
      announce,
      onCreated: () => {
        if (incomingApi) incomingApi.render();
      },
    });
    const waysApi = renderWaysCard(waysSlot, store, ui, announce);
    const limitsApi = renderLimitsCard(limitsSlot, store);
    incomingApi = mountIncomingActivity(incomingSlot, {
      announce,
      onCreateAgain: (req) => reqApi.prefillAndOpen(req),
    });

    // Store reactivity
    store.subscribe((evt) => {
      const reason = evt && evt.reason;
      if (reason === "transactions" || reason === "incoming_transfer" || reason === "money_requests" || reason === "storage-sync") {
        incomingApi.render();
        limitsApi.render();
        reqApi.refresh();
      }
      if (reason === "profile") {
        idCardApi.render();
        waysApi.render();
        limitsApi.render();
      }
    });

    // Keyboard shortcut: R opens Request money panel (H7)
    document.addEventListener("keydown", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(document.activeElement)) return;
      const paletteOpen = !document.querySelector("[data-palette]")?.hasAttribute("hidden");
      if (paletteOpen) return;

      if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        if (!reqApi.isOpen()) {
          reqApi.open();
        }
      }
    });
  };

  // Skeleton shimmer for 650ms (skipped when reduced motion / pause animations)
  const delayMs = shouldSkipMotion() ? 0 : 650;
  if (delayMs === 0) {
    mountAll();
  } else {
    window.setTimeout(mountAll, delayMs);
  }
});
