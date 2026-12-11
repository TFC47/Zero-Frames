import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import {
  AUDIO_FORMATS,
  VIDEO_FORMATS,
} from "@/lib/ffmpeg/commandBuilder";
import {
  assembleFramesToGifServer,
  convertGifBufferServer,
  convertMediaBufferServer,
} from "@/lib/ffmpeg/serverFfmpeg";
import {
  canUseMultiThreadedWasm,
  selectWasmCorePaths,
} from "@/lib/ffmpeg/wasmFfmpeg";
import { detectBrowserCapabilities } from "@/lib/runtime/deviceProfile";

const execFileAsync = promisify(execFile);

async function createSampleVideoWithAudio(): Promise<Uint8Array> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "zf-av-test-"));
  const outPath = path.join(tmpDir, "sample.mp4");
  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=0.8:size=320x200:rate=24",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=0.8",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      outPath,
    ]);
    return new Uint8Array(await fs.readFile(outPath));
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

test("Audio & Video Converter extracts and transcodes across all 12 A/V formats", async () => {
  const sampleMp4 = await createSampleVideoWithAudio();

  // 1. Video -> All 6 Audio formats (MP3, WAV, FLAC, AAC, OGG, M4A)
  let extractedMp3: Uint8Array | null = null;
  for (const audioFmt of AUDIO_FORMATS) {
    const res = await convertMediaBufferServer(sampleMp4, "sample.mp4", {
      targetFormat: audioFmt,
      audioBitrate: "128k",
      sampleRate: 22050,
      audioChannels: 1,
    });
    assert.ok(
      res.buffer.byteLength > 256,
      `${audioFmt} extracted audio should be valid`
    );
    assert.equal(res.extension, audioFmt);
    if (audioFmt === "mp3") extractedMp3 = res.buffer;
  }

  // 2. Video -> All 6 Video formats (MP4, MPEG, MOV, MKV, AVI, WEBM)
  for (const videoFmt of VIDEO_FORMATS) {
    const res = await convertMediaBufferServer(sampleMp4, "sample.mp4", {
      targetFormat: videoFmt,
      resolutionHeight: 180,
      fps: 24,
      preset: "ultrafast",
    });
    assert.ok(
      res.buffer.byteLength > 512,
      `${videoFmt} transcoded video should be valid`
    );
    assert.equal(res.extension, videoFmt);
  }

  // 3. Audio-only -> Video cross-conversion (MP3 -> MP4)
  assert.ok(extractedMp3);
  const audioToVideo = await convertMediaBufferServer(
    extractedMp3,
    "voice.mp3",
    {
      targetFormat: "mp4",
      resolutionHeight: 240,
      preset: "ultrafast",
    }
  );
  assert.ok(audioToVideo.buffer.byteLength > 512);

  // 4. Pre-aborted signal cancels cleanly
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () =>
      convertMediaBufferServer(
        sampleMp4,
        "sample.mp4",
        { targetFormat: "mp3" },
        controller.signal
      ),
    /cancelled/i
  );
});

test("GIF Studio converts Video->GIF (trim+crop+2-pass), Images->GIF, GIF->MP4/WEBM, and Optimizes GIF", async () => {
  const sampleMp4 = await createSampleVideoWithAudio();

  // 1. Video -> GIF with Trim + Crop + 2-Pass Palette
  const videoGif = await convertGifBufferServer(sampleMp4, "sample.mp4", {
    mode: "video-to-gif",
    startTime: 0.1,
    endTime: 0.6,
    fps: 12,
    width: 160,
    loopCount: 0,
    useTwoPassPalette: true,
    maxColors: 128,
    dither: "bayer",
    crop: { x: 20, y: 10, width: 200, height: 140 },
  });
  assert.ok(videoGif.buffer.byteLength > 200);
  const gifHeader = String.fromCharCode(...videoGif.buffer.subarray(0, 6));
  assert.equal(gifHeader, "GIF89a");

  // 2. GIF Optimizer (re-quantize to 32 colors)
  const optimizedGif = await convertGifBufferServer(
    videoGif.buffer,
    "clip.gif",
    {
      mode: "gif-optimize",
      fps: 10,
      width: 120,
      useTwoPassPalette: true,
      maxColors: 32,
    }
  );
  assert.equal(
    String.fromCharCode(...optimizedGif.buffer.subarray(0, 6)),
    "GIF89a"
  );

  // 3. GIF -> MP4 and GIF -> WEBM
  const gifToMp4 = await convertGifBufferServer(videoGif.buffer, "clip.gif", {
    mode: "gif-to-mp4",
    fps: 15,
  });
  assert.ok(gifToMp4.buffer.byteLength > 400);
  assert.equal(gifToMp4.extension, "mp4");

  const gifToWebm = await convertGifBufferServer(videoGif.buffer, "clip.gif", {
    mode: "gif-to-webm",
    fps: 15,
  });
  assert.ok(gifToWebm.buffer.byteLength > 400);
  assert.equal(gifToWebm.extension, "webm");

  // 4. Images -> GIF (Frame sequence with mixed sizes & custom per-frame delays)
  const f1 = await sharp({
    create: { width: 120, height: 90, channels: 4, background: "#ef4444" },
  })
    .png()
    .toBuffer();
  const f2 = await sharp({
    create: { width: 160, height: 120, channels: 4, background: "#10b981" },
  })
    .png()
    .toBuffer();
  const f3 = await sharp({
    create: { width: 100, height: 100, channels: 4, background: "#3b82f6" },
  })
    .png()
    .toBuffer();

  const seqGif = await assembleFramesToGifServer(
    [
      { bytes: new Uint8Array(f1), delayMs: 80 },
      { bytes: new Uint8Array(f2), delayMs: 160 },
      { bytes: new Uint8Array(f3), delayMs: 240 },
    ],
    {
      width: 140,
      loopCount: 0,
      useTwoPassPalette: true,
      maxColors: 64,
    }
  );
  assert.ok(seqGif.buffer.byteLength > 200);
  assert.equal(
    String.fromCharCode(...seqGif.buffer.subarray(0, 6)),
    "GIF89a"
  );
});

test("Safari / non-isolated fallback selects single-threaded FFmpeg WASM core when crossOriginIsolated = false", () => {
  // 1. Explicit env simulation
  assert.equal(
    canUseMultiThreadedWasm({ crossOriginIsolated: false, hasSharedArrayBuffer: true }),
    false
  );
  assert.equal(
    canUseMultiThreadedWasm({ crossOriginIsolated: true, hasSharedArrayBuffer: false }),
    false
  );
  assert.equal(
    canUseMultiThreadedWasm({ crossOriginIsolated: true, hasSharedArrayBuffer: true }),
    true
  );

  // 2. Core asset path selection for ST fallback vs MT
  const stPaths = selectWasmCorePaths(false);
  assert.equal(stPaths.mode, "single-thread");
  assert.equal(stPaths.coreURL, "/vendor/ffmpeg/ffmpeg-core.js");
  assert.equal(stPaths.wasmURL, "/vendor/ffmpeg/ffmpeg-core.wasm");
  assert.equal(stPaths.workerURL, undefined);

  const mtPaths = selectWasmCorePaths(true);
  assert.equal(mtPaths.mode, "multi-thread");
  assert.equal(mtPaths.coreURL, "/vendor/ffmpeg-mt/ffmpeg-core.js");
  assert.equal(mtPaths.workerURL, "/vendor/ffmpeg-mt/ffmpeg-core.worker.js");

  // 3. Global scope + detectBrowserCapabilities() simulation (crossOriginIsolated = false)
  const g = globalThis as Record<string, unknown>;
  const origIsolatedDesc = Object.getOwnPropertyDescriptor(g, "crossOriginIsolated");
  const origWindowDesc = Object.getOwnPropertyDescriptor(g, "window");

  try {
    Object.defineProperty(g, "crossOriginIsolated", {
      value: false,
      configurable: true,
      writable: true,
    });
    assert.equal(canUseMultiThreadedWasm(), false);
    assert.equal(selectWasmCorePaths(canUseMultiThreadedWasm()).mode, "single-thread");

    Object.defineProperty(g, "window", {
      value: {
        crossOriginIsolated: false,
        SharedArrayBuffer: g.SharedArrayBuffer,
        navigator: {
          hardwareConcurrency: 4,
          userAgent:
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
        },
        document: {
          createElement: () => ({ toDataURL: () => "" }),
        },
      },
      configurable: true,
      writable: true,
    });

    const caps = detectBrowserCapabilities();
    assert.equal(caps.sharedArrayBuffer, false);
    assert.equal(caps.hasFallbackNotice, true);
    assert.ok(
      caps.fallbackNotice && /single-threaded WASM fallback/i.test(caps.fallbackNotice),
      "Expected actionable single-threaded fallback notice when crossOriginIsolated = false"
    );
  } finally {
    if (origIsolatedDesc) {
      Object.defineProperty(g, "crossOriginIsolated", origIsolatedDesc);
    } else {
      delete g.crossOriginIsolated;
    }
    if (origWindowDesc) {
      Object.defineProperty(g, "window", origWindowDesc);
    } else {
      delete g.window;
    }
  }
});
