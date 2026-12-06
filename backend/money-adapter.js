/* ==========================================================================
   Xionex Money Adapter (/backend/money-adapter.js)
   - Reads wallets & transactions from Supabase (RLS-protected SELECT)
   - Mutates via RPCs: deposit, exchange, settle_my_pending, request_verification_demo
   - Maps server rows & RPC exceptions to existing frontend store shapes/messages
   - 4s visible-tab + window-focus polling with new-Received toast detection
   ========================================================================== */

import { getSupabaseClient } from "./supabase-client.js";
import { getProfile } from "./profile-adapter.js";

const ALL_CURRENCIES = ["USD", "PKR", "AED", "SAR", "GBP", "EUR", "CAD"];
const listeners = new Set();

let cachedWallets = [];
let cachedTransactions = [];
let lastWalletsSig = "";
let lastTxSig = "";
let pollTimer = null;
let focusBound = false;
let lastLoadedUserId = null;

function notify(reason) {
  listeners.forEach((fn) => {
    try {
      fn({ reason, wallets: cachedWallets, transactions: cachedTransactions });
    } catch (err) {
      console.error("[XionexBackend.money] subscriber error:", err);
    }
  });
}

export function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isNetworkFailure(err) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = String((err && err.message) || err || "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("load failed") ||
    msg.includes("err_internet_disconnected")
  );
}

function mapRpcError(err) {
  if (isNetworkFailure(err)) {
    return {
      code: "network_error",
      error: "Couldn't reach Xionex servers. Check your connection and try again.",
    };
  }
  const raw = String((err && err.message) || err || "").toLowerCase();
  if (raw.includes("not_authenticated")) {
    return { code: "not_authenticated", error: "Please sign in to continue." };
  }
  if (raw.includes("insufficient_balance")) {
    return { code: "insufficient_balance", error: "Insufficient balance in your wallet." };
  }
  if (raw.includes("over_transfer_limit")) {
    return {
      code: "over_transfer_limit",
      error: "Amount exceeds your per-transfer limit. Lower the amount or verify your identity.",
    };
  }
  if (raw.includes("over_daily_limit")) {
    return {
      code: "over_daily_limit",
      error: "Amount exceeds your remaining daily limit.",
    };
  }
  if (raw.includes("rate_out_of_range")) {
    return { code: "rate_out_of_range", error: "The rate changed. Accept the new rate to continue." };
  }
  if (raw.includes("same_currency")) {
    return { code: "same_currency", error: "Choose two different currencies." };
  }
  if (raw.includes("bad_amount")) {
    return { code: "bad_amount", error: "Enter a valid amount within the allowed range." };
  }
  if (raw.includes("bad_currency")) {
    return { code: "bad_currency", error: "Unsupported currency." };
  }
  if (raw.includes("unknown_recipient")) {
    return { code: "unknown_recipient", error: "We couldn't find that Xionex recipient. Check the ID and try again." };
  }
  if (raw.includes("self_transfer")) {
    return { code: "self_transfer", error: "You can't send money to your own Xionex account." };
  }
  if (raw.includes("lookup_rate_limited")) {
    return { code: "lookup_rate_limited", error: "Too many lookups. Try again in 60 seconds." };
  }
  if (raw.includes("below_minimum")) {
    return { code: "below_minimum", error: "Minimum withdrawal is PKR 500. Enter at least PKR 500." };
  }
  if (raw.includes("bad_method")) {
    return { code: "bad_method", error: "Choose a valid payout method (mobile wallet or bank)." };
  }
  if (raw.includes("cancel_window_over")) {
    return { code: "cancel_window_over", error: "The 30-second cancellation window has closed." };
  }
  if (raw.includes("not_cancellable")) {
    return { code: "not_cancellable", error: "This transaction has already settled and can no longer be cancelled." };
  }
  if (raw.includes("not_found")) {
    return { code: "not_found", error: "Transaction not found." };
  }
  return {
    code: "rpc_error",
    error: (err && err.message) || "Something went wrong. Please try again.",
  };
}

function mapServerTx(row) {
  const meta = row && row.meta && typeof row.meta === "object" ? row.meta : {};
  const toCur = meta.to || meta.targetCurrency || undefined;
  const receiveAmt =
    meta.get !== undefined
      ? Number(meta.get)
      : meta.receiveAmount !== undefined
      ? Number(meta.receiveAmount)
      : undefined;
  const rate = meta.rate !== undefined ? Number(meta.rate) : undefined;
  const fallbackCounterparty =
    row.type === "Exchange" && toCur
      ? `${row.currency} → ${toCur} Desk`
      : row.type === "Fee"
      ? "Xionex Fee"
      : row.type === "Deposit"
      ? "Demo wallet top-up"
      : "Xionex Wallet";

  const createdMs = new Date(row.created_at).getTime();
  const canCancelUntil =
    row.status === "Pending" && Number.isFinite(createdMs) ? createdMs + 30 * 1000 : 0;
  const payoutPKR =
    meta.payout_pkr !== undefined
      ? Number(meta.payout_pkr)
      : row.type === "Withdrawal"
      ? receiveAmt || Math.abs(Number(row.amount) || 0)
      : undefined;

  return {
    id: row.id,
    ref: row.reference,
    type: row.type,
    status: row.status,
    currency: row.currency,
    amount: Number(row.amount) || 0,
    fee: Number(row.fee) || 0,
    counterparty:
      row.counterparty_name || meta.payout_label || meta.counterparty || fallbackCounterparty,
    counterpartyXid: row.counterparty_xid || null,
    linkedRef: row.related_reference || null,
    targetCurrency: toCur || (row.type === "Withdrawal" ? "PKR" : undefined),
    receiveAmount: Number.isFinite(receiveAmt) ? receiveAmt : payoutPKR,
    payoutPKR: Number.isFinite(payoutPKR) ? payoutPKR : undefined,
    withdrawFee: meta.withdraw_fee !== undefined ? Number(meta.withdraw_fee) : undefined,
    exchangeFee: meta.exchange_fee !== undefined ? Number(meta.exchange_fee) : undefined,
    totalDebit: meta.total_debit !== undefined ? Number(meta.total_debit) : undefined,
    payoutMethodName: meta.payout_label || row.counterparty_name || undefined,
    accountMasked: meta.payout_label || undefined,
    rate: Number.isFinite(rate) ? rate : undefined,
    canCancelUntil,
    note:
      meta.note ||
      (row.type === "Exchange"
        ? "Mid-market conversion"
        : row.type === "Deposit"
        ? "Add demo money"
        : ""),
    meta,
    createdAt: row.created_at,
    completesAt: row.completes_at || null,
    isDemo: false,
  };
}

function normalizeWallets(rows) {
  const byCode = Object.create(null);
  (rows || []).forEach((r) => {
    if (r && r.currency) byCode[String(r.currency).toUpperCase()] = Number(r.balance) || 0;
  });
  return ALL_CURRENCIES.map((code, idx) => ({
    currency: code,
    balance: Number((byCode[code] || 0).toFixed(2)),
    walletNumber: `•••• ${String(11 + idx * 13).padStart(4, "0")}`,
    isDemo: false,
  }));
}

function checkNewReceivedToast(userId, txs) {
  if (!userId || !Array.isArray(txs)) return;
  const key = `xionex:sb_last_recv:${userId}`;
  const received = txs.filter((t) => t.type === "Received" && t.status === "Completed");
  const newest = received[0] ? received[0].createdAt : null;

  try {
    const stored = sessionStorage.getItem(key);
    if (stored === null) {
      // First load: record watermark without firing a toast
      sessionStorage.setItem(key, newest || "");
      return;
    }
    if (newest && (!stored || new Date(newest).getTime() > new Date(stored).getTime())) {
      sessionStorage.setItem(key, newest);
      const tx = received[0];
      // Best-effort mark matching local Waiting QR request as Paid
      try {
        const reqKey = `xionex:sb:${userId}:money_requests`;
        const reqs = JSON.parse(localStorage.getItem(reqKey) || "[]");
        if (Array.isArray(reqs) && reqs.length) {
          const match = reqs.find(
            (r) =>
              r.status === "Waiting" &&
              r.currency === tx.currency &&
              r.amount &&
              Math.abs(Number(r.amount) - Math.abs(Number(tx.amount))) < 0.01
          );
          if (match) {
            match.status = "Paid";
            match.paidBy = tx.counterparty || "Xionex user";
            match.paidAt = tx.createdAt;
            localStorage.setItem(reqKey, JSON.stringify(reqs));
          }
        }
      } catch {
        // Best-effort only
      }
      // Realtime notifications adapter handles the "You received ..." toast
    }
  } catch {
    // Ignore sessionStorage restrictions
  }
}

export async function getWallets() {
  try {
    const client = await getSupabaseClient();
    const { data: sData } = await client.auth.getSession();
    const uid = sData && sData.session && sData.session.user && sData.session.user.id;
    if (!uid) return { ok: false, code: "not_authenticated", wallets: [] };

    const { data, error } = await client
      .from("wallets")
      .select("user_id, currency, balance")
      .eq("user_id", uid);

    if (error) return { ok: false, ...mapRpcError(error), wallets: cachedWallets };
    const nextWallets = normalizeWallets(data);
    const nextSig = JSON.stringify(nextWallets);
    const changed = nextSig !== lastWalletsSig || lastLoadedUserId !== uid;
    cachedWallets = nextWallets;
    lastWalletsSig = nextSig;
    lastLoadedUserId = uid;
    if (changed) notify("wallets");
    return { ok: true, wallets: cachedWallets };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), wallets: cachedWallets };
  }
}

export async function getTransactions({ limit = 100, before } = {}) {
  try {
    const client = await getSupabaseClient();
    const { data: sData } = await client.auth.getSession();
    const uid = sData && sData.session && sData.session.user && sData.session.user.id;
    if (!uid) return { ok: false, code: "not_authenticated", transactions: [] };

    let query = client
      .from("transactions")
      .select(
        "id, reference, user_id, type, status, currency, amount, fee, counterparty_name, counterparty_xid, related_reference, meta, created_at, completes_at"
      )
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (before) {
      query = query.lt("created_at", before);
    }

    const { data, error } = await query;
    if (error) return { ok: false, ...mapRpcError(error), transactions: cachedTransactions };

    const nextTxs = (data || []).map(mapServerTx);
    const nextTxSig = JSON.stringify(nextTxs.map((t) => [t.ref, t.status, t.amount, t.currency]));
    const txChanged = nextTxSig !== lastTxSig || lastLoadedUserId !== uid;
    cachedTransactions = nextTxs;
    lastTxSig = nextTxSig;
    lastLoadedUserId = uid;
    checkNewReceivedToast(uid, cachedTransactions);
    if (txChanged) notify("transactions");
    return { ok: true, transactions: cachedTransactions };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), transactions: cachedTransactions };
  }
}

export async function refreshAll() {
  const [wRes, tRes] = await Promise.all([getWallets(), getTransactions()]);
  return {
    ok: wRes.ok && tRes.ok,
    wallets: wRes.wallets || cachedWallets,
    transactions: tRes.transactions || cachedTransactions,
  };
}

export async function settle() {
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("settle_my_pending");
    if (error) return { ok: false, ...mapRpcError(error) };
    await refreshAll();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, ...mapRpcError(err) };
  }
}

export async function deposit(currency, amount, key) {
  const idemKey = key || newIdempotencyKey();
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("deposit", {
      p_currency: String(currency || "PKR").toUpperCase(),
      p_amount: Number(amount),
      p_key: idemKey,
    });
    if (error) return { ok: false, ...mapRpcError(error), idempotencyKey: idemKey };
    const refreshed = await refreshAll();
    const ref =
      (data && (data.reference || data.ref)) ||
      (refreshed.transactions[0] && refreshed.transactions[0].ref) ||
      null;
    const tx =
      refreshed.transactions.find((t) => t.ref === ref) || refreshed.transactions[0] || null;
    return { ok: true, data, transaction: tx, wallets: refreshed.wallets, idempotencyKey: idemKey };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), idempotencyKey: idemKey };
  }
}

export async function exchange({ from, to, pay, rate, key, forceFail = false }) {
  const idemKey = key || newIdempotencyKey();
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("exchange", {
      p_from: String(from || "").toUpperCase(),
      p_to: String(to || "").toUpperCase(),
      p_pay: Number(pay),
      p_rate: Number(rate),
      p_key: idemKey,
      p_force_fail: Boolean(forceFail),
    });
    if (error) return { ok: false, ...mapRpcError(error), idempotencyKey: idemKey };
    const refreshed = await refreshAll();
    const ref =
      (data && (data.reference || data.ref)) ||
      (refreshed.transactions.find((t) => t.type === "Exchange") || {}).ref ||
      null;
    const tx =
      refreshed.transactions.find((t) => t.ref === ref) ||
      refreshed.transactions.find((t) => t.type === "Exchange") ||
      null;
    return { ok: true, data, transaction: tx, wallets: refreshed.wallets, idempotencyKey: idemKey };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), idempotencyKey: idemKey };
  }
}

export async function requestVerificationDemo() {
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("request_verification_demo");
    if (error) return { ok: false, ...mapRpcError(error) };
    const profRes = await getProfile();
    if (profRes.ok && profRes.profile && window.Xionex && window.Xionex.store && window.Xionex.store.hydrateFromBackendProfile) {
      window.Xionex.store.hydrateFromBackendProfile(profRes.profile);
    }
    return { ok: true, data, profile: profRes.ok ? profRes.profile : null };
  } catch (err) {
    return { ok: false, ...mapRpcError(err) };
  }
}

export async function lookupRecipient(query) {
  const clean = String(query || "").trim();
  const isEmail = clean.includes("@");
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("lookup_recipient", { p_query: clean });
    if (error) {
      const mapped = mapRpcError(error);
      if (mapped.code === "lookup_rate_limited") {
        return { ok: false, code: "RATE_LIMITED", retryAfterSeconds: 60, error: mapped.error };
      }
      return { ok: false, code: mapped.code, error: mapped.error };
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || !row.found) {
      return {
        ok: false,
        code: "NOT_FOUND",
        error: isEmail
          ? "No Xionex account matches that email, or email discovery is turned off."
          : "We couldn't find that Xionex ID. Check the digits and try again.",
      };
    }
    if (row.is_self) {
      return {
        ok: false,
        code: "SELF",
        error: "That's your own Xionex ID. Enter someone else's ID or email.",
      };
    }
    return {
      ok: true,
      user: {
        xionexId: row.xid,
        displayName: row.display_name || "Xionex User",
        country: row.country || "Pakistan",
        email: isEmail ? clean.toLowerCase() : "",
      },
    };
  } catch (err) {
    const mapped = mapRpcError(err);
    return { ok: false, code: mapped.code, error: mapped.error };
  }
}

export async function sendTransfer({
  from,
  amount,
  recipientXid = null,
  recipientName = "",
  receiveCurrency = null,
  rate = null,
  note = "",
  key,
  forceFail = false,
}) {
  const idemKey = key || newIdempotencyKey();
  const fromCur = String(from || "PKR").toUpperCase();
  const recvCur = String(receiveCurrency || fromCur).toUpperCase();
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("send_transfer", {
      p_from: fromCur,
      p_amount: Number(amount),
      p_recipient_xid: recipientXid || null,
      p_recipient_name: recipientName || null,
      p_receive_currency: recvCur,
      p_rate: fromCur !== recvCur && Number.isFinite(Number(rate)) ? Number(rate) : null,
      p_note: note || null,
      p_key: idemKey,
      p_force_fail: Boolean(forceFail),
    });
    if (error) return { ok: false, ...mapRpcError(error), idempotencyKey: idemKey };
    const refreshed = await refreshAll();
    const ref =
      (data && (data.reference || data.ref)) ||
      (refreshed.transactions.find((t) => t.type === "Send") || {}).ref ||
      null;
    const tx =
      refreshed.transactions.find((t) => t.ref === ref) ||
      refreshed.transactions.find((t) => t.type === "Send") ||
      null;
    return { ok: true, data, transaction: tx, wallets: refreshed.wallets, idempotencyKey: idemKey };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), idempotencyKey: idemKey };
  }
}

export async function withdraw({
  from,
  amount,
  method = "mobile",
  payoutLabel = "",
  rate = 1,
  key,
  forceFail = false,
}) {
  const idemKey = key || newIdempotencyKey();
  const fromCur = String(from || "PKR").toUpperCase();
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("withdraw", {
      p_from: fromCur,
      p_amount: Number(amount),
      p_method: method === "bank" ? "bank" : "mobile",
      p_payout_label: String(payoutLabel || "").trim(),
      p_rate: fromCur === "PKR" ? 1 : Number(rate) || 1,
      p_key: idemKey,
      p_force_fail: Boolean(forceFail),
    });
    if (error) return { ok: false, ...mapRpcError(error), idempotencyKey: idemKey };
    const refreshed = await refreshAll();
    const ref =
      (data && (data.reference || data.ref)) ||
      (refreshed.transactions.find((t) => t.type === "Withdrawal") || {}).ref ||
      null;
    const tx =
      refreshed.transactions.find((t) => t.ref === ref) ||
      refreshed.transactions.find((t) => t.type === "Withdrawal") ||
      null;
    return { ok: true, data, transaction: tx, wallets: refreshed.wallets, idempotencyKey: idemKey };
  } catch (err) {
    return { ok: false, ...mapRpcError(err), idempotencyKey: idemKey };
  }
}

export async function cancelPending(reference) {
  try {
    const client = await getSupabaseClient();
    const { data, error } = await client.rpc("cancel_pending", { p_reference: reference });
    if (error) return { ok: false, ...mapRpcError(error) };
    const refreshed = await refreshAll();
    const tx = refreshed.transactions.find((t) => t.ref === reference) || null;
    return { ok: true, data, transaction: tx, wallets: refreshed.wallets };
  } catch (err) {
    return { ok: false, ...mapRpcError(err) };
  }
}

export function getCachedWallets() {
  return cachedWallets;
}

export function getCachedTransactions() {
  return cachedTransactions;
}

export function clearCache() {
  cachedWallets = [];
  cachedTransactions = [];
  lastLoadedUserId = null;
}

export function startPolling() {
  if (pollTimer) return;
  const tick = async () => {
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    const hasPending = cachedTransactions.some((t) => t.status === "Pending");
    if (hasPending) {
      await settle();
    } else {
      await refreshAll();
    }
  };
  pollTimer = window.setInterval(tick, 4000);
  if (!focusBound && typeof window !== "undefined") {
    focusBound = true;
    window.addEventListener("focus", () => {
      tick();
    });
  }
}

export function stopPolling() {
  if (pollTimer) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

export function subscribe(cb) {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
}
