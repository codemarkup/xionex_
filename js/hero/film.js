/* ==========================================================================
   Xionex Hero Continuous Screen-Recording Engine (/js/hero/film.js)
   - Single requestAnimationFrame master timeline (15.0s continuous loop)
   - Feels like a real video of using the app:
     1) Smooth gliding finger dot -> presses real buttons/tabs with visual feedback
     2) Focus rings + blinking caret -> live typing/pasting -> spinning lookup
     3) Confirmation card reveal -> live amount entry -> Send press -> animated check
     4) Live USD->PKR conversion roll + lock ring -> Copy tap ("Copied") -> incoming slide-in
   - Zero scattered setTimeouts -> zero drift across 50+ loops
   - Pauses ONLY when tab hidden or hero scrolled out of view; resumes cleanly
   ========================================================================== */

import { mountPhoneScreens, getUsdPkrRate, formatMoney } from "./phone.js";

const LOOP_MS = 15000;
const PUSH_MS = 340;
const XFADE_MS = 450;

const SEND_TARGET_ID = "XNX-7712-0045";
const SEND_TARGET_AMT = "25,000";
const EX_TARGET_PAY = "100";

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function easeOutCubic(t) {
  const p = clamp01(t);
  return 1 - Math.pow(1 - p, 3);
}

function easeInOutCubic(t) {
  const p = clamp01(t);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function setScreen(el, opacity, tx) {
  if (!el) return;
  const visible = opacity > 0.001;
  el.style.opacity = visible ? opacity.toFixed(4) : "0";
  el.style.visibility = visible ? "visible" : "hidden";
  el.style.zIndex = opacity >= 0.5 ? "2" : "1";
  el.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0)`;
}

/* Continuous gliding finger / tap indicator waypoints */
const POINTER_SEGMENTS = [
  // Glide to Send button on Home, tap it
  { start: 1850, end: 2350, x0: 195, y0: 540, x1: 278, y1: 656, mode: "glide" },
  { start: 2350, end: 2720, x0: 278, y0: 656, x1: 278, y1: 656, mode: "tap" },
  // On Send: glide to Xionex ID input & tap
  { start: 3080, end: 3360, x0: 278, y0: 656, x1: 180, y1: 224, mode: "glide" },
  { start: 3360, end: 3600, x0: 180, y0: 224, x1: 180, y1: 224, mode: "tap" },
  // On Send: glide to Amount input & tap
  { start: 5250, end: 5520, x0: 180, y0: 224, x1: 250, y1: 492, mode: "glide" },
  { start: 5520, end: 5720, x0: 250, y0: 492, x1: 250, y1: 492, mode: "tap" },
  // On Send: glide to Send CTA button & press
  { start: 6780, end: 7060, x0: 250, y0: 492, x1: 195, y1: 716, mode: "glide" },
  { start: 7060, end: 7360, x0: 195, y0: 716, x1: 195, y1: 716, mode: "tap" },
  // On Sent: glide to Exchange bottom tab & press
  { start: 8960, end: 9260, x0: 195, y0: 716, x1: 273, y1: 806, mode: "glide" },
  { start: 9260, end: 9540, x0: 273, y0: 806, x1: 273, y1: 806, mode: "tap" },
  // On Exchange: glide to You pay input & tap
  { start: 9880, end: 10120, x0: 273, y0: 806, x1: 245, y1: 230, mode: "glide" },
  { start: 10120, end: 10300, x0: 245, y0: 230, x1: 245, y1: 230, mode: "tap" },
  // On Exchange: glide to Receive bottom tab & press
  { start: 11580, end: 11880, x0: 245, y0: 230, x1: 195, y1: 806, mode: "glide" },
  { start: 11880, end: 12150, x0: 195, y0: 806, x1: 195, y1: 806, mode: "tap" },
  // On Receive: glide to Copy button & press
  { start: 12540, end: 12840, x0: 195, y0: 806, x1: 312, y1: 472, mode: "glide" },
  { start: 12840, end: 13160, x0: 312, y0: 472, x1: 312, y1: 472, mode: "tap" },
];

function renderPointer(dot, t, disabled) {
  if (!dot) return;
  if (disabled) {
    dot.style.opacity = "0";
    return;
  }
  for (let i = 0; i < POINTER_SEGMENTS.length; i += 1) {
    const seg = POINTER_SEGMENTS[i];
    if (t >= seg.start && t <= seg.end) {
      const u = clamp01((t - seg.start) / (seg.end - seg.start));
      if (seg.mode === "glide") {
        const e = easeInOutCubic(u);
        const x = lerp(seg.x0, seg.x1, e);
        const y = lerp(seg.y0, seg.y1, e);
        const op = u < 0.25 ? u / 0.25 : 0.92;
        dot.style.opacity = op.toFixed(3);
        dot.style.transform = `translate3d(${(x - 13).toFixed(1)}px, ${(y - 13).toFixed(1)}px, 0) scale(1)`;
      } else {
        // Tap press-down + soft pulse fade-out
        const scale = u < 0.45 ? lerp(1, 0.72, u / 0.45) : lerp(0.72, 1.45, (u - 0.45) / 0.55);
        const op = u < 0.55 ? 1 : (1 - u) / 0.45;
        dot.style.opacity = clamp01(op).toFixed(3);
        dot.style.transform = `translate3d(${(seg.x1 - 13).toFixed(1)}px, ${(seg.y1 - 13).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
      }
      return;
    }
  }
  dot.style.opacity = "0";
}

export function mountHeroFilm() {
  const heroEl = document.querySelector("[data-hero-clean]");
  const clipEl = heroEl && heroEl.querySelector("[data-phone-clip]");
  const canvasEl = heroEl && heroEl.querySelector("[data-phone-canvas]");
  if (!heroEl || !canvasEl) return null;

  const initialCanvasHtml = canvasEl.innerHTML;
  const mounted = mountPhoneScreens(canvasEl, clipEl);
  const r = mounted.refs;
  const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  let clockMs = 0;
  let lastTs = 0;
  let rafId = null;
  let started = false;
  let destroyed = false;
  let tabHidden = document.visibilityState === "hidden";
  let outOfView = false;
  let lowPower = false;
  let totalCycles = 0;

  let perfFrames = 0;
  let perfStartTs = 0;
  let perfChecked = false;
  let measuredFps = 60;

  const isReduced = () =>
    reducedQuery.matches || document.documentElement.classList.contains("is-motion-paused");

  const renderStaticHome = () => {
    r.screens.forEach((sc, idx) => setScreen(sc, idx === 0 ? 1 : 0, 0));
    if (r.homeBal) r.homeBal.textContent = "PKR 500,000.00";
    if (r.homeSendBtn) r.homeSendBtn.classList.remove("is-pressed");
    if (r.chartCurtain) r.chartCurtain.style.transform = "scaleX(0)";
    if (r.tapDot) r.tapDot.style.opacity = "0";
  };

  const renderAtTime = (t) => {
    const rate = getUsdPkrRate();
    const exTargetPkr = 100 * rate;

    const ops = [0, 0, 0, 0, 0];
    const txs = [24, 24, 24, 24, 24];

    // Strictly ONE scene visible at any moment (sequential fade-out -> slide-in),
    // except during the 400ms cross-fade at the end of the loop (aligned at tx=0)
    const applySwitch = (fromIdx, toIdx, startMs) => {
      const half = PUSH_MS * 0.45;
      const elapsed = t - startMs;
      if (elapsed < half) {
        const p = easeOutCubic(elapsed / half);
        ops[fromIdx] = 1 - p;
        txs[fromIdx] = -12 * p;
      } else {
        const p = easeOutCubic((elapsed - half) / (PUSH_MS - half));
        ops[toIdx] = p;
        txs[toIdx] = 16 * (1 - p);
      }
    };

    if (t < 2800) {
      ops[0] = 1;
      txs[0] = 0;
    } else if (t < 2800 + PUSH_MS) {
      applySwitch(0, 1, 2800);
    } else if (t < 7400) {
      ops[1] = 1;
      txs[1] = 0;
    } else if (t < 7400 + PUSH_MS) {
      applySwitch(1, 2, 7400);
    } else if (t < 9600) {
      ops[2] = 1;
      txs[2] = 0;
    } else if (t < 9600 + PUSH_MS) {
      applySwitch(2, 3, 9600);
    } else if (t < 12200) {
      ops[3] = 1;
      txs[3] = 0;
    } else if (t < 12200 + PUSH_MS) {
      applySwitch(3, 4, 12200);
    } else if (t < LOOP_MS - XFADE_MS) {
      ops[4] = 1;
      txs[4] = 0;
    } else {
      const p = easeOutCubic((t - (LOOP_MS - XFADE_MS)) / XFADE_MS);
      ops[4] = 1 - p;
      txs[4] = 0;
      ops[0] = p;
      txs[0] = 0;
    }

    for (let i = 0; i < 5; i += 1) {
      setScreen(r.screens[i], ops[i], txs[i]);
    }

    // ---- S0 HOME (0.0 - 2.8s) ----
    if (ops[0] > 0) {
      if (r.homeSendBtn) {
        r.homeSendBtn.classList.toggle("is-pressed", !lowPower && t >= 2420 && t < 2760);
      }
      if (lowPower || t >= LOOP_MS - XFADE_MS) {
        if (r.homeBal) r.homeBal.textContent = t >= LOOP_MS - XFADE_MS && !lowPower ? "PKR 0.00" : "PKR 500,000.00";
        if (r.chartCurtain) r.chartCurtain.style.transform = t >= LOOP_MS - XFADE_MS && !lowPower ? "scaleX(1)" : "scaleX(0)";
      } else {
        const balP = easeOutCubic(t / 1150);
        if (r.homeBal) r.homeBal.textContent = `PKR ${formatMoney(500000 * balP, 2)}`;
        const chartP = easeOutCubic(t / 1200);
        if (r.chartCurtain) r.chartCurtain.style.transform = `scaleX(${(1 - chartP).toFixed(4)})`;
      }
    }

    // ---- S1 SEND (2.8 - 7.4s): focus -> type ID -> spin lookup -> confirm card -> focus amt -> type 25,000 -> press Send ----
    if (ops[1] > 0) {
      const local = Math.max(0, t - 2800);
      if (lowPower) {
        if (r.sendIdBox) r.sendIdBox.classList.remove("is-focused");
        if (r.sendAmtBox) r.sendAmtBox.classList.remove("is-focused");
        if (r.sendCta) r.sendCta.classList.remove("is-pressed");
        if (r.sendId) r.sendId.textContent = SEND_TARGET_ID;
        if (r.sendLookupRow) r.sendLookupRow.style.opacity = "0";
        if (r.sendConfirm) {
          r.sendConfirm.style.opacity = "1";
          r.sendConfirm.style.transform = "translate3d(0,0,0)";
        }
        if (r.sendAmt) r.sendAmt.textContent = SEND_TARGET_AMT;
        if (r.sendGet) r.sendGet.textContent = "PKR 25,000.00";
      } else {
        // ID box focus + typing (600..1550ms)
        if (r.sendIdBox) r.sendIdBox.classList.toggle("is-focused", local >= 580 && local < 1650);
        const idChars = Math.floor(clamp01((local - 680) / 860) * SEND_TARGET_ID.length);
        if (r.sendId) r.sendId.textContent = SEND_TARGET_ID.slice(0, idChars);

        // Spinning "Looking up…" (1580..2080ms)
        const looking = local >= 1580 && local < 2080;
        if (r.sendLookupRow) r.sendLookupRow.style.opacity = looking ? "1" : "0";
        if (r.sendLookupSpin && looking) {
          r.sendLookupSpin.style.transform = `rotate(${((local - 1580) * 0.72).toFixed(1)}deg)`;
        }

        // Confirmation card reveal (2080..2420ms)
        const confP = easeOutCubic((local - 2080) / 340);
        if (r.sendConfirm) {
          r.sendConfirm.style.opacity = confP.toFixed(3);
          r.sendConfirm.style.transform = `translate3d(0, ${(12 * (1 - confP)).toFixed(2)}px, 0)`;
        }

        // Amount box focus + typing 25,000 (2740..3460ms)
        if (r.sendAmtBox) r.sendAmtBox.classList.toggle("is-focused", local >= 2740 && local < 3600);
        const amtChars = Math.floor(clamp01((local - 2820) / 620) * SEND_TARGET_AMT.length);
        const typedAmt = amtChars > 0 ? SEND_TARGET_AMT.slice(0, amtChars) : "0";
        if (r.sendAmt) r.sendAmt.textContent = typedAmt;
        const parsedAmt = Number(typedAmt.replace(/,/g, "")) || 0;
        if (r.sendGet) r.sendGet.textContent = `PKR ${formatMoney(parsedAmt, 2)}`;

        // Send CTA button physical press (4300..4560ms)
        if (r.sendCta) {
          r.sendCta.classList.toggle("is-pressed", local >= 4300 && local < 4580);
        }
      }
    }

    // ---- S2 SENT (7.4 - 9.6s): circle spring + SVG check draw ----
    if (ops[2] > 0) {
      const local = Math.max(0, t - 7400);
      const badgeP = lowPower ? 1 : easeOutCubic((local - 100) / 380);
      if (r.sentBadge) {
        r.sentBadge.style.opacity = badgeP.toFixed(3);
        r.sentBadge.style.transform = `scale(${(0.62 + 0.38 * badgeP).toFixed(3)})`;
      }
      if (r.sentCheck) {
        const drawP = lowPower ? 1 : easeOutCubic((local - 240) / 480);
        r.sentCheck.style.strokeDashoffset = (32 * (1 - drawP)).toFixed(2);
      }
    }

    // ---- S3 EXCHANGE (9.6 - 12.2s): focus pay -> type 100 -> roll PKR + countdown ring ----
    if (ops[3] > 0) {
      const local = Math.max(0, t - 9600);
      if (lowPower) {
        if (r.exPayBox) r.exPayBox.classList.remove("is-focused");
        if (r.exPay) r.exPay.textContent = EX_TARGET_PAY;
        if (r.exGet) r.exGet.textContent = formatMoney(exTargetPkr, 2);
        if (r.exSecs) r.exSecs.textContent = "0:29";
      } else {
        if (r.exPayBox) r.exPayBox.classList.toggle("is-focused", local >= 520 && local < 1200);
        const payChars = Math.floor(clamp01((local - 620) / 420) * EX_TARGET_PAY.length);
        if (r.exPay) r.exPay.textContent = payChars > 0 ? EX_TARGET_PAY.slice(0, payChars) : "0";

        const rollP = easeOutCubic((local - 1020) / 620);
        if (r.exGet) r.exGet.textContent = formatMoney(exTargetPkr * rollP, 2);

        const secsLeft = Math.max(27, 30 - Math.floor(local / 850));
        if (r.exSecs) r.exSecs.textContent = `0:${String(secsLeft).padStart(2, "0")}`;
        if (r.exRingWrap) {
          const deg = -90 + (local / 2600) * 160;
          r.exRingWrap.style.transform = `rotate(${deg.toFixed(1)}deg)`;
        }
      }
    }

    // ---- S4 RECEIVE (12.2 - 15.0s): tap Copy ("Copied") -> incoming Bilal A. row slides in ----
    if (ops[4] > 0) {
      const local = Math.max(0, t - 12200);
      const copied = !lowPower && local >= 720 && local < 1900;
      if (r.recvCopy) {
        r.recvCopy.classList.toggle("is-copied", copied);
        r.recvCopy.textContent = copied ? "Copied" : "Copy";
      }
      const inP = lowPower ? 1 : easeOutCubic((local - 1050) / 380);
      if (r.recvIncoming) {
        r.recvIncoming.style.opacity = inP.toFixed(3);
        r.recvIncoming.style.transform = `translate3d(0, ${(16 * (1 - inP)).toFixed(2)}px, 0)`;
      }
    }

    renderPointer(r.tapDot, t, lowPower);
  };

  const tick = (now) => {
    if (!lastTs) lastTs = now;
    const dt = Math.min(100, Math.max(0, now - lastTs));
    lastTs = now;

    if (!perfChecked && !tabHidden && !outOfView && !isReduced()) {
      if (perfFrames === 0) perfStartTs = now;
      perfFrames += 1;
      if (perfFrames >= 60) {
        perfChecked = true;
        const span = Math.max(1, now - perfStartTs);
        measuredFps = Math.round((perfFrames * 1000) / span);
        if (measuredFps < 40) lowPower = true;
      }
    }

    if (!tabHidden && !outOfView && !isReduced()) {
      const next = clockMs + dt;
      if (next >= LOOP_MS) totalCycles += Math.floor(next / LOOP_MS);
      clockMs = next % LOOP_MS;
      renderAtTime(clockMs);
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  };

  const resume = () => {
    if (!started) return;
    if (isReduced()) {
      renderStaticHome();
      return;
    }
    if (!rafId && !tabHidden && !outOfView) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  const stopRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const onVisibilityChange = () => {
    if (destroyed) return;
    tabHidden = document.visibilityState === "hidden";
    if (tabHidden) stopRaf();
    else resume();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver(
      (entries) => {
        if (destroyed) return;
        outOfView = !entries[0].isIntersecting;
        if (outOfView) stopRaf();
        else resume();
      },
      { threshold: 0 }
    );
    io.observe(heroEl);
  }

  const onReducedChange = () => {
    if (destroyed) return;
    if (isReduced()) {
      stopRaf();
      renderStaticHome();
    } else {
      resume();
    }
  };
  reducedQuery.addEventListener("change", onReducedChange);

  const footerPauseBtn = document.querySelector("[data-pause-animations]");
  const onFooterPauseClick = () => {
    window.setTimeout(() => {
      if (destroyed) return;
      if (isReduced()) {
        stopRaf();
        renderStaticHome();
      } else {
        resume();
      }
    }, 0);
  };
  if (footerPauseBtn) {
    footerPauseBtn.addEventListener("click", onFooterPauseClick);
  }

  const start = () => {
    if (started || destroyed) return;
    started = true;
    if (isReduced()) {
      renderStaticHome();
    } else {
      clockMs = 0;
      renderAtTime(0);
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(start);
  } else {
    start();
  }

  const getState = () => ({
    clockMs: Math.round(clockMs),
    totalCycles,
    fps: measuredFps,
    lowPower,
    paused: destroyed || tabHidden || outOfView || isReduced(),
    running: Boolean(rafId),
  });

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    started = false;
    stopRaf();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    reducedQuery.removeEventListener("change", onReducedChange);
    if (footerPauseBtn) {
      footerPauseBtn.removeEventListener("click", onFooterPauseClick);
    }
    if (io) {
      io.disconnect();
      io = null;
    }
    if (mounted && typeof mounted.destroy === "function") {
      mounted.destroy();
    }
    canvasEl.innerHTML = initialCanvasHtml;
    canvasEl.style.removeProperty("--canvas-scale");
    if (window.XionexHeroFilm && window.XionexHeroFilm.destroy === destroy) {
      delete window.XionexHeroFilm;
    }
  };

  const controller = { getState, destroy };
  window.XionexHeroFilm = controller;
  return controller;
}
