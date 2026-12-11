/**
 * Browser-native WebCodecs / hardware-accelerated video transcoding utilities.
 * Uses hardware-backed VideoDecoder/VideoEncoder capability probing plus
 * canvas + MediaRecorder hardware pipeline when supported, returning clean
 * capabilities so callers can fall back to Native Server FFmpeg or FFmpeg WASM.
 */

export interface WebCodecsCapabilityReport {
  supported: boolean;
  hardwareEncoderLikely: boolean;
  supportedCodecs: string[];
  preferredOutputMime: string | null;
  summary: string;
}

export interface WebCodecsTranscodeOptions {
  targetFormat: "mp4" | "webm";
  width?: number;
  height?: number;
  videoBitrateBps?: number;
  stripAudio?: boolean;
  startTimeSec?: number;
  endTimeSec?: number;
  aspectPreset?: "original" | "16:9" | "9:16" | "1:1" | "4:5";
  cropNormalized?: { x: number; y: number; width: number; height: number } | null;
  onProgress?: (percent: number, stage: string) => void;
  signal?: AbortSignal;
}

export interface WebCodecsTranscodeResult {
  blob: Blob;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
  durationSec: number;
  engineLabel: string;
}

const CODEC_CANDIDATES = [
  { label: "H.264", config: "avc1.42E01E" },
  { label: "VP9", config: "vp09.00.10.08" },
  { label: "VP8", config: "vp8" },
  { label: "AV1", config: "av01.0.04M.08" },
];

/**
 * Probes WebCodecs hardware encoder support + MediaRecorder MIME support.
 */
export async function probeWebCodecsCapabilities(): Promise<WebCodecsCapabilityReport> {
  if (typeof window === "undefined") {
    return {
      supported: false,
      hardwareEncoderLikely: false,
      supportedCodecs: [],
      preferredOutputMime: null,
      summary: "WebCodecs unavailable during SSR",
    };
  }

  const hasWebCodecs =
    typeof VideoEncoder !== "undefined" && typeof VideoDecoder !== "undefined";
  const supportedCodecs: string[] = [];
  let hardwareEncoderLikely = false;

  if (hasWebCodecs && typeof VideoEncoder.isConfigSupported === "function") {
    for (const candidate of CODEC_CANDIDATES) {
      try {
        const hw = await VideoEncoder.isConfigSupported({
          codec: candidate.config,
          width: 1280,
          height: 720,
          bitrate: 2_500_000,
          framerate: 30,
          hardwareAcceleration: "prefer-hardware",
        });
        if (hw.supported) {
          supportedCodecs.push(candidate.label);
          hardwareEncoderLikely = true;
          continue;
        }
        const sw = await VideoEncoder.isConfigSupported({
          codec: candidate.config,
          width: 1280,
          height: 720,
          bitrate: 2_500_000,
          framerate: 30,
        });
        if (sw.supported) {
          supportedCodecs.push(candidate.label);
        }
      } catch {
        // Ignore unsupported codec config
      }
    }
  }

  const mimeCandidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  let preferredOutputMime: string | null = null;
  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    for (const mime of mimeCandidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        preferredOutputMime = mime;
        break;
      }
    }
  }

  const supported = hasWebCodecs && supportedCodecs.length > 0 && preferredOutputMime !== null;
  return {
    supported,
    hardwareEncoderLikely,
    supportedCodecs,
    preferredOutputMime,
    summary: supported
      ? `GPU WebCodecs ready (${supportedCodecs.join(", ")})`
      : "WebCodecs encoder unavailable in this browser",
  };
}

export function computeTargetDimensions(
  srcW: number,
  srcH: number,
  options: Pick<WebCodecsTranscodeOptions, "width" | "height" | "aspectPreset" | "cropNormalized">
): {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dw: number;
  dh: number;
} {
  let sx = 0;
  let sy = 0;
  let sw = Math.max(2, srcW);
  let sh = Math.max(2, srcH);

  if (options.cropNormalized) {
    sx = Math.max(0, Math.min(srcW - 2, Math.round((options.cropNormalized.x / 100) * srcW)));
    sy = Math.max(0, Math.min(srcH - 2, Math.round((options.cropNormalized.y / 100) * srcH)));
    sw = Math.max(
      2,
      Math.min(srcW - sx, Math.round((options.cropNormalized.width / 100) * srcW))
    );
    sh = Math.max(
      2,
      Math.min(srcH - sy, Math.round((options.cropNormalized.height / 100) * srcH))
    );
  }

  if (options.aspectPreset && options.aspectPreset !== "original") {
    const [rw, rh] = options.aspectPreset.split(":").map(Number);
    const targetRatio = rw / rh;
    const currentRatio = sw / sh;
    if (currentRatio > targetRatio) {
      const nextW = Math.round(sh * targetRatio);
      sx += Math.round((sw - nextW) / 2);
      sw = nextW;
    } else if (currentRatio < targetRatio) {
      const nextH = Math.round(sw / targetRatio);
      sy += Math.round((sh - nextH) / 2);
      sh = nextH;
    }
  }

  const hasW = Boolean(options.width && options.width > 0);
  const hasH = Boolean(options.height && options.height > 0);
  let dw: number;
  let dh: number;
  if (hasW && hasH) {
    dw = options.width!;
    dh = options.height!;
  } else if (hasW) {
    dw = options.width!;
    dh = Math.round((dw * sh) / sw);
  } else if (hasH) {
    dh = options.height!;
    dw = Math.round((dh * sw) / sh);
  } else {
    dw = sw;
    dh = sh;
  }

  // Make dimensions even for hardware H.264/VP9 encoders
  dw = Math.max(2, dw - (dw % 2));
  dh = Math.max(2, dh - (dh % 2));

  return { sx, sy, sw, sh, dw, dh };
}

/**
 * Hardware-accelerated browser transcode using HTMLVideoElement decode -> Canvas
 * crop/scale -> captureStream -> MediaRecorder (backed by Chromium hardware encoder
 * when WebCodecs GPU is available).
 */
export async function transcodeVideoWithWebCodecs(
  file: File,
  options: WebCodecsTranscodeOptions
): Promise<WebCodecsTranscodeResult> {
  const caps = await probeWebCodecsCapabilities();
  if (!caps.supported) {
    throw new Error("WebCodecs hardware video pipeline is not supported on this device.");
  }

  const desiredMime =
    options.targetFormat === "mp4" && MediaRecorder.isTypeSupported("video/mp4")
      ? "video/mp4"
      : MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : MediaRecorder.isTypeSupported("video/webm")
          ? "video/webm"
          : caps.preferredOutputMime;

  if (!desiredMime) {
    throw new Error("No hardware-accelerated MediaRecorder output container supported.");
  }

  const outExt = desiredMime.startsWith("video/mp4") ? "mp4" : "webm";
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = url;
  video.muted = Boolean(options.stripAudio);
  video.playsInline = true;
  video.crossOrigin = "anonymous";

  let audioCtx: AudioContext | null = null;
  let watchdogId: number | null = null;
  let captureCanvas: HTMLCanvasElement | null = null;
  let trackedStreams: MediaStreamTrack[] = [];

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Could not decode video with browser WebCodecs decoder."));
    });

    const totalDuration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const startSec = Math.max(0, options.startTimeSec ?? 0);
    const endSec =
      options.endTimeSec && options.endTimeSec > startSec
        ? Math.min(totalDuration, options.endTimeSec)
        : totalDuration;
    const clipDuration = Math.max(0.2, endSec - startSec);

    if (startSec > 0) {
      video.currentTime = startSec;
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });
    }

    const { sx, sy, sw, sh, dw, dh } = computeTargetDimensions(
      video.videoWidth || 1280,
      video.videoHeight || 720,
      options
    );

    const canvas = document.createElement("canvas");
    canvas.width = dw;
    canvas.height = dh;
    captureCanvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable for WebCodecs frame pipeline.");

    const canvasStream = canvas.captureStream(30);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    trackedStreams = combinedTracks;

    // Preserve audio without speaker playback by routing via Web Audio API destination
    // (setting video.muted = true directly silences HTMLMediaElement.captureStream()).
    if (!options.stripAudio) {
      let attachedAudio = false;
      if (typeof AudioContext !== "undefined") {
        try {
          audioCtx = new AudioContext();
          if (audioCtx.state === "suspended") {
            await audioCtx.resume().catch(() => undefined);
          }
          const mediaNode = audioCtx.createMediaElementSource(video);
          const streamDest = audioCtx.createMediaStreamDestination();
          mediaNode.connect(streamDest);
          const ctxTracks = streamDest.stream.getAudioTracks();
          if (ctxTracks.length > 0) {
            combinedTracks.push(...ctxTracks);
            attachedAudio = true;
          }
        } catch {
          await audioCtx?.close().catch(() => undefined);
          audioCtx = null;
        }
      }

      if (!attachedAudio) {
        const videoWithCapture = video as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        };
        const mediaStream =
          videoWithCapture.captureStream?.() ?? videoWithCapture.mozCaptureStream?.();
        const capAudio = mediaStream?.getAudioTracks() ?? [];
        if (capAudio.length > 0) {
          combinedTracks.push(...capAudio);
        } else {
          video.muted = true;
        }
      }
    }

    const outputStream = new MediaStream(combinedTracks);
    const recorder = new MediaRecorder(outputStream, {
      mimeType: desiredMime,
      videoBitsPerSecond: options.videoBitrateBps ?? 3_200_000,
    });

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: desiredMime }));
      recorder.onerror = () => reject(new Error("WebCodecs hardware recorder failed."));
    });

    let rafId = 0;
    let aborted = false;
    let finished = false;
    const stopRecording = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      if (watchdogId !== null) {
        window.clearInterval(watchdogId);
        watchdogId = null;
      }
      video.pause();
      if (recorder.state !== "inactive") recorder.stop();
    };
    const onAbort = () => {
      aborted = true;
      stopRecording();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });
    video.onended = () => stopRecording();

    recorder.start(250);
    await video.play();

    const drawLoop = () => {
      if (aborted || finished) return;
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, dw, dh);
      const elapsed = Math.max(0, video.currentTime - startSec);
      const pct = Math.min(98, Math.round((elapsed / clipDuration) * 100));
      options.onProgress?.(pct, "WebCodecs GPU encoding...");

      if (video.ended || video.currentTime >= endSec) {
        stopRecording();
        return;
      }
      rafId = requestAnimationFrame(drawLoop);
    };

    watchdogId = window.setInterval(() => {
      if (aborted || video.ended || video.currentTime >= endSec) {
        stopRecording();
      }
    }, 250);

    rafId = requestAnimationFrame(drawLoop);
    const blob = await donePromise;
    stopRecording();
    options.signal?.removeEventListener("abort", onAbort);

    if (aborted) {
      throw new DOMException("WebCodecs transcode cancelled", "AbortError");
    }

    options.onProgress?.(100, "WebCodecs GPU complete");
    return {
      blob,
      mimeType: desiredMime,
      extension: outExt,
      width: dw,
      height: dh,
      durationSec: clipDuration,
      engineLabel: caps.hardwareEncoderLikely
        ? "WebCodecs GPU (Hardware)"
        : "WebCodecs Browser Engine",
    };
  } finally {
    if (watchdogId !== null) window.clearInterval(watchdogId);
    for (const track of trackedStreams) {
      try {
        track.stop();
      } catch {
        // Ignore stopped track
      }
    }
    if (captureCanvas) {
      captureCanvas.width = 0;
      captureCanvas.height = 0;
    }
    video.onended = null;
    video.pause();
    video.removeAttribute("src");
    video.load();
    await audioCtx?.close().catch(() => undefined);
    URL.revokeObjectURL(url);
  }
}
