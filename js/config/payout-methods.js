/* ==========================================================================
   Xionex Payout Methods Config (/js/config/payout-methods.js)
   - Single source of truth for PKR withdrawal methods (mobile wallets & banks)
   - Generic inline SVG monogram badges (no official partner logos)
   - Mobile number formatter/validator (03XX XXXXXXX, 11 digits starting 03)
   - Pakistani IBAN formatter/validator (PK + 22 chars = 24, ISO 7064 mod-97)
   - Masked display & one-way hash helper so full account numbers are never shown
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  function makeBadgeSvg(monogram, tone) {
    const bg = tone === "champagne" ? "#1E1C17" : "#10211B";
    const stroke = tone === "champagne" ? "rgba(212, 184, 134, 0.38)" : "rgba(61, 220, 151, 0.34)";
    const text = tone === "champagne" ? "#D4B886" : "#3DDC97";
    return `<svg class="payout-badge-svg" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
      <rect x="0.75" y="0.75" width="34.5" height="34.5" rx="9" fill="${bg}" stroke="${stroke}" stroke-width="1.2"/>
      <text x="18" y="22.5" text-anchor="middle" fill="${text}" font-family="Sora, IBM Plex Sans, sans-serif" font-size="12.5" font-weight="600" letter-spacing="-0.02em">${monogram}</text>
    </svg>`;
  }

  /* ------------------------------------------------------------------------
     Mobile Number Formatter, Masker & Validator (03XX XXXXXXX)
     ------------------------------------------------------------------------ */
  function formatMobileAccount(raw) {
    const digits = String(raw || "").replace(/\D/g, "").slice(0, 11);
    if (digits.length <= 4) return digits;
    return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  }

  function maskMobileAccount(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.length < 7) return formatMobileAccount(digits);
    return `${digits.slice(0, 4)} ••••${digits.slice(-3)}`;
  }

  function validateMobileAccount(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (!digits) {
      return {
        valid: false,
        error: "Enter your 11-digit mobile number starting with 03 (e.g. 0300 1234567).",
      };
    }
    if (!digits.startsWith("03")) {
      return {
        valid: false,
        error: "Mobile number must start with 03 (e.g. 0300 1234567).",
      };
    }
    if (digits.length !== 11) {
      return {
        valid: false,
        error: `Mobile number needs 11 digits. You entered ${digits.length}.`,
      };
    }
    return {
      valid: true,
      normalized: digits,
      formatted: formatMobileAccount(digits),
      masked: maskMobileAccount(digits),
    };
  }

  /* ------------------------------------------------------------------------
     Pakistani IBAN Formatter, Mod-97 Checksum Validator & Masker
     ------------------------------------------------------------------------ */
  function formatPkIban(raw) {
    const clean = String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 24);
    return clean.replace(/(.{4})(?=.)/g, "$1 ");
  }

  function maskPkIban(raw) {
    const clean = String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (clean.length < 6) return formatPkIban(clean);
    return `PK•• •••• ${clean.slice(-4)}`;
  }

  function ibanMod97Check(cleanIban) {
    const rearranged = cleanIban.slice(4) + cleanIban.slice(0, 4);
    let expanded = "";
    for (let i = 0; i < rearranged.length; i += 1) {
      const code = rearranged.charCodeAt(i);
      if (code >= 65 && code <= 90) {
        expanded += String(code - 55);
      } else {
        expanded += rearranged[i];
      }
    }
    let remainder = 0;
    for (let i = 0; i < expanded.length; i += 1) {
      remainder = (remainder * 10 + Number(expanded[i])) % 97;
    }
    return remainder === 1;
  }

  function validatePkIban(raw) {
    const clean = String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (!clean) {
      return {
        valid: false,
        error: "Enter your 24-character Pakistani IBAN starting with PK.",
      };
    }
    if (!clean.startsWith("PK")) {
      return {
        valid: false,
        error: "Pakistani IBAN must start with PK (e.g. PK36 HABB ...).",
      };
    }
    if (clean.length !== 24) {
      return {
        valid: false,
        error: `IBAN needs 24 characters. You entered ${clean.length}.`,
      };
    }
    if (!/^PK\d{2}[A-Z]{4}[A-Z0-9]{16}$/.test(clean)) {
      return {
        valid: false,
        error: "Check the bank code after PK and the two check digits (e.g. PK36 HABB ...).",
      };
    }
    if (!ibanMod97Check(clean)) {
      return {
        valid: false,
        error: "That IBAN checksum didn't pass. Double-check for a mistyped letter or digit.",
      };
    }
    return {
      valid: true,
      normalized: clean,
      formatted: formatPkIban(clean),
      masked: maskPkIban(clean),
    };
  }

  /**
   * One-way non-reversible hash so full account numbers are never stored in plain text.
   */
  function hashAccountNumber(normalized) {
    const str = String(normalized || "");
    let h1 = 0x811c9dc5;
    let h2 = 0x01000193;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= ch + i;
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    return `hash:${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
  }

  /* ------------------------------------------------------------------------
     Payout Methods Registry
     ------------------------------------------------------------------------ */
  const METHODS = [
    {
      id: "jazzcash",
      name: "JazzCash",
      type: "mobile",
      feeRule: "1% fee, PKR 25 to 500",
      speedText: "Within minutes",
      accountLabel: "JazzCash mobile number",
      placeholder: "0300 1234567",
      hint: "11 digits starting with 03",
      badgeSvg: makeBadgeSvg("JC", "emerald"),
      format: formatMobileAccount,
      mask: maskMobileAccount,
      validator: validateMobileAccount,
    },
    {
      id: "easypaisa",
      name: "Easypaisa",
      type: "mobile",
      feeRule: "1% fee, PKR 25 to 500",
      speedText: "Within minutes",
      accountLabel: "Easypaisa mobile number",
      placeholder: "0345 1234567",
      hint: "11 digits starting with 03",
      badgeSvg: makeBadgeSvg("EP", "emerald"),
      format: formatMobileAccount,
      mask: maskMobileAccount,
      validator: validateMobileAccount,
    },
    {
      id: "hbl",
      name: "HBL",
      type: "bank",
      feeRule: "PKR 50 up to PKR 100,000, PKR 100 above",
      speedText: "Same day",
      accountLabel: "HBL IBAN",
      placeholder: "PK36 HABB 0001 2345 6789 4821",
      hint: "24 characters starting with PK",
      badgeSvg: makeBadgeSvg("HB", "champagne"),
      format: formatPkIban,
      mask: maskPkIban,
      validator: validatePkIban,
    },
    {
      id: "meezan",
      name: "Meezan Bank",
      type: "bank",
      feeRule: "PKR 50 up to PKR 100,000, PKR 100 above",
      speedText: "Same day",
      accountLabel: "Meezan Bank IBAN",
      placeholder: "PK79 MEZN 0002 1201 0456 7890",
      hint: "24 characters starting with PK",
      badgeSvg: makeBadgeSvg("MZ", "champagne"),
      format: formatPkIban,
      mask: maskPkIban,
      validator: validatePkIban,
    },
    {
      id: "ubl",
      name: "UBL",
      type: "bank",
      feeRule: "PKR 50 up to PKR 100,000, PKR 100 above",
      speedText: "Same day",
      accountLabel: "UBL IBAN",
      placeholder: "PK42 UNIL 0109 0002 1234 5678",
      hint: "24 characters starting with PK",
      badgeSvg: makeBadgeSvg("UB", "champagne"),
      format: formatPkIban,
      mask: maskPkIban,
      validator: validatePkIban,
    },
    {
      id: "allied",
      name: "Allied Bank",
      type: "bank",
      feeRule: "PKR 50 up to PKR 100,000, PKR 100 above",
      speedText: "Same day",
      accountLabel: "Allied Bank IBAN",
      placeholder: "PK61 ABPA 0010 0234 5678 9012",
      hint: "24 characters starting with PK",
      badgeSvg: makeBadgeSvg("AB", "champagne"),
      format: formatPkIban,
      mask: maskPkIban,
      validator: validatePkIban,
    },
    {
      id: "mcb",
      name: "MCB",
      type: "bank",
      feeRule: "PKR 50 up to PKR 100,000, PKR 100 above",
      speedText: "Same day",
      accountLabel: "MCB IBAN",
      placeholder: "PK54 MUCB 0000 1234 5678 9012",
      hint: "24 characters starting with PK",
      badgeSvg: makeBadgeSvg("MC", "champagne"),
      format: formatPkIban,
      mask: maskPkIban,
      validator: validatePkIban,
    },
  ];

  const MAP = Object.create(null);
  METHODS.forEach((m) => {
    MAP[m.id] = m;
  });

  function getAll() {
    return METHODS.slice();
  }

  function get(id) {
    return MAP[String(id || "").toLowerCase()] || null;
  }

  Xionex.payoutMethods = {
    getAll,
    get,
    formatMobileAccount,
    maskMobileAccount,
    validateMobileAccount,
    formatPkIban,
    maskPkIban,
    validatePkIban,
    ibanMod97Check,
    hashAccountNumber,
  };
})(window);
