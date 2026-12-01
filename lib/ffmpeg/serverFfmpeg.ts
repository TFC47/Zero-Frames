import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  buildGifFfmpegArgs,
  buildMediaFfmpegArgs,
  isAudioFormat,
  MEDIA_MIME_MAP,
  type GifConvertConfig,
  type GifDitherMode,
  type MediaConvertConfig,
} from "./commandBuilder";
import { getFileExtension } from "../utils/formatters";

export interface FfmpegExecOutput {
  buffer: Uint8Array;
  mimeType: string;
  extension: string;
}

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "zero-frames-"));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function runNativeFfmpeg(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Conversion cancelled"));
      return;
    }

    const proc = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], {
      stdio: ["ignore", "ignore", "pipe"],
    });

    let stderrText = "";
    proc.stderr.on("data", (chunk: Buffer) => {
      stderrText += chunk.toString();
      if (stderrText.length > 4096) {
        stderrText = stderrText.slice(-4096);
      }
    });

    const onAbort = () => {
      proc.kill("SIGKILL");
      reject(new Error("Conversion cancelled"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    proc.on("error", (err) => {
      signal?.removeEventListener("abort", onAbort);
      reject(err);
    });

    proc.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) {
        reject(new Error("Conversion cancelled"));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            stderrText.trim() || `FFmpeg exited with non-zero code ${code}`
          )
        );
      }
    });
  });
}

async function probeHasVideoStream(filePath: string): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=codec_type",
      "-of",
      "csv=p=0",
      filePath,
    ]);
    let out = "";
    proc.stdout.on("data", (c: Buffer) => {
      out += c.toString();
    });
    proc.on("error", () => resolve(true));
    proc.on("close", () => {
      resolve(out.trim().includes("video"));
    });
  });
}

export async function checkNativeFfmpegAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn("ffmpeg", ["-version"]);
    proc.on("error", () => resolve(false));
    proc.on("close", (code) => resolve(code === 0));
  });
}

export async function convertMediaBufferServer(
  inputBytes: Uint8Array,
  sourceFilename: string,
  config: MediaConvertConfig,
  signal?: AbortSignal
): Promise<FfmpegExecOutput> {
  return withTempDir(async (dir) => {
    const safeExt = (getFileExtension(sourceFilename) || "bin").replace(/[^a-z0-9]/gi, "") || "bin";
    const inputPath = path.join(dir, `input.${safeExt}`);
    const outExt = config.targetFormat.toLowerCase();
    const outputPath = path.join(dir, `output.${outExt}`);

    await fs.writeFile(inputPath, inputBytes);

    let inputIsAudioOnly = isAudioFormat(safeExt);
    if (!isAudioFormat(config.targetFormat)) {
      const hasVideo = await probeHasVideoStream(inputPath);
      inputIsAudioOnly = !hasVideo;
    }

    const args = buildMediaFfmpegArgs(inputPath, outputPath, {
      ...config,
      inputIsAudioOnly,
    });

    await runNativeFfmpeg(args, signal);

    const outData = await fs.readFile(outputPath);
    return {
      buffer: new Uint8Array(outData),
      mimeType: MEDIA_MIME_MAP[config.targetFormat] || "application/octet-stream",
      extension: outExt,
    };
  });
}

export async function convertGifBufferServer(
  inputBytes: Uint8Array,
  sourceFilename: string,
  config: GifConvertConfig,
  signal?: AbortSignal
): Promise<FfmpegExecOutput> {
  return withTempDir(async (dir) => {
    const srcExt = getFileExtension(sourceFilename) || "mp4";
    const inputPath = path.join(dir, `input.${srcExt}`);
    const outExt =
      config.mode === "gif-to-mp4"
        ? "mp4"
        : config.mode === "gif-to-webm"
          ? "webm"
          : "gif";
    const outputPath = path.join(dir, `output.${outExt}`);

    await fs.writeFile(inputPath, inputBytes);
    const args = buildGifFfmpegArgs(inputPath, outputPath, config);
    await runNativeFfmpeg(args, signal);

    const outData = await fs.readFile(outputPath);
    return {
      buffer: new Uint8Array(outData),
      mimeType: MEDIA_MIME_MAP[outExt],
      extension: outExt,
    };
  });
}

export interface GifFrameSequenceItem {
  bytes: Uint8Array;
  delayMs: number;
}

export interface FramesToGifOptions {
  width?: number;
  loopCount?: number;
  useTwoPassPalette?: boolean;
  maxColors?: number;
  dither?: GifDitherMode;
}

/**
 * Synthesizes an animated GIF from multiple arbitrary-dimension images with
 * individual per-frame delays (ms) and 2-pass palette quantization.
 */
export async function assembleFramesToGifServer(
  frames: GifFrameSequenceItem[],
  options: FramesToGifOptions,
  signal?: AbortSignal
): Promise<FfmpegExecOutput> {
  if (frames.length === 0) {
    throw new Error("At least one image frame is required");
  }

  return withTempDir(async (dir) => {
    // Determine target canvas dimensions from first frame (or user width override)
    const firstMeta = await sharp(Buffer.from(frames[0].bytes))
      .rotate()
      .metadata();
    const rawFirstW = firstMeta.width || 500;
    const rawFirstH = firstMeta.height || 500;
    const firstOrient = firstMeta.orientation ?? 1;
    const firstW = firstOrient >= 5 && firstOrient <= 8 ? rawFirstH : rawFirstW;
    const firstH = firstOrient >= 5 && firstOrient <= 8 ? rawFirstW : rawFirstH;

    const targetW =
      options.width && options.width > 0
        ? Math.max(16, Math.round(options.width))
        : firstW;
    const targetH = Math.max(
      16,
      Math.round((firstH / firstW) * targetW)
    );

    const concatLines: string[] = [];

    for (let i = 0; i < frames.length; i++) {
      const framePath = path.join(
        dir,
        `frame_${String(i).padStart(4, "0")}.png`
      );
      await sharp(Buffer.from(frames[i].bytes))
        .rotate()
        .resize(targetW, targetH, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toFile(framePath);

      const durationSec = Math.max(0.02, (frames[i].delayMs || 100) / 1000);
      concatLines.push(`file '${framePath.replace(/'/g, "'\\''")}'`);
      concatLines.push(`duration ${durationSec.toFixed(3)}`);
    }

    // FFmpeg concat demuxer quirk: repeat the last file line so its duration is respected
    const lastPath = path.join(
      dir,
      `frame_${String(frames.length - 1).padStart(4, "0")}.png`
    );
    concatLines.push(`file '${lastPath.replace(/'/g, "'\\''")}'`);

    const concatFile = path.join(dir, "concat.txt");
    await fs.writeFile(concatFile, concatLines.join("\n"), "utf8");

    const outputPath = path.join(dir, "sequence.gif");
    const maxColors = Math.max(
      8,
      Math.min(256, Math.round(options.maxColors ?? 256))
    );
    const dither = options.dither ?? "bayer";
    const loopCount = options.loopCount ?? 0;
    const useTwoPass = options.useTwoPassPalette !== false;

    const args: string[] = [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatFile,
    ];

    if (useTwoPass) {
      const ditherOpt =
        dither === "bayer"
          ? "dither=bayer:bayer_scale=5:diff_mode=rectangle"
          : dither === "none"
            ? "dither=none"
            : `dither=${dither}:diff_mode=rectangle`;
      args.push(
        "-lavfi",
        `[0:v]split[s0][s1];[s0]palettegen=max_colors=${maxColors}:stats_mode=diff[p];[s1][p]paletteuse=${ditherOpt}`
      );
    }

    args.push("-loop", String(loopCount), "-f", "gif", outputPath);

    await runNativeFfmpeg(args, signal);

    const outData = await fs.readFile(outputPath);
    return {
      buffer: new Uint8Array(outData),
      mimeType: "image/gif",
      extension: "gif",
    };
  });
}
