/* ==========================================================================
   Xionex Currency Configuration — Single Source of Truth
   7 currencies: USD, PKR, AED, SAR, GBP, EUR, CAD
   No other file should hard-code currency metadata or flags.
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const FLAGS = {
    USD: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#B22234"/>
      <path d="M0 2h20M0 4.5h20M0 7h20M0 9.5h20M0 12h20" stroke="#F4F1EA" stroke-width="1.1"/>
      <rect width="9" height="7.5" rx="1" fill="#2A406C"/>
    </svg>`,
    PKR: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#136F43"/>
      <rect width="5.5" height="14" rx="1" fill="#F4F1EA"/>
      <circle cx="13" cy="7" r="3.4" fill="#F4F1EA"/>
      <circle cx="14.1" cy="6.4" r="2.8" fill="#136F43"/>
    </svg>`,
    AED: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="4.7" fill="#16794B"/>
      <rect y="4.7" width="20" height="4.6" fill="#F4F1EA"/>
      <rect y="9.3" width="20" height="4.7" fill="#1A1D22"/>
      <rect width="5.2" height="14" fill="#C93B3B"/>
    </svg>`,
    SAR: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#157347"/>
      <path d="M4.5 6.2h11M6 9.5h8" stroke="#F4F1EA" stroke-width="1.3" stroke-linecap="round"/>
    </svg>`,
    GBP: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#20386B"/>
      <path d="M0 0l20 14M20 0L0 14" stroke="#F4F1EA" stroke-width="2.2"/>
      <path d="M10 0v14M0 7h20" stroke="#F4F1EA" stroke-width="3.6"/>
      <path d="M10 0v14M0 7h20" stroke="#C93B3B" stroke-width="2"/>
    </svg>`,
    EUR: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#1E3F8A"/>
      <circle cx="10" cy="7" r="3.8" fill="none" stroke="#F5B94A" stroke-width="1.2" stroke-dasharray="1.3 1.7"/>
    </svg>`,
    CAD: `<svg class="flag-svg" viewBox="0 0 20 14" aria-hidden="true">
      <rect width="20" height="14" rx="2" fill="#F4F1EA"/>
      <rect width="5" height="14" rx="1" fill="#C9352E"/>
      <rect x="15" width="5" height="14" rx="1" fill="#C9352E"/>
      <path d="M10 3.4l1.1 2.5 2-.4-.8 1.9 1.2 1-2.5.4.3 1.8H8.7l.3-1.8-2.5-.4 1.2-1-.8-1.9 2 .4Z" fill="#C9352E"/>
    </svg>`,
  };

  const CURRENCIES = [
    {
      code: "USD",
      name: "US Dollar",
      country: "United States",
      symbol: "$",
      flag: FLAGS.USD,
      decimals: 2,
      locale: "en-US",
    },
    {
      code: "PKR",
      name: "Pakistani Rupee",
      country: "Pakistan",
      symbol: "Rs",
      flag: FLAGS.PKR,
      decimals: 2,
      locale: "en-PK",
    },
    {
      code: "AED",
      name: "UAE Dirham",
      country: "United Arab Emirates",
      symbol: "AED",
      flag: FLAGS.AED,
      decimals: 2,
      locale: "en-AE",
    },
    {
      code: "SAR",
      name: "Saudi Riyal",
      country: "Saudi Arabia",
      symbol: "SAR",
      flag: FLAGS.SAR,
      decimals: 2,
      locale: "en-SA",
    },
    {
      code: "GBP",
      name: "British Pound",
      country: "United Kingdom",
      symbol: "£",
      flag: FLAGS.GBP,
      decimals: 2,
      locale: "en-GB",
    },
    {
      code: "EUR",
      name: "Euro",
      country: "Eurozone",
      symbol: "€",
      flag: FLAGS.EUR,
      decimals: 2,
      locale: "en-IE",
    },
    {
      code: "CAD",
      name: "Canadian Dollar",
      country: "Canada",
      symbol: "C$",
      flag: FLAGS.CAD,
      decimals: 2,
      locale: "en-CA",
    },
  ];

  const MAP = Object.create(null);
  CURRENCIES.forEach((c) => {
    MAP[c.code] = c;
  });

  /**
   * Deterministic Pakistani grouping (en-PK lakh/crore style: 2,78,450.00).
   */
  function formatPakistaniNumber(value, decimals) {
    const safe = Number.isFinite(value) ? value : 0;
    const isNeg = safe < 0;
    const fixed = Math.abs(safe).toFixed(decimals);
    const [intPart, decPart] = fixed.split(".");

    let formattedInt = intPart;
    if (intPart.length > 3) {
      const lastThree = intPart.slice(-3);
      const leading = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
      formattedInt = `${leading},${lastThree}`;
    }

    const prefix = isNeg ? "-" : "";
    return decPart !== undefined ? `${prefix}${formattedInt}.${decPart}` : `${prefix}${formattedInt}`;
  }

  function get(code) {
    return MAP[code] || null;
  }

  function getAll() {
    return CURRENCIES.slice();
  }

  function format(amount, code, overrideDecimals) {
    const meta = get(code);
    const decimals =
      typeof overrideDecimals === "number"
        ? overrideDecimals
        : meta
        ? meta.decimals
        : 2;

    const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
    const locale = code === "PKR" ? "en-US" : meta ? meta.locale : "en-US";
    try {
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(safe);
    } catch {
      return safe.toFixed(decimals);
    }
  }

  Xionex.currencies = {
    LIST: CURRENCIES,
    MAP,
    CODES: CURRENCIES.map((c) => c.code),
    get,
    getAll,
    format,
  };
})(window);
