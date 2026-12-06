/* ==========================================================================
   Xionex Main Entry Point
   Orchestrates:
   - Announcement bar, mobile drawer, active-section highlight
   - Persistent "Pause animations" toggle & back-to-top button (H3)
   - Final CTA live email validation, loading -> success & Undo (H1, H3, H5)
   - "?" keyboard-shortcuts modal trigger (H10)
   - Ctrl+Shift+H Nielsen Heuristics Evaluator Mode overlay & side legend
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const ANNOUNCEMENT_STORAGE_KEY = "xionex_announcement_dismissed";
  const PAUSE_MOTION_STORAGE_KEY = "xionex_pause_animations";
  const MOBILE_BREAKPOINT = 860;

  /* ------------------------------------------------------------------------
     1. Dismissible Announcement Bar (H3)
     ------------------------------------------------------------------------ */
  function initAnnouncementBar() {
    const bar = document.querySelector("[data-announcement]");
    const dismissBtn = document.querySelector("[data-announcement-dismiss]");
    if (!bar || !dismissBtn) return;

    try {
      if (sessionStorage.getItem(ANNOUNCEMENT_STORAGE_KEY) === "1") {
        bar.hidden = true;
        return;
      }
    } catch {
      // Ignore storage access restrictions
    }

    dismissBtn.addEventListener("click", () => {
      try {
        sessionStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, "1");
      } catch {
        // Ignore storage access restrictions
      }
      Xionex.animations.dismissElement(bar);
    });
  }

  /* ------------------------------------------------------------------------
     2. Mobile Menu Drawer (Close Button, Backdrop, Esc, Focus Trap)
     ------------------------------------------------------------------------ */
  function initMobileMenu() {
    const openBtn = document.querySelector("[data-menu-open]");
    const closeBtn = document.querySelector("[data-menu-close]");
    const menu = document.querySelector("[data-mobile-menu]");
    const backdrop = document.querySelector("[data-menu-backdrop]");
    if (!openBtn || !closeBtn || !menu || !backdrop) return;

    let isOpen = false;

    const handleKeydown = (event) => {
      if (!isOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      Xionex.ui.trapFocus(menu, event);
    };

    const open = () => {
      if (isOpen) return;
      isOpen = true;

      menu.hidden = false;
      backdrop.hidden = false;
      openBtn.setAttribute("aria-expanded", "true");
      document.body.classList.add("is-scroll-locked");

      requestAnimationFrame(() => {
        menu.classList.add("is-open");
        backdrop.classList.add("is-open");
        closeBtn.focus();
      });

      document.addEventListener("keydown", handleKeydown);
    };

    const close = (restoreFocus = true) => {
      if (!isOpen) return;
      isOpen = false;

      menu.classList.remove("is-open");
      backdrop.classList.remove("is-open");
      openBtn.setAttribute("aria-expanded", "false");
      document.body.classList.remove("is-scroll-locked");
      document.removeEventListener("keydown", handleKeydown);

      const finishHide = () => {
        if (!isOpen) {
          menu.hidden = true;
          backdrop.hidden = true;
        }
      };

      if (Xionex.animations.prefersReducedMotion()) {
        finishHide();
      } else {
        window.setTimeout(finishHide, 400);
      }

      if (restoreFocus) {
        openBtn.focus();
      }
    };

    openBtn.addEventListener("click", open);
    closeBtn.addEventListener("click", () => close(true));
    backdrop.addEventListener("click", () => close(true));

    menu.querySelectorAll("[data-menu-link]").forEach((link) => {
      link.addEventListener("click", () => close(false));
    });

    window.addEventListener("resize", () => {
      if (isOpen && window.innerWidth > MOBILE_BREAKPOINT) {
        close(false);
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Active-Section Highlight (H1)
     ------------------------------------------------------------------------ */
  function initActiveSectionHighlight() {
    const sections = Array.from(document.querySelectorAll("section[data-section]"));
    const navLinks = Array.from(document.querySelectorAll("[data-nav-link]"));
    if (!sections.length || !navLinks.length) return;

    const setActive = (sectionId) => {
      navLinks.forEach((link) => {
        const isMatch = link.getAttribute("data-nav-link") === sectionId;
        link.classList.toggle("is-active", isMatch);
        if (isMatch) {
          link.setAttribute("aria-current", "location");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    };

    if ("IntersectionObserver" in window) {
      const visibility = new Map();

      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const id = entry.target.getAttribute("data-section");
            visibility.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
          });

          let bestId = null;
          let bestRatio = 0;

          visibility.forEach((ratio, id) => {
            if (ratio > bestRatio) {
              bestRatio = ratio;
              bestId = id;
            }
          });

          if (bestId) setActive(bestId);
        },
        {
          rootMargin: "-25% 0px -45% 0px",
          threshold: [0, 0.25, 0.5, 0.75, 1],
        }
      );

      sections.forEach((section) => observer.observe(section));
    }

    navLinks.forEach((link) => {
      link.addEventListener("click", () => {
        const id = link.getAttribute("data-nav-link");
        if (id) setActive(id);
      });
    });
  }

  /* ------------------------------------------------------------------------
     4. Persistent "Pause Animations" Toggle (H3)
     ------------------------------------------------------------------------ */
  function applyPausedMotionState(paused, btn, labelEl) {
    document.documentElement.classList.toggle("is-motion-paused", paused);
    if (btn) btn.setAttribute("aria-pressed", String(paused));
    if (labelEl) {
      labelEl.textContent = paused ? "Resume animations" : "Pause animations";
    }
    if (paused) {
      document
        .querySelectorAll("[data-reveal], [data-reveal-title], [data-hero]")
        .forEach((el) => el.classList.add("is-revealed"));
    }
  }

  function initPauseAnimationsToggle() {
    const btn = document.querySelector("[data-pause-animations]");
    const labelEl = document.querySelector("[data-pause-label]");

    let paused = false;
    try {
      paused = localStorage.getItem(PAUSE_MOTION_STORAGE_KEY) === "1";
    } catch {
      paused = false;
    }

    applyPausedMotionState(paused, btn, labelEl);
    if (!btn) return;

    btn.addEventListener("click", () => {
      paused = !paused;
      try {
        localStorage.setItem(PAUSE_MOTION_STORAGE_KEY, paused ? "1" : "0");
      } catch {
        // Ignore storage restrictions
      }
      applyPausedMotionState(paused, btn, labelEl);

      if (Xionex.ui && Xionex.ui.toast) {
        Xionex.ui.toast.show({
          title: paused ? "Animations paused" : "Animations resumed",
          message: paused
            ? "Motion preference saved for future visits."
            : "Subtle transitions and ticker motion restored.",
          variant: "neutral",
          duration: 2600,
        });
      }
    });
  }

  /* ------------------------------------------------------------------------
     5. Back-to-Top Button (H3)
     ------------------------------------------------------------------------ */
  function initBackToTop() {
    const btn = document.querySelector("[data-back-to-top]");
    if (!btn) return;

    let ticking = false;
    const update = () => {
      ticking = false;
      btn.classList.toggle("is-visible", window.scrollY > 480);
    };

    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          ticking = true;
          window.requestAnimationFrame(update);
        }
      },
      { passive: true }
    );

    btn.addEventListener("click", () => {
      window.scrollTo({
        top: 0,
        behavior: Xionex.animations.prefersReducedMotion() ? "auto" : "smooth",
      });
    });

    update();
  }

  /* ------------------------------------------------------------------------
     6. Final CTA Live Email Capture + Loading -> Success + Undo (H1, H3, H5)
     ------------------------------------------------------------------------ */
  function initEmailCapture() {
    const form = document.querySelector("[data-email-form]");
    const input = document.querySelector("[data-email-input]");
    const submitBtn = document.querySelector("[data-email-submit]");
    const spinner = document.querySelector("[data-email-spinner]");
    const submitLabel = document.querySelector("[data-email-submit-label]");
    const statusEl = document.querySelector("[data-email-status]");
    const successBox = document.querySelector("[data-email-success]");
    const confirmedEl = document.querySelector("[data-email-confirmed]");
    const undoBtn = document.querySelector("[data-email-undo]");
    if (!form || !input || !submitBtn || !statusEl) return;

    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    let lastSubmittedEmail = "";

    const validate = (showEmptyHint) => {
      const val = input.value.trim();
      if (!val) {
        input.classList.remove("is-error");
        input.removeAttribute("aria-invalid");
        submitBtn.disabled = true;
        statusEl.className = "capture-form__status capture-form__status--hint";
        statusEl.textContent = showEmptyHint
          ? "Use a valid email format like name@domain.com."
          : "Enter your email address (e.g. name@domain.com).";
        return false;
      }

      if (!val.includes("@")) {
        input.classList.add("is-error");
        input.setAttribute("aria-invalid", "true");
        submitBtn.disabled = true;
        statusEl.className = "capture-form__status capture-form__status--error";
        statusEl.textContent = "Include an '@' symbol — for example, name@domain.com.";
        return false;
      }

      if (!EMAIL_REGEX.test(val)) {
        input.classList.add("is-error");
        input.setAttribute("aria-invalid", "true");
        submitBtn.disabled = true;
        statusEl.className = "capture-form__status capture-form__status--error";
        statusEl.textContent = "Add a complete domain after '@' (e.g. name@domain.com).";
        return false;
      }

      input.classList.remove("is-error");
      input.setAttribute("aria-invalid", "false");
      submitBtn.disabled = false;
      statusEl.className = "capture-form__status capture-form__status--valid";
      statusEl.textContent = "Valid email — ready to send invite.";
      return true;
    };

    input.addEventListener("input", () => validate(true));

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!validate(false)) {
        input.focus();
        return;
      }

      const email = input.value.trim();
      lastSubmittedEmail = email;

      submitBtn.disabled = true;
      submitBtn.classList.add("is-loading");
      if (spinner) spinner.hidden = false;
      if (submitLabel) submitLabel.textContent = "Sending…";

      window.setTimeout(() => {
        submitBtn.classList.remove("is-loading");
        if (spinner) spinner.hidden = true;
        if (submitLabel) submitLabel.textContent = "Create account";

        form.hidden = true;
        if (confirmedEl) confirmedEl.textContent = email;
        if (successBox) successBox.hidden = false;
        if (undoBtn) undoBtn.focus();

        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Invite sent",
            message: `Check ${email} to finish setting up your Xionex wallet.`,
            variant: "accent",
            duration: 4200,
          });
        }
      }, 500);
    });

    if (undoBtn) {
      undoBtn.addEventListener("click", () => {
        if (successBox) successBox.hidden = true;
        form.hidden = false;
        input.value = lastSubmittedEmail;
        validate(true);
        input.focus();

        if (Xionex.ui && Xionex.ui.toast) {
          Xionex.ui.toast.show({
            title: "Signup undone",
            message: "Your email was removed. You can edit or clear it anytime.",
            variant: "neutral",
            duration: 3200,
          });
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     7. "?" Keyboard Shortcuts Modal Trigger (H10)
     ------------------------------------------------------------------------ */
  function initShortcutsModalTrigger() {
    document.addEventListener("keydown", (event) => {
      const tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === "?") {
        event.preventDefault();
        if (Xionex.ui && Xionex.ui.modal) {
          Xionex.ui.modal.open("#shortcuts-modal");
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     8. Evaluator Mode (Ctrl+Shift+H) is shared via Xionex.ui.evaluator (js/ui.js)
     ------------------------------------------------------------------------ */

  /* ------------------------------------------------------------------------
     9. Capabilities Visuals (7 Currency Flags + Real Xionex QR)
     ------------------------------------------------------------------------ */
  function initCapabilitiesVisuals() {
    const currWrap = document.querySelector("[data-bento-currencies]");
    if (currWrap && Xionex.currencies) {
      const list = Xionex.currencies.getAll();
      if (list.length) {
        currWrap.innerHTML = list
          .map(
            (c) =>
              `<span class="bento__currency-pill">${c.flag}<span>${c.code}</span></span>`
          )
          .join("");
      }
    }

    const qrWrap = document.querySelector("[data-bento-qr]");
    if (qrWrap) {
      const qrUri = "xionex://pay?id=XNX-48291037";
      const paintQr = (qrApi) => {
        if (qrApi && typeof qrApi.renderQrSvg === "function") {
          qrWrap.innerHTML = qrApi.renderQrSvg(qrUri, { size: 84 });
        }
      };
      if (Xionex.qr) {
        paintQr(Xionex.qr);
      } else {
        import("./shared/qr.js")
          .then((mod) => paintQr(mod))
          .catch(() => {});
      }
    }
  }

  /* ------------------------------------------------------------------------
     10. Worked Pricing Examples Driven by rates.js (Matches store.js Quotes)
     ------------------------------------------------------------------------ */
  function initPricingExamples() {
    const root = document.querySelector("[data-pricing-examples]");
    if (!root || !Xionex.rates) return;

    const sendRateEl = root.querySelector("[data-pricing-send-rate]");
    const sendFeeEl = root.querySelector("[data-pricing-send-fee]");
    const sendTotalEl = root.querySelector("[data-pricing-send-total]");
    const sendGetEl = root.querySelector("[data-pricing-send-get]");

    const exRateEl = root.querySelector("[data-pricing-ex-rate]");
    const exFeeEl = root.querySelector("[data-pricing-ex-fee]");
    const exTotalEl = root.querySelector("[data-pricing-ex-total]");
    const exGetEl = root.querySelector("[data-pricing-ex-get]");

    const render = () => {
      const rate = Xionex.rates.getRate("USD", "PKR");
      if (!Number.isFinite(rate) || rate <= 0) {
        if (sendRateEl) sendRateEl.textContent = "—";
        if (exRateEl) exRateEl.textContent = "—";
        return;
      }
      const amount = 1000;
      const fmt = (val, code) => Xionex.rates.formatAmount(val, code, 2);
      const rateStr = `1 USD = ${Xionex.rates.formatRate(rate, "PKR")} PKR`;

      // Send quote: matches Xionex.store.quote() -> 0.35% fee (min 0.50), total = amount + fee, theyGet = amount * rate
      const sendFee = Number(Math.max(0.5, amount * 0.0035).toFixed(2));
      const sendTotal = Number((amount + sendFee).toFixed(2));
      const theyGet = Number((amount * rate).toFixed(2));

      if (sendRateEl) sendRateEl.textContent = rateStr;
      if (sendFeeEl) sendFeeEl.textContent = `$${fmt(sendFee, "USD")} USD`;
      if (sendTotalEl) sendTotalEl.textContent = `$${fmt(sendTotal, "USD")} USD`;
      if (sendGetEl) sendGetEl.textContent = `${fmt(theyGet, "PKR")} PKR`;

      // Exchange quote: matches Xionex.store.quoteExchange() -> 0.25% fee (min 0.50), total = amount + fee, youGet = amount * rate
      const exFee = Number(Math.max(0.5, amount * 0.0025).toFixed(2));
      const exTotal = Number((amount + exFee).toFixed(2));
      const youGet = Number((amount * rate).toFixed(2));

      if (exRateEl) exRateEl.textContent = rateStr;
      if (exFeeEl) exFeeEl.textContent = `$${fmt(exFee, "USD")} USD`;
      if (exTotalEl) exTotalEl.textContent = `$${fmt(exTotal, "USD")} USD`;
      if (exGetEl) exGetEl.textContent = `${fmt(youGet, "PKR")} PKR`;
    };

    render();
    Xionex.rates.subscribe(render);
  }

  /* ------------------------------------------------------------------------
     11. Desktop Hero Phone Film Gate (>= 900px, Dynamic Import + Teardown)
     ------------------------------------------------------------------------ */
  function initHeroFilmGate() {
    const heroEl = document.querySelector("[data-hero-clean]");
    if (!heroEl || typeof window.matchMedia !== "function") return;

    const desktopMq = window.matchMedia("(min-width: 900px)");
    let activeFilm = null;
    let loadingPromise = null;
    let resizeTimer = null;

    const mountIfDesktop = () => {
      if (!desktopMq.matches || activeFilm || loadingPromise) return;
      loadingPromise = import("./hero/film.js")
        .then((mod) => {
          loadingPromise = null;
          if (!desktopMq.matches || activeFilm) return;
          if (mod && typeof mod.mountHeroFilm === "function") {
            activeFilm = mod.mountHeroFilm();
          }
        })
        .catch((err) => {
          loadingPromise = null;
          console.error("[Xionex] Failed to load hero film:", err);
        });
    };

    const teardownIfMobile = () => {
      if (desktopMq.matches) return;
      if (activeFilm && typeof activeFilm.destroy === "function") {
        activeFilm.destroy();
        activeFilm = null;
      }
    };

    const sync = () => {
      if (desktopMq.matches) {
        mountIfDesktop();
      } else {
        teardownIfMobile();
      }
    };

    const debouncedSync = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        sync();
      }, 150);
    };

    sync();

    if (typeof desktopMq.addEventListener === "function") {
      desktopMq.addEventListener("change", debouncedSync);
    } else if (typeof desktopMq.addListener === "function") {
      desktopMq.addListener(debouncedSync);
    }
    window.addEventListener("resize", debouncedSync, { passive: true });
  }

  /* ------------------------------------------------------------------------
     12. Footer Year
     ------------------------------------------------------------------------ */
  function initFooterYear() {
    const yearEl = document.querySelector("[data-year]");
    if (yearEl) {
      yearEl.textContent = String(new Date().getFullYear());
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", () => {
    // Apply saved pause-animations preference before initializing animations
    initPauseAnimationsToggle();
    initAnnouncementBar();
    initMobileMenu();
    initActiveSectionHighlight();
    initBackToTop();
    initEmailCapture();
    initShortcutsModalTrigger();
    initFooterYear();

    if (Xionex.rates) Xionex.rates.init();
    if (Xionex.ui) Xionex.ui.init();
    if (Xionex.animations) Xionex.animations.init();
    if (Xionex.converter) Xionex.converter.init();
    initCapabilitiesVisuals();
    initPricingExamples();
    initHeroFilmGate();
  });
})(window);
