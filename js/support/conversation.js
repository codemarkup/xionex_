/* ==========================================================================
   Xionex Support — Conversation Drawer (/js/support/conversation.js)
   - Header: subject, reference (Plex Mono), status chip (icon + text),
     "Demo replies" badge, clickable related transaction detail link
   - Day-grouped message thread (your messages right, support left,
     "4 Dec 2026, 3:30 pm" timestamps) + live "Support is typing…" indicator
   - Reply box: Ctrl+Enter sends, Enter adds a line, whitespace-only blocked
     with visible reason, attachments reuse PNG/JPG/PDF <=5MB <=3 rules
   - Actions: "Mark as resolved" ("Was this answered?" 1-5 stars + comment),
     "Reopen" on resolved tickets, "Withdraw request" with 6s Undo toast
   ========================================================================== */

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 3;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "application/pdf"]);

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmt(val, code) {
  if (window.Xionex && window.Xionex.currencies) {
    return window.Xionex.currencies.format(val, code);
  }
  return Number(val || 0).toFixed(2);
}

function formatDayGroup(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Today";
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startMsg = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startToday - startMsg) / (24 * 3600 * 1000));
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function ticketChipHtml(status) {
  if (status === "Resolved") {
    return `<span class="chip chip--sm chip--completed"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5L20 7"/></svg><span>Resolved</span></span>`;
  }
  if (status === "Waiting for you") {
    return `<span class="chip chip--sm chip--pending"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>Waiting for you</span></span>`;
  }
  if (status === "In review") {
    return `<span class="chip chip--sm chip--pending"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>In review</span></span>`;
  }
  return `<span class="chip chip--sm"><svg class="icon" style="width:12px;height:12px;" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg><span>${escapeHtml(status)}</span></span>`;
}

export function createConversationController(drawerEls, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;

  let activeTicketId = null;
  let replyText = "";
  let replyAttachments = [];
  let replyFileErr = "";
  let showRating = false;
  let selectedStars = 0;
  let ratingComment = "";
  let showTxPreview = false;
  let unsub = null;

  const getTicket = () => {
    if (!store || !activeTicketId) return null;
    return store.getTickets().find((t) => t.id === activeTicketId || t.reference === activeTicketId) || null;
  };

  const handleReplyFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    replyFileErr = "";
    for (const file of incoming) {
      if (replyAttachments.length >= MAX_FILES) {
        replyFileErr = `Maximum is ${MAX_FILES} files.`;
        break;
      }
      const okType = ALLOWED_MIME.has(file.type) || /\.(png|jpe?g|pdf)$/i.test(file.name || "");
      if (!okType) {
        replyFileErr = `Unsupported file type (${file.name}). Use PNG, JPG or PDF.`;
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        replyFileErr = `File is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum is 5 MB. Choose a smaller file.`;
        continue;
      }
      replyAttachments.push({ name: file.name, size: file.size, type: file.type });
    }
    render();
  };

  const render = () => {
    const ticket = getTicket();
    if (!ticket || !drawerEls.bodyEl) return;

    if (store && ticket.unread) store.markRead(ticket.id);
    if (drawerEls.titleEl) drawerEls.titleEl.textContent = ticket.subject;

    const isTyping = store && typeof store.isTicketTyping === "function" ? store.isTicketTyping(ticket.id) : false;
    const isResolved = ticket.status === "Resolved";
    const relTx =
      ticket.relatedReference && store
        ? store.getTransactions().find((tx) => tx.ref === ticket.relatedReference) || null
        : null;

    // Group messages by day
    const msgs = Array.isArray(ticket.messages) ? ticket.messages : [];
    let lastDay = "";
    const threadHtml = msgs
      .map((m) => {
        const day = formatDayGroup(m.at);
        const divider = day !== lastDay ? `<div class="sup-day-divider">${escapeHtml(day)}</div>` : "";
        lastDay = day;
        const isYou = m.from !== "support";
        const atStr = store ? store.formatDate(m.at) : m.at;
        const attHtml =
          Array.isArray(m.attachments) && m.attachments.length
            ? `<div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:4px;">${m.attachments
                .map((a) => `<span class="chip chip--sm">${escapeHtml(a.name)}</span>`)
                .join("")}</div>`
            : "";
        return `
          ${divider}
          <div class="sup-bubble ${isYou ? "sup-bubble--you" : "sup-bubble--support"}">
            <span class="sup-bubble__meta">
              ${isYou ? "You" : "Demo support"} &middot; <span class="num">${escapeHtml(atStr)}</span>
            </span>
            <span style="white-space:pre-wrap;">${escapeHtml(m.text)}</span>
            ${attHtml}
          </div>
        `;
      })
      .join("");

    const canSend = replyText.trim().length > 0;

    drawerEls.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <!-- Header Meta -->
        <div class="sup-conv-head-meta">
          <div class="sup-conv-head-row">
            <div style="display:inline-flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="code" style="color:var(--color-text);">${escapeHtml(ticket.reference)}</span>
              ${ticketChipHtml(ticket.status)}
            </div>
            <span class="chip chip--sm" data-heuristic="H2">Demo replies</span>
          </div>

          <div class="sup-conv-head-row" style="font-size:0.75rem; color:var(--color-text-muted);">
            <span>Category: <strong style="color:var(--color-text);">${escapeHtml(ticket.category)}</strong></span>
            ${
              ticket.relatedReference
                ? `
                  <button type="button" class="btn-link" style="min-height:28px; padding:0 6px;" data-conv-tx-toggle data-heuristic="H6">
                    <span>Transaction <span class="code">${escapeHtml(ticket.relatedReference)}</span></span>
                  </button>
                `
                : ""
            }
          </div>

          ${
            showTxPreview && relTx
              ? `
                <div style="padding:10px 12px; border-radius:var(--radius-md); background-color:var(--color-s2); display:flex; flex-direction:column; gap:4px; font-size:0.75rem;">
                  <div style="display:flex; justify-content:space-between; gap:8px;">
                    <strong>${escapeHtml(relTx.counterparty || relTx.type)}</strong>
                    <span class="num" style="font-weight:600;">${Number(relTx.amount) >= 0 ? "+" : "-"}${escapeHtml(relTx.currency)} ${escapeHtml(fmt(Math.abs(relTx.amount), relTx.currency))}</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; color:var(--color-text-muted);">
                    <span class="num">${escapeHtml(store.formatDate(relTx.createdAt))}</span>
                    <span>${escapeHtml(relTx.status)}</span>
                  </div>
                  <a href="./dashboard.html" class="btn-link" style="min-height:28px; padding-left:0; justify-content:flex-start;">Open in Dashboard activity &rarr;</a>
                </div>
              `
              : ""
          }
        </div>

        <!-- Thread -->
        <div class="sup-thread" data-conv-thread>
          ${threadHtml}
          <div class="sup-typing" role="status" aria-live="polite" data-conv-typing data-heuristic="H1" ${isTyping ? "" : "hidden"}>
            <span class="sup-typing__dots" aria-hidden="true"><span></span><span></span><span></span></span>
            <span>Support is typing&hellip;</span>
          </div>
        </div>

        <!-- Rating Prompt (when Mark as resolved clicked) -->
        ${
          showRating
            ? `
              <div class="sup-rating-box" data-conv-rating-box data-heuristic="H10">
                <span style="font-size:var(--type-body-s); font-weight:600; color:var(--color-text);">Was this answered?</span>
                <div class="sup-stars" role="radiogroup" aria-label="Rate support response from 1 to 5 stars">
                  ${[1, 2, 3, 4, 5]
                    .map(
                      (n) => `
                        <button
                          type="button"
                          class="sup-star-btn${selectedStars >= n ? " is-active" : ""}"
                          role="radio"
                          aria-checked="${selectedStars === n}"
                          aria-label="${n} ${n === 1 ? "star" : "stars"}"
                          data-conv-star="${n}"
                        >
                          <svg class="icon" viewBox="0 0 24 24" fill="${selectedStars >= n ? "currentColor" : "none"}" aria-hidden="true">
                            <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
                          </svg>
                        </button>
                      `
                    )
                    .join("")}
                </div>
                <input
                  type="text"
                  class="input"
                  placeholder="Optional comment…"
                  value="${escapeHtml(ratingComment)}"
                  data-conv-rating-comment
                >
                <div style="display:flex; gap:8px; justify-content:flex-end;">
                  <button type="button" class="btn btn--ghost btn--sm" data-conv-rating-cancel>Cancel</button>
                  <button type="button" class="btn btn--primary btn--sm" data-conv-rating-save ${selectedStars < 1 ? "disabled" : ""}>Save &amp; resolve</button>
                </div>
              </div>
            `
            : ""
        }

        ${
          isResolved && ticket.rating
            ? `<p class="text-muted" style="font-size:0.75rem;">Rated ${ticket.rating}/5 stars${ticket.ratingComment ? ` — "${escapeHtml(ticket.ratingComment)}"` : ""}.</p>`
            : ""
        }

        <!-- Reply Composer (active when not Resolved) -->
        ${
          !isResolved
            ? `
              <div class="sup-reply-box" data-heuristic="H4">
                <label for="conv-reply-input" class="sr-only">Write a reply</label>
                <textarea
                  id="conv-reply-input"
                  class="input"
                  rows="3"
                  style="min-height:76px; padding-top:10px; resize:vertical;"
                  placeholder="Write a reply… (Enter for new line, Ctrl+Enter to send)"
                  data-conv-reply-input
                >${escapeHtml(replyText)}</textarea>

                ${
                  replyAttachments.length
                    ? `<div style="display:flex; gap:6px; flex-wrap:wrap;">${replyAttachments
                        .map(
                          (f, idx) =>
                            `<span class="chip chip--sm">${escapeHtml(f.name)} <button type="button" style="margin-left:4px; background:none; border:none; color:inherit; cursor:pointer;" aria-label="Remove ${escapeHtml(f.name)}" data-conv-rm-att="${idx}">&times;</button></span>`
                        )
                        .join("")}</div>`
                    : ""
                }
                <p class="field__feedback field__feedback--error" role="alert" ${replyFileErr ? "" : "hidden"}>${escapeHtml(replyFileErr)}</p>

                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
                  <div style="display:inline-flex; align-items:center; gap:8px;">
                    <button type="button" class="btn-link" style="padding-left:0;" data-conv-attach>Attach file</button>
                    <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" multiple hidden data-conv-file-input>
                    <span class="text-muted" style="font-size:0.72rem;" data-conv-reply-reason>
                      ${canSend ? "Ctrl+Enter to send" : "Write a reply to send."}
                    </span>
                  </div>
                  <button type="button" class="btn btn--primary btn--sm" data-conv-send data-heuristic="H5" ${canSend ? "" : "disabled"}>Send reply</button>
                </div>
              </div>
            `
            : ""
        }
      </div>
    `;

    if (drawerEls.footerEl) {
      drawerEls.footerEl.innerHTML = `
        <button type="button" class="btn-link" style="color:var(--color-danger); padding-left:0;" data-conv-withdraw data-heuristic="H3">Withdraw request</button>
        <div style="display:inline-flex; gap:8px;">
          ${
            isResolved
              ? `<button type="button" class="btn btn--secondary btn--sm" data-conv-reopen data-heuristic="H3">Reopen</button>`
              : `<button type="button" class="btn btn--secondary btn--sm" data-conv-resolve data-heuristic="H3">Mark as resolved</button>`
          }
          <button type="button" class="btn btn--ghost btn--sm" data-conv-close data-heuristic="H3">Close</button>
        </div>
      `;
    }

    bindEvents(ticket);
  };

  const sendReply = (ticket) => {
    const clean = replyText.trim();
    if (!clean || !store) return;
    store.addMessage(ticket.id, {
      from: "you",
      text: clean,
      attachments: replyAttachments.slice(),
    });
    replyText = "";
    replyAttachments = [];
    replyFileErr = "";
    render();
  };

  const bindEvents = (ticket) => {
    const body = drawerEls.bodyEl;
    const foot = drawerEls.footerEl;

    const txBtn = body && body.querySelector("[data-conv-tx-toggle]");
    if (txBtn) {
      txBtn.addEventListener("click", () => {
        showTxPreview = !showTxPreview;
        render();
      });
    }

    const replyInput = body && body.querySelector("[data-conv-reply-input]");
    const sendBtn = body && body.querySelector("[data-conv-send]");
    const reasonEl = body && body.querySelector("[data-conv-reply-reason]");
    if (replyInput) {
      replyInput.addEventListener("input", () => {
        replyText = replyInput.value;
        const ok = replyText.trim().length > 0;
        if (sendBtn) sendBtn.disabled = !ok;
        if (reasonEl) reasonEl.textContent = ok ? "Ctrl+Enter to send" : "Write a reply to send.";
      });
      replyInput.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          sendReply(ticket);
        }
      });
    }
    if (sendBtn) sendBtn.addEventListener("click", () => sendReply(ticket));

    const attBtn = body && body.querySelector("[data-conv-attach]");
    const attInp = body && body.querySelector("[data-conv-file-input]");
    if (attBtn && attInp) {
      attBtn.addEventListener("click", () => attInp.click());
      attInp.addEventListener("change", () => {
        handleReplyFiles(attInp.files);
        attInp.value = "";
      });
    }

    if (body) {
      body.querySelectorAll("[data-conv-rm-att]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const i = Number(btn.getAttribute("data-conv-rm-att"));
          replyAttachments.splice(i, 1);
          render();
        });
      });

      body.querySelectorAll("[data-conv-star]").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedStars = Number(btn.getAttribute("data-conv-star"));
          render();
        });
      });
      const rComment = body.querySelector("[data-conv-rating-comment]");
      if (rComment) {
        rComment.addEventListener("input", () => {
          ratingComment = rComment.value;
        });
      }
      const rCancel = body.querySelector("[data-conv-rating-cancel]");
      if (rCancel) {
        rCancel.addEventListener("click", () => {
          showRating = false;
          render();
        });
      }
      const rSave = body.querySelector("[data-conv-rating-save]");
      if (rSave) {
        rSave.addEventListener("click", () => {
          if (selectedStars < 1 || !store) return;
          store.setRating(ticket.id, selectedStars, ratingComment);
          showRating = false;
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Request marked as resolved",
              message: `Thanks for rating ${selectedStars}/5 stars.`,
              variant: "accent",
              duration: 3000,
            });
          }
          render();
        });
      }
    }

    if (foot) {
      const closeBtn = foot.querySelector("[data-conv-close]");
      if (closeBtn && callbacks.onClose) closeBtn.addEventListener("click", () => callbacks.onClose());

      const resolveBtn = foot.querySelector("[data-conv-resolve]");
      if (resolveBtn) {
        resolveBtn.addEventListener("click", () => {
          showRating = true;
          selectedStars = ticket.rating || 0;
          ratingComment = ticket.ratingComment || "";
          render();
        });
      }

      const reopenBtn = foot.querySelector("[data-conv-reopen]");
      if (reopenBtn && store) {
        reopenBtn.addEventListener("click", () => {
          store.setStatus(ticket.id, "Open");
          showRating = false;
          render();
        });
      }

      const withdrawBtn = foot.querySelector("[data-conv-withdraw]");
      if (withdrawBtn && store) {
        withdrawBtn.addEventListener("click", () => {
          const removed = store.withdrawTicket(ticket.id);
          if (callbacks.onClose) callbacks.onClose();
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
      }
    }
  };

  if (store) {
    unsub = store.subscribe(() => {
      if (activeTicketId && callbacks.isVisible && callbacks.isVisible()) {
        render();
      }
    });
  }

  return {
    open(ticketId) {
      activeTicketId = ticketId;
      replyText = "";
      replyAttachments = [];
      replyFileErr = "";
      showRating = false;
      selectedStars = 0;
      ratingComment = "";
      showTxPreview = false;
      render();
    },
    close() {
      activeTicketId = null;
    },
    destroy() {
      if (unsub) unsub();
    },
  };
}
