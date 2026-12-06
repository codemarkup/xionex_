/* ==========================================================================
   Xionex Backend Notifications Adapter (/backend/notifications-adapter.js)
   - Reads public.notifications (owner-only RLS) + Realtime INSERT channel
   - Fallback poll every 8s while tab is visible and on window focus
   - De-duplicates by id; fires toast for genuinely new rows (never on first load)
   - RPCs: record_sign_in, record_event, mark_notification_read,
           mark_all_notifications_read, clear_notifications
   ========================================================================== */

import { getSupabaseClient } from "./supabase-client.js";

const listeners = new Set();
const seenIds = new Set();

let cachedItems = [];
let lastSig = "";
let hasLoadedInitial = false;
let activeUserId = null;
let realtimeChannel = null;
let pollTimer = null;
let focusBound = false;

function mapRow(row) {
  if (!row) return null;
  const isRead = Boolean(row.is_read);
  return {
    id: String(row.id),
    kind: String(row.kind || "account").toLowerCase(),
    title: row.title || "Update",
    message: row.body || "",
    body: row.body || "",
    reference: row.reference || null,
    read: isRead,
    is_read: isRead,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

function dedupeAndSort(items) {
  const byId = new Map();
  for (const item of items) {
    if (!item || !item.id) continue;
    byId.set(item.id, item);
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 30);
}

function computeSig(items) {
  return JSON.stringify(items.map((n) => [n.id, n.read, n.title, n.body]));
}

function notify(reason = "notifications") {
  const unread = unreadCount();
  listeners.forEach((fn) => {
    try {
      fn({ reason, items: cachedItems.slice(), unreadCount: unread });
    } catch (err) {
      console.error("[XionexBackend.notifications] subscriber error:", err);
    }
  });
}

export function formatDeviceLabel() {
  try {
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    let browser = "Browser";
    if (/Edg\//i.test(ua)) browser = "Edge";
    else if (/OPR\//i.test(ua)) browser = "Opera";
    else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
    else if (/Firefox\//i.test(ua)) browser = "Firefox";
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

    let os = "Device";
    if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
    else if (/Android/i.test(ua)) os = "Android";
    else if (/Windows/i.test(ua)) os = "Windows";
    else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
    else if (/Linux/i.test(ua)) os = "Linux";

    return `${browser} on ${os}`;
  } catch {
    return "Web browser";
  }
}

function shouldToastNotification(item) {
  if (!item) return false;
  const kind = String(item.kind || "account").toLowerCase();
  // Security items always show
  if (kind === "security") return true;

  try {
    const store = typeof window !== "undefined" && window.Xionex && window.Xionex.store;
    const prof = store && typeof store.getProfile === "function" ? store.getProfile() : null;
    const np = (prof && prof.notificationPrefs) || {};
    const titleLower = String(item.title || "").toLowerCase();

    if (["deposit", "send", "received", "exchange", "withdrawal"].includes(kind)) {
      return np.transfers !== false;
    }
    if (titleLower.includes("rate alert")) {
      return np.rateAlerts !== false;
    }
    if (titleLower.includes("support") || titleLower.includes("reply")) {
      return np.supportReplies !== false;
    }
  } catch {
    // Default to showing toast
  }
  return true;
}

function showToastForNotification(item) {
  if (!shouldToastNotification(item)) return;
  try {
    const ui = typeof window !== "undefined" && window.Xionex && window.Xionex.ui;
    if (!ui || !ui.toast) return;
    const kind = String(item.kind || "").toLowerCase();
    const titleLower = String(item.title || "").toLowerCase();
    const variant =
      titleLower.includes("couldn't") || titleLower.includes("failed")
        ? "error"
        : kind === "received" || kind === "deposit"
        ? "accent"
        : "neutral";
    ui.toast.show({
      title: item.title,
      message: item.body || "",
      variant,
      duration: 4500,
    });
  } catch {
    // Ignore toast errors
  }
}

function handleIncomingRow(rawRow) {
  const mapped = mapRow(rawRow);
  if (!mapped) return;
  const isNew = hasLoadedInitial && !seenIds.has(mapped.id);
  seenIds.add(mapped.id);

  const next = dedupeAndSort([mapped, ...cachedItems]);
  const nextSig = computeSig(next);
  cachedItems = next;
  if (nextSig !== lastSig) {
    lastSig = nextSig;
    notify("notifications");
  }
  if (isNew) {
    showToastForNotification(mapped);
  }
}

export async function list({ limit = 30 } = {}) {
  try {
    const client = await getSupabaseClient();
    const { data: sData } = await client.auth.getSession();
    const uid = sData && sData.session && sData.session.user && sData.session.user.id;
    if (!uid) return { ok: false, code: "not_authenticated", items: [] };

    if (activeUserId && activeUserId !== uid) {
      seenIds.clear();
      hasLoadedInitial = false;
      cachedItems = [];
      lastSig = "";
    }
    activeUserId = uid;

    const { data, error } = await client
      .from("notifications")
      .select("id, user_id, kind, title, body, reference, is_read, created_at")
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) return { ok: false, error: error.message, items: cachedItems.slice() };

    const mapped = dedupeAndSort((data || []).map(mapRow));
    const newlyArrived = [];
    for (const item of mapped) {
      if (hasLoadedInitial && !seenIds.has(item.id)) {
        newlyArrived.push(item);
      }
      seenIds.add(item.id);
    }
    hasLoadedInitial = true;

    const nextSig = computeSig(mapped);
    const changed = nextSig !== lastSig;
    cachedItems = mapped;
    lastSig = nextSig;

    if (changed) notify("notifications");
    // Toast newest unseen items (at most 2 to avoid spam)
    newlyArrived.slice(0, 2).forEach(showToastForNotification);

    return { ok: true, items: cachedItems.slice() };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to load notifications.", items: cachedItems.slice() };
  }
}

export function unreadCount() {
  return cachedItems.filter((n) => !n.read).length;
}

export function getCached() {
  return cachedItems.slice();
}

export async function markRead(id) {
  const cleanId = String(id || "");
  if (!cleanId) return { ok: false };
  const target = cachedItems.find((n) => n.id === cleanId);
  if (target && !target.read) {
    target.read = true;
    target.is_read = true;
    lastSig = computeSig(cachedItems);
    notify("notifications");
  }
  try {
    const client = await getSupabaseClient();
    const { error } = await client.rpc("mark_notification_read", { p_id: cleanId });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to mark read." };
  }
}

export async function markAllRead() {
  let changed = false;
  cachedItems.forEach((n) => {
    if (!n.read) {
      n.read = true;
      n.is_read = true;
      changed = true;
    }
  });
  if (changed) {
    lastSig = computeSig(cachedItems);
    notify("notifications");
  }
  try {
    const client = await getSupabaseClient();
    const { error } = await client.rpc("mark_all_notifications_read");
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to mark all read." };
  }
}

export async function clear() {
  cachedItems = [];
  lastSig = computeSig(cachedItems);
  notify("notifications");
  try {
    const client = await getSupabaseClient();
    const { error } = await client.rpc("clear_notifications");
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to clear notifications." };
  }
}

export async function recordSignIn(device) {
  try {
    const client = await getSupabaseClient();
    const { error } = await client.rpc("record_sign_in", {
      p_device: String(device || formatDeviceLabel()).slice(0, 80),
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to record sign-in." };
  }
}

export async function recordEvent(kind, title, body) {
  try {
    const client = await getSupabaseClient();
    const { error } = await client.rpc("record_event", {
      p_kind: kind === "security" ? "security" : "account",
      p_title: String(title || "Account update").slice(0, 120),
      p_body: String(body || "").slice(0, 240),
    });
    if (error) return { ok: false, error: error.message };
    await list({ limit: 30 });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err && err.message) || "Failed to record event." };
  }
}

export function subscribe(cb) {
  if (typeof cb !== "function") return () => {};
  listeners.add(cb);
  return () => listeners.delete(cb);
}

async function attachRealtime(uid) {
  try {
    const client = await getSupabaseClient();
    if (realtimeChannel) {
      try {
        client.removeChannel(realtimeChannel);
      } catch {
        // Ignore
      }
      realtimeChannel = null;
    }
    realtimeChannel = client
      .channel(`xionex-notifications-${uid}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${uid}`,
        },
        (payload) => {
          if (payload && payload.new) {
            handleIncomingRow(payload.new);
          }
        }
      )
      .subscribe();
  } catch {
    // Fallback polling continues
  }
}

const onFocusOrVisible = () => {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    list({ limit: 30 });
  }
};

export async function start() {
  const res = await list({ limit: 30 });
  if (activeUserId) {
    attachRealtime(activeUserId);
  }
  if (!pollTimer) {
    pollTimer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      list({ limit: 30 });
    }, 8000);
  }
  if (!focusBound && typeof window !== "undefined") {
    focusBound = true;
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
  }
  return res;
}

export function stop() {
  if (pollTimer) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  if (focusBound && typeof window !== "undefined") {
    focusBound = false;
    window.removeEventListener("focus", onFocusOrVisible);
    document.removeEventListener("visibilitychange", onFocusOrVisible);
  }
  if (realtimeChannel) {
    getSupabaseClient()
      .then((client) => {
        if (realtimeChannel) {
          client.removeChannel(realtimeChannel);
          realtimeChannel = null;
        }
      })
      .catch(() => {
        realtimeChannel = null;
      });
  }
}

export function clearCache() {
  cachedItems = [];
  lastSig = "";
  seenIds.clear();
  hasLoadedInitial = false;
  activeUserId = null;
}
