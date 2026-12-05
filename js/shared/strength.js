/* ==========================================================================
   Xionex Shared Password Strength Meter (/js/shared/strength.js — ES Module)
   - Shared across signup, forgot-password, and profile security
   ========================================================================== */

export function evaluatePasswordStrength(password) {
  const val = String(password || "");
  const rules = {
    length: val.length >= 8,
    upper: /[A-Z]/.test(val),
    lower: /[a-z]/.test(val),
    number: /\d/.test(val),
    symbol: /[^A-Za-z0-9]/.test(val),
  };

  let score = 0;
  if (rules.length) score += 1;
  if (rules.upper && rules.lower) score += 1;
  if (rules.number) score += 1;
  if (rules.symbol || val.length >= 12) score += 1;

  const labels = ["Very weak", "Weak", "Fair", "Good", "Strong"];
  return {
    score,
    label: val.length === 0 ? "" : labels[score] || "Weak",
    rules,
    valid: rules.length && rules.upper && rules.lower && rules.number,
  };
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.strength = {
    evaluatePasswordStrength,
  };
}
