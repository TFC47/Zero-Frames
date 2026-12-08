/**
 * Side-by-Side PDF Visual & Word Diff Utilities (#14).
 * - Word-level LCS diff produces clean added / removed / unchanged spans.
 * - Pixel-level RGBA diff map compares two same-page rendered images and highlights
 *   changed regions in bright Cyan (matching Zero-Frames Black/Cyan/White palette).
 */

export interface WordDiffToken {
  type: "equal" | "added" | "removed";
  text: string;
}

export interface PdfWordDiffResult {
  tokens: WordDiffToken[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  similarityPercent: number;
}

function tokenizeWords(input: string): string[] {
  return input
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/**
 * Computes word-level diff using Myers/DP LCS over tokenized words.
 * Falls back to bounded chunk alignment for huge (>1500 word) pages to remain O(N) fast.
 */
export function computeWordDiff(leftText: string, rightText: string): PdfWordDiffResult {
  const a = tokenizeWords(leftText);
  const b = tokenizeWords(rightText);

  if (a.length === 0 && b.length === 0) {
    return {
      tokens: [],
      addedCount: 0,
      removedCount: 0,
      unchangedCount: 0,
      similarityPercent: 100,
    };
  }

  // Exact DP LCS for standard page sizes (up to ~1200 words per side)
  if (a.length * b.length <= 1_440_000) {
    const m = a.length;
    const n = b.length;
    const dp = new Uint32Array((m + 1) * (n + 1));

    for (let i = m - 1; i >= 0; i--) {
      const rowOffset = i * (n + 1);
      const nextRowOffset = (i + 1) * (n + 1);
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
        } else {
          const down = dp[nextRowOffset + j];
          const right = dp[rowOffset + j + 1];
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    const rawTokens: WordDiffToken[] = [];
    let i = 0;
    let j = 0;
    let addedCount = 0;
    let removedCount = 0;
    let unchangedCount = 0;

    while (i < m && j < n) {
      if (a[i] === b[j]) {
        rawTokens.push({ type: "equal", text: a[i] });
        unchangedCount += 1;
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * (n + 1) + j] >= dp[i * (n + 1) + (j + 1)]) {
        rawTokens.push({ type: "removed", text: a[i] });
        removedCount += 1;
        i += 1;
      } else {
        rawTokens.push({ type: "added", text: b[j] });
        addedCount += 1;
        j += 1;
      }
    }
    while (i < m) {
      rawTokens.push({ type: "removed", text: a[i++] });
      removedCount += 1;
    }
    while (j < n) {
      rawTokens.push({ type: "added", text: b[j++] });
      addedCount += 1;
    }

    // Merge consecutive tokens of the same type for clean rendering
    const tokens: WordDiffToken[] = [];
    for (const tok of rawTokens) {
      const prev = tokens[tokens.length - 1];
      if (prev && prev.type === tok.type) {
        prev.text = `${prev.text} ${tok.text}`;
      } else {
        tokens.push({ ...tok });
      }
    }

    const totalUnique = unchangedCount + addedCount + removedCount;
    const similarityPercent =
      totalUnique === 0 ? 100 : Math.round((unchangedCount / totalUnique) * 1000) / 10;

    return {
      tokens,
      addedCount,
      removedCount,
      unchangedCount,
      similarityPercent,
    };
  }

  // Fallback multiset comparison for ultra-dense multi-thousand word dumps
  const bSet = new Set(b);
  const aSet = new Set(a);
  const tokens: WordDiffToken[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let unchangedCount = 0;

  for (const w of a) {
    if (bSet.has(w)) {
      tokens.push({ type: "equal", text: w });
      unchangedCount += 1;
    } else {
      tokens.push({ type: "removed", text: w });
      removedCount += 1;
    }
  }
  for (const w of b) {
    if (!aSet.has(w)) {
      tokens.push({ type: "added", text: w });
      addedCount += 1;
    }
  }
  const denom = Math.max(1, unchangedCount + addedCount + removedCount);
  return {
    tokens,
    addedCount,
    removedCount,
    unchangedCount,
    similarityPercent: Math.round((unchangedCount / denom) * 1000) / 10,
  };
}

export interface PixelDiffResult {
  diffRgba: Uint8ClampedArray;
  width: number;
  height: number;
  changedPixels: number;
  totalPixels: number;
  changedPercent: number;
}

/**
 * Generates an RGBA pixel difference overlay between two same-dimension buffers.
 * Identical pixels are dimmed grayscale so altered regions glow cleanly in Cyan (#22D3EE).
 */
export function computePixelDiffMap(
  leftRgba: Uint8ClampedArray,
  rightRgba: Uint8ClampedArray,
  width: number,
  height: number,
  channelThreshold = 22
): PixelDiffResult {
  const totalPixels = Math.max(1, width * height);
  const diffRgba = new Uint8ClampedArray(totalPixels * 4);
  let changedPixels = 0;

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const lr = leftRgba[idx] ?? 255;
    const lg = leftRgba[idx + 1] ?? 255;
    const lb = leftRgba[idx + 2] ?? 255;

    const rr = rightRgba[idx] ?? 255;
    const rg = rightRgba[idx + 1] ?? 255;
    const rb = rightRgba[idx + 2] ?? 255;

    const delta =
      (Math.abs(lr - rr) + Math.abs(lg - rg) + Math.abs(lb - rb)) / 3;

    if (delta >= channelThreshold) {
      changedPixels += 1;
      // High-contrast Cyan highlight
      diffRgba[idx] = 34;
      diffRgba[idx + 1] = 211;
      diffRgba[idx + 2] = 238;
      diffRgba[idx + 3] = 255;
    } else {
      // Dimmed structural background reference
      const lum = Math.round((lr * 0.299 + lg * 0.587 + lb * 0.114) * 0.35);
      diffRgba[idx] = lum;
      diffRgba[idx + 1] = lum;
      diffRgba[idx + 2] = lum;
      diffRgba[idx + 3] = 255;
    }
  }

  return {
    diffRgba,
    width,
    height,
    changedPixels,
    totalPixels,
    changedPercent: Math.round((changedPixels / totalPixels) * 10000) / 100,
  };
}
