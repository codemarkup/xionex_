/* ==========================================================================
   Xionex Support — Help Search Card & Topic Chips (/js/support/search.js)
   - ONE frosted focal surface (.sup-search-card)
   - Title "How can we help?" (Sora display-m, champagne accent word)
   - Large search input (focus with "/"), sanitised query (H5), live results
     list with highlighted match and aria-live result count ("5 results")
   - ArrowDown/ArrowUp + Enter navigation (H7), Esc clears (H3)
   - Recent searches chips shown when focused & empty (H6)
   - No-results recovery -> Contact support prefilled with search term (H9)
   - Topic chips (remembered in store preferences — H6)
   ========================================================================== */

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitiseQuery(raw) {
  return String(raw || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function highlightMatch(text, query) {
  const safe = escapeHtml(text);
  const tokens = String(query || "")
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!tokens.length) return safe;
  const re = new RegExp(`(${tokens.join("|")})`, "gi");
  return safe.replace(re, "<mark>$1</mark>");
}

function scoreArticle(article, q) {
  const lower = q.toLowerCase();
  const title = article.title.toLowerCase();
  const summary = article.summary.toLowerCase();
  const topic = article.topic.toLowerCase();
  const body = article.body.toLowerCase();
  const kw = (article.keywords || []).join(" ").toLowerCase();
  const steps = (article.steps || []).join(" ").toLowerCase();

  let score = 0;
  if (title.includes(lower)) score += 10;
  if (kw.includes(lower)) score += 7;
  if (topic.includes(lower)) score += 5;
  if (summary.includes(lower)) score += 4;
  if (steps.includes(lower) || body.includes(lower)) score += 2;

  const words = lower.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length > 1) {
    let allHit = true;
    words.forEach((w) => {
      if (title.includes(w) || kw.includes(w) || summary.includes(w) || body.includes(w) || topic.includes(w)) {
        score += 2;
      } else {
        allHit = false;
      }
    });
    if (!allHit && score < 6) score = 0;
  }
  return score;
}

export function renderSearchCard(container, state, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const help = window.Xionex && window.Xionex.helpArticles;
  const topics = ["All", ...((help && help.TOPICS) || [])];

  let activeIndex = -1;
  let isFocused = false;
  let currentResults = [];

  const runSearch = (rawQuery) => {
    const q = sanitiseQuery(rawQuery).trim();
    if (!q || !help) return [];
    return help
      .getAll()
      .map((a) => ({ article: a, score: scoreArticle(a, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.article);
  };

  const renderShell = () => {
    container.innerHTML = `
      <section class="sup-search-card" aria-labelledby="sup-search-heading" data-heuristic="H10">
        <h2 id="sup-search-heading" class="sup-search-card__title">
          How can we <span class="sup-search-card__accent">help?</span>
        </h2>

        <div class="sup-search-wrap" data-heuristic="H5">
          <svg class="icon icon--sm sup-search-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="11" cy="11" r="7"></circle>
            <path d="m20 20-3.5-3.5"></path>
          </svg>
          <input
            type="search"
            class="sup-search-input"
            placeholder="Search fees, rate lock, undo window, security…"
            aria-label="Search help articles"
            autocomplete="off"
            value="${escapeHtml(state.searchQuery || "")}"
            data-help-search-input
            data-heuristic="H7"
          >
          <span class="sup-search-suffix">
            <button
              type="button"
              class="sup-search-clear"
              aria-label="Clear search"
              data-help-search-clear
              data-heuristic="H3"
              ${state.searchQuery ? "" : "hidden"}
            >
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 6 6 18"></path>
                <path d="m6 6 12 12"></path>
              </svg>
            </button>
            <span class="kbd" aria-hidden="true">/</span>
          </span>
        </div>

        <div class="sr-only" aria-live="polite" data-help-search-live data-heuristic="H1"></div>

        <!-- Recent searches (shown when focused & empty — H6) -->
        <div class="sup-recent-row" data-help-recent-row data-heuristic="H6" hidden></div>

        <!-- Live results panel -->
        <div class="sup-results-panel" data-help-results-panel hidden></div>

        <!-- Topic chips (remembered — H2, H6) -->
        <div class="sup-topic-chips" role="group" aria-label="Filter articles by topic" data-help-topics data-heuristic="H2">
          ${topics
            .map(
              (t) => `
                <button
                  type="button"
                  class="sup-topic-chip"
                  aria-pressed="${state.topic === t}"
                  data-help-topic="${escapeHtml(t)}"
                  data-heuristic="H6"
                >${escapeHtml(t)}</button>
              `
            )
            .join("")}
        </div>
      </section>
    `;

    bindEvents();
    syncResults(false);
  };

  const syncRecentChips = () => {
    const row = container.querySelector("[data-help-recent-row]");
    if (!row) return;
    const q = sanitiseQuery(state.searchQuery).trim();
    const recents = store ? store.getRecentSearches() : [];
    if (!isFocused || q.length > 0 || !recents.length) {
      row.hidden = true;
      row.innerHTML = "";
      return;
    }
    row.hidden = false;
    row.innerHTML = `
      <span class="sup-recent-label">Recent:</span>
      ${recents
        .map(
          (term) => `
            <button type="button" class="chip chip--sm" data-recent-term="${escapeHtml(term)}">
              ${escapeHtml(term)}
            </button>
          `
        )
        .join("")}
    `;
    row.querySelectorAll("[data-recent-term]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const term = btn.getAttribute("data-recent-term");
        const input = container.querySelector("[data-help-search-input]");
        state.searchQuery = term;
        if (input) input.value = term;
        syncResults(true);
      });
    });
  };

  const syncResults = (announce = true) => {
    const panel = container.querySelector("[data-help-results-panel]");
    const live = container.querySelector("[data-help-search-live]");
    const clearBtn = container.querySelector("[data-help-search-clear]");
    const q = sanitiseQuery(state.searchQuery).trim();

    if (clearBtn) clearBtn.hidden = !q;
    syncRecentChips();

    if (!panel) return;
    if (!q) {
      currentResults = [];
      activeIndex = -1;
      panel.hidden = true;
      panel.innerHTML = "";
      if (live && announce) live.textContent = "";
      return;
    }

    currentResults = runSearch(q);
    if (activeIndex >= currentResults.length) activeIndex = currentResults.length ? 0 : -1;

    const countText =
      currentResults.length === 1 ? "1 result" : `${currentResults.length} results`;
    if (live && announce) live.textContent = countText;

    panel.hidden = false;
    if (!currentResults.length) {
      panel.innerHTML = `
        <div class="sup-no-results" data-heuristic="H9">
          <p>No articles match &lsquo;<strong>${escapeHtml(q)}</strong>&rsquo;. Try fewer words, browse a topic, or start a request.</p>
          <button type="button" class="btn-link" data-no-results-contact>
            <span>Contact support</span>
            <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          </button>
        </div>
      `;
      const contactBtn = panel.querySelector("[data-no-results-contact]");
      if (contactBtn && callbacks.onContactWithQuery) {
        contactBtn.addEventListener("click", () => callbacks.onContactWithQuery(q));
      }
      return;
    }

    panel.innerHTML = `
      <div class="sup-results-meta">
        <span data-heuristic="H1">${escapeHtml(countText)}</span>
        <span>Use &uarr;&darr; and Enter to open</span>
      </div>
      <div role="listbox" aria-label="Search results">
        ${currentResults
          .slice(0, 6)
          .map(
            (art, idx) => `
              <button
                type="button"
                role="option"
                aria-selected="${idx === activeIndex}"
                class="sup-result-item${idx === activeIndex ? " is-active" : ""}"
                data-result-id="${escapeHtml(art.id)}"
              >
                <span class="sup-result-item__title">${highlightMatch(art.title, q)}</span>
                <span class="chip chip--sm">${escapeHtml(art.topic)}</span>
              </button>
            `
          )
          .join("")}
      </div>
    `;

    panel.querySelectorAll("[data-result-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-result-id");
        if (store) store.addRecentSearch(q);
        if (callbacks.onOpenArticle) callbacks.onOpenArticle(id);
      });
    });
  };

  const bindEvents = () => {
    const input = container.querySelector("[data-help-search-input]");
    const clearBtn = container.querySelector("[data-help-search-clear]");

    if (input) {
      input.addEventListener("focus", () => {
        isFocused = true;
        syncRecentChips();
      });
      input.addEventListener("blur", () => {
        window.setTimeout(() => {
          isFocused = false;
          syncRecentChips();
        }, 120);
      });
      input.addEventListener("input", () => {
        const clean = sanitiseQuery(input.value);
        if (input.value !== clean) input.value = clean;
        state.searchQuery = clean;
        activeIndex = -1;
        syncResults(true);
      });
      input.addEventListener("keydown", (e) => {
        const max = Math.min(currentResults.length, 6);
        if (e.key === "ArrowDown" && max > 0) {
          e.preventDefault();
          activeIndex = (activeIndex + 1) % max;
          syncResults(false);
        } else if (e.key === "ArrowUp" && max > 0) {
          e.preventDefault();
          activeIndex = (activeIndex - 1 + max) % max;
          syncResults(false);
        } else if (e.key === "Enter" && max > 0) {
          e.preventDefault();
          const chosen = currentResults[activeIndex >= 0 ? activeIndex : 0];
          if (chosen) {
            if (store) store.addRecentSearch(state.searchQuery);
            if (callbacks.onOpenArticle) callbacks.onOpenArticle(chosen.id);
          }
        } else if (e.key === "Escape") {
          e.preventDefault();
          state.searchQuery = "";
          input.value = "";
          activeIndex = -1;
          syncResults(true);
        }
      });
    }

    if (clearBtn && input) {
      clearBtn.addEventListener("click", () => {
        state.searchQuery = "";
        input.value = "";
        activeIndex = -1;
        syncResults(true);
        input.focus();
      });
    }

    container.querySelectorAll("[data-help-topic]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = btn.getAttribute("data-help-topic");
        state.topic = picked;
        if (store) store.updatePreferences({ lastSupportTopic: picked });
        container.querySelectorAll("[data-help-topic]").forEach((b) => {
          b.setAttribute("aria-pressed", String(b.getAttribute("data-help-topic") === picked));
        });
        if (callbacks.onTopicChange) callbacks.onTopicChange(picked);
      });
    });
  };

  renderShell();

  return {
    focusInput() {
      const inp = container.querySelector("[data-help-search-input]");
      if (inp) {
        inp.focus();
        inp.select();
      }
    },
    setQuery(q) {
      const clean = sanitiseQuery(q);
      state.searchQuery = clean;
      const inp = container.querySelector("[data-help-search-input]");
      if (inp) inp.value = clean;
      syncResults(true);
    },
    refresh() {
      syncResults(false);
    },
  };
}
