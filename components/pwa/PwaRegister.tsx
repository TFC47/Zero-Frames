"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Wifi, WifiOff, Share2, X } from "lucide-react";
import { scheduleIdleVendorPrewarm } from "@/lib/runtime/deviceProfile";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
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

/**
 * Registers the Zero-Frames PWA Service Worker (#1), tracks offline connectivity,
 * surfaces a 1-click Install App pill when eligible, and forwards mobile Web Share
 * Target payloads (`/?shared=1`) into the active tool via `zf:shared-files`.
 */
export function PwaRegister() {
  const isOnline = useSyncExternalStore(
    subscribeOnline,
    getOnlineSnapshot,
    getServerOnlineSnapshot
  );
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [swReady, setSwReady] = useState(false);
  const [sharedBannerCount, setSharedBannerCount] = useState(0);

  useEffect(() => {
    let active = true;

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
          if (active) setSwReady(true);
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

    return () => {
      active = false;
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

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

  if (!installPrompt && isOnline && !swReady && sharedBannerCount === 0) {
    return null;
  }

  return (
    <div className="fixed bottom-20 md:bottom-5 left-4 z-40 flex flex-col items-start gap-2 pointer-events-none">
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

      <div className="pointer-events-auto flex items-center gap-2">
        {!isOnline && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/90 px-3 py-1.5 text-xs font-medium text-white">
            <WifiOff className="h-3.5 w-3.5 text-cyan-300" />
            Offline Mode
          </span>
        )}
        {isOnline && swReady && !installPrompt && (
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/85 px-2.5 py-1 text-[11px] font-medium text-white/60">
            <Wifi className="h-3 w-3 text-cyan-400" />
            Offline Ready
          </span>
        )}
        {installPrompt && (
          <button
            type="button"
            onClick={handleInstallClick}
            className="inline-flex items-center gap-1.5 rounded-full bg-cyan-400 px-3.5 py-1.5 text-xs font-semibold text-black shadow-lg hover:bg-cyan-300 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Install App
          </button>
        )}
      </div>
    </div>
  );
}
