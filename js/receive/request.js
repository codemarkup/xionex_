/* ==========================================================================
   Xionex Receive — Request Money Panel (/js/receive/request.js)
   - Collapsed by default (H8), opened by primary "Request money" button / key R (H7)
   - Focus moves to panel heading on open, returns to trigger on close (A11y)
   - Esc closes the panel (H3)
   - Amount sanitised to digits + one decimal per currency, limits shown before typing (H5)
   - Live QR preview debounced 250ms with "Updating…" status + collapsible Technical details (H1)
   - Validation errors only after blur or failed Create (icon + text + fix)
   - Creates moneyRequests item (RQ-0000NN) and shows QR, copyable link, Share, Download PNG
   ========================================================================== */

import { buildPayUri } from "../shared/xid.js";
import { renderQrSvg, exportQrPng } from "../shared/qr.js";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitiseAmount(raw, decimals = 2) {
  const cleaned = String(raw || "").replace(/[^0-9.]/g, "");
  const dotIdx = cleaned.indexOf(".");
  if (dotIdx === -1) return cleaned;
  const intPart = cleaned.slice(0, dotIdx);
  const fracPart = cleaned
    .slice(dotIdx + 1)
    .replace(/\./g, "")
    .slice(0, Math.max(0, decimals));
  return decimals > 0 ? `${intPart}.${fracPart}` : intPart;
}

const EXPIRY_OPTIONS = [
  { id: "24h", label: "24 hours", ms: 24 * 60 * 60 * 1000 },
  { id: "7d", label: "7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { id: "none", label: "No expiry", ms: null },
];

export function mountRequestPanel(container, { announce, onCreated }) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const currencies = window.Xionex && window.Xionex.currencies;
  const rates = window.Xionex && window.Xionex.rates;
  if (!container || !store) return { open: () => {}, close: () => {}, prefillAndOpen: () => {} };

  const profile = store.getProfile() || {};
  const defaultCur = (profile.preferences && profile.preferences.displayCurrency) || "PKR";

  const state = {
    open: false,
    amount: "",
    currency: defaultCur,
    note: "",
    expiry: "24h",
    touched: { amount: false, note: false },
    submitAttempted: false,
    created: null,
    debounceTimer: null,
    lastTrigger: null,
  };

  const getCurrencyMeta = (code) => {
    if (currencies && typeof currencies.get === "function") {
      return currencies.get(code) || { code, decimals: 2 };
    }
    return { code, decimals: 2 };
  };

  const getMaxForCurrency = (code) => {
    const lim = store.getTierLimits ? store.getTierLimits() : { maxPerTransferPkr: 500000 };
    const maxPkr = Number(lim.maxPerTransferPkr) || 500000;
    if (code === "PKR") return maxPkr;
    const rate = rates && typeof rates.getRate === "function" ? rates.getRate("PKR", code) : 1;
    return Number((maxPkr * (rate || 1)).toFixed(2));
  };

  const formatAmt = (val, code) => {
    if (currencies && typeof currencies.format === "function") {
      return currencies.format(val, code);
    }
    return Number(val || 0).toFixed(2);
  };

  const computeExpiryTs = (expiryId) => {
    const opt = EXPIRY_OPTIONS.find((o) => o.id === expiryId);
    if (!opt || !opt.ms) return null;
    return Date.now() + opt.ms;
  };

  const buildCurrentPayload = () => {
    const xid = store.getXionexId();
    const num = Number(state.amount);
    const expTs = computeExpiryTs(state.expiry);
    return buildPayUri({
      id: xid,
      cur: state.currency,
      amt: Number.isFinite(num) && num > 0 ? num : undefined,
      note: state.note.trim() || undefined,
      exp: expTs || undefined,
    });
  };

  const validate = () => {
    const errors = { amount: "", note: "" };
    const raw = state.amount.trim();
    const num = Number(raw);
    const maxAllowed = getMaxForCurrency(state.currency);
    const selfXid = store.getXionexId();

    if (!raw) {
      errors.amount = "Enter an amount to request. For example, 500.";
    } else if (!Number.isFinite(num) || num <= 0) {
      errors.amount = "Amount must be greater than 0. Enter a positive number.";
    } else if (num < 1) {
      errors.amount = `Minimum request is ${state.currency} 1.00. Enter 1.00 or more.`;
    } else if (num > maxAllowed) {
      errors.amount = `Maximum for your tier is ${state.currency} ${formatAmt(maxAllowed, state.currency)}. Lower the amount or verify your account.`;
    }

    if (state.note.length > 140) {
      errors.note = "Note is too long. Shorten it to 140 characters or fewer.";
    } else if (selfXid && state.note.toUpperCase().includes(selfXid)) {
      errors.note = "You can't request money from your own Xionex ID. Remove your ID from the note.";
    }

    return errors;
  };

  const updateInlineErrors = () => {
    const errors = validate();
    const amtErrEl = container.querySelector("[data-req-err-amount]");
    const noteErrEl = container.querySelector("[data-req-err-note]");
    const amtInput = container.querySelector("[data-req-amount]");

    const showAmt = Boolean(errors.amount && (state.touched.amount || state.submitAttempted));
    const showNote = Boolean(errors.note && (state.touched.note || state.submitAttempted));

    if (amtErrEl) {
      amtErrEl.hidden = !showAmt;
      const span = amtErrEl.querySelector("span");
      if (span) span.textContent = errors.amount;
    }
    if (amtInput) {
      amtInput.setAttribute("aria-invalid", showAmt ? "true" : "false");
    }
    if (noteErrEl) {
      noteErrEl.hidden = !showNote;
      const span = noteErrEl.querySelector("span");
      if (span) span.textContent = errors.note;
    }
    return !errors.amount && !errors.note;
  };

  const updatePreviewQr = (immediate = false) => {
    const qrBox = container.querySelector("[data-req-preview-qr]");
    const statusEl = container.querySelector("[data-req-preview-status]");
    const payloadEl = container.querySelector("[data-req-payload]");
    if (!qrBox) return;

    const run = () => {
      try {
        const uri = buildCurrentPayload();
        const xid = store.getXionexId();
        qrBox.innerHTML = renderQrSvg(uri, {
          sizePx: 152,
          label: `Payment request QR code for Xionex ID ${xid}`,
        });
        qrBox.classList.remove("is-updating");
        if (statusEl) statusEl.textContent = "Live QR preview";
        if (payloadEl) payloadEl.textContent = uri;
      } catch {
        qrBox.classList.remove("is-updating");
        if (statusEl) statusEl.textContent = "Couldn't preview QR";
      }
    };

    if (state.debounceTimer) {
      window.clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }

    if (immediate) {
      run();
      return;
    }

    qrBox.classList.add("is-updating");
    if (statusEl) statusEl.textContent = "Updating…";
    state.debounceTimer = window.setTimeout(run, 250);
  };

  const getLastRequest = () => {
    const list = store.getMoneyRequests ? store.getMoneyRequests() : [];
    return list.length > 0 ? list[0] : null;
  };

  const render = (focusHeading = false) => {
    const lastReq = getLastRequest();
    const curList = currencies && typeof currencies.list === "function" ? currencies.list() : [{ code: "PKR", name: "Pakistani Rupee" }];
    const maxAllowed = getMaxForCurrency(state.currency);
    const xid = store.getXionexId();

    let createdMarkup = "";
    if (state.created) {
      const rec = state.created;
      const uri = buildPayUri({
        id: xid,
        cur: rec.currency,
        amt: rec.amount,
        note: rec.note || undefined,
        exp: rec.expiresAt ? new Date(rec.expiresAt).getTime() : undefined,
      });
      const webParams = new URLSearchParams({ id: xid, cur: rec.currency, amt: String(rec.amount) });
      if (rec.note) webParams.set("note", rec.note);
      const shareUrl = `${window.location.origin}/send.html?${webParams.toString()}`;
      const qrSvg = renderQrSvg(uri, {
        sizePx: 156,
        label: `QR code for request ${rec.reference}`,
      });

      createdMarkup = `
        <div class="recv-req-created" data-heuristic="H1">
          <div class="recv-req-created__head">
            <span class="status-chip status-chip--pending">
              <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>
              Waiting for payment
            </span>
            <span class="recv-req-created__ref">${escapeHtml(rec.reference)}</span>
          </div>

          <div class="recv-req-created__body">
            <div class="recv-qr-frame">${qrSvg}</div>
            <div class="recv-req-created__meta">
              <p class="recv-req-created__amount">${escapeHtml(rec.currency)} ${escapeHtml(formatAmt(rec.amount, rec.currency))}</p>
              ${rec.note ? `<p class="recv-field__hint">${escapeHtml(rec.note)}</p>` : ""}
              <p class="recv-field__hint">
                ${rec.expiresAt ? `Expires ${escapeHtml(store.formatDate(rec.expiresAt))}` : "Does not expire"}
              </p>

              <div class="recv-req-link-row">
                <span class="recv-req-link-row__text" title="${escapeHtml(shareUrl)}">${escapeHtml(shareUrl)}</span>
                <button type="button" class="btn-link" data-req-copy-link data-link="${escapeHtml(shareUrl)}">Copy link</button>
              </div>

              <details class="recv-tech-details">
                <summary>Technical details</summary>
                <p class="recv-tech-payload">${escapeHtml(uri)}</p>
              </details>

              <div class="recv-req-created__actions">
                <button type="button" class="btn btn--secondary btn--sm" data-req-share-created data-link="${escapeHtml(shareUrl)}">Share</button>
                <button type="button" class="btn btn--secondary btn--sm" data-req-download-created data-uri="${escapeHtml(uri)}" data-ref="${escapeHtml(rec.reference)}">Download QR</button>
                <button type="button" class="btn-link" data-req-another>Create another</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <section class="recv-card" aria-labelledby="recv-req-card-title" data-heuristic="H8">
        <div class="recv-req-bar">
          <div class="recv-req-bar__copy">
            <h2 id="recv-req-card-title" class="recv-card__title">Request a specific amount</h2>
            <p class="recv-req-bar__desc">Create a QR code and payment link with an amount, note and expiry.</p>
          </div>
          <div class="recv-req-bar__actions">
            ${
              lastReq && !state.open
                ? `<button type="button" class="btn-link" data-req-repeat data-heuristic="H6">Repeat last request</button>`
                : ""
            }
            <button
              type="button"
              class="btn btn--primary"
              aria-expanded="${state.open ? "true" : "false"}"
              aria-controls="recv-request-panel"
              data-req-toggle
              data-heuristic="H7"
            >
              ${state.open ? "Hide request form" : "Request money"}
            </button>
          </div>
        </div>

        <div id="recv-request-panel" class="recv-req-panel" ${state.open ? "" : "hidden"}>
          <div class="recv-req-panel__head">
            <h3 class="recv-req-panel__title" tabindex="-1" data-req-heading>
              ${state.created ? `Request ${escapeHtml(state.created.reference)} ready` : "New payment request"}
            </h3>
            <button type="button" class="btn btn--ghost btn--icon" aria-label="Close request panel" data-req-close data-heuristic="H3">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 6 6 18"></path>
                <path d="m6 6 12 12"></path>
              </svg>
            </button>
          </div>

          ${
            state.created
              ? createdMarkup
              : `
            <div class="recv-req-layout">
              <form class="recv-req-form" novalidate data-req-form>
                <div class="recv-req-row">
                  <div class="recv-field">
                    <label class="recv-field__label" for="req-amount-input">Amount</label>
                    <input
                      id="req-amount-input"
                      type="text"
                      inputmode="decimal"
                      class="input"
                      placeholder="0.00"
                      autocomplete="off"
                      value="${escapeHtml(state.amount)}"
                      aria-describedby="req-amount-limits req-amount-err"
                      data-req-amount
                      data-heuristic="H5"
                    >
                  </div>

                  <div class="recv-field">
                    <label class="recv-field__label" for="req-currency-select">Currency</label>
                    <select id="req-currency-select" class="input" data-req-currency>
                      ${curList
                        .map(
                          (c) =>
                            `<option value="${escapeHtml(c.code)}" ${c.code === state.currency ? "selected" : ""}>${escapeHtml(c.code)}</option>`
                        )
                        .join("")}
                    </select>
                  </div>
                </div>

                <p id="req-amount-limits" class="recv-field__hint" data-req-limits-line data-heuristic="H5">
                  Min ${escapeHtml(state.currency)} 1.00 · Max ${escapeHtml(state.currency)} ${escapeHtml(formatAmt(maxAllowed, state.currency))} per transfer
                </p>

                <p id="req-amount-err" class="recv-field__error" role="alert" data-req-err-amount hidden>
                  <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"></circle>
                    <path d="M12 8v4"></path>
                    <path d="M12 16h.01"></path>
                  </svg>
                  <span></span>
                </p>

                <div class="recv-field">
                  <div class="recv-field__label-row">
                    <label class="recv-field__label" for="req-note-input">Note (optional)</label>
                    <span class="recv-field__counter" data-req-note-count>${state.note.length} / 140</span>
                  </div>
                  <input
                    id="req-note-input"
                    type="text"
                    class="input"
                    maxlength="140"
                    placeholder="What is this for? e.g. Dinner split"
                    value="${escapeHtml(state.note)}"
                    aria-describedby="req-note-err"
                    data-req-note
                  >
                  <p id="req-note-err" class="recv-field__error" role="alert" data-req-err-note hidden>
                    <svg class="icon icon--xs" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="9"></circle>
                      <path d="M12 8v4"></path>
                      <path d="M12 16h.01"></path>
                    </svg>
                    <span></span>
                  </p>
                </div>

                <div class="recv-field">
                  <span class="recv-field__label">Expires</span>
                  <div class="recv-expiry-group" role="group" aria-label="Request expiry" data-heuristic="H5">
                    ${EXPIRY_OPTIONS.map(
                      (o) => `
                        <button
                          type="button"
                          class="recv-expiry-btn"
                          aria-pressed="${state.expiry === o.id ? "true" : "false"}"
                          data-req-expiry="${o.id}"
                        >${o.label}</button>
                      `
                    ).join("")}
                  </div>
                </div>

                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                  <button type="submit" class="btn btn--primary">Create request</button>
                  <button type="button" class="btn btn--ghost btn--sm" data-req-cancel-form>Cancel</button>
                </div>
              </form>

              <div class="recv-req-preview" data-heuristic="H1">
                <div class="recv-req-preview__status">
                  <span data-req-preview-status aria-live="polite">Live QR preview</span>
                </div>
                <div class="recv-req-preview__qr" data-req-preview-qr></div>
                <details class="recv-tech-details">
                  <summary>Technical details</summary>
                  <p class="recv-tech-payload" data-req-payload></p>
                </details>
              </div>
            </div>
          `
          }
        </div>
      </section>
    `;

    // Wire triggers
    const toggleBtn = container.querySelector("[data-req-toggle]");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        if (state.open) {
          closePanel(true);
        } else {
          state.lastTrigger = toggleBtn;
          openPanel();
        }
      });
    }

    const repeatBtn = container.querySelector("[data-req-repeat]");
    if (repeatBtn && lastReq) {
      repeatBtn.addEventListener("click", () => {
        state.lastTrigger = repeatBtn;
        prefillAndOpen(lastReq);
      });
    }

    const closeBtn = container.querySelector("[data-req-close]");
    if (closeBtn) closeBtn.addEventListener("click", () => closePanel(true));

    const cancelFormBtn = container.querySelector("[data-req-cancel-form]");
    if (cancelFormBtn) cancelFormBtn.addEventListener("click", () => closePanel(true));

    // Form interactions
    if (state.open && !state.created) {
      updatePreviewQr(true);

      const amtInput = container.querySelector("[data-req-amount]");
      const curSelect = container.querySelector("[data-req-currency]");
      const noteInput = container.querySelector("[data-req-note]");
      const noteCount = container.querySelector("[data-req-note-count]");
      const limitsLine = container.querySelector("[data-req-limits-line]");
      const formEl = container.querySelector("[data-req-form]");

      if (amtInput) {
        amtInput.addEventListener("input", () => {
          const meta = getCurrencyMeta(state.currency);
          const clean = sanitiseAmount(amtInput.value, meta.decimals);
          if (amtInput.value !== clean) amtInput.value = clean;
          state.amount = clean;
          if (state.touched.amount || state.submitAttempted) updateInlineErrors();
          updatePreviewQr(false);
        });
        amtInput.addEventListener("blur", () => {
          state.touched.amount = true;
          updateInlineErrors();
        });
      }

      if (curSelect) {
        curSelect.addEventListener("change", () => {
          state.currency = curSelect.value;
          const meta = getCurrencyMeta(state.currency);
          state.amount = sanitiseAmount(state.amount, meta.decimals);
          if (amtInput) amtInput.value = state.amount;
          const nextMax = getMaxForCurrency(state.currency);
          if (limitsLine) {
            limitsLine.textContent = `Min ${state.currency} 1.00 · Max ${state.currency} ${formatAmt(nextMax, state.currency)} per transfer`;
          }
          if (state.touched.amount || state.submitAttempted) updateInlineErrors();
          updatePreviewQr(false);
        });
      }

      if (noteInput) {
        noteInput.addEventListener("input", () => {
          state.note = noteInput.value.slice(0, 140);
          if (noteCount) noteCount.textContent = `${state.note.length} / 140`;
          if (state.touched.note || state.submitAttempted) updateInlineErrors();
          updatePreviewQr(false);
        });
        noteInput.addEventListener("blur", () => {
          state.touched.note = true;
          updateInlineErrors();
        });
      }

      container.querySelectorAll("[data-req-expiry]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.expiry = btn.getAttribute("data-req-expiry") || "24h";
          container.querySelectorAll("[data-req-expiry]").forEach((b) => {
            b.setAttribute("aria-pressed", b === btn ? "true" : "false");
          });
          updatePreviewQr(false);
        });
      });

      if (formEl) {
        formEl.addEventListener("submit", (e) => {
          e.preventDefault();
          state.submitAttempted = true;
          const valid = updateInlineErrors();
          if (!valid) {
            const firstErr = container.querySelector("[aria-invalid='true']");
            if (firstErr) firstErr.focus();
            return;
          }
          const expTs = computeExpiryTs(state.expiry);
          const created = store.createMoneyRequest({
            amount: Number(state.amount),
            currency: state.currency,
            note: state.note.trim(),
            expiresAt: expTs ? new Date(expTs).toISOString() : null,
          });
          if (!created) return;
          state.created = created;
          if (ui && ui.toast) {
            ui.toast.show({
              title: `Request ${created.reference} created`,
              message: `${created.currency} ${formatAmt(created.amount, created.currency)} ready to share.`,
              variant: "accent",
            });
          }
          if (announce) announce(`Payment request ${created.reference} created.`);
          if (typeof onCreated === "function") onCreated(created);
          render(true);
        });
      }
    }

    // Created view actions
    if (state.open && state.created) {
      const copyLinkBtn = container.querySelector("[data-req-copy-link]");
      if (copyLinkBtn) {
        copyLinkBtn.addEventListener("click", () => {
          const link = copyLinkBtn.getAttribute("data-link") || "";
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).catch(() => {});
          }
          if (ui && ui.toast) {
            ui.toast.show({ title: "Link copied", message: "Request payment link copied.", variant: "accent", duration: 2400 });
          }
        });
      }

      const shareBtn = container.querySelector("[data-req-share-created]");
      if (shareBtn) {
        shareBtn.addEventListener("click", async () => {
          const link = shareBtn.getAttribute("data-link") || "";
          if (navigator.share) {
            try {
              await navigator.share({ title: `Xionex request ${state.created.reference}`, url: link });
              return;
            } catch (err) {
              if (err && err.name === "AbortError") return;
            }
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(link).catch(() => {});
          }
          if (ui && ui.toast) {
            ui.toast.show({ title: "Link copied", message: "Request payment link copied.", variant: "accent", duration: 2400 });
          }
        });
      }

      const dlBtn = container.querySelector("[data-req-download-created]");
      if (dlBtn) {
        dlBtn.addEventListener("click", () => {
          const uri = dlBtn.getAttribute("data-uri") || "";
          const ref = dlBtn.getAttribute("data-ref") || "request";
          exportQrPng(uri, 512, `xionex-${ref}.png`);
          if (ui && ui.toast) {
            ui.toast.show({ title: "QR downloaded", message: `Saved xionex-${ref}.png`, variant: "accent", duration: 2400 });
          }
        });
      }

      const anotherBtn = container.querySelector("[data-req-another]");
      if (anotherBtn) {
        anotherBtn.addEventListener("click", () => {
          state.created = null;
          state.amount = "";
          state.note = "";
          state.touched = { amount: false, note: false };
          state.submitAttempted = false;
          render(true);
        });
      }
    }

    if (focusHeading && state.open) {
      const heading = container.querySelector("[data-req-heading]");
      if (heading) heading.focus();
    }
  };

  const openPanel = () => {
    state.open = true;
    state.created = null;
    render(true);
  };

  const closePanel = (returnFocus = false) => {
    if (!state.open) return;
    state.open = false;
    state.created = null;
    render(false);
    if (returnFocus) {
      const target = container.querySelector("[data-req-toggle]");
      if (target) target.focus();
    }
  };

  const prefillAndOpen = (req = {}) => {
    state.currency = req.currency || defaultCur;
    state.amount = req.amount ? String(req.amount) : "";
    state.note = req.note ? String(req.note).slice(0, 140) : "";
    state.expiry = "24h";
    state.touched = { amount: false, note: false };
    state.submitAttempted = false;
    state.created = null;
    state.open = true;
    render(true);
  };

  // Esc closes the open panel (H3)
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && state.open) {
      // Do not steal Escape from an open command palette or modal
      const paletteOpen = !document.querySelector("[data-palette]")?.hasAttribute("hidden");
      if (paletteOpen) return;
      event.preventDefault();
      closePanel(true);
    }
  });

  // Query prefill (?amount=&currency=&note=&request=1) (H7)
  const q = new URLSearchParams(window.location.search);
  const qAmt = q.get("amount") || q.get("amt");
  const qCur = q.get("currency") || q.get("cur");
  const qNote = q.get("note");
  const qOpen = q.get("request") === "1" || Boolean(qAmt);
  if (qOpen) {
    prefillAndOpen({
      amount: qAmt ? sanitiseAmount(qAmt, 2) : "",
      currency: qCur ? qCur.toUpperCase() : defaultCur,
      note: qNote || "",
    });
  } else {
    render(false);
  }

  return {
    open: openPanel,
    close: closePanel,
    prefillAndOpen,
    isOpen: () => state.open,
    refresh: () => {
      if (!state.open) render(false);
    },
  };
}
