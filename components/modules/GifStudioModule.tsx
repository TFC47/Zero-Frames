"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  Lock,
} from "lucide-react";
import {
  buildGifFfmpegArgs,
  MEDIA_MIME_MAP,
  type CropRect,
  type GifDitherMode,
} from "@/lib/ffmpeg/commandBuilder";
import { getSharedWasmFfmpeg } from "@/lib/ffmpeg/wasmFfmpeg";
import { isStaticOnlyMode } from "@/lib/runtime/staticMode";
import {
  canUseServerUpload,
  getForceLocalOnlyServerSnapshot,
  getForceLocalOnlySession,
  setForceLocalOnlySession,
  subscribeForceLocalOnly,
} from "@/lib/runtime/uploadBudget";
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
  const { createUrl, revokeUrl } = useObjectUrls();

  const [activeTab, setActiveTab] = useState<GifStudioTab>("video-to-gif");
  const [nativeAvailable, setNativeAvailable] = useState<boolean>(false);
  const [engineMode, setEngineMode] = useState<"hybrid" | "wasm">("hybrid");
  const forceLocalOnly = useSyncExternalStore(
    subscribeForceLocalOnly,
    getForceLocalOnlySession,
    getForceLocalOnlyServerSnapshot
  );

  // Single-source state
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
  const [stageText, setStageText] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputExt, setOutputExt] = useState<"gif" | "mp4" | "webm">("gif");

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isStaticOnlyMode() || forceLocalOnly) return;
    fetch("/api/media/convert")
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.nativeAvailable === "boolean") {
          setNativeAvailable(d.nativeAvailable);
        }
      })
      .catch(() => setNativeAvailable(false));
  }, [forceLocalOnly]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const dirty = Boolean(sourceFile || frames.length > 0 || outputBlob);
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "gif-studio", dirty } })
    );
  }, [frames.length, outputBlob, sourceFile]);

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

  // Compute source pixel coordinates from either a PixelCrop or an initial Percentage Crop
  const computeCoordsFromDefaultPercent = useCallback(
    (pct = { x: 20, y: 20, width: 60, height: 60 }) => {
      const el = mediaRef.current;
      if (!el) return;
      const sourceWidth =
        el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
      const sourceHeight =
        el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
      if (sourceWidth > 0 && sourceHeight > 0) {
        setRealCoords({
          x: Math.round((pct.x / 100) * sourceWidth),
          y: Math.round((pct.y / 100) * sourceHeight),
          w: Math.round((pct.width / 100) * sourceWidth),
          h: Math.round((pct.height / 100) * sourceHeight),
        });
      }
    },
    []
  );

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
    if (file.size === 0) {
      setErrorMsg(`${file.name}: File is empty (0 bytes) and cannot be processed.`);
      return;
    }
    clearOutput();
    if (sourceUrl) revokeUrl(sourceUrl);
    const url = createUrl(file);
    setSourceFile(file);
    setSourceUrl(url);
    setStartTime(0);
    setEndTime(0);
    setVideoDuration(0);
    setEnableCrop(false);
    setCrop(undefined);
    setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
  };

  const handleFramesAccepted = (accepted: File[]) => {
    clearOutput();
    const valid = accepted.filter((file) => file.size > 0);
    if (valid.length < accepted.length) {
      setErrorMsg("Skipped 0-byte image frame(s) that could not be decoded.");
    }
    if (valid.length === 0) return;
    const added: SequenceFrame[] = valid.map((file) => ({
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

  const clearAllFrames = () => {
    frames.forEach((f) => revokeUrl(f.previewUrl));
    setFrames([]);
  };

  const resolvedLoopCount =
    loopMode === "infinite" ? 0 : loopMode === "once" ? -1 : customLoops;

  const handleRunConversion = async () => {
    clearOutput();
    const controller = new AbortController();
    abortRef.current = controller;
    const useServer =
      !forceLocalOnly &&
      !isStaticOnlyMode() &&
      engineMode === "hybrid" &&
      nativeAvailable;
    setIsProcessing(true);
    setProgress(10);
    setStageText(
      forceLocalOnly
        ? "100% Local Lock active — preparing FFmpeg WASM..."
        : useServer
          ? "Checking upload budget (≤ 4.0 MB Vercel limit)..."
          : "Preparing FFmpeg WASM..."
    );
    let ticker: ReturnType<typeof setInterval> | null = null;

    try {
      if (activeTab === "images-to-gif") {
        if (frames.length === 0) return;

        let blob: Blob;
        const totalBytes = frames.reduce((acc, f) => acc + f.file.size, 0);
        if (useServer && canUseServerUpload(totalBytes, forceLocalOnly)) {
          setStageText("Uploading frames to server FFmpeg...");
          ticker = setInterval(
            () => setProgress((p) => Math.min(92, p + 8)),
            300
          );
          try {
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
          } catch (serverErr) {
            if (ticker) {
              clearInterval(ticker);
              ticker = null;
            }
            if (controller.signal.aborted) throw serverErr;
            const runner = getSharedWasmFfmpeg();
            blob = await runner.assembleFramesToGif({
              frames: frames.map((f) => ({ file: f.file, delayMs: f.delayMs })),
              width: widthPx > 0 ? widthPx : undefined,
              loopCount: resolvedLoopCount,
              useTwoPassPalette,
              maxColors,
              dither,
              onProgress: setProgress,
              onStage: (pct, text) => {
                setProgress(pct);
                setStageText(text);
              },
              signal: controller.signal,
            });
          }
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
            onStage: (pct, text) => {
              setProgress(pct);
              setStageText(text);
            },
            signal: controller.signal,
          });
        }

        setOutputExt("gif");
        setOutputBlob(blob);
        setOutputUrl(createUrl(blob));
        setProgress(100);
        return;
      }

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

      const runGifWasm = () => {
        const runner = getSharedWasmFfmpeg();
        return runner.runSingleFile({
          file: sourceFile,
          outputExt: targetExt,
          mimeType: MEDIA_MIME_MAP[targetExt],
          onProgress: setProgress,
          onStage: (pct, text) => {
            setProgress(pct);
            setStageText(text);
          },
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
      };

      let blob: Blob;
      if (useServer && canUseServerUpload(sourceFile.size, forceLocalOnly)) {
        setStageText("Uploading to server FFmpeg...");
        ticker = setInterval(() => setProgress((p) => Math.min(92, p + 8)), 300);
        try {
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
        } catch (serverErr) {
          if (ticker) {
            clearInterval(ticker);
            ticker = null;
          }
          if (controller.signal.aborted) throw serverErr;
          blob = await runGifWasm();
        }
      } else {
        blob = await runGifWasm();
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
      setStageText("");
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
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 bg-[#060606] border border-white/10 rounded-2xl p-1.5">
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
                  ? "bg-[#080d0f] border-cyan-400/60 text-white shadow-[0_0_20px_rgba(34,211,238,0.08)]"
                  : "border-transparent text-white/60 hover:bg-white/[0.04] hover:text-white"
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  active
                    ? "bg-cyan-400 text-black"
                    : "bg-black border border-white/15 text-white/65"
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-semibold truncate">
                  {tab.label}
                </p>
                <p className="text-xs text-white/60 truncate">{tab.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Controls Sidebar */}
        <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              GIF Synthesis Controls
            </h2>
            <div className="flex rounded-lg bg-black border border-white/15 p-0.5 text-xs font-mono">
              <button
                onClick={() => setEngineMode("hybrid")}
                className={`px-2 py-0.5 rounded transition-colors ${
                  engineMode === "hybrid"
                    ? "bg-cyan-400 text-black font-semibold"
                    : "text-white/50 hover:text-white"
                }`}
              >
                {nativeAvailable ? "Turbo" : "Auto"}
              </button>
              <button
                onClick={() => setEngineMode("wasm")}
                className={`px-2 py-0.5 rounded ${
                  engineMode === "wasm"
                    ? "bg-cyan-400/20 text-cyan-300"
                    : "text-white/50 hover:text-white"
                }`}
              >
                WASM
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between gap-2 bg-black border border-white/10 rounded-xl px-3 py-2 cursor-pointer">
            <span className="text-xs text-white/80 flex items-center gap-1.5">
              <Lock className={`w-3.5 h-3.5 ${forceLocalOnly ? "text-cyan-400" : "text-white/50"}`} />
              <span>Force 100% Local Mode (Zero API)</span>
            </span>
            <input
              type="checkbox"
              checked={forceLocalOnly}
              onChange={(e) => setForceLocalOnlySession(e.target.checked)}
              className="w-4 h-4 accent-cyan-400 rounded cursor-pointer"
            />
          </label>

          {activeTab === "gif-to-video" && (
            <div className="space-y-2">
              <label className="text-xs font-medium text-white/65">
                Target Video Container
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(["mp4", "webm"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => setVideoTargetFmt(fmt)}
                    className={`py-2 rounded-lg text-xs font-mono uppercase font-semibold border ${
                      videoTargetFmt === fmt
                        ? "bg-cyan-400 text-black border-cyan-400"
                        : "bg-black border-white/15 text-white/70 hover:text-white"
                    }`}
                  >
                    {fmt === "mp4" ? "MP4 (H.264)" : "WEBM (VP8)"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* FPS Selector */}
          {activeTab !== "images-to-gif" && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/65 font-medium">Frame Rate</span>
                <span className="font-mono text-cyan-300 font-semibold">
                  {fps} FPS
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={30}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[8, 12, 15, 20, 24, 30].map((v) => (
                  <button
                    key={v}
                    onClick={() => setFps(v)}
                    className={`py-1 rounded text-xs font-mono border ${
                      fps === v
                        ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                        : "bg-black border-white/10 text-white/50 hover:text-white"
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
              <span className="text-white/65 font-medium">
                Output Width (Scale)
              </span>
              <span className="font-mono text-cyan-300 font-semibold">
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
                      ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                      : "bg-black border-white/10 text-white/65 hover:text-white"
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
              <div className="space-y-2 pt-2 border-t border-white/10">
                <label className="text-xs font-medium text-white/65 block">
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
                          ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                          : "bg-black border-white/10 text-white/50 hover:text-white"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {loopMode === "custom" && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-white/65">Repeat Count</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={customLoops}
                      onChange={(e) =>
                        setCustomLoops(Math.max(1, Number(e.target.value)))
                      }
                      className="w-20 bg-black border border-white/15 rounded px-2 py-1 text-xs font-mono text-right text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* 2-Pass HD Palette Generation */}
              <div className="space-y-3 pt-2 border-t border-white/10">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                      2-Pass HD Palette (palettegen)
                    </span>
                    <span className="text-xs text-white/45">
                      Eliminates color banding & preserves crisp gradients
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={useTwoPassPalette}
                    onChange={(e) => setUseTwoPassPalette(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400 rounded"
                  />
                </label>

                {useTwoPassPalette && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-xs font-mono text-white/50 block mb-1">
                        MAX COLORS
                      </span>
                      <select
                        value={maxColors}
                        onChange={(e) => setMaxColors(Number(e.target.value))}
                        className="w-full bg-black border border-white/15 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                      >
                        <option value={256}>256 Colors (HD)</option>
                        <option value={128}>128 Colors</option>
                        <option value={64}>64 Colors (Small)</option>
                        <option value={32}>32 Colors (Ultra-Light)</option>
                      </select>
                    </div>
                    <div>
                      <span className="text-xs font-mono text-white/50 block mb-1">
                        DITHERING
                      </span>
                      <select
                        value={dither}
                        onChange={(e) =>
                          setDither(e.target.value as GifDitherMode)
                        }
                        className="w-full bg-black border border-white/15 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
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
              {stageText && (
                <p className="text-xs font-mono text-cyan-300 truncate">{stageText}</p>
              )}
              <div className="h-2 w-full bg-black border border-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-cyan-500 to-cyan-300 transition-all duration-200"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <button
                onClick={() => abortRef.current?.abort()}
                className="w-full py-2.5 rounded-xl text-xs font-semibold bg-white/5 border border-white/20 text-white hover:border-cyan-400 hover:text-cyan-300 flex items-center justify-center gap-2"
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
              className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 transition-all shadow-[0_0_24px_rgba(34,211,238,0.25)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center gap-2"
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
            <p className="text-xs text-white bg-[#081216] border border-cyan-400/45 rounded-lg p-2.5">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Right Interactive Canvas / Timeline / Frame Sequencer */}
        <div className="lg:col-span-8 space-y-4">
          {/* Output Preview Card when completed */}
          {outputUrl && outputBlob && (
            <div className="bg-[#060606] border border-cyan-400/45 rounded-2xl p-5 space-y-4 shadow-[0_0_30px_rgba(34,211,238,0.08)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-mono uppercase text-cyan-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    Synthesis Complete
                  </span>
                  <div className="flex items-center gap-2.5 mt-0.5 text-sm font-mono">
                    {sourceFile && (
                      <>
                        <span className="text-white/55">
                          {formatBytes(sourceFile.size)}
                        </span>
                        <span className="text-white/30">→</span>
                      </>
                    )}
                    <span className="text-white font-bold">
                      {formatBytes(outputBlob.size)}
                    </span>
                    {sizeComparison && (
                      <span
                        className={`text-xs px-2 py-0.5 rounded border ${
                          sizeComparison.tone === "positive"
                            ? "bg-cyan-400/15 border-cyan-400/35 text-cyan-300"
                            : "bg-white/10 border-white/20 text-white/80"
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
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white hover:border-cyan-400/50 flex items-center gap-1.5"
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
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 flex items-center gap-1.5 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
                  >
                    <Download className="w-4 h-4" />
                    Download {outputExt.toUpperCase()}
                  </button>
                </div>
              </div>

              <div className="bg-checkerboard rounded-xl border border-white/10 p-4 flex justify-center">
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
                    playsInline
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
                accent="cyan"
                title={
                  frames.length > 0
                    ? "Drop more image frames to append"
                    : "Drop multiple images to build an animated GIF"
                }
                subtitle="Drag frames to reorder sequence and customize per-frame delay in milliseconds"
                formatBadges={["PNG", "JPG", "WEBP", "AVIF", "BMP"]}
              />

              {frames.length > 0 && (
                <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
                    <span className="text-xs font-medium text-white">
                      {frames.length} Frame{frames.length > 1 ? "s" : ""} • Total
                      Duration:{" "}
                      <strong className="font-mono text-cyan-300">
                        {(
                          frames.reduce((acc, f) => acc + f.delayMs, 0) / 1000
                        ).toFixed(2)}
                        s
                      </strong>
                    </span>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-white/60">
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
                        className="w-20 bg-black border border-white/15 rounded-lg px-2 py-1 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                      />
                      <span className="text-xs font-mono text-white/45">ms</span>
                      <button
                        onClick={applyGlobalDelayToAll}
                        className="px-2.5 py-1 rounded-lg text-xs bg-white/10 text-white hover:bg-cyan-400 hover:text-black font-medium transition-colors"
                      >
                        Apply All
                      </button>
                      <button
                        onClick={clearAllFrames}
                        className="p-1.5 rounded-lg text-white/50 hover:text-white hover:bg-white/10"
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
                        className="bg-black border border-white/15 hover:border-cyan-400/60 rounded-xl p-2.5 space-y-2 transition-all cursor-grab active:cursor-grabbing"
                      >
                        <div className="flex items-center justify-between text-xs font-mono text-white/65">
                          <span className="flex items-center gap-1">
                            <GripVertical className="w-3.5 h-3.5 text-white/35" />
                            #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => moveFrame(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label="Move frame backward"
                              className="p-1.5 rounded hover:bg-white/10 hover:text-cyan-300 disabled:opacity-30"
                            >
                              <ArrowLeft className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => moveFrame(idx, idx + 1)}
                              disabled={idx === frames.length - 1}
                              aria-label="Move frame forward"
                              className="p-1.5 rounded hover:bg-white/10 hover:text-cyan-300 disabled:opacity-30"
                            >
                              <ArrowRight className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => removeFrame(frame.id)}
                              aria-label="Remove frame"
                              className="p-1.5 rounded hover:bg-white/10 text-white/45 hover:text-white"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={frame.previewUrl}
                          alt={frame.file.name}
                          className="w-full h-28 object-contain rounded-lg bg-checkerboard border border-white/10"
                        />

                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <span className="text-xs text-white/50 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-cyan-400" /> Delay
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
                              className="w-16 bg-[#060606] border border-white/15 rounded px-1.5 py-0.5 text-xs font-mono text-right text-cyan-300 focus:border-cyan-400 focus:outline-none"
                            />
                            <span className="text-xs font-mono text-white/45">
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
            <DropzoneCard
              onFilesAccepted={handleSingleSourceAccepted}
              multiple={false}
              maxSizeBytes={250 * 1024 * 1024}
              limitNote="Up to 250 MB in-browser WASM (≤ 4.0 MB optional server under Vercel 4.5 MB limit)"
              accent="cyan"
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
                  : "Frame-accurate crop, resize, and palette optimization with live size comparison"
              }
              formatBadges={
                activeTab === "video-to-gif"
                  ? ["MP4", "MOV", "WEBM", "MPEG", "MKV", "AVI"]
                  : ["GIF"]
              }
            />
          ) : (
              /* Loaded Video / GIF Interactive Crop & Trim Workspace */
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
              {/* Top Toolbar: Crop Toggle + Coordinates + Replace */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-black border border-white/15 rounded-xl p-3 font-mono text-xs">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      const next = !enableCrop;
                      setEnableCrop(next);
                      if (next) {
                        const initialCrop = {
                          unit: "%" as const,
                          width: 60,
                          height: 60,
                          x: 20,
                          y: 20,
                        };
                        setCrop(initialCrop);
                        computeCoordsFromDefaultPercent(initialCrop);
                      } else {
                        setCrop(undefined);
                        setRealCoords({ x: 0, y: 0, w: 0, h: 0 });
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg font-sans font-medium flex items-center gap-1.5 border transition-colors ${
                      enableCrop
                        ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                        : "bg-white/5 border-white/15 text-white hover:border-cyan-400/50"
                    }`}
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    {enableCrop ? "Visual Crop Active" : "Enable Visual Crop"}
                  </button>

                  {enableCrop && (
                    <div className="flex items-center gap-3">
                      <span className="text-white/75">
                        X:{realCoords.x}px Y:{realCoords.y}px
                      </span>
                      <span className="text-cyan-300 font-bold">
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
                  className="text-white/60 hover:text-white font-sans font-medium flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Remove Source
                </button>
              </div>

              {/* Media Viewport with optional ReactCrop */}
              <div className="bg-black rounded-xl border border-white/10 p-3 flex justify-center items-center overflow-hidden">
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
                        playsInline
                        onTimeUpdate={(e) =>
                          setCurrentTime(e.currentTarget.currentTime)
                        }
                        onLoadedMetadata={(e) => {
                          const rawDur = e.currentTarget.duration;
                          const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
                          setVideoDuration(dur);
                          setEndTime(Number(dur.toFixed(1)));
                          computeCoordsFromDefaultPercent();
                        }}
                        className="max-h-[50vh] max-w-full"
                      />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        ref={mediaRef as React.RefObject<HTMLImageElement>}
                        src={sourceUrl}
                        alt="GIF source"
                        onLoad={() => computeCoordsFromDefaultPercent()}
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
                    playsInline
                    onTimeUpdate={(e) =>
                      setCurrentTime(e.currentTarget.currentTime)
                    }
                    onLoadedMetadata={(e) => {
                      const rawDur = e.currentTarget.duration;
                      const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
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
                <div className="bg-black border border-white/15 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-cyan-400" />
                      Trim Clip Timeline
                    </span>
                    <span className="font-mono text-white/60">
                      Playhead: {formatDuration(currentTime)} • Clip:{" "}
                      <strong className="text-cyan-300">
                        {Math.max(0, endTime - startTime).toFixed(1)}s
                      </strong>{" "}
                      / {formatDuration(videoDuration)}
                    </span>
                  </div>

                  <div className="relative h-2.5 bg-[#0a0a0a] rounded-full overflow-hidden border border-white/10">
                    <div
                      className="absolute inset-y-0 bg-gradient-to-r from-cyan-500 to-cyan-300"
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
                      <label className="text-xs font-mono text-white/60 w-16">
                        Start (s)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, Number((endTime - 0.1).toFixed(1)))}
                        step={0.1}
                        value={startTime}
                        onChange={(e) => {
                          const upper = Math.max(0, endTime - 0.1);
                          setStartTime(
                            Math.max(0, Math.min(upper, Number(e.target.value)))
                          );
                        }}
                        className="w-24 bg-[#060606] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                      />
                      <button
                        onClick={() =>
                          setStartTime(
                            Number(
                              Math.max(0, Math.min(endTime - 0.1, currentTime)).toFixed(1)
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-white/80 hover:bg-cyan-400 hover:text-black font-medium transition-colors"
                      >
                        Use Playhead
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="text-xs font-mono text-white/60 w-16">
                        End (s)
                      </label>
                      <input
                        type="number"
                        min={Math.min(videoDuration, Number((startTime + 0.1).toFixed(1)))}
                        max={videoDuration}
                        step={0.1}
                        value={endTime}
                        onChange={(e) => {
                          const lower = Math.min(videoDuration, startTime + 0.1);
                          setEndTime(
                            Math.min(
                              videoDuration,
                              Math.max(lower, Number(e.target.value))
                            )
                          );
                        }}
                        className="w-24 bg-[#060606] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                      />
                      <button
                        onClick={() =>
                          setEndTime(
                            Number(
                              Math.max(startTime + 0.1, currentTime).toFixed(1)
                            )
                          )
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs bg-white/10 text-white/80 hover:bg-cyan-400 hover:text-black font-medium transition-colors"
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
