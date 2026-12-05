/* ==========================================================================
   Xionex Support — My Requests Card (/js/support/requests.js)
   - Status filter chips: All, Open, Waiting for you, Resolved
   - Lists SP-0000NN tickets (Plex Mono ref, subject, status chip, last update,
     unread emerald dot with screen-reader "New reply")
   - Row menu ("Withdraw request") with 6-second Undo toast (no confirm dialog)
   - Filtered empty state with "Clear filter" action
   - Entrance animation (.is-new) for newly created tickets
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ticketChipHtml(status) {
  if (status === "Resolved") {
    return `<span class="chip chip--sm chip--completed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span>Resolved</span></span>`;
  }
  if (status === "Waiting for you") {
    return `<span class="chip chip--sm chip--pending"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Waiting for you</span></span>`;
  }
  return `<span class="chip chip--sm"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>${escapeHtml(status)}</span></span>`;
}

const FILTERS = ["All", "Open", "Waiting for you", "Resolved"];

export function renderRequestsCard(container, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  let activeFilter = "All";
  let openMenuId = null;
  let newestTicketId = null;
  let unsub = null;

  const closeMenusOnDocClick = (e) => {
    if (openMenuId && !e.target.closest("[data-req-menu-wrap]")) {
      openMenuId = null;
      render();
    }
  };
  document.addEventListener("click", closeMenusOnDocClick);

  const render = () => {
    const allTickets = store ? store.getTickets() : [];
    const filtered =
      activeFilter === "All"
        ? allTickets
        : allTickets.filter((t) =>
            activeFilter === "Open"
              ? t.status === "Open" || t.status === "In review"
              : t.status === activeFilter
          );

    container.innerHTML = `
      <section class="sup-card" aria-labelledby="sup-requests-heading" data-heuristic="H4">
        <div class="widget-panel__head">
          <h2 id="sup-requests-heading" class="eyebrow">My requests</h2>
          <span class="text-muted num" style="font-size:0.75rem;">${filtered.length}</span>
        </div>

        ${
          allTickets.length
            ? `
              <div class="sup-req-filters" role="group" aria-label="Filter requests by status">
                ${FILTERS.map(
                  (f) => `
                    <button
                      type="button"
                      class="sup-topic-chip"
                      style="min-height:30px; padding:0 10px;"
                      aria-pressed="${activeFilter === f}"
                      data-req-filter="${escapeHtml(f)}"
                    >${escapeHtml(f)}</button>
                  `
                ).join("")}
              </div>
            `
            : ""
        }

        ${
          filtered.length
            ? `
              <div class="sup-ticket-list" role="list">
                ${filtered
                  .map(
                    (t) => `
                      <div class="sup-ticket-item${t.id === newestTicketId ? " is-new" : ""}" role="listitem">
                        <button
                          type="button"
                          class="sup-ticket-row"
                          data-ticket-id="${escapeHtml(t.id)}"
                        >
                          <span class="sup-ticket-row__left">
                            <span class="sup-ticket-row__subject">
                              ${
                                t.unread
                                  ? `<span class="sup-unread-dot" aria-hidden="true" data-heuristic="H1"></span><span class="sr-only">New reply</span>`
                                  : ""
                              }
                              <span>${escapeHtml(t.subject)}</span>
                            </span>
                            <span class="sup-ticket-row__meta">
                              <span class="code">${escapeHtml(t.reference)}</span>
                              &middot;
                              <span class="num">${escapeHtml(store ? store.formatDate(t.updatedAt) : t.updatedAt)}</span>
                            </span>
                          </span>
                          ${ticketChipHtml(t.status)}
                        </button>

                        <div class="sup-row-menu-wrap" data-req-menu-wrap>
                          <button
                            type="button"
                            class="kebab-btn"
                            aria-label="Actions for ${escapeHtml(t.reference)}"
                            aria-haspopup="menu"
                            aria-expanded="${openMenuId === t.id}"
                            data-req-kebab="${escapeHtml(t.id)}"
                            data-heuristic="H3"
                          >
                            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.5" fill="currentColor"></circle>
                              <circle cx="12" cy="12" r="1.5" fill="currentColor"></circle>
                              <circle cx="12" cy="19" r="1.5" fill="currentColor"></circle>
                            </svg>
                          </button>
                          <div class="sup-row-menu" role="menu" ${openMenuId === t.id ? "" : "hidden"}>
                            <button type="button" class="sup-row-menu__btn" role="menuitem" data-req-withdraw="${escapeHtml(t.id)}" data-heuristic="H3">
                              Withdraw request
                            </button>
                          </div>
                        </div>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            `
            : allTickets.length
            ? `
              <div style="display:flex; flex-direction:column; align-items:flex-start; gap:6px; padding:8px 0;" data-heuristic="H9">
                <p class="text-muted" style="font-size:var(--type-caption);">No ${escapeHtml(activeFilter.toLowerCase())} requests.</p>
                <button type="button" class="btn-link" style="padding-left:0;" data-req-clear-filter>Clear filter</button>
              </div>
            `
            : `<p class="text-muted" style="font-size:var(--type-caption);" data-heuristic="H10">No requests yet. Search above first, or start a new request.</p>`
        }
      </section>
    `;

    container.querySelectorAll("[data-req-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeFilter = btn.getAttribute("data-req-filter");
        openMenuId = null;
        render();
      });
    });

    const clearBtn = container.querySelector("[data-req-clear-filter]");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        activeFilter = "All";
        render();
      });
    }

    container.querySelectorAll("[data-ticket-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-ticket-id");
        if (callbacks.onOpenTicket) callbacks.onOpenTicket(id, btn);
      });
    });

    container.querySelectorAll("[data-req-kebab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const id = btn.getAttribute("data-req-kebab");
        openMenuId = openMenuId === id ? null : id;
        render();
      });
    });

    container.querySelectorAll("[data-req-withdraw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-req-withdraw");
        openMenuId = null;
        const removed = store ? store.withdrawTicket(id) : null;
        if (removed && ui && ui.toast) {
          ui.toast.show({
            title: `Request ${removed.reference} withdrawn`,
            message: "You can undo this for 6 seconds.",
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              if (store) store.restoreTicket(removed);
            },
          });
        }
      });
    });
  };

  render();
  if (store) unsub = store.subscribe(() => render());

  return {
    highlightNew(ticketId) {
      newestTicketId = ticketId;
      activeFilter = "All";
      render();
      window.setTimeout(() => {
        if (newestTicketId === ticketId) newestTicketId = null;
      }, 1500);
    },
    refresh: render,
    destroy() {
      document.removeEventListener("click", closeMenusOnDocClick);
      if (unsub) unsub();
    },
  };
}

export function renderTicketDrawerContent(ticket, drawerEls, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const { titleEl, bodyEl, footerEl } = drawerEls;
  if (!ticket || !bodyEl) return;

  if (store && ticket.unread) store.markRead(ticket.id);
  if (titleEl) titleEl.textContent = ticket.subject;

  const msgs = Array.isArray(ticket.messages) ? ticket.messages : [];

  bodyEl.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:14px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span class="code" style="color:var(--color-text);">${escapeHtml(ticket.reference)}</span>
        ${ticketChipHtml(ticket.status)}
      </div>

      <div style="display:flex; flex-wrap:wrap; gap:8px; font-size:0.75rem; color:var(--color-text-muted);">
        <span>Category: <strong style="color:var(--color-text);">${escapeHtml(ticket.category)}</strong></span>
        ${
          ticket.relatedReference
            ? `<span>&middot; Related: <span class="code" style="color:var(--color-text);">${escapeHtml(ticket.relatedReference)}</span></span>`
            : ""
        }
      </div>

      <div class="sup-thread">
        ${msgs
          .map(
            (m) => `
              <div class="sup-msg${m.from === "support" ? " sup-msg--support" : ""}">
                <span class="sup-msg__meta">
                  ${m.from === "support" ? "Xionex Support (Demo)" : "You"} &middot;
                  <span class="num">${escapeHtml(store ? store.formatDate(m.at) : m.at)}</span>
                </span>
                <span>${escapeHtml(m.text)}</span>
              </div>
            `
          )
          .join("")}
      </div>

      <p class="text-muted" style="font-size:0.75rem;">
        Read-only preview — full reply composer and status controls arrive in the next step.
      </p>
    </div>
  `;

  if (footerEl) {
    footerEl.innerHTML = `
      <button type="button" class="btn btn--secondary" data-drawer-done data-heuristic="H3">Close</button>
    `;
    const doneBtn = footerEl.querySelector("[data-drawer-done]");
    if (doneBtn && callbacks.onClose) doneBtn.addEventListener("click", () => callbacks.onClose());
  }
}
