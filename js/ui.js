/* ==========================================================================
   Xionex UI Helpers
   Accessible Toast, Modal, Tooltip, and Accordion primitives.
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  function getFocusable(container) {
    return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
      (el) => !el.hasAttribute("hidden") && el.offsetParent !== null
    );
  }

  function trapFocus(container, event) {
    if (event.key !== "Tab") return;
    const focusable = getFocusable(container);
    if (!focusable.length) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ------------------------------------------------------------------------
     1. Toast System
     ------------------------------------------------------------------------ */
  const TOAST_ICONS = {
    neutral:
      '<circle cx="12" cy="12" r="9"></circle><path d="M12 8h.01"></path><path d="M12 12v4"></path>',
    accent:
      '<circle cx="12" cy="12" r="9"></circle><path d="m9 12 2 2 4-4"></path>',
    warning:
      '<path d="M12 3 2 20h20L12 3Z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path>',
    error:
      '<circle cx="12" cy="12" r="9"></circle><path d="m15 9-6 6"></path><path d="m9 9 6 6"></path>',
  };

  function showToast(options) {
    const region = document.getElementById("toast-region");
    if (!region) return null;

    const {
      title = "Notice",
      message = "",
      variant = "neutral",
      duration = 4500,
      actionLabel = "",
      onAction = null,
    } = options || {};

    const toast = document.createElement("div");
    toast.className = `toast${variant !== "neutral" ? ` toast--${variant}` : ""}`;
    toast.setAttribute("role", variant === "error" ? "alert" : "status");

    const iconMarkup = TOAST_ICONS[variant] || TOAST_ICONS.neutral;
    toast.innerHTML = `
      <svg class="icon toast__icon" viewBox="0 0 24 24" aria-hidden="true">${iconMarkup}</svg>
      <div class="toast__body">
        <p class="toast__title"></p>
        ${message ? '<p class="toast__message"></p>' : ""}
        ${actionLabel ? '<div class="toast__actions"><button type="button" class="toast__action-btn" data-toast-action></button></div>' : ""}
      </div>
      <button type="button" class="btn btn--ghost btn--icon toast__close" aria-label="Dismiss notification">
        <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 6 6 18"></path>
          <path d="m6 6 12 12"></path>
        </svg>
      </button>
    `;

    toast.querySelector(".toast__title").textContent = title;
    if (message) {
      toast.querySelector(".toast__message").textContent = message;
    }

    let timerId = null;
    const dismiss = () => {
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      toast.classList.remove("is-visible");
      window.setTimeout(() => toast.remove(), 220);
    };

    if (actionLabel && typeof onAction === "function") {
      const actionBtn = toast.querySelector("[data-toast-action]");
      if (actionBtn) {
        actionBtn.textContent = actionLabel;
        actionBtn.addEventListener("click", () => {
          onAction();
          dismiss();
        });
      }
    }

    toast.querySelector(".toast__close").addEventListener("click", dismiss);
    region.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("is-visible");
    });

    if (duration > 0) {
      timerId = window.setTimeout(dismiss, duration);
    }

    return { element: toast, dismiss };
  }

  /* ------------------------------------------------------------------------
     2. Modal System
     ------------------------------------------------------------------------ */
  let activeModal = null;
  let lastFocusedBeforeModal = null;

  function handleModalKeydown(event) {
    if (!activeModal) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeModal();
      return;
    }
    trapFocus(activeModal, event);
  }

  function openModal(target) {
    const backdrop =
      typeof target === "string" ? document.querySelector(target) : target;
    if (!backdrop) return;

    if (activeModal) closeModal();

    lastFocusedBeforeModal = document.activeElement;
    activeModal = backdrop;
    backdrop.hidden = false;
    document.body.classList.add("is-scroll-locked");

    requestAnimationFrame(() => {
      backdrop.classList.add("is-open");
      const dialog = backdrop.querySelector(".modal") || backdrop;
      const focusable = getFocusable(dialog);
      if (focusable.length) {
        focusable[0].focus();
      }
    });

    document.addEventListener("keydown", handleModalKeydown);
  }

  function closeModal() {
    if (!activeModal) return;
    const closing = activeModal;
    activeModal = null;

    closing.classList.remove("is-open");
    document.body.classList.remove("is-scroll-locked");
    document.removeEventListener("keydown", handleModalKeydown);

    window.setTimeout(() => {
      closing.hidden = true;
    }, 220);

    if (lastFocusedBeforeModal && typeof lastFocusedBeforeModal.focus === "function") {
      lastFocusedBeforeModal.focus();
    }
    lastFocusedBeforeModal = null;
  }

  function initModals() {
    document.addEventListener("click", (event) => {
      const opener = event.target.closest("[data-modal-open]");
      if (opener) {
        event.preventDefault();
        openModal(opener.getAttribute("data-modal-open"));
        return;
      }

      const closer = event.target.closest("[data-modal-close]");
      if (closer) {
        event.preventDefault();
        closeModal();
        return;
      }

      if (activeModal && event.target === activeModal) {
        closeModal();
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Tooltip System
     ------------------------------------------------------------------------ */
  let tooltipEl = null;

  function ensureTooltipEl() {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "tooltip";
      tooltipEl.id = "xionex-tooltip";
      tooltipEl.setAttribute("role", "tooltip");
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }

  function positionTooltip(trigger, tip) {
    const rect = trigger.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const gap = 8;

    let top = rect.top - tipRect.height - gap;
    if (top < 8) {
      top = rect.bottom + gap;
    }

    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    const maxLeft = window.innerWidth - tipRect.width - 8;
    left = Math.max(8, Math.min(left, maxLeft));

    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
  }

  function initTooltips() {
    let activeTrigger = null;

    const show = (trigger) => {
      const text = trigger.getAttribute("data-tooltip");
      if (!text) return;

      const tip = ensureTooltipEl();
      tip.textContent = text;
      activeTrigger = trigger;
      trigger.setAttribute("aria-describedby", tip.id);

      positionTooltip(trigger, tip);
      tip.classList.add("is-visible");
    };

    const hide = () => {
      if (activeTrigger) {
        activeTrigger.removeAttribute("aria-describedby");
        activeTrigger = null;
      }
      if (tooltipEl) {
        tooltipEl.classList.remove("is-visible");
      }
    };

    document.addEventListener("mouseenter", (event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest("[data-tooltip]");
      if (trigger) show(trigger);
    }, true);

    document.addEventListener("mouseleave", (event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest("[data-tooltip]");
      if (trigger && trigger === activeTrigger) hide();
    }, true);

    document.addEventListener("focusin", (event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest("[data-tooltip]");
      if (trigger) show(trigger);
    });

    document.addEventListener("focusout", (event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest("[data-tooltip]");
      if (trigger && trigger === activeTrigger) hide();
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && activeTrigger) hide();
    });
  }

  /* ------------------------------------------------------------------------
     4. Accordion System
     ------------------------------------------------------------------------ */
  function initAccordions() {
    document.querySelectorAll("[data-accordion]").forEach((accordion) => {
      const singleMode = accordion.getAttribute("data-accordion") === "single";
      const triggers = Array.from(accordion.querySelectorAll(".accordion__trigger"));

      triggers.forEach((trigger, index) => {
        const panelId = trigger.getAttribute("aria-controls");
        const panel = panelId ? document.getElementById(panelId) : null;
        if (!panel) return;

        trigger.addEventListener("click", () => {
          const isOpen = trigger.getAttribute("aria-expanded") === "true";

          if (singleMode && !isOpen) {
            triggers.forEach((other) => {
              if (other === trigger) return;
              other.setAttribute("aria-expanded", "false");
              const otherPanel = document.getElementById(other.getAttribute("aria-controls"));
              if (otherPanel) otherPanel.classList.remove("is-open");
            });
          }

          trigger.setAttribute("aria-expanded", String(!isOpen));
          panel.classList.toggle("is-open", !isOpen);
        });

        trigger.addEventListener("keydown", (event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            triggers[(index + 1) % triggers.length].focus();
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            triggers[(index - 1 + triggers.length) % triggers.length].focus();
          } else if (event.key === "Home") {
            event.preventDefault();
            triggers[0].focus();
          } else if (event.key === "End") {
            event.preventDefault();
            triggers[triggers.length - 1].focus();
          }
        });
      });
    });
  }

  /* ------------------------------------------------------------------------
     5. Shared Evaluator Mode (Ctrl+Shift+H across landing, login, signup,
        dashboard, send, exchange, support, and profile)
     ------------------------------------------------------------------------ */
  const HEURISTIC_NAMES = {
    H1: "Visibility of system status",
    H2: "Match between system & real world",
    H3: "User control and freedom",
    H4: "Consistency and standards",
    H5: "Error prevention",
    H6: "Recognition rather than recall",
    H7: "Flexibility and efficiency of use",
    H8: "Aesthetic and minimalist design",
    H9: "Error diagnosis and recovery",
    H10: "Help and documentation",
  };

  let evalInitialized = false;
  let evalActive = false;
  let evalLayer = null;
  let evalPairs = [];
  let evalHighlighted = null;
  let evalRaf = false;

  function clearEvalHighlight() {
    if (evalHighlighted) {
      evalHighlighted.classList.remove("eval-highlight");
      evalHighlighted = null;
    }
  }

  function positionEvalBadges() {
    evalRaf = false;
    if (!evalActive) return;
    evalPairs.forEach(({ el, badge }) => {
      const r = el.getBoundingClientRect();
      const visible =
        r.width > 0 &&
        r.height > 0 &&
        r.bottom > 0 &&
        r.top < window.innerHeight &&
        r.right > 0 &&
        r.left < window.innerWidth;
      badge.hidden = !visible;
      if (!visible) return;
      badge.style.top = `${Math.max(4, Math.min(window.innerHeight - 22, Math.round(r.top - 8)))}px`;
      badge.style.left = `${Math.max(4, Math.min(window.innerWidth - 360, Math.round(r.left)))}px`;
    });
  }

  function scheduleEvalPosition() {
    if (!evalActive || evalRaf) return;
    evalRaf = true;
    window.requestAnimationFrame(positionEvalBadges);
  }

  function closeEvaluator() {
    if (!evalActive) return;
    evalActive = false;
    clearEvalHighlight();
    if (evalLayer) {
      evalLayer.remove();
      evalLayer = null;
    }
    evalPairs = [];
    window.removeEventListener("scroll", scheduleEvalPosition, true);
    window.removeEventListener("resize", scheduleEvalPosition);
  }

  function openEvaluator() {
    if (evalActive) return;
    evalActive = true;

    const targets = Array.from(document.querySelectorAll("[data-heuristic]"));
    const buckets = {};
    Object.keys(HEURISTIC_NAMES).forEach((k) => {
      buckets[k] = [];
    });

    evalLayer = document.createElement("div");
    evalLayer.className = "eval-layer";
    evalLayer.id = "xionex-evaluator-layer";
    evalLayer.setAttribute("role", "region");
    evalLayer.setAttribute("aria-label", "Nielsen Heuristics Evaluator Mode");
    evalPairs = [];

    targets.forEach((el) => {
      const code = el.getAttribute("data-heuristic");
      if (!HEURISTIC_NAMES[code]) return;
      buckets[code].push(el);

      const badge = document.createElement("button");
      badge.type = "button";
      badge.className = "eval-badge";
      badge.textContent = code;
      badge.title = `${code}: ${HEURISTIC_NAMES[code]}`;
      badge.addEventListener("mouseenter", () => {
        clearEvalHighlight();
        evalHighlighted = el;
        el.classList.add("eval-highlight");
      });
      badge.addEventListener("mouseleave", clearEvalHighlight);
      badge.addEventListener("click", () => {
        clearEvalHighlight();
        evalHighlighted = el;
        el.classList.add("eval-highlight");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      });

      evalLayer.appendChild(badge);
      evalPairs.push({ el, badge });
    });

    const legend = document.createElement("aside");
    legend.className = "eval-legend";
    legend.setAttribute("aria-label", "Heuristics legend");
    legend.innerHTML = `
      <div class="eval-legend__header">
        <span>Evaluator Mode · H1–H10</span>
        <button type="button" class="btn btn--ghost btn--icon" aria-label="Close Evaluator Mode" data-eval-close>
          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
      <div class="eval-legend__body">
        ${Object.entries(HEURISTIC_NAMES)
          .map(
            ([code, name]) => `
              <button type="button" class="eval-legend__item" data-eval-jump="${code}">
                <span class="eval-legend__top">
                  <span>${code}</span>
                  <span class="eval-legend__count">${buckets[code].length} tagged</span>
                </span>
                <span class="eval-legend__name">${name}</span>
              </button>
            `
          )
          .join("")}
      </div>
      <div class="eval-legend__footer">Click a heuristic to jump · Press Esc or Ctrl+Shift+H to exit</div>
    `;

    legend.querySelector("[data-eval-close]").addEventListener("click", closeEvaluator);
    const jumpCursor = {};
    legend.querySelectorAll("[data-eval-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = btn.getAttribute("data-eval-jump");
        const list = buckets[code] || [];
        if (!list.length) return;
        const idx = (jumpCursor[code] || 0) % list.length;
        jumpCursor[code] = idx + 1;
        const el = list[idx];
        clearEvalHighlight();
        evalHighlighted = el;
        el.classList.add("eval-highlight");
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        scheduleEvalPosition();
      });
    });

    evalLayer.appendChild(legend);
    document.body.appendChild(evalLayer);
    window.addEventListener("scroll", scheduleEvalPosition, true);
    window.addEventListener("resize", scheduleEvalPosition);
    positionEvalBadges();
  }

  function toggleEvaluator() {
    if (evalActive) closeEvaluator();
    else openEvaluator();
  }

  function initEvaluator() {
    if (evalInitialized) return;
    evalInitialized = true;
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && evalActive) {
        event.preventDefault();
        closeEvaluator();
        return;
      }
      if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey) {
        if (event.key === "H" || event.key === "h") {
          event.preventDefault();
          toggleEvaluator();
        }
      }
    });
  }

  const PRESS_SELECTOR =
    ".btn, .btn-quiet, .btn-link, .chip, .topbar-icon-btn, .bell-btn, .kebab-btn, .xid-chip__copy, .ex-swap-btn, .recv-expiry-btn, .segmented__btn, .sup-topic-chip";

  let pressInitialized = false;
  function initKeyboardButtonPress() {
    if (pressInitialized) return;
    pressInitialized = true;
    const activePressed = new Set();

    const clearAll = () => {
      activePressed.forEach((el) => el.classList.remove("is-pressed"));
      activePressed.clear();
    };

    document.addEventListener("keydown", (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      const el = event.target && event.target.closest ? event.target.closest(PRESS_SELECTOR) : null;
      if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
      if (el.getAttribute("role") === "switch") return;
      el.classList.add("is-pressed");
      activePressed.add(el);
    });

    document.addEventListener("keyup", clearAll);
    window.addEventListener("blur", clearAll);
  }

  let uiInitialized = false;
  function init() {
    if (uiInitialized) return;
    uiInitialized = true;
    initModals();
    initTooltips();
    initAccordions();
    initEvaluator();
    initKeyboardButtonPress();
  }

  document.addEventListener("DOMContentLoaded", initKeyboardButtonPress);

  Xionex.ui = {
    init,
    trapFocus,
    getFocusable,
    toast: { show: showToast },
    modal: { open: openModal, close: closeModal },
    evaluator: { open: openEvaluator, close: closeEvaluator, toggle: toggleEvaluator, isActive: () => evalActive },
  };
})(window);
