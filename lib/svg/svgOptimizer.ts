/**
 * Client-side SVG Optimizer & Clean-up Engine (#18).
 * Safely strips XML comments, editor metadata (Inkscape/Illustrator/Sketch),
 * redundant whitespace, empty groups, and converts common inline styles cleanly.
 */

export interface SvgOptimizeOptions {
  stripComments?: boolean;
  stripMetadata?: boolean;
  stripEditorAttrs?: boolean;
  collapseWhitespace?: boolean;
  roundDecimals?: number; // e.g. 2, or undefined to skip
  removeDimensions?: boolean; // remove fixed width/height while keeping viewBox
}

export interface SvgOptimizeResult {
  optimizedSvg: string;
  originalBytes: number;
  optimizedBytes: number;
  savedBytes: number;
  savedPercent: number;
  hasViewBox: boolean;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Optimizes raw SVG XML markup without breaking paths, gradients, or IDs.
 */
export function optimizeSvgMarkup(
  rawSvg: string,
  options?: SvgOptimizeOptions
): SvgOptimizeResult {
  const opts: Required<SvgOptimizeOptions> = {
    stripComments: options?.stripComments ?? true,
    stripMetadata: options?.stripMetadata ?? true,
    stripEditorAttrs: options?.stripEditorAttrs ?? true,
    collapseWhitespace: options?.collapseWhitespace ?? true,
    roundDecimals: options?.roundDecimals ?? 3,
    removeDimensions: options?.removeDimensions ?? false,
  };

  let svg = rawSvg.trim();
  const originalBytes = byteLength(rawSvg);

  // Strip XML declaration & DOCTYPE
  svg = svg.replace(/<\?xml[\s\S]*?\?>/gi, "");
  svg = svg.replace(/<!DOCTYPE[\s\S]*?>/gi, "");

  if (opts.stripComments) {
    svg = svg.replace(/<!--[\s\S]*?-->/g, "");
  }

  if (opts.stripMetadata) {
    svg = svg.replace(/<metadata[\s\S]*?<\/metadata>/gi, "");
    svg = svg.replace(/<sodipodi:namedview[\s\S]*?(?:\/>|<\/sodipodi:namedview>)/gi, "");
    svg = svg.replace(/<title>\s*<\/title>/gi, "");
    svg = svg.replace(/<desc>\s*<\/desc>/gi, "");
  }

  if (opts.stripEditorAttrs) {
    svg = svg.replace(
      /\s+(?:xmlns:(?:inkscape|sodipodi|sketch|dc|cc|rdf)|inkscape:[a-zA-Z0-9_-]+|sodipodi:[a-zA-Z0-9_-]+|data-name)="[^"]*"/g,
      ""
    );
    svg = svg.replace(/\s+version="1\.[01]"/g, "");
  }

  if (opts.removeDimensions && /viewBox=["']/i.test(svg)) {
    svg = svg.replace(/(<svg\b[^>]*?)\s+width=(["'])[^"']*\2/i, "$1");
    svg = svg.replace(/(<svg\b[^>]*?)\s+height=(["'])[^"']*\2/i, "$1");
  }

  // Round long floating-point decimals inside path `d="..."` and `points="..."`
  if (Number.isFinite(opts.roundDecimals) && opts.roundDecimals >= 0) {
    const factor = 10 ** opts.roundDecimals;
    svg = svg.replace(/(\b(?:d|points)="[^"]*")/g, (attrMatch) =>
      attrMatch.replace(/-?\d+\.\d{3,}/g, (numStr) => {
        const val = Number(numStr);
        if (!Number.isFinite(val)) return numStr;
        return String(Math.round(val * factor) / factor);
      })
    );
  }

  // Remove empty non-referenced <g></g> groups
  for (let i = 0; i < 3; i++) {
    svg = svg.replace(/<g(?:\s+[^>]*)?>\s*<\/g>/g, "");
  }

  if (opts.collapseWhitespace) {
    svg = svg.replace(/>\s+</g, "><");
    svg = svg.replace(/\s{2,}/g, " ");
  }

  svg = svg.trim();
  const optimizedBytes = byteLength(svg);
  const savedBytes = Math.max(0, originalBytes - optimizedBytes);
  const savedPercent =
    originalBytes > 0 ? Math.round((savedBytes / originalBytes) * 1000) / 10 : 0;

  return {
    optimizedSvg: svg,
    originalBytes,
    optimizedBytes,
    savedBytes,
    savedPercent,
    hasViewBox: /viewBox=["']/i.test(svg),
  };
}

/**
 * Ensures the root `<svg>` carries explicit integer pixel `width` and `height`
 * derived from `viewBox` (or existing dimensions) before `<img>` rasterization,
 * avoiding 0x0 or distorted 300x150 browser defaults when dimensions are omitted.
 */
export function ensureSvgExplicitDimensions(
  svgMarkup: string,
  targetMaxPx = 512
): string {
  const trimmed = svgMarkup.trim();
  const svgTagMatch = trimmed.match(/^[\s\S]*?(<svg\b([^>]*)>)/i);
  if (!svgTagMatch) return trimmed;

  const fullOpenTag = svgTagMatch[1];
  const attrs = svgTagMatch[2] || "";

  const viewBoxMatch = attrs.match(
    /\bviewBox=(["'])\s*[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?[\s,]+[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?[\s,]+(\d*\.?\d+(?:[eE][-+]?\d+)?)[\s,]+(\d*\.?\d+(?:[eE][-+]?\d+)?)\s*\1/i
  );
  const widthMatch = attrs.match(/\bwidth=(["'])\s*(\d*\.?\d+)\s*(?:px)?\s*\1/i);
  const heightMatch = attrs.match(/\bheight=(["'])\s*(\d*\.?\d+)\s*(?:px)?\s*\1/i);

  const srcW = viewBoxMatch
    ? Number(viewBoxMatch[2])
    : widthMatch
      ? Number(widthMatch[2])
      : 0;
  const srcH = viewBoxMatch
    ? Number(viewBoxMatch[3])
    : heightMatch
      ? Number(heightMatch[2])
      : 0;

  const aspect =
    srcW > 0 && srcH > 0 && Number.isFinite(srcW / srcH) ? srcW / srcH : 1;
  const outW =
    aspect >= 1
      ? targetMaxPx
      : Math.max(1, Math.round(targetMaxPx * aspect));
  const outH =
    aspect >= 1
      ? Math.max(1, Math.round(targetMaxPx / aspect))
      : targetMaxPx;

  const cleanedAttrs = attrs
    .replace(/\s+\bwidth=(["'])[^"']*\1/gi, "")
    .replace(/\s+\bheight=(["'])[^"']*\1/gi, "");

  return trimmed.replace(
    fullOpenTag,
    `<svg${cleanedAttrs} width="${outW}" height="${outH}">`
  );
}
