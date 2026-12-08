/**
 * Automated Local PII & Compliance Redaction Engine (Feature #6).
 * Scans raw text and PDF.js `TextItem` bounding coordinates cleanly to locate
 * sensitive fields without uploading client documents to external servers.
 */

export type PiiCategory =
  | "email"
  | "phone"
  | "card"
  | "ssn"
  | "pan"
  | "aadhaar"
  | "iban"
  | "ipv4";

export interface PiiMatch {
  category: PiiCategory;
  value: string;
  start: number;
  end: number;
}

export interface PdfPiiRedactionBox {
  id: string;
  category: PiiCategory;
  matchedText: string;
  nx: number;
  ny: number;
  nw: number;
  nh: number;
}

export interface PdfTextItemLike {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export const PII_CATEGORY_LABELS: Record<PiiCategory, string> = {
  email: "Email Addresses",
  phone: "Phone Numbers",
  card: "Credit / Debit Cards",
  ssn: "US SSN",
  pan: "India PAN Cards",
  aadhaar: "Aadhaar Numbers",
  iban: "Bank IBANs",
  ipv4: "IPv4 Addresses",
};

function passesLuhnCheck(digits: string): boolean {
  const clean = digits.replace(/\D/g, "");
  if (clean.length < 13 || clean.length > 19) return false;
  let sum = 0;
  let alternate = false;
  for (let i = clean.length - 1; i >= 0; i--) {
    let n = Number(clean[i]);
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

const PII_PATTERNS: { category: PiiCategory; regex: RegExp; validate?: (m: string) => boolean }[] = [
  {
    category: "email",
    regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  },
  {
    category: "card",
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    validate: (m) => passesLuhnCheck(m),
  },
  {
    category: "ssn",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: "pan",
    regex: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
  },
  {
    category: "aadhaar",
    regex: /\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/g,
  },
  {
    category: "iban",
    regex: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,28}\b/g,
  },
  {
    category: "phone",
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
    validate: (m) => {
      const digits = m.replace(/\D/g, "");
      return digits.length >= 10 && digits.length <= 15 && !passesLuhnCheck(m);
    },
  },
  {
    category: "ipv4",
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g,
  },
];

/**
 * Detects sensitive PII tokens across plain text with category filtering.
 */
export function detectPiiInText(
  text: string,
  enabledCategories?: Set<PiiCategory>
): PiiMatch[] {
  const matches: PiiMatch[] = [];

  for (const spec of PII_PATTERNS) {
    if (enabledCategories && !enabledCategories.has(spec.category)) continue;
    const re = new RegExp(spec.regex.source, spec.regex.flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const val = m[0].trim();
      if (!val) continue;
      if (spec.validate && !spec.validate(val)) continue;
      matches.push({
        category: spec.category,
        value: val,
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }

  return matches.sort((a, b) => a.start - b.start);
}

function applyPdfViewportTransform(
  matrix: readonly number[],
  x: number,
  y: number
): [number, number] {
  const [a, b, c, d, e, f] = matrix;
  return [a * x + c * y + e, b * x + d * y + f];
}

/**
 * Maps PII tokens inside PDF.js `TextItem[]` onto normalized `[0..1]` top-left
 * redaction bounding rectangles compatible with `PdfEditorModule`.
 * When `viewportTransform` (a 6-element PDF.js `viewport.transform` matrix) is
 * supplied, rotated pages and non-zero CropBox/MediaBox origins map accurately.
 */
export function scanPdfTextItemsForPii(
  items: PdfTextItemLike[],
  pageWidthPt: number,
  pageHeightPt: number,
  enabledCategories?: Set<PiiCategory>,
  viewportTransform?: readonly number[]
): PdfPiiRedactionBox[] {
  if (pageWidthPt <= 0 || pageHeightPt <= 0) return [];
  const vpMatrix =
    viewportTransform && viewportTransform.length >= 6
      ? viewportTransform
      : [1, 0, 0, -1, 0, pageHeightPt];
  const boxes: PdfPiiRedactionBox[] = [];
  let boxSeq = 0;

  for (const item of items) {
    const str = item.str || "";
    if (!str.trim()) continue;

    const hits = detectPiiInText(str, enabledCategories);
    if (hits.length === 0) continue;

    const ta = Number(item.transform?.[0] ?? 12);
    const tb = Number(item.transform?.[1] ?? 0);
    const tc = Number(item.transform?.[2] ?? 0);
    const td = Number(item.transform?.[3] ?? 12);
    const tx = Number(item.transform?.[4] ?? 0);
    const ty = Number(item.transform?.[5] ?? 0);

    const baselineMag = Math.hypot(ta, tb);
    const ux = baselineMag > 1e-6 ? ta / baselineMag : 1;
    const uy = baselineMag > 1e-6 ? tb / baselineMag : 0;

    const ascMag = Math.hypot(tc, td);
    const ax = ascMag > 1e-6 ? tc / ascMag : -uy;
    const ay = ascMag > 1e-6 ? td / ascMag : ux;

    const estHeight =
      Math.abs(Number(item.height || ascMag || baselineMag || 12)) || 12;
    const itemWidth = Math.max(8, Number(item.width || str.length * estHeight * 0.55));
    const len = Math.max(1, str.length);

    for (const hit of hits) {
      const startFrac = hit.start / len;
      const endFrac = Math.min(1, hit.end / len);

      const d0 = itemWidth * startFrac - 1.5;
      const d1 = Math.max(d0 + 12, itemWidth * endFrac + 1.5);
      const a0 = -estHeight * 0.25;
      const a1 = estHeight * 0.92;

      const corners: Array<[number, number]> = [
        applyPdfViewportTransform(vpMatrix, tx + ux * d0 + ax * a0, ty + uy * d0 + ay * a0),
        applyPdfViewportTransform(vpMatrix, tx + ux * d1 + ax * a0, ty + uy * d1 + ay * a0),
        applyPdfViewportTransform(vpMatrix, tx + ux * d0 + ax * a1, ty + uy * d0 + ay * a1),
        applyPdfViewportTransform(vpMatrix, tx + ux * d1 + ax * a1, ty + uy * d1 + ay * a1),
      ];

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [vx, vy] of corners) {
        if (vx < minX) minX = vx;
        if (vx > maxX) maxX = vx;
        if (vy < minY) minY = vy;
        if (vy > maxY) maxY = vy;
      }

      const wPt = Math.max(12, maxX - minX);
      const hPt = Math.max(10, maxY - minY);

      const nx = Math.max(0, Math.min(0.98, minX / pageWidthPt));
      const ny = Math.max(0, Math.min(0.98, minY / pageHeightPt));
      const nw = Math.min(1 - nx, Math.max(0.02, wPt / pageWidthPt));
      const nh = Math.min(1 - ny, Math.max(0.015, hPt / pageHeightPt));

      boxes.push({
        id: `pii_${boxSeq++}_${hit.category}`,
        category: hit.category,
        matchedText: hit.value,
        nx,
        ny,
        nw,
        nh,
      });
    }
  }

  return boxes;
}
