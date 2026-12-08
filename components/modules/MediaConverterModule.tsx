"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Play,
  Sliders,
  Music,
  Film,
  Trash2,
  Archive,
  Loader2,
  Cpu,
  VolumeX,
  X,
} from "lucide-react";
import type { QueueItem } from "@/types/studio";
import {
  AUDIO_FORMATS,
  buildMediaFfmpegArgs,
  isAudioFormat,
  MEDIA_MIME_MAP,
  VIDEO_FORMATS,
  type AudioFormat,
  type CodecPreset,
  type MediaFormat,
  type VideoFormat,
} from "@/lib/ffmpeg/commandBuilder";
import { getSharedWasmFfmpeg } from "@/lib/ffmpeg/wasmFfmpeg";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { QueueItemCard } from "@/components/shared/QueueItemCard";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  formatBytes,
  getFileExtension,
  replaceExtension,
  triggerDownload,
  uid,
} from "@/lib/utils/formatters";
import { createBatchZip } from "@/lib/zip/batchZip";

const ACCEPTED_MEDIA_TYPES = {
  "video/mp4": [".mp4"],
  "video/mpeg": [".mpeg", ".mpg"],
  "video/quicktime": [".mov"],
  "video/x-matroska": [".mkv"],
  "video/mkv": [".mkv"],
  "video/x-msvideo": [".avi"],
  "video/avi": [".avi"],
  "video/msvideo": [".avi"],
  "video/webm": [".webm"],
  "video/3gpp": [".mp4", ".mov"],
  "audio/mpeg": [".mp3"],
  "audio/mp3": [".mp3"],
  "audio/wav": [".wav"],
  "audio/x-wav": [".wav"],
  "audio/wave": [".wav"],
  "audio/flac": [".flac"],
  "audio/x-flac": [".flac"],
  "audio/aac": [".aac"],
  "audio/x-aac": [".aac"],
  "audio/ogg": [".ogg"],
  "audio/mp4": [".m4a"],
  "audio/x-m4a": [".m4a"],
};

export function MediaConverterModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  const [items, setItems] = useState<QueueItem[]>([]);
  const [targetFormat, setTargetFormat] = useState<MediaFormat>("mp3");
  const [engineMode, setEngineMode] = useState<"hybrid" | "wasm">("hybrid");
  const [nativeAvailable, setNativeAvailable] = useState<boolean>(false);

  // Audio parameters
  const [audioBitrate, setAudioBitrate] = useState<string>("192k");
  const [sampleRate, setSampleRate] = useState<number>(0);
  const [audioChannels, setAudioChannels] = useState<0 | 1 | 2>(0);

  // Video parameters
  const [resolutionHeight, setResolutionHeight] = useState<number>(0);
  const [fps, setFps] = useState<number>(0);
  const [videoBitrate, setVideoBitrate] = useState<string>("auto");
  const [preset, setPreset] = useState<CodecPreset>("veryfast");
  const [stripAudio, setStripAudio] = useState<boolean>(false);

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [previewItem, setPreviewItem] = useState<QueueItem | null>(null);

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const batchCancelledRef = useRef<boolean>(false);

  useEffect(() => {
    fetch("/api/media/convert")
      .then((r) => r.json())
      .then((data) => {
        if (typeof data?.nativeAvailable === "boolean") {
          setNativeAvailable(data.nativeAvailable);
        }
      })
      .catch(() => setNativeAvailable(false));
  }, []);

  const handleFilesAccepted = useCallback(
    (accepted: File[]) => {
      const added: QueueItem[] = accepted.map((file) => {
        const ext = (getFileExtension(file.name) || "MEDIA").toUpperCase();
        return {
          id: uid("av"),
          file,
          inputUrl: createUrl(file),
          inputSize: file.size,
          sourceFormat: ext,
          targetFormat: targetFormat.toUpperCase(),
          status: "queued",
          progress: 0,
        };
      });
      setItems((prev) => [...prev, ...added]);
    },
    [createUrl, targetFormat]
  );

  const handleSelectFormat = (fmt: MediaFormat) => {
    setTargetFormat(fmt);
    setItems((prev) =>
      prev.map((it) => {
        if (it.status === "processing") return it;
        if (it.status === "completed") {
          if (it.outputUrl) revokeUrl(it.outputUrl);
          return {
            ...it,
            targetFormat: fmt.toUpperCase(),
            status: "queued",
            progress: 0,
            outputBlob: undefined,
            outputUrl: undefined,
            outputSize: undefined,
            outputFilename: undefined,
            statusText: undefined,
          };
        }
        return {
          ...it,
          targetFormat: fmt.toUpperCase(),
        };
      })
    );
  };

  const runViaWasm = useCallback(
    async (item: QueueItem, signal: AbortSignal): Promise<Blob> => {
      const runner = getSharedWasmFfmpeg();
      const srcExt = getFileExtension(item.file.name);
      return runner.runSingleFile({
        file: item.file,
        outputExt: targetFormat,
        mimeType: MEDIA_MIME_MAP[targetFormat],
        signal,
        onProgress: (pct) => {
          setItems((prev) =>
            prev.map((it) => (it.id === item.id ? { ...it, progress: pct } : it))
          );
        },
        buildArgs: (inName, outName) =>
          buildMediaFfmpegArgs(inName, outName, {
            targetFormat,
            audioBitrate,
            sampleRate,
            audioChannels,
            videoBitrate,
            resolutionHeight,
            fps,
            preset,
            stripAudio,
            inputIsAudioOnly: isAudioFormat(srcExt),
          }).filter((a) => a !== "-y"),
      });
    },
    [
      audioBitrate,
      audioChannels,
      fps,
      preset,
      resolutionHeight,
      sampleRate,
      stripAudio,
      targetFormat,
      videoBitrate,
    ]
  );

  const convertSingleItem = useCallback(
    async (item: QueueItem) => {
      const controller = new AbortController();
      abortControllersRef.current.set(item.id, controller);

      const useServer = engineMode === "hybrid" && nativeAvailable;

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                targetFormat: targetFormat.toUpperCase(),
                status: "processing",
                progress: 8,
                errorMessage: undefined,
                statusText: useServer
                  ? "Transcoding (Native FFmpeg)..."
                  : "Transcoding (WASM FFmpeg)...",
              }
            : it
        )
      );

      let progressTimer: ReturnType<typeof setInterval> | null = null;

      try {
        let outBlob: Blob;

        if (useServer && item.file.size <= 3.8 * 1024 * 1024) {
          progressTimer = setInterval(() => {
            setItems((prev) =>
              prev.map((it) =>
                it.id === item.id && it.status === "processing"
                  ? { ...it, progress: Math.min(92, it.progress + 7) }
                  : it
              )
            );
          }, 350);

          try {
            const fd = new FormData();
            fd.append("kind", "media");
            fd.append("file", item.file);
            fd.append("targetFormat", targetFormat);
            fd.append("audioBitrate", audioBitrate);
            fd.append("sampleRate", String(sampleRate));
            fd.append("audioChannels", String(audioChannels));
            fd.append("videoBitrate", videoBitrate);
            fd.append("resolutionHeight", String(resolutionHeight));
            fd.append("fps", String(fps));
            fd.append("preset", preset);
            fd.append("stripAudio", String(stripAudio));

            const res = await fetch("/api/media/convert", {
              method: "POST",
              body: fd,
              signal: controller.signal,
            });

            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              throw new Error(errJson.error || `HTTP ${res.status}`);
            }

            outBlob = await res.blob();
          } catch (serverErr) {
            if (progressTimer) {
              clearInterval(progressTimer);
              progressTimer = null;
            }
            if (controller.signal.aborted) throw serverErr;
            setItems((prev) =>
              prev.map((it) =>
                it.id === item.id
                  ? { ...it, statusText: "Switching to Browser WASM Engine..." }
                  : it
              )
            );
            outBlob = await runViaWasm(item, controller.signal);
          }
        } else {
          outBlob = await runViaWasm(item, controller.signal);
        }

        const outUrl = createUrl(outBlob);
        const outFilename = replaceExtension(item.file.name, targetFormat);

        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== item.id) return it;
            if (it.outputUrl) revokeUrl(it.outputUrl);
            return {
              ...it,
              status: "completed",
              progress: 100,
              outputBlob: outBlob,
              outputUrl: outUrl,
              outputSize: outBlob.size,
              outputFilename: outFilename,
              statusText: isAudioFormat(targetFormat)
                ? `${audioBitrate}${sampleRate ? ` • ${sampleRate / 1000}kHz` : ""}`
                : `${resolutionHeight ? `${resolutionHeight}p` : "Source Res"}${fps ? ` • ${fps}fps` : ""}`,
            };
          })
        );
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof Error && err.message.toLowerCase().includes("cancel"))
        ) {
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    status: "cancelled",
                    progress: 0,
                    statusText: "Cancelled",
                  }
                : it
            )
          );
        } else {
          const msg = err instanceof Error ? err.message : "Conversion failed";
          setItems((prev) =>
            prev.map((it) =>
              it.id === item.id
                ? {
                    ...it,
                    status: "error",
                    progress: 0,
                    errorMessage: msg,
                    statusText: undefined,
                  }
                : it
            )
          );
        }
      } finally {
        if (progressTimer) clearInterval(progressTimer);
        abortControllersRef.current.delete(item.id);
      }
    },
    [
      audioBitrate,
      audioChannels,
      createUrl,
      engineMode,
      fps,
      nativeAvailable,
      preset,
      resolutionHeight,
      revokeUrl,
      runViaWasm,
      sampleRate,
      stripAudio,
      targetFormat,
      videoBitrate,
    ]
  );

  const handleConvertAll = async () => {
    const pending = items.filter((it) => it.status !== "processing");
    if (pending.length === 0) return;
    batchCancelledRef.current = false;
    setIsBatchRunning(true);
    for (const item of pending) {
      if (batchCancelledRef.current) break;
      await convertSingleItem(item);
    }
    setIsBatchRunning(false);
  };

  const handleCancelItem = (id: string) => {
    abortControllersRef.current.get(id)?.abort();
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        revokeUrl(target.inputUrl);
        revokeUrl(target.outputUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
    if (previewItem?.id === id) setPreviewItem(null);
  };

  const handleClearAll = () => {
    batchCancelledRef.current = true;
    abortControllersRef.current.forEach((c) => c.abort());
    abortControllersRef.current.clear();
    revokeAll();
    setItems([]);
    setPreviewItem(null);
  };

  const completedItems = items.filter(
    (i) => i.status === "completed" && i.outputBlob
  );

  const handleDownloadZip = async () => {
    if (completedItems.length === 0) return;
    setIsZipping(true);
    try {
      const zip = await createBatchZip(
        completedItems.map((it) => ({
          filename:
            it.outputFilename || replaceExtension(it.file.name, targetFormat),
          data: it.outputBlob!,
        }))
      );
      triggerDownload(zip, `zero-frames-media-${targetFormat}.zip`);
    } finally {
      setIsZipping(false);
    }
  };

  const targetIsAudio = isAudioFormat(targetFormat);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Configuration Sidebar */}
        <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              Transcode Controls
            </h2>
            <div className="flex rounded-lg bg-black border border-white/15 p-0.5 text-xs font-mono">
              <button
                onClick={() => setEngineMode("hybrid")}
                title="Uses local Native FFmpeg when available, falls back to WASM"
                className={`px-2 py-0.5 rounded transition-colors ${
                  engineMode === "hybrid"
                    ? "bg-cyan-400 text-black font-semibold"
                    : "text-white/50 hover:text-white"
                }`}
              >
                {nativeAvailable ? "Turbo Native" : "Auto"}
              </button>
              <button
                onClick={() => setEngineMode("wasm")}
                title="Run 100% inside Browser @ffmpeg/ffmpeg WASM Worker"
                className={`px-2 py-0.5 rounded transition-colors ${
                  engineMode === "wasm"
                    ? "bg-cyan-400/20 text-cyan-300"
                    : "text-white/50 hover:text-white"
                }`}
              >
                WASM
              </button>
            </div>
          </div>

          {/* Audio Formats */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-white/65 flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5 text-cyan-400" />
              Audio Formats (Extract Audio from Video)
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {AUDIO_FORMATS.map((fmt: AudioFormat) => {
                const active = targetFormat === fmt;
                return (
                  <button
                    key={fmt}
                    onClick={() => handleSelectFormat(fmt)}
                    className={`py-2 px-2 rounded-lg text-xs font-mono uppercase font-semibold border transition-all ${
                      active
                        ? "bg-cyan-400 text-black border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
                        : "bg-black border-white/15 text-white/70 hover:text-white hover:border-cyan-400/40"
                    }`}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Video Formats */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-white/65 flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-cyan-400" />
              Video Containers
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {VIDEO_FORMATS.map((fmt: VideoFormat) => {
                const active = targetFormat === fmt;
                return (
                  <button
                    key={fmt}
                    onClick={() => handleSelectFormat(fmt)}
                    className={`py-2 px-2 rounded-lg text-xs font-mono uppercase font-semibold border transition-all ${
                      active
                        ? "bg-cyan-400 text-black border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.25)]"
                        : "bg-black border-white/15 text-white/70 hover:text-white hover:border-cyan-400/40"
                    }`}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Video Specific Parameters */}
          {!targetIsAudio && (
            <div className="space-y-3 pt-3 border-t border-white/10">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    RESOLUTION
                  </label>
                  <select
                    value={resolutionHeight}
                    onChange={(e) => setResolutionHeight(Number(e.target.value))}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={0}>Original</option>
                    <option value={2160}>2160p (4K)</option>
                    <option value={1080}>1080p (FHD)</option>
                    <option value={720}>720p (HD)</option>
                    <option value={480}>480p (SD)</option>
                    <option value={360}>360p (Compact)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    FRAME RATE (FPS)
                  </label>
                  <select
                    value={fps}
                    onChange={(e) => setFps(Number(e.target.value))}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={0}>Original</option>
                    <option value={60}>60 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={24}>24 FPS (Cinema)</option>
                    <option value={15}>15 FPS</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    VIDEO BITRATE
                  </label>
                  <select
                    value={videoBitrate}
                    onChange={(e) => setVideoBitrate(e.target.value)}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="auto">Auto (Smart CRF)</option>
                    <option value="1M">1 Mbps (Light)</option>
                    <option value="2500k">2.5 Mbps (Web)</option>
                    <option value="5M">5 Mbps (HD)</option>
                    <option value="8M">8 Mbps (High)</option>
                    <option value="12M">12 Mbps (Master)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    CODEC PRESET
                  </label>
                  <select
                    value={preset}
                    onChange={(e) => setPreset(e.target.value as CodecPreset)}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value="ultrafast">Ultrafast</option>
                    <option value="veryfast">Veryfast (Balanced)</option>
                    <option value="medium">Medium (High Compression)</option>
                    <option value="slow">Slow (Archival)</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-xs text-white/80 flex items-center gap-1.5">
                  <VolumeX className="w-3.5 h-3.5 text-cyan-400" />
                  Mute / Strip Audio Track
                </span>
                <input
                  type="checkbox"
                  checked={stripAudio}
                  onChange={(e) => setStripAudio(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded"
                />
              </label>
            </div>
          )}

          {/* Audio Specific Parameters */}
          {(targetIsAudio || !stripAudio) && (
            <div className="space-y-3 pt-3 border-t border-white/10">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    AUDIO BITRATE
                  </label>
                  <select
                    value={audioBitrate}
                    disabled={targetFormat === "wav" || targetFormat === "flac"}
                    onChange={(e) => setAudioBitrate(e.target.value)}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white disabled:opacity-40 focus:outline-none focus:border-cyan-400"
                  >
                    <option value="96k">96 kbps (Voice)</option>
                    <option value="128k">128 kbps (Standard)</option>
                    <option value="192k">192 kbps (High Fidelity)</option>
                    <option value="256k">256 kbps (High)</option>
                    <option value="320k">320 kbps (Max)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-mono text-white/55 block mb-1">
                    SAMPLE RATE
                  </label>
                  <select
                    value={sampleRate}
                    onChange={(e) => setSampleRate(Number(e.target.value))}
                    className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
                  >
                    <option value={0}>Original Hz</option>
                    <option value={48000}>48,000 Hz (Broadcast)</option>
                    <option value={44100}>44,100 Hz (CD Audio)</option>
                    <option value={32000}>32,000 Hz</option>
                    <option value={22050}>22,050 Hz</option>
                    <option value={16000}>16,000 Hz (Speech)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-mono text-white/55 block mb-1">
                  AUDIO CHANNELS
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { val: 0, label: "Original" },
                      { val: 2, label: "Stereo (2.0)" },
                      { val: 1, label: "Mono (1.0)" },
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.val}
                      onClick={() => setAudioChannels(ch.val)}
                      className={`py-1.5 rounded-lg text-xs font-mono border transition-colors ${
                        audioChannels === ch.val
                          ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                          : "bg-black border-white/10 text-white/55 hover:text-white"
                      }`}
                    >
                      {ch.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Convert Button */}
          <button
            onClick={handleConvertAll}
            disabled={items.length === 0 || isBatchRunning}
            className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 transition-all shadow-[0_0_24px_rgba(34,211,238,0.25)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {isBatchRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Transcoding Queue...</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>
                  Convert{" "}
                  {items.length > 0
                    ? `${items.length} File${items.length > 1 ? "s" : ""}`
                    : "Media"}{" "}
                  to {targetFormat.toUpperCase()}
                </span>
              </>
            )}
          </button>

          <p className="text-xs text-white/45 flex items-center gap-1.5">
            <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            {engineMode === "hybrid" && nativeAvailable
              ? "Hybrid Turbo active: hardware FFmpeg with instant cancellation."
              : "Browser WASM active: @ffmpeg/ffmpeg worker with zero network transfer."}
          </p>
        </div>

        {/* Right Dropzone & Queue */}
        <div className="lg:col-span-8 space-y-4">
          <DropzoneCard
            onFilesAccepted={handleFilesAccepted}
            accept={ACCEPTED_MEDIA_TYPES}
            multiple
            compact={items.length > 0}
            accent="cyan"
            title={
              items.length > 0
                ? "Drop more audio or video files"
                : "Drop audio or video files to convert"
            }
            subtitle="Extract MP3/WAV/FLAC audio from MP4/MPEG/MOV/MKV videos or cross-transcode any container"
            formatBadges={[
              "MP4",
              "MOV",
              "MKV",
              "WEBM",
              "MPEG",
              "AVI",
              "MP3",
              "WAV",
              "FLAC",
              "AAC",
              "OGG",
              "M4A",
            ]}
          />

          {items.length > 0 && (
            <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-medium text-white">
                Queue: {completedItems.length}/{items.length} completed
              </span>
              <div className="flex items-center gap-2">
                {completedItems.length > 1 && (
                  <button
                    onClick={handleDownloadZip}
                    disabled={isZipping}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5"
                  >
                    {isZipping ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Archive className="w-3.5 h-3.5" />
                    )}
                    <span>Download All (.zip)</span>
                  </button>
                )}
                <button
                  onClick={handleClearAll}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white/75 hover:text-white hover:border-white/35 transition-colors flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            {items.map((item) => (
              <QueueItemCard
                key={item.id}
                item={item}
                kind={isAudioFormat(item.targetFormat) ? "audio" : "video"}
                onRemove={handleRemoveItem}
                onCancel={handleCancelItem}
                onRetry={(id) => {
                  const found = items.find((x) => x.id === id);
                  if (found) convertSingleItem(found);
                }}
                onInspect={(it) => setPreviewItem(it)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Media Playback Preview Modal */}
      {previewItem && previewItem.outputUrl && (
        <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm animate-zf-backdrop flex items-center justify-center p-4">
          <div className="bg-[#060606] border border-white/15 rounded-2xl max-w-3xl w-full p-5 space-y-4 shadow-2xl animate-zf-scale-in">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Output Media Preview
                </h3>
                <p className="text-xs font-mono text-cyan-300">
                  {previewItem.outputFilename} •{" "}
                  {formatBytes(previewItem.outputSize)}
                </p>
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-black border border-white/10 rounded-xl p-4 flex items-center justify-center">
              {isAudioFormat(previewItem.targetFormat) ? (
                <audio
                  src={previewItem.outputUrl}
                  controls
                  autoPlay
                  className="w-full"
                />
              ) : (
                <video
                  src={previewItem.outputUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[60vh] max-w-full rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
