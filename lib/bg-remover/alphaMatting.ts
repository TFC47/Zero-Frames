/**
 * High-Precision Edge-Guided Alpha Matting, Color Decontamination,
 * and Soft-Brush Mask Refinement Engine.
 */

export interface AlphaRefineParams {
  guidedRadius?: number; // 0 = off, 2..12 = guided filter radius
  featherRadius?: number; // 0..10 px
  edgeShift?: number; // -100..+100 (negative = choke/erode, positive = expand)
  decontaminate?: boolean; // remove background color bleed on semi-transparent hair/fur
}

/**
 * O(N) 2D integral-image box mean over a Float32Array plane of size (width x height).
 */
export function boxMeanFloat(
  src: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  if (radius <= 0) return new Float32Array(src);
  const r = Math.min(Math.max(1, Math.round(radius)), Math.min(width, height) - 1);
  if (r <= 0) return new Float32Array(src);

  const tmp = new Float32Array(width * height);
  const dst = new Float32Array(width * height);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    let sum = 0;
    for (let x = -r; x <= r; x++) {
      const cx = Math.max(0, Math.min(width - 1, x));
      sum += src[rowOff + cx];
    }
    const win = 2 * r + 1;
    tmp[rowOff] = sum / win;
    for (let x = 1; x < width; x++) {
      const addX = Math.min(width - 1, x + r);
      const remX = Math.max(0, x - r - 1);
      sum += src[rowOff + addX] - src[rowOff + remX];
      tmp[rowOff + x] = sum / win;
    }
  }

  // Vertical pass
  const win = 2 * r + 1;
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) {
      const cy = Math.max(0, Math.min(height - 1, y));
      sum += tmp[cy * width + x];
    }
    dst[x] = sum / win;
    for (let y = 1; y < height; y++) {
      const addY = Math.min(height - 1, y + r);
      const remY = Math.max(0, y - r - 1);
      sum += tmp[addY * width + x] - tmp[remY * width + x];
      dst[y * width + x] = sum / win;
    }
  }

  return dst;
}

/**
 * O(N) Edge-Preserving Guided Image Filter (He et al.)
 * Uses original RGB luminance as guidance I to snap soft AI segmentation masks p
 * onto crisp hair, fur, and silhouette boundaries.
 */
export function guidedFilterAlpha(
  origRgba: Uint8Array | Uint8ClampedArray,
  rawAlpha: Uint8Array,
  width: number,
  height: number,
  radius = 4,
  eps = 1e-3
): Uint8Array {
  const n = width * height;
  if (radius <= 0 || n === 0) return new Uint8Array(rawAlpha);

  const I = new Float32Array(n);
  const p = new Float32Array(n);
  const Ip = new Float32Array(n);
  const II = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const r = origRgba[i * 4] / 255;
    const g = origRgba[i * 4 + 1] / 255;
    const b = origRgba[i * 4 + 2] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const alphaVal = rawAlpha[i] / 255;
    I[i] = lum;
    p[i] = alphaVal;
    Ip[i] = lum * alphaVal;
    II[i] = lum * lum;
  }

  const meanI = boxMeanFloat(I, width, height, radius);
  const meanP = boxMeanFloat(p, width, height, radius);
  const meanIp = boxMeanFloat(Ip, width, height, radius);
  const meanII = boxMeanFloat(II, width, height, radius);

  const a = new Float32Array(n);
  const b = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const covIp = meanIp[i] - meanI[i] * meanP[i];
    const varI = Math.max(0, meanII[i] - meanI[i] * meanI[i]);
    const ak = covIp / (varI + eps);
    a[i] = ak;
    b[i] = meanP[i] - ak * meanI[i];
  }

  const meanA = boxMeanFloat(a, width, height, radius);
  const meanB = boxMeanFloat(b, width, height, radius);

  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    // Only refine near boundary band; preserve 100% solid interior/exterior confidence
    if (rawAlpha[i] === 0 && meanP[i] < 0.02) {
      out[i] = 0;
    } else if (rawAlpha[i] === 255 && meanP[i] > 0.98) {
      out[i] = 255;
    } else {
      const q = meanA[i] * I[i] + meanB[i];
      out[i] = Math.max(0, Math.min(255, Math.round(q * 255)));
    }
  }

  return out;
}

/**
 * Applies full matting pipeline: Guided Alpha Refinement + Edge Shift (Choke/Expand)
 * + Soft Feathering.
 */
export function refineAlphaMask(
  origRgba: Uint8Array | Uint8ClampedArray,
  baseAlpha: Uint8Array,
  width: number,
  height: number,
  params: AlphaRefineParams
): Uint8Array {
  const n = width * height;
  let alpha =
    params.guidedRadius && params.guidedRadius > 0
      ? guidedFilterAlpha(origRgba, baseAlpha, width, height, params.guidedRadius)
      : new Uint8Array(baseAlpha);

  // Edge shift (-100..+100): shifts midpoint threshold of boundary alpha values
  if (params.edgeShift && params.edgeShift !== 0) {
    const shift = Math.max(-100, Math.min(100, params.edgeShift)) / 100;
    // Blur slightly to create distance gradient if mask was hard-edged
    const floatA = new Float32Array(n);
    for (let i = 0; i < n; i++) floatA[i] = alpha[i] / 255;
    const smooth = boxMeanFloat(floatA, width, height, 2);
    const shifted = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const v = smooth[i] + shift * 0.45;
      const contrasted = Math.max(0, Math.min(1, (v - 0.5) * 1.35 + 0.5));
      shifted[i] = Math.round(contrasted * 255);
    }
    alpha = shifted;
  }

  if (params.featherRadius && params.featherRadius > 0) {
    const floatA = new Float32Array(n);
    for (let i = 0; i < n; i++) floatA[i] = alpha[i] / 255;
    const blurred = boxMeanFloat(floatA, width, height, params.featherRadius);
    const feathered = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      feathered[i] = Math.max(0, Math.min(255, Math.round(blurred[i] * 255)));
    }
    alpha = feathered;
  }

  return alpha;
}

/**
 * Composites original RGB + working Alpha into an RGBA pixel buffer, with optional
 * foreground edge color decontamination to suppress background color fringes.
 */
export function buildForegroundRgba(
  origRgba: Uint8Array | Uint8ClampedArray,
  alpha: Uint8Array,
  width: number,
  height: number,
  decontaminate = true
): Uint8ClampedArray {
  const n = width * height;
  const out = new Uint8ClampedArray(n * 4);

  // Fast local mean RGB for foreground decontamination on transition pixels
  let bgR: Float32Array | null = null;
  let bgG: Float32Array | null = null;
  let bgB: Float32Array | null = null;
  let bgW: Float32Array | null = null;

  if (decontaminate && n > 0) {
    const rArr = new Float32Array(n);
    const gArr = new Float32Array(n);
    const bArr = new Float32Array(n);
    const wArr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const bgWeight = alpha[i] < 24 ? 1 : 0;
      rArr[i] = origRgba[i * 4] * bgWeight;
      gArr[i] = origRgba[i * 4 + 1] * bgWeight;
      bArr[i] = origRgba[i * 4 + 2] * bgWeight;
      wArr[i] = bgWeight;
    }
    bgR = boxMeanFloat(rArr, width, height, 5);
    bgG = boxMeanFloat(gArr, width, height, 5);
    bgB = boxMeanFloat(bArr, width, height, 5);
    bgW = boxMeanFloat(wArr, width, height, 5);
  }

  for (let i = 0; i < n; i++) {
    const aByte = alpha[i];
    const idx = i * 4;
    if (aByte === 0) {
      out[idx] = 0;
      out[idx + 1] = 0;
      out[idx + 2] = 0;
      out[idx + 3] = 0;
      continue;
    }

    let r = origRgba[idx];
    let g = origRgba[idx + 1];
    let b = origRgba[idx + 2];

    if (
      decontaminate &&
      aByte > 12 &&
      aByte < 242 &&
      bgW &&
      bgR &&
      bgG &&
      bgB &&
      bgW[i] > 0.05
    ) {
      const aNorm = aByte / 255;
      const estBgR = bgR[i] / bgW[i];
      const estBgG = bgG[i] / bgW[i];
      const estBgB = bgB[i] / bgW[i];
      r = Math.max(0, Math.min(255, Math.round((r - (1 - aNorm) * estBgR) / aNorm)));
      g = Math.max(0, Math.min(255, Math.round((g - (1 - aNorm) * estBgG) / aNorm)));
      b = Math.max(0, Math.min(255, Math.round((b - (1 - aNorm) * estBgB) / aNorm)));
    }

    out[idx] = r;
    out[idx + 1] = g;
    out[idx + 2] = b;
    out[idx + 3] = aByte;
  }

  return out;
}

export interface BrushSegmentParams {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  radiusPx: number;
  softness: number; // 0..1 (0 = crisp hard circle, 1 = full smoothstep feather)
  mode: "restore" | "erase";
}

/**
 * Paints a continuous interpolated brush segment onto the working 8-bit alpha mask.
 * Restore paints toward 255; Erase paints toward 0, with smooth radial softness.
 */
export function applyBrushSegmentToAlpha(
  alpha: Uint8Array,
  width: number,
  height: number,
  seg: BrushSegmentParams
): void {
  const radius = Math.max(1, seg.radiusPx);
  const soft = Math.max(0, Math.min(1, seg.softness));
  const innerRadius = radius * (1 - soft * 0.9);
  const falloffSpan = Math.max(0.001, radius - innerRadius);

  const dx = seg.x1 - seg.x0;
  const dy = seg.y1 - seg.y0;
  const dist = Math.hypot(dx, dy);
  const stepDist = Math.max(1, radius * 0.25);
  const steps = Math.max(1, Math.ceil(dist / stepDist));

  for (let s = 0; s <= steps; s++) {
    const t = steps === 0 ? 0 : s / steps;
    const cx = seg.x0 + dx * t;
    const cy = seg.y0 + dy * t;

    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(width - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(height - 1, Math.ceil(cy + radius));

    for (let y = minY; y <= maxY; y++) {
      const row = y * width;
      const py = y - cy;
      for (let x = minX; x <= maxX; x++) {
        const d = Math.hypot(x - cx, py);
        if (d > radius) continue;

        let strength = 1;
        if (d > innerRadius) {
          const u = 1 - (d - innerRadius) / falloffSpan;
          strength = u * u * (3 - 2 * u); // smoothstep
        }

        const idx = row + x;
        const cur = alpha[idx];
        if (seg.mode === "restore") {
          const next = Math.round(cur + (255 - cur) * strength);
          if (next > cur) alpha[idx] = Math.min(255, next);
        } else {
          const next = Math.round(cur * (1 - strength));
          if (next < cur) alpha[idx] = Math.max(0, next);
        }
      }
    }
  }
}

export interface AlphaBoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  empty: boolean;
}

/**
 * Computes the tight non-transparent subject bounding box for E-commerce auto-centering (#7).
 */
export function computeAlphaBoundingBox(
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 20
): AlphaBoundingBox {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (alpha[row + x] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      minX: 0,
      minY: 0,
      maxX: Math.max(0, width - 1),
      maxY: Math.max(0, height - 1),
      width,
      height,
      empty: true,
    };
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    empty: false,
  };
}
