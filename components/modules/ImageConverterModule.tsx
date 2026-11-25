"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  Play,
  Archive,
  Trash2,
  Lock,
  Unlock,
  ShieldCheck,
  Sliders,
  Maximize2,
  X,
  Loader2,
  Sparkles,
} from "lucide-react";
import type { QueueItem } from "@/types/studio";
import type { ResizeMode, TargetImageFormat } from "@/lib/image/convertImageServer";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { QueueItemCard } from "@/components/shared/QueueItemCard";
import { BeforeAfterSlider } from "@/components/shared/BeforeAfterSlider";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  computeSizeDelta,
  formatBytes,
  getFileExtension,
  replaceExtension,
  triggerDownload,
  uid,
} from "@/lib/utils/formatters";
import { createBatchZip } from "@/lib/zip/batchZip";

interface ImageItemMeta {
  origWidth?: number;
  origHeight?: number;
  outWidth?: number;
  outHeight?: number;
  browserPreviewUrl?: string;
}

const OUTPUT_FORMATS: {
  id: TargetImageFormat;
  label: string;
  desc: string;
}[] = [
  { id: "webp", label: "WEBP", desc: "Best web compression & alpha" },
  { id: "avif", label: "AVIF", desc: "Next-gen ultra-small HDR/alpha" },
  { id: "png", label: "PNG", desc: "Crisp graphics & transparency" },
  { id: "jpeg", label: "JPEG", desc: "Universal photography format" },
  { id: "tiff", label: "TIFF", desc: "Print & archival deflate" },
  { id: "bmp", label: "BMP", desc: "Uncompressed 24/32-bit bitmap" },
  { id: "ico", label: "ICO", desc: "Multi-res favicon & app icon" },
];

const ACCEPTED_IMAGE_TYPES = {
  "image/jpeg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/avif": [".avif"],
  "image/bmp": [".bmp"],
  "image/tiff": [".tif", ".tiff"],
  "image/x-icon": [".ico"],
  "image/vnd.microsoft.icon": [".ico"],
  "image/heic": [".heic"],
  "image/heif": [".heif"],
};

export function ImageConverterModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  const [items, setItems] = useState<QueueItem<ImageItemMeta>[]>([]);
  const [targetFormat, setTargetFormat] = useState<TargetImageFormat>("webp");
  const [quality, setQuality] = useState<number>(82);
  const [resizeMode, setResizeMode] = useState<ResizeMode>("none");
  const [widthPx, setWidthPx] = useState<string>("");
  const [heightPx, setHeightPx] = useState<string>("");
  const [scalePercent, setScalePercent] = useState<number>(75);
  const [lockAspectRatio, setLockAspectRatio] = useState<boolean>(true);
  const [stripExif, setStripExif] = useState<boolean>(true);

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [inspectItem, setInspectItem] = useState<QueueItem<ImageItemMeta> | null>(
    null
  );

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

  // Generate browser-compatible preview URL (handles HEIC/TIFF via quick server preview)
  const ensureBrowserPreview = useCallback(
    async (file: File, fallbackUrl: string): Promise<{ url: string; w?: number; h?: number }> => {
      const ext = getFileExtension(file.name);
      const needsServerPreview = ["heic", "heif", "tif", "tiff"].includes(ext);

      if (!needsServerPreview) {
        return new Promise((resolve) => {
          const img = new window.Image();
          img.onload = () =>
            resolve({
              url: fallbackUrl,
              w: img.naturalWidth,
              h: img.naturalHeight,
            });
          img.onerror = () => resolve({ url: fallbackUrl });
          img.src = fallbackUrl;
        });
      }

      try {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("targetFormat", "webp");
        fd.append("quality", "80");
        const res = await fetch("/api/image/convert", { method: "POST", body: fd });
        if (!res.ok) return { url: fallbackUrl };
        const w = Number(res.headers.get("X-Image-Width")) || undefined;
        const h = Number(res.headers.get("X-Image-Height")) || undefined;
        const blob = await res.blob();
        return { url: createUrl(blob), w, h };
      } catch {
        return { url: fallbackUrl };
      }
    },
    [createUrl]
  );

  const handleFilesAccepted = useCallback(
    async (accepted: File[]) => {
      const newEntries: QueueItem<ImageItemMeta>[] = accepted.map((file) => {
        const rawUrl = createUrl(file);
        const ext = (getFileExtension(file.name) || "IMG").toUpperCase();
        return {
          id: uid("img"),
          file,
          inputUrl: rawUrl,
          inputSize: file.size,
          sourceFormat: ext,
          targetFormat: targetFormat.toUpperCase(),
          status: "queued",
          progress: 0,
          meta: { browserPreviewUrl: rawUrl },
        };
      });

      setItems((prev) => [...prev, ...newEntries]);

      // Probe dimensions / HEIC-TIFF preview asynchronously without blocking UI
      for (const entry of newEntries) {
        const info = await ensureBrowserPreview(entry.file, entry.inputUrl!);
        setItems((prev) =>
          prev.map((it) =>
            it.id === entry.id
              ? {
                  ...it,
                  inputUrl: info.url,
                  meta: {
                    ...it.meta,
                    browserPreviewUrl: info.url,
                    origWidth: info.w,
                    origHeight: info.h,
                  },
                }
              : it
          )
        );
      }
    },
    [createUrl, ensureBrowserPreview, targetFormat]
  );

  // Sync targetFormat pill on queued/unprocessed items when user changes format
  const handleSelectFormat = (fmt: TargetImageFormat) => {
    setTargetFormat(fmt);
    setItems((prev) =>
      prev.map((it) =>
        it.status === "processing"
          ? it
          : {
              ...it,
              targetFormat: fmt.toUpperCase(),
              status: it.status === "completed" ? "queued" : it.status,
            }
      )
    );
  };

  // Auto-calculate proportional width/height when a reference image is in queue & lockAspectRatio is enabled
  const referenceMeta = items[0]?.meta;
  const handleWidthChange = (val: string) => {
    setWidthPx(val);
    if (
      lockAspectRatio &&
      val &&
      referenceMeta?.origWidth &&
      referenceMeta?.origHeight
    ) {
      const num = Number(val);
      if (num > 0) {
        const ratio = referenceMeta.origHeight / referenceMeta.origWidth;
        setHeightPx(String(Math.max(1, Math.round(num * ratio))));
      }
    }
  };

  const handleHeightChange = (val: string) => {
    setHeightPx(val);
    if (
      lockAspectRatio &&
      val &&
      referenceMeta?.origWidth &&
      referenceMeta?.origHeight
    ) {
      const num = Number(val);
      if (num > 0) {
        const ratio = referenceMeta.origWidth / referenceMeta.origHeight;
        setWidthPx(String(Math.max(1, Math.round(num * ratio))));
      }
    }
  };

  const convertSingleItem = useCallback(
    async (item: QueueItem<ImageItemMeta>) => {
      const controller = new AbortController();
      abortControllersRef.current.set(item.id, controller);

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                targetFormat: targetFormat.toUpperCase(),
                status: "processing",
                progress: 20,
                errorMessage: undefined,
                statusText: "Optimizing...",
              }
            : it
        )
      );

      try {
        const fd = new FormData();
        fd.append("file", item.file);
        fd.append("targetFormat", targetFormat);
        fd.append("quality", String(quality));
        fd.append("resizeMode", resizeMode);
        if (resizeMode === "pixels") {
          if (widthPx) fd.append("width", widthPx);
          if (heightPx) fd.append("height", heightPx);
        } else if (resizeMode === "percent") {
          fd.append("scalePercent", String(scalePercent));
        }
        fd.append("lockAspectRatio", String(lockAspectRatio));
        fd.append("stripExif", String(stripExif));

        setItems((prev) =>
          prev.map((it) => (it.id === item.id ? { ...it, progress: 55 } : it))
        );

        const res = await fetch("/api/image/convert", {
          method: "POST",
          body: fd,
          signal: controller.signal,
        });

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson.error || `HTTP ${res.status}`);
        }

        const outWidth = Number(res.headers.get("X-Image-Width")) || undefined;
        const outHeight = Number(res.headers.get("X-Image-Height")) || undefined;
        const outExt = res.headers.get("X-Output-Extension") || targetFormat;
        const outBlob = await res.blob();

        // For TIFF output, generate a browser-displayable preview URL so thumbnail/slider works seamlessly
        let displayUrl = createUrl(outBlob);
        if (outExt === "tiff") {
          const previewFd = new FormData();
          previewFd.append("file", new File([outBlob], "out.tiff", { type: "image/tiff" }));
          previewFd.append("targetFormat", "webp");
          previewFd.append("quality", "90");
          const prevRes = await fetch("/api/image/convert", {
            method: "POST",
            body: previewFd,
          }).catch(() => null);
          if (prevRes && prevRes.ok) {
            displayUrl = createUrl(await prevRes.blob());
          }
        }

        const outFilename = replaceExtension(item.file.name, outExt);

        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== item.id) return it;
            if (it.outputUrl) revokeUrl(it.outputUrl);
            return {
              ...it,
              status: "completed",
              progress: 100,
              outputBlob: outBlob,
              outputUrl: displayUrl,
              outputSize: outBlob.size,
              outputFilename: outFilename,
              statusText:
                outWidth && outHeight ? `${outWidth} × ${outHeight}px` : "Ready",
              meta: {
                ...it.meta,
                outWidth,
                outHeight,
              },
            };
          })
        );
      } catch (err) {
        if (controller.signal.aborted) {
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? { ...it, status: "cancelled", progress: 0, statusText: "Cancelled" }
                : it
            )
          );
        } else {
          const msg = err instanceof Error ? err.message : "Conversion failed";
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? { ...it, status: "error", progress: 0, errorMessage: msg, statusText: undefined }
                : it
            )
          );
        }
      } finally {
        abortControllersRef.current.delete(item.id);
      }
    },
    [
      createUrl,
      heightPx,
      lockAspectRatio,
      quality,
      resizeMode,
      revokeUrl,
      scalePercent,
      stripExif,
      targetFormat,
      widthPx,
    ]
  );

  const handleConvertAll = async () => {
    const toProcess = items.filter((it) => it.status !== "processing");
    if (toProcess.length === 0) return;
    setIsBatchRunning(true);
    // Process with bounded concurrency of 3 so UI stays buttery smooth
    const concurrency = 3;
    let index = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, toProcess.length) },
      async () => {
        while (index < toProcess.length) {
          const current = toProcess[index++];
          await convertSingleItem(current);
        }
      }
    );
    await Promise.all(workers);
    setIsBatchRunning(false);
  };

  const handleCancelItem = (id: string) => {
    abortControllersRef.current.get(id)?.abort();
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        revokeUrl(target.inputUrl);
        revokeUrl(target.outputUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
    if (inspectItem?.id === id) setInspectItem(null);
  };

  const handleClearAll = () => {
    abortControllersRef.current.forEach((c) => c.abort());
    abortControllersRef.current.clear();
    revokeAll();
    setItems([]);
    setInspectItem(null);
  };

  const completedItems = items.filter(
    (i) => i.status === "completed" && i.outputBlob
  );

  const handleDownloadZip = async () => {
    if (completedItems.length === 0) return;
    setIsZipping(true);
    try {
      const zipBlob = await createBatchZip(
        completedItems.map((it) => ({
          filename:
            it.outputFilename || replaceExtension(it.file.name, targetFormat),
          data: it.outputBlob!,
        }))
      );
      triggerDownload(zipBlob, `zero-frames-images-${targetFormat}.zip`);
    } finally {
      setIsZipping(false);
    }
  };

  // Aggregate size savings
  const totalBefore = completedItems.reduce((acc, i) => acc + i.inputSize, 0);
  const totalAfter = completedItems.reduce(
    (acc, i) => acc + (i.outputSize ?? i.inputSize),
    0
  );
  const batchDelta =
    completedItems.length > 0 ? computeSizeDelta(totalBefore, totalAfter) : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Control Panel */}
        <div className="lg:col-span-4 bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-400" />
              Output Settings
            </h2>
            <span className="text-[11px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded">
              Sharp + Codec Engine
            </span>
          </div>

          {/* Target Format Grid */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-neutral-400">
              Target Format
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {OUTPUT_FORMATS.map((fmt) => {
                const active = targetFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => handleSelectFormat(fmt.id)}
                    title={fmt.desc}
                    className={`py-2 px-2 rounded-lg text-xs font-mono font-semibold transition-all border ${
                      active
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-sm"
                        : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200 hover:border-neutral-700"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-neutral-500">
              {OUTPUT_FORMATS.find((f) => f.id === targetFormat)?.desc}
            </p>
          </div>

          {/* Quality / Compression Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-neutral-400">
                Quality / Compression
              </label>
              <span className="text-xs font-mono font-semibold text-emerald-400">
                {targetFormat === "bmp" ? "Lossless Raw" : `${quality}%`}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              value={quality}
              disabled={targetFormat === "bmp"}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-emerald-500 disabled:opacity-40 cursor-pointer"
            />
            <div className="flex items-center justify-between gap-1 pt-0.5">
              {[
                { label: "Compact 60%", val: 60 },
                { label: "Web 82%", val: 82 },
                { label: "High 92%", val: 92 },
                { label: "Max 100%", val: 100 },
              ].map((preset) => (
                <button
                  key={preset.val}
                  disabled={targetFormat === "bmp"}
                  onClick={() => setQuality(preset.val)}
                  className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors ${
                    quality === preset.val
                      ? "bg-neutral-800 border-neutral-600 text-white"
                      : "bg-neutral-950 border-neutral-800 text-neutral-500 hover:text-neutral-300"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Resize Controls */}
          <div className="space-y-3 pt-2 border-t border-neutral-800/80">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-neutral-400 flex items-center gap-1.5">
                <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                Resize Mode
              </label>
              <div className="flex rounded-lg bg-neutral-950 border border-neutral-800 p-0.5 text-[11px]">
                {(
                  [
                    { id: "none", label: "Original" },
                    { id: "pixels", label: "Pixels" },
                    { id: "percent", label: "Scale %" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setResizeMode(m.id)}
                    className={`px-2 py-1 rounded-md font-medium transition-colors ${
                      resizeMode === m.id
                        ? "bg-neutral-800 text-white"
                        : "text-neutral-400 hover:text-neutral-200"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {resizeMode === "pixels" && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <span className="text-[10px] font-mono text-neutral-500 block mb-1">
                      WIDTH (PX)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={16384}
                      placeholder={
                        referenceMeta?.origWidth
                          ? String(referenceMeta.origWidth)
                          : "Auto"
                      }
                      value={widthPx}
                      onChange={(e) => handleWidthChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setLockAspectRatio((v) => !v)}
                    title={
                      lockAspectRatio
                        ? "Aspect Ratio Locked"
                        : "Aspect Ratio Unlocked (Stretch)"
                    }
                    className={`mt-5 p-2 rounded-lg border transition-colors ${
                      lockAspectRatio
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : "bg-neutral-950 border-neutral-800 text-neutral-500 hover:text-neutral-300"
                    }`}
                  >
                    {lockAspectRatio ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Unlock className="w-4 h-4" />
                    )}
                  </button>

                  <div className="flex-1">
                    <span className="text-[10px] font-mono text-neutral-500 block mb-1">
                      HEIGHT (PX)
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={16384}
                      placeholder={
                        referenceMeta?.origHeight
                          ? String(referenceMeta.origHeight)
                          : "Auto"
                      }
                      value={heightPx}
                      onChange={(e) => handleHeightChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-neutral-500">
                  {lockAspectRatio
                    ? "Proportions locked — images fit cleanly without distortion."
                    : "Unlocked — images stretch to exact W × H pixels."}
                </p>
              </div>
            )}

            {resizeMode === "percent" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-neutral-400">Scale Factor</span>
                  <span className="text-blue-400 font-semibold">{scalePercent}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={200}
                  step={5}
                  value={scalePercent}
                  onChange={(e) => setScalePercent(Number(e.target.value))}
                  className="w-full accent-blue-500 cursor-pointer"
                />
                <div className="flex gap-1.5">
                  {[25, 50, 75, 100, 150, 200].map((pct) => (
                    <button
                      key={pct}
                      onClick={() => setScalePercent(pct)}
                      className={`flex-1 py-1 rounded text-[10px] font-mono border ${
                        scalePercent === pct
                          ? "bg-blue-500/20 border-blue-500/40 text-blue-300"
                          : "bg-neutral-950 border-neutral-800 text-neutral-500"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* EXIF Metadata Toggle */}
          <div className="pt-2 border-t border-neutral-800/80">
            <label className="flex items-center justify-between cursor-pointer group">
              <div className="flex items-center gap-2.5">
                <ShieldCheck
                  className={`w-4 h-4 ${
                    stripExif ? "text-emerald-400" : "text-neutral-500"
                  }`}
                />
                <div>
                  <span className="text-xs font-medium text-neutral-200 block">
                    Strip EXIF & GPS Metadata
                  </span>
                  <span className="text-[11px] text-neutral-500">
                    Auto-orients rotation, removes camera & location tags
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={stripExif}
                onChange={(e) => setStripExif(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
              />
            </label>
          </div>

          {/* Primary Convert CTA */}
          <button
            onClick={handleConvertAll}
            disabled={items.length === 0 || isBatchRunning}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-emerald-500 to-teal-500 text-neutral-950 hover:from-emerald-400 hover:to-teal-400 transition-all shadow-lg shadow-emerald-500/15 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isBatchRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Converting Batch...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>
                  Convert {items.length > 0 ? `${items.length} Image${items.length > 1 ? "s" : ""}` : "Images"} to {targetFormat.toUpperCase()}
                </span>
              </>
            )}
          </button>
        </div>

        {/* Right Upload & Batch Queue Area */}
        <div className="lg:col-span-8 space-y-4">
          <DropzoneCard
            onFilesAccepted={handleFilesAccepted}
            accept={ACCEPTED_IMAGE_TYPES}
            multiple
            compact={items.length > 0}
            accent="emerald"
            title={
              items.length > 0
                ? "Add more images to batch"
                : "Drop images to convert & optimize"
            }
            subtitle="Full cross-conversion across JPEG, PNG, WEBP, AVIF, BMP, TIFF, ICO, and Apple HEIC/HEIF"
            formatBadges={[
              "JPG",
              "PNG",
              "WEBP",
              "AVIF",
              "BMP",
              "TIFF",
              "ICO",
              "HEIC/HEIF",
            ]}
          />

          {/* Batch Telemetry & ZIP Bar */}
          {items.length > 0 && (
            <div className="bg-neutral-900/90 border border-neutral-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap text-xs font-mono">
                <span className="text-neutral-300 font-sans font-medium">
                  Queue: {completedItems.length}/{items.length} completed
                </span>
                {batchDelta && (
                  <span className="text-neutral-400">
                    {formatBytes(totalBefore)} →{" "}
                    <strong className="text-white">{formatBytes(totalAfter)}</strong>{" "}
                    <span
                      className={`ml-1 px-1.5 py-0.5 rounded ${
                        batchDelta.tone === "positive"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {batchDelta.label}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {completedItems.length > 1 && (
                  <button
                    onClick={handleDownloadZip}
                    disabled={isZipping}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-500 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isZipping ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" />
                    )}
                    <span>Export All (.zip)</span>
                  </button>
                )}
                <button
                  onClick={handleClearAll}
                  disabled={isBatchRunning}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-neutral-800 text-neutral-300 hover:text-red-300 hover:bg-neutral-700 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          {/* Queue Items List */}
          <div className="space-y-2.5">
            {items.map((item) => (
              <QueueItemCard
                key={item.id}
                item={item}
                kind="image"
                onRemove={handleRemoveItem}
                onCancel={handleCancelItem}
                onRetry={(id) => {
                  const found = items.find((x) => x.id === id);
                  if (found) convertSingleItem(found);
                }}
                onInspect={(it) => setInspectItem(it)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Before / After Visual Comparison Modal */}
      {inspectItem && inspectItem.inputUrl && inspectItem.outputUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl max-w-4xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h3 className="text-base font-semibold text-white">
                  Before / After Visual & Size Inspector
                </h3>
                <span className="text-xs font-mono text-neutral-400">
                  {inspectItem.file.name}
                </span>
              </div>
              <button
                onClick={() => setInspectItem(null)}
                className="p-1.5 rounded-lg bg-neutral-800 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <BeforeAfterSlider
              beforeUrl={inspectItem.inputUrl}
              afterUrl={inspectItem.outputUrl}
              beforeLabel={`Original ${inspectItem.sourceFormat} (${formatBytes(inspectItem.inputSize)})`}
              afterLabel={`Output ${inspectItem.targetFormat} (${formatBytes(inspectItem.outputSize)})`}
            />

            <div className="flex items-center justify-between text-xs text-neutral-400 pt-1">
              <span>Drag the center handle or press Left/Right arrow keys to inspect compression fidelity.</span>
              {inspectItem.outputBlob && (
                <button
                  onClick={() =>
                    triggerDownload(
                      inspectItem.outputBlob!,
                      inspectItem.outputFilename || "converted"
                    )
                  }
                  className="px-4 py-2 rounded-lg font-medium bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
                >
                  Download {inspectItem.outputFilename}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
