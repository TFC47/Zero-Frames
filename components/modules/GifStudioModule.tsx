"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactCrop, { type Crop, type PixelCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import {
  Clapperboard,
  Images,
  Film,
  Sparkles,
  Scissors,
  Clock,
  Download,
  Play,
  Trash2,
  ArrowLeft,
  ArrowRight,
  GripVertical,
  XCircle,
  RotateCcw,
} from "lucide-react";
import {
  buildGifFfmpegArgs,
  MEDIA_MIME_MAP,
  type CropRect,
  type GifDitherMode,
} from "@/lib/ffmpeg/commandBuilder";
import { getSharedWasmFfmpeg } from "@/lib/ffmpeg/wasmFfmpeg";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  computeSizeDelta,
  formatBytes,
  formatDuration,
  replaceExtension,
  triggerDownload,
  uid,
} from "@/lib/utils/formatters";

type GifStudioTab =
  | "video-to-gif"
  | "images-to-gif"
  | "gif-to-video"
  | "gif-optimize";

interface SequenceFrame {
  id: string;
  file: File;
  previewUrl: string;
  delayMs: number;
}

export function GifStudioModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  const [activeTab, setActiveTab] = useState<GifStudioTab>("video-to-gif");
  const [nativeAvailable, setNativeAvailable] = useState<boolean>(true);
  const [engineMode, setEngineMode] = useState<"hybrid" | "wasm">("hybrid");

  // Single-source state (for Video->GIF, GIF->Video, GIF Optimize)
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string>("");
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [startTime, setStartTime] = useState<number>(0);
  const [endTime, setEndTime] = useState<number>(0);

  // Visual Crop state (preserving original Zero-Frames ReactCrop telemetry)
  const [enableCrop, setEnableCrop] = useState<boolean>(false);
  const [crop, setCrop] = useState<Crop>();
  const [realCoords, setRealCoords] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const mediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);

  // Images -> GIF Frame Sequence state
  const [frames, setFrames] = useState<SequenceFrame[]>([]);
  const [globalDelayMs, setGlobalDelayMs] = useState<number>(120);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Fine GIF / Video synthesis controls
  const [fps, setFps] = useState<number>(15);
  const [widthPx, setWidthPx] = useState<number>(500);
  const [loopMode, setLoopMode] = useState<"infinite" | "once" | "custom">(
    "infinite"
  );
  const [customLoops, setCustomLoops] = useState<number>(3);
  const [useTwoPassPalette, setUseTwoPassPalette] = useState<boolean>(true);
  const [maxColors, setMaxColors] = useState<number>(256);
  const [dither, setDither] = useState<GifDitherMode>("bayer");
  const [videoTargetFmt, setVideoTargetFmt] = useState<"mp4" | "webm">("mp4");

  // Output & execution state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputExt, setOutputExt] = useState<"gif" | "mp4" | "webm">("gif");

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    fetch("/api/media/convert")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.nativeAvailable === "boolean") {
          setNativeAvailable(d.nativeAvailable);
        }
      })
      .catch(() => setNativeAvailable(false));
  }, []);

  const clearOutput = useCallback(() => {
    if (outputUrl) revokeUrl(outputUrl);
    setOutputUrl(null);
    setOutputBlob(null);
    setErrorMsg(null);
  }, [outputUrl, revokeUrl]);

  const switchTab = (tab: GifStudioTab) => {
    abortRef.current?.abort();
    setActiveTab(tab);
    clearOutput();
    if (sourceUrl) revokeUrl(sourceUrl);
    setSourceFile(null);
    setSourceUrl("");
    setEnableCrop(false);
    setCrop(undefined);
    setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
  };

  const updateRealCoords = useCallback((c?: PixelCrop) => {
    const el = mediaRef.current;
    if (!c || !el || c.width <= 0 || c.height <= 0) {
      setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
      return;
    }
    const sourceWidth =
      el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const sourceHeight =
      el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (sourceWidth && el.offsetWidth) {
      const scaleX = sourceWidth / el.offsetWidth;
      const scaleY = sourceHeight / el.offsetHeight;
      setRealCoords({
        x: Math.round(c.x * scaleX),
        y: Math.round(c.y * scaleY),
        w: Math.round(c.width * scaleX),
        h: Math.round(c.height * scaleY),
      });
    }
  }, []);

  const handleSingleSourceAccepted = (accepted: File[]) => {
    const file = accepted[0];
    if (!file) return;
    clearOutput();
    if (sourceUrl) revokeUrl(sourceUrl);
    const url = createUrl(file);
    setSourceFile(file);
    setSourceUrl(url);
    setStartTime(0);
    setEndTime(0);
    setVideoDuration(0);
    setCrop(undefined);
    setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
  };

  const handleFramesAccepted = (accepted: File[]) => {
    clearOutput();
    const added: SequenceFrame[] = accepted.map((file) => ({
      id: uid("frm"),
      file,
      previewUrl: createUrl(file),
      delayMs: globalDelayMs,
    }));
    setFrames((prev) => [...prev, ...added]);
  };

  const applyGlobalDelayToAll = () => {
    setFrames((prev) => prev.map((f) => ({ ...f, delayMs: globalDelayMs })));
  };

  const moveFrame = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= frames.length || fromIdx === toIdx) return;
    setFrames((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const removeFrame = (id: string) => {
    setFrames((prev) => {
      const f = prev.find((x) => x.id === id);
      if (f) revokeUrl(f.previewUrl);
      return prev.filter((x) => x.id !== id);
    });
  };

  const resolvedLoopCount =
    loopMode === "infinite" ? 0 : loopMode === "once" ? -1 : customLoops;

  const handleRunConversion = async () => {
    clearOutput();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsProcessing(true);
    setProgress(10);

    const useServer = engineMode === "hybrid" && nativeAvailable;
    let ticker: ReturnType<typeof setInterval> | null = null;

    try {
      if (activeTab === "images-to-gif") {
        if (frames.length === 0) return;

        let blob: Blob;
        if (useServer) {
          ticker = setInterval(
            () => setProgress((p) => Math.min(92, p + 8)),
            300
          );
          const fd = new FormData();
          frames.forEach((f) => fd.append("frames", f.file));
          fd.append("delays", JSON.stringify(frames.map((f) => f.delayMs)));
          if (widthPx > 0) fd.append("width", String(widthPx));
          fd.append("loopCount", String(resolvedLoopCount));
          fd.append("useTwoPassPalette", String(useTwoPassPalette));
          fd.append("maxColors", String(maxColors));
          fd.append("dither", dither);

          const res = await fetch("/api/gif/frames", {
            method: "POST",
            body: fd,
            signal: controller.signal,
          });
          if (!res.ok) {
            const j = await res.json().catch(() => ({}));
            throw new Error(j.error || `HTTP ${res.status}`);
          }
          blob = await res.blob();
        } else {
          const runner = getSharedWasmFfmpeg();
          blob = await runner.assembleFramesToGif({
            frames: frames.map((f) => ({ file: f.file, delayMs: f.delayMs })),
            width: widthPx > 0 ? widthPx : undefined,
            loopCount: resolvedLoopCount,
            useTwoPassPalette,
            maxColors,
            dither,
            onProgress: setProgress,
            signal: controller.signal,
          });
        }

        setOutputExt("gif");
        setOutputBlob(blob);
        setOutputUrl(createUrl(blob));
        setProgress(100);
        return;
      }

      // Single-file modes: video-to-gif, gif-optimize, gif-to-video
      if (!sourceFile) return;

      const mode =
        activeTab === "video-to-gif"
          ? "video-to-gif"
          : activeTab === "gif-optimize"
            ? "gif-optimize"
            : videoTargetFmt === "mp4"
              ? "gif-to-mp4"
              : "gif-to-webm";

      const targetExt =
        mode === "gif-to-mp4" ? "mp4" : mode === "gif-to-webm" ? "webm" : "gif";

      const cropRect: CropRect | undefined =
        enableCrop && realCoords.w > 4 && realCoords.h > 4
          ? {
              x: realCoords.x,
              y: realCoords.y,
              width: realCoords.w,
              height: realCoords.h,
            }
          : undefined;

      let blob: Blob;
      if (useServer) {
        ticker = setInterval(() => setProgress((p) => Math.min(92, p + 8)), 300);
        const fd = new FormData();
        fd.append("kind", "gif");
        fd.append("mode", mode);
        fd.append("file", sourceFile);
        if (activeTab === "video-to-gif") {
          if (startTime > 0) fd.append("startTime", String(startTime));
          if (endTime > startTime) fd.append("endTime", String(endTime));
        }
        fd.append("fps", String(fps));
        if (widthPx > 0) fd.append("width", String(widthPx));
        fd.append("loopCount", String(resolvedLoopCount));
        fd.append("useTwoPassPalette", String(useTwoPassPalette));
        fd.append("maxColors", String(maxColors));
        fd.append("dither", dither);
        if (cropRect) fd.append("crop", JSON.stringify(cropRect));

        const res = await fetch("/api/media/convert", {
          method: "POST",
          body: fd,
          signal: controller.signal,
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || `HTTP ${res.status}`);
        }
        blob = await res.blob();
      } else {
        const runner = getSharedWasmFfmpeg();
        blob = await runner.runSingleFile({
          file: sourceFile,
          outputExt: targetExt,
          mimeType: MEDIA_MIME_MAP[targetExt],
          onProgress: setProgress,
          signal: controller.signal,
          buildArgs: (inName, outName) =>
            buildGifFfmpegArgs(inName, outName, {
              mode,
              startTime: activeTab === "video-to-gif" ? startTime : undefined,
              endTime:
                activeTab === "video-to-gif" && endTime > startTime
                  ? endTime
                  : undefined,
              fps,
              width: widthPx > 0 ? widthPx : undefined,
              loopCount: resolvedLoopCount,
              useTwoPassPalette,
              maxColors,
              dither,
              crop: cropRect,
            }).filter((a) => a !== "-y"),
        });
      }

      setOutputExt(targetExt);
      setOutputBlob(blob);
      setOutputUrl(createUrl(blob));
      setProgress(100);
    } catch (err) {
      if (!controller.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : "GIF synthesis failed");
      }
    } finally {
      if (ticker) clearInterval(ticker);
      setIsProcessing(false);
      abortRef.current = null;
    }
  };

  const sizeComparison =
    sourceFile && outputBlob
      ? computeSizeDelta(sourceFile.size, outputBlob.size)
      : null;

  return (
    <div className="space-y-6">
      {/* Mode Navigation Tabs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 bg-neutral-900/90 border border-neutral-800 rounded-2xl p-1.5">
        {(
          [
            {
              id: "video-to-gif",
              label: "Video → GIF",
              sub: "Trim, Crop & 2-Pass",
              icon: Clapperboard,
            },
            {
              id: "images-to-gif",
              label: "Images → GIF",
              sub: "Frame Sequencer",
              icon: Images,
            },
            {
              id: "gif-to-video",
              label: "GIF → Video",
              sub: "MP4 / WebM Shrink",
              icon: Film,
            },
            {
              id: "gif-optimize",
              label: "GIF Optimizer",
              sub: "Crop, Resize & Palette",
              icon: Sparkles,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => switchTab(tab.id)}
              className={`rounded-xl p-3 text-left transition-all flex items-center gap-3 border ${
                active
                  ? "bg-neutral-800 border-violet-500/50 text-white shadow-md"
                  : "border-transparent text-neutral-400 hover:bg-neutral-800/50 hover:text-neutral-200"
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  active
                    ? "bg-violet-500/20 text-violet-300 border border-violet-500/40"
                    : "bg-neutral-950 border border-neutral-800 text-neutral-400"
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold truncate">
                  {tab.label}
                </p>
                <p className="text-[11px] text-neutral-500 truncate">{tab.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Studio Controls */}
        <div className="lg:col-span-4 bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-300">
              GIF Synthesis Controls
            </h2>
            <div className="flex rounded-lg bg-neutral-950 border border-neutral-800 p-0.5 text-[10px] font-mono">
              <button
                onClick={() => setEngineMode("hybrid")}
                className={`px-2 py-0.5 rounded ${
                  engineMode === "hybrid"
                    ? "bg-violet-500/20 text-violet-300"
                    : "text-neutral-500"
                }`}
              >
                {nativeAvailable ? "Turbo" : "Auto"}
              </button>
              <button
                onClick={() => setEngineMode("wasm")}
                className={`px-2 py-0.5 rounded ${
                  engineMode === "wasm"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "text-neutral-500"
                }`}
              >
                WASM
              </button>
            </div>
          </div>

          {activeTab === "gif-to-video" && (
            <div className="space-y-2">
              <label className="text-xs font-medium text-neutral-400">
                Target Video Container
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["mp4", "webm"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => setVideoTargetFmt(fmt)}
                    className={`py-2 rounded-lg text-xs font-mono uppercase font-semibold border ${
                      videoTargetFmt === fmt
                        ? "bg-violet-500/20 border-violet-500 text-violet-300"
                        : "bg-neutral-950 border-neutral-800 text-neutral-400"
                    }`}
                  >
                    {fmt === "mp4" ? "MP4 (H.264)" : "WEBM (VP8)"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* FPS Selector (for Video->GIF, GIF->Video, GIF Optimize) */}
          {activeTab !== "images-to-gif" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400 font-medium">Frame Rate</span>
                <span className="font-mono text-violet-300 font-semibold">
                  {fps} FPS
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={30}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full accent-violet-500 cursor-pointer"
              />
              <div className="flex gap-1">
                {[8, 12, 15, 20, 24, 30].map((v) => (
                  <button
                    key={v}
                    onClick={() => setFps(v)}
                    className={`flex-1 py-1 rounded text-[10px] font-mono border ${
                      fps === v
                        ? "bg-violet-500/20 border-violet-500/40 text-violet-300"
                        : "bg-neutral-950 border-neutral-800 text-neutral-500"
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Width / Scale */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-400 font-medium">
                Output Width (Scale)
              </span>
              <span className="font-mono text-emerald-400 font-semibold">
                {widthPx === 0 ? "Original Width" : `${widthPx}px`}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { label: "Original", val: 0 },
                { label: "320px", val: 320 },
                { label: "480px", val: 480 },
                { label: "500px", val: 500 },
                { label: "640px", val: 640 },
                { label: "800px", val: 800 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  onClick={() => setWidthPx(opt.val)}
                  className={`py-1.5 rounded-lg text-xs font-mono border ${
                    widthPx === opt.val
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                      : "bg-neutral-950 border-neutral-800 text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* GIF-Specific Controls (Loop + 2-Pass Palette) */}
          {activeTab !== "gif-to-video" && (
            <>
              <div className="space-y-2 pt-2 border-t border-neutral-800/80">
                <label className="text-xs font-medium text-neutral-400 block">
                  Loop Behavior
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: "infinite", label: "Infinite" },
                      { id: "once", label: "Play Once" },
                      { id: "custom", label: "Custom N" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setLoopMode(m.id)}
                      className={`py-1.5 rounded-lg text-xs font-mono border ${
                        loopMode === m.id
                          ? "bg-neutral-800 border-neutral-600 text-white"
                          : "bg-neutral-950 border-neutral-800 text-neutral-500"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {loopMode === "custom" && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-neutral-400">Repeat Count</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={customLoops}
                      onChange={(e) =>
                        setCustomLoops(Math.max(1, Number(e.target.value)))
                      }
                      className="w-20 bg-neutral-950 border border-neutral-800 rounded px-2 py-1 text-xs font-mono text-right"
                    />
                  </div>
                )}
              </div>

              {/* 2-Pass Palette Generation */}
              <div className="space-y-3 pt-2 border-t border-neutral-800/80">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-violet-300 block">
                      2-Pass HD Palette (palettegen)
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      Eliminates color banding & preserves crisp gradients
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={useTwoPassPalette}
                    onChange={(e) => setUseTwoPassPalette(e.target.checked)}
                    className="w-4 h-4 accent-violet-500 rounded"
                  />
                </label>

                {useTwoPassPalette && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] font-mono text-neutral-500 block mb-1">
                        MAX COLORS
                      </span>
                      <select
                        value={maxColors}
                        onChange={(e) => setMaxColors(Number(e.target.value))}
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-2 py-1.5 text-xs font-mono text-neutral-200"
                      >
                        <option value={256}>256 Colors (HD)</option>
                        <option value={128}>128 Colors</option>
                        <option value={64}>64 Colors (Small)</option>
                        <option value={32}>32 Colors (Ultra-Light)</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-[10px] font-mono text-neutral-500 block mb-1">
                        DITHERING
                      </span>
                      <select
                        value={dither}
                        onChange={(e) =>
                          setDither(e.target.value as GifDitherMode)
                        }
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-lg px-2 py-1.5 text-xs font-mono text-neutral-200"
                      >
                        <option value="bayer">Bayer (Crisp)</option>
                        <option value="floyd_steinberg">Floyd-Steinberg</option>
                        <option value="sierra2_4a">Sierra2 (Smooth)</option>
                        <option value="none">None (Flat UI)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Action CTA */}
          {isProcessing ? (
            <div className="space-y-2">
              <div className="h-2 w-full bg-neutral-950 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <button
                onClick={() => abortRef.current?.abort()}
                className="w-full py-2.5 rounded-xl text-xs font-semibold bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25 flex items-center justify-center gap-2"
              >
                <XCircle className="w-4 h-4" />
                Cancel Synthesis ({progress}%)
              </button>
            </div>
          ) : (
            <button
              onClick={handleRunConversion}
              disabled={
                activeTab === "images-to-gif" ? frames.length === 0 : !sourceFile
              }
              className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white hover:from-violet-400 hover:to-fuchsia-400 transition-all shadow-lg shadow-violet-500/20 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>
                {activeTab === "gif-to-video"
                  ? `Export as ${videoTargetFmt.toUpperCase()}`
                  : activeTab === "gif-optimize"
                    ? "Optimize & Export GIF"
                    : "Synthesize HD GIF"}
              </span>
            </button>
          )}

          {errorMsg && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2.5">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Right Interactive Canvas / Timeline / Frame Sequencer */}
        <div className="lg:col-span-8 space-y-4">
          {/* Output Preview Card when completed */}
          {outputUrl && outputBlob && (
            <div className="bg-neutral-900 border border-emerald-500/40 rounded-2xl p-5 space-y-4 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-mono uppercase text-emerald-400">
                    Synthesis Complete
                  </span>
                  <div className="flex items-center gap-2.5 mt-0.5 text-sm font-mono">
                    {sourceFile && (
                      <>
                        <span className="text-neutral-400">
                          {formatBytes(sourceFile.size)}
                        </span>
                        <span className="text-neutral-600">→</span>
                      </>
                    )}
                    <span className="text-white font-bold">
                      {formatBytes(outputBlob.size)}
                    </span>
                    {sizeComparison && (
                      <span
                        className={`text-xs px-2 py-0.5 rounded ${
                          sizeComparison.tone === "positive"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {sizeComparison.label}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={clearOutput}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-neutral-800 text-neutral-200 hover:bg-neutral-700 flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Adjust & Re-run
                  </button>
                  <button
                    onClick={() =>
                      triggerDownload(
                        outputBlob,
                        sourceFile
                          ? replaceExtension(
                              sourceFile.name,
                              outputExt,
                              "_zeroframes"
                            )
                          : `zeroframes_sequence.${outputExt}`
                      )
                    }
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    Download {outputExt.toUpperCase()}
                  </button>
                </div>
              </div>

              <div className="bg-checkerboard rounded-xl border border-neutral-800 p-4 flex justify-center">
                {outputExt === "gif" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={outputUrl}
                    alt="Synthesized GIF"
                    className="max-h-[52vh] max-w-full rounded-lg shadow-lg"
                  />
                ) : (
                  <video
                    src={outputUrl}
                    controls
                    autoPlay
                    loop
                    muted
                    className="max-h-[52vh] max-w-full rounded-lg shadow-lg"
                  />
                )}
              </div>
            </div>
          )}

          {/* MODE B: Images -> GIF Frame Sequencer */}
          {activeTab === "images-to-gif" ? (
            <div className="space-y-4">
              <DropzoneCard
                onFilesAccepted={handleFramesAccepted}
                accept={{
                  "image/png": [".png"],
                  "image/jpeg": [".jpg", ".jpeg"],
                  "image/webp": [".webp"],
                  "image/bmp": [".bmp"],
                  "image/avif": [".avif"],
                }}
                multiple
                compact={frames.length > 0}
                accent="purple"
                title={
                  frames.length > 0
                    ? "Drop more image frames to append"
                    : "Drop multiple images to build an animated GIF"
                }
                subtitle="Drag frames to reorder sequence and customize per-frame delay in milliseconds"
                formatBadges={["PNG", "JPG", "WEBP", "AVIF", "BMP"]}
              />

              {frames.length > 0 && (
                <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-neutral-800">
                    <span className="text-xs font-medium text-neutral-300">
                      {frames.length} Frame{frames.length > 1 ? "s" : ""} • Total
                      Duration:{" "}
                      <strong className="font-mono text-violet-300">
                        {(
                          frames.reduce((acc, f) => acc + f.delayMs, 0) / 1000
                        ).toFixed(2)}
                        s
                      </strong>
                    </span>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-neutral-400">
                        Global Delay:
                      </span>
                      <input
                        type="number"
                        min={20}
                        max={10000}
                        step={10}
                        value={globalDelayMs}
                        onChange={(e) =>
                          setGlobalDelayMs(Math.max(20, Number(e.target.value)))
                        }
                        className="w-20 bg-neutral-950 border border-neutral-800 rounded-lg px-2 py-1 text-xs font-mono text-white"
                      />
                      <span className="text-xs font-mono text-neutral-500">ms</span>
                      <button
                        onClick={applyGlobalDelayToAll}
                        className="px-2.5 py-1 rounded-lg text-xs bg-neutral-800 text-neutral-200 hover:bg-neutral-700"
                      >
                        Apply All
                      </button>
                      <button
                        onClick={() => {
                          revokeAll();
                          setFrames([]);
                        }}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-neutral-800"
                        title="Clear all frames"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Draggable Frame Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {frames.map((frame, idx) => (
                      <div
                        key={frame.id}
                        draggable
                        onDragStart={() => setDragIndex(idx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (dragIndex !== null && dragIndex !== idx) {
                            moveFrame(dragIndex, idx);
                          }
                          setDragIndex(null);
                        }}
                        className="bg-neutral-950 border border-neutral-800 hover:border-violet-500/50 rounded-xl p-2.5 space-y-2 transition-all cursor-grab active:cursor-grabbing"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
                          <span className="flex items-center gap-1">
                            <GripVertical className="w-3.5 h-3.5 text-neutral-600" />
                            #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => moveFrame(idx, idx - 1)}
                              disabled={idx === 0}
                              className="p-0.5 hover:text-white disabled:opacity-30"
                            >
                              <ArrowLeft className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => moveFrame(idx, idx + 1)}
                              disabled={idx === frames.length - 1}
                              className="p-0.5 hover:text-white disabled:opacity-30"
                            >
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => removeFrame(frame.id)}
                              className="p-0.5 text-neutral-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={frame.previewUrl}
                          alt={frame.file.name}
                          className="w-full h-28 object-contain rounded-lg bg-checkerboard border border-neutral-900"
                        />

                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <span className="text-[10px] text-neutral-500 flex items-center gap-1">
                            <Clock className="w-3 h-3" /> Delay
                          </span>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={20}
                              max={10000}
                              step={10}
                              value={frame.delayMs}
                              onChange={(e) => {
                                const val = Math.max(20, Number(e.target.value));
                                setFrames((prev) =>
                                  prev.map((f) =>
                                    f.id === frame.id ? { ...f, delayMs: val } : f
                                  )
                                );
                              }}
                              className="w-16 bg-neutral-900 border border-neutral-800 rounded px-1.5 py-0.5 text-xs font-mono text-right text-violet-300"
                            />
                            <span className="text-[10px] font-mono text-neutral-500">
                              ms
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : !sourceFile ? (
            /* Single-file Dropzones for Video->GIF, GIF->Video, GIF Optimize */
            <DropzoneCard
              onFilesAccepted={handleSingleSourceAccepted}
              multiple={false}
              accent="purple"
              accept={
                activeTab === "video-to-gif"
                  ? {
                      "video/mp4": [".mp4"],
                      "video/quicktime": [".mov"],
                      "video/webm": [".webm"],
                      "video/mpeg": [".mpeg", ".mpg"],
                      "video/x-matroska": [".mkv"],
                      "video/x-msvideo": [".avi"],
                    }
                  : { "image/gif": [".gif"] }
              }
              title={
                activeTab === "video-to-gif"
                  ? "Drop a video file to convert into an HD GIF"
                  : activeTab === "gif-to-video"
                    ? "Drop an animated GIF to convert to MP4 or WebM"
                    : "Drop a GIF to crop, resize, or optimize its palette"
              }
              subtitle={
                activeTab === "video-to-gif"
                  ? "Supports interactive trim timeline, visual handle cropping, and 2-pass color palette synthesis"
                  : "Lossless frame extraction with precision crop handles and live size comparison"
              }
              formatBadges={
                activeTab === "video-to-gif"
                  ? ["MP4", "MOV", "WEBM", "MPEG", "MKV", "AVI"]
                  : ["GIF"]
              }
            />
          ) : (
            /* Loaded Video / GIF Interactive Crop & Trim Studio */
            <div className="bg-neutral-900/90 border border-neutral-800 rounded-2xl p-5 space-y-4">
              {/* Top Toolbar: Crop Toggle + Coordinates + Replace */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-neutral-950 border border-neutral-800 rounded-xl p-3 font-mono text-xs">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      const next = !enableCrop;
                      setEnableCrop(next);
                      if (next && !crop) {
                        setCrop({
                          unit: "%",
                          width: 60,
                          height: 60,
                          x: 20,
                          y: 20,
                        });
                      } else if (!next) {
                        setCrop(undefined);
                        setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg font-sans font-medium flex items-center gap-1.5 border transition-colors ${
                      enableCrop
                        ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                        : "bg-neutral-900 border-neutral-700 text-neutral-300 hover:text-white"
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    {enableCrop ? "Visual Crop Active" : "Enable Visual Crop"}
                  </button>

                  {enableCrop && (
                    <div className="flex items-center gap-3">
                      <span className="text-blue-400">
                        X:{realCoords.x}px Y:{realCoords.y}px
                      </span>
                      <span className="text-emerald-400 font-bold">
                        {realCoords.w}px × {realCoords.h}px
                      </span>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => {
                    revokeUrl(sourceUrl);
                    setSourceFile(null);
                    setSourceUrl("");
                    clearOutput();
                  }}
                  className="text-neutral-400 hover:text-red-400 font-sans font-medium flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Source
                </button>
              </div>

              {/* Media Viewport with optional ReactCrop */}
              <div className="bg-black rounded-xl border border-neutral-800 p-3 flex justify-center items-center overflow-hidden">
                {enableCrop ? (
                  <ReactCrop
                    crop={crop}
                    onChange={(_, pctCrop) => setCrop(pctCrop)}
                    onComplete={(c) => {
                      updateRealCoords(c);
                    }}
                    className="max-h-[50vh]"
                  >
                    {activeTab === "video-to-gif" ? (
                      <video
                        ref={mediaRef as React.RefObject<HTMLVideoElement>}
                        src={sourceUrl}
                        controls
                        muted
                        loop
                        onTimeUpdate={(e) =>
                          setCurrentTime(e.currentTarget.currentTime)
                        }
                        onLoadedMetadata={(e) => {
                          const dur = e.currentTarget.duration || 0;
                          setVideoDuration(dur);
                          setEndTime(Number(dur.toFixed(1)));
                        }}
                        className="max-h-[50vh] max-w-full"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        ref={mediaRef as React.RefObject<HTMLImageElement>}
                        src={sourceUrl}
                        alt="GIF source"
                        className="max-h-[50vh] max-w-full"
                      />
                    )}
                  </ReactCrop>
                ) : activeTab === "video-to-gif" ? (
                  <video
                    ref={mediaRef as React.RefObject<HTMLVideoElement>}
                    src={sourceUrl}
                    controls
                    autoPlay
                    muted
                    loop
                    onTimeUpdate={(e) =>
                      setCurrentTime(e.currentTarget.currentTime)
                    }
                    onLoadedMetadata={(e) => {
                      const dur = e.currentTarget.duration || 0;
                      setVideoDuration(dur);
                      setEndTime(Number(dur.toFixed(1)));
                    }}
                    className="max-h-[50vh] max-w-full rounded-lg"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    ref={mediaRef as React.RefObject<HTMLImageElement>}
                    src={sourceUrl}
                    alt="GIF source"
                    className="max-h-[50vh] max-w-full rounded-lg"
                  />
                )}
              </div>

              {/* Start / End Trim Timeline for Video -> GIF */}
              {activeTab === "video-to-gif" && videoDuration > 0 && (
                <div className="bg-neutral-950 border border-neutral-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-neutral-200 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-violet-400" />
                      Trim Clip Timeline
                    </span>
                    <span className="font-mono text-neutral-400">
                      Playhead: {formatDuration(currentTime)} • Clip:{" "}
                      <strong className="text-violet-300">
                        {Math.max(0, endTime - startTime).toFixed(1)}s
                      </strong>{" "}
                      / {formatDuration(videoDuration)}
                    </span>
                  </div>

                  {/* Visual Trim Range Bar */}
                  <div className="relative h-2.5 bg-neutral-900 rounded-full overflow-hidden border border-neutral-800">
                    <div
                      className="absolute inset-y-0 bg-gradient-to-r from-violet-500 to-emerald-400"
                      style={{
                        left: `${(startTime / videoDuration) * 100}%`,
                        width: `${Math.max(
                          1,
                          ((endTime - startTime) / videoDuration) * 100
                        )}%`,
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-mono text-neutral-400 w-16">
                        Start (s)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, endTime - 0.1)}
                        step={0.1}
                        value={startTime}
                        onChange={(e) =>
                          setStartTime(
                            Math.max(
                              0,
                              Math.min(endTime - 0.1, Number(e.target.value))
                            )
                          )
                        }
                        className="w-24 bg-neutral-900 border border-neutral-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                      <button
                        onClick={() =>
                          setStartTime(
                            Number(
                              Math.min(endTime - 0.1, currentTime).toFixed(1)
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg text-[11px] bg-neutral-800 text-neutral-300 hover:text-white"
                      >
                        Use Playhead
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="text-xs font-mono text-neutral-400 w-16">
                        End (s)
                      </label>
                      <input
                        type="number"
                        min={startTime + 0.1}
                        max={videoDuration}
                        step={0.1}
                        value={endTime}
                        onChange={(e) =>
                          setEndTime(
                            Math.min(
                              videoDuration,
                              Math.max(startTime + 0.1, Number(e.target.value))
                            )
                          )
                        }
                        className="w-24 bg-neutral-900 border border-neutral-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                      />
                      <button
                        onClick={() =>
                          setEndTime(
                            Number(
                              Math.max(startTime + 0.1, currentTime).toFixed(1)
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg text-[11px] bg-neutral-800 text-neutral-300 hover:text-white"
                      >
                        Use Playhead
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
