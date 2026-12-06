/* ==========================================================================
   Xionex Supabase Client Loader (/backend/supabase-client.js)
   - Dynamically loads local pinned UMD /backend/vendor/supabase.js (no CDN)
   - Creates singleton client with persistSession: true, autoRefreshToken: true
   ========================================================================== */

import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";

let clientPromise = null;

function loadVendorScript() {
  if (window.supabase && typeof window.supabase.createClient === "function") {
    return Promise.resolve(window.supabase);
  }
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-xionex-supabase-vendor]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.supabase));
      existing.addEventListener("error", () => reject(new Error("NETWORK_ERROR")));
      return;
    }
    const script = document.createElement("script");
    script.src = "./backend/vendor/supabase.js";
    script.async = true;
    script.setAttribute("data-xionex-supabase-vendor", "1");
    script.onload = () => {
      if (window.supabase && typeof window.supabase.createClient === "function") {
        resolve(window.supabase);
      } else {
        reject(new Error("Supabase UMD failed to initialize."));
      }
    };
    script.onerror = () => reject(new Error("NETWORK_ERROR"));
    document.head.appendChild(script);
  });
}

export function getSupabaseClient() {
  if (!clientPromise) {
    clientPromise = loadVendorScript().then((lib) =>
      lib.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    );
  }
  return clientPromise;
}
