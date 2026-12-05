/* ==========================================================================
   Xionex Send Money Validators (/js/send/validators.js — ES Module)
   - IBAN mod-97 checksum validation + country-specific length guidance
   - Auto-detecting Email or Phone validator + +92 3XX XXXXXXX formatter
   - Self-transfer detection (blocks sending to own account -> Exchange link)
   - Amount, balance, per-transfer & daily limit validation
   ========================================================================== */

export const COUNTRIES = [
  { code: "PK", name: "Pakistan", currency: "PKR", usesIban: true, ibanLength: 24 },
  { code: "AE", name: "United Arab Emirates", currency: "AED", usesIban: true, ibanLength: 23 },
  { code: "SA", name: "Saudi Arabia", currency: "SAR", usesIban: true, ibanLength: 24 },
  { code: "GB", name: "United Kingdom", currency: "GBP", usesIban: true, ibanLength: 22 },
  { code: "DE", name: "Germany", currency: "EUR", usesIban: true, ibanLength: 22 },
  { code: "FR", name: "France", currency: "EUR", usesIban: true, ibanLength: 27 },
  { code: "US", name: "United States", currency: "USD", usesIban: false, ibanLength: 0 },
  { code: "CA", name: "Canada", currency: "CAD", usesIban: false, ibanLength: 0 },
];

export function getCountry(code) {
  return COUNTRIES.find((c) => c.code === code) || COUNTRIES[0];
}

export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return "XN";
}

export function normalizeIban(value) {
  return String(value || "").replace(/\s+/g, "").toUpperCase();
}

/**
 * ISO 13616 mod-97 IBAN checksum validation (piecewise to avoid BigInt overflow).
 */
export function isValidIbanChecksum(iban) {
  const clean = normalizeIban(iban);
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(clean)) return false;
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const ch = rearranged[i];
    const digits = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (let j = 0; j < digits.length; j += 1) {
      remainder = (remainder * 10 + Number(digits[j])) % 97;
    }
  }
  return remainder === 1;
}

export function validateBankAccount(rawValue, countryCode) {
  const country = getCountry(countryCode);
  const clean = normalizeIban(rawValue);

  if (!clean) {
    return {
      valid: false,
      normalized: "",
      error: country.usesIban
        ? `Enter an IBAN for ${country.name} (${country.ibanLength} characters).`
        : "Enter the recipient's account number (8–17 digits).",
    };
  }

  if (country.usesIban) {
    if (!clean.startsWith(country.code)) {
      return {
        valid: false,
        normalized: clean,
        error: `IBAN for ${country.name} must start with "${country.code}". Check the country or IBAN prefix.`,
      };
    }
    if (clean.length !== country.ibanLength) {
      return {
        valid: false,
        normalized: clean,
        error: `IBAN needs ${country.ibanLength} characters for ${country.name}. You entered ${clean.length}.`,
      };
    }
    if (!isValidIbanChecksum(clean)) {
      return {
        valid: false,
        normalized: clean,
        error: "IBAN check digits are invalid. Double-check for transposed letters or numbers.",
      };
    }
    return { valid: true, normalized: clean, error: "" };
  }

  const digits = clean.replace(/[^0-9]/g, "");
  if (digits.length < 8 || digits.length > 17) {
    return {
      valid: false,
      normalized: digits,
      error: `Account number for ${country.name} needs 8–17 digits. You entered ${digits.length}.`,
    };
  }
  return { valid: true, normalized: digits, error: "" };
}

/**
 * Auto-formats Pakistan mobile numbers to +92 3XX XXXXXXX.
 */
export function formatPkPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  let national = digits;
  if (digits.startsWith("92")) national = digits.slice(2);
  else if (digits.startsWith("0")) national = digits.slice(1);

  if (!national) return raw;
  const trimmed = national.slice(0, 10);
  if (trimmed.length <= 3) return `+92 ${trimmed}`;
  return `+92 ${trimmed.slice(0, 3)} ${trimmed.slice(3)}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function detectWalletIdentifier(raw) {
  const value = String(raw || "").trim();
  if (!value) {
    return {
      kind: "unknown",
      valid: false,
      formatted: "",
      error: "Enter a Xionex email address or mobile number (e.g. +92 300 1234567).",
    };
  }

  const looksLikePhone = /^[+\d][\d\s()-]*$/.test(value) && !value.includes("@");
  if (looksLikePhone) {
    const digits = value.replace(/\D/g, "");
    const isPk = digits.startsWith("92") || digits.startsWith("03") || (digits.startsWith("3") && digits.length <= 10);
    const formatted = isPk ? formatPkPhone(value) : value;
    const cleanDigits = formatted.replace(/\D/g, "");

    if (isPk && cleanDigits.length !== 12) {
      return {
        kind: "phone",
        valid: false,
        formatted,
        error: `Pakistan mobile numbers need 10 digits after +92 (e.g. +92 300 1234567).`,
      };
    }
    if (!isPk && (cleanDigits.length < 8 || cleanDigits.length > 15)) {
      return {
        kind: "phone",
        valid: false,
        formatted,
        error: "Enter a valid international phone number with country code (8–15 digits).",
      };
    }
    return { kind: "phone", valid: true, formatted, error: "" };
  }

  if (!EMAIL_RE.test(value)) {
    return {
      kind: "email",
      valid: false,
      formatted: value,
      error: "Enter a valid email address like name@domain.com, or a phone number.",
    };
  }

  return { kind: "email", valid: true, formatted: value.toLowerCase(), error: "" };
}

export function isSelfTransfer(identifier, session) {
  if (!session || !identifier) return false;
  const clean = String(identifier).trim().toLowerCase();
  if (session.email && clean === String(session.email).trim().toLowerCase()) {
    return true;
  }

  // Also check saved user phone from registration record if present
  const digits = clean.replace(/\D/g, "");
  if (digits.length >= 9) {
    try {
      const users = JSON.parse(localStorage.getItem("xionex_users_v1") || "[]");
      const me = Array.isArray(users)
        ? users.find((u) => u && String(u.email || "").toLowerCase() === String(session.email || "").toLowerCase())
        : null;
      if (me && me.phone) {
        const myDigits = String(me.phone).replace(/\D/g, "");
        if (myDigits && myDigits.slice(-9) === digits.slice(-9)) return true;
      }
    } catch {
      // Ignore storage error
    }
  }
  return false;
}

export function validateTransferAmount({ amount, walletCode, recipientType, receiveCurrency }) {
  const store = window.Xionex && window.Xionex.store;
  const currencies = window.Xionex && window.Xionex.currencies;
  const raw = String(amount ?? "").trim();

  if (!raw || raw === ".") {
    return { valid: false, error: "Enter an amount to send." };
  }

  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, error: "Enter an amount greater than 0." };
  }

  if (!store) return { valid: true, error: "" };

  const limits = store.getLimits();
  const pkrEq = store.toPkrEquivalent(num, walletCode);
  if (pkrEq < limits.minPkr) {
    return { valid: false, error: "Minimum transfer is PKR 1 equivalent." };
  }
  if (pkrEq > limits.maxPerTransferPkr) {
    return {
      valid: false,
      error: "Per-transfer limit is PKR 5,00,000 equivalent. Lower the amount to continue.",
    };
  }

  const remainingDaily = store.getRemainingDailyLimit();
  if (pkrEq > remainingDaily) {
    const remStr = currencies ? currencies.format(remainingDaily, "PKR") : remainingDaily.toFixed(2);
    return {
      valid: false,
      error: `Exceeds your remaining daily limit (PKR ${remStr}). Lower the amount or try tomorrow.`,
    };
  }

  const q = store.quote(walletCode, receiveCurrency || walletCode, num, recipientType);
  const wallet = store.getWallet(walletCode);
  const bal = wallet ? Number(wallet.balance) || 0 : 0;
  if (q.total > bal) {
    const balStr = currencies ? currencies.format(bal, walletCode) : bal.toFixed(2);
    const totalStr = currencies ? currencies.format(q.total, walletCode) : q.total.toFixed(2);
    return {
      valid: false,
      error: `Not enough balance in ${walletCode} (available ${balStr}, total needed ${totalStr} including fee). Add money or choose another wallet.`,
    };
  }

  return { valid: true, error: "", quote: q };
}
