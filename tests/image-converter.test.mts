import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  convertImageBuffer,
  type TargetImageFormat,
} from "@/lib/image/convertImageServer";
import { resolveEncodedImageExtension } from "@/lib/image/convertImageClient";
import {
  decodeBmpToRgba,
  decodeIcoLargestFrame,
  encodeRgbaToTiff,
  isBmpBuffer,
  isHeicBuffer,
  isIcoBuffer,
  isTiffBuffer,
} from "@/lib/image/bmpIcoCodec";

async function makeSamplePngWithExif(): Promise<Uint8Array> {
  // Create a 160x100 semi-transparent gradient RGBA image with EXIF metadata
  const width = 160;
  const height = 100;
  const raw = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      raw[idx] = Math.round((x / width) * 255);
      raw[idx + 1] = Math.round((y / height) * 255);
      raw[idx + 2] = 180;
      raw[idx + 3] = x < 20 ? 128 : 255;
    }
  }
  const buf = await sharp(Buffer.from(raw), {
    raw: { width, height, channels: 4 },
  })
    .withExif({
      IFD0: {
        Artist: "ZeroFramesTestArtist",
        Software: "ZeroFramesSuite",
      },
    })
    .jpeg({ quality: 95 })
    .toBuffer();
  return new Uint8Array(buf);
}

test("Image Converter cross-converts across JPEG, PNG, WEBP, AVIF, BMP, TIFF, and ICO", async () => {
  const sampleJpeg = await makeSamplePngWithExif();
  const formats: TargetImageFormat[] = [
    "png",
    "webp",
    "avif",
    "jpeg",
    "tiff",
    "bmp",
    "ico",
  ];

  const outputs = new Map<TargetImageFormat, Uint8Array>();

  for (const fmt of formats) {
    const res = await convertImageBuffer(sampleJpeg, {
      targetFormat: fmt,
      quality: 80,
    });
    assert.ok(res.buffer.byteLength > 32, `${fmt} output should be non-empty`);
    assert.equal(res.extension, fmt);
    outputs.set(fmt, res.buffer);
  }

  // Verify BMP round-trip (BMP -> WEBP & BMP binary validity)
  const bmpBytes = outputs.get("bmp")!;
  assert.equal(isBmpBuffer(bmpBytes), true);
  const decodedBmp = decodeBmpToRgba(bmpBytes);
  assert.equal(decodedBmp.width, 160);
  assert.equal(decodedBmp.height, 100);

  const bmpToWebp = await convertImageBuffer(bmpBytes, {
    targetFormat: "webp",
    quality: 85,
  });
  assert.equal(bmpToWebp.width, 160);
  assert.equal(bmpToWebp.height, 100);

  // Verify ICO round-trip (ICO -> PNG)
  const icoBytes = outputs.get("ico")!;
  assert.equal(isIcoBuffer(icoBytes), true);
  const icoFrame = decodeIcoLargestFrame(icoBytes);
  assert.equal(icoFrame.kind, "png");

  const icoToPng = await convertImageBuffer(icoBytes, {
    targetFormat: "png",
    quality: 90,
  });
  assert.equal(icoToPng.width, 160);
  assert.equal(icoToPng.height, 160); // Square icon container

  // Verify TIFF -> JPEG round-trip
  const tiffToJpeg = await convertImageBuffer(outputs.get("tiff")!, {
    targetFormat: "jpeg",
    quality: 75,
  });
  assert.equal(tiffToJpeg.width, 160);
  assert.equal(tiffToJpeg.height, 100);
});

test("Image Converter enforces resize by pixels, percent, aspect ratio lock, and EXIF stripping", async () => {
  const sampleWithExif = await makeSamplePngWithExif();

  // 1. Strip EXIF = true (default)
  const stripped = await convertImageBuffer(sampleWithExif, {
    targetFormat: "jpeg",
    quality: 90,
    stripExif: true,
  });
  const strippedMeta = await sharp(Buffer.from(stripped.buffer)).metadata();
  assert.equal(strippedMeta.exif, undefined, "EXIF should be stripped");

  // 2. Strip EXIF = false (preserve EXIF)
  const kept = await convertImageBuffer(sampleWithExif, {
    targetFormat: "jpeg",
    quality: 90,
    stripExif: false,
  });
  const keptMeta = await sharp(Buffer.from(kept.buffer)).metadata();
  assert.ok(keptMeta.exif && keptMeta.exif.length > 0, "EXIF should be preserved");

  // 3. Resize by percent (50% of 160x100 => 80x50)
  const half = await convertImageBuffer(sampleWithExif, {
    targetFormat: "png",
    resizeMode: "percent",
    scalePercent: 50,
  });
  assert.equal(half.width, 80);
  assert.equal(half.height, 50);

  // 4. Resize by pixels with aspect ratio locked (80x80 box on 160x100 => 80x50)
  const locked = await convertImageBuffer(sampleWithExif, {
    targetFormat: "webp",
    resizeMode: "pixels",
    width: 80,
    height: 80,
    lockAspectRatio: true,
  });
  assert.equal(locked.width, 80);
  assert.equal(locked.height, 50);

  // 5. Resize by pixels with aspect ratio unlocked (stretch to exact 80x80)
  const stretched = await convertImageBuffer(sampleWithExif, {
    targetFormat: "webp",
    resizeMode: "pixels",
    width: 80,
    height: 80,
    lockAspectRatio: false,
  });
  assert.equal(stretched.width, 80);
  assert.equal(stretched.height, 80);

  // 6. HEIC ISO BMFF signature detection
  const fakeHeicHeader = new Uint8Array([
    0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
  ]);
  assert.equal(isHeicBuffer(fakeHeicHeader), true);
});

test("Image Converter swaps dimensions on EXIF Orientation 6 before percent resize and guards NaN quality", async () => {
  // 160x100 raw JPEG tagged with EXIF Orientation 6 (90° CW -> displayed as 100x160 portrait)
  const orientedJpeg = await sharp({
    create: {
      width: 160,
      height: 100,
      channels: 3,
      background: { r: 24, g: 180, b: 220 },
    },
  })
    .withMetadata({
      orientation: 6,
    })
    .jpeg({ quality: 92 })
    .toBuffer();

  const scaled = await convertImageBuffer(new Uint8Array(orientedJpeg), {
    targetFormat: "png",
    resizeMode: "percent",
    scalePercent: 50,
    quality: Number.NaN,
  });

  assert.equal(scaled.width, 50);
  assert.equal(scaled.height, 80);
});

test("Pure-TS Baseline RGBA TIFF encoder produces valid TIFF readable by Sharp", async () => {
  const width = 48;
  const height = 32;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 34;
    rgba[i * 4 + 1] = 211;
    rgba[i * 4 + 2] = 238;
    rgba[i * 4 + 3] = i % 2 === 0 ? 255 : 180;
  }

  const tiffBytes = encodeRgbaToTiff(rgba, width, height);
  assert.equal(isTiffBuffer(tiffBytes), true);

  const meta = await sharp(Buffer.from(tiffBytes)).metadata();
  assert.equal(meta.format, "tiff");
  assert.equal(meta.width, width);
  assert.equal(meta.height, height);
  assert.equal(meta.channels, 4);
});

test("resolveEncodedImageExtension guards Canvas MIME fallbacks across PNG/JPEG/WEBP", () => {
  assert.deepEqual(resolveEncodedImageExtension("webp", "image/webp"), {
    extension: "webp",
    mimeFallback: false,
  });
  assert.deepEqual(resolveEncodedImageExtension("webp", "image/png"), {
    extension: "png",
    mimeFallback: true,
  });
  assert.deepEqual(resolveEncodedImageExtension("avif", "image/jpeg"), {
    extension: "jpg",
    mimeFallback: true,
  });
  assert.deepEqual(resolveEncodedImageExtension("jpg", undefined), {
    extension: "jpg",
    mimeFallback: false,
  });
});
