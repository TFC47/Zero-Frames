"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  Scissors,
  Crop as CropIcon,
  Mic,
  Target,
  FolderInput,
  FolderOutput,
  HardDrive,
  Lock,
  Zap,
} from "lucide-react";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import type { QueueItem } from "@/types/studio";
import {
  AUDIO_FORMATS,
  buildMediaFfmpegArgs,
  canUseLosslessStreamCopy,
  computeBitrateForTargetBytes,
  isAudioFormat,
  MEDIA_MIME_MAP,
  VIDEO_FORMATS,
  type AudioFormat,
  type CodecPreset,
  type CropRect,
  type MediaFormat,
  type VideoAspectPreset,
  type VideoFormat,
} from "@/lib/ffmpeg/commandBuilder";
import { getSharedWasmFfmpeg } from "@/lib/ffmpeg/wasmFfmpeg";
import {
  probeWebCodecsCapabilities,
  transcodeVideoWithWebCodecs,
  type WebCodecsCapabilityReport,
} from "@/lib/media/webcodecsTranscoder";
import {
  getStorageEstimate,
  isOpfsSupported,
  stageFileInOpfs,
  type OpfsStagedFile,
} from "@/lib/storage/opfsScratch";
import {
  isFolderBatchSupported,
  pickInputFolderFilesUniversal,
  pickOutputFolder,
  writeBlobToFolder,
} from "@/lib/storage/folderBatch";
import { isStaticOnlyMode } from "@/lib/runtime/staticMode";
import {
  canUseServerUpload,
  getForceLocalOnlyServerSnapshot,
  getForceLocalOnlySession,
  setForceLocalOnlySession,
  subscribeForceLocalOnly,
  VERCEL_SAFE_UPLOAD_BYTES,
} from "@/lib/runtime/uploadBudget";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";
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

interface MediaItemMeta {
  durationSec?: number;
  videoWidth?: number;
  videoHeight?: number;
  opfsStaged?: boolean;
}

const OPFS_AUTO_THRESHOLD_BYTES = 150 * 1024 * 1024; // 150 MB+

export function MediaConverterModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();
  const folderSupported = React.useSyncExternalStore(
    () => () => {},
    isFolderBatchSupported,
    () => false
  );
  const opfsSupported = React.useSyncExternalStore(
    () => () => {},
    isOpfsSupported,
    () => false
  );

  const [items, setItems] = useState<QueueItem<MediaItemMeta>[]>([]);
  const [targetFormat, setTargetFormat] = useState<MediaFormat>("mp3");
  const [engineMode, setEngineMode] = useState<"hybrid" | "gpu" | "wasm">("hybrid");
  const forceLocalOnly = useSyncExternalStore(
    subscribeForceLocalOnly,
    getForceLocalOnlySession,
    getForceLocalOnlyServerSnapshot
  );
  const [nativeAvailable, setNativeAvailable] = useState<boolean>(false);
  const [webcodecsCaps, setWebcodecsCaps] =
    useState<WebCodecsCapabilityReport | null>(null);

  // Audio parameters & Voice Denoiser (#9)
  const [audioBitrate, setAudioBitrate] = useState<string>("192k");
  const [sampleRate, setSampleRate] = useState<number>(0);
  const [audioChannels, setAudioChannels] = useState<0 | 1 | 2>(0);
  const [voiceDenoise, setVoiceDenoise] = useState<boolean>(false);
  const [audioFadeInSec, setAudioFadeInSec] = useState<number>(0);
  const [audioFadeOutSec, setAudioFadeOutSec] = useState<number>(0);

  // Video parameters, Trim/Crop/Aspect (#10) & Target Budget (#6)
  const [resolutionHeight, setResolutionHeight] = useState<number>(0);
  const [fps, setFps] = useState<number>(0);
  const [videoBitrate, setVideoBitrate] = useState<string>("auto");
  const [preset, setPreset] = useState<CodecPreset>("veryfast");
  const [stripAudio, setStripAudio] = useState<boolean>(false);
  const [streamCopy, setStreamCopy] = useState<boolean>(false);
  const [aspectPreset, setAspectPreset] = useState<VideoAspectPreset>("original");
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(0);
  const [enableVisualCrop, setEnableVisualCrop] = useState<boolean>(false);
  const [visualCrop, setVisualCrop] = useState<PercentCrop | undefined>(undefined);
  const [showTrimmerPanel, setShowTrimmerPanel] = useState<boolean>(false);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);

  const [targetBudgetEnabled, setTargetBudgetEnabled] = useState<boolean>(false);
  const [targetBudgetMb, setTargetBudgetMb] = useState<number>(25);

  // OPFS (#4) & Direct Folder Batch (#5)
  const [opfsAlwaysStage, setOpfsAlwaysStage] = useState<boolean>(false);
  const [storageInfoText, setStorageInfoText] = useState<string | null>(null);
  const [outputDirHandle, setOutputDirHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [folderStatusMsg, setFolderStatusMsg] = useState<string | null>(null);

  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [previewItem, setPreviewItem] = useState<QueueItem<MediaItemMeta> | null>(
    null
  );

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const opfsHandlesRef = useRef<Map<string, OpfsStagedFile>>(new Map());
  const activeItemIdsRef = useRef<Set<string>>(new Set());
  const clipVideoRef = useRef<HTMLVideoElement | null>(null);
  const batchCancelledRef = useRef<boolean>(false);
  const previewDialogRef = useRef<HTMLDivElement | null>(null);
  const previewCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const closePreviewModal = useCallback(() => setPreviewItem(null), []);
  useModalFocusTrap(
    Boolean(previewItem && previewItem.outputUrl),
    previewDialogRef,
    closePreviewModal,
    previewCloseBtnRef
  );

  useEffect(() => {
    if (!isStaticOnlyMode() && !forceLocalOnly) {
      fetch("/api/media/convert")
        .then((r) => r.json())
        .then((data) => {
          if (typeof data?.nativeAvailable === "boolean") {
            setNativeAvailable(data.nativeAvailable);
          }
        })
        .catch(() => setNativeAvailable(false));
    }

    probeWebCodecsCapabilities()
      .then((caps) => setWebcodecsCaps(caps))
      .catch(() => setWebcodecsCaps(null));

    getStorageEstimate()
      .then((est) => {
        if (est && est.quotaBytes > 0) {
          setStorageInfoText(
            `OPFS free: ${formatBytes(est.availableBytes)}`
          );
        }
      })
      .catch(() => {});

    const opfsMap = opfsHandlesRef.current;
    const controllers = abortControllersRef.current;
    const activeIds = activeItemIdsRef.current;
    return () => {
      batchCancelledRef.current = true;
      controllers.forEach((c) => c.abort());
      controllers.clear();
      activeIds.clear();
      opfsMap.forEach((h) => {
        void h.cleanup();
      });
      opfsMap.clear();
    };
  }, [forceLocalOnly]);

  const probeMediaDimensions = useCallback((file: File, url: string) => {
    return new Promise<{
      durationSec?: number;
      videoWidth?: number;
      videoHeight?: number;
    }>((resolve) => {
      const ext = getFileExtension(file.name);
      const isAud = isAudioFormat(ext) || file.type.startsWith("audio/");
      const el = document.createElement(isAud ? "audio" : "video");
      el.preload = "metadata";
      let settled = false;
      const cleanup = () => {
        el.onloadedmetadata = null;
        el.onerror = null;
        el.removeAttribute("src");
        el.load();
      };
      const timer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({});
      }, 10_000);
      el.onloadedmetadata = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const durationSec =
          Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;
        const videoWidth =
          !isAud && el instanceof HTMLVideoElement && el.videoWidth > 0
            ? el.videoWidth
            : undefined;
        const videoHeight =
          !isAud && el instanceof HTMLVideoElement && el.videoHeight > 0
            ? el.videoHeight
            : undefined;
        cleanup();
        resolve({ durationSec, videoWidth, videoHeight });
      };
      el.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        cleanup();
        resolve({});
      };
      el.src = url;
    });
  }, []);

  const handleFilesAccepted = useCallback(
    (accepted: File[]) => {
      const added: QueueItem<MediaItemMeta>[] = accepted.map((file) => {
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

      // Probe metadata + stage multi-GB files in OPFS asynchronously
      added.forEach((item) => {
        if (item.inputUrl) {
          probeMediaDimensions(item.file, item.inputUrl).then((meta) => {
            if (meta.durationSec || meta.videoWidth) {
              setItems((prev) =>
                prev.map((it) =>
                  it.id === item.id ? { ...it, meta: { ...it.meta, ...meta } } : it
                )
              );
            }
          });
        }

        activeItemIdsRef.current.add(item.id);
        if (
          opfsSupported &&
          (opfsAlwaysStage || item.file.size >= OPFS_AUTO_THRESHOLD_BYTES)
        ) {
          stageFileInOpfs(item.file)
            .then((staged) => {
              if (!activeItemIdsRef.current.has(item.id)) {
                void staged.cleanup();
                return;
              }
              opfsHandlesRef.current.set(item.id, staged);
              setItems((prev) =>
                prev.map((it) =>
                  it.id === item.id
                    ? { ...it, meta: { ...it.meta, opfsStaged: true } }
                    : it
                )
              );
            })
            .catch(() => {
              // Keep in-memory File fallback if OPFS quota is exceeded
            });
        }
      });
    },
    [createUrl, opfsAlwaysStage, opfsSupported, probeMediaDimensions, targetFormat]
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

  const resolveEffectiveParams = useCallback(
    (item: QueueItem<MediaItemMeta>) => {
      const start = trimStartSec > 0 ? trimStartSec : undefined;
      const end = trimEndSec > trimStartSec ? trimEndSec : undefined;
      const rawDuration = item.meta?.durationSec ?? 30;
      const clipDurationSec =
        end && start !== undefined
          ? Math.max(0.5, end - start)
          : end
            ? Math.max(0.5, end)
            : start !== undefined
              ? Math.max(0.5, rawDuration - start)
              : rawDuration;

      let pixelCrop: CropRect | undefined;
      if (
        enableVisualCrop &&
        visualCrop &&
        visualCrop.width > 1 &&
        visualCrop.height > 1 &&
        item.meta?.videoWidth &&
        item.meta?.videoHeight
      ) {
        pixelCrop = {
          x: Math.round((visualCrop.x / 100) * item.meta.videoWidth),
          y: Math.round((visualCrop.y / 100) * item.meta.videoHeight),
          width: Math.round((visualCrop.width / 100) * item.meta.videoWidth),
          height: Math.round((visualCrop.height / 100) * item.meta.videoHeight),
        };
      }

      let effVideoBitrate = videoBitrate;
      let effAudioBitrate = audioBitrate;
      if (targetBudgetEnabled) {
        const budget = computeBitrateForTargetBytes({
          targetBytes: Math.max(1, targetBudgetMb) * 1024 * 1024,
          durationSec: clipDurationSec,
          audioBitrateKbps: parseInt(audioBitrate, 10) || 128,
          hasAudio: !stripAudio,
        });
        effVideoBitrate = budget.videoBitrateArg;
        effAudioBitrate = isAudioFormat(targetFormat)
          ? `${Math.max(48, budget.videoBitrateKbps + budget.audioBitrateKbps)}k`
          : budget.audioBitrateArg;
      }

      return {
        startTime: start,
        endTime: end,
        clipDurationSec,
        aspectPreset,
        crop: pixelCrop,
        videoBitrate: effVideoBitrate,
        audioBitrate: effAudioBitrate,
      };
    },
    [
      aspectPreset,
      audioBitrate,
      enableVisualCrop,
      stripAudio,
      targetBudgetEnabled,
      targetBudgetMb,
      targetFormat,
      trimEndSec,
      trimStartSec,
      videoBitrate,
      visualCrop,
    ]
  );

  const runViaWasm = useCallback(
    async (item: QueueItem<MediaItemMeta>, signal: AbortSignal): Promise<Blob> => {
      const stagedHandle = opfsHandlesRef.current.get(item.id);
      const sourceFile = stagedHandle ? await stagedHandle.readFile() : item.file;
      const runner = getSharedWasmFfmpeg();
      const srcExt = getFileExtension(sourceFile.name);
      const eff = resolveEffectiveParams(item);

      const mediaCfg = {
        targetFormat,
        audioBitrate: eff.audioBitrate,
        sampleRate,
        audioChannels,
        videoBitrate: eff.videoBitrate,
        resolutionHeight,
        fps,
        preset,
        stripAudio,
        inputIsAudioOnly: isAudioFormat(srcExt),
        startTime: eff.startTime,
        endTime: eff.endTime,
        clipDurationSec: eff.clipDurationSec,
        aspectPreset: eff.aspectPreset,
        crop: eff.crop,
        voiceDenoise,
        audioFadeInSec: audioFadeInSec > 0 ? audioFadeInSec : undefined,
        audioFadeOutSec: audioFadeOutSec > 0 ? audioFadeOutSec : undefined,
      };
      const allowCopy = streamCopy && canUseLosslessStreamCopy(srcExt, mediaCfg);

      const executeWasm = (useStreamCopy: boolean) =>
        runner.runSingleFile({
          file: sourceFile,
          outputExt: targetFormat,
          mimeType: MEDIA_MIME_MAP[targetFormat],
          signal,
          onProgress: (pct) => {
            setItems((prev) =>
              prev.map((it) => (it.id === item.id ? { ...it, progress: pct } : it))
            );
          },
          onStage: (pct, stageText) => {
            setItems((prev) =>
              prev.map((it) =>
                it.id === item.id ? { ...it, progress: pct, statusText: stageText } : it
              )
            );
          },
          buildArgs: (inName, outName) =>
            buildMediaFfmpegArgs(inName, outName, {
              ...mediaCfg,
              streamCopy: useStreamCopy,
            }).filter((a) => a !== "-y"),
        });

      try {
        return await executeWasm(allowCopy);
      } catch (wasmErr) {
        if (!allowCopy || signal.aborted) throw wasmErr;
        // Incompatible codecs inside source container (e.g. MKV Opus/VP9 -> MP4) fail `-c copy`; retry clean re-encode
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? { ...it, statusText: "Re-encoding incompatible track..." }
              : it
          )
        );
        return executeWasm(false);
      }
    },
    [
      audioChannels,
      audioFadeInSec,
      audioFadeOutSec,
      fps,
      preset,
      resolutionHeight,
      resolveEffectiveParams,
      sampleRate,
      streamCopy,
      stripAudio,
      targetFormat,
      voiceDenoise,
    ]
  );

  const convertSingleItem = useCallback(
    async (item: QueueItem<MediaItemMeta>) => {
      const controller = new AbortController();
      abortControllersRef.current.set(item.id, controller);

      const stagedHandle = opfsHandlesRef.current.get(item.id);
      const sourceFile = stagedHandle ? await stagedHandle.readFile() : item.file;
      const eff = resolveEffectiveParams(item);
      const srcExt = getFileExtension(sourceFile.name);
      const allowStreamCopy =
        streamCopy &&
        canUseLosslessStreamCopy(srcExt, {
          targetFormat,
          audioBitrate: eff.audioBitrate,
          sampleRate,
          audioChannels,
          videoBitrate: eff.videoBitrate,
          resolutionHeight,
          fps,
          preset,
          stripAudio,
          inputIsAudioOnly: isAudioFormat(srcExt),
          startTime: eff.startTime,
          endTime: eff.endTime,
          aspectPreset: eff.aspectPreset,
          crop: eff.crop,
          voiceDenoise,
          audioFadeInSec: audioFadeInSec > 0 ? audioFadeInSec : undefined,
          audioFadeOutSec: audioFadeOutSec > 0 ? audioFadeOutSec : undefined,
        });

      const canGpuWebCodecs =
        !allowStreamCopy &&
        Boolean(webcodecsCaps?.supported) &&
        !isAudioFormat(targetFormat) &&
        (targetFormat === "mp4" || targetFormat === "webm") &&
        !voiceDenoise &&
        audioFadeInSec <= 0 &&
        audioFadeOutSec <= 0 &&
        (engineMode === "gpu" ||
          (engineMode === "hybrid" &&
            (!nativeAvailable ||
              forceLocalOnly ||
              sourceFile.size > VERCEL_SAFE_UPLOAD_BYTES)));

      const serverEligible =
        !forceLocalOnly &&
        !isStaticOnlyMode() &&
        engineMode === "hybrid" &&
        nativeAvailable;
      const useServer =
        serverEligible && canUseServerUpload(sourceFile.size, forceLocalOnly);
      const exceededVercelCap =
        serverEligible && sourceFile.size > VERCEL_SAFE_UPLOAD_BYTES;

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                targetFormat: targetFormat.toUpperCase(),
                status: "processing",
                progress: 8,
                errorMessage: undefined,
                statusText: allowStreamCopy
                  ? "Lossless Stream Copy (-c copy)..."
                  : canGpuWebCodecs
                    ? "Transcoding (WebCodecs GPU)..."
                    : useServer
                      ? "Transcoding (Native FFmpeg)..."
                      : exceededVercelCap
                        ? "Over 4.0 MB Vercel limit — transcoding locally in WASM..."
                        : "Transcoding (FFmpeg WASM)...",
              }
            : it
        )
      );

      let progressTimer: ReturnType<typeof setInterval> | null = null;

      try {
        if (sourceFile.size === 0) {
          throw new Error(`${sourceFile.name} is empty (0 bytes).`);
        }
        let outBlob: Blob;
        let outExt: string = targetFormat;

        if (canGpuWebCodecs) {
          try {
            const gpuRes = await transcodeVideoWithWebCodecs(sourceFile, {
              targetFormat: targetFormat === "mp4" ? "mp4" : "webm",
              height: resolutionHeight > 0 ? resolutionHeight : undefined,
              stripAudio,
              videoBitrateBps:
                eff.videoBitrate !== "auto"
                  ? parseInt(eff.videoBitrate, 10) *
                    (eff.videoBitrate.toUpperCase().endsWith("M") ? 1_000_000 : 1_000)
                  : undefined,
              startTimeSec: eff.startTime,
              endTimeSec: eff.endTime,
              aspectPreset: eff.aspectPreset,
              cropNormalized:
                enableVisualCrop && visualCrop
                  ? {
                      x: visualCrop.x,
                      y: visualCrop.y,
                      width: visualCrop.width,
                      height: visualCrop.height,
                    }
                  : null,
              signal: controller.signal,
              onProgress: (pct, stage) => {
                setItems((prev) =>
                  prev.map((it) =>
                    it.id === item.id ? { ...it, progress: pct, statusText: stage } : it
                  )
                );
              },
            });
            outBlob = gpuRes.blob;
            outExt = gpuRes.extension;
          } catch (gpuErr) {
            if (controller.signal.aborted) throw gpuErr;
            setItems((prev) =>
              prev.map((it) =>
                it.id === item.id
                  ? { ...it, statusText: "Fallback to FFmpeg Worker..." }
                  : it
              )
            );
            outBlob = await runViaWasm(item, controller.signal);
          }
        } else if (useServer) {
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
            const buildServerFormData = (useCopy: boolean) => {
              const fd = new FormData();
              fd.append("kind", "media");
              fd.append("file", sourceFile);
              fd.append("targetFormat", targetFormat);
              fd.append("audioBitrate", eff.audioBitrate);
              fd.append("sampleRate", String(sampleRate));
              fd.append("audioChannels", String(audioChannels));
              fd.append("videoBitrate", eff.videoBitrate);
              fd.append("resolutionHeight", String(resolutionHeight));
              fd.append("fps", String(fps));
              fd.append("preset", preset);
              fd.append("stripAudio", String(stripAudio));
              if (eff.startTime !== undefined) {
                fd.append("startTime", String(eff.startTime));
              }
              if (eff.endTime !== undefined) {
                fd.append("endTime", String(eff.endTime));
              }
              fd.append("clipDurationSec", String(eff.clipDurationSec));
              if (eff.aspectPreset && eff.aspectPreset !== "original") {
                fd.append("aspectPreset", eff.aspectPreset);
              }
              if (eff.crop) {
                fd.append("crop", JSON.stringify(eff.crop));
              }
              fd.append("voiceDenoise", String(voiceDenoise));
              if (audioFadeInSec > 0) {
                fd.append("audioFadeInSec", String(audioFadeInSec));
              }
              if (audioFadeOutSec > 0) {
                fd.append("audioFadeOutSec", String(audioFadeOutSec));
              }
              if (useCopy) {
                fd.append("streamCopy", "true");
              }
              return fd;
            };

            let res = await fetch("/api/media/convert", {
              method: "POST",
              body: buildServerFormData(allowStreamCopy),
              signal: controller.signal,
            });

            if (!res.ok && allowStreamCopy && !controller.signal.aborted) {
              setItems((prev) =>
                prev.map((it) =>
                  it.id === item.id
                    ? { ...it, statusText: "Stream copy incompatible — re-encoding..." }
                    : it
                )
              );
              res = await fetch("/api/media/convert", {
                method: "POST",
                body: buildServerFormData(false),
                signal: controller.signal,
              });
            }

            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              throw new Error(errJson.error || `HTTP ${res.status}`);
            }

            outExt = res.headers.get("X-Output-Extension") || targetFormat;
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
        const outFilename = replaceExtension(item.file.name, outExt);

        if (outputDirHandle) {
          await writeBlobToFolder(outputDirHandle, outFilename, outBlob);
        }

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
                ? `${eff.audioBitrate}${voiceDenoise ? " • Denoised" : ""}${sampleRate ? ` • ${sampleRate / 1000}kHz` : ""}`
                : `${resolutionHeight ? `${resolutionHeight}p` : "Source Res"}${aspectPreset !== "original" ? ` • ${aspectPreset}` : ""}${fps ? ` • ${fps}fps` : ""}`,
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
      aspectPreset,
      audioChannels,
      audioFadeInSec,
      audioFadeOutSec,
      createUrl,
      enableVisualCrop,
      engineMode,
      forceLocalOnly,
      fps,
      nativeAvailable,
      outputDirHandle,
      preset,
      resolutionHeight,
      resolveEffectiveParams,
      revokeUrl,
      runViaWasm,
      sampleRate,
      streamCopy,
      stripAudio,
      targetFormat,
      visualCrop,
      voiceDenoise,
      webcodecsCaps,
    ]
  );

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", {
        detail: { tool: "media-converter", dirty: items.length > 0 },
      })
    );
  }, [items.length]);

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
    activeItemIdsRef.current.delete(id);
    abortControllersRef.current.get(id)?.abort();
    abortControllersRef.current.delete(id);
    const staged = opfsHandlesRef.current.get(id);
    if (staged) {
      void staged.cleanup();
      opfsHandlesRef.current.delete(id);
    }
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        revokeUrl(target.inputUrl);
        revokeUrl(target.outputUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
    if (previewItem?.id === id) setPreviewItem(null);
    if (activeClipId === id) setActiveClipId(null);
  };

  const handleClearAll = () => {
    batchCancelledRef.current = true;
    activeItemIdsRef.current.clear();
    abortControllersRef.current.forEach((c) => c.abort());
    abortControllersRef.current.clear();
    opfsHandlesRef.current.forEach((h) => void h.cleanup());
    opfsHandlesRef.current.clear();
    revokeAll();
    setItems([]);
    setPreviewItem(null);
    setActiveClipId(null);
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
                type="button"
                onClick={() => setEngineMode("hybrid")}
                title="Uses local Native FFmpeg when available, falls back to GPU/WASM"
                className={`px-2 py-0.5 rounded transition-colors ${
                  engineMode === "hybrid"
                    ? "bg-cyan-400 text-black font-semibold"
                    : "text-white/50 hover:text-white"
                }`}
              >
                {nativeAvailable ? "Turbo" : "Auto"}
              </button>
              <button
                type="button"
                disabled={!webcodecsCaps?.supported}
                onClick={() => setEngineMode("gpu")}
                title={webcodecsCaps?.summary || "Hardware WebCodecs GPU acceleration"}
                className={`px-2 py-0.5 rounded transition-colors disabled:opacity-35 ${
                  engineMode === "gpu"
                    ? "bg-cyan-400 text-black font-semibold"
                    : "text-white/50 hover:text-white"
                }`}
              >
                GPU
              </button>
              <button
                type="button"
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

              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-xs text-white/80 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-cyan-400" />
                  Lossless Stream Copy (-c copy remux/trim)
                </span>
                <input
                  type="checkbox"
                  checked={streamCopy}
                  onChange={(e) => setStreamCopy(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded"
                />
              </label>

              {/* Social Aspect Reframer (#10) */}
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <label className="text-xs font-mono text-white/55 block">
                  SOCIAL ASPECT REFRAMER
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {(
                    [
                      { id: "original", label: "Src" },
                      { id: "16:9", label: "16:9" },
                      { id: "9:16", label: "9:16" },
                      { id: "1:1", label: "1:1" },
                      { id: "4:5", label: "4:5" },
                    ] as const
                  ).map((ap) => (
                    <button
                      key={ap.id}
                      type="button"
                      onClick={() => setAspectPreset(ap.id)}
                      className={`py-1.5 rounded-lg text-[11px] font-mono border transition-colors ${
                        aspectPreset === ap.id
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-300 font-semibold"
                          : "bg-black border-white/10 text-white/60 hover:text-white"
                      }`}
                    >
                      {ap.label}
                    </button>
                  ))}
                </div>
              </div>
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

              {/* Voice & Podcast Denoiser + Fades (#9) */}
              <div className="pt-2 border-t border-white/10 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs text-white/85 flex items-center gap-1.5">
                    <Mic
                      className={`w-3.5 h-3.5 ${
                        voiceDenoise ? "text-cyan-400" : "text-white/45"
                      }`}
                    />
                    Voice & Podcast Denoiser + Loudnorm
                  </span>
                  <input
                    type="checkbox"
                    checked={voiceDenoise}
                    onChange={(e) => setVoiceDenoise(e.target.checked)}
                    className="w-4 h-4 accent-cyan-400 rounded"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-mono text-white/50 block mb-1">
                      FADE IN (SEC)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={audioFadeInSec}
                      onChange={(e) =>
                        setAudioFadeInSec(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-mono text-white/50 block mb-1">
                      FADE OUT (SEC)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={audioFadeOutSec}
                      onChange={(e) =>
                        setAudioFadeOutSec(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-400"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Target File-Size Budget (#6) & OPFS Multi-GB Mode (#4) */}
          <div className="space-y-2.5 pt-3 border-t border-white/10">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-xs text-white/85 flex items-center gap-1.5">
                <Target
                  className={`w-3.5 h-3.5 ${
                    targetBudgetEnabled ? "text-cyan-400" : "text-white/45"
                  }`}
                />
                Fit Under Max Size (MB)
              </span>
              <input
                type="checkbox"
                checked={targetBudgetEnabled}
                onChange={(e) => setTargetBudgetEnabled(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>

            {targetBudgetEnabled && (
              <div className="bg-black border border-cyan-400/30 rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-white/65">Target MB</span>
                  <input
                    type="number"
                    min={1}
                    max={4000}
                    value={targetBudgetMb}
                    onChange={(e) =>
                      setTargetBudgetMb(Math.max(1, Number(e.target.value) || 25))
                    }
                    className="w-20 bg-[#060606] border border-white/20 rounded-lg px-2 py-1 text-xs font-mono text-cyan-300 text-right"
                  />
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { label: "8MB", mb: 8 },
                    { label: "25MB", mb: 25 },
                    { label: "50MB", mb: 50 },
                    { label: "100MB", mb: 100 },
                  ].map((p) => (
                    <button
                      key={p.mb}
                      type="button"
                      onClick={() => setTargetBudgetMb(p.mb)}
                      className={`py-1 rounded text-[11px] font-mono border ${
                        targetBudgetMb === p.mb
                          ? "bg-cyan-400/20 border-cyan-400 text-cyan-300"
                          : "bg-[#060606] border-white/10 text-white/55 hover:text-white"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {opfsSupported && (
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-xs text-white/75 flex items-center gap-1.5">
                  <HardDrive
                    className={`w-3.5 h-3.5 ${
                      opfsAlwaysStage ? "text-cyan-400" : "text-white/45"
                    }`}
                  />
                  <span>
                    OPFS Disk Streaming{" "}
                    <span className="text-[11px] text-white/45">
                      ({storageInfoText || "Auto >150MB"})
                    </span>
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={opfsAlwaysStage}
                  onChange={(e) => setOpfsAlwaysStage(e.target.checked)}
                  className="w-4 h-4 accent-cyan-400 rounded"
                />
              </label>
            )}
          </div>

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

          <p className="text-xs text-white/60 flex items-center gap-1.5">
            {engineMode === "gpu" ? (
              <Zap className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            ) : (
              <Cpu className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            )}
            {forceLocalOnly || isStaticOnlyMode()
              ? "Local Privacy Lock active: zero /api/* network calls (WASM / WebCodecs GPU only)."
              : engineMode === "gpu" && webcodecsCaps?.supported
                ? `${webcodecsCaps.summary} active for in-browser hardware encoding.`
                : engineMode === "hybrid" && nativeAvailable
                  ? "Hybrid active: stateless ≤4.0 MB (Vercel 4.5 MB limit) server FFmpeg, >4.0 MB uses local WASM/GPU."
                  : "Browser WASM active: @ffmpeg/ffmpeg worker (zero server upload)."}
          </p>
        </div>

        {/* Right Dropzone & Queue */}
        <div className="lg:col-span-8 space-y-4">
          <DropzoneCard
            onFilesAccepted={handleFilesAccepted}
            accept={ACCEPTED_MEDIA_TYPES}
            multiple
            compact={items.length > 0}
            maxSizeBytes={500 * 1024 * 1024}
            limitNote="Realistic WASM cap: 500 MB (WebCodecs GPU handles larger MP4/WebM streams; ≤ 4.0 MB Vercel limit)"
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

          {/* Folder Batch + Visual Trim & Crop Toggle Bar (#5, #10 + Remedy #4) */}
          <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const picked = await pickInputFolderFilesUniversal({
                      allowedExtensions: [
                        "mp4",
                        "mov",
                        "mkv",
                        "webm",
                        "mpeg",
                        "mpg",
                        "avi",
                        "mp3",
                        "wav",
                        "flac",
                        "aac",
                        "ogg",
                        "m4a",
                      ],
                    });
                    if (picked && picked.files.length > 0) {
                      handleFilesAccepted(picked.files);
                      setFolderStatusMsg(
                        `Loaded ${picked.files.length} files from "${picked.directoryName}"`
                      );
                    }
                  } catch {
                    // Ignore cancel
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-black text-white/80 hover:border-cyan-400/50 hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderInput className="w-3.5 h-3.5 text-cyan-400" />
                Input Folder
              </button>
              {folderSupported && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const dir = await pickOutputFolder();
                      setOutputDirHandle(dir);
                      setFolderStatusMsg(`Writing outputs to "${dir.name}"`);
                    } catch {
                      // Ignore cancel
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    outputDirHandle
                      ? "border-cyan-400 bg-cyan-400/15 text-cyan-300"
                      : "border-white/15 bg-black text-white/80 hover:border-cyan-400/50 hover:text-cyan-300"
                  }`}
                >
                  <FolderOutput className="w-3.5 h-3.5 text-cyan-400" />
                  {outputDirHandle ? `Out: ${outputDirHandle.name}` : "Output Folder"}
                </button>
              )}
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!activeClipId && items[0]) setActiveClipId(items[0].id);
                    setShowTrimmerPanel((v) => !v);
                  }}
                  className={`px-3 py-1.5 rounded-lg border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    showTrimmerPanel || trimEndSec > 0 || enableVisualCrop
                      ? "border-cyan-400 bg-cyan-400/15 text-cyan-300"
                      : "border-white/15 bg-black text-white/80 hover:border-cyan-400/50 hover:text-cyan-300"
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    {showTrimmerPanel ? "Hide Trim & Crop" : "Trim & Visual Crop"}
                    {trimEndSec > trimStartSec
                      ? ` (${trimStartSec.toFixed(1)}s–${trimEndSec.toFixed(1)}s)`
                      : ""}
                  </span>
                </button>
              )}
            </div>
            {folderStatusMsg && (
              <span className="text-white/60 font-mono">{folderStatusMsg}</span>
            )}
          </div>

          {/* Interactive Video Trimmer & Visual Cropper Panel (#10) */}
          {showTrimmerPanel && items.length > 0 && (() => {
            const clip = items.find((it) => it.id === activeClipId) ?? items[0];
            const isAud = isAudioFormat(clip.sourceFormat);
            return (
              <div className="bg-[#060606] border border-cyan-400/35 rounded-2xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Scissors className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-semibold text-white uppercase tracking-wider">
                      Visual Trimmer & Frame Cropper
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isAud && (
                      <button
                        type="button"
                        onClick={() => setEnableVisualCrop((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg text-xs border inline-flex items-center gap-1 ${
                          enableVisualCrop
                            ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                            : "bg-black border-white/15 text-white/75 hover:border-cyan-400/40"
                        }`}
                      >
                        <CropIcon className="w-3.5 h-3.5" />
                        {enableVisualCrop ? "Crop Active" : "Draw Crop Box"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setTrimStartSec(0);
                        setTrimEndSec(0);
                        setEnableVisualCrop(false);
                        setVisualCrop(undefined);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs bg-white/5 border border-white/15 text-white/70 hover:text-white"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {!isAud && (
                  <div className="flex justify-center bg-black border border-white/10 rounded-xl p-2 overflow-hidden">
                    {enableVisualCrop ? (
                      <ReactCrop
                        crop={visualCrop}
                        onChange={(_, pctCrop) => setVisualCrop(pctCrop)}
                        className="max-h-[340px]"
                      >
                        <video
                          ref={clipVideoRef}
                          src={clip.inputUrl}
                          controls
                          playsInline
                          className="max-h-[340px] max-w-full rounded-lg"
                        />
                      </ReactCrop>
                    ) : (
                      <video
                        ref={clipVideoRef}
                        src={clip.inputUrl}
                        controls
                        playsInline
                        className="max-h-[340px] max-w-full rounded-lg"
                      />
                    )}
                  </div>
                )}

                {isAud && (
                  <audio src={clip.inputUrl} controls className="w-full" />
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end text-xs">
                  <div>
                    <label className="text-[11px] font-mono text-white/50 block mb-1">
                      START (SEC)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={trimStartSec}
                      onChange={(e) =>
                        setTrimStartSec(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-mono text-white/50 block mb-1">
                      END (SEC, 0=END)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={trimEndSec}
                      onChange={(e) =>
                        setTrimEndSec(Math.max(0, Number(e.target.value) || 0))
                      }
                      className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 font-mono text-white"
                    />
                  </div>
                  {!isAud && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (clipVideoRef.current) {
                            setTrimStartSec(
                              Math.round(clipVideoRef.current.currentTime * 10) / 10
                            );
                          }
                        }}
                        className="py-1.5 px-2.5 rounded-lg border border-white/15 bg-black text-cyan-300 hover:border-cyan-400 text-xs font-mono"
                      >
                        Set In @ Playhead
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (clipVideoRef.current) {
                            setTrimEndSec(
                              Math.round(clipVideoRef.current.currentTime * 10) / 10
                            );
                          }
                        }}
                        className="py-1.5 px-2.5 rounded-lg border border-white/15 bg-black text-cyan-300 hover:border-cyan-400 text-xs font-mono"
                      >
                        Set Out @ Playhead
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })()}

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
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm animate-zf-backdrop flex items-center justify-center p-3 sm:p-4"
          onClick={closePreviewModal}
        >
          <div
            ref={previewDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Output Media Preview"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#060606] border border-white/15 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl animate-zf-scale-in focus:outline-none"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white truncate">
                  Output Media Preview
                </h3>
                <p className="text-xs font-mono text-cyan-300 truncate">
                  {previewItem.outputFilename} •{" "}
                  {formatBytes(previewItem.outputSize)}
                </p>
              </div>
              <button
                ref={previewCloseBtnRef}
                type="button"
                aria-label="Close playback preview"
                onClick={closePreviewModal}
                className="p-1.5 rounded-lg shrink-0 bg-white/5 border border-white/15 text-white/70 hover:text-white"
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
