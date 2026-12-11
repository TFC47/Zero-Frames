"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Wifi, WifiOff, Share2, X } from "lucide-react";
import { scheduleIdleVendorPrewarm } from "@/lib/runtime/deviceProfile";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const OFFLINE_TOAST_SEEN_KEY = "zf:offline-toast-seen";
const INSTALL_DISMISSED_KEY = "zf:install-dismissed";
const INSTALL_DISMISSED_EVENT = "zf:install-dismissed-change";
export const PWA_STATUS_EVENT = "zf:pwa-status";
export const PWA_INSTALL_REQUEST_EVENT = "zf:request-pwa-install";

export interface PwaStatusSnapshot {
  isOnline: boolean;
  swReady: boolean;
  canInstall: boolean;
}

const subscribeOnline = (callback: () => void) => {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
};

const getOnlineSnapshot = () =>
  typeof navigator !== "undefined" ? navigator.onLine : true;
const getServerOnlineSnapshot = () => true;

const subscribeInstallDismissed = (callback: () => void) => {
  window.addEventListener(INSTALL_DISMISSED_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(INSTALL_DISMISSED_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
};

const getInstallDismissedSnapshot = () => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
};
const getServerInstallDismissedSnapshot = () => false;

function publishPwaStatus(detail: PwaStatusSnapshot) {
  if (typeof window === "undefined") return;
  (window as Window & { __zfPwaStatus?: PwaStatusSnapshot }).__zfPwaStatus =
    detail;
  window.dispatchEvent(new CustomEvent<PwaStatusSnapshot>(PWA_STATUS_EVENT, { detail }));
}

/**
 * Registers the Zero-Frames PWA Service Worker (#1), tracks offline connectivity,
 * surfaces a brief auto-dismissing Offline Ready toast and dismissible Install pill
 * without overlapping mobile tool controls, emits status into the mobile drawer,
 * and forwards mobile Web Share Target payloads (`/?shared=1`) into `zf:shared-files`.
 */
export function PwaRegister() {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const installDismissed = useSyncExternalStore(
    subscribeInstallDismissed,
    getInstallDismissedSnapshot,
    getServerInstallDismissedSnapshot
  );
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [swReady, setSwReady] = useState(false);
  const [showOfflineToast, setShowOfflineToast] = useState(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState(false);
  const [sharedBannerCount, setSharedBannerCount] = useState(0);

  useEffect(() => {
    publishPwaStatus({
      isOnline,
      swReady,
      canInstall: Boolean(installPrompt),
    });
  }, [isOnline, swReady, installPrompt]);

  useEffect(() => {
    let active = true;
    let offlineToastTimer: number | null = null;

    if (typeof window === "undefined") return;

    const onBeforeInstall = (ev: Event) => {
      ev.preventDefault();
      if (active) {
        setInstallPrompt(ev as BeforeInstallPromptEvent);
      }
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(() => {
          if (!active) return;
          setSwReady(true);
          try {
            if (!window.sessionStorage.getItem(OFFLINE_TOAST_SEEN_KEY)) {
              window.sessionStorage.setItem(OFFLINE_TOAST_SEEN_KEY, "1");
              setShowOfflineToast(true);
              offlineToastTimer = window.setTimeout(() => {
                if (active) setShowOfflineToast(false);
              }, 4000);
            }
          } catch {
            // Ignore sessionStorage restrictions
          }
          scheduleIdleVendorPrewarm();
        })
        .catch(() => {
          // Service worker registration skipped on unsupported origins
          scheduleIdleVendorPrewarm();
        });
    } else {
      scheduleIdleVendorPrewarm();
    }

    // Consume Web Share Target files staged by /sw.js
    const params = new URLSearchParams(window.location.search);
    if (params.get("shared") === "1" && "caches" in window) {
      (async () => {
        try {
          const cache = await caches.open("zero-frames-share-v1");
          const manifestRes = await cache.match("/__zf_shared__/manifest.json");
          if (!manifestRes) return;
          const urls = (await manifestRes.json()) as string[];
          const sharedFiles: File[] = [];
          for (const keyUrl of urls) {
            const res = await cache.match(keyUrl);
            if (!res) continue;
            const blob = await res.blob();
            const rawName = res.headers.get("X-ZF-Filename") || "shared-file";
            const filename = decodeURIComponent(rawName);
            sharedFiles.push(
              new File([blob], filename, {
                type: res.headers.get("Content-Type") || blob.type,
              })
            );
            await cache.delete(keyUrl);
          }
          await cache.delete("/__zf_shared__/manifest.json");
          if (active && sharedFiles.length > 0) {
            setSharedBannerCount(sharedFiles.length);
            window.dispatchEvent(
              new CustomEvent("zf:shared-files", { detail: { files: sharedFiles } })
            );
            const cleanUrl = window.location.pathname + window.location.hash;
            window.history.replaceState({}, "", cleanUrl);
          }
        } catch {
          // Ignore invalid share cache
        }
      })();
    }

    const installPromptRef = { current: installPrompt };
    const onInstallRequest = () => {
      const promptEv = installPromptRef.current;
      if (promptEv) {
        void promptEv.prompt().then(() => promptEv.userChoice).then((res) => {
          if (res.outcome === "accepted") {
            setInstallPrompt(null);
          }
        }).catch(() => setInstallPrompt(null));
      }
    };
    window.addEventListener(PWA_INSTALL_REQUEST_EVENT, onInstallRequest);

    return () => {
      active = false;
      if (offlineToastTimer !== null) {
        window.clearTimeout(offlineToastTimer);
      }
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener(PWA_INSTALL_REQUEST_EVENT, onInstallRequest);
    };
  }, [installPrompt]);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    try {
      await installPrompt.prompt();
      const res = await installPrompt.userChoice;
      if (res.outcome === "accepted") {
        setInstallPrompt(null);
      }
    } catch {
      setInstallPrompt(null);
    }
  };

  const handleDismissInstall = () => {
    try {
      window.localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
      window.dispatchEvent(new Event(INSTALL_DISMISSED_EVENT));
    } catch {
      // Ignore localStorage restrictions
    }
  };

  const showOfflineStatusPill = !isOnline && !offlineBannerDismissed;
  const showInstallPill = Boolean(installPrompt) && !installDismissed;

  if (
    !showInstallPill &&
    !showOfflineStatusPill &&
    !showOfflineToast &&
    sharedBannerCount === 0
  ) {
    return null;
  }

  return (
    <div className="fixed top-20 right-4 z-40 flex flex-col items-end gap-2 max-w-[calc(100vw-2rem)] pointer-events-none">
      {sharedBannerCount > 0 && (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-cyan-400/40 bg-[#081216] px-3.5 py-2 text-xs text-white shadow-xl">
          <Share2 className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
          <span>
            Received <strong className="text-cyan-300">{sharedBannerCount}</strong>{" "}
            shared file{sharedBannerCount > 1 ? "s" : ""}
          </span>
          <button
            type="button"
            onClick={() => setSharedBannerCount(0)}
            className="text-white/55 hover:text-white"
            aria-label="Dismiss shared notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showOfflineStatusPill && (
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/95 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <WifiOff className="h-3.5 w-3.5 text-cyan-300" />
          <span>Offline Mode</span>
          <button
            type="button"
            onClick={() => setOfflineBannerDismissed(true)}
            className="text-white/55 hover:text-white"
            aria-label="Dismiss offline notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showOfflineToast && isOnline && swReady && (
        <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-[#081216]/95 px-3 py-1.5 text-xs font-medium text-white shadow-lg">
          <Wifi className="h-3.5 w-3.5 text-cyan-400" />
          <span>Offline Ready</span>
          <button
            type="button"
            onClick={() => setShowOfflineToast(false)}
            className="text-white/55 hover:text-white"
            aria-label="Dismiss offline ready toast"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {showInstallPill && (
        <div className="pointer-events-auto inline-flex items-center rounded-full bg-cyan-400 text-black shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={handleInstallClick}
            className="inline-flex items-center gap-1.5 pl-3.5 pr-2 py-1.5 text-xs font-semibold hover:bg-cyan-300 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Install App</span>
          </button>
          <button
            type="button"
            onClick={handleDismissInstall}
            aria-label="Dismiss install prompt"
            className="px-2 py-1.5 border-l border-black/15 hover:bg-cyan-300 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
