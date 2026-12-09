/* ==========================================================================
   Xionex Dashboard Widget: Hero Balance Card (/js/widgets/hero.js)
   - ONLY frosted-glass surface on the dashboard (.glass-card)
   - Time-of-day greeting with 1 champagne Sora word
   - Total balance across all wallets converted to PKR via rates.js + odometer roll
   - Eye button hide/show toggle (aria-pressed, saved in store.js)
   - Inline SVG portfolio area chart (24h / 7d / 30d) with hover & keyboard crosshair
   - Actions: Add money (modal with validation), Send (disabled if 0), Exchange
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});
  Xionex.widgets = Xionex.widgets || {};

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;")
      .replace(/`/g, "&#96;");
  }

  function isMotionOff() {
    return (
      reducedMotionQuery.matches ||
      document.documentElement.classList.contains("is-motion-paused")
    );
  }

  function getGreetingPrefix() {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 18) return "Good afternoon";
    return "Good evening";
  }

  function getFirstName(session) {
    if (
      session &&
      (session.isDemo ||
        String(session.email || "").toLowerCase() === "demo@xionex.com" ||
        String(session.name || "").trim().toLowerCase() === "demo user")
    ) {
      return "Guest";
    }
    const raw = (session && session.name) || (session && session.email ? session.email.split("@")[0] : "Guest");
    const first = String(raw).trim().split(/\s+/)[0] || "Guest";
    if (first.toLowerCase() === "demo") return "Guest";
    return first.charAt(0).toUpperCase() + first.slice(1);
  }

  function getDisplayCurrency() {
    const prof = Xionex.store && Xionex.store.getProfile ? Xionex.store.getProfile() : null;
    const prefs = Xionex.store && Xionex.store.getPreferences ? Xionex.store.getPreferences() : null;
    const raw =
      (prof && prof.preferences && prof.preferences.displayCurrency) ||
      (prefs && prefs.displayCurrency) ||
      "PKR";
    const code = String(raw || "PKR").toUpperCase();
    if (Xionex.currencies && !Xionex.currencies.get(code)) return "PKR";
    return code;
  }

  function computeTotalInCurrency(targetCur) {
    const cur = targetCur || getDisplayCurrency();
    if (!Xionex.store || !Xionex.rates) return 0;
    const wallets = Xionex.store.getWallets();
    return wallets.reduce((sum, w) => {
      const bal = Number(w.balance) || 0;
      if (bal <= 0) return sum;
      if (w.currency === cur) return sum + bal;
      const rate = Xionex.rates.getRate(w.currency, cur) || 0;
      return sum + bal * rate;
    }, 0);
  }

  /**
   * Renders odometer-style rolling digits inside Sora integer display.
   */
  function renderHeroOdometer(container, intStr, animate) {
    if (!container) return;
    const text = String(intStr);

    if (isMotionOff() || !animate) {
      container.textContent = text;
      container.dataset.odoInt = text;
      return;
    }

    const prev = container.dataset.odoInt || "";
    const chars = Array.from(text);
    const existing = Array.from(container.children);
    const sameShape =
      existing.length === chars.length &&
      chars.every((ch, i) => {
        const isD = ch >= "0" && ch <= "9";
        const nodeD = existing[i].classList.contains("hero-odo__digit");
        if (isD !== nodeD) return false;
        if (!isD && existing[i].textContent !== ch) return false;
        return true;
      });

    if (!sameShape) {
      const frag = document.createDocumentFragment();
      chars.forEach((ch) => {
        if (ch >= "0" && ch <= "9") {
          const wrap = document.createElement("span");
          wrap.className = "hero-odo__digit";
          const strip = document.createElement("span");
          strip.className = "hero-odo__strip";
          for (let d = 0; d <= 9; d += 1) {
            const cell = document.createElement("span");
            cell.textContent = String(d);
            strip.appendChild(cell);
          }
          strip.style.transform = `translateY(-${(Number(ch) * 1.05).toFixed(2)}em)`;
          wrap.appendChild(strip);
          frag.appendChild(wrap);
        } else {
          const sep = document.createElement("span");
          sep.textContent = ch;
          frag.appendChild(sep);
        }
      });
      container.innerHTML = "";
      container.appendChild(frag);
      container.dataset.odoInt = text;

      if (prev && prev !== text) {
        const strips = container.querySelectorAll(".hero-odo__strip");
        const digits = chars.filter((c) => c >= "0" && c <= "9");
        strips.forEach((strip, idx) => {
          const target = Number(digits[idx]);
          const fromD = (target + 9) % 10;
          strip.style.transition = "none";
          strip.style.transform = `translateY(-${(fromD * 1.05).toFixed(2)}em)`;
          void strip.offsetHeight;
          strip.style.transition = "";
          strip.style.transform = `translateY(-${(target * 1.05).toFixed(2)}em)`;
        });
      }
      return;
    }

    chars.forEach((ch, i) => {
      if (ch >= "0" && ch <= "9") {
        const strip = existing[i].querySelector(".hero-odo__strip");
        if (strip) {
          strip.style.transform = `translateY(-${(Number(ch) * 1.05).toFixed(2)}em)`;
        }
      }
    });
    container.dataset.odoInt = text;
  }

  /**
   * Builds realistic trailing portfolio points ending at the current total PKR balance.
   */
  function buildSeries(totalVal, range, displayCur) {
    const targetCur = displayCur || getDisplayCurrency();
    const days = range === "30d" ? 30 : 7;
    const base = Math.max(0, totalVal);
    const txs = Xionex.store ? Xionex.store.getTransactions() : [];
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

    // New account with no transactions: flat empty state
    if (!txs.length) {
      const pts = [];
      for (let i = days - 1; i >= 0; i -= 1) {
        const d = new Date(now - i * dayMs);
        pts.push({ date: d, label: dateFmt.format(d), value: Number(base.toFixed(2)) });
      }
      return pts;
    }

    // Reconstruct historical balance per day by reversing completed/pending tx amounts from today backward
    const currentWallets = Xionex.store ? Xionex.store.getWallets() : [];
    const running = {};
    currentWallets.forEach((w) => { running[w.currency] = Number(w.balance) || 0; });

    const pts = [];
    for (let i = 0; i < days; i += 1) {
      const dayEnd = new Date(now - i * dayMs);
      const dayStartMs = dayEnd.getTime() - dayMs;
      let dayTotal = 0;
      Object.keys(running).forEach((cur) => {
        const r =
          cur === targetCur
            ? 1
            : Xionex.rates
            ? Xionex.rates.getRate(cur, targetCur)
            : null;
        if (r) dayTotal += Math.max(0, running[cur]) * r;
      });
      pts.unshift({
        date: dayEnd,
        label: i === 0 ? "Today" : dateFmt.format(dayEnd),
        value: Number(Math.max(0, dayTotal).toFixed(2)),
      });

      // Reverse transactions that happened on this day to estimate previous day's balance
      txs.forEach((tx) => {
        if (tx.status === "Failed" || tx.status === "Cancelled") return;
        const ts = new Date(tx.createdAt).getTime();
        if (ts > dayStartMs && ts <= dayEnd.getTime()) {
          const amt = Number(tx.amount) || 0;
          if (running[tx.currency] !== undefined) {
            running[tx.currency] -= amt;
          }
          if (tx.type === "Exchange" && tx.meta && tx.meta.to && tx.meta.get) {
            if (running[tx.meta.to] !== undefined) {
              running[tx.meta.to] -= Number(tx.meta.get) || 0;
            }
          }
        }
      });
    }
    return pts;
  }

  /* ------------------------------------------------------------------------
     Shared Add Money Modal Controller
     ------------------------------------------------------------------------ */
  let modalBound = false;
  let onMoneyAddedCallback = null;

  function initAddMoneyModal() {
    if (modalBound) return;
    const backdrop = document.getElementById("add-money-modal");
    const form = backdrop && backdrop.querySelector("[data-add-money-form]");
    const amountInput = backdrop && backdrop.querySelector("[data-add-amount]");
    const walletSelect = backdrop && backdrop.querySelector("[data-add-currency]");
    const errEl = backdrop && backdrop.querySelector("[data-add-error]");
    const errText = backdrop && backdrop.querySelector("[data-add-error-text]");
    const submitBtn = backdrop && backdrop.querySelector("[data-add-submit]");
    const spinner = backdrop && backdrop.querySelector("[data-add-spinner]");
    const submitLabel = backdrop && backdrop.querySelector("[data-add-submit-label]");
    if (!backdrop || !form || !amountInput || !walletSelect) return;

    modalBound = true;
    let submitting = false;

    // Populate wallet select dynamically from js/config/currencies.js
    const currencies = Xionex.currencies ? Xionex.currencies.getAll() : [];
    walletSelect.innerHTML = currencies
      .map((c) => `<option value="${c.code}">${c.code} — ${c.name}</option>`)
      .join("");
    walletSelect.value = "PKR";

    const setError = (msg) => {
      const has = Boolean(msg);
      amountInput.classList.toggle("is-error", has);
      amountInput.setAttribute("aria-invalid", String(has));
      if (errEl) errEl.hidden = !has;
      if (errText) errText.textContent = msg || "";
    };

    const validateAmount = () => {
      const raw = amountInput.value.trim();
      if (!raw || raw === ".") {
        setError("Enter an amount between 1 and 1,000,000.");
        return null;
      }
      const n = Number.parseFloat(raw);
      if (!Number.isFinite(n) || n < 1) {
        setError("Minimum amount is 1. Enter 1 or more.");
        return null;
      }
      if (n > 1000000) {
        setError("Maximum single deposit is 1,000,000.");
        return null;
      }
      setError("");
      return Number(n.toFixed(2));
    };

    amountInput.addEventListener("keydown", (event) => {
      if (["-", "+", "e", "E"].includes(event.key)) event.preventDefault();
    });

    amountInput.addEventListener("input", () => {
      let clean = amountInput.value.replace(/[^0-9.]/g, "");
      const dot = clean.indexOf(".");
      if (dot !== -1) {
        clean = clean.slice(0, dot + 1) + clean.slice(dot + 1).replace(/\./g, "");
        const [a, b] = clean.split(".");
        clean = `${a}.${b.slice(0, 2)}`;
      }
      if (amountInput.value !== clean) amountInput.value = clean;
      if (errEl && !errEl.hidden) validateAmount();
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitting) return;
      const val = validateAmount();
      if (val === null) {
        amountInput.focus();
        return;
      }

      const code = walletSelect.value || "PKR";
      submitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.classList.add("is-loading");
      }
      if (spinner) spinner.hidden = false;
      if (submitLabel) submitLabel.textContent = "Adding money…";

      window.setTimeout(() => {
        const tx = Xionex.store
          ? Xionex.store.deposit({ currency: code, amount: val, note: "Demo wallet top-up" })
          : null;

        submitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.classList.remove("is-loading");
        }
        if (spinner) spinner.hidden = true;
        if (submitLabel) submitLabel.textContent = "Add demo money";

        if (Xionex.ui && Xionex.ui.modal) Xionex.ui.modal.close();
        if (typeof onMoneyAddedCallback === "function") onMoneyAddedCallback();

        if (tx && Xionex.ui && Xionex.ui.toast) {
          const formatted = Xionex.currencies
            ? Xionex.currencies.format(val, code)
            : val.toFixed(2);
          Xionex.ui.toast.show({
            title: "Demo money added",
            message: `${code} ${formatted} added to your wallet (${tx.ref}).`,
            variant: "accent",
            duration: 3800,
          });
        }
      }, 520);
    });
  }

  function openAddMoney(defaultCurrency) {
    initAddMoneyModal();
    const backdrop = document.getElementById("add-money-modal");
    if (!backdrop) return;
    const amountInput = backdrop.querySelector("[data-add-amount]");
    const walletSelect = backdrop.querySelector("[data-add-currency]");
    const errEl = backdrop.querySelector("[data-add-error]");

    if (walletSelect && defaultCurrency && Xionex.currencies && Xionex.currencies.get(defaultCurrency)) {
      walletSelect.value = defaultCurrency;
    }
    if (amountInput) {
      amountInput.value = "500";
      amountInput.classList.remove("is-error");
      amountInput.removeAttribute("aria-invalid");
    }
    if (errEl) errEl.hidden = true;

    if (Xionex.ui && Xionex.ui.modal) {
      Xionex.ui.modal.open(backdrop);
      requestAnimationFrame(() => {
        if (amountInput) {
          amountInput.focus();
          amountInput.select();
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     Mount Hero Widget
     ------------------------------------------------------------------------ */
  function mount(slotEl) {
    if (!slotEl) return;

    initAddMoneyModal();

    let range = "7d";
    let rangeLoading = false;
    let failed = false;
    let loaded = false;
    let activeIdx = null;
    let series = [];
    let shouldAnimateOdo = false;
    let displayedTotal = 0;
    let hasAnimatedInitial = false;
    let countRafId = null;

    const animateBalanceCountUp = (intEl, decEl, targetTotal, displayCur) => {
      const cur = displayCur || getDisplayCurrency();
      if (!intEl) return;
      if (countRafId) {
        window.cancelAnimationFrame(countRafId);
        countRafId = null;
      }

      const writeFormatted = (val) => {
        const formatted = Xionex.currencies
          ? Xionex.currencies.format(val, cur)
          : Number(val || 0).toFixed(2);
        const [iPart, dPart] = formatted.split(".");
        intEl.textContent = iPart;
        intEl.dataset.odoInt = iPart;
        if (decEl) decEl.textContent = `.${dPart || "00"}`;
      };

      const startVal = hasAnimatedInitial ? displayedTotal : 0;
      if (isMotionOff() || targetTotal === startVal) {
        displayedTotal = targetTotal;
        if (targetTotal > 0) hasAnimatedInitial = true;
        writeFormatted(targetTotal);
        return;
      }

      const duration = 700;
      const startTime = performance.now();

      const tick = (now) => {
        const progress = Math.min(1, (now - startTime) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        const currentVal = startVal + (targetTotal - startVal) * eased;
        displayedTotal = currentVal;
        writeFormatted(currentVal);

        if (progress < 1) {
          countRafId = window.requestAnimationFrame(tick);
        } else {
          displayedTotal = targetTotal;
          if (targetTotal > 0) hasAnimatedInitial = true;
          countRafId = null;
          writeFormatted(targetTotal);
        }
      };

      countRafId = window.requestAnimationFrame(tick);
    };

    const renderSkeleton = () => {
      slotEl.innerHTML = `
        <div class="widget-skeleton" aria-busy="true" aria-label="Loading total balance" data-heuristic="H1">
          <span class="skeleton" style="width: 180px; height: 22px;"></span>
          <span class="skeleton" style="width: 110px; height: 12px;"></span>
          <span class="skeleton" style="width: 260px; height: 42px;"></span>
          <span class="skeleton" style="width: 100%; height: 132px;"></span>
          <span class="skeleton" style="width: 280px; height: 38px;"></span>
        </div>
      `;
    };

    const renderError = () => {
      slotEl.innerHTML = `
        <section class="hero-balance-card glass-card" aria-label="Balance error">
          <div class="widget-error" role="alert" data-heuristic="H9">
            <div class="widget-error__top">
              <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9"></circle>
                <path d="M12 8v4"></path>
                <path d="M12 16h.01"></path>
              </svg>
              <span>Couldn't load balance summary.</span>
            </div>
            <p class="widget-error__copy">Your wallets are safe. Retry to recalculate your portfolio total.</p>
            <button type="button" class="btn btn--secondary btn--sm" data-hero-retry>Retry</button>
          </div>
        </section>
      `;
      const retry = slotEl.querySelector("[data-hero-retry]");
      if (retry) {
        retry.addEventListener("click", () => {
          failed = false;
          renderSkeleton();
          window.setTimeout(() => {
            loaded = true;
            renderContent(false);
          }, isMotionOff() ? 0 : 450);
        });
      }
    };

    const drawChart = (animateDraw) => {
      const stage = slotEl.querySelector("[data-chart-stage]");
      const svg = slotEl.querySelector("[data-chart-svg]");
      const tip = slotEl.querySelector("[data-chart-tooltip]");
      const srSummary = slotEl.querySelector("[data-chart-sr]");
      const deltaEl = slotEl.querySelector("[data-chart-delta]");
      if (!stage || !svg) return;

      const displayCur = getDisplayCurrency();
      const total = computeTotalInCurrency(displayCur);
      const hidden = Boolean(Xionex.store && Xionex.store.getPreferences().hideBalance);
      series = buildSeries(total, range, displayCur);

      const W = 560;
      const H = 128;
      const padX = 6;
      const padY = 12;
      const vals = series.map((p) => p.value);
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const span = max - min || Math.max(1, max * 0.1 || 10);

      const pts = series.map((p, i) => {
        const x = padX + (i / (series.length - 1)) * (W - padX * 2);
        const y =
          total === 0
            ? H - padY
            : H - padY - ((p.value - min) / span) * (H - padY * 2);
        return { ...p, x, y };
      });

      const lineD = pts
        .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" ");
      const areaD = `${lineD} L${pts[pts.length - 1].x.toFixed(2)},${H} L${pts[0].x.toFixed(2)},${H} Z`;

      const firstVal = series[0].value;
      const lastVal = series[series.length - 1].value;
      const hasStart = firstVal > 0;
      const pct = hasStart ? ((lastVal - firstVal) / firstVal) * 100 : 0;
      const isUp = pct >= 0;

      if (deltaEl) {
        if (!hasStart) {
          deltaEl.className = "portfolio-chart__delta";
          deltaEl.textContent = "—";
        } else {
          deltaEl.className = `portfolio-chart__delta${isUp ? "" : " portfolio-chart__delta--down"}`;
          deltaEl.textContent = `${isUp ? "▲ +" : "▼ "}${Math.abs(pct).toFixed(2)}% (${range})`;
        }
      }

      if (srSummary) {
        const formattedEnd = hidden
          ? "hidden"
          : `${displayCur} ${Xionex.currencies ? Xionex.currencies.format(lastVal, displayCur) : lastVal.toFixed(2)}`;
        srSummary.textContent = `Portfolio ${range} trend: ${isUp ? "up" : "down"} ${Math.abs(pct).toFixed(2)} percent, current total ${formattedEnd}. Use Left and Right arrow keys to inspect individual timestamps.`;
      }

      svg.innerHTML = `
        <defs>
          <linearGradient id="xionex-portfolio-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#3DDC97" stop-opacity="0.22"></stop>
            <stop offset="100%" stop-color="#3DDC97" stop-opacity="0"></stop>
          </linearGradient>
        </defs>
        <path d="${areaD}" fill="url(#xionex-portfolio-grad)"></path>
        <path
          class="portfolio-chart__path"
          d="${lineD}"
          fill="none"
          stroke="#3DDC97"
          stroke-width="1.75"
          stroke-linecap="round"
          stroke-linejoin="round"
        ></path>
        <line
          data-crosshair-line
          x1="0" y1="0" x2="0" y2="${H}"
          stroke="rgba(230, 211, 163, 0.45)"
          stroke-width="1"
          stroke-dasharray="3 3"
          visibility="hidden"
        ></line>
        <circle
          data-crosshair-dot
          cx="0" cy="0" r="4"
          fill="#3DDC97"
          stroke="#07090C"
          stroke-width="2"
          visibility="hidden"
        ></circle>
      `;

      const pathEl = svg.querySelector(".portfolio-chart__path");
      if (pathEl && animateDraw && !isMotionOff()) {
        const len = pathEl.getTotalLength();
        pathEl.style.strokeDasharray = String(len);
        pathEl.style.strokeDashoffset = String(len);
        void pathEl.getBoundingClientRect();
        pathEl.style.transition =
          "stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1)";
        pathEl.style.strokeDashoffset = "0";
      }

      const lineMark = svg.querySelector("[data-crosshair-line]");
      const dotMark = svg.querySelector("[data-crosshair-dot]");

      const showPoint = (idx) => {
        if (idx === null || idx < 0 || idx >= pts.length) {
          if (lineMark) lineMark.setAttribute("visibility", "hidden");
          if (dotMark) dotMark.setAttribute("visibility", "hidden");
          if (tip) tip.hidden = true;
          return;
        }
        activeIdx = idx;
        const p = pts[idx];
        if (lineMark) {
          lineMark.setAttribute("x1", p.x.toFixed(2));
          lineMark.setAttribute("x2", p.x.toFixed(2));
          lineMark.setAttribute("visibility", "visible");
        }
        if (dotMark) {
          dotMark.setAttribute("cx", p.x.toFixed(2));
          dotMark.setAttribute("cy", p.y.toFixed(2));
          dotMark.setAttribute("visibility", "visible");
        }
        const valStr = hidden
          ? `${displayCur} ••••••`
          : `${displayCur} ${Xionex.currencies ? Xionex.currencies.format(p.value, displayCur) : p.value.toFixed(2)}`;
        if (tip) {
          tip.hidden = false;
          tip.innerHTML = `<span class="portfolio-chart__tooltip-date">${p.label}</span><strong>${valStr}</strong>`;
          const ratio = p.x / W;
          tip.style.left = ratio > 0.62 ? "auto" : `${Math.max(8, Math.round(ratio * 100))}%`;
          tip.style.right = ratio > 0.62 ? "12px" : "auto";
        }
        if (srSummary) {
          srSummary.textContent = `${p.label}: ${valStr}`;
        }
      };

      stage.onpointermove = (event) => {
        const rect = stage.getBoundingClientRect();
        const rel = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
        const idx = Math.round(rel * (pts.length - 1));
        showPoint(idx);
      };

      stage.onpointerleave = () => {
        activeIdx = null;
        showPoint(null);
      };

      stage.onkeydown = (event) => {
        if (event.key === "ArrowRight") {
          event.preventDefault();
          const next = activeIdx === null ? 0 : Math.min(pts.length - 1, activeIdx + 1);
          showPoint(next);
        } else if (event.key === "ArrowLeft") {
          event.preventDefault();
          const prev = activeIdx === null ? pts.length - 1 : Math.max(0, activeIdx - 1);
          showPoint(prev);
        } else if (event.key === "Home") {
          event.preventDefault();
          showPoint(0);
        } else if (event.key === "End") {
          event.preventDefault();
          showPoint(pts.length - 1);
        } else if (event.key === "Escape") {
          activeIdx = null;
          showPoint(null);
        }
      };
    };

    const renderContent = (animateChart) => {
      if (failed) {
        renderError();
        return;
      }
      if (!loaded) return;

      const session = Xionex.store ? Xionex.store.getSession() : null;
      const prefs = Xionex.store ? Xionex.store.getPreferences() : { hideBalance: false };
      const displayCur = getDisplayCurrency();
      const totalDisplay = computeTotalInCurrency(displayCur);
      const hasFunds = totalDisplay > 0;
      const formatted = Xionex.currencies
        ? Xionex.currencies.format(totalDisplay, displayCur, 2)
        : totalDisplay.toFixed(2);
      const [intPart, decPart] = formatted.split(".");

      const eyeOpen =
        '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle>';
      const eyeOff =
        '<path d="M10.6 10.6a2 2 0 1 0 2.8 2.8"></path><path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a18.2 18.2 0 0 1-3.2 4.3"></path><path d="M6.6 6.6A17.8 17.8 0 0 0 2 12s3.5 7 10 7c1.6 0 3.1-.4 4.4-1"></path><path d="M2 2l20 20"></path>';

      const alreadyMounted = Boolean(slotEl.querySelector("[data-hero-card]"));

      if (!alreadyMounted) {
        const greeting = getGreetingPrefix();
        const firstName = getFirstName(session);
        const xid = Xionex.store && Xionex.store.getXionexId ? Xionex.store.getXionexId() : "";

        slotEl.innerHTML = `
          <section class="hero-balance-card glass-card" data-hero-card aria-labelledby="hero-balance-heading">
            <div class="hero-balance__top">
              <h1 id="hero-balance-heading" class="hero-balance__greeting" data-heuristic="H2">
                ${escapeHtml(greeting)}, <em class="serif-em">${escapeHtml(firstName)}</em>
              </h1>
              <div class="hero-balance__badges">
                <div class="xid-chip" data-heuristic="H4" data-tooltip="Your Xionex ID (Shortcut: C)">
                  <span class="xid-chip__code" data-hero-xid data-heuristic="H6">${escapeHtml(xid || "XNX-0000-0000")}</span>
                  <button
                    type="button"
                    class="xid-chip__copy"
                    aria-label="Copy your Xionex ID"
                    data-hero-copy-xid
                    data-heuristic="H1"
                  >
                    <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">
                      <rect x="9" y="9" width="13" height="13" rx="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                  </button>
                </div>
              </div>
            </div>

            <div class="hero-balance__metric">
              <div class="hero-balance__eyebrow-row">
                <span class="eyebrow">Total balance</span>
                <button
                  type="button"
                  class="help-tip-btn"
                  aria-label="What is total balance?"
                  data-hero-total-tip
                  data-tooltip="What is this? Combined value of all seven wallets converted into ${escapeHtml(displayCur)} at the live mid-market rate."
                  data-heuristic="H10"
                >?</button>
              </div>

              <div class="hero-balance__figure-row">
                <div class="hero-balance__amount-wrap" data-heuristic="H1">
                  <span class="hero-balance__currency" data-hero-currency>${escapeHtml(displayCur)}</span>
                  <div class="hero-balance__amount" aria-live="polite">
                    <span class="hero-balance__int hero-odo" data-hero-int></span>
                    <span class="hero-balance__dec" data-hero-dec></span>
                  </div>
                </div>

                <button
                  type="button"
                  class="btn btn--ghost btn--icon hero-balance__eye"
                  aria-label="Hide balance"
                  aria-pressed="false"
                  data-hero-eye
                  data-tooltip="Hide or show balances (Shortcut: B)"
                  data-heuristic="H3"
                >
                  <svg class="icon icon--sm" viewBox="0 0 24 24" aria-hidden="true">${eyeOpen}</svg>
                </button>
              </div>
            </div>

            <!-- Interactive Portfolio Chart -->
            <div class="portfolio-chart">
              <div class="portfolio-chart__bar">
                <div class="portfolio-chart__readout">
                  <span class="portfolio-chart__delta" data-chart-delta></span>
                </div>

                <div class="segmented" role="group" aria-label="Chart time range" data-heuristic="H4">
                  <button type="button" class="segmented__btn" data-chart-range="7d" aria-pressed="true">7d</button>
                  <button type="button" class="segmented__btn" data-chart-range="30d" aria-pressed="false">30d</button>
                </div>
              </div>

              <div
                class="portfolio-chart__stage"
                tabindex="0"
                role="region"
                aria-label="Portfolio value chart. Press Left and Right arrows to inspect points."
                data-chart-stage
                data-heuristic="H7"
              >
                <div class="portfolio-chart__tooltip" data-chart-tooltip hidden></div>
                <svg class="portfolio-chart__svg" viewBox="0 0 560 128" preserveAspectRatio="none" data-chart-svg></svg>
              </div>
              <p class="sr-only" aria-live="polite" data-chart-sr></p>
            </div>

            <!-- Primary & Secondary Actions -->
            <div class="hero-balance__actions">
              <button type="button" class="btn btn--primary" data-hero-add data-heuristic="H2">
                Add money
              </button>
              <button
                type="button"
                class="btn btn--secondary"
                data-hero-send
                data-heuristic="H5"
              >
                Send
              </button>
              <button type="button" class="btn btn--secondary" data-hero-receive data-heuristic="H4">
                Receive
              </button>
              <button type="button" class="btn btn--secondary" data-hero-exchange data-heuristic="H4">
                Exchange
              </button>
              <button type="button" class="btn btn--secondary" data-hero-withdraw data-heuristic="H4">
                Withdraw
              </button>
              <span class="hero-balance__send-note" data-hero-send-note hidden>
                Add money before sending
              </span>
            </div>
          </section>
        `;

        // Bind static events once
        const eyeBtn = slotEl.querySelector("[data-hero-eye]");
        if (eyeBtn) {
          eyeBtn.addEventListener("click", () => {
            if (!Xionex.store) return;
            const cur = Boolean(Xionex.store.getPreferences().hideBalance);
            Xionex.store.updatePreferences({ hideBalance: !cur });
          });
        }

        slotEl.querySelectorAll("[data-chart-range]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const nextRange = btn.getAttribute("data-chart-range");
            if (!nextRange || nextRange === range) return;
            range = nextRange;
            slotEl.querySelectorAll("[data-chart-range]").forEach((b) => {
              b.setAttribute("aria-pressed", String(b === btn));
            });
            drawChart(true);
          });
        });

        const addBtn = slotEl.querySelector("[data-hero-add]");
        if (addBtn) addBtn.addEventListener("click", () => openAddMoney("PKR"));

        const sendBtn = slotEl.querySelector("[data-hero-send]");
        if (sendBtn) {
          sendBtn.addEventListener("click", () => {
            if (sendBtn.disabled) return;
            if (Xionex.app) Xionex.app.navigateTo("./send.html");
          });
        }

        const copyXidBtn = slotEl.querySelector("[data-hero-copy-xid]");
        if (copyXidBtn) {
          copyXidBtn.addEventListener("click", () => {
            const curXid = Xionex.store && Xionex.store.getXionexId ? Xionex.store.getXionexId() : "";
            if (!curXid) return;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(curXid).catch(() => {});
            }
            if (Xionex.ui && Xionex.ui.toast) {
              Xionex.ui.toast.show({
                title: "Copied",
                message: `${curXid} copied to clipboard.`,
                variant: "accent",
                duration: 2400,
              });
            }
          });
        }

        const recvBtn = slotEl.querySelector("[data-hero-receive]");
        if (recvBtn) {
          recvBtn.addEventListener("click", () => {
            if (Xionex.app) Xionex.app.navigateTo("./receive.html");
            else window.location.href = "./receive.html";
          });
        }

        const exchBtn = slotEl.querySelector("[data-hero-exchange]");
        if (exchBtn) {
          exchBtn.addEventListener("click", () => {
            if (Xionex.app) Xionex.app.navigateTo("./exchange.html");
          });
        }

        const wdBtn = slotEl.querySelector("[data-hero-withdraw]");
        if (wdBtn) {
          wdBtn.addEventListener("click", () => {
            if (wdBtn.disabled) return;
            if (Xionex.app) Xionex.app.navigateTo("./withdraw.html");
            else window.location.href = "./withdraw.html";
          });
        }
      }

      // Dynamic updates
      const xidEl = slotEl.querySelector("[data-hero-xid]");
      if (xidEl && Xionex.store && Xionex.store.getXionexId) {
        const latestXid = Xionex.store.getXionexId();
        if (latestXid && xidEl.textContent !== latestXid) {
          xidEl.textContent = latestXid;
        }
      }
      const curEl = slotEl.querySelector("[data-hero-currency]");
      if (curEl) curEl.textContent = displayCur;
      const tipBtn = slotEl.querySelector("[data-hero-total-tip]");
      if (tipBtn) {
        tipBtn.setAttribute(
          "data-tooltip",
          `What is this? Combined value of all seven wallets converted into ${displayCur} at the live mid-market rate.`
        );
      }
      const intEl = slotEl.querySelector("[data-hero-int]");
      const decEl = slotEl.querySelector("[data-hero-dec]");
      const eyeBtn = slotEl.querySelector("[data-hero-eye]");
      const sendBtn = slotEl.querySelector("[data-hero-send]");
      const wdBtn = slotEl.querySelector("[data-hero-withdraw]");
      const sendNote = slotEl.querySelector("[data-hero-send-note]");

      if (prefs.hideBalance) {
        if (countRafId) {
          window.cancelAnimationFrame(countRafId);
          countRafId = null;
        }
        if (intEl) {
          intEl.textContent = "••••••";
          intEl.dataset.odoInt = "";
        }
        if (decEl) decEl.textContent = "";
      } else {
        animateBalanceCountUp(intEl, decEl, totalDisplay, displayCur);
      }
      shouldAnimateOdo = false;

      if (eyeBtn) {
        eyeBtn.setAttribute("aria-pressed", String(Boolean(prefs.hideBalance)));
        eyeBtn.setAttribute(
          "aria-label",
          prefs.hideBalance ? "Show balance" : "Hide balance"
        );
        const svg = eyeBtn.querySelector("svg");
        if (svg) svg.innerHTML = prefs.hideBalance ? eyeOff : eyeOpen;
      }

      if (sendBtn) {
        sendBtn.disabled = !hasFunds;
        if (!hasFunds) {
          sendBtn.setAttribute("data-tooltip", "Add money to any wallet before sending.");
        } else {
          sendBtn.removeAttribute("data-tooltip");
        }
      }
      if (wdBtn) {
        wdBtn.disabled = !hasFunds;
        if (!hasFunds) {
          wdBtn.setAttribute("data-tooltip", "Add money to any wallet before withdrawing.");
        } else {
          wdBtn.removeAttribute("data-tooltip");
        }
      }
      if (sendNote) sendNote.hidden = hasFunds;

      if (!rangeLoading) {
        drawChart(animateChart);
      }
    };

    onMoneyAddedCallback = () => {
      shouldAnimateOdo = true;
    };

    // Initial skeleton -> content
    renderSkeleton();
    window.setTimeout(() => {
      loaded = true;
      renderContent(true);
    }, isMotionOff() ? 0 : 650);

    if (Xionex.store) {
      Xionex.store.subscribe((evt) => {
        if (evt && evt.reason === "transactions") shouldAnimateOdo = true;
        if (loaded && !failed) renderContent(false);
      });
    }

    if (Xionex.rates) {
      Xionex.rates.subscribe(() => {
        if (loaded && !failed) renderContent(false);
      });
    }

    window.addEventListener("xionex:simulate-failure", (event) => {
      if (event.detail && event.detail.widget === "hero") {
        failed = true;
        renderError();
      }
    });
  }

  Xionex.widgets.hero = {
    mount,
    openAddMoney,
  };
})(window);
