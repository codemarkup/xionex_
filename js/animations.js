/* ==========================================================================
   Xionex Motion & Scroll Engine
   Centralized motion helpers honoring prefers-reduced-motion AND
   the user's persistent "Pause animations" toggle (html.is-motion-paused).
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function prefersReducedMotion() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  /**
   * Thin scroll-progress hairline attached to the sticky navbar.
   */
  function initScrollProgress() {
    const track = document.querySelector("[data-scroll-progress]");
    const bar = document.querySelector("[data-scroll-progress-bar]");
    if (!track || !bar) return;

    let ticking = false;

    const update = () => {
      ticking = false;
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const scrollable =
        document.documentElement.scrollHeight - window.innerHeight;
      const ratio =
        scrollable > 0 ? Math.min(1, Math.max(0, scrollTop / scrollable)) : 0;

      bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
      track.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();
  }

  /**
   * Subtle border emphasis on the sticky header once scrolled past the top.
   */
  function initHeaderScrollState() {
    const header = document.querySelector("[data-header]");
    if (!header) return;

    let ticking = false;

    const update = () => {
      ticking = false;
      header.classList.toggle("is-scrolled", window.scrollY > 8);
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    update();
  }

  /**
   * Masked H1 line reveal on initial load (waits for document.fonts.ready).
   */
  function initHeroReveal() {
    const hero = document.querySelector("[data-hero]");
    if (!hero) return;

    if (prefersReducedMotion()) {
      hero.classList.add("is-revealed");
      return;
    }

    const trigger = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          hero.classList.add("is-revealed");
        });
      });
    };

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(trigger);
    } else {
      trigger();
    }
  }

  /**
   * Cycles the H1 champagne rotating word:
   * globally -> securely -> instantly -> transparently every 2.6s (600ms roll).
   * Pauses when tab is hidden, prefers-reduced-motion, or Pause animations.
   */
  function initWordRotator() {
    const box = document.querySelector("[data-hero-rotator]");
    if (!box) return;
    const words = Array.from(box.querySelectorAll("[data-rotator-word]"));
    if (words.length < 2) return;

    const INTERVAL_MS = 2600;
    const TRANSITION_MS = 620;
    let activeIdx = 0;
    let timerId = null;

    const showStaticFirst = () => {
      activeIdx = 0;
      words.forEach((w, i) => {
        w.classList.remove("is-entering", "is-exiting");
        w.classList.toggle("is-current", i === 0);
      });
    };

    const advance = () => {
      if (document.visibilityState === "hidden" || prefersReducedMotion()) {
        if (prefersReducedMotion()) showStaticFirst();
        return;
      }

      const prevIdx = activeIdx;
      const nextIdx = (activeIdx + 1) % words.length;
      const prevEl = words[prevIdx];
      const nextEl = words[nextIdx];

      // Position next word below (110%) with no transition, then roll up
      nextEl.classList.remove("is-current", "is-exiting", "is-entering");
      void nextEl.offsetHeight;

      prevEl.classList.remove("is-current", "is-entering");
      prevEl.classList.add("is-exiting");
      nextEl.classList.add("is-entering");

      activeIdx = nextIdx;

      window.setTimeout(() => {
        prevEl.classList.remove("is-exiting");
        nextEl.classList.remove("is-entering");
        nextEl.classList.add("is-current");
      }, TRANSITION_MS);
    };

    const start = () => {
      if (timerId) window.clearInterval(timerId);
      if (prefersReducedMotion()) {
        showStaticFirst();
        return;
      }
      timerId = window.setInterval(advance, INTERVAL_MS);
    };

    const stop = () => {
      if (timerId) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    });

    reducedMotionQuery.addEventListener("change", () => {
      if (prefersReducedMotion()) {
        stop();
        showStaticFirst();
      } else {
        start();
      }
    });

    const footerPauseBtn = document.querySelector("[data-pause-animations]");
    if (footerPauseBtn) {
      footerPauseBtn.addEventListener("click", () => {
        window.setTimeout(() => {
          if (prefersReducedMotion()) {
            stop();
            showStaticFirst();
          } else {
            start();
          }
        }, 0);
      });
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(start);
    } else {
      start();
    }
  }

  /**
   * Odometer-style digit roll for numeric converter output.
   */
  function renderOdometer(container, nextText) {
    if (!container) return;
    const text = String(nextText);

    if (prefersReducedMotion()) {
      container.textContent = text;
      container.dataset.odoValue = text;
      return;
    }

    const prevText = container.dataset.odoValue || "";
    const chars = Array.from(text);
    const existingNodes = Array.from(container.children);

    const sameStructure =
      existingNodes.length === chars.length &&
      chars.every((ch, i) => {
        const isDigit = ch >= "0" && ch <= "9";
        const nodeIsDigit = existingNodes[i].classList.contains("odometer__digit");
        if (isDigit !== nodeIsDigit) return false;
        if (!isDigit && existingNodes[i].textContent !== ch) return false;
        return true;
      });

    if (!sameStructure) {
      const frag = document.createDocumentFragment();
      chars.forEach((ch) => {
        if (ch >= "0" && ch <= "9") {
          const digitWrap = document.createElement("span");
          digitWrap.className = "odometer__digit";

          const strip = document.createElement("span");
          strip.className = "odometer__strip";
          for (let d = 0; d <= 9; d += 1) {
            const cell = document.createElement("span");
            cell.textContent = String(d);
            strip.appendChild(cell);
          }

          strip.style.transform = `translateY(-${(Number(ch) * 1.2).toFixed(2)}em)`;
          digitWrap.appendChild(strip);
          frag.appendChild(digitWrap);
        } else {
          const sep = document.createElement("span");
          sep.className = "odometer__sep";
          sep.textContent = ch;
          frag.appendChild(sep);
        }
      });

      container.innerHTML = "";
      container.appendChild(frag);
      container.setAttribute("aria-label", text);
      container.dataset.odoValue = text;

      if (prevText) {
        const strips = container.querySelectorAll(".odometer__strip");
        const digits = chars.filter((c) => c >= "0" && c <= "9");
        strips.forEach((strip, idx) => {
          const targetDigit = Number(digits[idx]);
          const offsetFrom = ((targetDigit + 9) % 10) * 1.2;
          strip.style.transition = "none";
          strip.style.transform = `translateY(-${offsetFrom.toFixed(2)}em)`;
          void strip.offsetHeight;
          strip.style.transition = "";
          strip.style.transform = `translateY(-${(targetDigit * 1.2).toFixed(2)}em)`;
        });
      }
      return;
    }

    chars.forEach((ch, i) => {
      if (ch >= "0" && ch <= "9") {
        const strip = existingNodes[i].querySelector(".odometer__strip");
        if (strip) {
          strip.style.transform = `translateY(-${(Number(ch) * 1.2).toFixed(2)}em)`;
        }
      }
    });

    container.setAttribute("aria-label", text);
    container.dataset.odoValue = text;
  }

  /**
   * Once-only scroll reveals (16px rise + fade) and masked section titles.
   */
  function initScrollReveals() {
    const targets = Array.from(
      document.querySelectorAll("[data-reveal], [data-reveal-title]")
    );
    if (!targets.length) return;

    if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-revealed"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.12 }
    );

    targets.forEach((el) => observer.observe(el));
  }

  /**
   * Numbers band count-up via requestAnimationFrame + ease-out, once only.
   */
  function initCountUps() {
    const els = Array.from(document.querySelectorAll("[data-countup]"));
    if (!els.length) return;

    const formatStat = (el, val) => {
      const prefix = el.getAttribute("data-prefix") || "";
      const suffix = el.getAttribute("data-suffix") || "";
      const decimals = Number(el.getAttribute("data-decimals") || 0);
      return `${prefix}${val.toFixed(decimals)}${suffix}`;
    };

    const runCountUp = (el) => {
      if (el.dataset.counted === "1") return;
      el.dataset.counted = "1";

      const target = Number(el.getAttribute("data-countup"));
      if (!Number.isFinite(target) || prefersReducedMotion()) {
        el.textContent = formatStat(el, target);
        return;
      }

      const duration = 700;
      const start = performance.now();

      const tick = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        // Cubic ease-out
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = formatStat(el, target * eased);

        if (progress < 1 && !prefersReducedMotion()) {
          window.requestAnimationFrame(tick);
        } else {
          el.textContent = formatStat(el, target);
        }
      };

      window.requestAnimationFrame(tick);
    };

    if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
      els.forEach(runCountUp);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            runCountUp(entry.target);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.35 }
    );

    els.forEach((el) => observer.observe(el));
  }

  /**
   * How-it-works vertical line that fills smoothly as the user scrolls.
   */
  function initTimelineFill() {
    const timeline = document.querySelector("[data-steps-timeline]");
    const fill = document.querySelector("[data-steps-fill]");
    if (!timeline || !fill) return;

    const stepItems = Array.from(timeline.querySelectorAll("[data-step-item]"));
    let ticking = false;

    const update = () => {
      ticking = false;
      const rect = timeline.getBoundingClientRect();
      const viewportMid = window.innerHeight * 0.65;
      const progress = Math.min(
        1,
        Math.max(0, (viewportMid - rect.top) / Math.max(1, rect.height))
      );

      fill.style.transform = `scaleY(${progress.toFixed(4)})`;

      stepItems.forEach((item, idx) => {
        const threshold = stepItems.length > 1 ? idx / (stepItems.length - 1) : 0;
        item.classList.toggle("is-active", progress >= threshold * 0.85);
      });
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    update();
  }

  /**
   * Very low-opacity cursor-following spotlight on Bento tiles only.
   */
  function initBentoSpotlight() {
    const tiles = Array.from(document.querySelectorAll("[data-spotlight]"));
    if (!tiles.length) return;

    tiles.forEach((tile) => {
      tile.addEventListener("pointermove", (event) => {
        if (prefersReducedMotion()) return;
        const rect = tile.getBoundingClientRect();
        tile.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
        tile.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
      });
    });
  }

  /**
   * Tiny 400ms text-scramble effect ONLY on the "Live" ticker badge.
   */
  function scrambleLiveBadge(el, finalText) {
    if (!el) return;
    const target = finalText || "Live";

    if (prefersReducedMotion()) {
      el.textContent = target;
      return;
    }

    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const duration = 400;
    const start = performance.now();

    const frame = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const lockedCount = Math.floor(progress * target.length);
      let out = "";

      for (let i = 0; i < target.length; i += 1) {
        if (i < lockedCount) {
          out += target[i];
        } else {
          out += chars[Math.floor(Math.random() * chars.length)];
        }
      }

      el.textContent = out;

      if (progress < 1 && !prefersReducedMotion()) {
        window.requestAnimationFrame(frame);
      } else {
        el.textContent = target;
      }
    };

    window.requestAnimationFrame(frame);
  }

  /**
   * Gracefully collapses a dismissible element (e.g., announcement bar).
   */
  function dismissElement(el, onComplete) {
    if (!el) return;

    if (prefersReducedMotion()) {
      el.hidden = true;
      if (typeof onComplete === "function") onComplete();
      return;
    }

    el.classList.add("is-dismissing");

    let finished = false;
    const finalize = () => {
      if (finished) return;
      finished = true;
      el.hidden = true;
      if (typeof onComplete === "function") onComplete();
    };

    el.addEventListener("transitionend", finalize, { once: true });
    window.setTimeout(finalize, 420);
  }

  function init() {
    initScrollProgress();
    initHeaderScrollState();
    initHeroReveal();
    initWordRotator();
    initScrollReveals();
    initCountUps();
    initTimelineFill();
    initBentoSpotlight();

    const liveLabel = document.querySelector("[data-ticker-status-label]");
    if (liveLabel && liveLabel.textContent.trim() === "Live") {
      scrambleLiveBadge(liveLabel, "Live");
    }
  }

  Xionex.animations = {
    init,
    prefersReducedMotion,
    dismissElement,
    renderOdometer,
    scrambleLiveBadge,
  };
})(window);
