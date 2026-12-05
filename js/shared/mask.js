/* ==========================================================================
   Xionex Shared Masking Helpers (/js/shared/mask.js — ES Module)
   - Single source of truth for wallet number, CNIC, and email masking
   ========================================================================== */

export function maskWalletNumber(raw) {
  const clean = String(raw || "").replace(/\s+/g, "");
  if (clean.length <= 4) return `•••• ${clean || "0011"}`;
  return `•••• ${clean.slice(-4)}`;
}

export function maskCnic(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 13) return "Not provided";
  return `${digits.slice(0, 5)}-•••••••-${digits.slice(12)}`;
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

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.mask = {
    maskWalletNumber,
    maskCnic,
    maskEmail,
  };
}
