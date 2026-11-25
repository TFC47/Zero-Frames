"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Brush,
  Eraser,
  Undo2,
  Redo2,
  RotateCcw,
  SplitSquareHorizontal,
  Eye,
  Download,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Sliders,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  applyBrushSegmentToAlpha,
  buildForegroundRgba,
  refineAlphaMask,
} from "@/lib/bg-remover/alphaMatting";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { BeforeAfterSlider } from "@/components/shared/BeforeAfterSlider";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  formatBytes,
  replaceExtension,
  triggerDownload,
} from "@/lib/utils/formatters";

type AiModelChoice = "isnet_fp16" | "isnet" | "isnet_quint8";
type ViewMode = "brush" | "split" | "matte";
type BgMode = "transparent" | "color" | "blur" | "image";

const STUDIO_SWATCHES = [
  "#ffffff",
  "#f3f4f6",
  "#09090b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#f43f5e",
  "#f59e0b",
];

export function BgRemoverModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  // Source image state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string>("");
  const [imgWidth, setImgWidth] = useState<number>(0);
  const [imgHeight, setImgHeight] = useState<number>(0);

  // Raw buffers in memory for non-destructive matting & brush editing
  const origRgbaRef = useRef<Uint8ClampedArray | null>(null);
  const rawAiAlphaRef = useRef<Uint8Array | null>(null);
  const workingAlphaRef = useRef<Uint8Array | null>(null);
  const origImageElementRef = useRef<HTMLImageElement | null>(null);
  const customBgImageRef = useRef<HTMLImageElement | null>(null);

  // Undo / Redo alpha history stack (1 byte/pixel snapshots)
  const undoStackRef = useRef<Uint8Array[]>([]);
  const redoStackRef = useRef<Uint8Array[]>([]);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });

  // AI & Edge Matting settings
  const [modelChoice, setModelChoice] = useState<AiModelChoice>("isnet_fp16");
  const [guidedRadius, setGuidedRadius] = useState<number>(4);
  const [featherRadius, setFeatherRadius] = useState<number>(1);
  const [edgeShift, setEdgeShift] = useState<number>(0);
  const [decontaminate, setDecontaminate] = useState<boolean>(true);

  // Processing state
  const [isSegmenting, setIsSegmenting] = useState<boolean>(false);
  const [stageText, setStageText] = useState<string>("");
  const [stagePct, setStagePct] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasMask, setHasMask] = useState<boolean>(false);

  // Touch-Up Brush & View state
  const [viewMode, setViewMode] = useState<ViewMode>("brush");
  const [brushMode, setBrushMode] = useState<"restore" | "erase">("erase");
  const [brushSize, setBrushSize] = useState<number>(28);
  const [brushSoftness, setBrushSoftness] = useState<number>(65);
  const [zoom, setZoom] = useState<number>(100);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(
    null
  );

  // Background Replacement state
  const [bgMode, setBgMode] = useState<BgMode>("transparent");
  const [bgColor, setBgColor] = useState<string>("#ffffff");
  const [bgBlurPx, setBgBlurPx] = useState<number>(14);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);

  // Composited canvas & split-slider snapshot URL
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [compositedUrl, setCompositedUrl] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<"png" | "webp">("png");
  const [lastExportSize, setLastExportSize] = useState<number | null>(null);

  const isPaintingRef = useRef<boolean>(false);
  const lastPaintPtRef = useRef<{ x: number; y: number } | null>(null);

  const syncHistoryCounts = () => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  };

  /**
   * Renders the final composite (Background layer + Decontaminated Foreground RGBA
   * or Alpha Matte X-Ray) onto `displayCanvasRef` and optionally refreshes `compositedUrl`.
   */
  const renderCompositeToCanvas = useCallback(
    (refreshSplitUrl = false) => {
      const canvas = displayCanvasRef.current;
      const origRgba = origRgbaRef.current;
      const alpha = workingAlphaRef.current;
      if (!canvas || !origRgba || !alpha || imgWidth <= 0 || imgHeight <= 0) {
        return;
      }

      if (canvas.width !== imgWidth || canvas.height !== imgHeight) {
        canvas.width = imgWidth;
        canvas.height = imgHeight;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, imgWidth, imgHeight);

      // Alpha Matte X-Ray inspection mode
      if (viewMode === "matte") {
        const matteRgba = new Uint8ClampedArray(imgWidth * imgHeight * 4);
        for (let i = 0; i < alpha.length; i++) {
          const v = alpha[i];
          const p = i * 4;
          matteRgba[p] = v;
          matteRgba[p + 1] = v;
          matteRgba[p + 2] = v;
          matteRgba[p + 3] = 255;
        }
        ctx.putImageData(new ImageData(matteRgba, imgWidth, imgHeight), 0, 0);
        return;
      }

      // 1. Draw Replacement Background Layer
      if (bgMode === "color") {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, imgWidth, imgHeight);
      } else if (bgMode === "blur" && origImageElementRef.current) {
        ctx.save();
        ctx.filter = `blur(${bgBlurPx}px)`;
        // Slightly overscan by 4% so blur edges don't vignette
        const padX = imgWidth * 0.04;
        const padY = imgHeight * 0.04;
        ctx.drawImage(
          origImageElementRef.current,
          -padX,
          -padY,
          imgWidth + padX * 2,
          imgHeight + padY * 2
        );
        ctx.restore();
      } else if (bgMode === "image" && customBgImageRef.current) {
        const bgImg = customBgImageRef.current;
        const scale = Math.max(
          imgWidth / bgImg.naturalWidth,
          imgHeight / bgImg.naturalHeight
        );
        const dw = bgImg.naturalWidth * scale;
        const dh = bgImg.naturalHeight * scale;
        const dx = (imgWidth - dw) / 2;
        const dy = (imgHeight - dh) / 2;
        ctx.drawImage(bgImg, dx, dy, dw, dh);
      }

      // 2. Build Decontaminated Foreground ImageData & Draw Over Background
      const fgRgba = buildForegroundRgba(
        origRgba,
        alpha,
        imgWidth,
        imgHeight,
        decontaminate
      );
      const fgCanvas = document.createElement("canvas");
      fgCanvas.width = imgWidth;
      fgCanvas.height = imgHeight;
      fgCanvas
        .getContext("2d")
        ?.putImageData(
          new ImageData(new Uint8ClampedArray(fgRgba), imgWidth, imgHeight),
          0,
          0
        );

      ctx.drawImage(fgCanvas, 0, 0);

      if (refreshSplitUrl) {
        canvas.toBlob((blob) => {
          if (!blob) return;
          const nextUrl = createUrl(blob);
          setCompositedUrl((prev) => {
            if (prev) revokeUrl(prev);
            return nextUrl;
          });
        }, "image/png");
      }
    },
    [
      bgBlurPx,
      bgColor,
      bgMode,
      createUrl,
      decontaminate,
      imgHeight,
      imgWidth,
      revokeUrl,
      viewMode,
    ]
  );

  // Re-composite whenever background settings or viewMode change
  useEffect(() => {
    if (hasMask) {
      renderCompositeToCanvas(viewMode === "split");
    }
  }, [hasMask, renderCompositeToCanvas, viewMode]);

  // Run AI Segmentation + Guided Alpha Matting
  const runAiSegmentation = useCallback(
    async (fileToProcess: File, model: AiModelChoice) => {
      setIsSegmenting(true);
      setErrorMsg(null);
      setStagePct(5);
      setStageText("Initializing ISNet segmentation engine...");

      try {
        // 1. Decode original full-res RGBA pixels
        const imgUrl = URL.createObjectURL(fileToProcess);
        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not decode source image"));
          el.src = imgUrl;
        }).finally(() => URL.revokeObjectURL(imgUrl));

        origImageElementRef.current = imgEl;
        const w = imgEl.naturalWidth;
        const h = imgEl.naturalHeight;
        setImgWidth(w);
        setImgHeight(h);

        const srcCanvas = document.createElement("canvas");
        srcCanvas.width = w;
        srcCanvas.height = h;
        const srcCtx = srcCanvas.getContext("2d")!;
        srcCtx.drawImage(imgEl, 0, 0);
        const origData = srcCtx.getImageData(0, 0, w, h).data;
        origRgbaRef.current = new Uint8ClampedArray(origData);

        // 2. Run @imgly/background-removal (try WebGPU first, auto-fallback to WASM CPU)
        const { removeBackground } = await import("@imgly/background-removal");

        const progressCb = (key: string, current: number, total: number) => {
          const ratio = total > 0 ? Math.min(1, current / total) : 0.5;
          if (key.includes("fetch")) {
            setStageText(`Loading AI weights (${key.split("/").pop()})...`);
            setStagePct(Math.round(10 + ratio * 45));
          } else {
            setStageText("Segmenting foreground silhouette & fine edges...");
            setStagePct(Math.round(58 + ratio * 30));
          }
        };

        let resultBlob: Blob;
        try {
          resultBlob = await removeBackground(fileToProcess, {
            model,
            device: "gpu",
            output: { format: "image/png", quality: 1 },
            progress: progressCb,
          });
        } catch {
          resultBlob = await removeBackground(fileToProcess, {
            model,
            device: "cpu",
            output: { format: "image/png", quality: 1 },
            progress: progressCb,
          });
        }

        // 3. Extract 8-bit raw AI alpha plane at exact source resolution
        setStageText("Applying Edge-Guided Alpha Matting & Halo Decontamination...");
        setStagePct(92);

        const maskUrl = URL.createObjectURL(resultBlob);
        const maskImg = await new Promise<HTMLImageElement>(
          (resolve, reject) => {
            const el = new window.Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error("Mask decode failed"));
            el.src = maskUrl;
          }
        ).finally(() => URL.revokeObjectURL(maskUrl));

        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = w;
        maskCanvas.height = h;
        const maskCtx = maskCanvas.getContext("2d")!;
        maskCtx.drawImage(maskImg, 0, 0, w, h);
        const maskRgba = maskCtx.getImageData(0, 0, w, h).data;

        const rawAlpha = new Uint8Array(w * h);
        for (let i = 0; i < rawAlpha.length; i++) {
          rawAlpha[i] = maskRgba[i * 4 + 3];
        }
        rawAiAlphaRef.current = rawAlpha;

        // 4. Refine with Guided Filter + Edge Shift + Feather
        const refined = refineAlphaMask(origData, rawAlpha, w, h, {
          guidedRadius,
          featherRadius,
          edgeShift,
          decontaminate,
        });
        workingAlphaRef.current = refined;
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncHistoryCounts();

        setHasMask(true);
        setStagePct(100);
        setTimeout(() => renderCompositeToCanvas(true), 20);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "AI background segmentation encountered an error"
        );
      } finally {
        setIsSegmenting(false);
      }
    },
    [
      decontaminate,
      edgeShift,
      featherRadius,
      guidedRadius,
      renderCompositeToCanvas,
    ]
  );

  const handleFileAccepted = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    if (sourceUrl) revokeUrl(sourceUrl);
    const url = createUrl(file);
    setSourceFile(file);
    setSourceUrl(url);
    setHasMask(false);
    setLastExportSize(null);
    runAiSegmentation(file, modelChoice);
  };

  // Re-run Guided Alpha Matting when matting sliders are adjusted
  const handleApplyMattingSliders = () => {
    const orig = origRgbaRef.current;
    const raw = rawAiAlphaRef.current;
    if (!orig || !raw || imgWidth <= 0 || imgHeight <= 0) return;
    if (workingAlphaRef.current) {
      undoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
      if (undoStackRef.current.length > 25) undoStackRef.current.shift();
      redoStackRef.current = [];
      syncHistoryCounts();
    }
    workingAlphaRef.current = refineAlphaMask(orig, raw, imgWidth, imgHeight, {
      guidedRadius,
      featherRadius,
      edgeShift,
      decontaminate,
    });
    renderCompositeToCanvas(true);
  };

  // Undo / Redo Keyboard Shortcuts
  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0 || !workingAlphaRef.current) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
    workingAlphaRef.current = prev;
    syncHistoryCounts();
    renderCompositeToCanvas(viewMode === "split");
  }, [renderCompositeToCanvas, viewMode]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0 || !workingAlphaRef.current) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
    workingAlphaRef.current = next;
    syncHistoryCounts();
    renderCompositeToCanvas(viewMode === "split");
  }, [renderCompositeToCanvas, viewMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleRedo, handleUndo]);

  // Touch-Up Brush Pointer Events
  const getImagePixelFromPointer = (clientX: number, clientY: number) => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * imgWidth;
    const y = ((clientY - rect.top) / rect.height) * imgHeight;
    return {
      x,
      y,
      cssX: clientX - rect.left,
      cssY: clientY - rect.top,
      scaleCss: rect.width / imgWidth,
    };
  };

  const startBrushStroke = (clientX: number, clientY: number) => {
    if (viewMode !== "brush" || !workingAlphaRef.current) return;
    const pt = getImagePixelFromPointer(clientX, clientY);
    if (!pt) return;

    // Push snapshot to Undo stack before modifying
    undoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
    if (undoStackRef.current.length > 25) undoStackRef.current.shift();
    redoStackRef.current = [];
    syncHistoryCounts();

    isPaintingRef.current = true;
    lastPaintPtRef.current = { x: pt.x, y: pt.y };

    applyBrushSegmentToAlpha(workingAlphaRef.current, imgWidth, imgHeight, {
      x0: pt.x,
      y0: pt.y,
      x1: pt.x,
      y1: pt.y,
      radiusPx: brushSize / pt.scaleCss,
      softness: brushSoftness / 100,
      mode: brushMode,
    });
    renderCompositeToCanvas(false);
  };

  const moveBrushStroke = (clientX: number, clientY: number) => {
    const pt = getImagePixelFromPointer(clientX, clientY);
    if (pt) {
      setCursorPos({ x: pt.cssX, y: pt.cssY });
    }
    if (!isPaintingRef.current || !pt || !workingAlphaRef.current) return;
    const prev = lastPaintPtRef.current ?? { x: pt.x, y: pt.y };
    applyBrushSegmentToAlpha(workingAlphaRef.current, imgWidth, imgHeight, {
      x0: prev.x,
      y0: prev.y,
      x1: pt.x,
      y1: pt.y,
      radiusPx: brushSize / pt.scaleCss,
      softness: brushSoftness / 100,
      mode: brushMode,
    });
    lastPaintPtRef.current = { x: pt.x, y: pt.y };
    renderCompositeToCanvas(false);
  };

  const endBrushStroke = () => {
    if (!isPaintingRef.current) return;
    isPaintingRef.current = false;
    lastPaintPtRef.current = null;
    renderCompositeToCanvas(true);
  };

  const handleCustomBgUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (customBgUrl) revokeUrl(customBgUrl);
    const url = createUrl(file);
    setCustomBgUrl(url);
    const img = new window.Image();
    img.onload = () => {
      customBgImageRef.current = img;
      setBgMode("image");
      renderCompositeToCanvas(true);
    };
    img.src = url;
  };

  const handleDownloadResult = () => {
    const canvas = displayCanvasRef.current;
    if (!canvas || !sourceFile) return;

    // Ensure canvas renders foreground composite (not X-Ray matte) before exporting
    const wasMatte = viewMode === "matte";
    if (wasMatte) {
      setViewMode("brush");
    }

    setTimeout(() => {
      const targetCanvas = displayCanvasRef.current;
      if (!targetCanvas) return;
      const mime = exportFormat === "webp" ? "image/webp" : "image/png";
      targetCanvas.toBlob(
        (blob) => {
          if (!blob) return;
          setLastExportSize(blob.size);
          triggerDownload(
            blob,
            replaceExtension(sourceFile.name, exportFormat, "_cutout")
          );
        },
        mime,
        0.95
      );
    }, wasMatte ? 50 : 0);
  };

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <div className="space-y-4">
          <div className="bg-neutral-900/80 border border-neutral-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-rose-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Segmentation Model Precision
                </h2>
                <p className="text-xs text-neutral-400">
                  ISNet ONNX neural segmentation paired with O(N) Guided Hair/Fur Alpha Matting
                </p>
              </div>
            </div>

            <div className="flex rounded-xl bg-neutral-950 border border-neutral-800 p-1 text-xs font-mono">
              {(
                [
                  { id: "isnet", label: "ISNet FP32 (Ultra)" },
                  { id: "isnet_fp16", label: "ISNet FP16 (Default)" },
                  { id: "isnet_quint8", label: "ISNet INT8 (Fast)" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setModelChoice(m.id)}
                  className={`px-3 py-1.5 rounded-lg transition-colors ${
                    modelChoice === m.id
                      ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <DropzoneCard
            onFilesAccepted={handleFileAccepted}
            multiple={false}
            accent="rose"
            accept={{
              "image/png": [".png"],
              "image/jpeg": [".jpg", ".jpeg"],
              "image/webp": [".webp"],
              "image/avif": [".avif"],
              "image/bmp": [".bmp"],
            }}
            title="Drop any portrait, product, pet, or complex object photo"
            subtitle="Near-100% edge precision for hair, fur & glass + interactive Restore/Erase touch-up brush"
            formatBadges={["PNG", "JPG", "WEBP", "AVIF", "BMP"]}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Studio Refine, Brush & Background Sidebar */}
          <div className="lg:col-span-4 bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 space-y-5">
            {/* 1. Touch-Up Brush Controls */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
                  <Brush className="w-3.5 h-3.5 text-rose-400" />
                  100% Perfection Touch-Up Brush
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleUndo}
                    disabled={historyCounts.undo === 0}
                    title="Undo (Ctrl+Z)"
                    className="p-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-neutral-300 hover:text-white disabled:opacity-30"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleRedo}
                    disabled={historyCounts.redo === 0}
                    title="Redo (Ctrl+Y)"
                    className="p-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-neutral-300 hover:text-white disabled:opacity-30"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    setViewMode("brush");
                    setBrushMode("erase");
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all ${
                    viewMode === "brush" && brushMode === "erase"
                      ? "bg-rose-500/20 border-rose-500 text-rose-300"
                      : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white"
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Erase Background
                </button>

                <button
                  onClick={() => {
                    setViewMode("brush");
                    setBrushMode("restore");
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition-all ${
                    viewMode === "brush" && brushMode === "restore"
                      ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                      : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-white"
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  Restore Subject
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-400">Brush Size</span>
                  <span className="font-mono text-rose-300">{brushSize}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={120}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-full accent-rose-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-400">Brush Edge Softness</span>
                  <span className="font-mono text-rose-300">
                    {brushSoftness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={brushSoftness}
                  onChange={(e) => setBrushSoftness(Number(e.target.value))}
                  className="w-full accent-rose-500"
                />
              </div>
            </div>

            {/* 2. Guided Alpha Matting & Edge Refinement */}
            <div className="space-y-3 pt-3 border-t border-neutral-800/80">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-emerald-400" />
                Alpha Matting & Hair Refinement
              </h3>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-400">
                    Guided Edge Radius (Hair/Fur)
                  </span>
                  <span className="font-mono text-emerald-300">
                    {guidedRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  value={guidedRadius}
                  onChange={(e) => setGuidedRadius(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-400">Edge Feather</span>
                  <span className="font-mono text-emerald-300">
                    {featherRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={featherRadius}
                  onChange={(e) => setFeatherRadius(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-400">
                    Mask Choke / Expand
                  </span>
                  <span className="font-mono text-emerald-300">
                    {edgeShift > 0 ? `+${edgeShift}` : edgeShift}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  value={edgeShift}
                  onChange={(e) => setEdgeShift(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <label className="flex items-center justify-between text-xs text-neutral-300 cursor-pointer pt-0.5">
                <span>Edge Color Decontamination</span>
                <input
                  type="checkbox"
                  checked={decontaminate}
                  onChange={(e) => setDecontaminate(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500 rounded"
                />
              </label>

              <button
                onClick={handleApplyMattingSliders}
                disabled={!hasMask || isSegmenting}
                className="w-full py-2 rounded-lg text-xs font-medium bg-neutral-800 text-neutral-200 hover:bg-neutral-700 flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Recompute Alpha Matte from AI Mask
              </button>
            </div>

            {/* 3. Background Replacement Options */}
            <div className="space-y-3 pt-3 border-t border-neutral-800/80">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                Background Replacement
              </h3>

              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: "transparent", label: "Alpha" },
                    { id: "color", label: "Color" },
                    { id: "blur", label: "Blur" },
                    { id: "image", label: "Photo" },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => setBgMode(b.id)}
                    className={`py-1.5 rounded-lg text-xs font-mono border ${
                      bgMode === b.id
                        ? "bg-rose-500/20 border-rose-500 text-rose-300"
                        : "bg-neutral-950 border-neutral-800 text-neutral-400"
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              {bgMode === "color" && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {STUDIO_SWATCHES.map((sw) => (
                      <button
                        key={sw}
                        onClick={() => setBgColor(sw)}
                        className={`w-6 h-6 rounded-full border-2 ${
                          bgColor === sw
                            ? "border-rose-400 scale-110"
                            : "border-neutral-700"
                        }`}
                        style={{ backgroundColor: sw }}
                      />
                    ))}
                  </div>
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer bg-transparent shrink-0"
                  />
                </div>
              )}

              {bgMode === "blur" && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-neutral-400">Bokeh Blur Radius</span>
                    <span className="font-mono text-rose-300">{bgBlurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={32}
                    value={bgBlurPx}
                    onChange={(e) => setBgBlurPx(Number(e.target.value))}
                    className="w-full accent-rose-500"
                  />
                </div>
              )}

              {bgMode === "image" && (
                <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-neutral-700 hover:border-rose-500 text-xs text-neutral-300 flex items-center justify-center gap-2 cursor-pointer">
                  <ImageIcon className="w-4 h-4 text-rose-400" />
                  <span>
                    {customBgUrl
                      ? "Change Custom Backdrop Image"
                      : "Upload Custom Backdrop Image"}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleCustomBgUpload}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* 4. Export Cutout */}
            <div className="space-y-2.5 pt-3 border-t border-neutral-800/80">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400">Export Format</span>
                <div className="flex rounded-lg bg-neutral-950 border border-neutral-800 p-0.5 font-mono">
                  {(["png", "webp"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => setExportFormat(fmt)}
                      className={`px-2.5 py-1 rounded uppercase ${
                        exportFormat === fmt
                          ? "bg-neutral-800 text-white"
                          : "text-neutral-500"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>
              </div>

              <button
                onClick={handleDownloadResult}
                disabled={!hasMask || isSegmenting}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-rose-500 to-pink-500 text-white hover:from-rose-400 hover:to-pink-400 shadow-lg shadow-rose-500/20 disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>
                  Download HD Cutout ({exportFormat.toUpperCase()})
                </span>
              </button>

              {lastExportSize !== null && (
                <p className="text-center text-[11px] font-mono text-emerald-400">
                  Exported {imgWidth} × {imgHeight}px •{" "}
                  {formatBytes(lastExportSize)}
                </p>
              )}
            </div>
          </div>

          {/* Right Interactive Studio Canvas & Before/After Split Comparison */}
          <div className="lg:col-span-8 space-y-4">
            {/* Top Canvas Bar */}
            <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(
                  [
                    {
                      id: "brush",
                      label: "Touch-Up Brush",
                      icon: Brush,
                    },
                    {
                      id: "split",
                      label: "Before / After Split",
                      icon: SplitSquareHorizontal,
                    },
                    {
                      id: "matte",
                      label: "Alpha Matte X-Ray",
                      icon: Eye,
                    },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = viewMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setViewMode(m.id)}
                      disabled={!hasMask}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-all disabled:opacity-40 ${
                        active
                          ? "bg-rose-500 text-white shadow"
                          : "text-neutral-300 hover:bg-neutral-800"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                {viewMode !== "split" && (
                  <div className="flex items-center bg-neutral-950 border border-neutral-800 rounded-lg px-1">
                    <button
                      onClick={() => setZoom((z) => Math.max(50, z - 25))}
                      className="p-1.5 text-neutral-400 hover:text-white"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] font-mono px-1.5 text-neutral-300">
                      {zoom}%
                    </span>
                    <button
                      onClick={() => setZoom((z) => Math.min(250, z + 25))}
                      className="p-1.5 text-neutral-400 hover:text-white"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <button
                  onClick={() => {
                    revokeAll();
                    setSourceFile(null);
                    setSourceUrl("");
                    setCompositedUrl(null);
                    setHasMask(false);
                    setErrorMsg(null);
                  }}
                  disabled={isSegmenting}
                  className="px-3 py-1.5 rounded-lg text-xs text-neutral-400 hover:text-red-400 hover:bg-neutral-800 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> New Image
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-xs text-red-300 flex items-center justify-between gap-3">
                <span>{errorMsg}</span>
                {sourceFile && (
                  <button
                    onClick={() => runAiSegmentation(sourceFile, modelChoice)}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 text-white font-medium shrink-0"
                  >
                    Retry AI Pass
                  </button>
                )}
              </div>
            )}

            {/* Main Viewport */}
            {isSegmenting ? (
              <div className="bg-neutral-900 border border-neutral-800 rounded-2xl p-16 flex flex-col items-center justify-center text-center space-y-4">
                <Loader2 className="w-10 h-10 text-rose-400 animate-spin" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">{stageText}</p>
                  <p className="text-xs font-mono text-neutral-400">
                    {stagePct}% • Zero server upload (running locally in WebGPU/WASM)
                  </p>
                </div>
                <div className="w-64 h-2 bg-neutral-950 rounded-full overflow-hidden border border-neutral-800">
                  <div
                    className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300"
                    style={{ width: `${stagePct}%` }}
                  />
                </div>
              </div>
            ) : viewMode === "split" && sourceUrl && compositedUrl ? (
              <BeforeAfterSlider
                beforeUrl={sourceUrl}
                afterUrl={compositedUrl}
                beforeLabel={`Original (${imgWidth}×${imgHeight})`}
                afterLabel="AI Cutout + Guided Matte"
                aspectClassName="max-h-[64vh]"
              />
            ) : (
              <div className="bg-checkerboard border border-neutral-800 rounded-2xl p-4 max-h-[68vh] overflow-auto flex justify-center items-center">
                <div
                  className="relative inline-block select-none"
                  style={{ width: `${zoom}%`, maxWidth: `${imgWidth || 900}px` }}
                  onMouseLeave={() => {
                    setCursorPos(null);
                    endBrushStroke();
                  }}
                >
                  <canvas
                    ref={displayCanvasRef}
                    onMouseDown={(e) => startBrushStroke(e.clientX, e.clientY)}
                    onMouseMove={(e) => moveBrushStroke(e.clientX, e.clientY)}
                    onMouseUp={endBrushStroke}
                    onTouchStart={(e) => {
                      if (e.touches[0]) {
                        startBrushStroke(
                          e.touches[0].clientX,
                          e.touches[0].clientY
                        );
                      }
                    }}
                    onTouchMove={(e) => {
                      if (e.touches[0]) {
                        moveBrushStroke(
                          e.touches[0].clientX,
                          e.touches[0].clientY
                        );
                      }
                    }}
                    onTouchEnd={endBrushStroke}
                    className={`w-full h-auto block rounded-lg shadow-2xl touch-none ${
                      viewMode === "brush" ? "cursor-none" : "cursor-default"
                    }`}
                  />

                  {/* Live Precision Circular Brush Ring */}
                  {viewMode === "brush" && cursorPos && (
                    <div
                      style={{
                        left: cursorPos.x,
                        top: cursorPos.y,
                        width: brushSize * 2,
                        height: brushSize * 2,
                      }}
                      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow-sm ${
                        brushMode === "restore"
                          ? "border-emerald-400 bg-emerald-400/15"
                          : "border-rose-400 bg-rose-400/15"
                      }`}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
