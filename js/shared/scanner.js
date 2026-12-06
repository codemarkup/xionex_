/* ==========================================================================
   Xionex QR Scanner Module (/js/shared/scanner.js)
   - Uses native BarcodeDetector (formats: ["qr_code"]) when supported
   - Fallback: optional vendored /js/vendor/jsqr.min.js (the sole library
     exception in the project, lazy-loaded only when BarcodeDetector is absent)
   - API: startCamera(videoEl, onDetect), stop(), decodeImage(file), demoScan(payload)
   - Typed errors: PERMISSION_DENIED, NO_CAMERA, INSECURE_CONTEXT, UNREADABLE_IMAGE
   - Always stops all camera tracks on stop(), Esc, pagehide, visibilitychange
   ========================================================================== */

let activeStream = null;
let rafId = null;
let scanning = false;
let escHandler = null;
let hideHandler = null;
let jsqrLoadPromise = null;

function makeError(code, message) {
  return { ok: false, code, message };
}

function loadJsQrFallback() {
  if (typeof window !== "undefined" && typeof window.jsQR === "function") {
    return Promise.resolve(window.jsQR);
  }
  if (jsqrLoadPromise) return jsqrLoadPromise;
  jsqrLoadPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "./js/vendor/jsqr.min.js";
    script.async = true;
    script.onload = () => resolve(typeof window.jsQR === "function" ? window.jsQR : null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
  return jsqrLoadPromise;
}

export function stop() {
  scanning = false;
  if (rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore
      }
    });
    activeStream = null;
  }
  if (escHandler) {
    document.removeEventListener("keydown", escHandler, true);
    escHandler = null;
  }
  if (hideHandler) {
    window.removeEventListener("pagehide", hideHandler);
    document.removeEventListener("visibilitychange", hideHandler);
    hideHandler = null;
  }
}

export async function startCamera(videoEl, onDetect, onStopped) {
  stop();

  if (typeof window !== "undefined" && !window.isSecureContext) {
    return makeError(
      "INSECURE_CONTEXT",
      "Camera scanning requires HTTPS or localhost. Use 'Upload QR image' or paste the Xionex ID instead."
    );
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return makeError(
      "NO_CAMERA",
      "No camera API is available in this browser. Upload a QR image or paste the Xionex ID."
    );
  }

  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
  } catch (err) {
    const name = err && err.name ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return makeError(
        "PERMISSION_DENIED",
        "Camera permission was denied. Allow camera access in your browser, or upload a QR image."
      );
    }
    return makeError(
      "NO_CAMERA",
      "No camera found on this device. Upload a QR image or paste the Xionex ID."
    );
  }

  activeStream = stream;
  scanning = true;

  if (videoEl) {
    videoEl.srcObject = stream;
    videoEl.setAttribute("playsinline", "true");
    try {
      await videoEl.play();
    } catch {
      // Ignore autoplay restriction
    }
  }

  escHandler = (e) => {
    if (e.key === "Escape") {
      stop();
      if (typeof onStopped === "function") onStopped("escape");
    }
  };
  hideHandler = (e) => {
    if (document.visibilityState === "hidden" || (e && e.type === "pagehide")) {
      stop();
      if (typeof onStopped === "function") onStopped("pagehide");
    }
  };
  document.addEventListener("keydown", escHandler, true);
  window.addEventListener("pagehide", hideHandler);
  document.addEventListener("visibilitychange", hideHandler);

  let detector = null;
  if (typeof window.BarcodeDetector === "function") {
    try {
      const fmts =
        typeof window.BarcodeDetector.getSupportedFormats === "function"
          ? await window.BarcodeDetector.getSupportedFormats()
          : ["qr_code"];
      if (!Array.isArray(fmts) || fmts.includes("qr_code")) {
        detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      }
    } catch {
      detector = null;
    }
  }
  let jsQR = detector ? null : await loadJsQrFallback();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  let lastScanMs = 0;

  const tick = async () => {
    if (!scanning || !videoEl) return;
    const now = Date.now();
    try {
      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && now - lastScanMs >= 140) {
        lastScanMs = now;
        if (detector) {
          try {
            const codes = await detector.detect(videoEl);
            if (codes && codes.length && codes[0].rawValue) {
              const val = codes[0].rawValue;
              stop();
              if (typeof onDetect === "function") onDetect(val);
              return;
            }
          } catch {
            detector = null;
            if (!jsQR) jsQR = await loadJsQrFallback();
          }
        }
        if (!detector && jsQR && ctx) {
          const vw = videoEl.videoWidth;
          const vh = videoEl.videoHeight;
          const scale = vw > 640 ? 640 / vw : 1;
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
          if (found && found.data) {
            stop();
            if (typeof onDetect === "function") onDetect(found.data);
            return;
          }
        }
      }
    } catch {
      // Keep scanning
    }
    if (scanning) rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);
  return { ok: true };
}

export async function decodeImage(file) {
  if (!file || (!file.type.startsWith("image/") && !/\.(png|jpe?g|webp)$/i.test(file.name || ""))) {
    return makeError("UNREADABLE_IMAGE", "Choose a PNG or JPG image containing a clear QR code.");
  }

  let bitmap = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return makeError("UNREADABLE_IMAGE", "Couldn't read that image file. Try a clearer PNG or JPG.");
  }

  try {
    if (typeof window.BarcodeDetector === "function") {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      const codes = await detector.detect(bitmap);
      if (codes && codes.length && codes[0].rawValue) {
        return { ok: true, value: codes[0].rawValue };
      }
    } else {
      const jsQR = await loadJsQrFallback();
      if (jsQR) {
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const found = jsQR(img.data, img.width, img.height);
        if (found && found.data) return { ok: true, value: found.data };
      }
    }
  } catch {
    // Fall through
  }

  return makeError("UNREADABLE_IMAGE", "No readable QR code found in that image. Try a sharper screenshot.");
}

export function demoScan(payload) {
  const val = String(payload || "").trim();
  if (!val) return makeError("UNREADABLE_IMAGE", "No demo payload provided.");
  return { ok: true, value: val };
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.scanner = { startCamera, stop, decodeImage, demoScan };
}
