/* ==========================================================================
   Xionex Shared Xionex ID & Pay URI Module (/js/shared/xid.js)
   - Format: "XNX-DDDD-DDDD" (8 digits; 8th digit is a Luhn check digit over first 7)
   - Functions: generateXid(existingIds), isValidXid(str), normalizeXid(str),
     formatXid(str), maskEmail(email), buildPayUri(opts), parsePayUri(str)
   - Self-tests run automatically in console when ?debug=tests is present
   - Attaches to window.Xionex.xid for classic scripts (store.js, auth.js, app.js)
   ========================================================================== */

const ALLOWED_CURRENCIES = new Set(["USD", "PKR", "AED", "SAR", "GBP", "EUR", "CAD"]);

export function computeLuhnCheckDigit(sevenDigits) {
  const s = String(sevenDigits || "").replace(/\D/g, "");
  if (s.length !== 7) return null;
  let sum = 0;
  // Standard Luhn from right to left; rightmost of 7 digits is adjacent to check digit (weight 2)
  for (let i = 0; i < 7; i += 1) {
    let d = Number(s[6 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

export function formatXid(raw) {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (digits.length !== 8) return "";
  return `XNX-${digits.slice(0, 4)}-${digits.slice(4, 8)}`;
}

export function normalizeXid(str) {
  const cleaned = String(str || "").trim().toUpperCase();
  if (!cleaned) return "";
  const m = /^(?:XNX[\s-]*)?(\d{4})[\s-]*(\d{4})$/.exec(cleaned);
  if (!m) return "";
  return `XNX-${m[1]}-${m[2]}`;
}

export function isValidXid(str) {
  const norm = normalizeXid(str);
  if (!norm) return false;
  const digits = norm.replace(/\D/g, "");
  if (digits.length !== 8) return false;
  const expected = computeLuhnCheckDigit(digits.slice(0, 7));
  return Number(digits[7]) === expected;
}

export function generateXid(existingIds = []) {
  const existing = new Set(
    Array.from(existingIds || [])
      .map((id) => normalizeXid(id))
      .filter(Boolean)
  );
  for (let attempt = 0; attempt < 200; attempt += 1) {
    let seven = "";
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(7);
      crypto.getRandomValues(buf);
      for (let i = 0; i < 7; i += 1) {
        seven += String(buf[i] % 10);
      }
    } else {
      for (let i = 0; i < 7; i += 1) {
        seven += String(Math.floor(Math.random() * 10));
      }
    }
    // Avoid leading 0000 for readability
    if (seven.startsWith("0000")) seven = `4${seven.slice(1)}`;
    const check = computeLuhnCheckDigit(seven);
    const candidate = formatXid(`${seven}${check}`);
    if (!existing.has(candidate)) return candidate;
  }
  const fallbackSeven = String(Date.now()).slice(-7).padStart(7, "4");
  return formatXid(`${fallbackSeven}${computeLuhnCheckDigit(fallbackSeven)}`);
}

export function maskEmail(raw) {
  const email = String(raw || "").trim();
  const at = email.indexOf("@");
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length <= 2) return `${local[0] || "*"}••@${domain}`;
  return `${local.slice(0, 2)}•••${local.slice(-1)}@${domain}`;
}

export function buildPayUri({ id, cur, amt, note, exp } = {}) {
  const norm = normalizeXid(id);
  if (!norm || !isValidXid(norm)) {
    throw new Error("Invalid Xionex ID for payment URI.");
  }
  const compactId = `XNX-${norm.replace(/\D/g, "")}`;
  const params = new URLSearchParams();
  params.set("id", compactId);
  if (cur && ALLOWED_CURRENCIES.has(String(cur).toUpperCase())) {
    params.set("cur", String(cur).toUpperCase());
  }
  if (amt !== undefined && amt !== null && amt !== "") {
    const n = Number(amt);
    if (Number.isFinite(n) && n > 0) params.set("amt", String(n));
  }
  if (note && String(note).trim()) {
    params.set("note", String(note).trim().slice(0, 140));
  }
  if (exp !== undefined && exp !== null && exp !== "") {
    const ts = Number(exp);
    if (Number.isFinite(ts) && ts > 0) params.set("exp", String(Math.floor(ts)));
  }
  return `xionex://pay?${params.toString()}`;
}

export function parsePayUri(input) {
  const raw = String(input || "").trim();
  if (!raw) {
    return { ok: false, code: "INVALID_SCHEME", message: "Enter a Xionex ID or payment link." };
  }

  // 1. Bare Xionex ID (with or without dashes/spaces, case-insensitive)
  const bareNorm = normalizeXid(raw);
  if (bareNorm) {
    if (!isValidXid(bareNorm)) {
      return { ok: false, code: "BAD_ID", message: "That Xionex ID failed its check digit. Check for a typo." };
    }
    return { ok: true, id: bareNorm, cur: null, amt: null, note: "", exp: null };
  }

  // 2. xionex://pay?... or https?://<origin>/send.html?id=XNX-...
  let urlObj = null;
  const lower = raw.toLowerCase();
  if (lower.startsWith("xionex://pay")) {
    try {
      urlObj = new URL(raw.replace(/^xionex:\/\/pay/i, "https://xionex.local/pay"));
    } catch {
      return { ok: false, code: "INVALID_SCHEME", message: "Malformed xionex:// payment link." };
    }
  } else if (lower.startsWith("http://") || lower.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      if (!parsed.pathname.toLowerCase().endsWith("/send.html") && !parsed.searchParams.get("id")) {
        return { ok: false, code: "INVALID_SCHEME", message: "Unsupported link. Use a Xionex ID or send.html link." };
      }
      urlObj = parsed;
    } catch {
      return { ok: false, code: "INVALID_SCHEME", message: "Malformed URL." };
    }
  } else {
    return { ok: false, code: "INVALID_SCHEME", message: "Unrecognised format. Use XNX-0000-0000 or xionex://pay link." };
  }

  const rawId = urlObj.searchParams.get("id") || "";
  const normId = normalizeXid(rawId);
  if (!normId || !isValidXid(normId)) {
    return { ok: false, code: "BAD_ID", message: "The Xionex ID in this link is invalid." };
  }

  const rawCur = (urlObj.searchParams.get("cur") || "").toUpperCase();
  const cur = rawCur && ALLOWED_CURRENCIES.has(rawCur) ? rawCur : null;

  const rawAmt = urlObj.searchParams.get("amt");
  let amt = null;
  if (rawAmt !== null && rawAmt !== "") {
    const n = Number(rawAmt);
    if (!Number.isFinite(n) || n <= 0 || n > 100000000) {
      return { ok: false, code: "BAD_AMOUNT", message: "The requested amount in this link is invalid." };
    }
    amt = Number(n.toFixed(2));
  }

  const rawExp = urlObj.searchParams.get("exp");
  let exp = null;
  if (rawExp !== null && rawExp !== "") {
    const ts = Number(rawExp);
    if (!Number.isFinite(ts) || ts <= 0) {
      return { ok: false, code: "EXPIRED", message: "This payment link has an invalid expiry." };
    }
    const expMs = ts < 1e12 ? ts * 1000 : ts;
    if (Date.now() > expMs) {
      return { ok: false, code: "EXPIRED", message: "This payment request has expired." };
    }
    exp = ts;
  }

  const note = String(urlObj.searchParams.get("note") || "").trim().slice(0, 80);
  return { ok: true, id: normId, cur, amt, note, exp };
}

export function runXidSelfTests() {
  const results = [];
  const assert = (name, cond) => {
    results.push({ name, pass: Boolean(cond) });
  };

  const id1 = generateXid([]);
  const id2 = generateXid([id1]);
  assert("generateXid produces valid format & check digit", isValidXid(id1));
  assert("generateXid avoids collisions", id1 !== id2 && isValidXid(id2));

  const digits = id1.replace(/\D/g, "");
  const badLast = (Number(digits[7]) + 1) % 10;
  const badId = formatXid(`${digits.slice(0, 7)}${badLast}`);
  assert("isValidXid rejects corrupted check digit", !isValidXid(badId));

  const spaced = `xnx ${digits.slice(0, 4)} ${digits.slice(4)}`;
  assert("normalizeXid handles lowercase & spaces", normalizeXid(spaced) === id1);

  assert("maskEmail masks local part", maskEmail("ayesha.khan@example.com") === "ay•••n@example.com");

  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const uri = buildPayUri({ id: id1, cur: "PKR", amt: 500, note: "Rent", exp: futureExp });
  const parsedUri = parsePayUri(uri);
  assert("buildPayUri -> parsePayUri roundtrip", parsedUri.ok && parsedUri.id === id1 && parsedUri.cur === "PKR" && parsedUri.amt === 500 && parsedUri.note === "Rent");

  const parsedBare = parsePayUri(spaced);
  assert("parsePayUri accepts bare spaced ID", parsedBare.ok && parsedBare.id === id1);

  const parsedHttps = parsePayUri(`https://xionex.app/send.html?id=${id1}&amt=250&cur=USD`);
  assert("parsePayUri accepts https send.html link", parsedHttps.ok && parsedHttps.id === id1 && parsedHttps.amt === 250 && parsedHttps.cur === "USD");

  const parsedExpired = parsePayUri(buildPayUri({ id: id1, cur: "PKR", amt: 100, exp: 1600000000 }));
  assert("parsePayUri rejects expired link", !parsedExpired.ok && parsedExpired.code === "EXPIRED");

  const parsedBadAmt = parsePayUri(`xionex://pay?id=${id1}&amt=-50`);
  assert("parsePayUri rejects bad amount", !parsedBadAmt.ok && parsedBadAmt.code === "BAD_AMOUNT");

  const parsedBadScheme = parsePayUri("ftp://invalid/pay");
  assert("parsePayUri rejects invalid scheme", !parsedBadScheme.ok && parsedBadScheme.code === "INVALID_SCHEME");

  const passed = results.filter((r) => r.pass).length;
  if (typeof console !== "undefined") {
    console.group(`[Xionex XID Self-Tests] ${passed}/${results.length} passed`);
    results.forEach((r) => {
      if (r.pass) console.log(`PASS: ${r.name}`);
      else console.error(`FAIL: ${r.name}`);
    });
    console.groupEnd();
  }
  return { passed, total: results.length, allPassed: passed === results.length, results };
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.xid = {
    computeLuhnCheckDigit,
    generateXid,
    isValidXid,
    normalizeXid,
    formatXid,
    maskEmail,
    buildPayUri,
    parsePayUri,
    runXidSelfTests,
  };
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.getAll("debug").includes("tests")) {
      runXidSelfTests();
    }
  } catch {
    // Ignore
  }
}
