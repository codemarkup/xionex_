/* ==========================================================================
   Xionex Hero Phone Builder & Scaling (/js/hero/phone.js)
   - Builds the five complete 390x844 real UI screens using app tokens
   - User: Saad Mehmood, Xionex ID: XNX-4829-1037
   - Real scannable QR generated via /js/shared/qr.js
   - USD->PKR conversion computed at runtime from window.Xionex.rates
   - Maintains uniform transform: scale() via ResizeObserver (never rotated/tilted)
   ========================================================================== */

import { renderQrSvg } from "../shared/qr.js";

const STATUS_BAR = `
  <div class="p-status">
    <span>9:41</span>
    <span class="p-status__icons">
      <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor">
        <rect x="0" y="8" width="3" height="4" rx="1"></rect>
        <rect x="5" y="5.5" width="3" height="6.5" rx="1"></rect>
        <rect x="10" y="3" width="3" height="9" rx="1"></rect>
        <rect x="15" y="0" width="3" height="12" rx="1"></rect>
      </svg>
      <svg width="26" height="13" viewBox="0 0 26 13" fill="none">
        <rect x="0.8" y="0.8" width="21.4" height="11.4" rx="3" stroke="currentColor" stroke-width="1.4"></rect>
        <rect x="3" y="3" width="16" height="7" rx="1.4" fill="#3ddc97"></rect>
        <rect x="23.4" y="4.2" width="1.8" height="4.6" rx="0.8" fill="currentColor"></rect>
      </svg>
    </span>
  </div>
`;

function tabBar(active) {
  const items = [
    { id: "home", label: "Home", svg: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>' },
    { id: "send", label: "Send", svg: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>' },
    { id: "receive", label: "Receive", svg: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>' },
    { id: "exchange", label: "Exchange", svg: '<path d="M7 16V4m0 0-3 3m3-3 3 3"/><path d="M17 8v12m0 0 3-3m-3 3-3-3"/>' },
    { id: "profile", label: "Profile", svg: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/>' },
  ];
  return `
    <div class="p-tabbar">
      ${items
        .map(
          (it) => `
        <span class="p-tab${it.id === active ? " is-active" : ""}">
          <svg viewBox="0 0 24 24">${it.svg}</svg>
          <span>${it.label}</span>
        </span>
      `
        )
        .join("")}
    </div>
  `;
}

export function getUsdPkrRate() {
  if (window.Xionex && window.Xionex.rates && typeof window.Xionex.rates.getRate === "function") {
    const r = window.Xionex.rates.getRate("USD", "PKR");
    if (Number.isFinite(r) && r > 0) return r;
  }
  return null;
}

export function formatMoney(val, decimals = 2) {
  return Number(val || 0).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function mountPhoneScreens(canvasEl, clipEl) {
  let qrSvg = "";
  try {
    qrSvg = renderQrSvg("xionex://pay?id=XNX-48291037", {
      sizePx: 216,
      label: "QR code for Xionex ID XNX-4829-1037",
    });
  } catch {
    qrSvg = '<div style="width:216px;height:216px;background:#e5e7eb;"></div>';
  }

  const rate = getUsdPkrRate();
  const rateFmt = rate && window.Xionex && window.Xionex.rates ? window.Xionex.rates.formatRate(rate) : "—";
  const converted = rate ? formatMoney(100 * rate, 2) : "—";
  const demoSendAmt = 25000;
  const demoSendFee = formatMoney(demoSendAmt * 0.0035, 2);

  canvasEl.innerHTML = `
    <!-- SCREEN 0: HOME -->
    <div class="p-screen is-static-active" data-p-screen="0" data-heuristic="H4">
      ${STATUS_BAR}
      <div class="p-header">
        <span class="p-header__title" style="display:inline-flex;align-items:center;gap:8px;">
          ${window.Xionex && window.Xionex.logo ? window.Xionex.logo.renderLogo({ variant: "mark", size: 22, decorative: true }) : ""}
          <span>Home</span>
        </span>
        <span class="p-avatar">SM</span>
      </div>
      <div class="p-body">
        <div class="p-card">
          <p class="p-greeting" data-heuristic="H2">Good evening, <span class="p-greeting__name">Saad</span></p>
          <div class="p-id-chip">
            <span class="p-id-chip__code">XNX-4829-1037</span>
            <span class="p-id-chip__tag">Copy</span>
          </div>
          <p class="p-label">Total balance</p>
          <p class="p-balance" data-p-home-bal data-heuristic="H1">PKR 500,000.00</p>
          <div style="position:relative;height:112px;overflow:hidden;">
            <svg width="310" height="112" viewBox="0 0 310 112" style="display:block;">
              <defs>
                <linearGradient id="pHomeArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#3ddc97" stop-opacity="0.30"></stop>
                  <stop offset="100%" stop-color="#3ddc97" stop-opacity="0"></stop>
                </linearGradient>
              </defs>
              <path d="M4,92 L50,80 L98,84 L148,60 L200,64 L254,34 L306,14 L306,110 L4,110 Z" fill="url(#pHomeArea)"></path>
              <path d="M4,92 L50,80 L98,84 L148,60 L200,64 L254,34 L306,14" fill="none" stroke="#3ddc97" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"></path>
            </svg>
            <div data-p-chart-curtain style="position:absolute;inset:0;background:#0d1117;transform-origin:right center;transform:scaleX(0);"></div>
          </div>
        </div>

        <div class="p-actions-grid">
          <span class="p-action-btn p-action-btn--primary">Add money</span>
          <span class="p-action-btn" data-p-btn-send>Send</span>
          <span class="p-action-btn">Receive</span>
          <span class="p-action-btn">Exchange</span>
        </div>
      </div>
      ${tabBar("home")}
    </div>

    <!-- SCREEN 1: SEND -->
    <div class="p-screen" data-p-screen="1" data-heuristic="H4">
      ${STATUS_BAR}
      <div class="p-header">
        <span class="p-header__title">Send</span>
        <span class="p-avatar">SM</span>
      </div>
      <div class="p-body" style="justify-content:flex-start;">
        <div class="p-card" style="gap:10px;">
          <p class="p-label">Xionex ID</p>
          <div class="p-input p-input--mono" data-p-send-id-box>
            <span><span data-p-send-id>XNX-7712-0045</span><span class="p-caret"></span></span>
          </div>
          <div class="p-lookup-row" data-p-send-lookup-row>
            <span class="p-lookup-spinner" data-p-lookup-spin></span>
            <span>Looking up&hellip;</span>
          </div>

          <div class="p-confirm-card" data-p-send-confirm>
            <div class="p-confirm-head">
              <span class="p-avatar">AK</span>
              <span class="p-confirm-name">Ayesha K. &middot; Lahore</span>
            </div>
            <span class="p-confirm-prompt">Is this who you want to pay?</span>
          </div>
        </div>

        <div class="p-card" style="gap:10px;">
          <div class="p-input p-input--amount" data-p-send-amt-box>
            <span class="p-cur-tag">PKR</span>
            <span><span data-p-send-amt>25,000</span><span class="p-caret"></span></span>
          </div>
          <div class="p-summary-row">
            <span class="p-summary-row__k">Fee</span>
            <span class="p-summary-row__v">PKR ${demoSendFee}</span>
          </div>
          <div class="p-summary-row">
            <span class="p-summary-row__k">They get</span>
            <span class="p-summary-row__v p-summary-row__v--accent" data-p-send-get>PKR 25,000.00</span>
          </div>
          <div class="p-summary-row">
            <span class="p-summary-row__k">Arrives</span>
            <span class="p-summary-row__v">Instantly</span>
          </div>
          <div class="p-cta-bar" data-p-send-cta style="margin-top:4px;">Send PKR 25,000</div>
        </div>
      </div>
      ${tabBar("send")}
    </div>

    <!-- SCREEN 2: SENT -->
    <div class="p-screen" data-p-screen="2" data-heuristic="H4">
      ${STATUS_BAR}
      <div class="p-header">
        <span class="p-header__title">Transfer</span>
        <span class="p-avatar">SM</span>
      </div>
      <div class="p-body">
        <div class="p-sent-center">
          <div class="p-check-badge" data-p-sent-badge>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">
              <path data-p-sent-check d="M5 13l4 4L19 7" stroke-dasharray="32" stroke-dashoffset="0"></path>
            </svg>
          </div>
          <p class="p-sent-title">Sent</p>
          <p class="p-sent-sub">PKR 25,000.00 to Ayesha K.</p>
          <p class="p-sent-instant">Ayesha received it instantly</p>
          <div class="p-id-chip" style="width:100%;margin-top:8px;">
            <span class="p-label" style="font-size:18px;">Reference</span>
            <span class="p-id-chip__code" style="color:var(--color-champagne);">XN-000031</span>
          </div>
        </div>
      </div>
      ${tabBar("send")}
    </div>

    <!-- SCREEN 3: EXCHANGE -->
    <div class="p-screen" data-p-screen="3" data-heuristic="H4">
      ${STATUS_BAR}
      <div class="p-header">
        <span class="p-header__title">Exchange</span>
        <span class="p-avatar">SM</span>
      </div>
      <div class="p-body" style="justify-content:flex-start;gap:18px;">
        <div class="p-card" style="gap:14px;">
          <p class="p-label">You pay</p>
          <div class="p-input p-input--amount" data-p-ex-pay-box>
            <span class="p-cur-tag">USD</span>
            <span><span data-p-ex-pay>100</span><span class="p-caret"></span></span>
          </div>

          <div class="p-lock-row" data-heuristic="H1">
            <span class="p-label" style="color:#f4f6f9;" data-p-ex-rate>1 USD = ${rateFmt} PKR</span>
            <span class="p-lock-pill">
              <svg width="24" height="24" viewBox="0 0 24 24" style="display:block;">
                <circle cx="12" cy="12" r="9.5" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2.4"></circle>
                <g data-p-ex-ring-wrap style="transform-origin:12px 12px;">
                  <circle cx="12" cy="12" r="9.5" fill="none" stroke="#3ddc97" stroke-width="2.4" stroke-dasharray="46 14" stroke-linecap="round"></circle>
                </g>
              </svg>
              <span data-p-ex-secs>0:30</span>
            </span>
          </div>

          <p class="p-label">You get</p>
          <div class="p-input p-input--amount p-input--accent">
            <span class="p-cur-tag p-cur-tag--accent">PKR</span>
            <span style="color:var(--color-accent);" data-p-ex-get>${converted}</span>
          </div>
        </div>

        <div class="p-card p-card--s2" style="gap:10px;">
          <div class="p-summary-row">
            <span class="p-summary-row__k">Rate</span>
            <span class="p-summary-row__v">Mid-market</span>
          </div>
          <div class="p-summary-row">
            <span class="p-summary-row__k">Arrives</span>
            <span class="p-summary-row__v p-summary-row__v--accent">Instantly</span>
          </div>
        </div>
      </div>
      ${tabBar("exchange")}
    </div>

    <!-- SCREEN 4: RECEIVE -->
    <div class="p-screen" data-p-screen="4" data-heuristic="H4">
      ${STATUS_BAR}
      <div class="p-header">
        <span class="p-header__title">Receive</span>
        <span class="p-avatar">SM</span>
      </div>
      <div class="p-body" style="justify-content:flex-start;gap:16px;">
        <div class="p-card" style="align-items:center;text-align:center;gap:14px;">
          <div class="p-qr-tile">${qrSvg}</div>
          <p class="p-label" style="color:#f4f6f9;font-weight:600;">Scan to pay me</p>
          <div class="p-id-chip" style="width:100%;">
            <span class="p-id-chip__code">XNX-4829-1037</span>
            <span class="p-id-chip__tag" data-p-recv-copy>Copy</span>
          </div>
        </div>

        <div class="p-incoming-card" data-p-recv-incoming>
          <div class="p-incoming-card__top">
            <span class="p-label" style="font-size:17px;color:var(--color-accent);">Incoming</span>
            <span class="p-incoming-card__amt">+PKR 5,000.00</span>
          </div>
          <span class="p-incoming-card__msg">You received PKR 5,000.00 from Bilal A.</span>
        </div>
      </div>
      ${tabBar("receive")}
    </div>

    <!-- 26px Translucent Scripted Tap Finger Indicator -->
    <span class="p-tap-dot" data-p-tap-dot></span>
  `;

  const syncScale = () => {
    if (!clipEl) return;
    const w = clipEl.clientWidth;
    if (w > 0) {
      canvasEl.style.setProperty("--canvas-scale", (w / 390).toFixed(5));
    }
  };

  syncScale();
  let ro = null;
  if (typeof ResizeObserver === "function" && clipEl) {
    ro = new ResizeObserver(syncScale);
    ro.observe(clipEl);
  }
  window.addEventListener("resize", syncScale, { passive: true });

  return {
    refs: {
      screens: Array.from(canvasEl.querySelectorAll("[data-p-screen]")),
      homeBal: canvasEl.querySelector("[data-p-home-bal]"),
      homeSendBtn: canvasEl.querySelector("[data-p-btn-send]"),
      chartCurtain: canvasEl.querySelector("[data-p-chart-curtain]"),
      sendIdBox: canvasEl.querySelector("[data-p-send-id-box]"),
      sendId: canvasEl.querySelector("[data-p-send-id]"),
      sendLookupRow: canvasEl.querySelector("[data-p-send-lookup-row]"),
      sendLookupSpin: canvasEl.querySelector("[data-p-lookup-spin]"),
      sendConfirm: canvasEl.querySelector("[data-p-send-confirm]"),
      sendAmtBox: canvasEl.querySelector("[data-p-send-amt-box]"),
      sendAmt: canvasEl.querySelector("[data-p-send-amt]"),
      sendGet: canvasEl.querySelector("[data-p-send-get]"),
      sendCta: canvasEl.querySelector("[data-p-send-cta]"),
      sentBadge: canvasEl.querySelector("[data-p-sent-badge]"),
      sentCheck: canvasEl.querySelector("[data-p-sent-check]"),
      exPayBox: canvasEl.querySelector("[data-p-ex-pay-box]"),
      exPay: canvasEl.querySelector("[data-p-ex-pay]"),
      exGet: canvasEl.querySelector("[data-p-ex-get]"),
      exSecs: canvasEl.querySelector("[data-p-ex-secs]"),
      exRingWrap: canvasEl.querySelector("[data-p-ex-ring-wrap]"),
      recvCopy: canvasEl.querySelector("[data-p-recv-copy]"),
      recvIncoming: canvasEl.querySelector("[data-p-recv-incoming]"),
      tapDot: canvasEl.querySelector("[data-p-tap-dot]"),
    },
    destroy: () => {
      if (ro) ro.disconnect();
      window.removeEventListener("resize", syncScale);
    },
  };
}
