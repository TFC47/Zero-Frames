/**
 * Structured Invoice, Receipt & Statement Extractor -> CSV / JSON (Feature #4).
 * Runs 100% locally in browser memory on digital PDF text or Tesseract OCR output.
 */

export interface ExtractedInvoiceRecord {
  filename: string;
  docKind: "Invoice" | "Receipt" | "Statement" | "Document";
  vendor: string;
  invoiceNumber: string;
  date: string;
  dueDate: string;
  currency: string;
  subtotal: string;
  tax: string;
  total: string;
  taxId: string;
  email: string;
}

function pickFirst(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const captured = (m[1] ?? m[0]).trim();
      if (captured) return captured;
    }
  }
  return "";
}

function detectCurrency(text: string): string {
  if (/(?:\bINR\b|₹|Rs\.?)/i.test(text)) return "INR";
  if (/(?:\bUSD\b|\$)/i.test(text)) return "USD";
  if (/(?:\bEUR\b|€)/i.test(text)) return "EUR";
  if (/(?:\bGBP\b|£)/i.test(text)) return "GBP";
  return "";
}

function cleanAmount(raw: string): string {
  return raw.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}\b)/g, "");
}

/**
 * Extracts structured accounting fields from raw OCR or PDF text.
 */
export function extractStructuredInvoice(
  rawText: string,
  filename: string
): ExtractedInvoiceRecord {
  const normalized = rawText.replace(/\r/g, "");
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const lower = normalized.toLowerCase();
  const docKind: ExtractedInvoiceRecord["docKind"] = lower.includes("invoice")
    ? "Invoice"
    : lower.includes("receipt")
      ? "Receipt"
      : lower.includes("statement")
        ? "Statement"
        : "Document";

  const vendorCandidate =
    lines.find(
      (l) =>
        l.length >= 3 &&
        l.length <= 64 &&
        !/^(?:invoice|tax\s+invoice|receipt|bill\s+to|ship\s+to|date|page\s+\d)/i.test(
          l
        )
    ) ?? "";

  const invoiceNumber = pickFirst(normalized, [
    /(?:invoice\s*(?:no|number|#)|inv\s*(?:no|#)|bill\s*no|receipt\s*#)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{2,24})/i,
    /\b(INV[-/]\d{3,12})\b/i,
  ]);

  const date = pickFirst(normalized, [
    /(?:invoice\s+date|bill\s+date|dated?)\s*[:#-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i,
    /\b(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/,
  ]);

  const dueDate = pickFirst(normalized, [
    /(?:due\s+date|payment\s+due)\s*[:#-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})/i,
  ]);

  const subtotal = cleanAmount(
    pickFirst(normalized, [
      /(?:sub[\s-]*total|taxable\s+value)\s*[:=]?\s*(?:[$€£₹]|Rs\.?|USD|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    ])
  );

  const tax = cleanAmount(
    pickFirst(normalized, [
      /(?:gst|vat|sales\s+tax|igst|cgst\+sgst|tax)\s*(?:\(\d+%\))?\s*[:=]?\s*(?:[$€£₹]|Rs\.?|USD|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    ])
  );

  const total = cleanAmount(
    pickFirst(normalized, [
      /(?:\bgrand\s+total|\btotal\s+due|\bamount\s+due|\bbalance\s+due|\bnet\s+payable|\btotal)\s*[:=]?\s*(?:[$€£₹]|Rs\.?|USD|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    ])
  );

  const taxId = pickFirst(normalized, [
    /(?:GSTIN|VAT\s*(?:ID|No)|TIN|EIN)\s*[:#-]?\s*([A-Z0-9-]{8,20})/i,
    /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/,
  ]);

  const email = pickFirst(normalized, [
    /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i,
  ]);

  return {
    filename,
    docKind,
    vendor: vendorCandidate,
    invoiceNumber,
    date,
    dueDate,
    currency: detectCurrency(normalized),
    subtotal,
    tax,
    total,
    taxId,
    email,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Formats extracted invoice rows into an Excel-compatible UTF-8 BOM CSV string.
 */
export function invoicesToCsv(records: ExtractedInvoiceRecord[]): string {
  const headers: (keyof ExtractedInvoiceRecord)[] = [
    "filename",
    "docKind",
    "vendor",
    "invoiceNumber",
    "date",
    "dueDate",
    "currency",
    "subtotal",
    "tax",
    "total",
    "taxId",
    "email",
  ];

  const rows = [
    headers.join(","),
    ...records.map((rec) =>
      headers.map((key) => escapeCsvCell(String(rec[key] ?? ""))).join(",")
    ),
  ];

  return `\uFEFF${rows.join("\r\n")}\r\n`;
}
