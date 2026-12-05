/* ==========================================================================
   Xionex Support — Automated Assistant Panel (/js/support/assistant.js)
   - Rule-based chat (NOT real AI), labelled "Automated assistant (demo)"
   - Matches user text against help-articles.js keywords -> replies with best
     article summary + clickable link to open the article
   - Quick-reply chips: "Fees and limits", "Track a transfer", "Talk to a person"
   - "Talk to a person" opens New request form with chat transcript prefilled
   - Typing indicator, sessionStorage persistence, "Clear chat" with 6s Undo
     toast, offline state handled
   ========================================================================== */

const CHAT_KEY = "xionex:assistant_chat";

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function defaultHistory() {
  return [
    {
      from: "assistant",
      text: "Hi! I'm the rule-based Automated assistant (demo). Ask about fees, limits, transfers, or rate locks and I'll match the best Help Center article.",
      articleId: null,
      articleTitle: null,
      at: new Date().toISOString(),
    },
  ];
}

export function createAssistantController(drawerEls, callbacks = {}) {
  const help = window.Xionex && window.Xionex.helpArticles;
  const ui = window.Xionex && window.Xionex.ui;

  let typing = false;
  let clearedBackup = null;

  const loadHistory = () => {
    try {
      const raw = sessionStorage.getItem(CHAT_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {
      // Ignore
    }
    return defaultHistory();
  };

  const saveHistory = (list) => {
    try {
      sessionStorage.setItem(CHAT_KEY, JSON.stringify(list.slice(-24)));
    } catch {
      // Ignore
    }
  };

  let history = loadHistory();

  const matchBestArticle = (query) => {
    if (!help) return null;
    const lower = String(query || "").toLowerCase().trim();
    if (!lower) return null;
    const words = lower.split(/[^a-z0-9%.-]+/).filter((w) => w.length >= 2);
    const ranked = help
      .getAll()
      .map((a) => {
        const title = a.title.toLowerCase();
        const topic = a.topic.toLowerCase();
        const kw = (a.keywords || []).join(" ").toLowerCase();
        const summary = a.summary.toLowerCase();
        const body = a.body.toLowerCase();
        let score = 0;
        if (title.includes(lower)) score += 12;
        if (kw.includes(lower)) score += 9;
        words.forEach((w) => {
          if (kw.includes(w)) score += 5;
          if (title.includes(w)) score += 4;
          if (topic.includes(w)) score += 3;
          if (summary.includes(w)) score += 2;
          if (body.includes(w)) score += 1;
        });
        return { a, score };
      })
      .filter((x) => x.score > 0)
      .sort((x, y) => y.score - x.score);
    return ranked.length ? ranked[0].a : null;
  };

  const buildTranscriptPrefill = () => {
    const userLines = history.filter((m) => m.from === "you").map((m) => m.text);
    const subject = userLines.length ? userLines[userLines.length - 1].slice(0, 75) : "Follow-up from assistant";
    const transcript = history
      .map((m) => `${m.from === "you" ? "You" : "Assistant"}: ${m.text}`)
      .join("\n");
    return {
      category: "Something else",
      subject,
      message: transcript.slice(0, 980),
      skipDraft: true,
    };
  };

  const ask = (question) => {
    const clean = String(question || "").trim();
    if (!clean || typing) return;

    history.push({ from: "you", text: clean, articleId: null, articleTitle: null, at: new Date().toISOString() });
    saveHistory(history);
    typing = true;
    render();

    const delay =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.classList.contains("is-motion-paused")
        ? 0
        : 380;

    window.setTimeout(() => {
      typing = false;
      const match = matchBestArticle(clean);
      if (match) {
        history.push({
          from: "assistant",
          text: `${match.summary} ${(match.steps && match.steps[0]) || ""}`,
          articleId: match.id,
          articleTitle: match.title,
          at: new Date().toISOString(),
        });
      } else {
        history.push({
          from: "assistant",
          text: "I couldn't match a specific article for that. Click 'Talk to a person' below to open a support request with your question prefilled.",
          articleId: null,
          articleTitle: null,
          at: new Date().toISOString(),
        });
      }
      saveHistory(history);
      render();
    }, delay);
  };

  const render = () => {
    if (drawerEls.titleEl) drawerEls.titleEl.textContent = "Automated assistant (demo)";
    if (!drawerEls.bodyEl) return;

    const offline = !navigator.onLine;

    drawerEls.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
          <span class="chip chip--sm" data-heuristic="H2">Rule-based &middot; Not real AI</span>
          <button type="button" class="btn-link" style="min-height:30px;" data-asst-clear data-heuristic="H3">Clear chat</button>
        </div>

        ${
          offline
            ? `
              <div class="alert-banner" role="status" data-heuristic="H1">
                <div class="alert-banner__body">
                  <span>You're offline. Local Help Center matching still works, and new requests will queue automatically.</span>
                </div>
              </div>
            `
            : ""
        }

        <div class="sup-thread" aria-live="polite" data-asst-thread>
          ${history
            .map(
              (m) => `
                <div class="sup-bubble ${m.from === "you" ? "sup-bubble--you" : "sup-bubble--support"}">
                  <span class="sup-bubble__meta">${m.from === "you" ? "You" : "Automated assistant (demo)"}</span>
                  <span>${escapeHtml(m.text)}</span>
                  ${
                    m.articleId
                      ? `
                        <button type="button" class="btn-link" style="justify-content:flex-start; padding-left:0; min-height:30px;" data-asst-article="${escapeHtml(m.articleId)}" data-heuristic="H10">
                          <span>${escapeHtml(m.articleTitle || "Read full article")}</span>
                          <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                        </button>
                      `
                      : ""
                  }
                </div>
              `
            )
            .join("")}
          <div class="sup-typing" role="status" aria-live="polite" data-heuristic="H1" ${typing ? "" : "hidden"}>
            <span class="sup-typing__dots" aria-hidden="true"><span></span><span></span><span></span></span>
            <span>Assistant is typing&hellip;</span>
          </div>
        </div>

        <div class="sup-topic-chips" role="group" aria-label="Quick replies" data-heuristic="H7">
          <button type="button" class="chip chip--sm" data-asst-quick="What are the fees and limits?">Fees and limits</button>
          <button type="button" class="chip chip--sm" data-asst-quick="How do I track a transfer and how long does it take?">Track a transfer</button>
          <button type="button" class="chip chip--sm" data-asst-person>Talk to a person</button>
        </div>

        <form data-asst-form style="display:flex; gap:8px;">
          <input type="text" class="input" placeholder="Ask about fees, transfers, rate lock…" aria-label="Ask the automated assistant" data-asst-input>
          <button type="submit" class="btn btn--primary btn--sm">Ask</button>
        </form>
      </div>
    `;

    if (drawerEls.footerEl) {
      drawerEls.footerEl.innerHTML = `
        <button type="button" class="btn-link" style="padding-left:0;" data-asst-person-foot>Talk to a person</button>
        <button type="button" class="btn btn--secondary btn--sm" data-asst-close data-heuristic="H3">Close</button>
      `;
    }

    drawerEls.bodyEl.querySelectorAll("[data-asst-quick]").forEach((btn) => {
      btn.addEventListener("click", () => ask(btn.getAttribute("data-asst-quick")));
    });

    drawerEls.bodyEl.querySelectorAll("[data-asst-article]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (callbacks.onOpenArticle) callbacks.onOpenArticle(btn.getAttribute("data-asst-article"));
      });
    });

    const escalate = () => {
      if (callbacks.onTalkToPerson) callbacks.onTalkToPerson(buildTranscriptPrefill());
    };
    const pBtn = drawerEls.bodyEl.querySelector("[data-asst-person]");
    const pFoot = drawerEls.footerEl && drawerEls.footerEl.querySelector("[data-asst-person-foot]");
    if (pBtn) pBtn.addEventListener("click", escalate);
    if (pFoot) pFoot.addEventListener("click", escalate);

    const clearBtn = drawerEls.bodyEl.querySelector("[data-asst-clear]");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        clearedBackup = history.slice();
        history = defaultHistory();
        saveHistory(history);
        render();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Chat cleared",
            message: "You can undo this for 6 seconds.",
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              if (clearedBackup) {
                history = clearedBackup;
                clearedBackup = null;
                saveHistory(history);
                render();
              }
            },
          });
        }
      });
    }

    const form = drawerEls.bodyEl.querySelector("[data-asst-form]");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = form.querySelector("[data-asst-input]");
        if (inp && inp.value.trim()) ask(inp.value.trim());
      });
    }

    const closeBtn = drawerEls.footerEl && drawerEls.footerEl.querySelector("[data-asst-close]");
    if (closeBtn && callbacks.onClose) closeBtn.addEventListener("click", () => callbacks.onClose());
  };

  return {
    open() {
      history = loadHistory();
      render();
    },
    resume() {
      render();
    },
  };
}
