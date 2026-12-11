"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Shapes,
  Copy,
  Check,
  Download,
  Archive,
  Sparkles,
  Loader2,
  Trash2,
} from "lucide-react";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import {
  ensureSvgExplicitDimensions,
  optimizeSvgMarkup,
} from "@/lib/svg/svgOptimizer";
import { encodePngFramesToIco } from "@/lib/image/bmpIcoCodec";
import { createBatchZip } from "@/lib/zip/batchZip";
import { formatBytes, triggerDownload } from "@/lib/utils/formatters";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <!-- Zero-Frames Sample Vector Mark -->
  <metadata>Created in Vector Editor</metadata>
  <rect x="8" y="8" width="112" height="112" rx="24" fill="#060606" stroke="#22D3EE" stroke-width="6"/>
  <path d="M36 42 H92 L38 86 H92" fill="none" stroke="#22D3EE" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

async function rasterizeFileToSquarePngBytes(
  img: HTMLImageElement,
  size: number,
  options?: { bgHex?: string; radiusPercent?: number; paddingRatio?: number }
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");

    const radPx = Math.round(((options?.radiusPercent ?? 0) / 100) * size);
    if (radPx > 0) {
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, radPx);
      ctx.clip();
    }

    if (options?.bgHex && options.bgHex !== "transparent") {
      ctx.fillStyle = options.bgHex;
      ctx.fillRect(0, 0, size, size);
    }

    const pad = Math.round(size * (options?.paddingRatio ?? 0));
    const safe = Math.max(1, size - pad * 2);
    const scale = Math.min(
      safe / Math.max(1, img.naturalWidth || size),
      safe / Math.max(1, img.naturalHeight || size)
    );
    const dw = (img.naturalWidth || size) * scale;
    const dh = (img.naturalHeight || size) * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Failed to render ${size}px PNG`))),
        "image/png"
      );
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function SvgIconModule() {
  const { createUrl, revokeUrl } = useObjectUrls();
  const [tab, setTab] = useState<"svg" | "icons">("svg");

  // Tab 1: SVG Optimizer
  const [rawSvg, setRawSvg] = useState<string>(SAMPLE_SVG);
  const [svgFilename, setSvgFilename] = useState<string>("logo.svg");
  const [stripComments, setStripComments] = useState(true);
  const [stripMetadata, setStripMetadata] = useState(true);
  const [collapseWhitespace, setCollapseWhitespace] = useState(true);
  const [removeDimensions, setRemoveDimensions] = useState(false);
  const [roundDecimals, setRoundDecimals] = useState<number>(2);
  const [copiedSvg, setCopiedSvg] = useState(false);

  // Tab 2: App Icon & Favicon Bundle
  const [iconSourceFile, setIconSourceFile] = useState<File | null>(null);
  const [iconPreviewUrl, setIconPreviewUrl] = useState<string | null>(null);
  const [appName, setAppName] = useState<string>("Zero-Frames App");
  const [themeColor, setThemeColor] = useState<string>("#000000");
  const [bgColor, setBgColor] = useState<string>("#000000");
  const [transparentBg, setTransparentBg] = useState<boolean>(false);
  const [cornerRadiusPct, setCornerRadiusPct] = useState<number>(18);
  const [isGeneratingIcons, setIsGeneratingIcons] = useState(false);
  const [bundleSummary, setBundleSummary] = useState<string | null>(null);
  const [iconError, setIconError] = useState<string | null>(null);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", {
        detail: {
          tool: "svg-icons",
          dirty:
            rawSvg !== SAMPLE_SVG ||
            iconSourceFile !== null ||
            bundleSummary !== null,
        },
      })
    );
  }, [bundleSummary, iconSourceFile, rawSvg]);

  const optimized = useMemo(
    () =>
      optimizeSvgMarkup(rawSvg, {
        stripComments,
        stripMetadata,
        collapseWhitespace,
        removeDimensions,
        roundDecimals,
      }),
    [
      collapseWhitespace,
      rawSvg,
      removeDimensions,
      roundDecimals,
      stripComments,
      stripMetadata,
    ]
  );

  const isValidSvg = useMemo(
    () => /<svg\b[\s\S]*>/i.test(optimized.optimizedSvg),
    [optimized.optimizedSvg]
  );

  const previewSvgDataUrl = useMemo(() => {
    const safeSvg = isValidSvg
      ? ensureSvgExplicitDimensions(optimized.optimizedSvg, 512)
      : "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 128 128\" width=\"128\" height=\"128\"></svg>";
    const encoded = encodeURIComponent(safeSvg);
    return `data:image/svg+xml;charset=utf-8,${encoded}`;
  }, [isValidSvg, optimized.optimizedSvg]);

  const handleSvgFileDrop = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setSvgFilename(file.name);
    setRawSvg(await file.text());
    setIconError(null);
  };

  const handleIconFileDrop = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    if (iconPreviewUrl) revokeUrl(iconPreviewUrl);
    setIconSourceFile(file);
    setIconPreviewUrl(createUrl(file));
    setBundleSummary(null);
    setIconError(null);
  };

  const handleClearIconSource = () => {
    if (iconPreviewUrl) revokeUrl(iconPreviewUrl);
    setIconSourceFile(null);
    setIconPreviewUrl(null);
    setBundleSummary(null);
    setIconError(null);
  };

  const handleGenerateIconBundle = async () => {
    setIsGeneratingIcons(true);
    setBundleSummary(null);
    setIconError(null);
    try {
      let sourceUrl = iconPreviewUrl;
      const isUploadedSvg =
        iconSourceFile &&
        (iconSourceFile.type.includes("svg") ||
          iconSourceFile.name.toLowerCase().endsWith(".svg"));

      if (isUploadedSvg && iconSourceFile) {
        const uploadedSvgText = await iconSourceFile.text();
        if (!/<svg\b[\s\S]*>/i.test(uploadedSvgText)) {
          throw new Error("Uploaded .svg file does not contain a valid <svg> root.");
        }
        sourceUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          ensureSvgExplicitDimensions(uploadedSvgText, 512)
        )}`;
      } else if (!sourceUrl) {
        if (!isValidSvg) {
          throw new Error(
            "Enter valid <svg>...</svg> markup in the SVG tab or upload an image file first."
          );
        }
        sourceUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
          ensureSvgExplicitDimensions(optimized.optimizedSvg, 512)
        )}`;
      }

      const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new window.Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not decode icon source image"));
        el.src = sourceUrl;
      });

      const fillBg = transparentBg ? "transparent" : bgColor;
      const [png16, png32, png48, png180, png192, png512, maskable512] =
        await Promise.all([
          rasterizeFileToSquarePngBytes(imgEl, 16, {
            bgHex: fillBg,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 32, {
            bgHex: fillBg,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 48, {
            bgHex: fillBg,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 180, {
            bgHex: bgColor,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 192, {
            bgHex: fillBg,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 512, {
            bgHex: fillBg,
            radiusPercent: cornerRadiusPct,
          }),
          rasterizeFileToSquarePngBytes(imgEl, 512, {
            bgHex: bgColor,
            radiusPercent: 0,
            paddingRatio: 0.14,
          }),
        ]);

      const icoBytes = encodePngFramesToIco([
        { pngData: png16, width: 16, height: 16 },
        { pngData: png32, width: 32, height: 32 },
        { pngData: png48, width: 48, height: 48 },
      ]);

      const manifestJson = JSON.stringify(
        {
          name: appName || "Web App",
          short_name: (appName || "App").slice(0, 14),
          theme_color: themeColor,
          background_color: bgColor,
          display: "standalone",
          icons: [
            { src: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
            {
              src: "/maskable-icon-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        null,
        2
      );

      const htmlTags = [
        `<link rel="icon" href="/favicon.ico" sizes="any" />`,
        `<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />`,
        `<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />`,
        `<link rel="apple-touch-icon" href="/apple-touch-icon.png" />`,
        `<link rel="manifest" href="/site.webmanifest" />`,
        `<meta name="theme-color" content="${themeColor}" />`,
      ].join("\n");

      const encoder = new TextEncoder();
      const zip = await createBatchZip([
        { filename: "favicon.ico", data: icoBytes },
        { filename: "favicon-16x16.png", data: png16 },
        { filename: "favicon-32x32.png", data: png32 },
        { filename: "apple-touch-icon.png", data: png180 },
        { filename: "icon-192x192.png", data: png192 },
        { filename: "icon-512x512.png", data: png512 },
        { filename: "maskable-icon-512x512.png", data: maskable512 },
        { filename: "site.webmanifest", data: encoder.encode(manifestJson) },
        { filename: "head-tags.html", data: encoder.encode(htmlTags) },
      ]);

      triggerDownload(zip, "zero-frames-app-icons.zip");
      setBundleSummary(
        `Generated 9 assets (favicon.ico + 6 PNGs + site.webmanifest + head-tags.html · ${formatBytes(zip.size)})`
      );
    } catch (err) {
      setIconError(
        err instanceof Error ? err.message : "Failed to generate icon bundle"
      );
    } finally {
      setIsGeneratingIcons(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Switcher */}
      <div className="bg-[#060606] border border-white/10 rounded-2xl p-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTab("svg")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            tab === "svg"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <Shapes className="w-4 h-4" />
          SVG Optimizer & Cleaner
        </button>
        <button
          type="button"
          onClick={() => setTab("icons")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            tab === "icons"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <Sparkles className="w-4 h-4" />
          App Icon & Favicon Bundle (.zip)
        </button>
      </div>

      {tab === "svg" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Cleanup & Minification
            </h3>

            {[
              {
                label: "Strip XML Comments & DOCTYPE",
                checked: stripComments,
                onChange: setStripComments,
              },
              {
                label: "Strip Illustrator/Inkscape Metadata",
                checked: stripMetadata,
                onChange: setStripMetadata,
              },
              {
                label: "Collapse Inter-Tag Whitespace",
                checked: collapseWhitespace,
                onChange: setCollapseWhitespace,
              },
              {
                label: "Remove Fixed Width/Height (Keep viewBox)",
                checked: removeDimensions,
                onChange: setRemoveDimensions,
              },
            ].map((item) => (
              <label
                key={item.label}
                className="flex items-center justify-between text-xs text-white/80 cursor-pointer"
              >
                <span>{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.onChange(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded"
                />
              </label>
            ))}

            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="flex justify-between text-xs">
                <span className="text-white/65">Path Coordinate Precision</span>
                <span className="font-mono text-cyan-300">{roundDecimals} decimals</span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                value={roundDecimals}
                onChange={(e) => setRoundDecimals(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="bg-black border border-cyan-400/30 rounded-xl p-3 space-y-1 text-xs font-mono">
              <div className="flex justify-between text-white/65">
                <span>Original</span>
                <span>{formatBytes(optimized.originalBytes)}</span>
              </div>
              <div className="flex justify-between text-cyan-300 font-semibold">
                <span>Minified</span>
                <span>{formatBytes(optimized.optimizedBytes)}</span>
              </div>
              <div className="flex justify-between text-white pt-1 border-t border-white/10">
                <span>Saved</span>
                <span className="text-cyan-300">
                  -{optimized.savedPercent}% ({formatBytes(optimized.savedBytes)})
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard
                    .writeText(optimized.optimizedSvg)
                    .catch(() => undefined);
                  setCopiedSvg(true);
                  setTimeout(() => setCopiedSvg(false), 1600);
                }}
                className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 flex items-center justify-center gap-1.5"
              >
                {copiedSvg ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSvg ? "Copied" : "Copy SVG"}
              </button>
              <button
                type="button"
                onClick={() => {
                  const blob = new Blob([optimized.optimizedSvg], {
                    type: "image/svg+xml;charset=utf-8",
                  });
                  triggerDownload(
                    blob,
                    svgFilename.replace(/\.svg$/i, "") + ".min.svg"
                  );
                }}
                className="py-2.5 px-3 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            </div>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={handleSvgFileDrop}
              multiple={false}
              compact
              maxSizeBytes={15 * 1024 * 1024}
              limitNote="Up to 15 MB per SVG · 100% in-browser XML optimization"
              accent="cyan"
              accept={{ "image/svg+xml": [".svg"] }}
              title="Drop any .svg icon or paste markup below"
              subtitle="Clean vector icons from Figma, Illustrator, or Inkscape locally"
              formatBadges={["SVG"]}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-white/60 uppercase">
                    Live Rendered Vector Preview
                  </span>
                  {!isValidSvg && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 border border-white/25 text-white">
                      Invalid &lt;svg&gt; tag
                    </span>
                  )}
                </div>
                <div className="h-56 bg-checkerboard border border-white/15 rounded-xl flex items-center justify-center p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={previewSvgDataUrl}
                    alt="SVG preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              </div>

              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-2">
                <span className="text-xs font-mono text-white/60 uppercase">
                  Source SVG Markup (Editable)
                </span>
                <textarea
                  value={rawSvg}
                  onChange={(e) => setRawSvg(e.target.value)}
                  rows={10}
                  className="w-full h-56 bg-black border border-white/15 rounded-xl p-3 text-xs font-mono text-white/90 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              App Icon Bundle Configuration
            </h3>

            <div>
              <label className="text-xs font-medium text-white/65 block mb-1">
                App Name
              </label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-white/65 block mb-1">Theme Color</label>
                <div className="flex items-center gap-2 bg-black border border-white/15 rounded-lg p-1.5">
                  <input
                    type="color"
                    value={themeColor}
                    onChange={(e) => setThemeColor(e.target.value)}
                    className="w-6 h-6 bg-transparent cursor-pointer"
                  />
                  <span className="text-xs font-mono text-white/80">{themeColor}</span>
                </div>
              </div>
              <div>
                <label className="text-xs text-white/65 block mb-1">Backdrop</label>
                <div className="flex items-center gap-2 bg-black border border-white/15 rounded-lg p-1.5">
                  <input
                    type="color"
                    disabled={transparentBg}
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-6 h-6 bg-transparent cursor-pointer"
                  />
                  <span className="text-xs font-mono text-white/80">
                    {transparentBg ? "Alpha" : bgColor}
                  </span>
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer">
              <span>Transparent Icon Background</span>
              <input
                type="checkbox"
                checked={transparentBg}
                onChange={(e) => setTransparentBg(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-white/65">Corner Radius</span>
                <span className="font-mono text-cyan-300">{cornerRadiusPct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={25}
                value={cornerRadiusPct}
                onChange={(e) => setCornerRadiusPct(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerateIconBundle}
              disabled={isGeneratingIcons}
              className="w-full py-3 px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-40 flex items-center justify-center gap-2"
            >
              {isGeneratingIcons ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Bundle...</span>
                </>
              ) : (
                <>
                  <Archive className="w-4 h-4" />
                  <span>Build Icon & Favicon Bundle (.zip)</span>
                </>
              )}
            </button>

            {bundleSummary && (
              <p className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 rounded-xl p-2.5">
                {bundleSummary}
              </p>
            )}

            {iconError && (
              <p className="text-xs font-mono text-white bg-white/10 border border-white/25 rounded-xl p-2.5">
                {iconError}
              </p>
            )}

            {iconSourceFile && (
              <button
                type="button"
                onClick={handleClearIconSource}
                className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-white/5 border border-white/15 text-white/75 hover:text-white flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Uploaded Logo (Use SVG Tab)
              </button>
            )}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={handleIconFileDrop}
              multiple={false}
              compact={Boolean(iconSourceFile)}
              maxSizeBytes={25 * 1024 * 1024}
              limitNote="Up to 25 MB · Pure-TS .ico & PNG rasterization in browser"
              accent="cyan"
              accept={{
                "image/svg+xml": [".svg"],
                "image/png": [".png"],
                "image/jpeg": [".jpg", ".jpeg"],
                "image/webp": [".webp"],
              }}
              title="Drop your square brand logo (or use current SVG)"
              subtitle="Exports favicon.ico (16/32/48), Apple Touch Icon (180), PWA icons (192/512 + maskable), site.webmanifest, and HTML tags"
              formatBadges={["SVG", "PNG", "JPG", "WEBP"]}
            />

            <div className="bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-3">
              <span className="text-xs font-mono text-white/60 uppercase">
                Adaptive Tile Preview (192×192, 180×180, 32×32)
              </span>
              <div className="flex flex-wrap items-end gap-6 p-4 bg-checkerboard border border-white/15 rounded-xl">
                {[120, 72, 36].map((px) => (
                  <div key={px} className="flex flex-col items-center gap-1.5">
                    <div
                      className="overflow-hidden border border-white/20 flex items-center justify-center"
                      style={{
                        width: px,
                        height: px,
                        borderRadius: `${cornerRadiusPct}%`,
                        backgroundColor: transparentBg ? "transparent" : bgColor,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={iconPreviewUrl || previewSvgDataUrl}
                        alt="App icon preview"
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <span className="text-[11px] font-mono text-white/65">
                      {px === 120 ? "512 / 192px" : px === 72 ? "180px iOS" : "32px Tab"}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
