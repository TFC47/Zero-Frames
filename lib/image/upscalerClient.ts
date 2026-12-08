/**
 * Client-side Local Image Upscaler (2x / 4x Super-Resolution).
 * Uses progressive Lanczos/bicubic canvas resampling paired with edge-preserving
 * unsharp masking and mild bilateral-inspired spatial denoising in pure Uint8ClampedArray math.
 */

import {
  decodeImageFileClient,
  type ClientTargetImageFormat,
} from "./convertImageClient";

export type UpscaleFactor = 2 | 4;

export interface UpscaleOptions {
  factor: UpscaleFactor;
  sharpenAmount?: number; // 0..1 (default 0.48)
  denoiseStrength?: number; // 0..1 (default 0.25)
  targetFormat?: ClientTargetImageFormat;
  quality?: number; // 0.1..1
}

export interface UpscaleResult {
  blob: Blob;
  previewBlob: Blob;
  originalWidth: number;
  originalHeight: number;
  width: number;
  height: number;
  extension: string;
}

const MIME_BY_FORMAT: Record<string, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  jpg: { mime: "image/jpeg", ext: "jpg" },
  webp: { mime: "image/webp", ext: "webp" },
};

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Pure pixel-buffer edge-preserving denoise + unsharp mask filter.
 * Exported directly for deterministic unit testing.
 */
export function applyEdgePreservingSharpen(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { sharpenAmount?: number; denoiseStrength?: number }
): Uint8ClampedArray {
  const sharpen = Math.max(0, Math.min(1, options?.sharpenAmount ?? 0.48));
  const denoise = Math.max(0, Math.min(1, options?.denoiseStrength ?? 0.25));
  const out = new Uint8ClampedArray(rgba.length);

  if (width < 3 || height < 3) {
    out.set(rgba);
    return out;
  }

  // Pass 1: fast edge-preserving 3x3 smoothing (only blends neighbors within range threshold)
  const smooth = new Uint8ClampedArray(rgba.length);
  const thresholdSq = (18 + denoise * 42) ** 2;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const cr = rgba[idx];
      const cg = rgba[idx + 1];
      const cb = rgba[idx + 2];
      const ca = rgba[idx + 3];

      if (denoise <= 0.01) {
        smooth[idx] = cr;
        smooth[idx + 1] = cg;
        smooth[idx + 2] = cb;
        smooth[idx + 3] = ca;
        continue;
      }

      let sr = cr;
      let sg = cg;
      let sb = cb;
      let wSum = 1;

      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(height - 1, y + 1);
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);

      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (nx === x && ny === y) continue;
          const nIdx = (ny * width + nx) * 4;
          const dr = rgba[nIdx] - cr;
          const dg = rgba[nIdx + 1] - cg;
          const db = rgba[nIdx + 2] - cb;
          const distSq = dr * dr + dg * dg + db * db;
          if (distSq <= thresholdSq) {
            const w = denoise * 0.5;
            sr += rgba[nIdx] * w;
            sg += rgba[nIdx + 1] * w;
            sb += rgba[nIdx + 2] * w;
            wSum += w;
          }
        }
      }

      smooth[idx] = Math.round(sr / wSum);
      smooth[idx + 1] = Math.round(sg / wSum);
      smooth[idx + 2] = Math.round(sb / wSum);
      smooth[idx + 3] = ca;
    }
  }

  // Pass 2: 3x3 Gaussian blur reference + halo-clamped unsharp boost
  const gain = sharpen * 1.35;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      out[idx + 3] = smooth[idx + 3];

      if (gain <= 0.01 || x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        out[idx] = smooth[idx];
        out[idx + 1] = smooth[idx + 1];
        out[idx + 2] = smooth[idx + 2];
        continue;
      }

      for (let c = 0; c < 3; c++) {
        const top = smooth[((y - 1) * width + x) * 4 + c];
        const bottom = smooth[((y + 1) * width + x) * 4 + c];
        const left = smooth[(y * width + (x - 1)) * 4 + c];
        const right = smooth[(y * width + (x + 1)) * 4 + c];
        const center = smooth[idx + c];
        const blur = (center * 4 + top + bottom + left + right) / 8;
        const detail = center - blur;
        // Soft-clamp extreme ringing halos
        const dampedDetail =
          Math.abs(detail) > 28 ? Math.sign(detail) * 28 : detail;
        out[idx + c] = clampByte(center + dampedDetail * gain);
      }
    }
  }

  return out;
}

function stepResampleCanvas(
  source: HTMLCanvasElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  let current = source;
  // Multi-stage 2x steps prevent mushy interpolation artifacts on 4x upscales
  while (current.width < targetW || current.height < targetH) {
    const nextW = Math.min(targetW, current.width * 2);
    const nextH = Math.min(targetH, current.height * 2);
    const canvas = document.createElement("canvas");
    canvas.width = nextW;
    canvas.height = nextH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable during upscaling.");
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(current, 0, 0, nextW, nextH);
    current = canvas;
  }
  return current;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to encode upscaled ${mime}`));
          return;
        }
        resolve(blob);
      },
      mime,
      mime === "image/png" ? undefined : quality
    );
  });
}

/**
 * Upscales a user image file locally by 2x or 4x with edge-preserving sharpen + denoise.
 */
export async function upscaleImageFileClient(
  file: File,
  options: UpscaleOptions
): Promise<UpscaleResult> {
  const decoded = await decodeImageFileClient(file);
  const maxDim = 8192;
  const rawW = decoded.width * options.factor;
  const rawH = decoded.height * options.factor;
  const scaleClamp =
    Math.max(rawW, rawH) > maxDim ? maxDim / Math.max(rawW, rawH) : 1;

  const targetW = Math.max(1, Math.round(rawW * scaleClamp));
  const targetH = Math.max(1, Math.round(rawH * scaleClamp));

  const upscaledCanvas = stepResampleCanvas(decoded.canvas, targetW, targetH);
  const ctx = upscaledCanvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable after upscaling.");
  }

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const refined = applyEdgePreservingSharpen(imgData.data, targetW, targetH, {
    sharpenAmount: options.sharpenAmount,
    denoiseStrength: options.denoiseStrength,
  });
  const outImgData = new ImageData(
    new Uint8ClampedArray(refined),
    targetW,
    targetH
  );
  ctx.putImageData(outImgData, 0, 0);

  const fmtKey = options.targetFormat ?? "png";
  const fmtInfo = MIME_BY_FORMAT[fmtKey] ?? MIME_BY_FORMAT.png;
  const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.94));
  const blob = await canvasToBlob(upscaledCanvas, fmtInfo.mime, quality);

  return {
    blob,
    previewBlob: blob,
    originalWidth: decoded.width,
    originalHeight: decoded.height,
    width: targetW,
    height: targetH,
    extension: fmtInfo.ext,
  };
}
