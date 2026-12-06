/* ==========================================================================
   Xionex Support — New Request Drawer (/js/support/new-request.js)
   - Progressive disclosure (Step A plain categories -> Step B full form)
   - Related transaction picker (last 8 txs + "Not about a specific transaction")
   - Subject (5-80) + live suggested articles ("These might answer it")
   - Description (20-1000, auto-grow to 8 lines), Preferred contact
   - Attachments dropzone (PNG/JPG/PDF, <=5MB, <=3 files, simulated progress,
     thumbnails/icon, remove + 6s Undo toast)
   - Calm safety notice on hacked/stolen/unauthorised/scam/phishing
   - Pristine validation, error summary focus, duplicate open-request warning,
     disabled Submit with visible reason, Ctrl+Enter submit, idempotency key
   - sessionStorage draft autosave ("Draft saved" / "Draft restored")
   - 800ms submit spinner -> "Request sent" (SP-0000NN + Copy), offline queue,
     and ?debug=sendfail Retry
   ========================================================================== */

import { escapeHtml, safeUrl } from "../shared/escape.js";

export const SUPPORT_CATEGORIES = [
  "Money hasn't arrived",
  "Wrong amount or fee",
  "A transfer failed",
  "I can't sign in",
  "Exchange or rate question",
  "Something looks suspicious",
  "Something else",
];

const MONEY_CATEGORIES = new Set([
  "Money hasn't arrived",
  "Wrong amount or fee",
  "A transfer failed",
  "Exchange or rate question",
  "Something looks suspicious",
]);

const DRAFT_KEY = "xionex:support_draft";
const QUEUE_KEY = "xionex:support_queue";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_FILES = 3;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "application/pdf"]);
const SAFETY_RE = /\b(hacked|stolen|unauthori[sz]ed|scam|phishing)\b/i;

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

function formatBytesMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function txTypeIcon(type) {
  if (type === "Deposit") return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>';
  if (type === "Send") return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';
  if (type === "Exchange") return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 16V4m0 0-3 3m3-3 3 3"/><path d="M17 8v12m0 0 3-3m-3 3-3-3"/></svg>';
  return '<svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>';
}

function txChipHtml(status) {
  if (status === "Completed") return '<span class="chip chip--sm chip--completed">Completed</span>';
  if (status === "Pending") return '<span class="chip chip--sm chip--pending">Pending</span>';
  return '<span class="chip chip--sm chip--failed">Failed</span>';
}

export function mapCategoryParam(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (s === "transfer" || s === "send" || s === "sending money" || s.includes("fail")) return "A transfer failed";
  if (s === "exchange" || s.includes("rate")) return "Exchange or rate question";
  if (s.includes("fee") || s.includes("wrong") || s.includes("amount")) return "Wrong amount or fee";
  if (s.includes("arriv") || s.includes("missing")) return "Money hasn't arrived";
  if (s.includes("sign") || s.includes("login") || s.includes("account")) return "I can't sign in";
  if (s.includes("security") || s.includes("suspicious") || s.includes("fraud")) return "Something looks suspicious";
  const exact = SUPPORT_CATEGORIES.find((c) => c.toLowerCase() === s);
  return exact || "Something else";
}

export function flushQueuedTickets() {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  if (!store || !navigator.onLine) return 0;
  let queued = [];
  try {
    queued = JSON.parse(sessionStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    queued = [];
  }
  if (!Array.isArray(queued) || !queued.length) return 0;
  sessionStorage.removeItem(QUEUE_KEY);
  let sent = 0;
  queued.forEach((payload) => {
    const t = store.addTicket(payload);
    if (t) {
      sent += 1;
      if (ui && ui.toast) {
        ui.toast.show({
          title: `Queued request ${t.reference} sent`,
          message: "You're back online — your request was delivered.",
          variant: "accent",
          duration: 3600,
        });
      }
    }
  });
  return sent;
}

export function createNewRequestController(drawerEls, callbacks = {}) {
  const store = window.Xionex && window.Xionex.store;
  const ui = window.Xionex && window.Xionex.ui;
  const help = window.Xionex && window.Xionex.helpArticles;

  let formState = null;
  let touched = { subject: false, description: false };
  let submitAttempted = false;
  let submitting = false;
  let sendError = "";
  let fileError = "";
  let draftSavedText = "";
  let completedTicket = null;
  let queuedOffline = false;
  let txAnnouncement = "";
  let lastRemovedFile = null;

  const isSendFailDebug = () => {
    try {
      return new URLSearchParams(window.location.search).getAll("debug").includes("sendfail");
    } catch {
      return false;
    }
  };

  const readDraft = () => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  const saveDraftNow = (showIndicator = true) => {
    if (!formState || completedTicket) return;
    const payload = {
      category: formState.category,
      relatedRef: formState.relatedRef,
      subject: formState.subject,
      description: formState.description,
      preferredContact: formState.preferredContact,
    };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
      if (showIndicator) {
        draftSavedText = "Draft saved";
        const pill = drawerEls.bodyEl && drawerEls.bodyEl.querySelector("[data-sup-draft-pill]");
        if (pill) pill.textContent = draftSavedText;
      }
    } catch {
      // Ignore
    }
  };

  const clearDraft = () => {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore
    }
    draftSavedText = "";
  };

  const initState = (prefill = {}) => {
    const draft = !prefill.skipDraft ? readDraft() : null;
    const mappedCat = mapCategoryParam(prefill.category);
    const prefs = store ? store.getPreferences() : {};
    const hasPrefill = Boolean(mappedCat || prefill.ref || prefill.relatedReference || prefill.subject || prefill.message);

    let restoredFromDraft = false;
    if (!hasPrefill && draft && (draft.subject || draft.description || draft.category)) {
      formState = {
        category: draft.category || "",
        relatedRef: draft.relatedRef || "",
        subject: draft.subject || "",
        description: draft.description || "",
        preferredContact: draft.preferredContact || "app",
        attachments: [],
        idempotencyKey: `sp-idem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      restoredFromDraft = true;
    } else {
      formState = {
        category: mappedCat || (prefill.urgent ? "Something looks suspicious" : prefs.lastSupportCategory || ""),
        relatedRef: String(prefill.ref || prefill.relatedReference || "").toUpperCase(),
        subject: String(prefill.subject || "").slice(0, 80),
        description: String(prefill.message || "").slice(0, 1000),
        preferredContact: "app",
        attachments: [],
        idempotencyKey: `sp-idem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
    }

    touched = { subject: false, description: false };
    submitAttempted = false;
    submitting = false;
    sendError = "";
    fileError = "";
    draftSavedText = restoredFromDraft ? "Draft saved" : "";
    completedTicket = null;
    queuedOffline = false;
    txAnnouncement = formState.relatedRef ? `Selected transaction ${formState.relatedRef}` : "";

    if (restoredFromDraft && ui && ui.toast) {
      ui.toast.show({
        title: "Draft restored",
        message: "Picked up where you left off.",
        variant: "neutral",
        duration: 2800,
      });
    }
  };

  const validate = () => {
    const errors = [];
    const subj = (formState.subject || "").trim();
    const desc = (formState.description || "").trim();

    if (!formState.category) {
      errors.push({ field: "category", message: "Choose a category to continue." });
    }
    let subjErr = "";
    if (subj.length < 5) {
      subjErr = "Subject must be at least 5 characters. Add a short summary.";
      errors.push({ field: "subject", message: subjErr });
    } else if (subj.length > 80) {
      subjErr = "Subject must be 80 characters or fewer. Shorten it slightly.";
      errors.push({ field: "subject", message: subjErr });
    }

    let descErr = "";
    if (desc.length < 20) {
      descErr = `Description must be at least 20 characters (${Math.max(0, 20 - desc.length)} more needed).`;
      errors.push({ field: "description", message: descErr });
    } else if (desc.length > 1000) {
      descErr = "Description must be 1,000 characters or fewer.";
      errors.push({ field: "description", message: descErr });
    }

    let disabledReason = "";
    if (!formState.category) disabledReason = "Choose a category above to continue.";
    else if (subjErr) disabledReason = "Enter a subject (5 to 80 characters).";
    else if (descErr) disabledReason = "Add a description (at least 20 characters).";

    return {
      valid: errors.length === 0,
      errors,
      subjErr,
      descErr,
      disabledReason,
    };
  };

  const findDuplicateTicket = () => {
    if (!store || !formState.relatedRef) return null;
    return (
      store
        .getTickets()
        .find((t) => t.relatedReference === formState.relatedRef && t.status !== "Resolved") || null
    );
  };

  const getSuggestedArticles = (query) => {
    const q = String(query || "").trim().toLowerCase();
    if (!help || q.length < 3) return [];
    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    if (!words.length) return [];
    return help
      .getAll()
      .map((a) => {
        const hay = `${a.title} ${a.summary} ${(a.keywords || []).join(" ")}`.toLowerCase();
        const hits = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
        return { a, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((x, y) => y.hits - x.hits)
      .slice(0, 3)
      .map((x) => x.a);
  };

  const handleFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    fileError = "";

    for (const file of incoming) {
      if (formState.attachments.length >= MAX_FILES) {
        fileError = `Maximum is ${MAX_FILES} files. Remove a file before adding another.`;
        break;
      }
      const typeOk =
        ALLOWED_MIME.has(file.type) ||
        /\.(png|jpe?g|pdf)$/i.test(file.name || "");
      if (!typeOk) {
        fileError = `Unsupported file type (${file.name}). Choose a PNG, JPG or PDF file.`;
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        fileError = `File is too large (${formatBytesMb(file.size)}). Maximum is 5 MB. Choose a smaller file.`;
        continue;
      }

      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const isImage = file.type.startsWith("image/") || /\.(png|jpe?g)$/i.test(file.name || "");
      const thumbUrl = isImage && typeof URL !== "undefined" && URL.createObjectURL ? URL.createObjectURL(file) : "";
      const item = {
        id,
        name: file.name,
        size: file.size,
        type: file.type || (isImage ? "image/png" : "application/pdf"),
        thumbUrl,
        progress: 18,
      };
      formState.attachments.push(item);

      // Simulated upload progress bar (H1)
      window.setTimeout(() => {
        item.progress = 68;
        const fill = drawerEls.bodyEl && drawerEls.bodyEl.querySelector(`[data-file-fill="${id}"]`);
        if (fill) fill.style.width = "68%";
      }, 180);
      window.setTimeout(() => {
        item.progress = 100;
        const fill = drawerEls.bodyEl && drawerEls.bodyEl.querySelector(`[data-file-fill="${id}"]`);
        if (fill) fill.style.width = "100%";
      }, 420);
    }

    render();
  };

  const syncLiveFields = () => {
    if (!drawerEls.bodyEl || !formState) return;
    const v = validate();

    // Counters
    const subjCount = drawerEls.bodyEl.querySelector("[data-subj-count]");
    if (subjCount) subjCount.textContent = `${formState.subject.length}/80`;
    const descCount = drawerEls.bodyEl.querySelector("[data-desc-count]");
    if (descCount) descCount.textContent = `${formState.description.length}/1,000`;

    // Field error display (pristine until blur or failed Submit)
    const showSubjErr = Boolean(v.subjErr && (touched.subject || submitAttempted));
    const showDescErr = Boolean(v.descErr && (touched.description || submitAttempted));

    const subjEl = drawerEls.bodyEl.querySelector("[data-nr-subject]");
    const subjErrEl = drawerEls.bodyEl.querySelector("[data-nr-subj-err]");
    if (subjEl) subjEl.setAttribute("aria-invalid", String(showSubjErr));
    if (subjErrEl) {
      subjErrEl.hidden = !showSubjErr;
      subjErrEl.textContent = showSubjErr ? v.subjErr : "";
    }

    const descEl = drawerEls.bodyEl.querySelector("[data-nr-desc]");
    const descErrEl = drawerEls.bodyEl.querySelector("[data-nr-desc-err]");
    if (descEl) descEl.setAttribute("aria-invalid", String(showDescErr));
    if (descErrEl) {
      descErrEl.hidden = !showDescErr;
      descErrEl.textContent = showDescErr ? v.descErr : "";
    }

    // Safety notice (calm, non-blocking)
    const safetyBanner = drawerEls.bodyEl.querySelector("[data-nr-safety]");
    const needsSafety =
      formState.category === "Something looks suspicious" ||
      SAFETY_RE.test(`${formState.subject} ${formState.description}`);
    if (safetyBanner) safetyBanner.hidden = !needsSafety;

    // Suggested articles under Subject
    const sugBox = drawerEls.bodyEl.querySelector("[data-nr-suggest]");
    if (sugBox) {
      const matches = getSuggestedArticles(formState.subject);
      if (!matches.length) {
        sugBox.hidden = true;
        sugBox.innerHTML = "";
      } else {
        sugBox.hidden = false;
        sugBox.innerHTML = `
          <span class="sup-suggest-box__title">These might answer it</span>
          ${matches
            .map(
              (a) => `
                <button type="button" class="btn-link" style="justify-content:flex-start; min-height:32px; padding-left:0;" data-nr-open-article="${escapeHtml(a.id)}">
                  <span>${escapeHtml(a.title)}</span>
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
                </button>
              `
            )
            .join("")}
        `;
        sugBox.querySelectorAll("[data-nr-open-article]").forEach((btn) => {
          btn.addEventListener("click", () => {
            saveDraftNow(false);
            if (callbacks.onPreviewArticle) {
              callbacks.onPreviewArticle(btn.getAttribute("data-nr-open-article"));
            }
          });
        });
      }
    }

    // Submit button & visible disabled reason
    const submitBtn = drawerEls.footerEl && drawerEls.footerEl.querySelector("[data-nr-submit]");
    const reasonEl = drawerEls.footerEl && drawerEls.footerEl.querySelector("[data-nr-reason]");
    if (submitBtn) submitBtn.disabled = !v.valid || submitting;
    if (reasonEl) {
      reasonEl.textContent = v.valid ? "Ctrl+Enter to send" : v.disabledReason;
    }
  };

  const executeSubmit = () => {
    const v = validate();
    submitAttempted = true;
    if (!v.valid) {
      render();
      const summary = drawerEls.bodyEl && drawerEls.bodyEl.querySelector("[data-nr-error-summary]");
      if (summary) summary.focus();
      return;
    }

    if (submitting) return;
    submitting = true;
    sendError = "";
    render();

    const payload = {
      idempotencyKey: formState.idempotencyKey,
      category: formState.category,
      subject: formState.subject.trim(),
      message: formState.description.trim(),
      relatedReference: MONEY_CATEGORIES.has(formState.category) ? formState.relatedRef : "",
      preferredContact: formState.preferredContact,
      attachments: formState.attachments.map((f) => ({
        name: f.name,
        size: f.size,
        type: f.type,
      })),
    };

    window.setTimeout(() => {
      if (!navigator.onLine) {
        submitting = false;
        queuedOffline = true;
        try {
          const prev = JSON.parse(sessionStorage.getItem(QUEUE_KEY) || "[]");
          prev.push(payload);
          sessionStorage.setItem(QUEUE_KEY, JSON.stringify(prev));
        } catch {
          // Ignore
        }
        clearDraft();
        render();
        return;
      }

      if (isSendFailDebug()) {
        submitting = false;
        sendError = "Couldn't send. Your message is saved.";
        render();
        return;
      }

      const created = store ? store.addTicket(payload) : null;
      submitting = false;
      if (created) {
        completedTicket = created;
        clearDraft();
        if (callbacks.onTicketCreated) callbacks.onTicketCreated(created);
      } else {
        sendError = "Couldn't send. Your message is saved.";
      }
      render();
    }, 800);
  };

  const renderSuccess = () => {
    const t = completedTicket;
    if (drawerEls.titleEl) drawerEls.titleEl.textContent = "Request sent";
    if (drawerEls.bodyEl) {
      drawerEls.bodyEl.innerHTML = `
        <div class="sup-success-state" aria-live="polite" data-heuristic="H1">
          <span class="sup-success-icon" aria-hidden="true">
            <svg class="icon icon--lg" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>
          </span>
          <h3 style="font-family:var(--font-display); font-size:1.25rem; font-weight:600; color:var(--color-text);">Request sent</h3>
          <p class="text-muted" style="font-size:var(--type-body-s);">Typically replies within 2 hours</p>
          <div style="display:inline-flex; align-items:center; gap:8px; padding:8px 12px; border-radius:var(--radius-md); background-color:var(--color-s2);">
            <span class="code" style="color:var(--color-text);">${escapeHtml(t.reference)}</span>
            <button type="button" class="btn-link" style="min-height:28px; padding:0 8px;" data-nr-copy-ref data-heuristic="H7">Copy</button>
          </div>
          <p class="text-muted" style="font-size:0.75rem;">${escapeHtml(t.subject)}</p>
        </div>
      `;
      const copyBtn = drawerEls.bodyEl.querySelector("[data-nr-copy-ref]");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(t.reference).catch(() => {});
          }
          if (ui && ui.toast) {
            ui.toast.show({
              title: "Reference copied",
              message: `${t.reference} copied to clipboard.`,
              variant: "accent",
              duration: 2400,
            });
          }
        });
      }
    }
    if (drawerEls.footerEl) {
      drawerEls.footerEl.innerHTML = `
        <button type="button" class="btn btn--secondary" data-nr-view-ticket>View request</button>
        <button type="button" class="btn btn--primary" data-nr-done>Done</button>
      `;
      const viewBtn = drawerEls.footerEl.querySelector("[data-nr-view-ticket]");
      const doneBtn = drawerEls.footerEl.querySelector("[data-nr-done]");
      if (viewBtn && callbacks.onViewTicket) viewBtn.addEventListener("click", () => callbacks.onViewTicket(t.id));
      if (doneBtn && callbacks.onCloseForce) doneBtn.addEventListener("click", () => callbacks.onCloseForce());
    }
  };

  const renderQueued = () => {
    if (drawerEls.titleEl) drawerEls.titleEl.textContent = "Queued to send";
    if (drawerEls.bodyEl) {
      drawerEls.bodyEl.innerHTML = `
        <div class="alert-banner" role="status" data-heuristic="H1">
          <div class="alert-banner__body">
            <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>
            </svg>
            <span>You're offline. We'll send this when you're back.</span>
          </div>
        </div>
      `;
    }
    if (drawerEls.footerEl) {
      drawerEls.footerEl.innerHTML = `
        <button type="button" class="btn btn--primary" data-nr-done>Done</button>
      `;
      const doneBtn = drawerEls.footerEl.querySelector("[data-nr-done]");
      if (doneBtn && callbacks.onCloseForce) doneBtn.addEventListener("click", () => callbacks.onCloseForce());
    }
  };

  const render = () => {
    if (!formState || !drawerEls.bodyEl) return;
    if (completedTicket) {
      renderSuccess();
      return;
    }
    if (queuedOffline) {
      renderQueued();
      return;
    }

    if (drawerEls.titleEl) drawerEls.titleEl.textContent = "New support request";

    const v = validate();
    const showStepB = Boolean(formState.category);
    const showTxPicker = MONEY_CATEGORIES.has(formState.category);
    const allTxs = store ? store.getTransactions() : [];
    const recentTxs = allTxs.slice(0, 8);
    if (formState.relatedRef && !recentTxs.some((t) => t.ref === formState.relatedRef)) {
      const matched = allTxs.find((t) => t.ref === formState.relatedRef);
      if (matched) recentTxs.unshift(matched);
    }
    const dupTicket = showTxPicker ? findDuplicateTicket() : null;
    const isOfflineNow = !navigator.onLine;
    const needsSafety =
      formState.category === "Something looks suspicious" ||
      SAFETY_RE.test(`${formState.subject} ${formState.description}`);

    drawerEls.bodyEl.innerHTML = `
      <form id="sup-new-req-form" class="sup-req-form" novalidate data-heuristic="H4">
        ${
          isOfflineNow
            ? `
              <div class="alert-banner" role="status" data-heuristic="H1">
                <div class="alert-banner__body">
                  <span>You're offline. We'll send this when you're back.</span>
                </div>
              </div>
            `
            : ""
        }

        ${
          sendError
            ? `
              <div class="alert-banner" role="alert" data-heuristic="H9">
                <div class="alert-banner__body">
                  <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>
                  </svg>
                  <span>${escapeHtml(sendError)}</span>
                </div>
                <button type="button" class="btn btn--secondary btn--sm" data-nr-retry>Retry</button>
              </div>
            `
            : ""
        }

        ${
          submitAttempted && !v.valid
            ? `
              <div class="sup-error-summary" role="alert" tabindex="-1" data-nr-error-summary data-heuristic="H9">
                <strong>Please fix the following before sending:</strong>
                <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:3px;">
                  ${v.errors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join("")}
                </ul>
              </div>
            `
            : ""
        }

        <!-- Step A: Plain-Language Categories (H2, H6, H8) -->
        <fieldset style="border:none; margin:0; padding:0; display:flex; flex-direction:column; gap:8px;" data-heuristic="H8">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <legend style="font-size:var(--type-body-s); font-weight:600; color:var(--color-text);">What do you need help with?</legend>
            <span class="sup-draft-pill" data-sup-draft-pill data-heuristic="H1">${escapeHtml(draftSavedText)}</span>
          </div>
          <div class="sup-cat-grid" role="radiogroup" aria-label="What do you need help with?" data-heuristic="H2">
            ${SUPPORT_CATEGORIES.map(
              (cat) => `
                <label class="sup-cat-option${formState.category === cat ? " is-selected" : ""}">
                  <input
                    type="radio"
                    name="sup-category"
                    value="${escapeHtml(cat)}"
                    ${formState.category === cat ? "checked" : ""}
                    data-nr-cat
                  >
                  <span>${escapeHtml(cat)}</span>
                </label>
              `
            ).join("")}
          </div>
        </fieldset>

        ${
          showStepB
            ? `
              <div class="sup-progressive-body" data-nr-step-b>
                <!-- Calm Safety Notice (never blocks sending) -->
                <div class="alert-banner" role="status" data-nr-safety ${needsSafety ? "" : "hidden"}>
                  <div class="alert-banner__body">
                    <svg class="icon icon--sm alert-banner__icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3 2 20h20L12 3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>
                    </svg>
                    <span>
                      If you think someone has access to your account: change your password now, then send this request.
                      <a href="./profile.html#security" class="btn-link" style="min-height:24px; padding:0 4px; display:inline-flex;">Profile security</a>
                    </span>
                  </div>
                </div>

                ${
                  showTxPicker
                    ? `
                      <!-- Related Transaction Picker (Last 8 — H6) -->
                      <div class="field" data-heuristic="H6">
                        <span class="field__label">
                          <span>Related transaction (optional)</span>
                        </span>
                        <div class="sr-only" aria-live="polite" data-nr-tx-live>${escapeHtml(txAnnouncement)}</div>
                        <div class="sup-tx-list" role="radiogroup" aria-label="Related transaction">
                          <button
                            type="button"
                            class="sup-tx-option"
                            role="radio"
                            aria-checked="${!formState.relatedRef}"
                            data-nr-tx=""
                          >
                            <span class="sup-tx-option__left">
                              <span class="sup-tx-option__title">Not about a specific transaction</span>
                            </span>
                          </button>
                          ${recentTxs
                            .map((tx) => {
                              const num = Number(tx.amount) || 0;
                              const sign = num >= 0 ? "+" : "-";
                              const amtText = `${sign}${tx.currency} ${fmt(Math.abs(num), tx.currency)}`;
                              return `
                                <button
                                  type="button"
                                  class="sup-tx-option"
                                  role="radio"
                                  aria-checked="${formState.relatedRef === tx.ref}"
                                  data-nr-tx="${escapeHtml(tx.ref)}"
                                >
                                  <span class="sup-tx-option__left">
                                    <span class="sup-tx-option__icon">${txTypeIcon(tx.type)}</span>
                                    <span class="sup-tx-option__meta">
                                      <span class="sup-tx-option__title">${escapeHtml(tx.counterparty || tx.type)}</span>
                                      <span class="code" style="font-size:0.75rem; color:var(--color-text-muted);">${escapeHtml(tx.ref)}</span>
                                    </span>
                                  </span>
                                  <span class="sup-tx-option__right">
                                    <span class="num" style="font-size:var(--type-caption); font-weight:600;">${escapeHtml(amtText)}</span>
                                    ${txChipHtml(tx.status)}
                                  </span>
                                </button>
                              `;
                            })
                            .join("")}
                        </div>
                      </div>

                      ${
                        dupTicket
                          ? `
                            <div class="alert-banner" role="status" data-heuristic="H5">
                              <div class="alert-banner__body">
                                <span>
                                  You already have an open request about <span class="code">${escapeHtml(formState.relatedRef)}</span>
                                  (<span class="code">${escapeHtml(dupTicket.reference)}</span>).
                                  <button type="button" class="btn-link" style="min-height:24px; padding:0 4px; display:inline-flex;" data-nr-open-dup="${escapeHtml(dupTicket.id)}">Open it</button>
                                  or continue anyway.
                                </span>
                              </div>
                            </div>
                          `
                          : ""
                      }
                    `
                    : ""
                }

                <!-- Subject + Live Counter + Suggested Articles -->
                <div class="field">
                  <label for="nr-subject" class="field__label">
                    <span>Subject</span>
                    <span class="num text-muted" style="font-size:0.75rem;" data-subj-count>${formState.subject.length}/80</span>
                  </label>
                  <input
                    id="nr-subject"
                    type="text"
                    class="input"
                    maxlength="80"
                    placeholder="Short summary (5 to 80 characters)"
                    value="${escapeHtml(formState.subject)}"
                    aria-describedby="nr-subj-err"
                    data-nr-subject
                  >
                  <p id="nr-subj-err" class="field__feedback field__feedback--error" role="alert" data-nr-subj-err hidden></p>
                  <div class="sup-suggest-box" data-nr-suggest data-heuristic="H6" hidden></div>
                </div>

                <!-- Description + Live Counter (auto-grows to 8 lines) -->
                <div class="field">
                  <label for="nr-desc" class="field__label">
                    <span>Description</span>
                    <span class="num text-muted" style="font-size:0.75rem;" data-desc-count>${formState.description.length}/1,000</span>
                  </label>
                  <textarea
                    id="nr-desc"
                    class="input"
                    rows="3"
                    maxlength="1000"
                    style="min-height:84px; max-height:210px; padding-top:10px; resize:none; overflow-y:auto;"
                    placeholder="Tell us what happened (at least 20 characters)…"
                    aria-describedby="nr-desc-err"
                    data-nr-desc
                  >${escapeHtml(formState.description)}</textarea>
                  <p id="nr-desc-err" class="field__feedback field__feedback--error" role="alert" data-nr-desc-err hidden></p>
                </div>

                <!-- Preferred Contact (H10) -->
                <div class="field" data-heuristic="H10">
                  <span class="field__label"><span>Preferred contact</span></span>
                  <div class="segmented" role="group" aria-label="Preferred contact method">
                    <button type="button" class="segmented__btn" aria-pressed="${formState.preferredContact === "app"}" data-nr-contact="app">In the app</button>
                    <button type="button" class="segmented__btn" aria-pressed="${formState.preferredContact === "email"}" data-nr-contact="email">Email</button>
                  </div>
                  <p class="text-muted" style="font-size:0.75rem;">
                    ${formState.preferredContact === "email" ? "We'll send a copy of replies to your signed-in email address." : "Replies appear directly in My requests with an unread badge."}
                  </p>
                </div>

                <!-- Attachments Dropzone (Rules BEFORE choosing — H5, H1, H3, H9) -->
                <div class="field" data-heuristic="H5">
                  <span class="field__label">
                    <span>Attachments (optional)</span>
                    <span class="text-muted" style="font-size:0.75rem;">PNG, JPG or PDF &middot; up to 5 MB each &middot; up to 3 files</span>
                  </span>
                  <div class="sup-dropzone" data-nr-dropzone>
                    <p class="text-muted" style="font-size:var(--type-caption);">Drag and drop files here, or</p>
                    <button type="button" class="btn btn--secondary btn--sm" data-nr-choose-files>Choose files</button>
                    <input type="file" accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf" multiple hidden data-nr-file-input>
                  </div>
                  <p class="field__feedback field__feedback--error" role="alert" data-nr-file-err data-heuristic="H9" ${fileError ? "" : "hidden"}>${escapeHtml(fileError)}</p>

                  ${
                    formState.attachments.length
                      ? `
                        <div class="sup-file-list" data-heuristic="H1">
                          ${formState.attachments
                            .map(
                              (f) => `
                                <div class="sup-file-item">
                                  <div class="sup-file-item__left">
                                    ${
                                      safeUrl(f.thumbUrl)
                                        ? `<img class="sup-file-thumb" src="${escapeHtml(safeUrl(f.thumbUrl))}" alt="">`
                                        : `<span class="sup-file-thumb" aria-hidden="true"><svg class="icon icon--sm" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></span>`
                                    }
                                    <div style="min-width:0; flex:1;">
                                      <div style="font-size:var(--type-caption); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(f.name)}</div>
                                      <div class="text-muted num" style="font-size:0.7rem;">${escapeHtml(formatBytesMb(f.size))}</div>
                                      <div class="sup-file-progress" aria-label="Upload progress">
                                        <div class="sup-file-progress__fill" data-file-fill="${escapeHtml(f.id)}" style="width:${f.progress}%;"></div>
                                      </div>
                                    </div>
                                  </div>
                                  <button type="button" class="btn-link" style="color:var(--color-text-muted);" aria-label="Remove ${escapeHtml(f.name)}" data-nr-remove-file="${escapeHtml(f.id)}" data-heuristic="H3">Remove</button>
                                </div>
                              `
                            )
                            .join("")}
                        </div>
                      `
                      : ""
                  }
                </div>
              </div>
            `
            : ""
        }
      </form>
    `;

    if (drawerEls.footerEl) {
      drawerEls.footerEl.innerHTML = `
        <div class="sup-drawer-foot-stack">
          <div class="sup-drawer-foot-row">
            <button type="button" class="btn btn--ghost" data-nr-cancel data-heuristic="H3">Cancel</button>
            <button type="submit" form="sup-new-req-form" class="btn btn--primary" data-nr-submit data-heuristic="H5" ${!v.valid || submitting ? "disabled" : ""}>
              ${submitting ? `<span class="spinner" aria-hidden="true"></span><span>Sending&hellip;</span>` : `<span>Send request</span>`}
            </button>
          </div>
          <span class="text-muted" style="font-size:0.75rem; text-align:right;" data-nr-reason>${escapeHtml(v.valid ? "Ctrl+Enter to send" : v.disabledReason)}</span>
        </div>
      `;
      const cancelBtn = drawerEls.footerEl.querySelector("[data-nr-cancel]");
      if (cancelBtn && callbacks.onRequestClose) cancelBtn.addEventListener("click", () => callbacks.onRequestClose());
    }

    bindEvents();
    syncLiveFields();
  };

  const bindEvents = () => {
    const body = drawerEls.bodyEl;
    if (!body) return;

    const form = body.querySelector("#sup-new-req-form");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        executeSubmit();
      });
      form.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          executeSubmit();
        }
      });
    }

    body.querySelectorAll("[data-nr-cat]").forEach((radio) => {
      radio.addEventListener("change", () => {
        formState.category = radio.value;
        if (store) store.updatePreferences({ lastSupportCategory: formState.category });
        saveDraftNow(true);
        render();
      });
    });

    body.querySelectorAll("[data-nr-tx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        formState.relatedRef = btn.getAttribute("data-nr-tx") || "";
        txAnnouncement = formState.relatedRef
          ? `Selected transaction ${formState.relatedRef}`
          : "Selected not about a specific transaction";
        saveDraftNow(true);
        render();
      });
    });

    const dupBtn = body.querySelector("[data-nr-open-dup]");
    if (dupBtn && callbacks.onViewTicket) {
      dupBtn.addEventListener("click", () => callbacks.onViewTicket(dupBtn.getAttribute("data-nr-open-dup")));
    }

    const subjEl = body.querySelector("[data-nr-subject]");
    if (subjEl) {
      subjEl.addEventListener("input", () => {
        formState.subject = subjEl.value;
        saveDraftNow(true);
        syncLiveFields();
      });
      subjEl.addEventListener("blur", () => {
        touched.subject = true;
        syncLiveFields();
      });
    }

    const descEl = body.querySelector("[data-nr-desc]");
    if (descEl) {
      const autoGrow = () => {
        descEl.style.height = "auto";
        descEl.style.height = `${Math.min(210, Math.max(84, descEl.scrollHeight))}px`;
      };
      autoGrow();
      descEl.addEventListener("input", () => {
        formState.description = descEl.value;
        autoGrow();
        saveDraftNow(true);
        syncLiveFields();
      });
      descEl.addEventListener("blur", () => {
        touched.description = true;
        syncLiveFields();
      });
    }

    body.querySelectorAll("[data-nr-contact]").forEach((btn) => {
      btn.addEventListener("click", () => {
        formState.preferredContact = btn.getAttribute("data-nr-contact");
        saveDraftNow(true);
        render();
      });
    });

    const fileInput = body.querySelector("[data-nr-file-input]");
    const chooseBtn = body.querySelector("[data-nr-choose-files]");
    const dropzone = body.querySelector("[data-nr-dropzone]");
    if (chooseBtn && fileInput) {
      chooseBtn.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", () => {
        handleFiles(fileInput.files);
        fileInput.value = "";
      });
    }
    if (dropzone) {
      dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("is-dragover");
      });
      dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
      dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("is-dragover");
        if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
      });
    }

    body.querySelectorAll("[data-nr-remove-file]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-nr-remove-file");
        const idx = formState.attachments.findIndex((f) => f.id === id);
        if (idx === -1) return;
        const [removed] = formState.attachments.splice(idx, 1);
        lastRemovedFile = removed;
        render();
        if (ui && ui.toast) {
          ui.toast.show({
            title: "Attachment removed",
            message: `${removed.name} removed.`,
            variant: "neutral",
            duration: 6000,
            actionLabel: "Undo",
            onAction: () => {
              if (lastRemovedFile && formState && formState.attachments.length < MAX_FILES) {
                formState.attachments.push(lastRemovedFile);
                lastRemovedFile = null;
                render();
              }
            },
          });
        }
      });
    });

    const retryBtn = body.querySelector("[data-nr-retry]");
    if (retryBtn) {
      retryBtn.addEventListener("click", () => {
        sendError = "";
        executeSubmit();
      });
    }
  };

  return {
    open(prefill = {}) {
      initState(prefill);
      render();
    },
    resume() {
      render();
    },
    isDirty() {
      if (!formState || completedTicket || queuedOffline) return false;
      return Boolean(
        (formState.subject && formState.subject.trim()) ||
          (formState.description && formState.description.trim()) ||
          formState.attachments.length > 0
      );
    },
    saveDraft() {
      saveDraftNow(true);
    },
    discardDraft() {
      clearDraft();
      formState = null;
    },
  };
}
