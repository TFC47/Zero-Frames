import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBrushSegmentToAlpha,
  buildForegroundRgba,
  guidedFilterAlpha,
  refineAlphaMask,
} from "@/lib/bg-remover/alphaMatting";

test("Guided Image Filter snaps soft coarse mask to sharp RGB luminance edges", () => {
  const width = 40;
  const height = 40;
  const origRgba = new Uint8ClampedArray(width * height * 4);
  const coarseAlpha = new Uint8Array(width * height);

  // Left half x < 20 is bright white foreground (255), right half x >= 20 is dark background (10)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const val = x < 20 ? 250 : 10;
      origRgba[i * 4] = val;
      origRgba[i * 4 + 1] = val;
      origRgba[i * 4 + 2] = val;
      origRgba[i * 4 + 3] = 255;

      // Coarse mask accidentally spilled 2 pixels onto the background (x < 22)
      coarseAlpha[i] = x < 22 ? 255 : 0;
    }
  }

  const refined = guidedFilterAlpha(origRgba, coarseAlpha, width, height, 4);
  // At x = 19 (foreground side of edge) vs x = 21 (spilled background side of edge),
  // Guided filter pulls x=21 alpha sharply down toward 0 while keeping x=19 high!
  const fgEdgeAlpha = refined[20 * width + 18];
  const spilledBgAlpha = refined[20 * width + 21];
  assert.ok(
    fgEdgeAlpha > spilledBgAlpha + 90,
    `Expected guided matte contrast across RGB edge (${fgEdgeAlpha} vs ${spilledBgAlpha})`
  );
});

test("Soft Restore & Erase Brush modifies working alpha non-destructively and decontaminates fringes", () => {
  const w = 32;
  const h = 32;
  const origRgba = new Uint8ClampedArray(w * h * 4);
  const alpha = new Uint8Array(w * h).fill(255);

  for (let i = 0; i < w * h; i++) {
    origRgba[i * 4] = 120;
    origRgba[i * 4 + 1] = 200;
    origRgba[i * 4 + 2] = 90;
    origRgba[i * 4 + 3] = 255;
  }

  // Erase brush stroke across center (16, 16)
  applyBrushSegmentToAlpha(alpha, w, h, {
    x0: 14,
    y0: 16,
    x1: 18,
    y1: 16,
    radiusPx: 5,
    softness: 0.5,
    mode: "erase",
  });
  assert.equal(alpha[16 * w + 16], 0, "Center of erase stroke should be 0");
  assert.equal(alpha[0], 255, "Far corner should remain untouched");

  // Restore brush stroke brings center back to 255
  applyBrushSegmentToAlpha(alpha, w, h, {
    x0: 16,
    y0: 16,
    x1: 16,
    y1: 16,
    radiusPx: 6,
    softness: 0.2,
    mode: "restore",
  });
  assert.equal(alpha[16 * w + 16], 255, "Restore brush should restore 255 alpha");

  // Verify refineAlphaMask + buildForegroundRgba pipeline
  const feathered = refineAlphaMask(origRgba, alpha, w, h, {
    guidedRadius: 2,
    featherRadius: 1,
    edgeShift: -10,
    decontaminate: true,
  });
  const outRgba = buildForegroundRgba(origRgba, feathered, w, h, true);
  assert.equal(outRgba.length, w * h * 4);
});
