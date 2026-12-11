"use client";

import {
  decodeBmpToRgba,
  decodeIcoLargestFrame,
  decodeTiffToRgba,
  encodePngFramesToIco,
  encodeRgbaToBmp,
  encodeRgbaToTiff,
  isBmpBuffer,
  isHeicBuffer,
  isIcoBuffer,
  isTiffBuffer,
} from "@/lib/image/bmpIcoCodec";
import { isStaticOnlyMode } from "@/lib/runtime/staticMode";
import { canUseServerUpload, formatVercelLimitError } from "@/lib/runtime/uploadBudget";
import { getFileExtension } from "@/lib/utils/formatters";

export type ClientTargetImageFormat =
  | "jpeg"
  | "jpg"
  | "png"
  | "webp"
  | "avif"
  | "bmp"
  | "tiff"
  | "ico";

export type ClientResizeMode = "none" | "pixels" | "percent";

export interface ClientImageConvertOptions {
  targetFormat: ClientTargetImageFormat;
  quality?: number;
  resizeMode?: ClientResizeMode;
  width?: number;
  height?: number;
  scalePercent?: number;
  lockAspectRatio?: boolean;
  /** When true, strictly prevents server fallback relays (e.g. AVIF/TIFF). */
  forceLocalOnly?: boolean;
}

export function resolveEncodedImageExtension(
  requestedExt: string,
  actualMimeType: string | undefined
): { extension: string; mimeFallback: boolean } {
  const mime = (actualMimeType || "").toLowerCase();
  if (!mime) return { extension: requestedExt, mimeFallback: false };
  if (mime.includes("png") && requestedExt !== "png") {
    return { extension: "png", mimeFallback: true };
  }
  if ((mime.includes("jpeg") || mime.includes("jpg")) && requestedExt !== "jpg" && requestedExt !== "jpeg") {
    return { extension: "jpg", mimeFallback: true };
  }
  if (mime.includes("webp") && requestedExt !== "webp") {
    return { extension: "webp", mimeFallback: true };
  }
  return { extension: requestedExt, mimeFallback: false };
}

export interface ClientImageConvertResult {
  blob: Blob;
  previewBlob: Blob;
  width: number;
  height: number;
  extension: string;
}

const MAX_CLIENT_CANVAS_PIXELS = 14_000_000;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

async function decodeBlobToCanvas(blob: Blob, label = "image"): Promise<HTMLCanvasElement> {
  if (blob.size <= 0) {
    throw new Error(`${label} is empty (0 bytes) and cannot be decoded.`);
  }
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        return drawSourceToClampedCanvas(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement decoder
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            `Could not decode ${label} — verify it is a valid image (not corrupted or renamed).`
          )
        );
      el.src = url;
    });
    return drawSourceToClampedCanvas(
      img,
      img.naturalWidth || 1,
      img.naturalHeight || 1
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawSourceToClampedCanvas(
  source: CanvasImageSource,
  rawW: number,
  rawH: number
): HTMLCanvasElement {
  const safeW = Math.max(1, rawW);
  const safeH = Math.max(1, rawH);
  const area = safeW * safeH;
  const scale =
    area > MAX_CLIENT_CANVAS_PIXELS
      ? Math.sqrt(MAX_CLIENT_CANVAS_PIXELS / area)
      : 1;
  const width = Math.max(1, Math.round(safeW * scale));
  const height = Math.max(1, Math.round(safeH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

function rgbaToCanvas(rgba: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const rawCanvas = document.createElement("canvas");
  rawCanvas.width = width;
  rawCanvas.height = height;
  const rawCtx = rawCanvas.getContext("2d");
  if (!rawCtx) throw new Error("Canvas 2D context unavailable");
  const copy = new Uint8ClampedArray(rgba);
  rawCtx.putImageData(new ImageData(copy, width, height), 0, 0);
  if (width * height <= MAX_CLIENT_CANVAS_PIXELS) {
    return rawCanvas;
  }
  try {
    return drawSourceToClampedCanvas(rawCanvas, width, height);
  } finally {
    rawCanvas.width = 0;
    rawCanvas.height = 0;
  }
}

/**
 * Decodes standard images plus HEIC/HEIF, BMP, and ICO directly inside the browser
 * so mobile camera uploads (>4.5 MB) and offline sessions always work cleanly.
 */
export async function decodeImageFileClient(file: File): Promise<{
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  previewBlob: Blob;
}> {
  if (file.size <= 0) {
    throw new Error(`${file.name} is empty (0 bytes). Select a valid image file.`);
  }
  const headerSlice = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const ext = getFileExtension(file.name);
  let canvas: HTMLCanvasElement;

  if (isBmpBuffer(headerSlice) || ext === "bmp") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const decoded = decodeBmpToRgba(bytes);
    canvas = rgbaToCanvas(decoded.data, decoded.width, decoded.height);
  } else if (isIcoBuffer(headerSlice) || ext === "ico") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const frame = decodeIcoLargestFrame(bytes);
    if (frame.kind === "png") {
      canvas = await decodeBlobToCanvas(
        new Blob([new Uint8Array(frame.pngData)], { type: "image/png" }),
        file.name
      );
    } else {
      canvas = rgbaToCanvas(frame.image.data, frame.image.width, frame.image.height);
    }
  } else if (isTiffBuffer(headerSlice) || ext === "tif" || ext === "tiff") {
    try {
      canvas = await decodeBlobToCanvas(file, file.name);
    } catch {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const decoded = await decodeTiffToRgba(bytes);
      canvas = rgbaToCanvas(decoded.rgba, decoded.width, decoded.height);
    }
  } else if (isHeicBuffer(headerSlice, file.name)) {
    try {
      // Safari/iOS decodes HEIC natively; Chrome/Android uses heic2any fallback
      canvas = await decodeBlobToCanvas(file, file.name);
    } catch {
      const mod = await import("heic2any");
      const heic2any = mod.default;
      const converted = await heic2any({
        blob: file,
        toType: "image/png",
      });
      const pngBlob = Array.isArray(converted) ? converted[0] : converted;
      canvas = await decodeBlobToCanvas(pngBlob, file.name);
    }
  } else {
    canvas = await decodeBlobToCanvas(file, file.name);
  }

  const previewBlob =
    (await canvasToBlob(canvas, "image/webp", 0.85)) ||
    (await canvasToBlob(canvas, "image/png"));
  if (!previewBlob) {
    throw new Error("Could not build browser preview");
  }

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
    previewBlob,
  };
}

function computeTargetDimensions(
  origW: number,
  origH: number,
  options: ClientImageConvertOptions
): { targetW: number; targetH: number } {
  const mode = options.resizeMode ?? "none";
  const lockAspect = options.lockAspectRatio ?? true;

  if (mode === "percent") {
    const pct = Math.max(1, Math.min(500, options.scalePercent ?? 100));
    if (pct !== 100) {
      return {
        targetW: Math.max(1, Math.round((origW * pct) / 100)),
        targetH: Math.max(1, Math.round((origH * pct) / 100)),
      };
    }
    return { targetW: origW, targetH: origH };
  }

  if (mode === "pixels") {
    const reqW = options.width && options.width > 0 ? Math.round(options.width) : undefined;
    const reqH = options.height && options.height > 0 ? Math.round(options.height) : undefined;
    if (reqW || reqH) {
      if (lockAspect) {
        const scaleW = reqW ? reqW / origW : Number.POSITIVE_INFINITY;
        const scaleH = reqH ? reqH / origH : Number.POSITIVE_INFINITY;
        const factor = Math.min(scaleW, scaleH);
        const safeFactor = Number.isFinite(factor) ? factor : 1;
        return {
          targetW: Math.max(1, Math.round(origW * safeFactor)),
          targetH: Math.max(1, Math.round(origH * safeFactor)),
        };
      }
      return {
        targetW: Math.max(1, reqW ?? origW),
        targetH: Math.max(1, reqH ?? origH),
      };
    }
  }

  return { targetW: origW, targetH: origH };
}

/**
 * Full browser-side image conversion pipeline supporting JPEG, PNG, WEBP, AVIF
 * (via native encoder or downscaled server relay), BMP, TIFF, and ICO.
 */
export async function convertImageFileClient(
  file: File,
  options: ClientImageConvertOptions
): Promise<ClientImageConvertResult> {
  const parsedQuality = Number.isFinite(options.quality) ? Number(options.quality) : 85;
  const quality = Math.max(1, Math.min(100, Math.round(parsedQuality)));
  const fmt = options.targetFormat.toLowerCase() as ClientTargetImageFormat;
  const decoded = await decodeImageFileClient(file);

  const dims = computeTargetDimensions(decoded.width, decoded.height, options);
  const clampedArea = dims.targetW * dims.targetH;
  const areaScale =
    clampedArea > MAX_CLIENT_CANVAS_PIXELS
      ? Math.sqrt(MAX_CLIENT_CANVAS_PIXELS / clampedArea)
      : 1;
  const finalW = Math.max(1, Math.round(dims.targetW * areaScale));
  const finalH = Math.max(1, Math.round(dims.targetH * areaScale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = finalW;
  outCanvas.height = finalH;

  try {
    const ctx = outCanvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    if (fmt === "jpeg" || fmt === "jpg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, finalW, finalH);
    }
    ctx.drawImage(decoded.canvas, 0, 0, finalW, finalH);

    if (fmt === "jpeg" || fmt === "jpg") {
      const blob = await canvasToBlob(outCanvas, "image/jpeg", quality / 100);
      if (!blob) throw new Error("JPEG encoding failed");
      return {
        blob,
        previewBlob: blob,
        width: finalW,
        height: finalH,
        extension: resolveEncodedImageExtension("jpg", blob.type).extension,
      };
    }

    if (fmt === "png") {
      const blob = await canvasToBlob(outCanvas, "image/png");
      if (!blob) throw new Error("PNG encoding failed");
      return {
        blob,
        previewBlob: blob,
        width: finalW,
        height: finalH,
        extension: "png",
      };
    }

    if (fmt === "webp") {
      const blob = await canvasToBlob(outCanvas, "image/webp", quality / 100);
      if (!blob) throw new Error("WEBP encoding failed");
      const resolved = resolveEncodedImageExtension("webp", blob.type);
      return {
        blob,
        previewBlob: blob,
        width: finalW,
        height: finalH,
        extension: resolved.extension,
      };
    }

    if (fmt === "bmp") {
      const imgData = ctx.getImageData(0, 0, finalW, finalH);
      const bmpBytes = encodeRgbaToBmp(new Uint8Array(imgData.data), finalW, finalH);
      const blob = new Blob([new Uint8Array(bmpBytes)], { type: "image/bmp" });
      const previewBlob = (await canvasToBlob(outCanvas, "image/png")) || blob;
      return {
        blob,
        previewBlob,
        width: finalW,
        height: finalH,
        extension: "bmp",
      };
    }

    if (fmt === "ico") {
      const iconSize = Math.max(16, Math.min(256, Math.max(finalW, finalH)));
      const iconCanvas = document.createElement("canvas");
      iconCanvas.width = iconSize;
      iconCanvas.height = iconSize;
      try {
        const iconCtx = iconCanvas.getContext("2d");
        if (!iconCtx) throw new Error("Canvas 2D context unavailable");
        const scale = Math.min(iconSize / finalW, iconSize / finalH);
        const dw = Math.max(1, Math.round(finalW * scale));
        const dh = Math.max(1, Math.round(finalH * scale));
        const dx = Math.round((iconSize - dw) / 2);
        const dy = Math.round((iconSize - dh) / 2);
        iconCtx.drawImage(outCanvas, dx, dy, dw, dh);

        const pngBlob = await canvasToBlob(iconCanvas, "image/png");
        if (!pngBlob) throw new Error("ICO PNG encoding failed");
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const icoBytes = encodePngFramesToIco([
          { pngData: pngBytes, width: iconSize, height: iconSize },
        ]);
        return {
          blob: new Blob([new Uint8Array(icoBytes)], { type: "image/x-icon" }),
          previewBlob: pngBlob,
          width: iconSize,
          height: iconSize,
          extension: "ico",
        };
      } finally {
        iconCanvas.width = 0;
        iconCanvas.height = 0;
      }
    }

    if (fmt === "avif") {
      const nativeAvif = await canvasToBlob(outCanvas, "image/avif", quality / 100);
      if (nativeAvif && nativeAvif.type === "image/avif") {
        const previewBlob = (await canvasToBlob(outCanvas, "image/webp", 0.85)) || nativeAvif;
        return {
          blob: nativeAvif,
          previewBlob,
          width: finalW,
          height: finalH,
          extension: "avif",
        };
      }

      // Compact relay to server AVIF encoder (< 4.0 MB) when browser lacks native AVIF encoding
      const relayBlob =
        (await canvasToBlob(outCanvas, "image/webp", 0.92)) ||
        (await canvasToBlob(outCanvas, "image/png"));
      if (
        !options.forceLocalOnly &&
        !isStaticOnlyMode() &&
        relayBlob &&
        canUseServerUpload(relayBlob.size, options.forceLocalOnly)
      ) {
        const fd = new FormData();
        fd.append("file", new File([relayBlob], "relay.webp", { type: relayBlob.type }));
        fd.append("targetFormat", "avif");
        fd.append("quality", String(quality));
        fd.append("resizeMode", "none");
        const res = await fetch("/api/image/convert", { method: "POST", body: fd });
        if (res.ok) {
          const avifBlob = await res.blob();
          const previewBlob = (await canvasToBlob(outCanvas, "image/webp", 0.85)) || relayBlob;
          return {
            blob: avifBlob,
            previewBlob,
            width: finalW,
            height: finalH,
            extension: "avif",
          };
        }
      }
      if (
        !options.forceLocalOnly &&
        !isStaticOnlyMode() &&
        relayBlob &&
        !canUseServerUpload(relayBlob.size, false)
      ) {
        throw new Error(
          `Native browser AVIF encoding is unsupported here and ${formatVercelLimitError(relayBlob.size)}`
        );
      }
      throw new Error(
        options.forceLocalOnly
          ? "AVIF export blocked: this browser lacks native Canvas AVIF encoding while Force 100% Local Browser Mode is active. Disable Force Local Mode (≤ 4.0 MB server limit) or choose WEBP, PNG, or JPEG."
          : isStaticOnlyMode()
            ? "AVIF encoding requires Chrome/Edge/Firefox with native Canvas AVIF export in static-only builds."
            : "AVIF encoding is unavailable on this browser without server connectivity."
      );
    }

    // TIFF: compact relay for server compression if allowed & <= 4.0 MB, otherwise Baseline RGBA TIFF locally
    const relayTiff = await canvasToBlob(outCanvas, "image/png");
    if (
      !options.forceLocalOnly &&
      !isStaticOnlyMode() &&
      relayTiff &&
      canUseServerUpload(relayTiff.size, options.forceLocalOnly)
    ) {
      try {
        const fd = new FormData();
        fd.append("file", new File([relayTiff], "relay.png", { type: "image/png" }));
        fd.append("targetFormat", "tiff");
        fd.append("quality", String(quality));
        fd.append("resizeMode", "none");
        const res = await fetch("/api/image/convert", { method: "POST", body: fd });
        if (res.ok) {
          const tiffBlob = await res.blob();
          const previewBlob = (await canvasToBlob(outCanvas, "image/webp", 0.85)) || relayTiff;
          return {
            blob: tiffBlob,
            previewBlob,
            width: finalW,
            height: finalH,
            extension: "tiff",
          };
        }
      } catch {
        // Offline / unreachable server -> fall through to pure-TS Baseline TIFF encoder
      }
    }

    const tiffRgba = ctx.getImageData(0, 0, finalW, finalH);
    const tiffBytes = encodeRgbaToTiff(new Uint8Array(tiffRgba.data), finalW, finalH);
    const tiffBlob = new Blob([new Uint8Array(tiffBytes)], { type: "image/tiff" });
    const previewBlob = relayTiff || (await canvasToBlob(outCanvas, "image/png")) || decoded.previewBlob;
    return {
      blob: tiffBlob,
      previewBlob,
      width: finalW,
      height: finalH,
      extension: "tiff",
    };
  } finally {
    decoded.canvas.width = 0;
    decoded.canvas.height = 0;
    outCanvas.width = 0;
    outCanvas.height = 0;
  }
}
