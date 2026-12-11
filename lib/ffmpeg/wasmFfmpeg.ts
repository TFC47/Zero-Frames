"use client";

import { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile } from "@ffmpeg/util";
import { getFileExtension } from "@/lib/utils/formatters";
import type { GifDitherMode } from "./commandBuilder";

const DEFAULT_CORE_BYTES = 32_000_000;

export interface WasmIsolationEnv {
  crossOriginIsolated?: boolean;
  hasSharedArrayBuffer?: boolean;
}

/**
 * Safari/WebKit ignores `COEP: credentialless` (`crossOriginIsolated === false`).
 * Only use the pthread multi-threaded WASM core when both `crossOriginIsolated`
 * and `SharedArrayBuffer` are strictly available in the current scope.
 */
export function canUseMultiThreadedWasm(env?: WasmIsolationEnv): boolean {
  if (env) {
    return Boolean(env.crossOriginIsolated) && Boolean(env.hasSharedArrayBuffer);
  }
  const scope = (typeof self !== "undefined" ? self : globalThis) as {
    crossOriginIsolated?: boolean;
  };
  return (
    Boolean(scope.crossOriginIsolated) && typeof SharedArrayBuffer !== "undefined"
  );
}

export function selectWasmCorePaths(multiThreaded: boolean): {
  mode: "multi-thread" | "single-thread";
  coreURL: string;
  wasmURL: string;
  workerURL?: string;
} {
  if (multiThreaded) {
    return {
      mode: "multi-thread",
      coreURL: "/vendor/ffmpeg-mt/ffmpeg-core.js",
      wasmURL: "/vendor/ffmpeg-mt/ffmpeg-core.wasm",
      workerURL: "/vendor/ffmpeg-mt/ffmpeg-core.worker.js",
    };
  }
  return {
    mode: "single-thread",
    coreURL: "/vendor/ffmpeg/ffmpeg-core.js",
    wasmURL: "/vendor/ffmpeg/ffmpeg-core.wasm",
  };
}

async function fetchAssetToBlobUrl(
  url: string,
  mimeType: string,
  label: string,
  registry: string[],
  onBytesProgress?: (loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    if (signal?.aborted) throw new Error("Conversion cancelled");
    const offlineHint =
      typeof navigator !== "undefined" && navigator.onLine === false
        ? "Browser appears offline."
        : "Network or CDN unreachable.";
    throw new Error(
      `Failed to fetch ${label} (${offlineHint} Connect once to cache local WASM assets.)`,
      { cause: err }
    );
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while loading ${label}`);
  }

  const contentLength = Number(res.headers.get("content-length") || 0);
  const expectedTotal =
    contentLength > 0
      ? contentLength
      : url.endsWith(".wasm")
        ? DEFAULT_CORE_BYTES
        : 0;

  if (!res.body) {
    const buf = await res.arrayBuffer();
    onBytesProgress?.(buf.byteLength, expectedTotal || buf.byteLength);
    const blobUrl = URL.createObjectURL(new Blob([buf], { type: mimeType }));
    registry.push(blobUrl);
    return blobUrl;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      onBytesProgress?.(loaded, Math.max(loaded, expectedTotal));
    }
  }

  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const blobUrl = URL.createObjectURL(new Blob([merged], { type: mimeType }));
  registry.push(blobUrl);
  return blobUrl;
}

export interface WasmGifFrameInput {
  file: File;
  delayMs: number;
}

/**
 * Normalizes an arbitrary image File into a uniform PNG Uint8Array using HTML5 Canvas
 * so FFmpeg's concat demuxer handles mixed-dimension images cleanly in browser WASM.
 */
async function rasterizeImageToUniformPng(
  file: File,
  targetW: number,
  targetH: number
): Promise<Uint8Array> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Failed to decode ${file.name}`));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context unavailable");

      ctx.clearRect(0, 0, targetW, targetH);
      const scale = Math.min(targetW / img.naturalWidth, targetH / img.naturalHeight);
      const drawW = Math.round(img.naturalWidth * scale);
      const drawH = Math.round(img.naturalHeight * scale);
      const dx = Math.round((targetW - drawW) / 2);
      const dy = Math.round((targetH - drawH) / 2);
      ctx.drawImage(img, dx, dy, drawW, drawH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("Canvas PNG export failed"))),
          "image/png"
        );
      });
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Browser WASM FFmpeg Controller with live progress events and instant
 * worker cancellation (via ffmpeg.terminate()).
 */
export class WasmFfmpegRunner {
  private ffmpeg: FFmpeg | null = null;
  private loadingPromise: Promise<FFmpeg> | null = null;
  private execQueue: Promise<unknown> = Promise.resolve();
  private jobCounter = 0;
  private assetBlobUrls: string[] = [];
  public isMultiThreaded = false;

  private revokeAssetUrls(): void {
    for (const url of this.assetBlobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked object URL
      }
    }
    this.assetBlobUrls = [];
  }

  public dispose(): void {
    try {
      this.ffmpeg?.terminate();
    } catch {
      // Ignore worker termination errors
    }
    this.ffmpeg = null;
    this.loadingPromise = null;
    this.isMultiThreaded = false;
    this.revokeAssetUrls();
  }

  private runSerialized<T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> {
    if (signal?.aborted) {
      return Promise.reject(new Error("Conversion cancelled"));
    }
    const next = this.execQueue.then(async () => {
      if (signal?.aborted) {
        throw new Error("Conversion cancelled");
      }
      return task();
    });
    this.execQueue = next.catch(() => undefined);
    return next;
  }

  async ensureLoaded(
    onStage?: (pct: number, stageText: string) => void,
    signal?: AbortSignal
  ): Promise<FFmpeg> {
    if (this.ffmpeg && this.ffmpeg.loaded) {
      return this.ffmpeg;
    }
    if (this.loadingPromise) {
      return this.loadingPromise;
    }

    this.loadingPromise = (async () => {
      this.revokeAssetUrls();
      const pendingUrls: string[] = [];
      const reportWasmDownload = (loaded: number, total: number) => {
        const mb = (loaded / (1024 * 1024)).toFixed(1);
        const pct = total > 0 ? Math.max(4, Math.min(24, Math.round(4 + (loaded / total) * 20))) : 10;
        onStage?.(pct, `Loading FFmpeg WASM core (${mb} MB)...`);
      };

      try {
        onStage?.(4, "Fetching FFmpeg WASM worker...");
        const instance = new FFmpeg();
        const classWorkerURL = await fetchAssetToBlobUrl(
          "/vendor/ffmpeg/ffmpeg-worker.mjs",
          "text/javascript",
          "FFmpeg worker script",
          pendingUrls,
          undefined,
          signal
        );
        const canMt = canUseMultiThreadedWasm();
        const mtPaths = selectWasmCorePaths(true);
        const stPaths = selectWasmCorePaths(false);

        let loaded = false;
        if (canMt) {
          try {
            const [coreURL, wasmURL, workerURL] = await Promise.all([
              fetchAssetToBlobUrl(
                mtPaths.coreURL,
                "text/javascript",
                "FFmpeg MT core",
                pendingUrls,
                undefined,
                signal
              ),
              fetchAssetToBlobUrl(
                mtPaths.wasmURL,
                "application/wasm",
                "FFmpeg MT WASM (~32 MB)",
                pendingUrls,
                reportWasmDownload,
                signal
              ),
              fetchAssetToBlobUrl(
                mtPaths.workerURL!,
                "text/javascript",
                "FFmpeg MT pthread worker",
                pendingUrls,
                undefined,
                signal
              ),
            ]);
            onStage?.(25, "Initializing multi-threaded FFmpeg engine...");
            await instance.load({ classWorkerURL, coreURL, wasmURL, workerURL });
            this.isMultiThreaded = true;
            loaded = true;
          } catch {
            if (signal?.aborted) throw new Error("Conversion cancelled");
            this.isMultiThreaded = false;
          }
        }

        if (!loaded) {
          try {
            const [coreURL, wasmURL] = await Promise.all([
              fetchAssetToBlobUrl(
                stPaths.coreURL,
                "text/javascript",
                "FFmpeg single-thread core",
                pendingUrls,
                undefined,
                signal
              ),
              fetchAssetToBlobUrl(
                stPaths.wasmURL,
                "application/wasm",
                "FFmpeg single-thread WASM (~32 MB)",
                pendingUrls,
                reportWasmDownload,
                signal
              ),
            ]);
            onStage?.(25, "Initializing safe single-threaded FFmpeg WASM...");
            await instance.load({ classWorkerURL, coreURL, wasmURL });
          } catch (localErr) {
            if (signal?.aborted) throw new Error("Conversion cancelled");
            const cdnBase = "https://unpkg.com/@ffmpeg/core@0.12.10/dist/esm";
            try {
              const [coreURL, wasmURL] = await Promise.all([
                fetchAssetToBlobUrl(
                  `${cdnBase}/ffmpeg-core.js`,
                  "text/javascript",
                  "CDN FFmpeg core",
                  pendingUrls,
                  undefined,
                  signal
                ),
                fetchAssetToBlobUrl(
                  `${cdnBase}/ffmpeg-core.wasm`,
                  "application/wasm",
                  "CDN FFmpeg WASM (~32 MB)",
                  pendingUrls,
                  reportWasmDownload,
                  signal
                ),
              ]);
              onStage?.(25, "Initializing CDN FFmpeg WASM runtime...");
              await instance.load({ classWorkerURL, coreURL, wasmURL });
            } catch (cdnErr) {
              throw new Error(
                cdnErr instanceof Error
                  ? cdnErr.message
                  : localErr instanceof Error
                    ? localErr.message
                    : "Unable to load FFmpeg WASM core offline."
              );
            }
          }
          this.isMultiThreaded = false;
        }
        this.assetBlobUrls = pendingUrls;
        this.ffmpeg = instance;
        this.loadingPromise = null;
        return instance;
      } catch (err) {
        this.assetBlobUrls = pendingUrls;
        this.revokeAssetUrls();
        this.loadingPromise = null;
        throw err;
      }
    })();

    return this.loadingPromise;
  }

  async runSingleFile(params: {
    file: File;
    outputExt: string;
    mimeType: string;
    buildArgs: (inputName: string, outputName: string) => string[];
    onProgress?: (pct: number) => void;
    onStage?: (pct: number, stageText: string) => void;
    signal?: AbortSignal;
  }): Promise<Blob> {
    return this.runSerialized(params.signal, async () => {
      const ffmpeg = await this.ensureLoaded(params.onStage, params.signal);

      if (params.signal?.aborted) {
        throw new Error("Conversion cancelled");
      }

      const srcExt = (getFileExtension(params.file.name) || "bin").replace(/[^a-z0-9]/gi, "") || "bin";
      const jobTag = `${Date.now().toString(36)}_${++this.jobCounter}`;
      const inputName = `in_${jobTag}.${srcExt}`;
      const safeOutExt = params.outputExt.replace(/[^a-z0-9]/gi, "") || "bin";
      const outputName = `out_${jobTag}.${safeOutExt}`;
      const rawArgs = params.buildArgs(inputName, outputName);

      const progressHandler = ({ progress }: { progress: number }) => {
        if (Number.isFinite(progress)) {
          const clamped = Math.max(5, Math.min(99, Math.round(progress * 100)));
          params.onProgress?.(clamped);
          params.onStage?.(clamped, `Transcoding in browser (${clamped}%)...`);
        }
      };

      ffmpeg.on("progress", progressHandler);

      let aborted = false;
      const onAbort = () => {
        aborted = true;
        this.dispose();
      };

      params.signal?.addEventListener("abort", onAbort, { once: true });

      try {
        params.onStage?.(28, "Writing input stream to WASM memory...");
        await ffmpeg.writeFile(inputName, await fetchFile(params.file));
        params.onStage?.(32, "Encoding media frames...");
        const exitCode = await ffmpeg.exec(rawArgs);
        if (aborted || params.signal?.aborted) {
          throw new Error("Conversion cancelled");
        }
        if (exitCode !== 0) {
          throw new Error(`FFmpeg WASM exited with code ${exitCode}`);
        }
        const data = await ffmpeg.readFile(outputName);
        const bytes =
          data instanceof Uint8Array
            ? new Uint8Array(data)
            : new TextEncoder().encode(data);
        return new Blob([bytes], { type: params.mimeType });
      } finally {
        params.signal?.removeEventListener("abort", onAbort);
        if (this.ffmpeg) {
          this.ffmpeg.off("progress", progressHandler);
          await this.ffmpeg.deleteFile(inputName).catch(() => undefined);
          await this.ffmpeg.deleteFile(outputName).catch(() => undefined);
        }
      }
    });
  }

  async assembleFramesToGif(params: {
    frames: WasmGifFrameInput[];
    width?: number;
    loopCount?: number;
    useTwoPassPalette?: boolean;
    maxColors?: number;
    dither?: GifDitherMode;
    onProgress?: (pct: number) => void;
    onStage?: (pct: number, stageText: string) => void;
    signal?: AbortSignal;
  }): Promise<Blob> {
    if (params.frames.length === 0) {
      throw new Error("At least one image frame is required");
    }
    return this.runSerialized(params.signal, async () => {
      const ffmpeg = await this.ensureLoaded(params.onStage, params.signal);

      // Probe first image dimensions
      const firstUrl = URL.createObjectURL(params.frames[0].file);
      const firstDims = await new Promise<{ w: number; h: number }>(
        (resolve, reject) => {
          const el = new window.Image();
          el.onload = () => resolve({ w: el.naturalWidth, h: el.naturalHeight });
          el.onerror = () => reject(new Error("Cannot read first frame image"));
          el.src = firstUrl;
        }
      ).finally(() => URL.revokeObjectURL(firstUrl));

      const targetW =
        params.width && params.width > 0
          ? Math.max(16, Math.round(params.width))
          : firstDims.w || 500;
      const safeFirstW = firstDims.w || targetW;
      const safeFirstH = firstDims.h || targetW;
      const targetH = Math.max(16, Math.round((safeFirstH / safeFirstW) * targetW));

      const jobTag = `${Date.now().toString(36)}_${++this.jobCounter}`;
      const writtenFiles: string[] = [];
      const concatLines: string[] = [];

      let aborted = false;
      const onAbort = () => {
        aborted = true;
        this.dispose();
      };
      params.signal?.addEventListener("abort", onAbort, { once: true });

      try {
        params.onStage?.(28, "Preparing frame sequence in WASM memory...");
        for (let i = 0; i < params.frames.length; i++) {
          if (aborted || params.signal?.aborted) throw new Error("Conversion cancelled");
          const fname = `seq_${jobTag}_${String(i).padStart(4, "0")}.png`;
          const pngBytes = await rasterizeImageToUniformPng(
            params.frames[i].file,
            targetW,
            targetH
          );
          await ffmpeg.writeFile(fname, pngBytes);
          writtenFiles.push(fname);
          const dur = Math.max(0.02, (params.frames[i].delayMs || 100) / 1000);
          concatLines.push(`file '${fname}'`);
          concatLines.push(`duration ${dur.toFixed(3)}`);
          params.onProgress?.(Math.round(((i + 1) / params.frames.length) * 45));
        }

        concatLines.push(`file '${writtenFiles[writtenFiles.length - 1]}'`);
        const concatName = `concat_${jobTag}.txt`;
        const outName = `seq_out_${jobTag}.gif`;
        await ffmpeg.writeFile(
          concatName,
          new TextEncoder().encode(concatLines.join("\n"))
        );
        writtenFiles.push(concatName, outName);

        const maxColors = Math.max(
          8,
          Math.min(256, Math.round(params.maxColors ?? 256))
        );
        const dither = params.dither ?? "bayer";
        const loopCount = params.loopCount ?? 0;
        const args: string[] = ["-f", "concat", "-safe", "0", "-i", concatName];

        if (params.useTwoPassPalette !== false) {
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

        args.push("-loop", String(loopCount), "-f", "gif", outName);

        const exitCode = await ffmpeg.exec(args);
        if (aborted || params.signal?.aborted) {
          throw new Error("Conversion cancelled");
        }
        if (exitCode !== 0) {
          throw new Error(`FFmpeg WASM sequence exited with code ${exitCode}`);
        }
        params.onProgress?.(98);
        const data = await ffmpeg.readFile(outName);
        const bytes =
          data instanceof Uint8Array
            ? new Uint8Array(data)
            : new TextEncoder().encode(data);
        return new Blob([bytes], { type: "image/gif" });
      } finally {
        params.signal?.removeEventListener("abort", onAbort);
        if (this.ffmpeg) {
          for (const f of writtenFiles) {
            await this.ffmpeg.deleteFile(f).catch(() => undefined);
          }
        }
      }
    });
  }
}

let sharedWasmRunner: WasmFfmpegRunner | null = null;
export function getSharedWasmFfmpeg(): WasmFfmpegRunner {
  if (!sharedWasmRunner) {
    sharedWasmRunner = new WasmFfmpegRunner();
  }
  return sharedWasmRunner;
}
