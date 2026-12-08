import {
  degrees,
  PDFDocument,
  rgb,
  StandardFonts,
  LineCapStyle,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  PDFOptionList,
  PDFName,
  PDFRawStream,
  PDFNumber,
  type PDFFont,
} from "pdf-lib";
import {
  containsNonWinAnsi,
  embedUnicodeFontInDoc,
  selectUnicodeFontFilename,
} from "./unicodeFontLoader";

export type PdfFontFamily = "helvetica" | "times" | "courier";

export interface PdfTextAnnotation {
  id: string;
  kind: "text";
  nx: number; // 0..1 from left of visual page
  ny: number; // 0..1 from top of visual page
  text: string;
  fontSize: number; // in PDF points at 1x
  fontFamily: PdfFontFamily;
  bold?: boolean;
  color: string; // hex e.g. "#10b981"
}

export interface PdfBoxAnnotation {
  id: string;
  kind: "highlight" | "redact";
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  color: string; // hex
}

export interface PdfStrokePoint {
  nx: number;
  ny: number;
}

export interface PdfDrawAnnotation {
  id: string;
  kind: "draw";
  points: PdfStrokePoint[];
  color: string;
  strokeWidth: number;
}

export interface PdfImageAnnotation {
  id: string;
  kind: "image" | "signature";
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  imageBytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
  previewUrl?: string;
}

export type PdfAnnotation =
  | PdfTextAnnotation
  | PdfBoxAnnotation
  | PdfDrawAnnotation
  | PdfImageAnnotation;

export interface EditablePdfPage {
  id: string;
  sourceDocId: string;
  sourceDocName: string;
  sourcePageIndex: number; // 0-based index in sourceDoc
  addedRotation: number; // 0 | 90 | 180 | 270 clockwise
  annotations: PdfAnnotation[];
}

export function hexToRgbNormalized(hex: string): {
  r: number;
  g: number;
  b: number;
} {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0");
  const num = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

/**
 * Normalizes common Unicode punctuation and safely drops characters outside
 * StandardFonts WinAnsiEncoding so pdf-lib drawText never throws on pasted text.
 */
export function sanitizeWinAnsiText(
  rawText: string,
  font: { encodeText: (t: string) => unknown }
): string {
  const normalized = rawText
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2192/g, "->")
    .replace(/\u2190/g, "<-")
    .replace(/\u00A0/g, " ");

  let safe = "";
  for (const ch of normalized) {
    if (ch === "\n" || ch === "\r" || ch === "\t") {
      safe += ch === "\t" ? "    " : ch;
      continue;
    }
    try {
      font.encodeText(ch);
      safe += ch;
    } catch {
      safe += "?";
    }
  }
  return safe;
}

/**
 * Parses human-friendly 1-based page ranges like "1-3, 5, 8-10" into 0-based indices.
 */
export function parsePageRanges(rangeInput: string, totalPages: number): number[] {
  if (totalPages <= 0) return [];
  const trimmed = rangeInput.trim();
  if (!trimmed) {
    throw new Error("Enter at least one page or range (e.g. 1-3, 5)");
  }

  const result: number[] = [];
  const seen = new Set<number>();
  const parts = trimmed.split(",").map((s) => s.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes("-")) {
      const [startStr, endStr] = part.split("-").map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end < start ||
        end > totalPages
      ) {
        throw new Error(
          `Invalid range "${part}" (valid pages: 1 to ${totalPages})`
        );
      }
      for (let p = start; p <= end; p++) {
        const idx = p - 1;
        if (!seen.has(idx)) {
          seen.add(idx);
          result.push(idx);
        }
      }
    } else {
      const p = Number(part);
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        throw new Error(
          `Invalid page "${part}" (valid pages: 1 to ${totalPages})`
        );
      }
      const idx = p - 1;
      if (!seen.has(idx)) {
        seen.add(idx);
        result.push(idx);
      }
    }
  }

  return result;
}

export interface BuildPdfOptions {
  stripMetadata?: boolean;
  useObjectStreams?: boolean;
}

/**
 * Assembles a lossless edited PDF from multiple source PDFs, applying page merges,
 * splits, reordering, rotations, text, highlights, freehand drawings, images,
 * digital signatures, and redactions.
 */
export async function buildEditedPdf(
  sourceDocs: Map<string, Uint8Array>,
  pages: EditablePdfPage[],
  options: BuildPdfOptions = {}
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error("Cannot export an empty PDF with 0 pages");
  }

  const outDoc = await PDFDocument.create();

  // Cache parsed source PDFDocuments so multi-page copy is O(1) per document
  const loadedSources = new Map<string, PDFDocument>();
  for (const [id, bytes] of sourceDocs.entries()) {
    loadedSources.set(
      id,
      await PDFDocument.load(bytes, { ignoreEncryption: true })
    );
  }

  // Lazy font cache
  const fontCache = new Map<string, Awaited<ReturnType<PDFDocument["embedFont"]>>>();
  const getFont = async (family: PdfFontFamily, bold = false) => {
    const key = `${family}_${bold ? "b" : "r"}`;
    const cached = fontCache.get(key);
    if (cached) return cached;
    const std =
      family === "times"
        ? bold
          ? StandardFonts.TimesRomanBold
          : StandardFonts.TimesRoman
        : family === "courier"
          ? bold
            ? StandardFonts.CourierBold
            : StandardFonts.Courier
          : bold
            ? StandardFonts.HelveticaBold
            : StandardFonts.Helvetica;
    const embedded = await outDoc.embedFont(std);
    fontCache.set(key, embedded);
    return embedded;
  };

  for (const pageSpec of pages) {
    const srcDoc = loadedSources.get(pageSpec.sourceDocId);
    const srcBytes = sourceDocs.get(pageSpec.sourceDocId);
    if (!srcDoc || !srcBytes) {
      throw new Error(`Missing source PDF buffer for ${pageSpec.sourceDocName}`);
    }

    const srcPage = srcDoc.getPage(pageSpec.sourcePageIndex);
    const origRot = ((srcPage.getRotation().angle % 360) + 360) % 360;
    const addedRot = (((pageSpec.addedRotation || 0) % 360) + 360) % 360;
    const totalRot = (origRot + addedRot) % 360;

    const { width: rawW, height: rawH } = srcPage.getSize();
    const isSwapped = totalRot === 90 || totalRot === 270;
    const visualW = isSwapped ? rawH : rawW;
    const visualH = isSwapped ? rawW : rawH;

    let targetPage;

    if (totalRot !== 0 && pageSpec.annotations.length > 0) {
      // Normalize rotated page onto an upright PDFPage so overlays never render sideways
      const [embeddedPage] = await outDoc.embedPdf(srcBytes, [
        pageSpec.sourcePageIndex,
      ]);
      targetPage = outDoc.addPage([visualW, visualH]);

      if (totalRot === 90) {
        // 90 deg clockwise == -90 deg (270 deg CCW) in pdf-lib
        targetPage.drawPage(embeddedPage, {
          x: 0,
          y: visualH,
          width: rawW,
          height: rawH,
          rotate: degrees(-90),
        });
      } else if (totalRot === 180) {
        targetPage.drawPage(embeddedPage, {
          x: visualW,
          y: visualH,
          width: rawW,
          height: rawH,
          rotate: degrees(180),
        });
      } else if (totalRot === 270) {
        targetPage.drawPage(embeddedPage, {
          x: visualW,
          y: 0,
          width: rawW,
          height: rawH,
          rotate: degrees(90),
        });
      }
    } else {
      const [copiedPage] = await outDoc.copyPages(srcDoc, [
        pageSpec.sourcePageIndex,
      ]);
      if (totalRot !== origRot) {
        copiedPage.setRotation(degrees(totalRot));
      }
      targetPage = outDoc.addPage(copiedPage);
    }

    const pageW = targetPage.getWidth();
    const pageH = targetPage.getHeight();

    // Render annotations in layer order
    for (const ann of pageSpec.annotations) {
      if (ann.kind === "highlight" || ann.kind === "redact") {
        const c =
          ann.kind === "redact"
            ? hexToRgbNormalized(ann.color || "#000000")
            : hexToRgbNormalized(ann.color || "#facc15");
        const w = Math.max(2, ann.nw * pageW);
        const h = Math.max(2, ann.nh * pageH);
        const x = ann.nx * pageW;
        const y = pageH - ann.ny * pageH - h;

        targetPage.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: rgb(c.r, c.g, c.b),
          opacity: ann.kind === "redact" ? 1 : 0.36,
        });
      } else if (ann.kind === "draw") {
        if (ann.points.length < 2) continue;
        const c = hexToRgbNormalized(ann.color || "#ef4444");
        for (let i = 1; i < ann.points.length; i++) {
          const p0 = ann.points[i - 1];
          const p1 = ann.points[i];
          targetPage.drawLine({
            start: { x: p0.nx * pageW, y: pageH - p0.ny * pageH },
            end: { x: p1.nx * pageW, y: pageH - p1.ny * pageH },
            thickness: Math.max(0.75, ann.strokeWidth),
            color: rgb(c.r, c.g, c.b),
            lineCap: LineCapStyle.Round,
          });
        }
      } else if (ann.kind === "text") {
        let font: PDFFont = await getFont(ann.fontFamily, ann.bold);
        let textToDraw: string;
        if (containsNonWinAnsi(ann.text)) {
          const uFontKey = `unicode_${selectUnicodeFontFilename(ann.text)}`;
          let uFont = fontCache.get(uFontKey);
          if (!uFont) {
            const embeddedUnicode = await embedUnicodeFontInDoc(outDoc, ann.text);
            if (embeddedUnicode) {
              fontCache.set(uFontKey, embeddedUnicode);
              uFont = embeddedUnicode;
            }
          }
          if (uFont) {
            font = uFont;
            textToDraw = ann.text;
          } else {
            textToDraw = sanitizeWinAnsiText(ann.text, font);
          }
        } else {
          textToDraw = sanitizeWinAnsiText(ann.text, font);
        }

        if (!textToDraw.trim()) continue;
        const c = hexToRgbNormalized(ann.color || "#111827");
        const size = Math.max(6, ann.fontSize);
        const x = ann.nx * pageW;
        const lines = textToDraw.split(/\r?\n/);
        lines.forEach((line, lineIdx) => {
          const y = pageH - ann.ny * pageH - size * (lineIdx + 0.92);
          targetPage.drawText(line, {
            x,
            y,
            size,
            font,
            color: rgb(c.r, c.g, c.b),
          });
        });
      } else if (ann.kind === "image" || ann.kind === "signature") {
        const embeddedImg =
          ann.mimeType === "image/jpeg"
            ? await outDoc.embedJpg(ann.imageBytes)
            : await outDoc.embedPng(ann.imageBytes);
        const w = Math.max(8, ann.nw * pageW);
        const h = Math.max(8, ann.nh * pageH);
        const x = ann.nx * pageW;
        const y = pageH - ann.ny * pageH - h;
        targetPage.drawImage(embeddedImg, { x, y, width: w, height: h });
      }
    }
  }

  if (options.stripMetadata) {
    outDoc.setTitle("");
    outDoc.setAuthor("");
    outDoc.setSubject("");
    outDoc.setKeywords([]);
    outDoc.setProducer("Zero Frames");
    outDoc.setCreator("Zero Frames");
  }

  return outDoc.save({
    useObjectStreams: options.useObjectStreams !== false,
  });
}

export async function splitPdfIntoSinglePages(
  sourceDocs: Map<string, Uint8Array>,
  pages: EditablePdfPage[]
): Promise<{ filename: string; bytes: Uint8Array }[]> {
  const results: { filename: string; bytes: Uint8Array }[] = [];
  for (let i = 0; i < pages.length; i++) {
    const singleBytes = await buildEditedPdf(sourceDocs, [pages[i]], {
      useObjectStreams: true,
    });
    results.push({
      filename: `page_${String(i + 1).padStart(3, "0")}.pdf`,
      bytes: singleBytes,
    });
  }
  return results;
}

export type PdfPageSizePreset = "fit" | "a4" | "letter";

export interface ImageToPdfInput {
  bytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
}

export interface ImagesToPdfOptions {
  pageSize?: PdfPageSizePreset;
  orientation?: "portrait" | "landscape";
  marginPt?: number;
}

export async function convertImagesToPdf(
  images: ImageToPdfInput[],
  options: ImagesToPdfOptions = {}
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error("At least one image is required to build a PDF");
  }

  const pdfDoc = await PDFDocument.create();
  const preset = options.pageSize ?? "fit";
  const landscape = options.orientation === "landscape";
  const margin = Math.max(0, options.marginPt ?? 0);

  for (const imgInput of images) {
    const embedded =
      imgInput.mimeType === "image/jpeg"
        ? await pdfDoc.embedJpg(imgInput.bytes)
        : await pdfDoc.embedPng(imgInput.bytes);

    if (preset === "fit") {
      const pageW = embedded.width + margin * 2;
      const pageH = embedded.height + margin * 2;
      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, {
        x: margin,
        y: margin,
        width: embedded.width,
        height: embedded.height,
      });
    } else {
      const baseW = preset === "a4" ? 595.28 : 612;
      const baseH = preset === "a4" ? 841.89 : 792;
      const pageW = landscape ? baseH : baseW;
      const pageH = landscape ? baseW : baseH;
      const availW = Math.max(36, pageW - margin * 2);
      const availH = Math.max(36, pageH - margin * 2);
      const scale = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      const dx = (pageW - drawW) / 2;
      const dy = (pageH - drawH) / 2;

      const page = pdfDoc.addPage([pageW, pageH]);
      page.drawImage(embedded, { x: dx, y: dy, width: drawW, height: drawH });
    }
  }

  return pdfDoc.save({ useObjectStreams: true });
}

export interface RasterizedPageInput {
  jpegBytes: Uint8Array;
  widthPt: number;
  heightPt: number;
}

/**
 * Rebuilds a compact PDF from compressed JPEG page bitmaps (also used for
 * irreversible Burn-In Redaction flattening).
 */
export async function buildRasterizedPdf(
  pages: RasterizedPageInput[]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const p of pages) {
    const jpg = await doc.embedJpg(p.jpegBytes);
    const page = doc.addPage([p.widthPt, p.heightPt]);
    page.drawImage(jpg, {
      x: 0,
      y: 0,
      width: p.widthPt,
      height: p.heightPt,
    });
  }
  doc.setProducer("Zero Frames");
  return doc.save({ useObjectStreams: true });
}

/**
 * Replaces ONLY specified 0-based page indices with flattened JPEG bitmaps,
 * keeping all other pages in the PDF crisp lossless vector objects.
 */
export async function replacePagesWithRasterizedBitmaps(
  pdfBytes: Uint8Array,
  replacements: Map<number, RasterizedPageInput>
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(pdfBytes);
  const outDoc = await PDFDocument.create();
  const count = srcDoc.getPageCount();

  for (let i = 0; i < count; i++) {
    const raster = replacements.get(i);
    if (raster) {
      const jpg = await outDoc.embedJpg(raster.jpegBytes);
      const page = outDoc.addPage([raster.widthPt, raster.heightPt]);
      page.drawImage(jpg, {
        x: 0,
        y: 0,
        width: raster.widthPt,
        height: raster.heightPt,
      });
    } else {
      const [copied] = await outDoc.copyPages(srcDoc, [i]);
      outDoc.addPage(copied);
    }
  }

  outDoc.setProducer("Zero Frames");
  return outDoc.save({ useObjectStreams: true });
}

export type PdfFormFieldKind =
  | "text"
  | "checkbox"
  | "dropdown"
  | "radio"
  | "optionlist"
  | "unknown";

export interface PdfFormFieldDescriptor {
  name: string;
  kind: PdfFormFieldKind;
  value: string | boolean;
  options?: string[];
  readOnly: boolean;
  multiline?: boolean;
}

/**
 * Inspects an interactive AcroForm PDF and extracts fillable field metadata (#13).
 */
export async function extractPdfFormFields(
  pdfBytes: Uint8Array
): Promise<PdfFormFieldDescriptor[]> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  let form;
  try {
    form = doc.getForm();
  } catch {
    return [];
  }

  const descriptors: PdfFormFieldDescriptor[] = [];
  for (const field of form.getFields()) {
    try {
      const name = field.getName();
      const readOnly = field.isReadOnly();
      if (field instanceof PDFTextField) {
        descriptors.push({
          name,
          kind: "text",
          value: field.getText() ?? "",
          readOnly,
          multiline: field.isMultiline(),
        });
      } else if (field instanceof PDFCheckBox) {
        descriptors.push({
          name,
          kind: "checkbox",
          value: field.isChecked(),
          readOnly,
        });
      } else if (field instanceof PDFDropdown) {
        descriptors.push({
          name,
          kind: "dropdown",
          value: field.getSelected()[0] ?? "",
          options: field.getOptions(),
          readOnly,
        });
      } else if (field instanceof PDFRadioGroup) {
        descriptors.push({
          name,
          kind: "radio",
          value: field.getSelected() ?? "",
          options: field.getOptions(),
          readOnly,
        });
      } else if (field instanceof PDFOptionList) {
        descriptors.push({
          name,
          kind: "optionlist",
          value: field.getSelected()[0] ?? "",
          options: field.getOptions(),
          readOnly,
        });
      } else {
        descriptors.push({
          name,
          kind: "unknown",
          value: "",
          readOnly,
        });
      }
    } catch {
      // Skip malformed individual widget metadata
    }
  }
  return descriptors;
}

/**
 * Writes edited form values back into an AcroForm PDF and optionally flattens (#13).
 */
export async function fillPdfFormFields(
  pdfBytes: Uint8Array,
  values: Record<string, string | boolean>,
  flatten = false
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const form = doc.getForm();
  const helveticaFont = await doc.embedFont(StandardFonts.Helvetica);

  // Lazy Unicode font if any text value uses Tamil/Hindi/Arabic/CJK/etc.
  const combinedFormText = Object.values(values)
    .filter((v): v is string => typeof v === "string")
    .join(" ");
  const unicodeFont = containsNonWinAnsi(combinedFormText)
    ? await embedUnicodeFontInDoc(doc, combinedFormText)
    : null;
  const activeAppearanceFont = unicodeFont ?? helveticaFont;

  for (const field of form.getFields()) {
    const name = field.getName();
    if (!(name in values) || field.isReadOnly()) continue;
    const nextVal = values[name];

    try {
      if (field instanceof PDFTextField) {
        const rawStr = String(nextVal ?? "");
        const canDrawRaw = unicodeFont !== null || !containsNonWinAnsi(rawStr);
        field.setText(canDrawRaw ? rawStr : sanitizeWinAnsiText(rawStr, helveticaFont));
      } else if (field instanceof PDFCheckBox) {
        if (Boolean(nextVal)) {
          field.check();
        } else {
          field.uncheck();
        }
      } else if (field instanceof PDFDropdown) {
        const strVal = String(nextVal ?? "");
        if (strVal && field.getOptions().includes(strVal)) {
          field.select(strVal);
        } else if (!strVal) {
          field.clear();
        }
      } else if (field instanceof PDFRadioGroup) {
        const strVal = String(nextVal ?? "");
        if (strVal && field.getOptions().includes(strVal)) {
          field.select(strVal);
        } else if (!strVal) {
          field.clear();
        }
      } else if (field instanceof PDFOptionList) {
        const strVal = String(nextVal ?? "");
        if (strVal && field.getOptions().includes(strVal)) {
          field.select(strVal);
        }
      }
    } catch {
      // Continue saving remaining valid fields
    }
  }

  try {
    form.updateFieldAppearances(activeAppearanceFont);
  } catch {
    // Some PDFs use custom font dictionaries that already render appearances
  }

  if (flatten) {
    form.flatten();
  }

  doc.setProducer("Zero Frames");
  return doc.save({ useObjectStreams: true });
}

export interface OcrSearchablePageInput {
  imageBytes: Uint8Array;
  mimeType: "image/png" | "image/jpeg";
  widthPx: number;
  heightPx: number;
  words: {
    text: string;
    bbox: { x0: number; y0: number; x1: number; y1: number };
  }[];
}

/**
 * Builds a Searchable PDF by placing invisible selectable OCR word overlays
 * at their exact detected bounding boxes on top of each page scan (#11).
 */
export async function buildSearchablePdfFromOcr(
  pages: OcrSearchablePageInput[]
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error("At least one OCR page is required to build a searchable PDF.");
  }

  const doc = await PDFDocument.create();
  const helveticaFont = await doc.embedFont(StandardFonts.Helvetica);
  const allOcrText = pages
    .flatMap((p) => p.words.map((w) => w.text))
    .join(" ");
  const unicodeFont = containsNonWinAnsi(allOcrText)
    ? await embedUnicodeFontInDoc(doc, allOcrText)
    : null;
  const font = unicodeFont ?? helveticaFont;

  for (const pageInput of pages) {
    const embedded =
      pageInput.mimeType === "image/png"
        ? await doc.embedPng(pageInput.imageBytes)
        : await doc.embedJpg(pageInput.imageBytes);

    const scaleToPt =
      Math.max(pageInput.widthPx, pageInput.heightPx) > 1200
        ? 842 / Math.max(pageInput.widthPx, pageInput.heightPx)
        : 0.75;
    const pageW = Math.max(72, pageInput.widthPx * scaleToPt);
    const pageH = Math.max(72, pageInput.heightPx * scaleToPt);

    const page = doc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
    });

    for (const word of pageInput.words) {
      const clean = unicodeFont
        ? word.text.trim()
        : sanitizeWinAnsiText(word.text, helveticaFont).trim();
      if (!clean) continue;
      const boxH = Math.max(4, (word.bbox.y1 - word.bbox.y0) * scaleToPt);
      const fontSize = Math.max(4, Math.min(72, boxH * 0.85));
      const x = Math.max(0, Math.min(pageW - 4, word.bbox.x0 * scaleToPt));
      const y = Math.max(
        0,
        Math.min(pageH - fontSize, pageH - word.bbox.y1 * scaleToPt)
      );
      page.drawText(clean, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0, 0, 0),
        opacity: 0,
      });
    }
  }

  doc.setProducer("Zero Frames");
  doc.setSubject("OCR Searchable PDF");
  return doc.save({ useObjectStreams: true });
}

/**
 * Vector-Preserving PDF Image-Stream Compression (Remedy #5):
 * Enumerates indirect objects for embedded DCTDecode (JPEG) image streams and
 * recompresses ONLY those embedded raster streams while keeping all vector text,
 * fonts, vector paths, and hyperlinks 100% lossless and selectable.
 */
export async function compressPdfEmbeddedImagesOnly(
  pdfBytes: Uint8Array,
  reencodeJpeg: (
    jpegBytes: Uint8Array,
    width: number,
    height: number
  ) => Promise<{ bytes: Uint8Array; width: number; height: number } | null>
): Promise<{ bytes: Uint8Array; replacedImages: number }> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  let replacedImages = 0;

  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const dict = obj.dict;
    if (dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    if (dict.get(PDFName.of("Filter")) !== PDFName.of("DCTDecode")) continue;
    if (dict.has(PDFName.of("SMask"))) continue;

    const widthObj = dict.get(PDFName.of("Width"));
    const heightObj = dict.get(PDFName.of("Height"));
    const w = widthObj instanceof PDFNumber ? widthObj.asNumber() : 0;
    const h = heightObj instanceof PDFNumber ? heightObj.asNumber() : 0;

    const origContents = obj.contents;
    if (origContents.byteLength < 4096) continue;

    const next = await reencodeJpeg(origContents, w, h);
    if (!next || next.bytes.byteLength >= origContents.byteLength) continue;

    const nextDict = dict.clone(doc.context);
    nextDict.set(PDFName.of("Width"), doc.context.obj(next.width));
    nextDict.set(PDFName.of("Height"), doc.context.obj(next.height));
    nextDict.set(PDFName.of("Length"), doc.context.obj(next.bytes.byteLength));
    doc.context.assign(ref, PDFRawStream.of(nextDict, next.bytes));
    replacedImages += 1;
  }

  doc.setProducer("Zero Frames");
  const saved = await doc.save({ useObjectStreams: true });
  return { bytes: saved, replacedImages };
}
