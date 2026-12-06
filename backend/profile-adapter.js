/* ==========================================================================
   Xionex Profile Adapter (/backend/profile-adapter.js)
   - Reads/updates public.profiles via Supabase RLS
   - xionex_id, tier, and email are strictly read-only
   ========================================================================== */

import { getSupabaseClient } from "./supabase-client.js";

const PROFILE_COLUMNS =
  "id, xionex_id, full_name, email, phone, cnic, dob, gender, country, tier, discoverable_by_email, created_at";

const EDITABLE_FIELDS = [
  "full_name",
  "phone",
  "cnic",
  "dob",
  "gender",
  "country",
  "discoverable_by_email",
];

const READONLY_FIELDS = ["xionex_id", "tier", "email", "id"];

function isNetworkFailure(err) {
  if (!navigator.onLine) return true;
  const msg = String((err && err.message) || err || "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("load failed") ||
    msg.includes("err_internet_disconnected")
  );
}

export async function getProfile(userId) {
  try {
    const client = await getSupabaseClient();
    let uid = userId;
    if (!uid) {
      const { data: sessionData, error: sessErr } = await client.auth.getSession();
      if (sessErr) throw sessErr;
      uid = sessionData && sessionData.session && sessionData.session.user && sessionData.session.user.id;
    }
    if (!uid) return { ok: false, code: "NO_SESSION", error: "Not signed in.", profile: null };

    const { data, error } = await client
      .from("profiles")
      .select(PROFILE_COLUMNS)
      .eq("id", uid)
      .single();

    if (error) {
      return {
        ok: false,
        code: isNetworkFailure(error) ? "NETWORK_ERROR" : error.code || "PROFILE_READ_ERROR",
        error: isNetworkFailure(error)
          ? "You appear to be offline. Check your connection and try again."
          : error.message || "Could not load your profile.",
        profile: null,
      };
    }

    return { ok: true, profile: data };
  } catch (err) {
    return {
      ok: false,
      code: isNetworkFailure(err) ? "NETWORK_ERROR" : "PROFILE_READ_ERROR",
      error: isNetworkFailure(err)
        ? "You appear to be offline. Check your connection and try again."
        : "Could not load your profile.",
      profile: null,
    };
  }
}

export async function updateProfile(patch = {}) {
  try {
    const client = await getSupabaseClient();
    const { data: sessionData, error: sessErr } = await client.auth.getSession();
    if (sessErr) throw sessErr;
    const uid = sessionData && sessionData.session && sessionData.session.user && sessionData.session.user.id;
    if (!uid) return { ok: false, code: "NO_SESSION", error: "Please sign in to continue." };

    const attemptedReadonly = READONLY_FIELDS.filter((k) => Object.prototype.hasOwnProperty.call(patch, k));
    if (attemptedReadonly.length > 0) {
      // Send directly to DB if user explicitly attempts readonly mutation in console so DB/RLS enforces it,
      // and return a clear permission message.
      const { error: roErr } = await client.from("profiles").update(patch).eq("id", uid);
      return {
        ok: false,
        code: "PERMISSION_DENIED",
        error:
          (roErr && roErr.message) ||
          "Xionex ID, tier, and email are read-only and cannot be changed directly.",
      };
    }

    const cleanPatch = {};
    EDITABLE_FIELDS.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
        cleanPatch[key] = patch[key];
      }
    });

    if (Object.keys(cleanPatch).length === 0) {
      return getProfile(uid);
    }

    const { data, error } = await client
      .from("profiles")
      .update(cleanPatch)
      .eq("id", uid)
      .select(PROFILE_COLUMNS)
      .single();

    if (error) {
      const denied =
        error.code === "42501" ||
        String(error.message || "").toLowerCase().includes("permission") ||
        String(error.message || "").toLowerCase().includes("policy");
      return {
        ok: false,
        code: isNetworkFailure(error) ? "NETWORK_ERROR" : denied ? "PERMISSION_DENIED" : error.code || "UPDATE_FAILED",
        error: isNetworkFailure(error)
          ? "You appear to be offline. Your changes were not saved."
          : denied
          ? "Permission denied: Xionex ID, tier, and email are read-only."
          : error.message || "Could not save profile changes. Please try again.",
      };
    }

    return { ok: true, profile: data };
  } catch (err) {
    return {
      ok: false,
      code: isNetworkFailure(err) ? "NETWORK_ERROR" : "UPDATE_FAILED",
      error: isNetworkFailure(err)
        ? "You appear to be offline. Your changes were not saved."
        : "Could not save profile changes. Please try again.",
    };
  }
}
