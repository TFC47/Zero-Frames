import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { solveTargetByteBudget } from "@/lib/image/targetSizeSolver";
import { computeAlphaBoundingBox } from "@/lib/bg-remover/alphaMatting";
import { applyEdgePreservingSharpen } from "@/lib/image/upscalerClient";
import {
  buildMediaFfmpegArgs,
  computeBitrateForTargetBytes,
} from "@/lib/ffmpeg/commandBuilder";
import {
  buildSearchablePdfFromOcr,
  extractPdfFormFields,
  fillPdfFormFields,
} from "@/lib/pdf/pdfEngine";
import { computePixelDiffMap, computeWordDiff } from "@/lib/pdf/pdfDiff";
import { optimizeSvgMarkup } from "@/lib/svg/svgOptimizer";

test("solveTargetByteBudget converges under target bytes via binary quality + scale search (#6)", async () => {
  const result = await solveTargetByteBudget<string>({
    targetBytes: 50_000,
    allowDownscale: true,
    encodeAt: async ({ quality, scale }) => {
      const bytes = Math.round((110_000 * quality * scale * scale) + 5_000);
      return {
        artifact: `q=${quality},s=${scale}`,
        bytes,
      };
    },
  });

  assert.equal(result.metBudget, true);
  assert.ok(result.bytes <= 50_000);
  assert.ok(result.attempts >= 2 && result.attempts <= 8);
});

test("computeAlphaBoundingBox locates non-transparent subject extents accurately (#7)", () => {
  const w = 10;
  const h = 10;
  const alpha = new Uint8ClampedArray(w * h);
  // Paint rectangle from (2,3) to (7,8)
  for (let y = 3; y <= 8; y++) {
    for (let x = 2; x <= 7; x++) {
      alpha[y * w + x] = 220;
    }
  }
  const bbox = computeAlphaBoundingBox(alpha, w, h, 20);
  assert.equal(bbox.empty, false);
  assert.equal(bbox.minX, 2);
  assert.equal(bbox.maxX, 7);
  assert.equal(bbox.minY, 3);
  assert.equal(bbox.maxY, 8);
  assert.equal(bbox.width, 6);
  assert.equal(bbox.height, 6);

  const emptyBox = computeAlphaBoundingBox(new Uint8ClampedArray(w * h), w, h);
  assert.equal(emptyBox.empty, true);
});

test("applyEdgePreservingSharpen enhances edges cleanly within valid RGBA bounds (#8)", () => {
  const w = 5;
  const h = 5;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const val = x >= 2 ? 200 : 40;
      rgba[i] = val;
      rgba[i + 1] = val;
      rgba[i + 2] = val;
      rgba[i + 3] = 255;
    }
  }
  const out = applyEdgePreservingSharpen(rgba, w, h, {
    sharpenAmount: 0.6,
    denoiseStrength: 0.3,
  });
  assert.equal(out.length, rgba.length);
  // Alpha channel preserved
  assert.equal(out[3], 255);
  // Crisp edge transition preserved/boosted on column x=2 vs x=1
  assert.ok(out[(2 * w + 2) * 4] > out[(2 * w + 1) * 4]);
});

test("computeBitrateForTargetBytes & buildMediaFfmpegArgs include denoise, trim, fades, aspect & crop (#6, #9, #10)", () => {
  const budget = computeBitrateForTargetBytes({
    targetBytes: 8 * 1024 * 1024,
    durationSec: 20,
    audioBitrateKbps: 128,
    hasAudio: true,
  });
  assert.ok(budget.videoBitrateKbps > 2000);
  assert.ok(budget.videoBitrateArg.endsWith("k"));

  const args = buildMediaFfmpegArgs("in.mp4", "out.mp4", {
    targetFormat: "mp4",
    startTime: 2.5,
    endTime: 12.5,
    aspectPreset: "9:16",
    voiceDenoise: true,
    audioFadeInSec: 1.0,
    audioFadeOutSec: 1.5,
    videoBitrate: budget.videoBitrateArg,
    audioBitrate: budget.audioBitrateArg,
  });

  assert.ok(args.includes("-ss"));
  assert.ok(args.includes("2.50"));
  assert.ok(args.includes("-t"));
  assert.ok(args.includes("10.00"));
  const vfIdx = args.indexOf("-vf");
  assert.ok(vfIdx !== -1 && args[vfIdx + 1].includes("crop="));
  const afIdx = args.indexOf("-af");
  assert.ok(
    afIdx !== -1 &&
      args[afIdx + 1].includes("highpass=f=80") &&
      args[afIdx + 1].includes("afftdn=nf=-25") &&
      args[afIdx + 1].includes("loudnorm") &&
      args[afIdx + 1].includes("afade=t=in") &&
      args[afIdx + 1].includes("afade=t=out")
  );

  // Explicit pixel crop overrides aspect preset
  const cropArgs = buildMediaFfmpegArgs("in.mp4", "out.mp4", {
    targetFormat: "mp4",
    crop: { x: 10, y: 20, width: 640, height: 360 },
  });
  const cropVf = cropArgs[cropArgs.indexOf("-vf") + 1];
  assert.ok(cropVf.includes("crop=640:360:10:20"));
});

test("extractPdfFormFields & fillPdfFormFields round-trip AcroForm text, checkbox & dropdown (#13)", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const form = doc.getForm();
  const nameField = form.createTextField("full_name");
  nameField.setText("Initial");
  nameField.addToPage(page, { x: 40, y: 300, width: 200, height: 24 });

  const agreeBox = form.createCheckBox("agree_terms");
  agreeBox.addToPage(page, { x: 40, y: 250, width: 20, height: 20 });

  const roleDropdown = form.createDropdown("role");
  roleDropdown.addOptions(["Developer", "Designer"]);
  roleDropdown.select("Developer");
  roleDropdown.addToPage(page, { x: 40, y: 200, width: 140, height: 24 });

  const rawBytes = await doc.save();
  const detected = await extractPdfFormFields(rawBytes);
  assert.equal(detected.length, 3);
  assert.deepEqual(
    detected.map((d) => ({ name: d.name, kind: d.kind })),
    [
      { name: "full_name", kind: "text" },
      { name: "agree_terms", kind: "checkbox" },
      { name: "role", kind: "dropdown" },
    ]
  );

  const filledBytes = await fillPdfFormFields(
    rawBytes,
    {
      full_name: "Ada Lovelace",
      agree_terms: true,
      role: "Designer",
    },
    false
  );
  const reloaded = await extractPdfFormFields(filledBytes);
  assert.equal(reloaded.find((f) => f.name === "full_name")?.value, "Ada Lovelace");
  assert.equal(reloaded.find((f) => f.name === "agree_terms")?.value, true);
  assert.equal(reloaded.find((f) => f.name === "role")?.value, "Designer");

  const flattenedBytes = await fillPdfFormFields(
    rawBytes,
    { full_name: "Ada Lovelace" },
    true
  );
  const afterFlatten = await extractPdfFormFields(flattenedBytes);
  assert.equal(afterFlatten.length, 0);
});

test("buildSearchablePdfFromOcr embeds image + invisible text layer into valid PDF (#11)", async () => {
  // 1x1 transparent PNG
  const minimalPngBase64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const pngBytes = new Uint8Array(Buffer.from(minimalPngBase64, "base64"));

  const outPdfBytes = await buildSearchablePdfFromOcr([
    {
      imageBytes: pngBytes,
      mimeType: "image/png",
      widthPx: 800,
      heightPx: 1000,
      words: [
        { text: "Zero", bbox: { x0: 40, y0: 40, x1: 120, y1: 72 } },
        { text: "Frames", bbox: { x0: 130, y0: 40, x1: 230, y1: 72 } },
      ],
    },
  ]);

  const loaded = await PDFDocument.load(outPdfBytes);
  assert.equal(loaded.getPageCount(), 1);
});

test("computeWordDiff & computePixelDiffMap detect text and pixel changes accurately (#14)", () => {
  const wordDiff = computeWordDiff(
    "Zero Frames processes local files fast",
    "Zero Frames processes private media fast"
  );
  assert.equal(wordDiff.removedCount, 2); // local, files
  assert.equal(wordDiff.addedCount, 2); // private, media
  assert.equal(wordDiff.unchangedCount, 4);
  assert.ok(wordDiff.similarityPercent > 40 && wordDiff.similarityPercent < 70);

  const w = 4;
  const h = 4;
  const left = new Uint8ClampedArray(w * h * 4).fill(255);
  const right = new Uint8ClampedArray(w * h * 4).fill(255);
  // Modify bottom-right 2x2 quad to black
  for (let y = 2; y < 4; y++) {
    for (let x = 2; x < 4; x++) {
      const idx = (y * w + x) * 4;
      right[idx] = 0;
      right[idx + 1] = 0;
      right[idx + 2] = 0;
    }
  }
  const pixDiff = computePixelDiffMap(left, right, w, h, 20);
  assert.equal(pixDiff.changedPixels, 4);
  assert.equal(pixDiff.changedPercent, 25);
  // Changed pixel highlighted in Cyan (#22D3EE -> 34, 211, 238)
  const changedIdx = (2 * w + 2) * 4;
  assert.equal(pixDiff.diffRgba[changedIdx], 34);
  assert.equal(pixDiff.diffRgba[changedIdx + 1], 211);
  assert.equal(pixDiff.diffRgba[changedIdx + 2], 238);
});

test("optimizeSvgMarkup removes comments/metadata, rounds decimals & shrinks bytes (#18)", () => {
  const dirty = `<?xml version="1.0" encoding="UTF-8"?>
  <!-- Inkscape Export -->
  <svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 100 100" width="100" height="100">
    <metadata><rdf:RDF></rdf:RDF></metadata>
    <g id="empty"></g>
    <path inkscape:label="logo" d="M 10.123456 20.987654 L 80.500001 90.0001" />
  </svg>`;

  const res = optimizeSvgMarkup(dirty, {
    roundDecimals: 2,
    removeDimensions: true,
  });

  assert.equal(res.hasViewBox, true);
  assert.ok(!res.optimizedSvg.includes("Inkscape Export"));
  assert.ok(!res.optimizedSvg.includes("<metadata>"));
  assert.ok(!res.optimizedSvg.includes("inkscape:label"));
  assert.ok(!res.optimizedSvg.includes('width="100"'));
  assert.ok(res.optimizedSvg.includes("10.12"));
  assert.ok(res.optimizedBytes < res.originalBytes);
  assert.ok(res.savedPercent > 30);
});
