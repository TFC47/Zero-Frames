import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import {
  buildEditedPdf,
  convertImagesToPdf,
  parsePageRanges,
  replacePagesWithRasterizedBitmaps,
  splitPdfIntoSinglePages,
  type EditablePdfPage,
} from "@/lib/pdf/pdfEngine";
import {
  formatPdfLoadError,
  validatePdfBytes,
} from "@/lib/pdf/pdfValidation";

async function makeSamplePdf(pageCount: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setAuthor("OriginalAuthor");
  for (let i = 0; i < pageCount; i++) {
    const p = doc.addPage([400, 600]);
    p.drawText(`${label} Page ${i + 1}`, { x: 40, y: 540, size: 18 });
  }
  return doc.save();
}

test("parsePageRanges validates and deduplicates complex page range expressions", () => {
  assert.deepEqual(parsePageRanges("1-3, 5, 2", 6), [0, 1, 2, 4]);
  assert.throws(() => parsePageRanges("1-9", 5), /Invalid range/);
  assert.throws(() => parsePageRanges("0", 5), /Invalid page/);
});

test("PDF Engine merges, reorders, rotates, deletes, annotates (text/draw/highlight/signature/redact), and splits", async () => {
  const pdfA = await makeSamplePdf(3, "DocA");
  const pdfB = await makeSamplePdf(2, "DocB");

  const sources = new Map<string, Uint8Array>([
    ["docA", pdfA],
    ["docB", pdfB],
  ]);

  const sigPng = new Uint8Array(
    await sharp({
      create: {
        width: 120,
        height: 40,
        channels: 4,
        background: { r: 20, g: 40, b: 180, alpha: 0.9 },
      },
    })
      .png()
      .toBuffer()
  );

  // Merge DocB page 2 + DocA page 1 (rotated 90 deg CW with overlays) + DocA page 3 (deleted DocA page 2 & DocB page 1)
  const pages: EditablePdfPage[] = [
    {
      id: "p1",
      sourceDocId: "docB",
      sourceDocName: "B.pdf",
      sourcePageIndex: 1,
      addedRotation: 0,
      annotations: [],
    },
    {
      id: "p2",
      sourceDocId: "docA",
      sourceDocName: "A.pdf",
      sourcePageIndex: 0,
      addedRotation: 90,
      annotations: [
        {
          id: "t1",
          kind: "text",
          nx: 0.1,
          ny: 0.15,
          text: "CONFIDENTIAL STAMP",
          fontSize: 18,
          fontFamily: "helvetica",
          bold: true,
          color: "#dc2626",
        },
        {
          id: "h1",
          kind: "highlight",
          nx: 0.1,
          ny: 0.3,
          nw: 0.4,
          nh: 0.06,
          color: "#facc15",
        },
        {
          id: "r1",
          kind: "redact",
          nx: 0.1,
          ny: 0.5,
          nw: 0.35,
          nh: 0.08,
          color: "#000000",
        },
        {
          id: "d1",
          kind: "draw",
          points: [
            { nx: 0.2, ny: 0.7 },
            { nx: 0.35, ny: 0.75 },
            { nx: 0.5, ny: 0.72 },
          ],
          color: "#10b981",
          strokeWidth: 2.5,
        },
        {
          id: "s1",
          kind: "signature",
          nx: 0.55,
          ny: 0.8,
          nw: 0.3,
          nh: 0.1,
          imageBytes: sigPng,
          mimeType: "image/png",
        },
      ],
    },
    {
      id: "p3",
      sourceDocId: "docA",
      sourceDocName: "A.pdf",
      sourcePageIndex: 2,
      addedRotation: 180,
      annotations: [],
    },
  ];

  const mergedBytes = await buildEditedPdf(sources, pages, {
    stripMetadata: true,
    useObjectStreams: true,
  });

  const checkDoc = await PDFDocument.load(mergedBytes);
  assert.equal(checkDoc.getPageCount(), 3);
  assert.equal(checkDoc.getAuthor(), "");

  // Page 2 was rotated 90 deg from 400x600 -> upright visual dimensions 600x400
  const p2Size = checkDoc.getPage(1).getSize();
  assert.equal(Math.round(p2Size.width), 600);
  assert.equal(Math.round(p2Size.height), 400);

  // Split into individual PDFs
  const split = await splitPdfIntoSinglePages(sources, pages);
  assert.equal(split.length, 3);
  const firstSplitDoc = await PDFDocument.load(split[0].bytes);
  assert.equal(firstSplitDoc.getPageCount(), 1);
});

test("convertImagesToPdf builds multi-page A4 and Fit-to-Image PDFs", async () => {
  const img1 = new Uint8Array(
    await sharp({
      create: { width: 300, height: 200, channels: 3, background: "#3b82f6" },
    })
      .jpeg()
      .toBuffer()
  );
  const img2 = new Uint8Array(
    await sharp({
      create: { width: 240, height: 320, channels: 4, background: "#10b981" },
    })
      .png()
      .toBuffer()
  );

  const a4Pdf = await convertImagesToPdf(
    [
      { bytes: img1, mimeType: "image/jpeg" },
      { bytes: img2, mimeType: "image/png" },
    ],
    { pageSize: "a4", orientation: "portrait", marginPt: 20 }
  );
  const loaded = await PDFDocument.load(a4Pdf);
  assert.equal(loaded.getPageCount(), 2);
  assert.equal(Math.round(loaded.getPage(0).getWidth()), 595);
});

test("PDF Engine sanitizes non-WinAnsi Unicode text without crashing and selectively flattens redacted pages", async () => {
  const basePdf = await makeSamplePdf(2, "SecDoc");
  const sources = new Map<string, Uint8Array>([["sec", basePdf]]);

  const pages: EditablePdfPage[] = [
    {
      id: "p1",
      sourceDocId: "sec",
      sourceDocName: "sec.pdf",
      sourcePageIndex: 0,
      addedRotation: 0,
      annotations: [
        {
          id: "u1",
          kind: "text",
          nx: 0.1,
          ny: 0.2,
          text: "Smart “Quotes” — Arrow → Emoji 🚀 Done…",
          fontSize: 14,
          fontFamily: "helvetica",
          color: "#000000",
        },
      ],
    },
    {
      id: "p2",
      sourceDocId: "sec",
      sourceDocName: "sec.pdf",
      sourcePageIndex: 1,
      addedRotation: 0,
      annotations: [],
    },
  ];

  const edited = await buildEditedPdf(sources, pages);
  assert.ok(edited.byteLength > 200);

  const flatJpg = new Uint8Array(
    await sharp({
      create: { width: 400, height: 600, channels: 3, background: "#000000" },
    })
      .jpeg()
      .toBuffer()
  );

  const selectivelyFlattened = await replacePagesWithRasterizedBitmaps(
    edited,
    new Map([[0, { jpegBytes: flatJpg, widthPt: 400, heightPt: 600 }]])
  );
  const check = await PDFDocument.load(selectivelyFlattened);
  assert.equal(check.getPageCount(), 2);
});

test("PDF validation rejects 0-byte files, renamed non-PDF files, and formats encrypted PDF errors cleanly", () => {
  assert.throws(
    () => validatePdfBytes(new Uint8Array(0), "empty.pdf"),
    /empty \(0 bytes\)/i
  );

  const fakeTxtAsPdf = new TextEncoder().encode("This is plain text renamed to .pdf");
  assert.throws(
    () => validatePdfBytes(fakeTxtAsPdf, "notes.pdf"),
    /%PDF-/
  );

  assert.doesNotThrow(() =>
    validatePdfBytes(new TextEncoder().encode("%PDF-1.7\n1 0 obj\n"), "valid.pdf")
  );

  const pwErr = formatPdfLoadError(
    { name: "PasswordException", message: "No password given" },
    "bank.pdf"
  );
  assert.match(pwErr.message, /password-protected or encrypted/i);
  assert.match(pwErr.message, /bank\.pdf/);

  const corruptErr = formatPdfLoadError(
    new Error("InvalidPDFException: Invalid PDF structure"),
    "broken.pdf"
  );
  assert.match(corruptErr.message, /corrupted or is not a valid PDF/i);
});
