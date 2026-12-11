import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import { decodeTiffToRgba, encodeRgbaToTiff } from "@/lib/image/bmpIcoCodec";
import {
  buildMediaFfmpegArgs,
  canUseLosslessStreamCopy,
} from "@/lib/ffmpeg/commandBuilder";
import { containsNonWinAnsi } from "@/lib/pdf/unicodeFontLoader";
import {
  buildEditedPdf,
  compressPdfEmbeddedImagesOnly,
  fillPdfFormFields,
} from "@/lib/pdf/pdfEngine";
import { upscaleRgbaTiledDetail } from "@/lib/image/upscalerClient";
import { extractStructuredInvoice, invoicesToCsv } from "@/lib/ocr/invoiceExtractor";
import {
  detectPiiInText,
  scanPdfTextItemsForPii,
} from "@/lib/pdf/piiDetector";
import {
  assertPipelineStepInput,
} from "@/lib/pipeline/pipelineEngine";
import {
  decodeRecipeShareToken,
  encodeRecipeShareToken,
} from "@/lib/pipeline/recipeShareCodec";
import {
  ensureSvgExplicitDimensions,
  optimizeSvgMarkup,
} from "@/lib/svg/svgOptimizer";
import { TOOL_LANDING_CATALOG } from "@/lib/seo/toolLandingCatalog";
import { TOP_LEVEL_TOOL_ROUTES } from "@/lib/seo/topLevelRoutes";
import { detectBrowserCapabilities } from "@/lib/runtime/deviceProfile";
import { computeTargetDimensions } from "@/lib/media/webcodecsTranscoder";

test("decodeTiffToRgba round-trips uncompressed RGBA TIFF produced by encodeRgbaToTiff (Remedy #3)", async () => {
  const w = 6;
  const h = 4;
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = (i * 17) & 0xff;
    rgba[i * 4 + 1] = 120;
    rgba[i * 4 + 2] = 240;
    rgba[i * 4 + 3] = 255;
  }
  const tiffBytes = encodeRgbaToTiff(rgba, w, h);
  const decoded = await decodeTiffToRgba(tiffBytes);
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  assert.deepEqual(Array.from(decoded.rgba), Array.from(rgba));
});

test("canUseLosslessStreamCopy & buildMediaFfmpegArgs emit -c copy fast-path (Remedy #7)", () => {
  assert.equal(
    canUseLosslessStreamCopy("mkv", {
      targetFormat: "mp4",
      startTime: 2,
      endTime: 10,
    }),
    true
  );
  assert.equal(
    canUseLosslessStreamCopy("mkv", {
      targetFormat: "mp4",
      aspectPreset: "9:16",
    }),
    false
  );

  const args = buildMediaFfmpegArgs("in.mkv", "out.mp4", {
    targetFormat: "mp4",
    startTime: 3,
    endTime: 12,
    streamCopy: true,
  });
  assert.ok(args.includes("-c") && args.includes("copy"));
  assert.ok(args.includes("-movflags") && args.includes("+faststart"));
});

test("Unicode Noto Sans embedding renders Tamil, Hindi & Arabic text inside PDFs cleanly (Remedy #8)", async () => {
  assert.equal(containsNonWinAnsi("Hello World"), false);
  assert.equal(containsNonWinAnsi("வணக்கம் Zero-Frames"), true);

  const baseDoc = await PDFDocument.create();
  baseDoc.addPage([400, 400]);
  const form = baseDoc.getForm();
  const f = form.createTextField("greeting");
  f.addToPage(baseDoc.getPage(0), { x: 40, y: 200, width: 220, height: 24 });
  const baseBytes = await baseDoc.save();

  const docsMap = new Map<string, Uint8Array>([["doc1", baseBytes]]);
  const editedBytes = await buildEditedPdf(docsMap, [
    {
      id: "p1",
      sourceDocId: "doc1",
      sourceDocName: "base.pdf",
      sourcePageIndex: 0,
      addedRotation: 0,
      annotations: [
        {
          id: "t1",
          kind: "text",
          nx: 0.1,
          ny: 0.1,
          text: "வணக்கம் • नमस्ते • مرحبا",
          fontSize: 16,
          fontFamily: "helvetica",
          color: "#000000",
        },
      ],
    },
  ]);

  const reloaded = await PDFDocument.load(editedBytes);
  assert.equal(reloaded.getPageCount(), 1);

  const filledUnicode = await fillPdfFormFields(
    baseBytes,
    { greeting: "தமிழ் படிவம்" },
    true
  );
  assert.ok(filledUnicode.byteLength > baseBytes.byteLength);
});

test("compressPdfEmbeddedImagesOnly shrinks embedded DCTDecode streams while preserving vector PDF (Remedy #5)", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([400, 400]);
  // Create a synthetic indirect DCTDecode image stream larger than 4096 bytes
  const fakeJpeg = new Uint8Array(6000).fill(0xab);
  const imgDict = doc.context.obj({
    Type: PDFName.of("XObject"),
    Subtype: PDFName.of("Image"),
    Width: PDFNumber.of(800),
    Height: PDFNumber.of(600),
    Filter: PDFName.of("DCTDecode"),
  });
  const stream = PDFRawStream.of(imgDict, fakeJpeg);
  const imgRef = doc.context.register(stream);
  doc.getPage(0).node.set(PDFName.of("Resources"), doc.context.obj({ XObject: { Im1: imgRef } }));
  const inputBytes = await doc.save();

  const res = await compressPdfEmbeddedImagesOnly(inputBytes, async () => ({
    bytes: new Uint8Array(1200).fill(0xcd),
    width: 400,
    height: 300,
  }));

  assert.equal(res.replacedImages, 1);
  assert.ok(res.bytes.byteLength < inputBytes.byteLength);

  const verified = await PDFDocument.load(res.bytes);
  const replacedObj = verified.context.lookup(imgRef);
  assert.ok(replacedObj instanceof PDFRawStream);
  assert.equal(replacedObj.contents.byteLength, 1200);
});

test("upscaleRgbaTiledDetail upscales RGBA buffers in overlapping 256px tiles (Remedy #9)", () => {
  const w = 18;
  const h = 14;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    src[i * 4] = i % 2 === 0 ? 30 : 220;
    src[i * 4 + 1] = 100;
    src[i * 4 + 2] = 180;
    src[i * 4 + 3] = 255;
  }

  let lastPct = 0;
  const out = upscaleRgbaTiledDetail(src, w, h, 2, {
    tileSize: 64,
    onProgress: (p) => {
      lastPct = p;
    },
  });
  assert.equal(out.width, w * 2);
  assert.equal(out.height, h * 2);
  assert.equal(out.rgba.length, w * 2 * h * 2 * 4);
  assert.equal(out.rgba[3], 255);
  assert.equal(lastPct, 100);
});

test("extractStructuredInvoice & invoicesToCsv parse invoices into Excel CSV cleanly (Feature #4)", () => {
  const sample = `
    NXT APEX TECHNOLOGIES PVT LTD
    GSTIN: 29ABCDE1234F1Z5
    Email: billing@nxtapex.example.com
    Invoice No: INV-2026-089
    Invoice Date: 2026-12-01
    Due Date: 2026-12-15
    Subtotal: ₹10,000.00
    GST (18%): ₹1,800.00
    Grand Total: ₹11,800.00
  `;
  const rec = extractStructuredInvoice(sample, "december_bill.pdf");
  assert.equal(rec.docKind, "Invoice");
  assert.equal(rec.invoiceNumber, "INV-2026-089");
  assert.equal(rec.date, "2026-12-01");
  assert.equal(rec.dueDate, "2026-12-15");
  assert.equal(rec.currency, "INR");
  assert.equal(rec.subtotal, "10000.00");
  assert.equal(rec.tax, "1800.00");
  assert.equal(rec.total, "11800.00");
  assert.equal(rec.taxId, "29ABCDE1234F1Z5");
  assert.equal(rec.email, "billing@nxtapex.example.com");

  const csv = invoicesToCsv([rec]);
  assert.ok(csv.startsWith("\uFEFFfilename,docKind,vendor"));
  assert.ok(csv.includes("INV-2026-089"));
});

test("detectPiiInText & scanPdfTextItemsForPii detect sensitive fields accurately (Feature #6)", () => {
  const hits = detectPiiInText(
    "Contact jane@example.com or +1 415-555-0199 SSN 123-45-6789 PAN ABCDE1234F Card 4111-1111-1111-1111 BadCard 4111-1111-1111-1112"
  );
  const categories = new Set(hits.map((h) => h.category));
  assert.ok(categories.has("email"));
  assert.ok(categories.has("phone"));
  assert.ok(categories.has("ssn"));
  assert.ok(categories.has("pan"));
  assert.ok(categories.has("card"));
  assert.ok(!hits.some((h) => h.value.includes("1112"))); // Fails Luhn check

  const boxes = scanPdfTextItemsForPii(
    [
      {
        str: "Email: security@example.org",
        transform: [12, 0, 0, 12, 50, 700],
        width: 180,
        height: 12,
      },
    ],
    612,
    792
  );
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].category, "email");
  assert.ok(boxes[0].nx > 0 && boxes[0].nx < 0.5);
  assert.ok(boxes[0].ny > 0 && boxes[0].ny < 0.25);
});

test("encodeRecipeShareToken & decodeRecipeShareToken round-trip URL tokens safely (Feature #7)", () => {
  const token = encodeRecipeShareToken({
    id: "custom_1",
    name: "Agency Delivery Pack",
    description: "Resize 1600 -> WebP <200KB",
    steps: [
      { id: "s1", type: "image-resize", widthPx: 1600 },
      { id: "s2", type: "image-target-budget", format: "webp", maxKb: 200 },
    ],
  });
  assert.ok(/^[A-Za-z0-9_-]+$/.test(token));

  const decoded = decodeRecipeShareToken(token);
  assert.ok(decoded !== null);
  assert.equal(decoded!.name, "Agency Delivery Pack");
  assert.equal(decoded!.steps.length, 2);
  assert.equal(decodeRecipeShareToken("not-valid-base64!!!"), null);
});

test("TOOL_LANDING_CATALOG defines unique valid SEO routes (Feature #1)", () => {
  assert.equal(TOOL_LANDING_CATALOG.length, 36);
  const slugs = new Set(TOOL_LANDING_CATALOG.map((e) => e.slug));
  assert.equal(slugs.size, 36);
  for (const entry of TOOL_LANDING_CATALOG) {
    assert.ok(entry.h1.length > 10);
    assert.ok(entry.faqs.length >= 1);
  }
});

test("scanPdfTextItemsForPii accurately maps rotated viewport transforms", () => {
  // Simulate a 612x792 page rotated 90deg clockwise (viewport size 792x612):
  // PDF.js viewport transform for 90deg CW: [0, 1, 1, 0, 0, 0]
  const boxes = scanPdfTextItemsForPii(
    [
      {
        str: "Contact: privacy@nxtapex.dev",
        transform: [12, 0, 0, 12, 50, 700],
        width: 240,
        height: 12,
      },
    ],
    792,
    612,
    undefined,
    [0, 1, 1, 0, 0, 0]
  );
  assert.equal(boxes.length, 1);
  // x mapped from y (~700 / 792 = 0.88), y mapped from x (> 50 / 612)
  assert.ok(boxes[0].nx > 0.8);
  assert.ok(boxes[0].ny > 0.08 && boxes[0].ny < 0.55);
});

test("ensureSvgExplicitDimensions injects aspect-preserved pixel dimensions and supports single quotes", () => {
  const opt = optimizeSvgMarkup("<svg viewBox='0 0 128 64' width='128' height='64'><rect width='128' height='64'/></svg>", {
    removeDimensions: true,
  });
  assert.equal(opt.hasViewBox, true);
  assert.equal(/<svg\b[^>]*\bwidth=/.test(opt.optimizedSvg), false);
  assert.equal(/<rect\b[^>]*\bwidth='128'/.test(opt.optimizedSvg), true);

  const sized = ensureSvgExplicitDimensions(opt.optimizedSvg, 512);
  assert.match(sized, /<svg\b[^>]*width="512"/);
  assert.match(sized, /<svg\b[^>]*height="256"/);
});

test("decodeTiffToRgba supports 16-bit samples and rejects CMYK cleanly", async () => {
  // Build minimal valid 16-bit LE uncompressed RGB 1x1 TIFF: [0xAB00, 0x3400, 0xFF00] -> RGB [0xAB, 0x34, 0xFF]
  const buf = new Uint8Array(128);
  const view = new DataView(buf.buffer);
  buf[0] = 0x49;
  buf[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true); // IFD at 8
  const entries = [
    [256, 4, 1, 1], // Width = 1
    [257, 4, 1, 1], // Height = 1
    [258, 3, 1, 16], // BitsPerSample = 16
    [259, 3, 1, 1], // Compression = 1
    [262, 3, 1, 2], // Photometric = 2 (RGB)
    [273, 4, 1, 110], // StripOffset = 110
    [277, 3, 1, 3], // SamplesPerPixel = 3
    [279, 4, 1, 6], // StripByteCounts = 6
  ];
  view.setUint16(8, entries.length, true);
  entries.forEach(([tag, type, count, val], idx) => {
    const off = 10 + idx * 12;
    view.setUint16(off, tag, true);
    view.setUint16(off + 2, type, true);
    view.setUint32(off + 4, count, true);
    view.setUint32(off + 8, val, true);
  });
  view.setUint16(110, 0xab12, true);
  view.setUint16(112, 0x3456, true);
  view.setUint16(114, 0xff00, true);

  const decoded = await decodeTiffToRgba(buf);
  assert.equal(decoded.width, 1);
  assert.equal(decoded.height, 1);
  assert.deepEqual(Array.from(decoded.rgba), [0xab, 0x34, 0xff, 255]);

  // Patch Photometric to 5 (CMYK) -> expects clean rejection
  const photoOff = 10 + 4 * 12 + 8;
  view.setUint32(photoOff, 5, true);
  await assert.rejects(() => decodeTiffToRgba(buf), /CMYK TIFF images are not supported/);
});

test("assertPipelineStepInput rejects mismatched file types cleanly", () => {
  assert.throws(
    () =>
      assertPipelineStepInput(
        { name: "photo.png", type: "image/png" },
        { id: "s1", type: "pdf-to-images", format: "png", scale: 2 }
      ),
    /requires a \.pdf file/
  );
  assert.throws(
    () =>
      assertPipelineStepInput(
        { name: "photo.png", type: "image/png" },
        { id: "s2", type: "svg-optimize" }
      ),
    /requires a \.svg file/
  );
  assert.throws(
    () =>
      assertPipelineStepInput(
        { name: "contract.pdf", type: "application/pdf" },
        { id: "s3", type: "image-resize", widthPx: 1200 }
      ),
    /requires an image file/
  );
});

test("TOP_LEVEL_TOOL_ROUTES and detectBrowserCapabilities provide unique routes and safe SSR defaults", () => {
  const slugs = new Set(TOP_LEVEL_TOOL_ROUTES.map((r) => r.slug));
  assert.equal(slugs.size, TOP_LEVEL_TOOL_ROUTES.length);
  for (const required of [
    "image-converter",
    "merge-pdf",
    "remove-background",
    "pdf-to-image",
    "ocr",
  ]) {
    assert.ok(slugs.has(required), `Missing route /${required}`);
  }

  const caps = detectBrowserCapabilities();
  assert.equal(caps.wasmSupported, true);
  assert.equal(caps.hasFallbackNotice, false);
});

test("computeTargetDimensions preserves aspect ratio on height-only scaling and clamps crop", () => {
  const scaled = computeTargetDimensions(1920, 1080, { height: 720 });
  assert.equal(scaled.dw, 1280);
  assert.equal(scaled.dh, 720);

  const cropped = computeTargetDimensions(1000, 500, {
    cropNormalized: { x: 80, y: 80, width: 50, height: 50 },
  });
  assert.equal(cropped.sx + cropped.sw <= 1000, true);
  assert.equal(cropped.sy + cropped.sh <= 500, true);
});

test("vercel.json configures COOP/COEP credentialless and CORP headers for WASM/SharedArrayBuffer", () => {
  const raw = fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8");
  const cfg = JSON.parse(raw) as {
    headers: Array<{
      source: string;
      headers: Array<{ key: string; value: string }>;
    }>;
  };
  const globalRule = cfg.headers.find((r) => r.source === "/(.*)");
  assert.ok(globalRule, "Missing global /(.*) header rule");
  assert.equal(
    globalRule.headers.find((h) => h.key === "Cross-Origin-Embedder-Policy")?.value,
    "credentialless"
  );
  assert.equal(
    globalRule.headers.find((h) => h.key === "Cross-Origin-Opener-Policy")?.value,
    "same-origin"
  );

  const vendorRule = cfg.headers.find((r) => r.source === "/vendor/(.*)");
  assert.ok(vendorRule, "Missing /vendor/(.*) CORS/CORP header rule");
  assert.equal(
    vendorRule.headers.find((h) => h.key === "Cross-Origin-Resource-Policy")?.value,
    "cross-origin"
  );
});
