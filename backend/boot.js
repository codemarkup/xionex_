/* ==========================================================================
   Xionex Backend Bootstrap (/backend/boot.js)
   - Sets window.XionexBackend = { enabled: false } off localhost or ?backend=off
   - Never downloads vendor/supabase.js when disabled
   - Dynamically loads adapters only when USE_SUPABASE is true
   ========================================================================== */

import { USE_SUPABASE, SEED_DEMO_FINANCIAL_DATA } from "./config.js";

if (!USE_SUPABASE) {
  window.XionexBackend = {
    enabled: false,
    seedDemoFinancialData: SEED_DEMO_FINANCIAL_DATA,
    ready: Promise.resolve(false),
  };
} else {
  let resolveReady;
  const ready = new Promise((res) => {
    resolveReady = res;
  });

  const api = {
    enabled: true,
    seedDemoFinancialData: SEED_DEMO_FINANCIAL_DATA,
    ready,
    auth: null,
    profile: null,
    money: null,
    notifications: null,
  };
  window.XionexBackend = api;

  Promise.all([
    import("./auth-adapter.js"),
    import("./profile-adapter.js"),
    import("./money-adapter.js"),
    import("./notifications-adapter.js"),
  ])
    .then(([authMod, profileMod, moneyMod, notifMod]) => {
      api.auth = {
        signUp: authMod.signUp,
        signIn: authMod.signIn,
        signOut: authMod.signOut,
        getSession: authMod.getSession,
        onAuthChange: authMod.onAuthChange,
      };
      api.profile = {
        get: profileMod.getProfile,
        update: profileMod.updateProfile,
      };
      api.money = {
        getWallets: moneyMod.getWallets,
        getTransactions: moneyMod.getTransactions,
        refreshAll: moneyMod.refreshAll,
        deposit: moneyMod.deposit,
        exchange: moneyMod.exchange,
        settle: moneyMod.settle,
        lookupRecipient: moneyMod.lookupRecipient,
        sendTransfer: moneyMod.sendTransfer,
        withdraw: moneyMod.withdraw,
        cancelPending: moneyMod.cancelPending,
        requestVerificationDemo: moneyMod.requestVerificationDemo,
        getCachedWallets: moneyMod.getCachedWallets,
        getCachedTransactions: moneyMod.getCachedTransactions,
        clearCache: moneyMod.clearCache,
        startPolling: moneyMod.startPolling,
        stopPolling: moneyMod.stopPolling,
        subscribe: moneyMod.subscribe,
        newIdempotencyKey: moneyMod.newIdempotencyKey,
      };
      api.notifications = {
        list: notifMod.list,
        unreadCount: notifMod.unreadCount,
        getCached: notifMod.getCached,
        markRead: notifMod.markRead,
        markAllRead: notifMod.markAllRead,
        clear: notifMod.clear,
        recordSignIn: notifMod.recordSignIn,
        recordEvent: notifMod.recordEvent,
        subscribe: notifMod.subscribe,
        start: notifMod.start,
        stop: notifMod.stop,
        clearCache: notifMod.clearCache,
      };
      resolveReady(true);
    })
    .catch((err) => {
      console.error("[XionexBackend] Boot failed:", err);
      resolveReady(false);
    });
}
