"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  FolderInput,
  FolderOutput,
  Target,
  Wand2,
} from "lucide-react";
import type { QueueItem } from "@/types/studio";
import type { ResizeMode, TargetImageFormat } from "@/lib/image/convertImageServer";
import {
  convertImageFileClient,
  decodeImageFileClient,
  type ClientTargetImageFormat,
} from "@/lib/image/convertImageClient";
import { solveTargetByteBudget } from "@/lib/image/targetSizeSolver";
import {
  upscaleImageFileClient,
  type UpscaleEngineMode,
  type UpscaleFactor,
} from "@/lib/image/upscalerClient";
import {
  isFolderBatchSupported,
  pickInputFolderFilesUniversal,
  pickOutputFolder,
  writeBlobToFolder,
} from "@/lib/storage/folderBatch";
import { isStaticOnlyMode } from "@/lib/runtime/staticMode";
import {
  canUseServerUpload,
  getForceLocalOnlyServerSnapshot,
  getForceLocalOnlySession,
  setForceLocalOnlySession,
  subscribeForceLocalOnly,
} from "@/lib/runtime/uploadBudget";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";
import {
  getAdaptiveDeviceProfile,
  probeBatteryEcoState,
} from "@/lib/runtime/deviceProfile";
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
  "image/jpg": [".jpg", ".jpeg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/avif": [".avif"],
  "image/bmp": [".bmp"],
  "image/x-ms-bmp": [".bmp"],
  "image/tiff": [".tif", ".tiff"],
  "image/x-icon": [".ico"],
  "image/vnd.microsoft.icon": [".ico"],
  "image/heic": [".heic"],
  "image/heif": [".heif"],
  "image/heic-sequence": [".heic"],
  "image/heif-sequence": [".heif"],
};

export function ImageConverterModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();
  const folderSupported = React.useSyncExternalStore(
    () => () => {},
    isFolderBatchSupported,
    () => false
  );

  const [items, setItems] = useState<QueueItem<ImageItemMeta>[]>([]);
  const [imageMode, setImageMode] = useState<"convert" | "upscale">("convert");
  const [targetFormat, setTargetFormat] = useState<TargetImageFormat>("webp");
  const [quality, setQuality] = useState<number>(82);
  const [targetBudgetEnabled, setTargetBudgetEnabled] = useState<boolean>(false);
  const [targetBudgetKb, setTargetBudgetKb] = useState<number>(250);
  const [upscaleFactor, setUpscaleFactor] = useState<UpscaleFactor>(2);
  const [upscaleEngine, setUpscaleEngine] =
    useState<UpscaleEngineMode>("fast");
  const [upscaleFormat, setUpscaleFormat] =
    useState<ClientTargetImageFormat>("png");
  const [upscaleSharpen, setUpscaleSharpen] = useState<number>(48);
  const [upscaleDenoise, setUpscaleDenoise] = useState<number>(25);

  const [outputDirHandle, setOutputDirHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [folderStatusMsg, setFolderStatusMsg] = useState<string | null>(null);

  const [resizeMode, setResizeMode] = useState<ResizeMode>("none");
  const [widthPx, setWidthPx] = useState<string>("");
  const [heightPx, setHeightPx] = useState<string>("");
  const [scalePercent, setScalePercent] = useState<number>(75);
  const [lockAspectRatio, setLockAspectRatio] = useState<boolean>(true);
  const [stripExif, setStripExif] = useState<boolean>(true);
  const forceLocalOnly = useSyncExternalStore(
    subscribeForceLocalOnly,
    getForceLocalOnlySession,
    getForceLocalOnlyServerSnapshot
  );

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [inspectItem, setInspectItem] = useState<QueueItem<ImageItemMeta> | null>(
    null
  );
  const inspectDialogRef = useRef<HTMLDivElement | null>(null);
  const inspectCloseRef = useRef<HTMLButtonElement | null>(null);
  const closeInspectModal = useCallback(() => setInspectItem(null), []);
  useModalFocusTrap(
    Boolean(inspectItem && inspectItem.inputUrl && inspectItem.outputUrl),
    inspectDialogRef,
    closeInspectModal,
    inspectCloseRef
  );

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const batchCancelledRef = useRef<boolean>(false);
  const activeItemIdsRef = useRef<Set<string>>(new Set());

  // Generate browser-compatible preview URL (handles HEIC/TIFF/large mobile photos via server or client fallback)
  const ensureBrowserPreview = useCallback(
    async (
      file: File,
      fallbackUrl: string
    ): Promise<{ url: string; w?: number; h?: number }> => {
      const ext = getFileExtension(file.name);
      const needsSpecialPreview = ["heic", "heif", "tif", "tiff"].includes(ext);

      if (!needsSpecialPreview) {
        return new Promise((resolve) => {
          const img = new window.Image();
          img.onload = () =>
            resolve({
              url: fallbackUrl,
              w: img.naturalWidth,
              h: img.naturalHeight,
            });
          img.onerror = async () => {
            try {
              const decoded = await decodeImageFileClient(file);
              decoded.canvas.width = 0;
              decoded.canvas.height = 0;
              const previewUrl = createUrl(decoded.previewBlob);
              revokeUrl(fallbackUrl);
              resolve({ url: previewUrl, w: decoded.width, h: decoded.height });
            } catch {
              resolve({ url: fallbackUrl });
            }
          };
          img.src = fallbackUrl;
        });
      }

      if (!isStaticOnlyMode() && canUseServerUpload(file.size, forceLocalOnly)) {
        try {
          const fd = new FormData();
          fd.append("file", file);
          fd.append("targetFormat", "webp");
          fd.append("quality", "80");
          const res = await fetch("/api/image/convert", {
            method: "POST",
            body: fd,
          });
          if (res.ok) {
            const w = Number(res.headers.get("X-Image-Width")) || undefined;
            const h = Number(res.headers.get("X-Image-Height")) || undefined;
            const blob = await res.blob();
            const previewUrl = createUrl(blob);
            revokeUrl(fallbackUrl);
            return { url: previewUrl, w, h };
          }
        } catch {
          // Fall through to client decoder
        }
      }

      try {
        const decoded = await decodeImageFileClient(file);
        decoded.canvas.width = 0;
        decoded.canvas.height = 0;
        const previewUrl = createUrl(decoded.previewBlob);
        revokeUrl(fallbackUrl);
        return { url: previewUrl, w: decoded.width, h: decoded.height };
      } catch {
        return { url: fallbackUrl };
      }
    },
    [createUrl, forceLocalOnly, revokeUrl]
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

      newEntries.forEach((entry) => activeItemIdsRef.current.add(entry.id));
      setItems((prev) => [...prev, ...newEntries]);

      for (const entry of newEntries) {
        const info = await ensureBrowserPreview(entry.file, entry.inputUrl!);
        if (!activeItemIdsRef.current.has(entry.id)) {
          revokeUrl(info.url);
          continue;
        }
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
    [createUrl, ensureBrowserPreview, revokeUrl, targetFormat]
  );

  const handleSelectFormat = (fmt: TargetImageFormat) => {
    setTargetFormat(fmt);
    setItems((prev) =>
      prev.map((it) => {
        if (it.status === "processing") return it;
        if (it.status === "completed") {
          if (it.outputUrl) revokeUrl(it.outputUrl);
          return {
            ...it,
            targetFormat: fmt.toUpperCase(),
            status: "queued",
            progress: 0,
            outputBlob: undefined,
            outputUrl: undefined,
            outputSize: undefined,
            outputFilename: undefined,
            statusText: undefined,
          };
        }
        return {
          ...it,
          targetFormat: fmt.toUpperCase(),
        };
      })
    );
  };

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
                targetFormat:
                  imageMode === "upscale"
                    ? `${upscaleFactor}X ${upscaleFormat.toUpperCase()}`
                    : targetFormat.toUpperCase(),
                status: "processing",
                progress: 20,
                errorMessage: undefined,
                statusText:
                  imageMode === "upscale"
                    ? `Upscaling ${upscaleFactor}× locally...`
                    : targetBudgetEnabled
                      ? `Fitting under ${targetBudgetKb} KB...`
                      : "Optimizing...",
              }
            : it
        )
      );

      try {
        let outWidth: number | undefined;
        let outHeight: number | undefined;
        let outExt: string =
          imageMode === "upscale" ? upscaleFormat : targetFormat;
        let outBlob: Blob;
        let displayUrl: string | null = null;
        let usedServer = false;
        let extraStatusText: string | null = null;

        if (imageMode === "upscale") {
          setItems((prev) =>
            prev.map((it) => (it.id === item.id ? { ...it, progress: 25 } : it))
          );
          const upRes = await upscaleImageFileClient(item.file, {
            factor: upscaleFactor,
            mode: upscaleEngine,
            sharpenAmount: upscaleSharpen / 100,
            denoiseStrength: upscaleDenoise / 100,
            targetFormat: upscaleFormat,
            quality: quality / 100,
            onProgress: (pct) => {
              setItems((prev) =>
                prev.map((it) =>
                  it.id === item.id ? { ...it, progress: Math.max(25, pct) } : it
                )
              );
            },
          });
          outBlob = upRes.blob;
          outWidth = upRes.width;
          outHeight = upRes.height;
          outExt = upRes.extension;
          displayUrl = createUrl(upRes.previewBlob);
          extraStatusText = `${upRes.originalWidth}×${upRes.originalHeight} → ${upRes.width}×${upRes.height}px (${upscaleFactor}×)`;
        } else if (targetBudgetEnabled) {
          const budgetBytes = Math.max(4, targetBudgetKb) * 1024;
          const solved = await solveTargetByteBudget<{
            blob: Blob;
            previewBlob: Blob;
            width: number;
            height: number;
            extension: string;
          }>({
            targetBytes: budgetBytes,
            maxQuality: Math.max(0.25, quality / 100),
            encodeAt: async ({ quality: q, scale }) => {
              const effScale =
                resizeMode === "percent"
                  ? Math.max(10, Math.round(scalePercent * scale))
                  : scale < 1
                    ? Math.round(scale * 100)
                    : undefined;
              const effResizeMode: ResizeMode =
                effScale !== undefined ? "percent" : resizeMode;

              if (
                !isStaticOnlyMode() &&
                (targetFormat === "avif" || targetFormat === "tiff") &&
                canUseServerUpload(item.file.size, forceLocalOnly)
              ) {
                const fd = new FormData();
                fd.append("file", item.file);
                fd.append("targetFormat", targetFormat);
                fd.append("quality", String(Math.round(q * 100)));
                fd.append("resizeMode", effResizeMode);
                if (effResizeMode === "percent" && effScale) {
                  fd.append("scalePercent", String(effScale));
                } else if (effResizeMode === "pixels") {
                  if (widthPx) fd.append("width", widthPx);
                  if (heightPx) fd.append("height", heightPx);
                }
                fd.append("lockAspectRatio", String(lockAspectRatio));
                fd.append("stripExif", String(stripExif));
                const res = await fetch("/api/image/convert", {
                  method: "POST",
                  body: fd,
                  signal: controller.signal,
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const blob = await res.blob();
                const w = Number(res.headers.get("X-Image-Width")) || 0;
                const h = Number(res.headers.get("X-Image-Height")) || 0;
                const ext = res.headers.get("X-Output-Extension") || targetFormat;
                return {
                  artifact: { blob, previewBlob: blob, width: w, height: h, extension: ext },
                  bytes: blob.size,
                };
              }

              const clientRes = await convertImageFileClient(item.file, {
                targetFormat,
                quality: Math.round(q * 100),
                resizeMode: effResizeMode,
                width: widthPx ? Number(widthPx) : undefined,
                height: heightPx ? Number(heightPx) : undefined,
                scalePercent: effScale ?? scalePercent,
                lockAspectRatio,
                forceLocalOnly,
              });
              return { artifact: clientRes, bytes: clientRes.blob.size };
            },
          });

          outBlob = solved.artifact.blob;
          outWidth = solved.artifact.width || undefined;
          outHeight = solved.artifact.height || undefined;
          outExt = solved.artifact.extension;
          displayUrl =
            outExt === "tiff"
              ? (item.inputUrl ?? null)
              : createUrl(solved.artifact.previewBlob);
          extraStatusText = `${solved.metBudget ? "Fit" : "Min"} ${formatBytes(solved.bytes)} · Q${Math.round(solved.qualityUsed * 100)}%`;
        } else {
          if (!isStaticOnlyMode() && canUseServerUpload(item.file.size, forceLocalOnly)) {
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

              outWidth = Number(res.headers.get("X-Image-Width")) || undefined;
              outHeight = Number(res.headers.get("X-Image-Height")) || undefined;
              outExt = res.headers.get("X-Output-Extension") || targetFormat;
              outBlob = await res.blob();
              usedServer = true;

              if (
                outExt === "tiff" &&
                canUseServerUpload(outBlob.size, forceLocalOnly)
              ) {
                const previewFd = new FormData();
                previewFd.append(
                  "file",
                  new File([outBlob], "out.tiff", { type: "image/tiff" })
                );
                previewFd.append("targetFormat", "webp");
                previewFd.append("quality", "90");
                const prevRes = await fetch("/api/image/convert", {
                  method: "POST",
                  body: previewFd,
                  signal: controller.signal,
                }).catch(() => null);
                if (prevRes && prevRes.ok) {
                  displayUrl = createUrl(await prevRes.blob());
                }
              }
              if (!displayUrl) {
                displayUrl = createUrl(outBlob);
              }
            } catch (serverErr) {
              if (controller.signal.aborted) throw serverErr;
            }
          }

          if (!usedServer) {
            setItems((prev) =>
              prev.map((it) =>
                it.id === item.id
                  ? {
                      ...it,
                      progress: 60,
                      statusText: "Optimizing locally in browser...",
                    }
                  : it
              )
            );
            const clientResult = await convertImageFileClient(item.file, {
              targetFormat,
              quality,
              resizeMode,
              width: widthPx ? Number(widthPx) : undefined,
              height: heightPx ? Number(heightPx) : undefined,
              scalePercent,
              lockAspectRatio,
              forceLocalOnly,
            });
            outBlob = clientResult.blob;
            outWidth = clientResult.width;
            outHeight = clientResult.height;
            outExt = clientResult.extension;
            displayUrl = createUrl(clientResult.previewBlob);
          }
        }

        const outFilename =
          imageMode === "upscale"
            ? `${item.file.name.replace(/\.[^.]+$/, "")}_${upscaleFactor}x.${outExt}`
            : replaceExtension(item.file.name, outExt);

        if (outputDirHandle) {
          await writeBlobToFolder(outputDirHandle, outFilename, outBlob!);
        }

        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== item.id) return it;
            if (it.outputUrl) revokeUrl(it.outputUrl);
            return {
              ...it,
              status: "completed",
              progress: 100,
              outputBlob: outBlob!,
              outputUrl: displayUrl!,
              outputSize: outBlob!.size,
              outputFilename: outFilename,
              statusText:
                extraStatusText ??
                (outWidth && outHeight ? `${outWidth} × ${outHeight}px` : "Ready"),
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
                ? {
                    ...it,
                    status: "cancelled",
                    progress: 0,
                    statusText: "Cancelled",
                  }
                : it
            )
          );
        } else {
          const msg = err instanceof Error ? err.message : "Conversion failed";
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    status: "error",
                    progress: 0,
                    errorMessage: msg,
                    statusText: undefined,
                  }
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
      forceLocalOnly,
      heightPx,
      imageMode,
      lockAspectRatio,
      outputDirHandle,
      quality,
      resizeMode,
      revokeUrl,
      scalePercent,
      stripExif,
      targetBudgetEnabled,
      targetBudgetKb,
      targetFormat,
      upscaleDenoise,
      upscaleEngine,
      upscaleFactor,
      upscaleFormat,
      upscaleSharpen,
      widthPx,
    ]
  );

  useEffect(() => {
    const controllers = abortControllersRef.current;
    const activeIds = activeItemIdsRef.current;
    return () => {
      batchCancelledRef.current = true;
      controllers.forEach((c) => c.abort());
      controllers.clear();
      activeIds.clear();
    };
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", {
        detail: { tool: "image-converter", dirty: items.length > 0 },
      })
    );
  }, [items.length]);

  const handleConvertAll = async () => {
    const toProcess = items.filter((it) => it.status !== "processing");
    if (toProcess.length === 0) return;
    batchCancelledRef.current = false;
    setIsBatchRunning(true);
    const profile = getAdaptiveDeviceProfile();
    const battery = await probeBatteryEcoState();
    const concurrency = battery.lowBattery ? 1 : profile.batchConcurrency;
    let index = 0;
    const workers = Array.from(
      { length: Math.min(concurrency, toProcess.length) },
      async () => {
        while (index < toProcess.length && !batchCancelledRef.current) {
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
    activeItemIdsRef.current.delete(id);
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
    batchCancelledRef.current = true;
    activeItemIdsRef.current.clear();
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
        <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              {imageMode === "upscale" ? "Local Upscaler" : "Output Settings"}
            </h2>
            <span className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 px-2 py-0.5 rounded">
              {imageMode === "upscale"
                ? "Super-Res 2×/4×"
                : forceLocalOnly || isStaticOnlyMode()
                  ? "100% Browser Local"
                  : "Hybrid (≤4.0MB)"}
            </span>
          </div>

          {/* Convert vs Local Upscaler Tabs (#8) */}
          <div className="grid grid-cols-2 gap-1.5 bg-black p-1 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => setImageMode("convert")}
              className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all ${
                imageMode === "convert"
                  ? "bg-cyan-400 text-black shadow-sm"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Convert & Budget
            </button>
            <button
              type="button"
              onClick={() => setImageMode("upscale")}
              className={`py-2 px-2.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 ${
                imageMode === "upscale"
                  ? "bg-cyan-400 text-black shadow-sm"
                  : "text-white/65 hover:text-white"
              }`}
            >
              <Wand2 className="w-3.5 h-3.5" />
              Local Upscaler
            </button>
          </div>

          {imageMode === "upscale" ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-medium text-white/65">
                  Upscale Factor
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {([2, 4] as UpscaleFactor[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setUpscaleFactor(f)}
                      className={`py-2.5 rounded-xl text-xs font-mono font-semibold border transition-all ${
                        upscaleFactor === f
                          ? "bg-cyan-400 text-black border-cyan-400"
                          : "bg-black border-white/15 text-white/75 hover:border-cyan-400/40"
                      }`}
                    >
                      {f}× Resolution
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-white/65">
                  Super-Resolution Engine
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "fast", label: "Fast Lanczos" },
                      { id: "detail-tiled", label: "Tiled Detail (256px)" },
                    ] as const
                  ).map((eng) => (
                    <button
                      key={eng.id}
                      type="button"
                      onClick={() => setUpscaleEngine(eng.id)}
                      className={`py-2 px-2 rounded-xl text-xs font-mono font-semibold border transition-all ${
                        upscaleEngine === eng.id
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-300"
                          : "bg-black border-white/15 text-white/65 hover:text-white"
                      }`}
                    >
                      {eng.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-white/65">
                  Output Format
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["png", "webp", "jpeg"] as ClientTargetImageFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setUpscaleFormat(fmt)}
                      className={`py-2 rounded-lg text-xs font-mono font-semibold border ${
                        upscaleFormat === fmt
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-300"
                          : "bg-black border-white/15 text-white/70 hover:text-white"
                      }`}
                    >
                      {fmt.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/65">Edge Sharpening</span>
                  <span className="font-mono text-cyan-300">{upscaleSharpen}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={upscaleSharpen}
                  onChange={(e) => setUpscaleSharpen(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/65">Bilateral Denoise</span>
                  <span className="font-mono text-cyan-300">{upscaleDenoise}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={upscaleDenoise}
                  onChange={(e) => setUpscaleDenoise(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>
            </div>
          ) : (
            <>
          {/* Target Format Grid */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-white/65">
              Target Format
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 gap-1.5">
              {OUTPUT_FORMATS.map((fmt) => {
                const active = targetFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => handleSelectFormat(fmt.id)}
                    title={fmt.desc}
                    className={`py-2 px-2 rounded-lg text-xs font-mono font-semibold transition-all border ${
                      active
                        ? "bg-cyan-400 text-black border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
                        : "bg-black border-white/15 text-white/70 hover:text-white hover:border-cyan-400/40"
                    }`}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-white/45">
              {OUTPUT_FORMATS.find((f) => f.id === targetFormat)?.desc}
            </p>
            {(forceLocalOnly || isStaticOnlyMode()) &&
              (targetFormat === "avif" || targetFormat === "tiff") && (
                <div className="rounded-lg border border-cyan-400/35 bg-[#081216] px-2.5 py-2 text-xs text-white/80 leading-relaxed">
                  {targetFormat === "avif" ? (
                    <span>
                      <strong className="text-cyan-300">Local AVIF:</strong> Uses
                      native Canvas <code className="text-cyan-300">image/avif</code>{" "}
                      encoding (Chrome/Firefox). Browsers without native AVIF
                      encoding (such as older Safari/WebKit) show an explicit error
                      instead of uploading or exporting a different format.
                    </span>
                  ) : (
                    <span>
                      <strong className="text-cyan-300">Local TIFF:</strong> Encodes
                      lossless RGBA TIFF in pure TypeScript and decodes Uncompressed,
                      PackBits &amp; Deflate TIFF locally. CMYK/JPEG-compressed TIFFs
                      require turning off Force Local Mode (≤ 4.0 MB).
                    </span>
                  )}
                </div>
              )}
          </div>

          {/* Quality / Compression Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-white/65">
                Quality / Compression
              </label>
              <span className="text-xs font-mono font-semibold text-cyan-300">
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
              className="w-full accent-cyan-400 disabled:opacity-40 cursor-pointer"
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-1.5 pt-0.5">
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
                  className={`text-xs font-mono px-2 py-1 rounded border transition-colors ${
                    quality === preset.val
                      ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                      : "bg-black border-white/10 text-white/50 hover:text-white"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Resize Controls */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="space-y-2">
              <label className="text-xs font-medium text-white/65 flex items-center gap-1.5">
                <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />
                Resize Mode
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-black border border-white/15 p-1 text-xs">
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
                    className={`px-2 py-1.5 rounded-lg font-medium transition-colors ${
                      resizeMode === m.id
                        ? "bg-cyan-400 text-black font-semibold"
                        : "text-white/60 hover:text-white"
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
                    <span className="text-xs font-mono text-white/45 block mb-1">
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
                      className="w-full bg-black border border-white/15 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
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
                        ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                        : "bg-black border-white/15 text-white/50 hover:text-white"
                    }`}
                  >
                    {lockAspectRatio ? (
                      <Lock className="w-4 h-4" />
                    ) : (
                      <Unlock className="w-4 h-4" />
                    )}
                  </button>

                  <div className="flex-1">
                    <span className="text-xs font-mono text-white/45 block mb-1">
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
                      className="w-full bg-black border border-white/15 rounded-lg px-3 py-1.5 text-sm font-mono text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>
                <p className="text-xs text-white/45">
                  {lockAspectRatio
                    ? "Proportions locked — images fit cleanly without distortion."
                    : "Unlocked — images stretch to exact W × H pixels."}
                </p>
              </div>
            )}

            {resizeMode === "percent" && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-white/65">Scale Factor</span>
                  <span className="text-cyan-300 font-semibold">{scalePercent}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={200}
                  step={5}
                  value={scalePercent}
                  onChange={(e) => setScalePercent(Number(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
                <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-3 xl:grid-cols-6 gap-1.5">
                  {[25, 50, 75, 100, 150, 200].map((pct) => (
                    <button
                      key={pct}
                      onClick={() => setScalePercent(pct)}
                      className={`py-1 rounded text-xs font-mono border ${
                        scalePercent === pct
                          ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                          : "bg-black border-white/10 text-white/50 hover:text-white"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* EXIF Metadata Toggle + Target File-Size Budget (#6) */}
          <div className="space-y-3 pt-2 border-t border-white/10">
            <label className="flex items-center justify-between cursor-pointer group">
              <div className="flex items-center gap-2.5">
                <Target
                  className={`w-4 h-4 ${
                    targetBudgetEnabled ? "text-cyan-400" : "text-white/40"
                  }`}
                />
                <div>
                  <span className="text-xs font-medium text-white block">
                    Fit Under Target Size Budget
                  </span>
                  <span className="text-xs text-white/45">
                    Auto-tunes quality & scale under your KB limit
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={targetBudgetEnabled}
                disabled={targetFormat === "bmp" || targetFormat === "png"}
                onChange={(e) => setTargetBudgetEnabled(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            {targetBudgetEnabled && (
              <div className="bg-black border border-cyan-400/30 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/70">Max Size (KB)</span>
                  <input
                    type="number"
                    min={10}
                    max={20480}
                    value={targetBudgetKb}
                    onChange={(e) =>
                      setTargetBudgetKb(Math.max(10, Number(e.target.value) || 100))
                    }
                    className="w-24 bg-[#060606] border border-white/20 rounded-lg px-2 py-1 text-xs font-mono text-cyan-300 text-right focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[50, 100, 250, 500].map((kb) => (
                    <button
                      key={kb}
                      type="button"
                      onClick={() => setTargetBudgetKb(kb)}
                      className={`py-1 rounded text-[11px] font-mono border ${
                        targetBudgetKb === kb
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-300"
                          : "bg-[#060606] border-white/10 text-white/60 hover:text-white"
                      }`}
                    >
                      {kb} KB
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="flex items-center justify-between cursor-pointer group">
              <div className="flex items-center gap-2.5">
                <ShieldCheck
                  className={`w-4 h-4 ${
                    stripExif ? "text-cyan-400" : "text-white/55"
                  }`}
                />
                <div>
                  <span className="text-xs font-medium text-white block">
                    Strip EXIF & GPS Metadata
                  </span>
                  <span className="text-xs text-white/60">
                    Auto-orients rotation, removes camera & location tags
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={stripExif}
                onChange={(e) => setStripExif(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-white/10">
              <div className="flex items-center gap-2.5">
                <Lock
                  className={`w-4 h-4 ${
                    forceLocalOnly ? "text-cyan-400" : "text-white/55"
                  }`}
                />
                <div>
                  <span className="text-xs font-medium text-white block">
                    Force 100% Local Browser Mode
                  </span>
                  <span className="text-xs text-white/60">
                    Bypass ≤ 4.0 MB server accelerator; zero network uploads
                  </span>
                </div>
              </div>
              <input
                type="checkbox"
                checked={forceLocalOnly}
                onChange={(e) => setForceLocalOnlySession(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
              />
            </label>
          </div>
          </>
          )}

          {/* Primary Convert CTA */}
          <button
            onClick={handleConvertAll}
            disabled={items.length === 0 || isBatchRunning}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 transition-all shadow-[0_0_24px_rgba(34,211,238,0.25)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isBatchRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>
                  {imageMode === "upscale" ? "Upscaling Batch..." : "Converting Batch..."}
                </span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {imageMode === "upscale"
                    ? `Upscale ${items.length > 0 ? items.length : ""} ${upscaleFactor}× → ${upscaleFormat.toUpperCase()}`
                    : `Convert ${
                        items.length > 0
                          ? `${items.length} Image${items.length > 1 ? "s" : ""}`
                          : "Images"
                      } to ${targetFormat.toUpperCase()}`}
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
            maxSizeBytes={50 * 1024 * 1024}
            limitNote="Up to 50 MB per image · > 4.0 MB (Vercel 4.5 MB limit) runs locally in Canvas"
            accent="cyan"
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

          {/* Direct / Universal Folder-to-Folder Batch Bar (#5 + Remedy #4) */}
          <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const picked = await pickInputFolderFilesUniversal({
                      allowedExtensions: [
                        "jpg",
                        "jpeg",
                        "png",
                        "webp",
                        "avif",
                        "bmp",
                        "tif",
                        "tiff",
                        "ico",
                        "heic",
                        "heif",
                      ],
                    });
                    if (picked && picked.files.length > 0) {
                      handleFilesAccepted(picked.files);
                      setFolderStatusMsg(
                        `Loaded ${picked.files.length} images from "${picked.directoryName}"`
                      );
                    }
                  } catch (err) {
                    setFolderStatusMsg(
                      err instanceof Error ? err.message : "Folder pick cancelled"
                    );
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-black text-white/80 hover:border-cyan-400/50 hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5 text-cyan-400" />
                Input Folder
              </button>
              {folderSupported ? (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const dir = await pickOutputFolder();
                      setOutputDirHandle(dir);
                      setFolderStatusMsg(`Direct disk write: "${dir.name}"`);
                    } catch {
                      // User cancelled
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    outputDirHandle
                      ? "border-cyan-400 bg-cyan-400/15 text-cyan-300"
                      : "border-white/15 bg-black text-white/80 hover:border-cyan-400/50 hover:text-cyan-300"
                  }`}
                >
                  <FolderOutput className="w-3.5 h-3.5 text-cyan-400" />
                  {outputDirHandle ? `Out: ${outputDirHandle.name}` : "Output Folder"}
                </button>
              ) : (
                <span className="text-[11px] font-mono text-white/50">
                  Batch outputs bundle via Export All (.zip)
                </span>
              )}
            </div>
            {folderStatusMsg && (
              <span className="text-white/60 font-mono">{folderStatusMsg}</span>
            )}
          </div>

          {/* Batch Telemetry & ZIP Bar */}
          {items.length > 0 && (
            <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap text-xs font-mono">
                <span className="text-white font-sans font-medium">
                  Queue: {completedItems.length}/{items.length} completed
                </span>
                {batchDelta && (
                  <span className="text-white/60">
                    {formatBytes(totalBefore)} →{" "}
                    <strong className="text-white">{formatBytes(totalAfter)}</strong>{" "}
                    <span
                      className={`ml-1 px-1.5 py-0.5 rounded border ${
                        batchDelta.tone === "positive"
                          ? "bg-cyan-400/15 border-cyan-400/35 text-cyan-300"
                          : "bg-white/10 border-white/20 text-white/80"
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
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5 disabled:opacity-50"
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
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white/75 hover:text-white hover:border-white/35 transition-colors flex items-center gap-1.5"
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
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm animate-zf-backdrop flex items-center justify-center p-3 sm:p-4"
          onClick={closeInspectModal}
        >
          <div
            ref={inspectDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Before and After Visual and Size Inspector"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#060606] border border-white/15 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl animate-zf-scale-in focus:outline-none"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" />
                <h3 className="text-base font-semibold text-white truncate">
                  Before / After Visual & Size Inspector
                </h3>
                <span className="hidden sm:inline text-xs font-mono text-cyan-300 truncate">
                  {inspectItem.file.name}
                </span>
              </div>
              <button
                ref={inspectCloseRef}
                type="button"
                aria-label="Close inspector modal"
                onClick={closeInspectModal}
                className="p-1.5 rounded-lg shrink-0 bg-white/5 border border-white/15 text-white/70 hover:text-white"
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

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-white/60 pt-1">
              <span>
                Drag the cyan divider or press Left/Right arrow keys to inspect fidelity.
              </span>
              {inspectItem.outputBlob && (
                <button
                  onClick={() =>
                    triggerDownload(
                      inspectItem.outputBlob!,
                      inspectItem.outputFilename || "converted"
                    )
                  }
                  className="px-4 py-2 rounded-lg font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors"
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
