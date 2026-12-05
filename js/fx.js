/* ==========================================================================
   Xionex Shared Visual Effects Engine (js/fx.js)
   Reusable across landing, login, and future pages:
   - 3D virtual card tilt with lerp (max 10deg) + specular sheen
   - Dotted world map canvas with 3 animated arcs (Lahore -> Dubai -> London)
   - Staggered load reveals (60ms stagger, 16px rise + fade)
   - 24-point inline SVG sparkline with stroke-dashoffset draw
   Respects prefers-reduced-motion, Pause animations, visibility & DPR <= 2.
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const PAUSE_MOTION_STORAGE_KEY = "xionex_pause_animations";
  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function syncSavedMotionPreference() {
    try {
      if (localStorage.getItem(PAUSE_MOTION_STORAGE_KEY) === "1") {
        document.documentElement.classList.add("is-motion-paused");
      }
    } catch {
      // Ignore storage access restrictions
    }
  }

  function isMotionDisabled() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  /* ------------------------------------------------------------------------
     1. Staggered Load Reveal (60ms stagger: left panel -> right form items)
     ------------------------------------------------------------------------ */
  function initStaggerReveal() {
    const items = Array.from(document.querySelectorAll("[data-stagger-item]"));
    if (!items.length) return;

    if (isMotionDisabled()) {
      items.forEach((el) => el.classList.add("is-revealed"));
      return;
    }

    items.forEach((el, idx) => {
      el.style.transitionDelay = `${idx * 60}ms`;
    });

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        items.forEach((el) => el.classList.add("is-revealed"));
      });
    });

    // Clear transitionDelay after reveal so hover transitions stay instant
    const clearAfter = items.length * 60 + 500;
    window.setTimeout(() => {
      items.forEach((el) => {
        el.style.transitionDelay = "";
      });
    }, clearAfter);
  }

  /* ------------------------------------------------------------------------
     2. 3D Virtual Card Tilt with Lerp (Max 10deg) + Specular Sheen
     ------------------------------------------------------------------------ */
  function initCardTilt() {
    const cards = Array.from(document.querySelectorAll("[data-tilt-card]"));
    if (!cards.length) return;

    const MAX_DEG = 10;
    const LERP = 0.085;

    cards.forEach((card) => {
      const stage = card.closest("[data-tilt-stage]") || card;
      let targetX = 0;
      let targetY = 0;
      let curX = 0;
      let curY = 0;
      let sheenX = 28;
      let sheenY = 22;
      let targetSheenX = 28;
      let targetSheenY = 22;
      let rafId = null;
      let isVisible = true;

      const stopLoop = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      };

      const renderFrame = () => {
        rafId = null;
        if (document.hidden || !isVisible || isMotionDisabled()) {
          card.style.transform = "";
          return;
        }

        curX += (targetX - curX) * LERP;
        curY += (targetY - curY) * LERP;
        sheenX += (targetSheenX - sheenX) * LERP;
        sheenY += (targetSheenY - sheenY) * LERP;

        card.style.transform = `rotateX(${curX.toFixed(3)}deg) rotateY(${curY.toFixed(3)}deg)`;
        card.style.setProperty("--sheen-x", `${sheenX.toFixed(1)}%`);
        card.style.setProperty("--sheen-y", `${sheenY.toFixed(1)}%`);

        const settled =
          Math.abs(targetX - curX) < 0.02 &&
          Math.abs(targetY - curY) < 0.02 &&
          Math.abs(targetSheenX - sheenX) < 0.1 &&
          Math.abs(targetSheenY - sheenY) < 0.1;

        if (!settled) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };

      const kickLoop = () => {
        if (!rafId && !document.hidden && isVisible && !isMotionDisabled()) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };

      stage.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch" || isMotionDisabled()) return;
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const normX = (event.clientX - rect.left) / rect.width; // 0..1
        const normY = (event.clientY - rect.top) / rect.height; // 0..1

        targetY = (normX - 0.5) * 2 * MAX_DEG;
        targetX = (0.5 - normY) * 2 * MAX_DEG;
        targetSheenX = normX * 100;
        targetSheenY = normY * 100;

        card.classList.add("is-tilting");
        kickLoop();
      });

      stage.addEventListener("pointerleave", () => {
        targetX = 0;
        targetY = 0;
        targetSheenX = 28;
        targetSheenY = 22;
        card.classList.remove("is-tilting");
        kickLoop();
      });

      if ("IntersectionObserver" in window) {
        const io = new IntersectionObserver(
          (entries) => {
            isVisible = entries[0] ? entries[0].isIntersecting : true;
            if (!isVisible) stopLoop();
          },
          { threshold: 0.05 }
        );
        io.observe(stage);
      }

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stopLoop();
      });
    });
  }

  /* ------------------------------------------------------------------------
     3. Dotted World Map Canvas + 3 Glowing Arcs (Lahore -> Dubai -> London)
     Continents rendered cleanly at 35% opacity with static SVG fallback on error.
     Vanilla Canvas2D, DPR capped at 2, pauses when hidden or offscreen.
     ------------------------------------------------------------------------ */
  function initWorldMapCanvas() {
    const canvas = document.querySelector("[data-world-canvas]");
    const fallbackSvg = document.querySelector("[data-world-fallback]");
    if (!canvas) return;

    const showFallback = (reason) => {
      console.error("[Xionex.fx] World map canvas failed to render:", reason);
      canvas.hidden = true;
      if (fallbackSvg) fallbackSvg.hidden = false;
    };

    let ctx;
    try {
      ctx = canvas.getContext("2d");
      if (!ctx) {
        showFallback("2D context unavailable");
        return;
      }
    } catch (err) {
      showFallback(err);
      return;
    }

    // True equirectangular projection from real (lat, lon) coordinates,
    // shifted +8% to the right so continents stay visible beside the 3D card.
    const LON_MIN = -170;
    const LON_MAX = 175;
    const LAT_MIN = -55;
    const LAT_MAX = 75;
    const MAP_SHIFT_X = 0.08;

    function project(lat, lon) {
      return {
        x: (lon - LON_MIN) / (LON_MAX - LON_MIN) + MAP_SHIFT_X,
        y: (LAT_MAX - lat) / (LAT_MAX - LAT_MIN),
      };
    }

    // Simplified real-world continent ellipses defined in (lat, lon) degrees
    // so landmasses align geographically with London, Dubai, and Lahore.
    const LAND_LATLON = [
      // North America
      { lat: 52, lon: -110, rLat: 16, rLon: 34 },
      { lat: 36, lon: -96, rLat: 14, rLon: 22 },
      { lat: 21, lon: -101, rLat: 9, rLon: 10 },
      // Greenland
      { lat: 71, lon: -42, rLat: 9, rLon: 18 },
      // South America
      { lat: -6, lon: -60, rLat: 17, rLon: 17 },
      { lat: -28, lon: -63, rLat: 18, rLon: 10 },
      // UK & Ireland
      { lat: 54, lon: -2, rLat: 5, rLon: 5 },
      // Continental Europe & Scandinavia
      { lat: 48, lon: 14, rLat: 11, rLon: 20 },
      { lat: 63, lon: 17, rLat: 8, rLon: 12 },
      // Africa
      { lat: 17, lon: 14, rLat: 18, rLon: 24 },
      { lat: -10, lon: 25, rLat: 22, rLon: 14 },
      // Middle East / Arabian Peninsula
      { lat: 24, lon: 47, rLat: 10, rLon: 12 },
      { lat: 36, lon: 43, rLat: 8, rLon: 14 },
      // Russia / Central Asia
      { lat: 60, lon: 88, rLat: 13, rLon: 56 },
      { lat: 44, lon: 74, rLat: 11, rLon: 26 },
      // South Asia (Pakistan / India)
      { lat: 25, lon: 76, rLat: 13, rLon: 12 },
      // East & Southeast Asia
      { lat: 33, lon: 108, rLat: 14, rLon: 18 },
      { lat: 14, lon: 104, rLat: 9, rLon: 10 },
      // Australia
      { lat: -25, lon: 134, rLat: 12, rLon: 20 },
    ];

    // Real lat/long coordinates:
    // Lahore (31.5N, 74.3E), Dubai (25.2N, 55.3E), London (51.5N, -0.1W)
    const CITIES = {
      LHE: { ...project(31.5, 74.3), label: "LHE" },
      DXB: { ...project(25.2, 55.3), label: "DXB" },
      LON: { ...project(51.5, -0.1), label: "LON" },
    };

    const ARCS = [
      { from: CITIES.LHE, to: CITIES.DXB, lift: 0.11, speed: 0.00028, phase: 0.0 },
      { from: CITIES.DXB, to: CITIES.LON, lift: 0.18, speed: 0.00023, phase: 0.34 },
      { from: CITIES.LHE, to: CITIES.LON, lift: 0.24, speed: 0.00018, phase: 0.68 },
    ];

    let width = 0;
    let height = 0;
    let dots = [];
    let rafId = null;
    let isVisible = true;
    const startTime = performance.now();

    function isLand(nx, ny) {
      const lon = (nx - MAP_SHIFT_X) * (LON_MAX - LON_MIN) + LON_MIN;
      const lat = LAT_MAX - ny * (LAT_MAX - LAT_MIN);
      for (let i = 0; i < LAND_LATLON.length; i += 1) {
        const r = LAND_LATLON[i];
        const dLat = (lat - r.lat) / r.rLat;
        const dLon = (lon - r.lon) / r.rLon;
        if (dLat * dLat + dLon * dLon <= 1) return true;
      }
      return false;
    }

    const stage = canvas.closest("[data-world-stage]") || canvas.parentElement;

    function rebuildGrid() {
      const container = stage || canvas;
      const w = container.clientWidth || canvas.clientWidth;
      const h = container.clientHeight || canvas.clientHeight;
      if (!w || !h) return false;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = w;
      height = h;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      dots = [];
      const spacing = 8.5;
      for (let y = spacing; y < height - spacing; y += spacing) {
        for (let x = spacing; x < width - spacing; x += spacing) {
          const nx = x / width;
          const ny = y / height;
          if (isLand(nx, ny)) {
            // ~40% continent dot opacity with gentle edge falloff
            const edgeDist = Math.hypot(nx - 0.56, ny - 0.44);
            const alpha = Math.max(0.20, 0.42 - edgeDist * 0.22);
            dots.push({ x, y, alpha });
          }
        }
      }
      return dots.length > 0;
    }

    function quadPoint(p0, p1, p2, t) {
      const inv = 1 - t;
      return {
        x: inv * inv * p0.x + 2 * inv * t * p1.x + t * t * p2.x,
        y: inv * inv * p0.y + 2 * inv * t * p1.y + t * t * p2.y,
      };
    }

    function drawFrame(now) {
      rafId = null;
      if (!width || !height) return;

      const staticMode = isMotionDisabled();

      try {
        ctx.clearRect(0, 0, width, height);

        // 1. Visible dotted continents at ~35% opacity
        for (let i = 0; i < dots.length; i += 1) {
          const d = dots[i];
          ctx.fillStyle = `rgba(244, 241, 234, ${d.alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(d.x, d.y, 1.35, 0, Math.PI * 2);
          ctx.fill();
        }

        const elapsed = now - startTime;

        // 2. Three clear glowing emerald corridor arcs (Lahore -> Dubai -> London)
        ARCS.forEach((arc) => {
          const p0 = { x: arc.from.x * width, y: arc.from.y * height };
          const p2 = { x: arc.to.x * width, y: arc.to.y * height };
          const midX = (p0.x + p2.x) / 2;
          const midY = (p0.y + p2.y) / 2 - arc.lift * height;
          const p1 = { x: midX, y: midY };

          ctx.save();
          ctx.strokeStyle = "rgba(61, 220, 151, 0.58)";
          ctx.shadowColor = "rgba(61, 220, 151, 0.45)";
          ctx.shadowBlur = 7;
          ctx.lineWidth = 1.35;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
          ctx.stroke();
          ctx.restore();

          if (!staticMode) {
            const t = (elapsed * arc.speed + arc.phase) % 1;
            const head = quadPoint(p0, p1, p2, t);

            for (let s = 1; s <= 6; s += 1) {
              const tailT = Math.max(0, t - s * 0.022);
              const tp = quadPoint(p0, p1, p2, tailT);
              ctx.fillStyle = `rgba(61, 220, 151, ${(0.52 - s * 0.075).toFixed(2)})`;
              ctx.beginPath();
              ctx.arc(tp.x, tp.y, Math.max(0.9, 2.4 - s * 0.25), 0, Math.PI * 2);
              ctx.fill();
            }

            ctx.save();
            ctx.fillStyle = "#3DDC97";
            ctx.shadowColor = "rgba(61, 220, 151, 0.8)";
            ctx.shadowBlur = 8;
            ctx.beginPath();
            ctx.arc(head.x, head.y, 2.7, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        });

        // 3. City Hub Nodes (Lahore, Dubai, London)
        Object.values(CITIES).forEach((city) => {
          const cx = city.x * width;
          const cy = city.y * height;

          ctx.strokeStyle = "rgba(230, 211, 163, 0.55)";
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.arc(cx, cy, 5, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = "#E6D3A3";
          ctx.beginPath();
          ctx.arc(cx, cy, 2.3, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = '500 10px "IBM Plex Sans", system-ui, sans-serif';
          ctx.fillStyle = "rgba(230, 211, 163, 0.88)";
          ctx.fillText(city.label, cx + 8, cy + 3);
        });
      } catch (err) {
        stop();
        showFallback(err);
        return;
      }

      if (!staticMode && isVisible && !document.hidden) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    function start() {
      if (rafId) return;
      rafId = window.requestAnimationFrame(drawFrame);
    }

    function stop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    const built = rebuildGrid();
    if (!built && width > 0 && height > 0) {
      showFallback("Empty continent grid");
      return;
    }
    if (built) {
      start();
    }

    // Use ResizeObserver on stage container so canvas always matches clientWidth/Height
    if ("ResizeObserver" in window && stage) {
      const ro = new ResizeObserver(() => {
        if (rebuildGrid()) {
          drawFrame(performance.now());
          if (!isMotionDisabled() && isVisible && !document.hidden) {
            start();
          }
        }
      });
      ro.observe(stage);
    } else {
      window.addEventListener("resize", () => {
        if (rebuildGrid()) {
          drawFrame(performance.now());
        }
      });
    }

    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver(
        (entries) => {
          isVisible = entries[0] ? entries[0].isIntersecting : true;
          if (isVisible && !document.hidden) {
            start();
          } else {
            stop();
          }
        },
        { threshold: 0.05 }
      );
      io.observe(canvas);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        stop();
      } else if (isVisible) {
        start();
      }
    });
  }

  /* ------------------------------------------------------------------------
     4. 24-Point Inline SVG Sparkline (Drawn on load with stroke-dashoffset)
     ------------------------------------------------------------------------ */
  function renderSparkline(svgEl, points, animateDraw) {
    if (!svgEl || !Array.isArray(points) || points.length < 2) return;

    const W = 180;
    const H = 40;
    const padY = 4;

    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = max - min || 0.001;

    const coords = points.map((val, idx) => {
      const x = (idx / (points.length - 1)) * W;
      const y = H - padY - ((val - min) / span) * (H - padY * 2);
      return [x, y];
    });

    const lineD = coords
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`)
      .join(" ");

    const areaD = `${lineD} L${W},${H} L0,${H} Z`;
    const last = coords[coords.length - 1];

    svgEl.innerHTML = `
      <defs>
        <linearGradient id="xionex-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#3DDC97" stop-opacity="0.24"></stop>
          <stop offset="100%" stop-color="#3DDC97" stop-opacity="0"></stop>
        </linearGradient>
      </defs>
      <path d="${areaD}" fill="url(#xionex-spark-fill)"></path>
      <path
        class="sparkline__line"
        d="${lineD}"
        fill="none"
        stroke="#3DDC97"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      ></path>
      <circle cx="${last[0].toFixed(2)}" cy="${last[1].toFixed(2)}" r="2.5" fill="#3DDC97"></circle>
    `;

    const linePath = svgEl.querySelector(".sparkline__line");
    if (linePath && animateDraw && !isMotionDisabled()) {
      const length = linePath.getTotalLength();
      linePath.style.strokeDasharray = String(length);
      linePath.style.strokeDashoffset = String(length);
      void linePath.getBoundingClientRect();
      linePath.style.transition =
        "stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1)";
      linePath.style.strokeDashoffset = "0";
    }
  }

  function init() {
    syncSavedMotionPreference();
    initStaggerReveal();
    initCardTilt();
    initWorldMapCanvas();
  }

  document.addEventListener("DOMContentLoaded", init);

  Xionex.fx = {
    init,
    isMotionDisabled,
    renderSparkline,
  };
})(window);
