/* ==========================================================================
   Xionex Receive — ID Card Module (/js/receive/idcard.js)
   - The ONE frosted-glass focal surface on /receive.html
   - Displays user's name, large Xionex ID (IBM Plex Mono) + Copy button,
     large scannable QR SVG on off-white tile ("Scan to pay me"),
     Share, Download QR (PNG), and Print actions.
   - Handles QR generation error with inline Retry (H9) and clipboard
     fallback ("Press Ctrl+C to copy") with text selection (H9).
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

function splitNameAccent(fullName) {
  const parts = String(fullName || "Xionex User").trim().split(/\s+/);
  if (parts.length <= 1) return escapeHtml(parts[0]);
  const last = parts.pop();
  return `${escapeHtml(parts.join(" "))} <span class="recv-id-card__name-accent">${escapeHtml(last)}</span>`;
}

export function mountIdCard(container, { announce }) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!container || !store) return { copyXid: () => {} };

  const params = new URLSearchParams(window.location.search);
  let forceQrErrorOnce = params.get("debug") === "qrfail";

  const getIdentity = () => {
    const profile = store.getProfile() || {};
    const session = store.getSession() || {};
    const xid = store.getXionexId() || "XNX-0000-0000";
    const name = profile.fullName || session.fullName || "Demo User";
    const payUri = buildPayUri({ id: xid });
    const webLink = `${window.location.origin}/send.html?id=${encodeURIComponent(xid)}`;
    return { xid, name, payUri, webLink };
  };

  const syncPrintSheet = (name, xid, svgMarkup) => {
    const pName = document.querySelector("[data-print-name]");
    const pXid = document.querySelector("[data-print-xid]");
    const pQr = document.querySelector("[data-print-qr]");
    if (pName) pName.textContent = name;
    if (pXid) pXid.textContent = xid;
    if (pQr) pQr.innerHTML = svgMarkup || "";
  };

  const selectCodeText = () => {
    const codeEl = container.querySelector("[data-idcard-code]");
    const hintEl = container.querySelector("[data-clipboard-hint]");
    if (codeEl && window.getSelection && document.createRange) {
      const range = document.createRange();
      range.selectNodeContents(codeEl);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    if (hintEl) {
      hintEl.textContent = "Clipboard blocked. Press Ctrl+C to copy.";
      hintEl.hidden = false;
    }
    if (announce) announce("Clipboard blocked. Your Xionex ID is selected; press Control plus C to copy.");
  };

  const copyTextWithFallback = async (text, label = "Copied", detail = "") => {
    const hintEl = container.querySelector("[data-clipboard-hint]");
    if (hintEl) hintEl.hidden = true;
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        throw new Error("Clipboard API unavailable");
      }
      await navigator.clipboard.writeText(text);
      if (ui && ui.toast) {
        ui.toast.show({
          title: label,
          message: detail || `${text} copied to clipboard.`,
          variant: "accent",
          duration: 2400,
        });
      }
      if (announce) announce(`${label}. ${detail || text}`);
    } catch {
      selectCodeText();
    }
  };

  const renderQr = (qrHost, xid, name, payUri) => {
    try {
      if (forceQrErrorOnce) {
        forceQrErrorOnce = false;
        throw new Error("Simulated QR generation failure");
      }
      const svg = renderQrSvg(payUri, {
        sizePx: 168,
        label: `QR code for Xionex ID ${xid}`,
      });
      qrHost.innerHTML = `<div class="recv-qr-frame">${svg}</div>`;
      syncPrintSheet(name, xid, renderQrSvg(payUri, { sizePx: 260, label: `QR code for Xionex ID ${xid}` }));
    } catch {
      qrHost.innerHTML = `
        <div class="recv-qr-error" role="alert" data-heuristic="H9">
          <span>Couldn't create the QR code.</span>
          <button type="button" class="btn-link" data-qr-retry>Retry</button>
        </div>
      `;
      const retryBtn = qrHost.querySelector("[data-qr-retry]");
      if (retryBtn) {
        retryBtn.addEventListener("click", () => renderQr(qrHost, xid, name, payUri));
      }
    }
  };

  const render = () => {
    const { xid, name, payUri, webLink } = getIdentity();

    container.innerHTML = `
      <section class="recv-id-card" aria-labelledby="recv-id-heading" data-heuristic="H6">
        <div class="recv-id-card__info">
          <div class="recv-id-card__identity">
            <h2 id="recv-id-heading" class="recv-id-card__name">${splitNameAccent(name)}</h2>
            <p class="recv-id-card__sub" data-heuristic="H2">Your permanent Xionex ID</p>
          </div>

          <div class="recv-xid-hero" data-heuristic="H4">
            <span class="recv-xid-hero__code" data-idcard-code>${escapeHtml(xid)}</span>
            <button
              type="button"
              class="recv-xid-hero__copy"
              aria-label="Copy Xionex ID ${escapeHtml(xid)}"
              data-idcard-copy
              data-heuristic="H7"
            >
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="9" y="9" width="13" height="13" rx="2"></rect>
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
              </svg>
              <span>Copy</span>
            </button>
          </div>

          <p class="recv-clipboard-hint" data-clipboard-hint hidden role="status" aria-live="polite" data-heuristic="H9"></p>

          <div class="recv-id-card__actions">
            <button type="button" class="btn btn--secondary btn--sm" data-idcard-share data-heuristic="H7">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="18" cy="5" r="3"></circle>
                <circle cx="6" cy="12" r="3"></circle>
                <circle cx="18" cy="19" r="3"></circle>
                <path d="m8.59 13.51 6.83 3.98"></path>
                <path d="m15.41 6.51-6.82 3.98"></path>
              </svg>
              Share
            </button>
            <button type="button" class="btn btn--secondary btn--sm" data-idcard-download data-heuristic="H7">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3v12"></path>
                <path d="m7 10 5 5 5-5"></path>
                <path d="M5 21h14"></path>
              </svg>
              Download QR
            </button>
            <button type="button" class="btn btn--ghost btn--sm" data-idcard-print data-heuristic="H7">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 9V2h12v7"></path>
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
                <rect x="6" y="14" width="12" height="8"></rect>
              </svg>
              Print
            </button>
          </div>

          <p class="recv-id-card__shortcuts" data-heuristic="H7">
            <span><span class="kbd">C</span> Copy ID</span>
            <span><span class="kbd">R</span> Request money</span>
          </p>
        </div>

        <div class="recv-id-card__qr-wrap">
          <div data-idcard-qr></div>
          <p class="recv-qr-caption">Scan to pay me</p>
        </div>
      </section>
    `;

    const qrHost = container.querySelector("[data-idcard-qr]");
    renderQr(qrHost, xid, name, payUri);

    const copyBtn = container.querySelector("[data-idcard-copy]");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        copyTextWithFallback(xid, "Copied", `${xid} copied to clipboard.`);
      });
    }

    const shareBtn = container.querySelector("[data-idcard-share]");
    if (shareBtn) {
      shareBtn.addEventListener("click", async () => {
        if (navigator.share) {
          try {
            await navigator.share({
              title: `Pay ${name} on Xionex`,
              text: `Pay me on Xionex using my ID ${xid}`,
              url: webLink,
            });
            return;
          } catch (err) {
            if (err && err.name === "AbortError") return;
          }
        }
        copyTextWithFallback(webLink, "Link copied", "Payment link copied to clipboard.");
      });
    }

    const dlBtn = container.querySelector("[data-idcard-download]");
    if (dlBtn) {
      dlBtn.addEventListener("click", () => {
        try {
          exportQrPng(payUri, 512, `xionex-${xid}.png`);
          if (ui && ui.toast) {
            ui.toast.show({
              title: "QR downloaded",
              message: `Saved xionex-${xid}.png`,
              variant: "accent",
              duration: 2400,
            });
          }
          if (announce) announce(`Downloaded QR code image xionex-${xid}.png`);
        } catch {
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Download failed",
              message: "Couldn't export the QR PNG. Try again.",
              variant: "error",
            });
          }
        }
      });
    }

    const printBtn = container.querySelector("[data-idcard-print]");
    if (printBtn) {
      printBtn.addEventListener("click", () => window.print());
    }
  };

  render();

  return {
    render,
    copyXid: () => {
      const { xid } = getIdentity();
      copyTextWithFallback(xid, "Copied", `${xid} copied to clipboard.`);
    },
  };
}
