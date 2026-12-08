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

/**
 * Maps PII tokens inside PDF.js `TextItem[]` onto normalized `[0..1]` top-left
 * redaction bounding rectangles compatible with `PdfEditorModule`.
 */
export function scanPdfTextItemsForPii(
  items: PdfTextItemLike[],
  pageWidthPt: number,
  pageHeightPt: number,
  enabledCategories?: Set<PiiCategory>
): PdfPiiRedactionBox[] {
  if (pageWidthPt <= 0 || pageHeightPt <= 0) return [];
  const boxes: PdfPiiRedactionBox[] = [];
  let boxSeq = 0;

  for (const item of items) {
    const str = item.str || "";
    if (!str.trim()) continue;

    const hits = detectPiiInText(str, enabledCategories);
    if (hits.length === 0) continue;

    const tx = Number(item.transform?.[4] ?? 0);
    const ty = Number(item.transform?.[5] ?? 0);
    const estHeight =
      Math.abs(Number(item.height || item.transform?.[3] || item.transform?.[0] || 12)) ||
      12;
    const itemWidth = Math.max(8, Number(item.width || str.length * estHeight * 0.55));
    const len = Math.max(1, str.length);

    for (const hit of hits) {
      const startFrac = hit.start / len;
      const spanFrac = Math.max(0.05, (hit.end - hit.start) / len);

      const xPt = tx + itemWidth * startFrac - 1.5;
      const wPt = Math.max(12, itemWidth * spanFrac + 3);
      const hPt = Math.max(10, estHeight * 1.25);
      // PDF Y axis is bottom-up; convert to normalized top-left coords
      const yTopPt = pageHeightPt - (ty + estHeight * 0.92);

      const nx = Math.max(0, Math.min(0.98, xPt / pageWidthPt));
      const ny = Math.max(0, Math.min(0.98, yTopPt / pageHeightPt));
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
