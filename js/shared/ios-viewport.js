/* ==========================================================================
   Xionex iOS WebKit Viewport Hardening (/js/shared/ios-viewport.js)
   - Runs ONLY on iOS WebKit (Safari, CriOS, FxiOS, EdgiOS, iPadOS touch)
   - Complete no-op on every other platform (Windows, Android, macOS, Linux)
   - Maintains --app-vh from visualViewport.height (fallback innerHeight),
     rAF-throttled across resize, orientationchange, pageshow (bfcache),
     and visibilitychange
   - Resets displaced scroll after input/textarea blur (150ms) when the app
     shell body is not meant to scroll or visualViewport.offsetTop !== 0
   - Guards against collapsed zero-height shell on visibility resume (max 1
     reload per session via sessionStorage)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  const RECOVER_KEY = "xionex:ios_shell_recover";

  function isIosWebKit(navOverride) {
    try {
      const nav = navOverride || global.navigator;
      if (!nav) return false;
      const ua = String(nav.userAgent || "");
      const touchPoints = Number(nav.maxTouchPoints || 0);
      if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/i.test(ua)) return true;
      if (/Macintosh/i.test(ua) && touchPoints > 1) return true;
      return false;
    } catch {
      return false;
    }
  }

  function createController(win) {
    const w = win || global;
    const doc = w.document;
    const active = isIosWebKit(w.navigator);

    if (!active || !doc || !doc.documentElement) {
      return { active: false, updateViewportHeight: () => {}, destroy: () => {} };
    }

    const root = doc.documentElement;
    root.classList.add("is-ios-webkit");

    let rafPending = false;
    let blurTimer = null;

    const applyHeight = () => {
      rafPending = false;
      const vv = w.visualViewport;
      const h = vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height : w.innerHeight;
      if (Number.isFinite(h) && h > 0) {
        root.style.setProperty("--app-vh", `${Math.round(h)}px`);
      }
    };

    const scheduleUpdate = () => {
      if (rafPending) return;
      rafPending = true;
      if (typeof w.requestAnimationFrame === "function") {
        w.requestAnimationFrame(applyHeight);
      } else {
        applyHeight();
      }
    };

    const isAppShellPage = () => Boolean(doc.querySelector(".app-shell"));

    const isTextControl = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
    };

    const onFocusOut = (e) => {
      if (!isTextControl(e && e.target)) return;
      if (blurTimer) w.clearTimeout(blurTimer);
      blurTimer = w.setTimeout(() => {
        blurTimer = null;
        if (isTextControl(doc.activeElement)) return;
        const vv = w.visualViewport;
        const vvOffset = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
        const bodyScrollY = Number(w.scrollY || w.pageYOffset || 0);
        const shouldReset = (bodyScrollY !== 0 && isAppShellPage()) || vvOffset !== 0;
        if (shouldReset) {
          if (typeof w.scrollTo === "function") w.scrollTo(0, 0);
          scheduleUpdate();
        }
      }, 150);
    };

    const onPageShow = (e) => {
      if (e && e.persisted) {
        void root.offsetHeight;
      }
      scheduleUpdate();
    };

    const onVisibilityChange = () => {
      if (doc.visibilityState !== "visible") return;
      scheduleUpdate();
      const shell = doc.querySelector(".app-shell");
      if (!shell) return;
      const rect = typeof shell.getBoundingClientRect === "function" ? shell.getBoundingClientRect() : null;
      const height = rect ? rect.height : Number(shell.offsetHeight || 0);
      if (height === 0) {
        try {
          if (w.sessionStorage && w.sessionStorage.getItem(RECOVER_KEY) !== "1") {
            w.sessionStorage.setItem(RECOVER_KEY, "1");
            if (w.location && typeof w.location.reload === "function") {
              w.location.reload();
            }
          }
        } catch {
          // Ignore storage restrictions
        }
      } else {
        try {
          if (w.sessionStorage) w.sessionStorage.removeItem(RECOVER_KEY);
        } catch {
          // Ignore
        }
      }
    };

    // Initial sync
    applyHeight();

    const vv = w.visualViewport;
    if (vv && typeof vv.addEventListener === "function") {
      vv.addEventListener("resize", scheduleUpdate);
    }
    w.addEventListener("resize", scheduleUpdate);
    w.addEventListener("orientationchange", scheduleUpdate);
    w.addEventListener("pageshow", onPageShow);
    doc.addEventListener("visibilitychange", onVisibilityChange);
    doc.addEventListener("focusout", onFocusOut, true);

    return {
      active: true,
      updateViewportHeight: applyHeight,
      destroy() {
        if (blurTimer) w.clearTimeout(blurTimer);
        if (vv && typeof vv.removeEventListener === "function") {
          vv.removeEventListener("resize", scheduleUpdate);
        }
        w.removeEventListener("resize", scheduleUpdate);
        w.removeEventListener("orientationchange", scheduleUpdate);
        w.removeEventListener("pageshow", onPageShow);
        doc.removeEventListener("visibilitychange", onVisibilityChange);
        doc.removeEventListener("focusout", onFocusOut, true);
      },
    };
  }

  const instance = createController(global);

  Xionex.iosViewport = {
    isIosWebKit,
    createController,
    active: instance.active,
    updateViewportHeight: instance.updateViewportHeight,
    destroy: instance.destroy,
  };
})(window);
