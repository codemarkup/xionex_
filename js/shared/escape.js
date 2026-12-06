/* ==========================================================================
   Xionex Shared HTML Escaping & URL Safety (/js/shared/escape.js)
   - Escapes &, <, >, ", ', and backtick (`)
   - safeUrl() allows only http:, https:, mailto:, relative paths, # and blob:
     (rejects javascript:, data:, vbscript:, etc.)
   ========================================================================== */

export function escapeHtml(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/`/g, "&#96;");
}

export function safeUrl(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return "";
  // Strip ASCII control characters before checking scheme
  const clean = s.replace(/[\u0000-\u001F\u007F]+/g, "");
  if (
    clean.startsWith("#") ||
    clean.startsWith("./") ||
    clean.startsWith("../") ||
    (clean.startsWith("/") && !clean.startsWith("//"))
  ) {
    return clean;
  }
  const lower = clean.toLowerCase();
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("blob:")
  ) {
    return clean;
  }
  return "";
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.escapeHtml = escapeHtml;
  window.Xionex.safeUrl = safeUrl;
}
