/* ==========================================================================
   Xionex Shared Validators & Input Masks (/js/shared/validators.js — ES Module)
   - Shared across signup.html, forgot-password, and profile.html
   - Also attaches to window.Xionex.validators for classic scripts
   ========================================================================== */

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const COUNTRIES = [
  "Pakistan",
  "United Arab Emirates",
  "Saudi Arabia",
  "United Kingdom",
  "United States",
  "Canada",
  "Germany",
  "France",
  "Ireland",
  "Australia",
  "Singapore",
  "Malaysia",
  "Qatar",
  "Kuwait",
  "Oman",
  "Bahrain",
  "Turkey",
  "Netherlands",
];

export function formatPkPhone(raw) {
  let digits = String(raw || "").replace(/\D/g, "");
  while (digits.startsWith("92")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  digits = digits.slice(0, 10);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export function validatePkPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  const clean = digits.startsWith("92") ? digits.slice(2) : digits.startsWith("0") ? digits.slice(1) : digits;
  if (!clean) {
    return { valid: false, error: "Enter a Pakistani mobile number (format: 3XX XXXXXXX)." };
  }
  if (!/^3\d{9}$/.test(clean)) {
    return {
      valid: false,
      error: "Phone number must start with 3 and have 10 digits (e.g. 300 1234567).",
    };
  }
  return { valid: true, formatted: formatPkPhone(clean), e164: `+92 ${formatPkPhone(clean)}` };
}

export function formatCnic(raw) {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function validateCnic(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) {
    return { valid: false, error: "Enter your 13-digit CNIC (format: 35202-1234567-1)." };
  }
  if (digits.length !== 13) {
    return {
      valid: false,
      error: "CNIC must be 13 digits (format: XXXXX-XXXXXXX-X). Check for missing digits.",
    };
  }
  return { valid: true, formatted: formatCnic(digits) };
}

export function validateEmail(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) {
    return { valid: false, error: "Enter an email address (e.g. name@example.com)." };
  }
  if (!EMAIL_REGEX.test(clean)) {
    return { valid: false, error: "That doesn't look like a valid email. Include '@' and a domain." };
  }
  return { valid: true, value: clean };
}

export function validateFullName(raw) {
  const clean = String(raw || "").trim().replace(/\s+/g, " ");
  if (clean.length < 2) {
    return { valid: false, error: "Enter your full name (at least 2 characters)." };
  }
  if (clean.length > 80) {
    return { valid: false, error: "Name must be 80 characters or fewer." };
  }
  return { valid: true, value: clean };
}

export function getMaxDobDate() {
  const now = new Date();
  const max = new Date(now.getFullYear() - 18, now.getMonth(), now.getDate());
  const y = max.getFullYear();
  const m = String(max.getMonth() + 1).padStart(2, "0");
  const d = String(max.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function validateDob(raw) {
  const val = String(raw || "").trim();
  if (!val) {
    return { valid: false, error: "Select your date of birth." };
  }
  const d = new Date(`${val}T00:00:00`);
  if (Number.isNaN(d.getTime())) {
    return { valid: false, error: "Enter a valid date of birth." };
  }
  const maxStr = getMaxDobDate();
  if (val > maxStr) {
    return { valid: false, error: "You must be at least 18 years old to hold a Xionex account." };
  }
  if (d.getFullYear() < 1900) {
    return { valid: false, error: "Enter a valid birth year after 1900." };
  }
  return { valid: true, value: val };
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.validators = {
    EMAIL_REGEX,
    COUNTRIES,
    formatPkPhone,
    validatePkPhone,
    formatCnic,
    validateCnic,
    validateEmail,
    validateFullName,
    getMaxDobDate,
    validateDob,
  };
}
