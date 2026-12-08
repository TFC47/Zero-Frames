"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Rocket,
  Monitor,
  Archive,
  Download,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import {
  LAUNCH_KIT_TARGETS,
  renderDeviceMockupCanvas,
  renderLaunchKitAsset,
  type MockupFrameStyle,
} from "@/lib/launch/launchKitComposer";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import { createBatchZip } from "@/lib/zip/batchZip";
import {
  formatBytes,
  getBaseFilename,
  triggerDownload,
} from "@/lib/utils/formatters";

interface GeneratedKitCard {
  id: string;
  label: string;
  platform: string;
  filename: string;
  previewUrl: string;
  blob: Blob;
}

export function LaunchKitModule() {
  const { createUrl, revokeUrl } = useObjectUrls();
  const [tab, setTab] = useState<"ad-kit" | "mockup">("ad-kit");

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const sourceImgRef = useRef<HTMLImageElement | null>(null);

  // Ad Launch Kit options
  const [autoCutout, setAutoCutout] = useState<boolean>(false);
  const [useUniformBackdrop, setUseUniformBackdrop] = useState<boolean>(false);
  const [overrideBgHex, setOverrideBgHex] = useState<string>("#060606");
  const [headlineBadge, setHeadlineBadge] = useState<string>("");
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [kitCards, setKitCards] = useState<GeneratedKitCard[]>([]);

  // Device Mockup options
  const [frameStyle, setFrameStyle] = useState<MockupFrameStyle>("macos");
  const [titleText, setTitleText] = useState<string>("Zero-Frames Preview");
  const [urlText, setUrlText] = useState<string>("https://nxt-apex.vercel.app");
  const [backdropMode, setBackdropMode] = useState<
    "midnight-cyan" | "pure-black" | "crisp-white"
  >("midnight-cyan");
  const [paddingPx, setPaddingPx] = useState<number>(64);
  const [cornerRadiusPx, setCornerRadiusPx] = useState<number>(22);
  const [aspect, setAspect] = useState<"auto" | "16:9" | "4:3" | "1:1">("auto");
  const [mockupPreviewUrl, setMockupPreviewUrl] = useState<string | null>(null);
  const [mockupBlob, setMockupBlob] = useState<Blob | null>(null);

  useEffect(() => {
    const dirty = Boolean(sourceFile || kitCards.length > 0 || mockupBlob);
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "launch-kit", dirty } })
    );
  }, [kitCards.length, mockupBlob, sourceFile]);

  const rebuildMockup = async (imgEl: HTMLImageElement) => {
    const canvas = renderDeviceMockupCanvas(imgEl, {
      frameStyle,
      titleText,
      urlText,
      backdropMode,
      paddingPx,
      cornerRadiusPx,
      aspect,
    });
    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/png")
    );
    if (!blob) return;
    const nextUrl = createUrl(blob);
    setMockupPreviewUrl((prev) => {
      if (prev) revokeUrl(prev);
      return nextUrl;
    });
    setMockupBlob(blob);
  };

  const loadSourceImage = async (file: File) => {
    setSourceFile(file);
    const url = createUrl(file);
    setSourceUrl((prev) => {
      if (prev) revokeUrl(prev);
      return url;
    });

    const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode uploaded image"));
      el.src = url;
    });
    sourceImgRef.current = imgEl;
    setKitCards((prev) => {
      prev.forEach((c) => revokeUrl(c.previewUrl));
      return [];
    });
    setStatusMsg(null);
    await rebuildMockup(imgEl);
  };

  const handleClearLaunchWorkspace = () => {
    kitCards.forEach((c) => revokeUrl(c.previewUrl));
    if (sourceUrl) revokeUrl(sourceUrl);
    if (mockupPreviewUrl) revokeUrl(mockupPreviewUrl);
    sourceImgRef.current = null;
    setSourceFile(null);
    setSourceUrl(null);
    setMockupPreviewUrl(null);
    setMockupBlob(null);
    setKitCards([]);
    setStatusMsg(null);
  };

  // Support Ctrl+V pasting screenshots directly into Mockup composer
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            setTab("mockup");
            void loadSourceImage(
              new File([blob], "pasted-screenshot.png", { type: blob.type })
            );
            break;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerateLaunchKit = async () => {
    if (!sourceFile || !sourceImgRef.current) return;
    setIsBusy(true);
    setStatusMsg("Composing multi-platform kit...");

    try {
      let activeImg = sourceImgRef.current;

      if (autoCutout) {
        setStatusMsg("Running local ISNet AI background cutout first...");
        const { removeBackground } = await import("@imgly/background-removal");
        const cutoutBlob = await removeBackground(sourceFile, {
          model: "isnet_quint8",
          output: { format: "image/png", quality: 1 },
        });
        const cutoutUrl = createUrl(cutoutBlob);
        try {
          activeImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new window.Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error("Cutout decode failed"));
            el.src = cutoutUrl;
          });
        } finally {
          revokeUrl(cutoutUrl);
        }
      }

      const base = getBaseFilename(sourceFile.name);
      const nextCards: GeneratedKitCard[] = [];
      for (const spec of LAUNCH_KIT_TARGETS) {
        setStatusMsg(`Rendering ${spec.label}...`);
        const rendered = await renderLaunchKitAsset(activeImg, spec, {
          overrideBgHex: useUniformBackdrop ? overrideBgHex : undefined,
          headlineBadge,
        });
        nextCards.push({
          id: spec.id,
          label: spec.label,
          platform: spec.platform,
          filename: `${base}${rendered.filenameSuffix}`,
          previewUrl: createUrl(rendered.blob),
          blob: rendered.blob,
        });
      }

      kitCards.forEach((c) => revokeUrl(c.previewUrl));
      setKitCards(nextCards);
      setStatusMsg(`Generated ${nextCards.length} ready-to-publish assets.`);
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Failed to build launch kit"
      );
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-[#060606] border border-white/10 rounded-2xl p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("ad-kit")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              tab === "ad-kit"
                ? "bg-cyan-400 text-black"
                : "text-white/65 hover:text-white"
            }`}
          >
            <Rocket className="w-4 h-4" />
            Multi-Platform E-Commerce &amp; Ad Kit (6×)
          </button>
          <button
            type="button"
            onClick={() => setTab("mockup")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              tab === "mockup"
                ? "bg-cyan-400 text-black"
                : "text-white/65 hover:text-white"
            }`}
          >
            <Monitor className="w-4 h-4" />
            SaaS Screenshot &amp; Device Mockup
          </button>
        </div>

        <span className="text-[11px] font-mono text-white/50 px-2">
          Tip: Press Ctrl+V to paste any screenshot
        </span>
      </div>

      {tab === "ad-kit" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <Rocket className="w-4 h-4 text-cyan-400" />
              Ad &amp; Store Export Spec
            </h2>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                AI Remove Background Before Framing
              </span>
              <input
                type="checkbox"
                checked={autoCutout}
                onChange={(e) => setAutoCutout(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer">
              <span>Override All Backdrops With Brand Color</span>
              <input
                type="checkbox"
                checked={useUniformBackdrop}
                onChange={(e) => setUseUniformBackdrop(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>

            {useUniformBackdrop && (
              <div className="flex items-center justify-between bg-black border border-white/15 rounded-xl px-3 py-2 text-xs">
                <span className="text-white/65">Brand Backdrop</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={overrideBgHex}
                    onChange={(e) => setOverrideBgHex(e.target.value)}
                    className="w-7 h-7 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-cyan-300">{overrideBgHex}</span>
                </div>
              </div>
            )}

            <div>
              <label className="text-xs text-white/65 block mb-1">
                Optional Top Promo Pill (e.g. NEW LAUNCH / 20% OFF)
              </label>
              <input
                type="text"
                value={headlineBadge}
                onChange={(e) => setHeadlineBadge(e.target.value)}
                placeholder="Optional headline badge..."
                className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerateLaunchKit}
              disabled={!sourceFile || isBusy}
              className="w-full py-3 px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating 6 Assets...</span>
                </>
              ) : (
                <>
                  <Rocket className="w-4 h-4" />
                  <span>Build All 6 Store &amp; Social Assets</span>
                </>
              )}
            </button>

            {(sourceFile || kitCards.length > 0) && (
              <button
                type="button"
                onClick={handleClearLaunchWorkspace}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-white/5 border border-white/15 text-white/75 hover:text-white flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Source &amp; Generated Assets
              </button>
            )}

            {statusMsg && (
              <p className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 rounded-xl p-2.5">
                {statusMsg}
              </p>
            )}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={(files) => {
                if (files[0]) void loadSourceImage(files[0]);
              }}
              multiple={false}
              compact={Boolean(sourceFile)}
              maxSizeBytes={35 * 1024 * 1024}
              limitNote="Up to 35 MB · 100% local Canvas composition"
              accent="cyan"
              accept={{
                "image/png": [".png"],
                "image/jpeg": [".jpg", ".jpeg"],
                "image/webp": [".webp"],
              }}
              title={
                sourceFile
                  ? `Loaded: ${sourceFile.name} — drop another image`
                  : "Drop ONE product photo or SaaS visual"
              }
              subtitle="Simultaneously exports Amazon (2000×2000), Shopify (2048×2048), Reels/TikTok (9:16), LinkedIn (4:5), YouTube (16:9), & OpenGraph (1200×630)"
              formatBadges={["PNG", "JPG", "WEBP"]}
            />

            {kitCards.length > 0 && (
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">
                    6 Ready-to-Publish Assets
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const zip = await createBatchZip(
                        kitCards.map((c) => ({ filename: c.filename, data: c.blob }))
                      );
                      triggerDownload(zip, "zero-frames-launch-kit.zip");
                    }}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    Download Full Launch Kit (.zip)
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {kitCards.map((card) => (
                    <div
                      key={card.id}
                      className="bg-black border border-white/15 rounded-xl p-3 space-y-2.5"
                    >
                      <div className="h-36 bg-checkerboard border border-white/10 rounded-lg flex items-center justify-center p-2 overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={card.previewUrl}
                          alt={card.label}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {card.platform}
                          </p>
                          <p className="text-[11px] font-mono text-white/50 truncate">
                            {card.label} · {formatBytes(card.blob.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => triggerDownload(card.blob, card.filename)}
                          className="p-2 rounded-lg bg-cyan-400 text-black hover:bg-cyan-300 shrink-0"
                          title="Download asset"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-cyan-400" />
              Mockup Frame &amp; Canvas
            </h2>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: "macos", label: "macOS Window" },
                  { id: "browser", label: "Browser Bar" },
                  { id: "phone", label: "Phone Bezel" },
                  { id: "floating", label: "Floating Shadow" },
                ] as const
              ).map((fs) => (
                <button
                  key={fs.id}
                  type="button"
                  onClick={() => setFrameStyle(fs.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border ${
                    frameStyle === fs.id
                      ? "bg-cyan-400 text-black border-cyan-400"
                      : "bg-black border-white/15 text-white/65 hover:text-white"
                  }`}
                >
                  {fs.label}
                </button>
              ))}
            </div>

            {frameStyle === "browser" && (
              <div>
                <label className="text-xs text-white/65 block mb-1">
                  Browser Address Bar URL
                </label>
                <input
                  type="text"
                  value={urlText}
                  onChange={(e) => setUrlText(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white"
                />
              </div>
            )}

            {frameStyle === "macos" && (
              <div>
                <label className="text-xs text-white/65 block mb-1">
                  Window Title
                </label>
                <input
                  type="text"
                  value={titleText}
                  onChange={(e) => setTitleText(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "midnight-cyan", label: "Cyan Glow" },
                  { id: "pure-black", label: "Pure Black" },
                  { id: "crisp-white", label: "White" },
                ] as const
              ).map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => setBackdropMode(bg.id)}
                  className={`py-1.5 rounded-lg text-xs font-mono border ${
                    backdropMode === bg.id
                      ? "bg-cyan-400/20 border-cyan-400 text-cyan-300"
                      : "bg-black border-white/15 text-white/60 hover:text-white"
                  }`}
                >
                  {bg.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-1">
              {(["auto", "16:9", "4:3", "1:1"] as const).map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => setAspect(ar)}
                  className={`py-1.5 rounded-lg text-xs font-mono border ${
                    aspect === ar
                      ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                      : "bg-black border-white/15 text-white/60 hover:text-white"
                  }`}
                >
                  {ar}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-white/65">Padding</span>
                <span className="font-mono text-cyan-300">{paddingPx}px</span>
              </div>
              <input
                type="range"
                min={24}
                max={160}
                value={paddingPx}
                onChange={(e) => setPaddingPx(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
              <div className="flex justify-between text-xs">
                <span className="text-white/65">Corner Radius</span>
                <span className="font-mono text-cyan-300">{cornerRadiusPx}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={48}
                value={cornerRadiusPx}
                onChange={(e) => setCornerRadiusPx(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!sourceImgRef.current}
                onClick={() => {
                  if (sourceImgRef.current) void rebuildMockup(sourceImgRef.current);
                }}
                className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 disabled:opacity-35"
              >
                Refresh Preview
              </button>
              <button
                type="button"
                disabled={!mockupBlob}
                onClick={() => {
                  if (mockupBlob) {
                    triggerDownload(
                      mockupBlob,
                      `${getBaseFilename(sourceFile?.name || "mockup")}_frame.png`
                    );
                  }
                }}
                className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Export PNG
              </button>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={(files) => {
                if (files[0]) void loadSourceImage(files[0]);
              }}
              multiple={false}
              compact={Boolean(sourceFile)}
              maxSizeBytes={35 * 1024 * 1024}
              limitNote="Up to 35 MB · 100% local Canvas mockup framing"
              accent="cyan"
              accept={{
                "image/png": [".png"],
                "image/jpeg": [".jpg", ".jpeg"],
                "image/webp": [".webp"],
              }}
              title="Drop a product screenshot or press Ctrl+V to paste"
              subtitle="Frames crisp macOS/Browser/Phone mockups for Product Hunt, X, and LinkedIn posts"
              formatBadges={["PNG", "JPG", "WEBP"]}
            />

            {mockupPreviewUrl && (
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-white/60">
                    Live Composition Preview {mockupBlob ? `(${formatBytes(mockupBlob.size)})` : ""}
                  </span>
                  {sourceUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceFile(null);
                        setMockupBlob(null);
                        if (mockupPreviewUrl) revokeUrl(mockupPreviewUrl);
                        setMockupPreviewUrl(null);
                        sourceImgRef.current = null;
                      }}
                      className="text-white/55 hover:text-white inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear
                    </button>
                  )}
                </div>
                <div className="bg-black border border-white/15 rounded-xl p-2 flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mockupPreviewUrl}
                    alt="Device mockup preview"
                    className="max-h-[460px] w-auto object-contain rounded"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
