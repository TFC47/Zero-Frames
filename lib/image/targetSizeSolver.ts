/**
 * Target File-Size Budget Solver ("Fit Under X KB / MB").
 * Runs a bounded binary search over quality (0.12..0.98) and optional downscale
 * steps to produce an output guaranteed to fit under `targetBytes` whenever possible.
 */

export interface TargetBudgetResult<T> {
  artifact: T;
  bytes: number;
  qualityUsed: number;
  scaleUsed: number;
  attempts: number;
  metBudget: boolean;
}

export interface TargetBudgetOptions<T> {
  targetBytes: number;
  encodeAt: (params: { quality: number; scale: number }) => Promise<{
    artifact: T;
    bytes: number;
  }>;
  minQuality?: number;
  maxQuality?: number;
  maxIterations?: number;
  allowDownscale?: boolean;
}

/**
 * Searches quality first via binary search, then steps down resolution if even
 * minimum quality exceeds `targetBytes`.
 */
export async function solveTargetByteBudget<T>(
  options: TargetBudgetOptions<T>
): Promise<TargetBudgetResult<T>> {
  const targetBytes = Math.max(1024, Math.floor(options.targetBytes));
  const minQ = options.minQuality ?? 0.14;
  const maxQ = options.maxQuality ?? 0.96;
  const maxIter = Math.max(2, options.maxIterations ?? 6);
  const allowDownscale = options.allowDownscale ?? true;

  let attempts = 0;
  let bestUnder: TargetBudgetResult<T> | null = null;
  let smallestOver: TargetBudgetResult<T> | null = null;

  const tryEncode = async (quality: number, scale: number) => {
    attempts += 1;
    const { artifact, bytes } = await options.encodeAt({ quality, scale });
    const result: TargetBudgetResult<T> = {
      artifact,
      bytes,
      qualityUsed: quality,
      scaleUsed: scale,
      attempts,
      metBudget: bytes <= targetBytes,
    };
    if (result.metBudget) {
      if (!bestUnder || result.bytes > bestUnder.bytes) {
        bestUnder = result;
      }
    } else if (!smallestOver || result.bytes < smallestOver.bytes) {
      smallestOver = result;
    }
    return result;
  };

  // Probe high quality first at full scale
  const probeHigh = await tryEncode(maxQ, 1);
  if (probeHigh.metBudget) {
    return probeHigh;
  }

  // Binary search quality at scale = 1
  let low = minQ;
  let high = maxQ;
  for (let i = 0; i < maxIter - 1; i++) {
    const mid = Math.round(((low + high) / 2) * 100) / 100;
    const candidate = await tryEncode(mid, 1);
    if (candidate.metBudget) {
      low = mid;
    } else {
      high = mid;
    }
    if (high - low <= 0.03) break;
  }

  if (bestUnder) {
    return bestUnder;
  }

  // Fallback: downscale progressively while resetting quality to balanced 0.72 -> 0.45
  if (allowDownscale) {
    const scales = [0.85, 0.7, 0.55, 0.4];
    for (const scale of scales) {
      const midTry = await tryEncode(0.72, scale);
      if (midTry.metBudget) return midTry;
      const lowTry = await tryEncode(minQ + 0.08, scale);
      if (lowTry.metBudget) return lowTry;
    }
  }

  return (bestUnder ?? smallestOver)!;
}
