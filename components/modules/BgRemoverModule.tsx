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
  Crown,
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
  "#000000",
  "#22d3ee",
  "#0891b2",
  "#e5e7eb",
  "#18181b",
  "#fbbf24",
];

export interface BgRemoverModuleProps {
  isActive?: boolean;
}

export function BgRemoverModule({ isActive = true }: BgRemoverModuleProps) {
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

  // Undo / Redo alpha history stack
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
   * Builds a deterministic full-resolution offscreen canvas of the final cutout
   * + background replacement so export and split-slider work regardless of active viewMode.
   */
  const composeFinalCutoutCanvas = useCallback((): HTMLCanvasElement | null => {
    const origRgba = origRgbaRef.current;
    const alpha = workingAlphaRef.current;
    if (!origRgba || !alpha || imgWidth <= 0 || imgHeight <= 0) {
      return null;
    }

    const outCanvas = document.createElement("canvas");
    outCanvas.width = imgWidth;
    outCanvas.height = imgHeight;
    const ctx = outCanvas.getContext("2d");
    if (!ctx) return null;

    ctx.clearRect(0, 0, imgWidth, imgHeight);

    if (bgMode === "color") {
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, imgWidth, imgHeight);
    } else if (bgMode === "blur" && origImageElementRef.current) {
      ctx.save();
      ctx.filter = `blur(${bgBlurPx}px)`;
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
    return outCanvas;
  }, [bgBlurPx, bgColor, bgMode, decontaminate, imgHeight, imgWidth]);

  /**
   * Updates the interactive display canvas (or X-Ray Matte) AND refreshes the
   * Before/After Split Slider URL even when displayCanvasRef is hidden in split mode.
   */
  const renderCompositeToCanvas = useCallback(
    (refreshSplitUrl = false) => {
      const alpha = workingAlphaRef.current;
      if (!alpha || imgWidth <= 0 || imgHeight <= 0) return;

      const finalCanvas = composeFinalCutoutCanvas();
      if (!finalCanvas) return;

      const displayCanvas = displayCanvasRef.current;
      if (displayCanvas) {
        if (
          displayCanvas.width !== imgWidth ||
          displayCanvas.height !== imgHeight
        ) {
          displayCanvas.width = imgWidth;
          displayCanvas.height = imgHeight;
        }
        const ctx = displayCanvas.getContext("2d");
        if (ctx) {
          ctx.clearRect(0, 0, imgWidth, imgHeight);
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
            ctx.putImageData(
              new ImageData(matteRgba, imgWidth, imgHeight),
              0,
              0
            );
          } else {
            ctx.drawImage(finalCanvas, 0, 0);
          }
        }
      }

      if (refreshSplitUrl) {
        finalCanvas.toBlob((blob) => {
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
      composeFinalCutoutCanvas,
      createUrl,
      imgHeight,
      imgWidth,
      revokeUrl,
      viewMode,
    ]
  );

  // Re-composite whenever segmentation finishes, background changes, or viewMode switches
  useEffect(() => {
    if (hasMask && !isSegmenting) {
      renderCompositeToCanvas(viewMode === "split");
    }
  }, [hasMask, isSegmenting, renderCompositeToCanvas, viewMode]);

  const runAiSegmentation = useCallback(
    async (fileToProcess: File, model: AiModelChoice) => {
      setIsSegmenting(true);
      setErrorMsg(null);
      setStagePct(5);
      setStageText("Initializing ISNet segmentation engine...");

      try {
        const imgUrl = URL.createObjectURL(fileToProcess);
        const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Could not decode source image"));
          el.src = imgUrl;
        }).finally(() => URL.revokeObjectURL(imgUrl));

        origImageElementRef.current = imgEl;
        const isMobileDevice =
          typeof window !== "undefined" &&
          (window.innerWidth < 1024 ||
            window.matchMedia("(pointer: coarse)").matches);
        const maxDim = isMobileDevice ? 1800 : 3072;
        const rawW = imgEl.naturalWidth || 1;
        const rawH = imgEl.naturalHeight || 1;
        const downScale =
          Math.max(rawW, rawH) > maxDim
            ? maxDim / Math.max(rawW, rawH)
            : 1;
        const w = Math.max(1, Math.round(rawW * downScale));
        const h = Math.max(1, Math.round(rawH * downScale));
        setImgWidth(w);
        setImgHeight(h);

        const srcCanvas = document.createElement("canvas");
        srcCanvas.width = w;
        srcCanvas.height = h;
        const srcCtx = srcCanvas.getContext("2d")!;
        srcCtx.imageSmoothingEnabled = true;
        srcCtx.imageSmoothingQuality = "high";
        srcCtx.drawImage(imgEl, 0, 0, w, h);
        const origData = srcCtx.getImageData(0, 0, w, h).data;
        origRgbaRef.current = new Uint8ClampedArray(origData);

        let inputBlobForAi: Blob = fileToProcess;
        if (downScale < 1) {
          const scaledBlob = await new Promise<Blob | null>((res) =>
            srcCanvas.toBlob((b) => res(b), "image/png")
          );
          if (scaledBlob) inputBlobForAi = scaledBlob;
        }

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
        if (isMobileDevice) {
          resultBlob = await removeBackground(inputBlobForAi, {
            model,
            device: "cpu",
            output: { format: "image/png", quality: 1 },
            progress: progressCb,
          });
        } else {
          try {
            resultBlob = await removeBackground(inputBlobForAi, {
              model,
              device: "gpu",
              output: { format: "image/png", quality: 1 },
              progress: progressCb,
            });
          } catch {
            resultBlob = await removeBackground(inputBlobForAi, {
              model,
              device: "cpu",
              output: { format: "image/png", quality: 1 },
              progress: progressCb,
            });
          }
        }

        setStageText(
          "Applying Edge-Guided Alpha Matting & Halo Decontamination..."
        );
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
    [decontaminate, edgeShift, featherRadius, guidedRadius]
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

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0 || !workingAlphaRef.current) return;
    const prev = undoStackRef.current.pop()!;
    redoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
    workingAlphaRef.current = prev;
    syncHistoryCounts();
    renderCompositeToCanvas(true);
  }, [renderCompositeToCanvas]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0 || !workingAlphaRef.current) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push(new Uint8Array(workingAlphaRef.current));
    workingAlphaRef.current = next;
    syncHistoryCounts();
    renderCompositeToCanvas(true);
  }, [renderCompositeToCanvas]);

  // Scoped Undo/Redo keyboard shortcuts (only when BG Remover tab is active & focus isn't inside an input)
  useEffect(() => {
    if (!isActive || !hasMask) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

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
  }, [handleRedo, handleUndo, hasMask, isActive]);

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

  const endBrushStroke = useCallback(() => {
    if (!isPaintingRef.current) return;
    isPaintingRef.current = false;
    lastPaintPtRef.current = null;
    renderCompositeToCanvas(true);
  }, [renderCompositeToCanvas]);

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

  // Exports deterministically from offscreen composite in ANY viewMode (Brush, Split, or Matte)
  const handleDownloadResult = () => {
    if (!sourceFile) return;
    const outCanvas = composeFinalCutoutCanvas();
    if (!outCanvas) return;

    const mime = exportFormat === "webp" ? "image/webp" : "image/png";
    outCanvas.toBlob(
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
  };

  return (
    <div className="space-y-6">
      {!sourceFile ? (
        <div className="space-y-4">
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-amber-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Segmentation Model Precision
                </h2>
                <p className="text-xs text-white/55">
                  ISNet ONNX neural segmentation paired with O(N) Guided Hair/Fur Alpha Matting
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 rounded-xl bg-black border border-white/15 p-1 text-xs font-mono w-full sm:w-auto">
              {(
                [
                  { id: "isnet", label: "ISNet FP32 (Ultra)", isGold: true },
                  { id: "isnet_fp16", label: "ISNet FP16 (Default)", isGold: false },
                  { id: "isnet_quint8", label: "ISNet INT8 (Fast)", isGold: false },
                ] as const
              ).map((m) => {
                const active = modelChoice === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => setModelChoice(m.id)}
                    className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                      active
                        ? m.isGold
                          ? "bg-amber-400 text-black font-semibold"
                          : "bg-cyan-400 text-black font-semibold"
                        : m.isGold
                          ? "text-amber-300/80 hover:text-amber-300"
                          : "text-white/60 hover:text-white"
                    }`}
                  >
                    {m.isGold && <Crown className="w-3 h-3" />}
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <DropzoneCard
            onFilesAccepted={handleFileAccepted}
            multiple={false}
            accent="gold"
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 xl:gap-6 items-start">
          {/* Left Studio Refine, Brush & Background Sidebar */}
          <div className="lg:col-span-5 xl:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-5">
            {/* 1. Touch-Up Brush Controls */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Brush className="w-3.5 h-3.5 text-cyan-400" />
                  100% Perfection Touch-Up Brush
                </h3>
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleUndo}
                    disabled={historyCounts.undo === 0}
                    title="Undo (Ctrl+Z)"
                    className="p-1.5 rounded-lg bg-black border border-white/15 text-white/75 hover:text-cyan-300 disabled:opacity-30"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleRedo}
                    disabled={historyCounts.redo === 0}
                    title="Redo (Ctrl+Y)"
                    className="p-1.5 rounded-lg bg-black border border-white/15 text-white/75 hover:text-cyan-300 disabled:opacity-30"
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
                      ? "bg-white text-black border-white"
                      : "bg-black border-white/15 text-white/65 hover:text-white"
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
                      ? "bg-cyan-400 text-black border-cyan-400"
                      : "bg-black border-white/15 text-white/65 hover:text-white"
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  Restore Subject
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">Brush Size</span>
                  <span className="font-mono text-cyan-300">{brushSize}px</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={120}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">Brush Edge Softness</span>
                  <span className="font-mono text-cyan-300">
                    {brushSoftness}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={brushSoftness}
                  onChange={(e) => setBrushSoftness(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            {/* 2. Guided Alpha Matting & Edge Refinement */}
            <div className="space-y-3 pt-3 border-t border-white/10">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                Alpha Matting & Hair Refinement
              </h3>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">
                    Guided Edge Radius (Hair/Fur)
                  </span>
                  <span className="font-mono text-cyan-300">
                    {guidedRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  value={guidedRadius}
                  onChange={(e) => setGuidedRadius(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">Edge Feather</span>
                  <span className="font-mono text-cyan-300">
                    {featherRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={8}
                  value={featherRadius}
                  onChange={(e) => setFeatherRadius(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">Mask Choke / Expand</span>
                  <span className="font-mono text-cyan-300">
                    {edgeShift > 0 ? `+${edgeShift}` : edgeShift}
                  </span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={50}
                  value={edgeShift}
                  onChange={(e) => setEdgeShift(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>

              <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer pt-0.5">
                <span>Edge Color Decontamination</span>
                <input
                  type="checkbox"
                  checked={decontaminate}
                  onChange={(e) => setDecontaminate(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded"
                />
              </label>

              <button
                onClick={handleApplyMattingSliders}
                disabled={!hasMask || isSegmenting}
                className="w-full py-2 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 flex items-center justify-center gap-1.5 disabled:opacity-35 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Recompute Alpha Matte from AI Mask
              </button>
            </div>

            {/* 3. Background Replacement Options */}
            <div className="space-y-3 pt-3 border-t border-white/10">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                Background Replacement
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-1.5">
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
                        ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                        : "bg-black border-white/15 text-white/65 hover:text-white"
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
                            ? "border-cyan-400 scale-110"
                            : "border-white/25"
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
                    <span className="text-white/65">Bokeh Blur Radius</span>
                    <span className="font-mono text-cyan-300">{bgBlurPx}px</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={32}
                    value={bgBlurPx}
                    onChange={(e) => setBgBlurPx(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
              )}

              {bgMode === "image" && (
                <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-white/25 hover:border-cyan-400 text-xs text-white flex items-center justify-center gap-2 cursor-pointer transition-colors">
                  <ImageIcon className="w-4 h-4 text-cyan-400" />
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
            <div className="space-y-2.5 pt-3 border-t border-white/10">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/65">Export Format</span>
                <div className="flex rounded-lg bg-black border border-white/15 p-0.5 font-mono">
                  {(["png", "webp"] as const).map((fmt) => (
                    <button
                      key={fmt}
                      onClick={() => setExportFormat(fmt)}
                      className={`px-2.5 py-1 rounded uppercase ${
                        exportFormat === fmt
                          ? "bg-cyan-400 text-black font-semibold"
                          : "text-white/55 hover:text-white"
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
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.25)] disabled:opacity-35 flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>Download HD Cutout ({exportFormat.toUpperCase()})</span>
              </button>

              {lastExportSize !== null && (
                <p className="text-center text-xs font-mono text-amber-300">
                  Exported {imgWidth} × {imgHeight}px •{" "}
                  {formatBytes(lastExportSize)}
                </p>
              )}
            </div>
          </div>

          {/* Right Interactive Studio Canvas & Before/After Split Comparison */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            {/* Top Canvas Bar */}
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "brush", label: "Touch-Up Brush", icon: Brush },
                    {
                      id: "split",
                      label: "Before / After Split",
                      icon: SplitSquareHorizontal,
                    },
                    { id: "matte", label: "Alpha Matte X-Ray", icon: Eye },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  const active = viewMode === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => setViewMode(m.id)}
                      disabled={!hasMask}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all disabled:opacity-35 ${
                        active
                          ? "bg-cyan-400 text-black shadow"
                          : "text-white/75 hover:bg-white/[0.06] hover:text-white"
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
                  <div className="flex items-center bg-black border border-white/15 rounded-lg px-1">
                    <button
                      onClick={() => setZoom((z) => Math.max(50, z - 25))}
                      className="p-1.5 text-white/60 hover:text-cyan-300"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-mono px-1.5 text-white">
                      {zoom}%
                    </span>
                    <button
                      onClick={() => setZoom((z) => Math.min(250, z + 25))}
                      className="p-1.5 text-white/60 hover:text-cyan-300"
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
                  className="px-3 py-1.5 rounded-lg text-xs text-white/60 hover:text-white hover:bg-white/10 flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> New Image
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="bg-black border border-amber-400/50 rounded-xl p-4 text-xs text-amber-300 flex items-center justify-between gap-3">
                <span>{errorMsg}</span>
                {sourceFile && (
                  <button
                    onClick={() => runAiSegmentation(sourceFile, modelChoice)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-400 text-black font-semibold shrink-0"
                  >
                    Retry AI Pass
                  </button>
                )}
              </div>
            )}

            {/* Main Viewport */}
            {isSegmenting ? (
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-16 flex flex-col items-center justify-center text-center space-y-4">
                <Loader2 className="w-10 h-10 text-cyan-400 animate-spin" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">{stageText}</p>
                  <p className="text-xs font-mono text-white/55">
                    {stagePct}% • Zero server upload (running locally in WebGPU/WASM)
                  </p>
                </div>
                <div className="w-64 h-2 bg-black rounded-full overflow-hidden border border-white/15">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-500 to-cyan-300 transition-all duration-300"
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
              <div className="bg-checkerboard border border-white/15 rounded-2xl p-2.5 sm:p-4 max-h-[68vh] overflow-auto block">
                <div
                  className="relative block mx-auto select-none"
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
                    onTouchCancel={endBrushStroke}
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
                          ? "border-cyan-400 bg-cyan-400/15"
                          : "border-white bg-white/15"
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
