/* ==========================================================================
   Xionex Support Orchestrator (/js/support.js — ES Module)
   - Coordinates Help Search, Topic Chips, Articles List, Contact Support,
     My Requests (with filters & Withdraw Undo), New Request Drawer (with
     progressive disclosure, draft autosave, discard guard, offline queue),
     and the shared focus-trapped Drawer
   - 700ms first-load skeleton shimmer (reduced-motion & Pause-animations safe)
   - Keyboard: "/" search, "N" new request, "?" shortcuts (disabled while typing)
   - URL prefill (?category=&ref=&q=&new=1), sessionStorage handoff, #article=ID
   ========================================================================== */

import { renderSearchCard } from "./support/search.js";
import { renderArticlesCard, renderArticleDrawerContent } from "./support/articles.js";
import { renderRequestsCard } from "./support/requests.js";
import { createConversationController } from "./support/conversation.js";
import { createAssistantController } from "./support/assistant.js";
import {
  createNewRequestController,
  flushQueuedTickets,
  mapCategoryParam,
} from "./support/new-request.js";

const SKELETON_MS = 700;
const STAGGER_MS = 55;
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

function isMotionOff() {
  return (
    reducedMotionQuery.matches ||
    document.documentElement.classList.contains("is-motion-paused")
  );
}

function isTypingContext(target) {
  if (!target) return false;
  const tag = (target.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function sanitiseRef(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 14);
}

document.addEventListener("DOMContentLoaded", () => {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const help = window.Xionex && window.Xionex.helpArticles;
  if (!store || !store.getSession()) return;

  const skeletonEl = document.querySelector("[data-sup-skeleton]");
  const gridEl = document.querySelector("[data-sup-grid]");
  const searchSlot = gridEl && gridEl.querySelector('[data-sup-slot="search"]');
  const articlesSlot = gridEl && gridEl.querySelector('[data-sup-slot="articles"]');
  const contactSlot = gridEl && gridEl.querySelector('[data-sup-slot="contact"]');
  const requestsSlot = gridEl && gridEl.querySelector('[data-sup-slot="requests"]');

  const drawerBackdrop = document.getElementById("support-drawer");
  const drawerEls = {
    titleEl: drawerBackdrop && drawerBackdrop.querySelector("[data-sup-drawer-title]"),
    bodyEl: drawerBackdrop && drawerBackdrop.querySelector("[data-sup-drawer-body]"),
    footerEl: drawerBackdrop && drawerBackdrop.querySelector("[data-sup-drawer-footer]"),
  };

  const discardModal = document.getElementById("discard-request-modal");

  if (!gridEl || !searchSlot) return;

  const prefs = store.getPreferences();
  const state = {
    topic: prefs.lastSupportTopic || "All",
    searchQuery: "",
  };

  let searchHandle = null;
  let articlesHandle = null;
  let requestsHandle = null;
  let newReqCtrl = null;
  let convCtrl = null;
  let asstCtrl = null;

  /* ------------------------------------------------------------------------
     Focus-Trapped Shared Right-Hand Drawer + Discard Guard
     ------------------------------------------------------------------------ */
  let drawerOpen = false;
  let activeDrawerMode = null; // "article" | "ticket" | "new-request" | "assistant"
  let returnMode = null; // "new-request" | "assistant" | null
  let lastFocused = null;
  let discardOpen = false;

  const getFocusable = (root) =>
    Array.from(
      root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.hidden && el.offsetParent !== null);

  const openDiscardModal = () => {
    if (!discardModal) {
      forceCloseDrawer();
      return;
    }
    discardOpen = true;
    if (ui && ui.modal) {
      ui.modal.open(discardModal);
    } else {
      discardModal.hidden = false;
      discardModal.classList.add("is-open");
    }
    requestAnimationFrame(() => {
      const keepBtn = discardModal.querySelector("[data-discard-keep]");
      if (keepBtn) keepBtn.focus();
    });
  };

  const closeDiscardModal = () => {
    discardOpen = false;
    if (ui && ui.modal) ui.modal.close();
    else if (discardModal) {
      discardModal.classList.remove("is-open");
      discardModal.hidden = true;
    }
  };

  if (discardModal) {
    const keepBtn = discardModal.querySelector("[data-discard-keep]");
    const saveBtn = discardModal.querySelector("[data-discard-save]");
    const discBtn = discardModal.querySelector("[data-discard-confirm]");

    if (keepBtn) {
      keepBtn.addEventListener("click", () => {
        closeDiscardModal();
      });
    }
    if (saveBtn) {
      saveBtn.addEventListener("click", () => {
        if (newReqCtrl) newReqCtrl.saveDraft();
        closeDiscardModal();
        forceCloseDrawer();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Draft saved",
            message: "Your request draft will be restored next time you open New request.",
            variant: "neutral",
            duration: 2800,
          });
        }
      });
    }
    if (discBtn) {
      discBtn.addEventListener("click", () => {
        if (newReqCtrl) newReqCtrl.discardDraft();
        closeDiscardModal();
        forceCloseDrawer();
      });
    }
  }

  const handleDrawerKeydown = (e) => {
    if (!drawerOpen || !drawerBackdrop) return;
    if (discardOpen) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        closeDiscardModal(); // Esc means Keep editing
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      requestCloseDrawer();
      return;
    }
    if (e.key === "Tab") {
      const items = getFocusable(drawerBackdrop);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const openDrawer = (openerEl) => {
    if (!drawerBackdrop) return;
    lastFocused = openerEl || document.activeElement;
    drawerOpen = true;
    drawerBackdrop.hidden = false;
    document.body.classList.add("is-scroll-locked");
    requestAnimationFrame(() => {
      drawerBackdrop.classList.add("is-open");
      if (drawerEls.titleEl) drawerEls.titleEl.focus();
    });
    document.addEventListener("keydown", handleDrawerKeydown, true);
  };

  const forceCloseDrawer = () => {
    if (!drawerOpen || !drawerBackdrop) return;
    drawerOpen = false;
    activeDrawerMode = null;
    returnMode = null;
    if (convCtrl) convCtrl.close();
    drawerBackdrop.classList.remove("is-open");
    document.body.classList.remove("is-scroll-locked");
    document.removeEventListener("keydown", handleDrawerKeydown, true);
    if (window.location.hash.startsWith("#article=")) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    const finish = () => {
      if (!drawerOpen) drawerBackdrop.hidden = true;
      if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
    };
    if (isMotionOff()) finish();
    else window.setTimeout(finish, 250);
  };

  const requestCloseDrawer = () => {
    if (activeDrawerMode === "article" && returnMode === "new-request" && newReqCtrl) {
      returnMode = null;
      activeDrawerMode = "new-request";
      newReqCtrl.resume();
      if (drawerEls.titleEl) drawerEls.titleEl.focus();
      return;
    }
    if (activeDrawerMode === "article" && returnMode === "assistant" && asstCtrl) {
      returnMode = null;
      activeDrawerMode = "assistant";
      asstCtrl.resume();
      if (drawerEls.titleEl) drawerEls.titleEl.focus();
      return;
    }
    if (activeDrawerMode === "new-request" && newReqCtrl && newReqCtrl.isDirty()) {
      openDiscardModal();
      return;
    }
    forceCloseDrawer();
  };

  if (drawerBackdrop) {
    drawerBackdrop.addEventListener("click", (e) => {
      if (e.target === drawerBackdrop) requestCloseDrawer();
    });
    drawerBackdrop.querySelectorAll("[data-sup-drawer-close]").forEach((btn) => {
      btn.addEventListener("click", requestCloseDrawer);
    });
  }

  /* ------------------------------------------------------------------------
     Drawer Views: Article / Conversation / New Request / Assistant
     ------------------------------------------------------------------------ */
  const openArticleById = (articleId, openerEl, backTarget = null) => {
    const article = help ? help.getById(articleId) : null;
    if (!article) return;
    activeDrawerMode = "article";
    returnMode = backTarget;
    if (!backTarget && window.location.hash !== `#article=${article.id}`) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#article=${encodeURIComponent(article.id)}`
      );
    }
    renderArticleDrawerContent(article, drawerEls, {
      onClose: requestCloseDrawer,
      onOpenArticle: (nextId) => openArticleById(nextId, lastFocused, returnMode),
      onContactFromArticle: (prefill) => openNewRequestDrawer(prefill, lastFocused),
    });
    if (backTarget && drawerEls.footerEl) {
      const backBtn = drawerEls.footerEl.querySelector("[data-drawer-back]");
      if (backBtn) backBtn.textContent = backTarget === "assistant" ? "Back to assistant" : "Back to request";
    }
    if (!drawerOpen) openDrawer(openerEl);
    else if (drawerEls.titleEl) drawerEls.titleEl.focus();
  };

  convCtrl = createConversationController(drawerEls, {
    onClose: forceCloseDrawer,
    isVisible: () => drawerOpen && activeDrawerMode === "ticket",
  });

  const openTicketById = (ticketId, openerEl) => {
    activeDrawerMode = "ticket";
    returnMode = null;
    convCtrl.open(ticketId);
    if (!drawerOpen) openDrawer(openerEl);
    else if (drawerEls.titleEl) drawerEls.titleEl.focus();
  };

  newReqCtrl = createNewRequestController(drawerEls, {
    onRequestClose: requestCloseDrawer,
    onCloseForce: forceCloseDrawer,
    onPreviewArticle: (artId) => openArticleById(artId, lastFocused, "new-request"),
    onViewTicket: (tktId) => openTicketById(tktId, lastFocused),
    onTicketCreated: (ticket) => {
      if (requestsHandle && ticket) requestsHandle.highlightNew(ticket.id);
    },
  });

  const openNewRequestDrawer = (prefill = {}, openerEl) => {
    activeDrawerMode = "new-request";
    returnMode = null;
    newReqCtrl.open(prefill);
    if (!drawerOpen) openDrawer(openerEl);
    else if (drawerEls.titleEl) drawerEls.titleEl.focus();
  };

  asstCtrl = createAssistantController(drawerEls, {
    onClose: forceCloseDrawer,
    onOpenArticle: (artId) => openArticleById(artId, lastFocused, "assistant"),
    onTalkToPerson: (prefill) => openNewRequestDrawer(prefill, lastFocused),
  });

  const openAssistantDrawer = (openerEl) => {
    activeDrawerMode = "assistant";
    returnMode = null;
    asstCtrl.open();
    if (!drawerOpen) openDrawer(openerEl);
    else if (drawerEls.titleEl) drawerEls.titleEl.focus();
  };

  /* ------------------------------------------------------------------------
     Contact Support Card
     ------------------------------------------------------------------------ */
  const renderContactCard = () => {
    if (!contactSlot) return;
    contactSlot.innerHTML = `
      <section class="sup-card" aria-labelledby="sup-contact-heading" data-heuristic="H10">
        <div class="widget-panel__head">
          <h2 id="sup-contact-heading" class="eyebrow">Contact support</h2>
        </div>
        <p class="text-muted" style="font-size:var(--type-body-s);">
          Typically replies within 2 hours (demo)
        </p>
        <div class="sup-contact-actions">
          <button type="button" class="btn btn--primary" data-sup-new-req data-heuristic="H7">
            New request
          </button>
          <button type="button" class="btn btn--secondary" data-sup-assistant data-heuristic="H10">
            Ask the assistant
          </button>
        </div>
        <div class="sup-contact-footer">
          <button type="button" class="btn-link" style="padding-left:0;" data-sup-suspicious data-heuristic="H9">
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3 2 20h20L12 3Z"></path>
              <path d="M12 9v4"></path>
              <path d="M12 17h.01"></path>
            </svg>
            <span>Report suspicious activity</span>
          </button>
        </div>
      </section>
    `;

    const newBtn = contactSlot.querySelector("[data-sup-new-req]");
    const asstBtn = contactSlot.querySelector("[data-sup-assistant]");
    const suspBtn = contactSlot.querySelector("[data-sup-suspicious]");

    if (newBtn) newBtn.addEventListener("click", () => openNewRequestDrawer({}, newBtn));
    if (asstBtn) asstBtn.addEventListener("click", () => openAssistantDrawer(asstBtn));
    if (suspBtn) {
      suspBtn.addEventListener("click", () => {
        openNewRequestDrawer(
          {
            category: "Something looks suspicious",
            subject: "Suspicious activity report",
            urgent: true,
          },
          suspBtn
        );
      });
    }
  };

  /* ------------------------------------------------------------------------
     Keyboard Shortcuts ("/" search, "N" new request) & Offline Reconnect
     ------------------------------------------------------------------------ */
  document.addEventListener("keydown", (e) => {
    if (isTypingContext(e.target) || drawerOpen) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "/") {
      e.preventDefault();
      if (searchHandle) searchHandle.focusInput();
    } else if (e.key.toLowerCase() === "n" && !e.shiftKey) {
      e.preventDefault();
      openNewRequestDrawer({});
    }
  });

  document.addEventListener("xionex:open-new-request", () => {
    openNewRequestDrawer({});
  });

  document.addEventListener("xionex:open-assistant", () => {
    openAssistantDrawer();
  });

  // Footer links: Terms, Privacy, Replay tour
  document.querySelectorAll("[data-sup-legal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.getAttribute("data-sup-legal");
      if (ui && ui.toast) {
        ui.toast.show({
          title: kind === "privacy" ? "Privacy (Demo)" : "Terms (Demo)",
          message: "All data stays locally in your browser's localStorage. No real money moves.",
          variant: "neutral",
          duration: 3400,
        });
      }
    });
  });

  const replayLink = document.querySelector("[data-sup-replay-tour]");
  if (replayLink) {
    replayLink.addEventListener("click", () => {
      store.updatePreferences({ tourSeen: false });
    });
  }

  window.addEventListener("online", () => {
    const count = flushQueuedTickets();
    if (count > 0 && requestsHandle) requestsHandle.refresh();
  });

  /* ------------------------------------------------------------------------
     Skeleton Reveal + URL/Hash/Session Prefill
     ------------------------------------------------------------------------ */
  const applyInitialDeepLinks = () => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const cat = params.get("category") || params.get("topic");
    const ref = params.get("ref");
    const openNew = params.get("new") === "1";
    const openAsst = params.get("assistant") === "1";

    if (q && searchHandle) {
      searchHandle.setQuery(q);
    }

    if (openAsst) {
      openAssistantDrawer();
      return;
    }

    let sessionPrefill = null;
    try {
      const raw = sessionStorage.getItem("xionex:support_prefill");
      if (raw) {
        sessionStorage.removeItem("xionex:support_prefill");
        sessionPrefill = JSON.parse(raw);
      }
    } catch {
      // Ignore
    }

    if (sessionPrefill || cat || ref || openNew) {
      openNewRequestDrawer({
        category: mapCategoryParam(cat || (sessionPrefill && sessionPrefill.category)),
        subject: (sessionPrefill && sessionPrefill.topic) || (ref ? `Help with ${sanitiseRef(ref)}` : ""),
        message: (sessionPrefill && sessionPrefill.message) || "",
        ref: sanitiseRef(ref || (sessionPrefill && sessionPrefill.ref) || ""),
        skipDraft: true,
      });
      return;
    }

    if (window.location.hash.startsWith("#article=")) {
      const id = decodeURIComponent(window.location.hash.slice("#article=".length));
      openArticleById(id);
    }
  };

  const reveal = () => {
    if (skeletonEl) {
      skeletonEl.hidden = true;
      skeletonEl.setAttribute("aria-busy", "false");
    }
    gridEl.hidden = false;

    searchHandle = renderSearchCard(searchSlot, state, {
      onTopicChange: () => {
        if (articlesHandle) articlesHandle.refresh();
      },
      onOpenArticle: (id) => openArticleById(id),
      onContactWithQuery: (q) => openNewRequestDrawer({ subject: q }),
    });

    if (articlesSlot) {
      articlesHandle = renderArticlesCard(articlesSlot, state, {
        onOpenArticle: (id, btn) => openArticleById(id, btn),
      });
    }

    renderContactCard();

    if (requestsSlot) {
      requestsHandle = renderRequestsCard(requestsSlot, {
        onOpenTicket: (id, btn) => openTicketById(id, btn),
      });
    }

    const slots = Array.from(gridEl.querySelectorAll(".sup-slot"));
    if (isMotionOff()) {
      slots.forEach((s) => s.classList.add("is-revealed"));
    } else {
      slots.forEach((s, idx) => {
        window.setTimeout(() => s.classList.add("is-revealed"), idx * STAGGER_MS);
      });
    }

    flushQueuedTickets();
    applyInitialDeepLinks();
  };

  if (isMotionOff()) reveal();
  else window.setTimeout(reveal, SKELETON_MS);
});
