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
  Layers,
  Play,
  Archive,
  Box,
  XCircle,
} from "lucide-react";
import {
  applyBrushSegmentToAlpha,
  buildForegroundRgba,
  computeAlphaBoundingBox,
  refineAlphaMask,
} from "@/lib/bg-remover/alphaMatting";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { QueueItemCard } from "@/components/shared/QueueItemCard";
import { BeforeAfterSlider } from "@/components/shared/BeforeAfterSlider";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import type { QueueItem } from "@/types/studio";
import { createBatchZip } from "@/lib/zip/batchZip";
import { getAdaptiveDeviceProfile } from "@/lib/runtime/deviceProfile";
import {
  formatBytes,
  getFileExtension,
  replaceExtension,
  triggerDownload,
  uid,
} from "@/lib/utils/formatters";

type AiModelChoice = "isnet_fp16" | "isnet" | "isnet_quint8";
type ViewMode = "brush" | "split" | "matte";
type BgMode = "transparent" | "color" | "blur" | "image";
type EcomFrameAspect = "original" | "1:1" | "4:5" | "16:9";

interface FrameComposeOptions {
  origRgba: Uint8ClampedArray;
  alpha: Uint8Array;
  width: number;
  height: number;
  decontaminate: boolean;
  bgMode: BgMode;
  bgColor: string;
  bgBlurPx: number;
  origImageElement?: HTMLImageElement | null;
  customBgImage?: HTMLImageElement | null;
  frameAspect: EcomFrameAspect;
  autoCenterSubject: boolean;
  paddingPercent: number;
  contactShadow: boolean;
}

/**
 * Composites foreground cutout, optional E-Commerce auto-centered aspect framing,
 * padding, contact shadow, and background replacement into a deterministic canvas (#7).
 */
function renderFramedCutoutCanvas(opts: FrameComposeOptions): HTMLCanvasElement | null {
  const {
    origRgba,
    alpha,
    width,
    height,
    decontaminate,
    bgMode,
    bgColor,
    bgBlurPx,
    origImageElement,
    customBgImage,
    frameAspect,
    autoCenterSubject,
    paddingPercent,
    contactShadow,
  } = opts;

  let outW = width;
  let outH = height;
  if (frameAspect === "1:1") {
    const side = Math.max(width, height);
    outW = side;
    outH = side;
  } else if (frameAspect === "4:5") {
    const baseH = Math.max(height, Math.round(width * 1.25));
    outH = baseH;
    outW = Math.round((baseH * 4) / 5);
  } else if (frameAspect === "16:9") {
    const baseW = Math.max(width, Math.round((height * 16) / 9));
    outW = baseW;
    outH = Math.round((baseW * 9) / 16);
  }

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const ctx = outCanvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, outW, outH);

  if (bgMode === "color") {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, outW, outH);
  } else if (bgMode === "blur" && origImageElement) {
    ctx.save();
    ctx.filter = `blur(${bgBlurPx}px)`;
    const scale = Math.max(outW / width, outH / height) * 1.08;
    const bw = width * scale;
    const bh = height * scale;
    ctx.drawImage(origImageElement, (outW - bw) / 2, (outH - bh) / 2, bw, bh);
    ctx.restore();
  } else if (bgMode === "image" && customBgImage) {
    const scale = Math.max(
      outW / customBgImage.naturalWidth,
      outH / customBgImage.naturalHeight
    );
    const dw = customBgImage.naturalWidth * scale;
    const dh = customBgImage.naturalHeight * scale;
    ctx.drawImage(customBgImage, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
  }

  const fgRgba = buildForegroundRgba(origRgba, alpha, width, height, decontaminate);
  const fgCanvas = document.createElement("canvas");
  fgCanvas.width = width;
  fgCanvas.height = height;
  try {
    fgCanvas
      .getContext("2d")
      ?.putImageData(new ImageData(new Uint8ClampedArray(fgRgba), width, height), 0, 0);

    const needsFraming =
      frameAspect !== "original" || autoCenterSubject || paddingPercent > 0 || contactShadow;

    if (!needsFraming) {
      ctx.drawImage(fgCanvas, 0, 0);
      return outCanvas;
    }

    const bbox = autoCenterSubject
      ? computeAlphaBoundingBox(new Uint8ClampedArray(alpha), width, height, 20)
      : { minX: 0, minY: 0, maxX: width - 1, maxY: height - 1, width, height, empty: false };

    const padFrac = Math.max(0, Math.min(0.32, paddingPercent / 100));
    const safeW = outW * (1 - padFrac * 2);
    const safeH = outH * (1 - padFrac * 2);
    const fitScale = Math.min(safeW / Math.max(1, bbox.width), safeH / Math.max(1, bbox.height));

    const drawW = bbox.width * fitScale;
    const drawH = bbox.height * fitScale;
    const drawX = (outW - drawW) / 2;
    const drawY = (outH - drawH) / 2;

    if (contactShadow && !bbox.empty) {
      ctx.save();
      const shadowCx = drawX + drawW / 2;
      const shadowCy = drawY + drawH - Math.max(4, drawH * 0.02);
      const rx = Math.max(16, drawW * 0.42);
      const ry = Math.max(6, drawH * 0.055);
      ctx.translate(shadowCx, shadowCy);
      ctx.scale(1, ry / rx);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      grad.addColorStop(0, "rgba(0, 0, 0, 0.34)");
      grad.addColorStop(0.55, "rgba(0, 0, 0, 0.14)");
      grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.drawImage(
      fgCanvas,
      bbox.minX,
      bbox.minY,
      bbox.width,
      bbox.height,
      drawX,
      drawY,
      drawW,
      drawH
    );

    return outCanvas;
  } finally {
    fgCanvas.width = 0;
    fgCanvas.height = 0;
  }
}

/**
 * Decodes and segments an image File via @imgly/background-removal + alpha matting.
 */
async function segmentImageFileToAlpha(params: {
  file: File;
  model: AiModelChoice;
  guidedRadius: number;
  featherRadius: number;
  edgeShift: number;
  decontaminate: boolean;
  onStage?: (pct: number, text: string) => void;
}): Promise<{
  imgEl: HTMLImageElement;
  width: number;
  height: number;
  origRgba: Uint8ClampedArray;
  rawAlpha: Uint8Array;
  refinedAlpha: Uint8Array;
}> {
  const { file, model, guidedRadius, featherRadius, edgeShift, decontaminate, onStage } =
    params;
  onStage?.(8, "Decoding image dimensions...");

  const imgUrl = URL.createObjectURL(file);
  const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new window.Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode source image"));
    el.src = imgUrl;
  }).finally(() => URL.revokeObjectURL(imgUrl));

  const isMobileDevice =
    typeof window !== "undefined" &&
    (window.innerWidth < 1024 || window.matchMedia("(pointer: coarse)").matches);
  const maxDim = isMobileDevice ? 1800 : 3072;
  const rawW = imgEl.naturalWidth || 1;
  const rawH = imgEl.naturalHeight || 1;
  const downScale = Math.max(rawW, rawH) > maxDim ? maxDim / Math.max(rawW, rawH) : 1;
  const w = Math.max(1, Math.round(rawW * downScale));
  const h = Math.max(1, Math.round(rawH * downScale));

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = w;
  srcCanvas.height = h;
  let inputBlobForAi: Blob = file;
  try {
    const srcCtx = srcCanvas.getContext("2d")!;
    srcCtx.imageSmoothingEnabled = true;
    srcCtx.imageSmoothingQuality = "high";
    srcCtx.drawImage(imgEl, 0, 0, w, h);
    const origData = new Uint8ClampedArray(srcCtx.getImageData(0, 0, w, h).data);

    if (downScale < 1) {
      const scaledBlob = await new Promise<Blob | null>((res) =>
        srcCanvas.toBlob((b) => res(b), "image/png")
      );
      if (scaledBlob) inputBlobForAi = scaledBlob;
    }

    srcCanvas.width = 0;
    srcCanvas.height = 0;

    onStage?.(12, `Preparing ${MODEL_METADATA[model].shortLabel} (${MODEL_METADATA[model].sizeHint})...`);
    const { removeBackground } = await import("@imgly/background-removal");

    const progressCb = (key: string, current: number, total: number) => {
      const ratio = total > 0 ? Math.min(1, current / total) : 0.5;
      if (key.includes("fetch")) {
        onStage?.(Math.round(12 + ratio * 44), `Downloading AI weights (${Math.round(ratio * 100)}%)...`);
      } else {
        onStage?.(Math.round(58 + ratio * 30), "Segmenting foreground silhouette & fine edges...");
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

    onStage?.(92, "Refining edges & halo decontamination...");

    const maskUrl = URL.createObjectURL(resultBlob);
    const maskImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Mask decode failed"));
      el.src = maskUrl;
    }).finally(() => URL.revokeObjectURL(maskUrl));

    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = w;
    maskCanvas.height = h;
    let maskRgba: Uint8ClampedArray;
    try {
      const maskCtx = maskCanvas.getContext("2d")!;
      maskCtx.drawImage(maskImg, 0, 0, w, h);
      maskRgba = maskCtx.getImageData(0, 0, w, h).data;
    } finally {
      maskCanvas.width = 0;
      maskCanvas.height = 0;
    }

    const rawAlpha = new Uint8Array(w * h);
    for (let i = 0; i < rawAlpha.length; i++) {
      rawAlpha[i] = maskRgba[i * 4 + 3];
    }

    const refinedAlpha = refineAlphaMask(origData, rawAlpha, w, h, {
      guidedRadius,
      featherRadius,
      edgeShift,
      decontaminate,
    });

    onStage?.(100, "Complete");
    return { imgEl, width: w, height: h, origRgba: origData, rawAlpha, refinedAlpha };
  } finally {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

const MODEL_METADATA: Record<
  AiModelChoice,
  { shortLabel: string; sizeHint: string }
> = {
  isnet_quint8: { shortLabel: "ISNet INT8 (Fast)", sizeHint: "~42 MB · Mobile" },
  isnet_fp16: { shortLabel: "ISNet FP16 (Default)", sizeHint: "~84 MB · Balanced" },
  isnet: { shortLabel: "ISNet FP32 (Ultra)", sizeHint: "~168 MB · Large" },
};

const DEMO_BEFORE_SVG_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="50%" stop-color="#164e63"/>
        <stop offset="100%" stop-color="#090d14"/>
      </linearGradient>
      <radialGradient id="halo" cx="50%" cy="42%" r="45%">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="420" fill="url(#bg)"/>
    <circle cx="320" cy="185" r="190" fill="url(#halo)"/>
    <g stroke="#22d3ee" stroke-opacity="0.18" stroke-width="1">
      <line x1="0" y1="90" x2="640" y2="90"/>
      <line x1="0" y1="330" x2="640" y2="330"/>
      <line x1="160" y1="0" x2="160" y2="420"/>
      <line x1="480" y1="0" x2="480" y2="420"/>
    </g>
    <rect x="200" y="95" width="240" height="250" rx="44" fill="#18181b" stroke="#ffffff" stroke-opacity="0.25" stroke-width="3"/>
    <circle cx="320" cy="195" r="76" fill="#090d0f" stroke="#22d3ee" stroke-width="6"/>
    <circle cx="320" cy="195" r="44" fill="#000000" stroke="#67e8f9" stroke-width="3"/>
    <circle cx="304" cy="180" r="12" fill="#ffffff" fill-opacity="0.85"/>
    <circle cx="395" cy="126" r="10" fill="#22d3ee"/>
    <text x="320" y="388" text-anchor="middle" fill="#cbd5e1" font-family="sans-serif" font-size="14" font-weight="600">ORIGINAL SCENE BACKDROP</text>
  </svg>`
)}`;

const DEMO_AFTER_SVG_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420">
    <ellipse cx="320" cy="354" rx="115" ry="14" fill="#000000" fill-opacity="0.45"/>
    <rect x="200" y="95" width="240" height="250" rx="44" fill="#18181b" stroke="#22d3ee" stroke-width="3"/>
    <circle cx="320" cy="195" r="76" fill="#090d0f" stroke="#22d3ee" stroke-width="6"/>
    <circle cx="320" cy="195" r="44" fill="#000000" stroke="#67e8f9" stroke-width="3"/>
    <circle cx="304" cy="180" r="12" fill="#ffffff" fill-opacity="0.85"/>
    <circle cx="395" cy="126" r="10" fill="#22d3ee"/>
  </svg>`
)}`;

const BACKDROP_SWATCHES = [
  "#ffffff",
  "#000000",
  "#22d3ee",
  "#0891b2",
  "#e5e7eb",
  "#18181b",
  "#52525b",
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
  const [modelChoice, setModelChoice] = useState<AiModelChoice>(() =>
    getAdaptiveDeviceProfile().preferCompactModels ? "isnet_quint8" : "isnet_fp16"
  );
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

  // Background Replacement state + E-Commerce Framing (#7)
  const [bgMode, setBgMode] = useState<BgMode>("transparent");
  const [bgColor, setBgColor] = useState<string>("#ffffff");
  const [bgBlurPx, setBgBlurPx] = useState<number>(14);
  const [customBgUrl, setCustomBgUrl] = useState<string | null>(null);
  const [frameAspect, setFrameAspect] = useState<EcomFrameAspect>("original");
  const [autoCenterSubject, setAutoCenterSubject] = useState<boolean>(false);
  const [paddingPercent, setPaddingPercent] = useState<number>(0);
  const [contactShadow, setContactShadow] = useState<boolean>(false);

  // Batch AI Cutout Queue Mode (#7)
  const [workflowMode, setWorkflowMode] = useState<"interactive" | "batch">(
    "interactive"
  );
  const [batchItems, setBatchItems] = useState<QueueItem[]>([]);
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const batchCancelledRef = useRef<boolean>(false);
  const activeSegRunIdRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      batchCancelledRef.current = true;
      activeSegRunIdRef.current += 1;
    };
  }, []);

  const handleCancelSegmentation = () => {
    activeSegRunIdRef.current += 1;
    setIsSegmenting(false);
    setStagePct(0);
    setStageText("");
    setErrorMsg("AI background segmentation cancelled.");
  };

  const handleCancelBatch = () => {
    batchCancelledRef.current = true;
    setIsBatchRunning(false);
  };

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

    return renderFramedCutoutCanvas({
      origRgba,
      alpha,
      width: imgWidth,
      height: imgHeight,
      decontaminate,
      bgMode,
      bgColor,
      bgBlurPx,
      origImageElement: origImageElementRef.current,
      customBgImage: customBgImageRef.current,
      frameAspect,
      autoCenterSubject,
      paddingPercent,
      contactShadow,
    });
  }, [
    autoCenterSubject,
    bgBlurPx,
    bgColor,
    bgMode,
    contactShadow,
    decontaminate,
    frameAspect,
    imgHeight,
    imgWidth,
    paddingPercent,
  ]);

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
          finalCanvas.width = 0;
          finalCanvas.height = 0;
          if (!blob) return;
          const nextUrl = createUrl(blob);
          setCompositedUrl((prev) => {
            if (prev) revokeUrl(prev);
            return nextUrl;
          });
        }, "image/png");
      } else {
        finalCanvas.width = 0;
        finalCanvas.height = 0;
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
      if (fileToProcess.size === 0) {
        setErrorMsg(`${fileToProcess.name}: File is empty (0 bytes) and cannot be processed.`);
        return;
      }

      const runId = ++activeSegRunIdRef.current;
      const isCancelled = () =>
        unmountedRef.current || activeSegRunIdRef.current !== runId;

      setIsSegmenting(true);
      setErrorMsg(null);
      setStagePct(5);
      setStageText("Initializing ISNet segmentation engine...");

      try {
        const res = await segmentImageFileToAlpha({
          file: fileToProcess,
          model,
          guidedRadius,
          featherRadius,
          edgeShift,
          decontaminate,
          onStage: (pct, text) => {
            if (isCancelled()) return;
            setStagePct(pct);
            setStageText(text);
          },
        });
        if (isCancelled()) return;

        origImageElementRef.current = res.imgEl;
        setImgWidth(res.width);
        setImgHeight(res.height);
        origRgbaRef.current = res.origRgba;
        rawAiAlphaRef.current = res.rawAlpha;
        workingAlphaRef.current = res.refinedAlpha;
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncHistoryCounts();

        setHasMask(true);
        setStagePct(100);
      } catch (err) {
        if (isCancelled()) return;
        const raw =
          err instanceof Error
            ? err.message
            : "AI background segmentation encountered an error";
        const friendly = /failed to fetch|network|offline|resource|onnx|wasm/i.test(raw)
          ? `Could not download ${MODEL_METADATA[model].shortLabel} (${MODEL_METADATA[model].sizeHint}) weights: ${raw}. Reconnect or try the ~42 MB ISNet INT8 model.`
          : raw;
        setErrorMsg(friendly);
      } finally {
        if (!unmountedRef.current && activeSegRunIdRef.current === runId) {
          setIsSegmenting(false);
        }
      }
    },
    [decontaminate, edgeShift, featherRadius, guidedRadius]
  );

  const enqueueBatchFiles = useCallback(
    (files: File[]) => {
      const added: QueueItem[] = files.map((file) => ({
        id: uid("bg"),
        file,
        inputUrl: createUrl(file),
        inputSize: file.size,
        sourceFormat: (getFileExtension(file.name) || "IMG").toUpperCase(),
        targetFormat: exportFormat.toUpperCase(),
        status: "queued",
        progress: 0,
      }));
      setBatchItems((prev) => [...prev, ...added]);
    },
    [createUrl, exportFormat]
  );

  const applyEcommerceWhitePreset = () => {
    setBgMode("color");
    setBgColor("#ffffff");
    setFrameAspect("1:1");
    setAutoCenterSubject(true);
    setPaddingPercent(10);
    setContactShadow(true);
  };

  const processBatchItem = useCallback(
    async (item: QueueItem) => {
      setBatchItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                targetFormat: exportFormat.toUpperCase(),
                status: "processing",
                progress: 10,
                errorMessage: undefined,
                statusText: "Segmenting cutout...",
              }
            : it
        )
      );

      try {
        const seg = await segmentImageFileToAlpha({
          file: item.file,
          model: modelChoice,
          guidedRadius,
          featherRadius,
          edgeShift,
          decontaminate,
          onStage: (pct, text) => {
            if (batchCancelledRef.current || unmountedRef.current) return;
            setBatchItems((prev) =>
              prev.map((it) =>
                it.id === item.id ? { ...it, progress: pct, statusText: text } : it
              )
            );
          },
        });
        if (batchCancelledRef.current || unmountedRef.current) {
          if (!unmountedRef.current) {
            setBatchItems((prev) =>
              prev.map((it) =>
                it.id === item.id
                  ? { ...it, status: "cancelled", progress: 0, statusText: "Cancelled" }
                  : it
              )
            );
          }
          return;
        }

        const canvas = renderFramedCutoutCanvas({
          origRgba: seg.origRgba,
          alpha: seg.refinedAlpha,
          width: seg.width,
          height: seg.height,
          decontaminate,
          bgMode: bgMode === "image" ? "transparent" : bgMode,
          bgColor,
          bgBlurPx,
          origImageElement: seg.imgEl,
          frameAspect,
          autoCenterSubject,
          paddingPercent,
          contactShadow,
        });
        if (!canvas) throw new Error("Canvas composition failed");

        const mime = exportFormat === "webp" ? "image/webp" : "image/png";
        const canvasWidth = canvas.width;
        const canvasHeight = canvas.height;
        let outBlob: Blob;
        try {
          outBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("Cutout export failed"))),
              mime,
              0.95
            );
          });
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }

        const outUrl = createUrl(outBlob);
        const outFilename = replaceExtension(item.file.name, exportFormat, "_cutout");

        setBatchItems((prev) =>
          prev.map((it) => {
            if (it.id !== item.id) return it;
            if (it.outputUrl) revokeUrl(it.outputUrl);
            return {
              ...it,
              status: "completed",
              progress: 100,
              outputBlob: outBlob,
              outputUrl: outUrl,
              outputSize: outBlob.size,
              outputFilename: outFilename,
              statusText: `${canvasWidth}×${canvasHeight}px${frameAspect !== "original" ? ` • ${frameAspect}` : ""}`,
            };
          })
        );
      } catch (err) {
        const raw = err instanceof Error ? err.message : "Cutout failed";
        const msg = /failed to fetch|network|offline|resource|onnx|wasm/i.test(raw)
          ? `AI weights download failed (${raw}). Check internet connectivity or retry with ISNet INT8.`
          : raw;
        setBatchItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, status: "error", progress: 0, errorMessage: msg }
              : it
          )
        );
      }
    },
    [
      autoCenterSubject,
      bgBlurPx,
      bgColor,
      bgMode,
      contactShadow,
      createUrl,
      decontaminate,
      edgeShift,
      exportFormat,
      featherRadius,
      frameAspect,
      guidedRadius,
      modelChoice,
      paddingPercent,
      revokeUrl,
    ]
  );

  const handleRunBatch = async () => {
    const pending = batchItems.filter((it) => it.status !== "processing");
    if (pending.length === 0) return;
    batchCancelledRef.current = false;
    setIsBatchRunning(true);
    for (const item of pending) {
      if (batchCancelledRef.current) break;
      await processBatchItem(item);
    }
    setIsBatchRunning(false);
  };

  const handleDownloadBatchZip = async () => {
    const completed = batchItems.filter((i) => i.status === "completed" && i.outputBlob);
    if (completed.length === 0) return;
    setIsZipping(true);
    try {
      const zip = await createBatchZip(
        completed.map((it) => ({
          filename:
            it.outputFilename ||
            replaceExtension(it.file.name, exportFormat, "_cutout"),
          data: it.outputBlob!,
        }))
      );
      triggerDownload(zip, `zero-frames-cutouts-${exportFormat}.zip`);
    } finally {
      setIsZipping(false);
    }
  };

  const handleFileAccepted = (files: File[]) => {
    if (files.length === 0) return;
    if (files.length > 1 || workflowMode === "batch") {
      setWorkflowMode("batch");
      enqueueBatchFiles(files);
      return;
    }
    const file = files[0];
    if (sourceUrl) revokeUrl(sourceUrl);
    const url = createUrl(file);
    setSourceFile(file);
    setSourceUrl(url);
    setHasMask(false);
    setLastExportSize(null);
    runAiSegmentation(file, modelChoice);
  };

  const handleLoadSampleSubject = async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const grad = ctx.createLinearGradient(0, 0, 640, 480);
    grad.addColorStop(0, "#102a36");
    grad.addColorStop(1, "#060b10");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 640, 480);

    // Crisp foreground camera object on studio backdrop for testing segmentation + brush
    ctx.fillStyle = "#18181b";
    ctx.beginPath();
    ctx.roundRect(185, 115, 270, 230, 38);
    ctx.fill();
    ctx.strokeStyle = "#e4e4e7";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = "#080d0f";
    ctx.beginPath();
    ctx.arc(320, 230, 74, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 7;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(302, 212, 14, 0, Math.PI * 2);
    ctx.fill();

    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), "image/png")
    );
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) return;
    handleFileAccepted([
      new File([blob], "sample-camera-product.png", { type: "image/png" }),
    ]);
  };

  useEffect(() => {
    const dirty = Boolean(sourceFile || batchItems.length > 0);
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "bg-remover", dirty } })
    );
  }, [batchItems.length, sourceFile]);

  useEffect(() => {
    return () => {
      origRgbaRef.current = null;
      rawAiAlphaRef.current = null;
      workingAlphaRef.current = null;
      origImageElementRef.current = null;
      customBgImageRef.current = null;
      undoStackRef.current = [];
      redoStackRef.current = [];
    };
  }, []);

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
      {/* Workflow Mode Switcher: Interactive Touch-Up vs Batch Product Queue (#7) */}
      <div className="bg-[#060606] border border-white/10 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-black p-1 rounded-xl border border-white/15">
          <button
            type="button"
            onClick={() => setWorkflowMode("interactive")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
              workflowMode === "interactive"
                ? "bg-cyan-400 text-black"
                : "text-white/65 hover:text-white"
            }`}
          >
            <Brush className="w-3.5 h-3.5" />
            Interactive Brush Canvas
          </button>
          <button
            type="button"
            onClick={() => setWorkflowMode("batch")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
              workflowMode === "batch"
                ? "bg-cyan-400 text-black"
                : "text-white/65 hover:text-white"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Batch AI + E-Commerce Queue
          </button>
        </div>

        <button
          type="button"
          onClick={applyEcommerceWhitePreset}
          className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-cyan-400/40 bg-cyan-400/10 text-cyan-300 hover:bg-cyan-400/20 transition-colors inline-flex items-center gap-1.5"
        >
          <Box className="w-3.5 h-3.5" />
          1-Click E-Commerce White (1:1 + Shadow)
        </button>
      </div>

      {workflowMode === "batch" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
              <Box className="w-4 h-4 text-cyan-400" />
              E-Commerce Batch Settings
            </h3>

            <div className="space-y-2">
              <label className="text-xs font-medium text-white/65">
                AI Precision
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "isnet", label: "FP32 (~168 MB)" },
                    { id: "isnet_fp16", label: "FP16 (~84 MB)" },
                    { id: "isnet_quint8", label: "INT8 (~42 MB)" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModelChoice(m.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-mono border ${
                      modelChoice === m.id
                        ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                        : "bg-black border-white/15 text-white/70 hover:text-white"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-white/60 leading-snug">
                First run downloads the selected ONNX model weights once and caches them locally.
              </p>
            </div>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <label className="text-xs font-medium text-white/65">
                E-Commerce Framing Aspect
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {(["original", "1:1", "4:5", "16:9"] as EcomFrameAspect[]).map(
                  (asp) => (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => setFrameAspect(asp)}
                      className={`py-1.5 rounded-lg text-xs font-mono border ${
                        frameAspect === asp
                          ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                          : "bg-black border-white/15 text-white/65 hover:text-white"
                      }`}
                    >
                      {asp === "original" ? "Orig" : asp}
                    </button>
                  )
                )}
              </div>

              <label className="flex items-center justify-between text-xs text-white/80 pt-1 cursor-pointer">
                <span>Auto-Center Subject Bounding Box</span>
                <input
                  type="checkbox"
                  checked={autoCenterSubject}
                  onChange={(e) => setAutoCenterSubject(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer">
                <span>Soft Product Contact Shadow</span>
                <input
                  type="checkbox"
                  checked={contactShadow}
                  onChange={(e) => setContactShadow(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400"
                />
              </label>

              <div className="space-y-1 pt-1">
                <div className="flex justify-between text-xs">
                  <span className="text-white/65">Canvas Padding</span>
                  <span className="font-mono text-cyan-300">{paddingPercent}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  value={paddingPercent}
                  onChange={(e) => setPaddingPercent(Number(e.target.value))}
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <label className="text-xs font-medium text-white/65">
                Backdrop Fill
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "transparent", label: "Transparent" },
                    { id: "color", label: "Solid Color" },
                    { id: "blur", label: "Bokeh Blur" },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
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
                    {BACKDROP_SWATCHES.map((sw) => (
                      <button
                        key={sw}
                        type="button"
                        onClick={() => setBgColor(sw)}
                        className={`w-5 h-5 rounded-full border-2 ${
                          bgColor === sw ? "border-cyan-400" : "border-white/25"
                        }`}
                        style={{ backgroundColor: sw }}
                      />
                    ))}
                  </div>
                  <input
                    type="color"
                    value={bgColor}
                    onChange={(e) => setBgColor(e.target.value)}
                    className="w-7 h-7 rounded bg-transparent cursor-pointer"
                  />
                </div>
              )}
            </div>

            {isBatchRunning ? (
              <button
                type="button"
                onClick={handleCancelBatch}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-white/5 border border-cyan-400/50 text-cyan-300 hover:bg-white/10 flex items-center justify-center gap-2"
              >
                <XCircle className="w-4 h-4" />
                <span>Cancel Batch Cutouts</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunBatch}
                disabled={batchItems.length === 0}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Run Batch Cutout ({batchItems.length})</span>
              </button>
            )}
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={enqueueBatchFiles}
              multiple
              compact={batchItems.length > 0}
              maxSizeBytes={35 * 1024 * 1024}
              limitNote="Up to 35 MB per image · Runs 100% locally in WebGPU / WASM memory"
              accent="cyan"
              accept={{
                "image/png": [".png"],
                "image/jpeg": [".jpg", ".jpeg"],
                "image/webp": [".webp"],
                "image/avif": [".avif"],
                "image/bmp": [".bmp"],
              }}
              title={
                batchItems.length > 0
                  ? "Drop more product photos to queue"
                  : "Drop up to 50 product or portrait images"
              }
              subtitle="Runs ISNet AI segmentation + optional 1:1 / 4:5 E-Commerce framing, auto-centering, and contact shadow across your whole batch"
              formatBadges={["PNG", "JPG", "WEBP", "AVIF", "BMP"]}
            />

            {batchItems.length > 0 && (
              <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-white font-medium">
                  Completed{" "}
                  {batchItems.filter((i) => i.status === "completed").length}/
                  {batchItems.length} cutouts
                </span>
                <div className="flex items-center gap-2">
                  {batchItems.filter((i) => i.status === "completed").length > 1 && (
                    <button
                      type="button"
                      onClick={handleDownloadBatchZip}
                      disabled={isZipping}
                      className="px-3.5 py-1.5 rounded-lg font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                    >
                      {isZipping ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Archive className="w-3.5 h-3.5" />
                      )}
                      Download ZIP
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      batchCancelledRef.current = true;
                      batchItems.forEach((it) => {
                        revokeUrl(it.inputUrl);
                        revokeUrl(it.outputUrl);
                      });
                      setBatchItems([]);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/15 text-white/75 hover:text-white inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {batchItems.map((item) => (
                <QueueItemCard
                  key={item.id}
                  item={item}
                  kind="image"
                  onRemove={(id) => {
                    setBatchItems((prev) => {
                      const t = prev.find((x) => x.id === id);
                      if (t) {
                        revokeUrl(t.inputUrl);
                        revokeUrl(t.outputUrl);
                      }
                      return prev.filter((x) => x.id !== id);
                    });
                  }}
                  onRetry={(id) => {
                    const found = batchItems.find((x) => x.id === id);
                    if (found) processBatchItem(found);
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      ) : !sourceFile ? (
        <div className="space-y-4">
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-cyan-400" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  AI Segmentation Model Precision
                </h2>
                <p className="text-xs text-white/55">
                  ISNet ONNX neural segmentation paired with O(N) Guided Hair/Fur Alpha Matting
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 rounded-xl bg-black border border-white/15 p-1.5 text-xs font-mono w-full sm:w-auto">
              {(["isnet", "isnet_fp16", "isnet_quint8"] as const).map((id) => {
                const meta = MODEL_METADATA[id];
                const active = modelChoice === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setModelChoice(id)}
                    className={`px-3 py-1.5 rounded-lg transition-colors flex flex-col items-center justify-center leading-tight ${
                      active
                        ? "bg-cyan-400 text-black font-semibold"
                        : "text-white/75 hover:text-white"
                    }`}
                  >
                    <span>{meta.shortLabel}</span>
                    <span
                      className={`text-[10px] ${
                        active ? "text-black/80" : "text-cyan-300"
                      }`}
                    >
                      {meta.sizeHint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#081216] border border-cyan-400/35 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-white/80">
            <span>
              <strong className="text-cyan-300 font-mono">First-Run Model Notice:</strong>{" "}
              Runs strictly in browser memory. Choosing {MODEL_METADATA[modelChoice].shortLabel} downloads{" "}
              <strong className="text-white">{MODEL_METADATA[modelChoice].sizeHint.split(" ·")[0]}</strong> once into local browser cache.
            </span>
            <button
              type="button"
              onClick={() => void handleLoadSampleSubject()}
              className="px-3 py-1 rounded-lg bg-cyan-400 text-black font-semibold hover:bg-cyan-300 shrink-0"
            >
              Try Live Sample Cutout
            </button>
          </div>

          <DropzoneCard
            onFilesAccepted={handleFileAccepted}
            multiple
            maxSizeBytes={35 * 1024 * 1024}
            limitNote="Up to 35 MB per image · Zero server upload (WebGPU / WASM ONNX)"
            accent="cyan"
            accept={{
              "image/png": [".png"],
              "image/jpeg": [".jpg", ".jpeg"],
              "image/webp": [".webp"],
              "image/avif": [".avif"],
              "image/bmp": [".bmp"],
            }}
            title="Drop a photo or multiple product shots"
            subtitle="Single drop launches Interactive Touch-Up Canvas; dropping multiple images auto-switches to Batch AI Queue"
            formatBadges={["PNG", "JPG", "WEBP", "AVIF", "BMP"]}
          />

          {/* Interactive Built-In Before/After Proof Showcase */}
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-mono uppercase tracking-wider text-cyan-300">
                  Interactive Cutout Preview Proof
                </h3>
                <p className="text-xs text-white/65">
                  Drag the handle to inspect alpha segmentation &amp; checkerboard transparency before downloading the model
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleLoadSampleSubject()}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300"
              >
                Open Sample in Editor →
              </button>
            </div>
            <BeforeAfterSlider
              beforeUrl={DEMO_BEFORE_SVG_URL}
              afterUrl={DEMO_AFTER_SVG_URL}
              beforeLabel="Original Scene"
              afterLabel="Transparent Cutout"
              aspectClassName="max-h-64"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Refine, Brush & Background Sidebar */}
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
            {/* 1. Touch-Up Brush Controls */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Brush className="w-3.5 h-3.5 text-cyan-400" />
                  Manual Edge Touch-Up Brush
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
                    {BACKDROP_SWATCHES.map((sw) => (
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

              {/* E-Commerce Framing Presets inside Interactive Mode (#7) */}
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/65">E-Commerce Framing</span>
                  <div className="flex gap-1">
                    {(["original", "1:1", "4:5", "16:9"] as EcomFrameAspect[]).map(
                      (asp) => (
                        <button
                          key={asp}
                          type="button"
                          onClick={() => setFrameAspect(asp)}
                          className={`px-2 py-0.5 rounded text-[11px] font-mono border ${
                            frameAspect === asp
                              ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                              : "bg-black border-white/15 text-white/60 hover:text-white"
                          }`}
                        >
                          {asp === "original" ? "Orig" : asp}
                        </button>
                      )
                    )}
                  </div>
                </div>
                <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer">
                  <span>Auto-Center & Contact Shadow</span>
                  <input
                    type="checkbox"
                    checked={autoCenterSubject && contactShadow}
                    onChange={(e) => {
                      setAutoCenterSubject(e.target.checked);
                      setContactShadow(e.target.checked);
                      if (e.target.checked && paddingPercent === 0) {
                        setPaddingPercent(8);
                      }
                    }}
                    className="w-4 h-4 accent-cyan-400 rounded"
                  />
                </label>
              </div>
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
                <p className="text-center text-xs font-mono text-cyan-300">
                  Exported {imgWidth} × {imgHeight}px •{" "}
                  {formatBytes(lastExportSize)}
                </p>
              )}
            </div>
          </div>

          {/* Right Interactive Canvas & Before/After Split Comparison */}
          <div className="lg:col-span-8 space-y-4">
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
              <div className="bg-[#081216] border border-cyan-400/45 rounded-xl p-4 text-xs text-white flex items-center justify-between gap-3">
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
                <button
                  type="button"
                  onClick={handleCancelSegmentation}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/5 border border-white/20 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1.5"
                >
                  <XCircle className="w-4 h-4" />
                  Cancel AI Cutout
                </button>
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
