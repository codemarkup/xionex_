/* ==========================================================================
   Xionex Brand Logo Single Source of Truth (/js/shared/logo.js)
   - Vector-only mirrored-arrow mark + outlined geometric wordmark & tagline
   - Unique gradient IDs per instance so multiple logos on one page never clash
   - Small-size stroke thickening (size <= 20px) for razor clarity at 16-20px
   - Works as both classic script (window.Xionex.logo) and auto-hydrates
     [data-xionex-logo] containers on DOMContentLoaded
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  let uidCounter = 0;

  const WORDMARK_PATHS = `
    <path d="M2 2 L18 22 M18 2 L2 22"/>
    <path d="M44 2 V22"/>
    <path d="M80 2 A10 10 0 1 0 80 22 A10 10 0 1 0 80 2 Z"/>
    <path d="M116 22 V2 L132 22 V2"/>
    <path d="M172 2 H158 V22 H172 M158 12 H170"/>
    <path d="M196 2 L212 22 M212 2 L196 22"/>
  `;

  const TAGLINE_PATHS = `
    <path d="M4.5 0 H0 V6 H4.5 M0 3 H3.8"/>
    <path d="M10 0 L14.5 6 M14.5 0 L10 6"/>
    <path d="M24.8 1 A3 3 0 1 0 24.8 5"/>
    <path d="M30 0 V6 M34.8 0 V6 M30 3 H34.8"/>
    <path d="M40 6 L42.5 0 L45 6 M40.9 4.1 H44.1"/>
    <path d="M50 6 V0 L54.8 6 V0"/>
    <path d="M64.8 1 A3 3 0 1 0 65 4 V3.2 H62.4"/>
    <path d="M74.5 0 H70 V6 H74.5 M70 3 H73.8"/>
    <path d="M84 6 V0 L87 4 L90 0 V6"/>
    <path d="M95 6 L97.5 0 L100 6 M95.9 4.1 H99.1"/>
    <path d="M105 0 V6 H107.4 A3 3 0 0 0 107.4 0 Z"/>
    <path d="M119.5 0 H115 V6 H119.5 M115 3 H118.8"/>
    <path d="M133.6 0.9 C133 0.2 130.3 0.1 129.8 1.2 C129.4 2.2 130.6 2.6 131.8 2.9 C133.2 3.2 134 3.8 133.7 4.9 C133.3 6.1 130.2 6.2 129.4 5.1"/>
    <path d="M139.5 0 V6"/>
    <path d="M145 6 V0 L148 4 L151 0 V6"/>
    <path d="M156 6 V0 H158.8 A1.7 1.7 0 0 1 158.8 3.4 H156"/>
    <path d="M166 0 V6 H170.2"/>
    <path d="M179.5 0 H175 V6 H179.5 M175 3 H178.8"/>
  `;

  function buildMarkPaths(strokeW, mono, topId, botId) {
    if (mono) {
      return `
        <path d="M10 26 H31 L50 12.8" stroke="currentColor" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"/>
        <polygon points="55,9.3 44.3,9.9 50.7,19.1" fill="currentColor"/>
        <path d="M54 38 H33 L14 51.2" stroke="currentColor" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.72"/>
        <polygon points="9,54.7 19.7,54.1 13.3,44.9" fill="currentColor"/>
      `;
    }
    return `
      <defs>
        <linearGradient id="${topId}" gradientUnits="userSpaceOnUse" x1="10" y1="26" x2="55" y2="9">
          <stop offset="0%" stop-color="#F4F1EA"/>
          <stop offset="100%" stop-color="#3DDC97"/>
        </linearGradient>
        <linearGradient id="${botId}" gradientUnits="userSpaceOnUse" x1="10" y1="54" x2="54" y2="38">
          <stop offset="0%" stop-color="#E6D3A3" stop-opacity="1"/>
          <stop offset="58%" stop-color="#E6D3A3" stop-opacity="0.58"/>
          <stop offset="100%" stop-color="#E6D3A3" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <path d="M10 26 H31 L50 12.8" stroke="url(#${topId})" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="55,9.3 44.3,9.9 50.7,19.1" fill="#3DDC97"/>
      <path d="M54 38 H33 L14 51.2" stroke="url(#${botId})" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"/>
      <polygon points="9,54.7 19.7,54.1 13.3,44.9" fill="#E6D3A3"/>
    `;
  }

  function renderLogo(opts) {
    const {
      variant = "lockup",
      size = 28,
      mono = false,
      decorative = false,
      className = "",
    } = opts || {};

    uidCounter += 1;
    const topId = `xnx-top-${uidCounter}`;
    const botId = `xnx-bot-${uidCounter}`;
    const h = Number(size) || 28;
    const strokeW = h <= 20 ? 6.2 : 5;
    const a11y = decorative ? 'aria-hidden="true"' : 'role="img" aria-label="Xionex"';
    const cls = `xionex-logo xionex-logo--${variant}${mono ? " xionex-logo--mono" : ""}${className ? ` ${className}` : ""}`;

    if (variant === "mark") {
      return `<svg class="${cls}" viewBox="0 0 64 64" width="${h}" height="${h}" fill="none" ${a11y}>${buildMarkPaths(strokeW, mono, topId, botId)}</svg>`;
    }

    if (variant === "full") {
      const w = Math.round((240 / 132) * h);
      return `<svg class="${cls}" viewBox="0 0 240 132" width="${w}" height="${h}" fill="none" ${a11y}>
        <g transform="translate(84 0)">${buildMarkPaths(strokeW, mono, topId, botId)}</g>
        <g class="xionex-logo__wordmark" transform="translate(13 74)" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" fill="none">${WORDMARK_PATHS}</g>
        <g class="xionex-logo__tagline" transform="translate(26 114)" stroke="currentColor" stroke-opacity="0.72" stroke-width="0.9" stroke-linecap="square" stroke-linejoin="miter" fill="none">${TAGLINE_PATHS}</g>
      </svg>`;
    }

    // Horizontal lockup: mark + 0.5x gap + outlined X I O N E X wordmark
    const w = Math.round((308 / 64) * h);
    return `<svg class="${cls}" viewBox="0 0 308 64" width="${w}" height="${h}" fill="none" ${a11y}>
      <g class="xionex-logo__mark">${buildMarkPaths(strokeW, mono, topId, botId)}</g>
      <g class="xionex-logo__wordmark" transform="translate(88 20)" stroke="currentColor" stroke-width="2.1" stroke-linecap="square" stroke-linejoin="miter" fill="none">${WORDMARK_PATHS}</g>
    </svg>`;
  }

  function hydrateLogos(root) {
    const scope = root || document;
    scope.querySelectorAll("[data-xionex-logo]").forEach((el) => {
      const variant = el.getAttribute("data-xionex-logo") || "lockup";
      const size = Number(el.getAttribute("data-logo-size")) || 28;
      const mono = el.hasAttribute("data-logo-mono");
      const decorative = el.getAttribute("data-logo-decorative") === "true";
      el.innerHTML = renderLogo({ variant, size, mono, decorative });
    });
  }

  Xionex.logo = { renderLogo, hydrateLogos };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => hydrateLogos(document));
    } else {
      hydrateLogos(document);
    }
  }
})(window);
