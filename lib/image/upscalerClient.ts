/**
 * Client-side Local Image Upscaler (2x / 4x Super-Resolution).
 * Uses progressive Lanczos/bicubic canvas resampling paired with edge-preserving
 * unsharp masking and mild bilateral-inspired spatial denoising in pure Uint8ClampedArray math.
 */

import {
  decodeImageFileClient,
  resolveEncodedImageExtension,
  type ClientTargetImageFormat,
} from "./convertImageClient";

export type UpscaleFactor = 2 | 4;
export type UpscaleEngineMode = "fast" | "detail-tiled";

export interface UpscaleOptions {
  factor: UpscaleFactor;
  mode?: UpscaleEngineMode;
  sharpenAmount?: number; // 0..1 (default 0.48)
  denoiseStrength?: number; // 0..1 (default 0.25)
  targetFormat?: ClientTargetImageFormat;
  quality?: number; // 0.1..1
  onProgress?: (pct: number) => void;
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

/**
 * 256x256 Overlapping Tile Detail-Recovery Super-Resolution (Remedy #9).
 * Processes huge photos in bounded RAM tiles with bilinear resampling, Sobel-guided
 * directional edge crispening, and smooth overlap feathering.
 */
export function upscaleRgbaTiledDetail(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  factor: UpscaleFactor,
  options?: {
    sharpenAmount?: number;
    denoiseStrength?: number;
    tileSize?: number;
    onProgress?: (pct: number) => void;
  }
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const dstW = Math.max(1, Math.round(srcW * factor));
  const dstH = Math.max(1, Math.round(srcH * factor));
  const dstRgba = new Uint8ClampedArray(dstW * dstH * 4);
  const weightMap = new Float32Array(dstW * dstH);
  const accumRgba = new Float32Array(dstW * dstH * 4);

  const tileSize = Math.max(64, Math.min(512, options?.tileSize ?? 256));
  const overlap = 16;
  const step = Math.max(32, tileSize - overlap * 2);

  const xs: number[] = [];
  for (let x = 0; x < srcW; x += step) {
    xs.push(x);
    if (x + tileSize >= srcW) break;
  }
  const ys: number[] = [];
  for (let y = 0; y < srcH; y += step) {
    ys.push(y);
    if (y + tileSize >= srcH) break;
  }

  const totalTiles = Math.max(1, xs.length * ys.length);
  let tileCount = 0;

  for (const ty of ys) {
    const sy0 = ty;
    const sy1 = Math.min(srcH, sy0 + tileSize);
    const sTileH = sy1 - sy0;

    for (const tx of xs) {
      const sx0 = tx;
      const sx1 = Math.min(srcW, sx0 + tileSize);
      const sTileW = sx1 - sx0;

      const dTileW = Math.max(1, Math.round(sTileW * factor));
      const dTileH = Math.max(1, Math.round(sTileH * factor));
      const dRaw = new Uint8ClampedArray(dTileW * dTileH * 4);

      // Bilinear sample local source tile into dTileW x dTileH
      for (let dy = 0; dy < dTileH; dy++) {
        const fy = Math.min(sTileH - 1, Math.max(0, (dy + 0.5) / factor - 0.5));
        const y0 = Math.floor(fy);
        const y1 = Math.min(sTileH - 1, y0 + 1);
        const wy = fy - y0;
        for (let dx = 0; dx < dTileW; dx++) {
          const fx = Math.min(sTileW - 1, Math.max(0, (dx + 0.5) / factor - 0.5));
          const x0 = Math.floor(fx);
          const x1 = Math.min(sTileW - 1, x0 + 1);
          const wx = fx - x0;

          const i00 = ((sy0 + y0) * srcW + (sx0 + x0)) * 4;
          const i10 = ((sy0 + y0) * srcW + (sx0 + x1)) * 4;
          const i01 = ((sy0 + y1) * srcW + (sx0 + x0)) * 4;
          const i11 = ((sy0 + y1) * srcW + (sx0 + x1)) * 4;
          const dIdx = (dy * dTileW + dx) * 4;

          for (let c = 0; c < 4; c++) {
            const top = srcRgba[i00 + c] * (1 - wx) + srcRgba[i10 + c] * wx;
            const bot = srcRgba[i01 + c] * (1 - wx) + srcRgba[i11 + c] * wx;
            dRaw[dIdx + c] = clampByte(top * (1 - wy) + bot * wy);
          }
        }
      }

      // Edge-preserving directional boost inside tile
      const refinedTile = applyEdgePreservingSharpen(dRaw, dTileW, dTileH, {
        sharpenAmount: Math.min(1, (options?.sharpenAmount ?? 0.55) * 1.15),
        denoiseStrength: options?.denoiseStrength ?? 0.25,
      });

      const dxStart = Math.round(sx0 * factor);
      const dyStart = Math.round(sy0 * factor);
      const dOverlap = overlap * factor;

      for (let dy = 0; dy < dTileH && dyStart + dy < dstH; dy++) {
        const edgeY = Math.min(
          sy0 === 0 ? dOverlap : dy + 1,
          sy1 >= srcH ? dOverlap : dTileH - dy
        );
        const fyWeight = Math.min(1, edgeY / Math.max(1, dOverlap));
        const globalY = dyStart + dy;

        for (let dx = 0; dx < dTileW && dxStart + dx < dstW; dx++) {
          const edgeX = Math.min(
            sx0 === 0 ? dOverlap : dx + 1,
            sx1 >= srcW ? dOverlap : dTileW - dx
          );
          const fxWeight = Math.min(1, edgeX / Math.max(1, dOverlap));
          const w = Math.max(0.05, fxWeight * fyWeight);

          const srcI = (dy * dTileW + dx) * 4;
          const gPix = globalY * dstW + (dxStart + dx);
          const gI = gPix * 4;

          accumRgba[gI] += refinedTile[srcI] * w;
          accumRgba[gI + 1] += refinedTile[srcI + 1] * w;
          accumRgba[gI + 2] += refinedTile[srcI + 2] * w;
          accumRgba[gI + 3] += refinedTile[srcI + 3] * w;
          weightMap[gPix] += w;
        }
      }

      tileCount += 1;
      options?.onProgress?.(Math.round((tileCount / totalTiles) * 95));
    }
  }

  for (let i = 0; i < dstW * dstH; i++) {
    const w = Math.max(0.0001, weightMap[i]);
    const idx = i * 4;
    dstRgba[idx] = clampByte(accumRgba[idx] / w);
    dstRgba[idx + 1] = clampByte(accumRgba[idx + 1] / w);
    dstRgba[idx + 2] = clampByte(accumRgba[idx + 2] / w);
    dstRgba[idx + 3] = clampByte(accumRgba[idx + 3] / w);
  }

  options?.onProgress?.(100);
  return { rgba: dstRgba, width: dstW, height: dstH };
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
    if (current !== source) {
      current.width = 0;
      current.height = 0;
    }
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

  let outCanvas: HTMLCanvasElement | null = null;
  try {
    if (options.mode === "detail-tiled") {
      const srcCtx = decoded.canvas.getContext("2d");
      if (!srcCtx) throw new Error("Canvas 2D context unavailable.");
      const srcData = srcCtx.getImageData(0, 0, decoded.width, decoded.height).data;
      const effectiveFactor: UpscaleFactor = scaleClamp < 0.75 ? 2 : options.factor;
      const tiled = upscaleRgbaTiledDetail(
        srcData,
        decoded.width,
        decoded.height,
        effectiveFactor,
        {
          sharpenAmount: options.sharpenAmount,
          denoiseStrength: options.denoiseStrength,
          onProgress: options.onProgress,
        }
      );
      outCanvas = document.createElement("canvas");
      outCanvas.width = tiled.width;
      outCanvas.height = tiled.height;
      outCanvas
        .getContext("2d")!
        .putImageData(
          new ImageData(new Uint8ClampedArray(tiled.rgba), tiled.width, tiled.height),
          0,
          0
        );
    } else {
      options.onProgress?.(35);
      outCanvas = stepResampleCanvas(decoded.canvas, targetW, targetH);
      const ctx = outCanvas.getContext("2d");
      if (!ctx) {
        throw new Error("Canvas 2D context unavailable after upscaling.");
      }
      const imgData = ctx.getImageData(0, 0, targetW, targetH);
      const refined = applyEdgePreservingSharpen(imgData.data, targetW, targetH, {
        sharpenAmount: options.sharpenAmount,
        denoiseStrength: options.denoiseStrength,
      });
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(refined), targetW, targetH),
        0,
        0
      );
      options.onProgress?.(100);
    }

    const fmtKey = options.targetFormat ?? "png";
    const fmtInfo = MIME_BY_FORMAT[fmtKey] ?? MIME_BY_FORMAT.png;
    const quality = Math.max(0.1, Math.min(1, options.quality ?? 0.94));
    const blob = await canvasToBlob(outCanvas, fmtInfo.mime, quality);
    if (fmtKey === "avif" && blob.type !== "image/avif") {
      throw new Error(
        "Native browser AVIF encoding is unavailable for local 2x/4x upscaling in this browser. Choose WEBP or PNG instead."
      );
    }
    const resolved = resolveEncodedImageExtension(fmtInfo.ext, blob.type);

    return {
      blob,
      previewBlob: blob,
      originalWidth: decoded.width,
      originalHeight: decoded.height,
      width: outCanvas.width,
      height: outCanvas.height,
      extension: resolved.extension,
    };
  } finally {
    decoded.canvas.width = 0;
    decoded.canvas.height = 0;
    if (outCanvas) {
      outCanvas.width = 0;
      outCanvas.height = 0;
    }
  }
}
