/**
 * Adaptive Hardware, Network & Battery Profiler (Remedies #1 & #2) +
 * Idle Vendor/WASM Cache Prewarmer.
 */

export interface AdaptiveDeviceProfile {
  preferCompactModels: boolean;
  batchConcurrency: 1 | 2 | 3;
  isEcoThrottled: boolean;
  saveData: boolean;
  effectiveType: string;
  cores: number;
  summary: string;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface NavigatorWithDeviceInfo extends Navigator {
  connection?: NetworkInformationLike;
  deviceMemory?: number;
  getBattery?: () => Promise<{ charging: boolean; level: number }>;
}

/**
 * Computes safe concurrency and AI precision defaults for desktop vs mobile/low-end hardware.
 */
export function getAdaptiveDeviceProfile(): AdaptiveDeviceProfile {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return {
      preferCompactModels: false,
      batchConcurrency: 2,
      isEcoThrottled: false,
      saveData: false,
      effectiveType: "4g",
      cores: 4,
      summary: "Default desktop profile",
    };
  }

  const nav = navigator as NavigatorWithDeviceInfo;
  const saveData = Boolean(nav.connection?.saveData);
  const effectiveType = nav.connection?.effectiveType || "4g";
  const cores = navigator.hardwareConcurrency || 4;
  const memGb = nav.deviceMemory ?? 8;
  const isCoarseMobile =
    window.innerWidth < 1024 ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(pointer: coarse)").matches);

  const slowNet =
    saveData || effectiveType === "slow-2g" || effectiveType === "2g" || effectiveType === "3g";
  const lowHardware = cores <= 4 || memGb <= 4 || isCoarseMobile;

  const preferCompactModels = slowNet || isCoarseMobile || memGb <= 4;
  const batchConcurrency: 1 | 2 | 3 = lowHardware ? 1 : cores >= 8 ? 3 : 2;

  return {
    preferCompactModels,
    batchConcurrency,
    isEcoThrottled: lowHardware,
    saveData,
    effectiveType,
    cores,
    summary: lowHardware
      ? `Eco mode (${cores} cores, concurrency 1)`
      : `Turbo (${cores} cores, concurrency ${batchConcurrency})`,
  };
}

/**
 * Checks Battery Status API (when exposed by Chromium) to throttle concurrency if <25% discharging.
 */
export async function probeBatteryEcoState(): Promise<{
  lowBattery: boolean;
  levelPercent: number | null;
}> {
  if (typeof navigator === "undefined") {
    return { lowBattery: false, levelPercent: null };
  }
  const nav = navigator as NavigatorWithDeviceInfo;
  if (typeof nav.getBattery !== "function") {
    return { lowBattery: false, levelPercent: null };
  }
  try {
    const bat = await nav.getBattery();
    const levelPercent = Math.round((bat.level ?? 1) * 100);
    return {
      lowBattery: !bat.charging && (bat.level ?? 1) < 0.25,
      levelPercent,
    };
  } catch {
    return { lowBattery: false, levelPercent: null };
  }
}

let prewarmScheduled = false;

/**
 * Pre-warms critical local worker binaries into SW/HTTP cache during idle CPU time
 * unless Save-Data or 2G cellular throttling is active.
 */
export function scheduleIdleVendorPrewarm(): void {
  if (prewarmScheduled || typeof window === "undefined") return;
  const profile = getAdaptiveDeviceProfile();
  if (profile.saveData || profile.effectiveType === "slow-2g" || profile.effectiveType === "2g") {
    return;
  }
  prewarmScheduled = true;

  const runPrewarm = () => {
    const urls = ["/vendor/pdf.worker.min.mjs", "/vendor/ffmpeg/ffmpeg-worker.mjs"];
    for (const url of urls) {
      fetch(url, { cache: "force-cache" }).catch(() => undefined);
    }
  };

  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(runPrewarm, { timeout: 4000 });
  } else {
    setTimeout(runPrewarm, 2500);
  }
}

export interface BrowserCapabilityStatus {
  wasmSupported: boolean;
  webGpuSupported: boolean;
  webCodecsSupported: boolean;
  sharedArrayBuffer: boolean;
  isSafariIOS: boolean;
  hasFallbackNotice: boolean;
  fallbackNotice: string | null;
}

/**
 * Inspects browser runtime APIs (WASM, WebGPU, WebCodecs, SharedArrayBuffer, iOS Safari)
 * so the workspace can expose an honest compatibility notice when fallbacks are active.
 */
export function detectBrowserCapabilities(): BrowserCapabilityStatus {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      wasmSupported: true,
      webGpuSupported: false,
      webCodecsSupported: false,
      sharedArrayBuffer: false,
      isSafariIOS: false,
      hasFallbackNotice: false,
      fallbackNotice: null,
    };
  }

  const wasmSupported = typeof WebAssembly === "object";
  const webGpuSupported =
    typeof navigator !== "undefined" &&
    "gpu" in (navigator as unknown as Record<string, unknown>);
  const webCodecsSupported =
    "VideoEncoder" in window && "VideoDecoder" in window;
  const sharedArrayBuffer =
    Boolean(window.crossOriginIsolated) && typeof SharedArrayBuffer !== "undefined";

  const ua = navigator.userAgent || "";
  const isIOS = /iP(hone|ad|od)/i.test(ua);
  const isSafari = /Safari/i.test(ua) && !/CriOS|FxiOS|Chrome|Android/i.test(ua);
  const isSafariIOS = isIOS && isSafari;

  if (!wasmSupported) {
    return {
      wasmSupported,
      webGpuSupported,
      webCodecsSupported,
      sharedArrayBuffer,
      isSafariIOS,
      hasFallbackNotice: true,
      fallbackNotice:
        "WebAssembly is disabled in this browser. Local PDF/OCR/WASM tools require a modern browser with WASM enabled.",
    };
  }

  if (isSafariIOS) {
    return {
      wasmSupported,
      webGpuSupported,
      webCodecsSupported,
      sharedArrayBuffer,
      isSafariIOS,
      hasFallbackNotice: true,
      fallbackNotice:
        "iOS Safari detected: AI cutouts & FFmpeg automatically switch to single-threaded CPU/WASM compatibility mode to avoid mobile memory limits.",
    };
  }

  if (!webCodecsSupported || !sharedArrayBuffer) {
    return {
      wasmSupported,
      webGpuSupported,
      webCodecsSupported,
      sharedArrayBuffer,
      isSafariIOS,
      hasFallbackNotice: true,
      fallbackNotice: !sharedArrayBuffer
        ? "Multi-thread SharedArrayBuffer unavailable in this context — FFmpeg automatically uses safe single-threaded WASM fallback."
        : "Hardware WebCodecs GPU encoding unavailable in this browser — video conversion uses single/multi-threaded FFmpeg WASM fallback.",
    };
  }

  return {
    wasmSupported,
    webGpuSupported,
    webCodecsSupported,
    sharedArrayBuffer,
    isSafariIOS,
    hasFallbackNotice: false,
    fallbackNotice: null,
  };
}
