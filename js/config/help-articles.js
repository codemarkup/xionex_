/* ==========================================================================
   Xionex Help Center Articles — Single Source of Truth (/js/config/help-articles.js)
   - 18 realistic, accurate-for-this-demo articles across 6 topics:
     1. Sending money
     2. Exchange and rates
     3. Fees and limits
     4. Add money
     5. Account and verification
     6. Security
   - Clearly marked as a demo product (no real money moves)
   ========================================================================== */

(function (global) {
  "use strict";

  const Xionex = (global.Xionex = global.Xionex || {});

  const TOPICS = [
    "Sending money",
    "Exchange and rates",
    "Fees and limits",
    "Add money",
    "Account and verification",
    "Security",
  ];

  const UPDATED_DATE = "4 Dec 2026";

  const ARTICLES = [
    // ================= 1. SENDING MONEY =================
    {
      id: "send-how-it-works",
      topic: "Sending money",
      title: "How sending money works and how long it takes",
      summary: "Step-by-step guide to sending funds to a saved recipient or bank rail in Xionex.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open Send from the sidebar and pick a saved recipient or add a new one.",
        "Enter how much you want to send and choose the funded wallet you are paying from.",
        "Review the locked mid-market rate, transparent 0.35% fee, and enter the 6-digit demo verification code.",
        "Confirm the transfer. A 10-second Undo bar appears before anything is written to your wallet.",
      ],
      body: "In this Xionex demo product, no real money moves. Transfers to another Xionex wallet arrive in minutes, while simulated bank-rail payouts settle within 1 business day (represented by a 3-second clearing animation so you can test Pending and Completed states).",
      keywords: ["send", "transfer", "how long", "arrival", "time", "recipient", "rail"],
      related: ["send-cancel-30s", "send-undo-window", "send-pending-failed"],
    },
    {
      id: "send-undo-window",
      topic: "Sending money",
      title: "Using the 10-second Undo window before money leaves",
      summary: "Stop a transfer or exchange during the 10-second countdown without touching your balance.",
      updatedAt: UPDATED_DATE,
      steps: [
        "After pressing Send or Exchange on the Review screen, watch the bottom Undo bar.",
        "Click Undo (or press Esc to focus the Undo button, then press Enter) before the 10-second bar finishes.",
        "You return to the Review panel with all entered details intact and nothing written to your store.",
      ],
      body: "The 10-second Undo bar is built into both Send and Exchange in this demo workspace. Because nothing is committed to local storage until the countdown ends, cancelling during the Undo window leaves your balances and transaction history completely unchanged.",
      keywords: ["undo", "10 seconds", "cancel", "mistake", "stop", "esc"],
      related: ["send-cancel-30s", "send-how-it-works", "exchange-how-rate-lock-works"],
    },
    {
      id: "send-cancel-30s",
      topic: "Sending money",
      title: "How to cancel a pending transfer within 30 seconds",
      summary: "Cancel a submitted transfer while it is still clearing and return funds to your wallet.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Immediately after the 10-second Undo bar finishes, your transfer enters the Pending state.",
        "Click Cancel transfer on the result screen within the 30-second cancellation window.",
        "Confirm the cancellation dialog to immediately refund the principal and fee to your paying wallet.",
      ],
      body: "Once a transfer has finished clearing and moves to Completed, it can no longer be cancelled. In this demo product, simulated settlement takes a few seconds, giving you a quick window to test cancellation and refund flows.",
      keywords: ["cancel", "pending", "30 seconds", "refund", "stop transfer"],
      related: ["send-undo-window", "send-pending-failed", "send-how-it-works"],
    },
    {
      id: "send-pending-failed",
      topic: "Sending money",
      title: "Why a transfer can be Pending or Failed",
      summary: "Understand clearing statuses and what happens to your balance when a rail fails.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Pending means your transfer is currently clearing on the simulated local or bank rail.",
        "Failed means the receiving rail did not respond (you can simulate this anytime with ?debug=fail).",
        "When a transfer or exchange fails, no money leaves your wallet — click Try again to retry with your details preserved.",
      ],
      body: "Every Failed row in your Recent activity table and detail drawer explains why it failed and offers a one-click Try again action or Contact support prefilled with your XN reference number. This is a demo product using simulated rails.",
      keywords: ["pending", "failed", "status", "declined", "error", "try again", "debug"],
      related: ["send-cancel-30s", "send-how-it-works", "security-unusual-activity"],
    },
    {
      id: "find-xionex-id",
      topic: "Sending money",
      title: "Find your Xionex ID and share it",
      summary: "Locate your permanent XNX-DDDD-DDDD identifier on Dashboard, Receive, or Profile and share it safely.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open Receive from the sidebar, or look at your Balance card on the Dashboard or your Profile header.",
        "Your permanent Xionex ID appears in the format XNX-DDDD-DDDD (for example, XNX-4829-1037).",
        "Click Copy (or press C on Dashboard or Receive) to copy your ID, or choose Share to send a direct payment link.",
        "Share your Xionex ID with anyone on Xionex — they can pay you instantly without needing your phone number or bank details.",
      ],
      body: "Your Xionex ID never changes and includes a built-in check digit so typos are caught before money leaves a sender's wallet. In this demo workspace, transfers sent to a local Xionex ID arrive instantly.",
      keywords: ["xionex id", "xnx", "find", "share", "receive", "identifier", "copy"],
      related: ["pay-with-qr", "send-how-it-works", "send-undo-window"],
    },
    {
      id: "pay-with-qr",
      topic: "Sending money",
      title: "Pay someone with a QR code",
      summary: "Scan a Xionex QR code with your camera, upload a QR image, or paste a xionex:// payment link.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open Send from the sidebar and choose Scan QR in the Recipient step.",
        "Point your camera at a Xionex QR code, or choose Upload an image or Paste a code if you received the QR in chat.",
        "Verify the recipient's partial name and Xionex ID on the confirmation card, then choose Yes, continue.",
        "If the QR code included a requested amount, review it on the Amount step before continuing to Review and Send.",
      ],
      body: "Xionex QR codes encode a xionex://pay link containing the recipient's Xionex ID and optional currency, amount, note, and expiry time. If a payment request has expired, Xionex blocks it and prompts you to ask the sender for a fresh request.",
      keywords: ["qr", "scan", "camera", "upload", "pay", "xionex://", "request"],
      related: ["find-xionex-id", "send-how-it-works", "send-undo-window"],
    },

    // ================= 2. EXCHANGE AND RATES =================
    {
      id: "exchange-mid-market-rate",
      topic: "Exchange and rates",
      title: "What is the mid-market exchange rate?",
      summary: "Why Xionex uses the real global mid-market rate with zero hidden spread.",
      updatedAt: UPDATED_DATE,
      steps: [
        "The mid-market rate is the midpoint between buy and sell prices on global currency markets.",
        "Xionex never hides a markup inside the exchange rate — you see the interbank mid-market reference rate up front.",
        "Any fee is shown on its own transparent line before you confirm.",
      ],
      body: "In this Xionex demo workspace, live rates for USD, PKR, AED, SAR, GBP, EUR, and CAD are simulated locally with realistic ticks so you can test conversions, charts, and rate alerts offline or online with no real money.",
      keywords: ["mid-market", "exchange rate", "spread", "markup", "currency", "fx", "rate"],
      related: ["exchange-how-rate-lock-works", "fees-exchange-vs-send", "exchange-rate-alerts"],
    },
    {
      id: "exchange-how-rate-lock-works",
      topic: "Exchange and rates",
      title: "How the 30-second and 60-second rate lock works",
      summary: "Your conversion rate is held while you review so numbers never change silently.",
      updatedAt: UPDATED_DATE,
      steps: [
        "On Exchange, your mid-market rate is locked for 30 seconds with a visible countdown ring.",
        "On Send, your international transfer rate is locked for 60 seconds through the amount and review steps.",
        "If the timer reaches 0:00, Xionex refreshes the rate with a toast and requires you to accept any changed rate before continuing.",
      ],
      body: "Rate locks ensure the converter, summary card, review panel, and final receipt all share one single-source quote. In this demo product, rates refresh automatically when the timer expires.",
      keywords: ["rate lock", "30 seconds", "60 seconds", "expired", "refresh", "countdown"],
      related: ["exchange-mid-market-rate", "exchange-reverse-quote", "send-undo-window"],
    },
    {
      id: "exchange-rate-alerts",
      topic: "Exchange and rates",
      title: "Setting and managing target rate alerts",
      summary: "Get notified automatically when a currency pair hits your target rate.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open Exchange and click Add alert in the Rate alerts card (or click Set alert at this rate on the chart).",
        "Choose a currency pair, pick Above or Below, and enter a target within ±20% of the current rate.",
        "Toggle any alert on or off with its switch, or remove it with a 6-second Undo toast.",
      ],
      body: "When the market reference rate crosses your target (or when you test with ?debug=alert), Xionex marks the alert as Reached with a timestamp and adds an unread notification to the top-bar bell. This is a demo feature.",
      keywords: ["alert", "target", "notify", "notification", "above", "below", "chart"],
      related: ["exchange-mid-market-rate", "exchange-how-rate-lock-works", "exchange-reverse-quote"],
    },
    {
      id: "exchange-reverse-quote",
      topic: "Exchange and rates",
      title: "Converting by typing the exact amount you want to receive",
      summary: "Edit the 'You get' field to automatically calculate what you need to pay.",
      updatedAt: UPDATED_DATE,
      steps: [
        "On Exchange, click directly inside the 'You get' amount field and type your desired payout.",
        "Xionex recalculates 'You pay', the 0.25% fee, and your updated balances for both wallets.",
        "Look for the caption 'Calculated from what you want to receive' to confirm reverse-quote mode.",
      ],
      body: "Both 'You pay' and 'You get' stay locked to the same single-source quote and format cleanly with standard grouping when you leave the field. Remember that Max fills the highest payable amount after subtracting the fee.",
      keywords: ["you get", "reverse", "exact amount", "receive", "calculate", "swap"],
      related: ["exchange-how-rate-lock-works", "fees-exchange-vs-send", "exchange-mid-market-rate"],
    },

    // ================= 3. FEES AND LIMITS =================
    {
      id: "fees-exchange-vs-send",
      topic: "Fees and limits",
      title: "Understanding our 0.35% send fee and 0.25% exchange fee",
      summary: "Transparent percentage fees with clear minimums and zero hidden spread.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Sending money costs 0.35% of the send amount (minimum 0.50 in your paying currency; local PKR-to-PKR wallet transfers are free).",
        "Exchanging between your own wallets costs 0.25% of the paid amount (minimum 0.50 in your paying currency).",
        "Every fee is shown in the live summary before you confirm and recorded as its own Fee row in Recent activity.",
      ],
      body: "Because Xionex uses the mid-market rate with zero markup, the percentage fee shown in the summary is the only cost. All figures in this workspace are simulated demo values — no real charges occur.",
      keywords: ["fee", "fees", "0.25%", "0.35%", "cost", "minimum", "0.50", "pricing", "spread"],
      related: ["limits-daily-per-transfer", "exchange-mid-market-rate", "add-money-how-to"],
    },
    {
      id: "limits-daily-per-transfer",
      topic: "Fees and limits",
      title: "Daily and per-transfer limits explained",
      summary: "Check how much you can send or exchange per transaction and per day.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Minimum per transfer or exchange is 1.00 in your paying currency.",
        "Maximum per single transfer or exchange is PKR 500,000 equivalent.",
        "Your shared daily limit across Send and Exchange is PKR 1,000,000 equivalent, shown live under the amount field.",
      ],
      body: "Your remaining daily limit updates automatically as you complete demo transfers or exchanges. Completing identity verification in your profile checklist increases trust and unlocks full demo workspace features.",
      keywords: ["limit", "limits", "daily", "maximum", "minimum", "500,000", "1,000,000", "cap"],
      related: ["fees-exchange-vs-send", "account-verify-identity", "send-how-it-works"],
    },
    {
      id: "fees-receipts-and-references",
      topic: "Fees and limits",
      title: "Reading receipts and XN reference numbers",
      summary: "Every deposit, send, exchange, and fee gets a sequential XN-0000NN reference.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open any row in Recent activity on your Dashboard to view its full Transaction receipt drawer.",
        "Click Copy next to the XN-0000NN reference number to paste it into a support request.",
        "On Send and Exchange result screens, click Download receipt to print or save a clean receipt copy.",
      ],
      body: "Reference numbers use IBM Plex Mono so every digit is easy to distinguish. Support tickets use a separate SP-0000NN sequence so you can link a transaction reference to a support conversation.",
      keywords: ["receipt", "reference", "xn-", "download", "print", "pdf", "copy"],
      related: ["fees-exchange-vs-send", "send-pending-failed", "account-demo-data"],
    },

    // ================= 4. ADD MONEY =================
    {
      id: "add-money-how-to",
      topic: "Add money",
      title: "How to add demo money to any currency wallet",
      summary: "Top up PKR, USD, AED, SAR, GBP, EUR, or CAD instantly inside the demo workspace.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Click Add money on your Dashboard hero card, or use the inline Add money link when an amount exceeds your balance.",
        "Pick any of the 7 supported currencies and enter an amount between 1 and 1,000,000.",
        "Submit to credit your wallet immediately without leaving your current Send or Exchange form.",
      ],
      body: "This is a demo product — Add money credits simulated local-storage balances only and never connects to a real bank card or account. You can also append ?debug=funds to Exchange to seed PKR 250,000 and USD 2,000 for testing.",
      keywords: ["add money", "deposit", "top up", "balance", "fund", "wallet", "debug"],
      related: ["add-money-supported-currencies", "fees-exchange-vs-send", "account-demo-data"],
    },
    {
      id: "add-money-supported-currencies",
      topic: "Add money",
      title: "Supported currencies and multi-wallet balances",
      summary: "Hold and convert across 7 global currencies in one Xionex workspace.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Xionex supports 7 currencies: USD, PKR, AED, SAR, GBP, EUR, and CAD.",
        "Each wallet has its own masked account number (for example •••• 0011) and independent balance.",
        "Your Dashboard hero card aggregates all wallets into one total in your display currency.",
      ],
      body: "Empty wallets stay out of your way until you fund them or toggle 'Show empty wallets' in your wallets strip. All currency metadata and formatting come from one shared configuration in this demo app.",
      keywords: ["currencies", "wallets", "usd", "pkr", "aed", "sar", "gbp", "eur", "cad"],
      related: ["add-money-how-to", "exchange-mid-market-rate", "account-demo-data"],
    },

    // ================= 5. ACCOUNT AND VERIFICATION =================
    {
      id: "account-verify-identity",
      topic: "Account and verification",
      title: "How to complete your profile and verify identity",
      summary: "Finish the 4-step verification checklist on your Dashboard.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Check the Complete your profile card on the right side of your Dashboard.",
        "Confirm your email, phone number, identity document, and first demo deposit.",
        "Your progress ring updates immediately as each item is completed.",
      ],
      body: "Identity verification in Xionex is simulated locally for demonstration purposes — never enter real passport numbers, national IDs, or banking credentials into this demo workspace.",
      keywords: ["verify", "verification", "kyc", "identity", "profile", "checklist"],
      related: ["limits-daily-per-transfer", "account-demo-data", "security-two-step-codes"],
    },
    {
      id: "account-demo-data",
      topic: "Account and verification",
      title: "About this demo workspace and local storage",
      summary: "How Xionex stores your balances, activity, alerts, and support tickets locally.",
      updatedAt: UPDATED_DATE,
      steps: [
        "All balances, transactions, rate alerts, and support requests live in your browser's localStorage under the xionex: namespace.",
        "No real money moves and no data is sent to an external bank or server.",
        "Signing out clears your active session while keeping your demo workspace ready when you sign back in.",
      ],
      body: "Xionex is an interactive fintech UX demonstration. You can test edge cases safely using query flags such as ?debug=funds, ?debug=fail, ?debug=alert, and ?debug=incident.",
      keywords: ["demo", "local storage", "reset", "data", "real money", "privacy"],
      related: ["add-money-how-to", "account-verify-identity", "fees-receipts-and-references"],
    },

    // ================= 6. SECURITY =================
    {
      id: "security-unusual-activity",
      topic: "Security",
      title: "What to do if you see unusual activity on your account",
      summary: "Immediate steps to report suspicious transfers and protect your workspace.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Open the suspicious transaction in Recent activity and copy its XN-0000NN reference.",
        "Click Report suspicious activity in the Contact support card on this page (it opens a high-priority Security request).",
        "Sign out of shared devices and review your recent Send and Exchange activity.",
      ],
      body: "If a pending transfer was started by mistake, cancel it within 30 seconds on the result screen. Because this is a demo product, reporting suspicious activity creates a local SP-0000NN ticket so you can test the support workflow safely.",
      keywords: ["suspicious", "fraud", "unusual", "hacked", "unauthorized", "security", "report"],
      related: ["security-two-step-codes", "send-cancel-30s", "send-pending-failed"],
    },
    {
      id: "security-two-step-codes",
      topic: "Security",
      title: "Why Send asks for a 6-digit code (and Exchange does not)",
      summary: "How Xionex balances security with speed across external vs. internal moves.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Sending money to an external recipient requires a 6-digit verification code (shown in a demo toast on Review).",
        "Three wrong code attempts lock the transfer for 30 seconds to prevent guessing.",
        "Exchanging between your own wallets skips the code because money stays inside your own account.",
      ],
      body: "Verification codes are never saved to storage in this demo app. You can paste all 6 digits at once or type them across the individual monospace code boxes.",
      keywords: ["code", "otp", "6-digit", "2fa", "verification", "lockout", "security"],
      related: ["security-unusual-activity", "security-session-timeout", "send-how-it-works"],
    },
    {
      id: "security-session-timeout",
      topic: "Security",
      title: "Automatic sign-out and keyboard shortcuts",
      summary: "How Xionex protects idle sessions and keeps shortcuts safe while typing.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Protected pages check your active session on load and redirect to Sign in if signed out.",
        "Press Ctrl+K anywhere to jump between Home, Send, Exchange, Support, and System status.",
        "Single-key shortcuts (/, N, S, M, ?) automatically pause whenever your cursor is inside a text input.",
      ],
      body: "You can also press Ctrl+Shift+H at any time to open Evaluator Mode and inspect the Nielsen usability heuristics tagged across every screen in this demo product.",
      keywords: ["session", "sign out", "shortcuts", "ctrl+k", "idle", "evaluator", "security"],
      related: ["security-two-step-codes", "security-unusual-activity", "account-demo-data"],
    },
    {
      id: "withdraw-fees-timing",
      topic: "Fees and limits",
      title: "Withdrawal fees and payout timing",
      summary: "Exact fee rules and arrival times for JazzCash, Easypaisa, and Pakistani bank withdrawals in PKR.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Mobile wallets (JazzCash, Easypaisa): 1% of the PKR payout (minimum PKR 25, maximum PKR 500), arriving within minutes.",
        "Pakistani bank accounts (HBL, Meezan Bank, UBL, Allied Bank, MCB): flat PKR 50 up to PKR 100,000 payout, and PKR 100 above PKR 100,000, arriving same day.",
        "If you withdraw from a non-PKR wallet, a separate 0.25% exchange fee (minimum 0.50 in source currency) is shown upfront.",
      ],
      body: "Minimum withdrawal is PKR 500. Per-withdrawal and daily limits follow your verification tier in Profile. In this demo build, no real payout partner is connected and no real money moves.",
      keywords: ["withdraw", "withdrawal", "fee", "fees", "timing", "jazzcash", "easypaisa", "bank", "iban", "pkr"],
      related: ["withdraw-why-failed", "send-undo-window", "send-cancel-30s"],
    },
    {
      id: "withdraw-why-failed",
      topic: "Sending money",
      title: "Why a withdrawal can fail and how refunds work",
      summary: "Common reasons a payout is returned and how your full balance and fee are restored.",
      updatedAt: UPDATED_DATE,
      steps: [
        "Account holder name mismatch: the name on your bank or mobile wallet should match your Xionex account name.",
        "Invalid account or IBAN: Pakistani IBANs must be 24 characters starting with PK and pass the mod-97 check; mobile numbers must be 11 digits starting with 03.",
        "If a payout fails or you cancel it within 30 seconds while Pending, the full withdrawal amount and fee are returned immediately to your wallet.",
      ],
      body: "You can retry from the Failed screen without re-entering your details, or open Support with the transaction reference prefilled. In this demo build, append ?debug=fail to test the failed state and automatic refund.",
      keywords: ["withdraw", "failed", "refund", "cancel", "iban", "mismatch", "returned"],
      related: ["withdraw-fees-timing", "send-pending-failed", "send-cancel-30s"],
    },
  ];

  function getAll() {
    return ARTICLES.slice();
  }

  function getById(id) {
    return ARTICLES.find((a) => a.id === id) || null;
  }

  function getByTopic(topic) {
    if (!topic || topic === "All") return getAll();
    return ARTICLES.filter((a) => a.topic === topic);
  }

  Xionex.helpArticles = {
    TOPICS,
    LIST: ARTICLES,
    getAll,
    getById,
    getByTopic,
  };
})(window);
