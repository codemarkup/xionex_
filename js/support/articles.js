/* ==========================================================================
   Xionex Support — Articles List & Article Drawer (/js/support/articles.js)
   - Filtered article rows (title, one-line summary, topic chip, chevron)
   - Clicking or Enter opens the right-hand shared drawer (H8)
   - Drawer shows: title, last updated, numbered steps, body, 3 related
     articles (H6), "Was this helpful? Yes / No" with remembered feedback,
     "Copy link" toast ("Link copied"), Back to results, Close
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderArticlesCard(container, state, callbacks = {}) {
  const help = window.Xionex && window.Xionex.helpArticles;

  const render = () => {
    const list = help ? help.getByTopic(state.topic) : [];
    const headingText =
      state.topic && state.topic !== "All" ? `${state.topic} (${list.length})` : `Help articles (${list.length})`;

    container.innerHTML = `
      <section class="sup-card" aria-labelledby="sup-articles-heading" data-heuristic="H10">
        <div class="widget-panel__head">
          <h2 id="sup-articles-heading" class="eyebrow">${escapeHtml(headingText)}</h2>
          <span class="text-muted" style="font-size:0.75rem;">Click any topic to read in drawer</span>
        </div>

        <div class="sup-article-list" role="list" data-heuristic="H8">
          ${list
            .map(
              (a) => `
                <button
                  type="button"
                  class="sup-article-row"
                  role="listitem"
                  data-article-id="${escapeHtml(a.id)}"
                >
                  <span class="sup-article-row__main">
                    <span class="sup-article-row__title">${escapeHtml(a.title)}</span>
                    <span class="sup-article-row__summary">${escapeHtml(a.summary)}</span>
                  </span>
                  <span class="sup-article-row__meta">
                    <span class="chip chip--sm">${escapeHtml(a.topic)}</span>
                    <svg class="icon icon--sm text-muted" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m9 18 6-6-6-6"></path>
                    </svg>
                  </span>
                </button>
              `
            )
            .join("")}
        </div>
      </section>
    `;

    container.querySelectorAll("[data-article-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-article-id");
        if (callbacks.onOpenArticle) callbacks.onOpenArticle(id, btn);
      });
    });
  };

  render();

  return {
    refresh: render,
  };
}

export function renderArticleDrawerContent(article, drawerEls, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const help = window.Xionex && window.Xionex.helpArticles;

  const { titleEl, bodyEl, footerEl } = drawerEls;
  if (!article || !bodyEl) return;

  const renderInner = () => {
    const fbMap = store ? store.getArticleFeedback() : {};
    const existingFb = fbMap[article.id] || null;
    const related = (article.related || [])
      .map((id) => (help ? help.getById(id) : null))
      .filter(Boolean)
      .slice(0, 3);

    if (titleEl) titleEl.textContent = article.title;

    let feedbackHtml = "";
    if (existingFb && existingFb.vote === "yes") {
      feedbackHtml = `
        <div class="sup-feedback-box" data-heuristic="H10">
          <p style="font-size:var(--type-body-s); color:var(--color-accent); font-weight:600;">Thanks for the feedback</p>
        </div>
      `;
    } else if (existingFb && existingFb.vote === "no") {
      feedbackHtml = `
        <div class="sup-feedback-box" data-heuristic="H10">
          <label for="sup-missing-input" style="font-size:var(--type-body-s); font-weight:600; color:var(--color-text);">
            What was missing?
          </label>
          <input
            id="sup-missing-input"
            type="text"
            class="input"
            placeholder="Tell us what you were looking for…"
            value="${escapeHtml(existingFb.comment || "")}"
            data-fb-missing-input
          >
          <div class="sup-feedback-actions">
            <button type="button" class="btn btn--primary btn--sm" data-fb-contact>Contact support</button>
          </div>
        </div>
      `;
    } else {
      feedbackHtml = `
        <div class="sup-feedback-box" data-heuristic="H10">
          <span style="font-size:var(--type-body-s); font-weight:600; color:var(--color-text);">Was this helpful?</span>
          <div class="sup-feedback-actions">
            <button type="button" class="btn btn--secondary btn--sm" data-fb-vote="yes">Yes</button>
            <button type="button" class="btn btn--secondary btn--sm" data-fb-vote="no">No</button>
          </div>
        </div>
      `;
    }

    bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:16px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
          <div style="display:inline-flex; align-items:center; gap:8px;">
            <span class="chip chip--sm">${escapeHtml(article.topic)}</span>
            <span class="text-muted num" style="font-size:0.75rem;">Updated ${escapeHtml(article.updatedAt || "4 Dec 2026")}</span>
          </div>
          <button type="button" class="btn-link" data-copy-article-link data-heuristic="H7">
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
            </svg>
            <span>Copy link</span>
          </button>
        </div>

        <ol class="sup-drawer-steps">
          ${(article.steps || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("")}
        </ol>

        <p class="sup-drawer-body">${escapeHtml(article.body)}</p>

        ${feedbackHtml}

        ${
          related.length
            ? `
              <div class="sup-drawer-section" data-heuristic="H6">
                <h3 class="sup-drawer-section__title">Related articles</h3>
                <div class="sup-related-list">
                  ${related
                    .map(
                      (r) => `
                        <button type="button" class="btn-link" style="justify-content:flex-start;" data-related-id="${escapeHtml(r.id)}">
                          <span>${escapeHtml(r.title)}</span>
                          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                        </button>
                      `
                    )
                    .join("")}
                </div>
              </div>
            `
            : ""
        }
      </div>
    `;

    if (footerEl) {
      footerEl.innerHTML = `
        <button type="button" class="btn btn--ghost" data-drawer-back data-heuristic="H3">Back to results</button>
        <button type="button" class="btn btn--secondary" data-drawer-done data-heuristic="H3">Close</button>
      `;
      const backBtn = footerEl.querySelector("[data-drawer-back]");
      const doneBtn = footerEl.querySelector("[data-drawer-done]");
      if (backBtn && callbacks.onClose) backBtn.addEventListener("click", () => callbacks.onClose());
      if (doneBtn && callbacks.onClose) doneBtn.addEventListener("click", () => callbacks.onClose());
    }

    const copyBtn = bodyEl.querySelector("[data-copy-article-link]");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => {
        const url = `${window.location.origin}${window.location.pathname}#article=${encodeURIComponent(article.id)}`;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).catch(() => {});
        }
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Link copied",
            message: "Direct link to this help article copied.",
            variant: "accent",
            duration: 2400,
          });
        }
      });
    }

    bodyEl.querySelectorAll("[data-fb-vote]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const vote = btn.getAttribute("data-fb-vote");
        if (store) store.setArticleFeedback(article.id, vote, "");
        renderInner();
      });
    });

    const contactBtn = bodyEl.querySelector("[data-fb-contact]");
    if (contactBtn) {
      contactBtn.addEventListener("click", () => {
        const inp = bodyEl.querySelector("[data-fb-missing-input]");
        const note = inp ? inp.value.trim() : "";
        if (store && note) store.setArticleFeedback(article.id, "no", note);
        if (callbacks.onContactFromArticle) {
          callbacks.onContactFromArticle({
            category: article.topic,
            subject: `Help with: ${article.title}`,
            message: note || `I read "${article.title}" and still need help.`,
          });
        }
      });
    }

    bodyEl.querySelectorAll("[data-related-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextId = btn.getAttribute("data-related-id");
        if (callbacks.onOpenArticle) callbacks.onOpenArticle(nextId);
      });
    });
  };

  renderInner();
}
