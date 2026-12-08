export type AudioFormat = "mp3" | "wav" | "flac" | "aac" | "ogg" | "m4a";
export type VideoFormat = "mp4" | "mpeg" | "mov" | "mkv" | "avi" | "webm";
export type MediaFormat = AudioFormat | VideoFormat;

export type CodecPreset = "ultrafast" | "veryfast" | "medium" | "slow";
export type GifDitherMode = "bayer" | "floyd_steinberg" | "sierra2_4a" | "none";
export type VideoAspectPreset = "original" | "16:9" | "9:16" | "1:1" | "4:5";

export const AUDIO_FORMATS: AudioFormat[] = [
  "mp3",
  "wav",
  "flac",
  "aac",
  "ogg",
  "m4a",
];

export const VIDEO_FORMATS: VideoFormat[] = [
  "mp4",
  "mpeg",
  "mov",
  "mkv",
  "avi",
  "webm",
];

export const MEDIA_MIME_MAP: Record<MediaFormat | "gif", string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  aac: "audio/aac",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  mpeg: "video/mpeg",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  webm: "video/webm",
  gif: "image/gif",
};

export function isAudioFormat(fmt: string): fmt is AudioFormat {
  return AUDIO_FORMATS.includes(fmt.toLowerCase() as AudioFormat);
}

export function isVideoFormat(fmt: string): fmt is VideoFormat {
  return VIDEO_FORMATS.includes(fmt.toLowerCase() as VideoFormat);
}

/**
 * Maps target audio bitrate strings (e.g. "128k") to libvorbis VBR quality (-q:a 1..9)
 * so libvorbis never rejects low sample-rate / mono combinations.
 */
function vorbisQualityFromBitrate(bitrate: string): string {
  const num = parseInt(bitrate, 10) || 192;
  if (num <= 96) return "2";
  if (num <= 128) return "4";
  if (num <= 192) return "6";
  if (num <= 256) return "8";
  return "9";
}

export interface MediaConvertConfig {
  targetFormat: MediaFormat;
  audioBitrate?: string; // e.g. "192k"
  sampleRate?: number; // e.g. 44100, 48000, 0 = original
  audioChannels?: 0 | 1 | 2; // 0 = original
  videoBitrate?: string; // e.g. "auto", "2500k", "5000k"
  resolutionHeight?: number; // e.g. 1080, 720, 480, 0 = original
  fps?: number; // e.g. 30, 60, 0 = original
  preset?: CodecPreset;
  stripAudio?: boolean;
  inputIsAudioOnly?: boolean;
  startTime?: number;
  endTime?: number;
  clipDurationSec?: number;
  aspectPreset?: VideoAspectPreset;
  crop?: CropRect;
  voiceDenoise?: boolean;
  audioFadeInSec?: number;
  audioFadeOutSec?: number;
  streamCopy?: boolean;
}

const STREAM_COPY_VIDEO_CONTAINERS = new Set(["mp4", "mov", "mkv"]);

/**
 * Returns true if the requested conversion can bypass full decoding/encoding via `-c copy` (Remedy #7).
 */
export function canUseLosslessStreamCopy(
  sourceExt: string,
  cfg: MediaConvertConfig
): boolean {
  const src = sourceExt.toLowerCase().replace(/^\./, "");
  const dst = cfg.targetFormat.toLowerCase();
  if (!src) return false;
  if (cfg.inputIsAudioOnly && !isAudioFormat(dst)) return false;
  if (cfg.crop || (cfg.aspectPreset && cfg.aspectPreset !== "original")) return false;
  if ((cfg.resolutionHeight ?? 0) > 0 || (cfg.fps ?? 0) > 0) return false;
  if (cfg.videoBitrate && cfg.videoBitrate !== "auto") return false;
  if (cfg.voiceDenoise || (cfg.audioFadeInSec ?? 0) > 0 || (cfg.audioFadeOutSec ?? 0) > 0) {
    return false;
  }
  if ((cfg.sampleRate ?? 0) > 0 || (cfg.audioChannels ?? 0) > 0) return false;
  if (src === dst) return true;
  return STREAM_COPY_VIDEO_CONTAINERS.has(src) && STREAM_COPY_VIDEO_CONTAINERS.has(dst);
}

/**
 * Computes video/audio bitrates to fit a clip cleanly under a target byte budget (#6).
 */
export function computeBitrateForTargetBytes(params: {
  targetBytes: number;
  durationSec: number;
  audioBitrateKbps?: number;
  hasAudio?: boolean;
}): {
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  videoBitrateArg: string;
  audioBitrateArg: string;
} {
  const safeDuration = Math.max(0.5, params.durationSec);
  const totalBits = params.targetBytes * 8 * 0.96;
  const totalKbps = Math.max(64, Math.floor(totalBits / safeDuration / 1000));
  const requestedAudio =
    params.hasAudio === false ? 0 : Math.max(48, params.audioBitrateKbps ?? 128);
  const clampedAudio =
    params.hasAudio === false
      ? 0
      : Math.min(requestedAudio, Math.max(48, Math.floor(totalKbps * 0.35)));
  const videoBitrateKbps = Math.max(120, totalKbps - clampedAudio);
  return {
    videoBitrateKbps,
    audioBitrateKbps: clampedAudio,
    videoBitrateArg: `${videoBitrateKbps}k`,
    audioBitrateArg: `${Math.max(48, clampedAudio)}k`,
  };
}

function buildAudioFilterChain(cfg: MediaConvertConfig): string[] {
  const afParts: string[] = [];
  if (cfg.voiceDenoise) {
    afParts.push("highpass=f=80", "afftdn=nf=-25", "loudnorm=I=-16:TP=-1.5:LRA=11");
  }
  if (cfg.audioFadeInSec && cfg.audioFadeInSec > 0) {
    afParts.push(`afade=t=in:st=0:d=${cfg.audioFadeInSec.toFixed(2)}`);
  }
  if (cfg.audioFadeOutSec && cfg.audioFadeOutSec > 0) {
    const start = cfg.startTime && cfg.startTime > 0 ? cfg.startTime : 0;
    const end = cfg.endTime && cfg.endTime > start ? cfg.endTime : 0;
    const estDuration =
      cfg.clipDurationSec && cfg.clipDurationSec > 0
        ? cfg.clipDurationSec
        : end > start
          ? end - start
          : 0;
    if (estDuration > cfg.audioFadeOutSec + 0.1) {
      const st = Math.max(0, estDuration - cfg.audioFadeOutSec);
      afParts.push(`afade=t=out:st=${st.toFixed(2)}:d=${cfg.audioFadeOutSec.toFixed(2)}`);
    }
  }
  return afParts;
}

function buildAspectCropFilter(preset?: VideoAspectPreset): string | null {
  if (!preset || preset === "original") return null;
  const ratioMap: Record<Exclude<VideoAspectPreset, "original">, string> = {
    "16:9": "16/9",
    "9:16": "9/16",
    "1:1": "1",
    "4:5": "4/5",
  };
  const r = ratioMap[preset];
  return `crop=if(gt(iw/ih\\,${r})\\,trunc(ih*${r}/2)*2\\,trunc(iw/2)*2):if(gt(iw/ih\\,${r})\\,trunc(ih/2)*2\\,trunc(iw/(${r})/2)*2)`;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GifConvertConfig {
  mode: "video-to-gif" | "gif-optimize" | "gif-to-mp4" | "gif-to-webm";
  startTime?: number;
  endTime?: number;
  fps?: number;
  width?: number; // 0 = keep original width
  loopCount?: number; // 0 = infinite, -1 = no loop, N = repeat N
  useTwoPassPalette?: boolean;
  maxColors?: number; // 32 - 256
  dither?: GifDitherMode;
  crop?: CropRect;
}

/**
 * Builds deterministic, tested FFmpeg CLI arguments for any Audio/Video conversion.
 */
export function buildMediaFfmpegArgs(
  inputPath: string,
  outputPath: string,
  cfg: MediaConvertConfig
): string[] {
  const fmt = cfg.targetFormat.toLowerCase() as MediaFormat;
  const audioBitrate = cfg.audioBitrate || "192k";
  const preset = cfg.preset || "veryfast";
  const trimStart = cfg.startTime && cfg.startTime > 0 ? cfg.startTime : 0;
  const trimEnd = cfg.endTime && cfg.endTime > trimStart ? cfg.endTime : 0;
  const afParts = buildAudioFilterChain(cfg);

  // Instant lossless `-c copy` fast-path (Remedy #7)
  if (
    cfg.streamCopy &&
    !cfg.inputIsAudioOnly &&
    !cfg.crop &&
    (!cfg.aspectPreset || cfg.aspectPreset === "original") &&
    !(cfg.resolutionHeight && cfg.resolutionHeight > 0) &&
    !(cfg.fps && cfg.fps > 0) &&
    afParts.length === 0
  ) {
    const args: string[] = ["-y"];
    if (trimStart > 0) args.push("-ss", trimStart.toFixed(2));
    if (trimEnd > trimStart) args.push("-t", (trimEnd - trimStart).toFixed(2));
    args.push("-i", inputPath);
    if (isAudioFormat(fmt)) {
      args.push("-vn", "-c:a", "copy");
    } else if (cfg.stripAudio) {
      args.push("-c:v", "copy", "-an");
    } else {
      args.push("-c", "copy");
    }
    if (fmt === "mp4" || fmt === "mov") {
      args.push("-movflags", "+faststart");
    }
    args.push(outputPath);
    return args;
  }

  // Case 1: Target is an Audio Format (including video -> audio extraction)
  if (isAudioFormat(fmt)) {
    const args: string[] = ["-y"];
    if (trimStart > 0) {
      args.push("-ss", trimStart.toFixed(2));
    }
    if (trimEnd > trimStart) {
      args.push("-t", (trimEnd - trimStart).toFixed(2));
    }
    args.push("-i", inputPath, "-vn");

    if (afParts.length > 0) {
      args.push("-af", afParts.join(","));
    }

    if (cfg.sampleRate && cfg.sampleRate > 0) {
      args.push("-ar", String(cfg.sampleRate));
    }
    if (cfg.audioChannels === 1 || cfg.audioChannels === 2) {
      args.push("-ac", String(cfg.audioChannels));
    }

    switch (fmt) {
      case "mp3":
        args.push("-c:a", "libmp3lame", "-b:a", audioBitrate);
        break;
      case "wav":
        args.push("-c:a", "pcm_s16le");
        break;
      case "flac":
        args.push("-c:a", "flac");
        break;
      case "aac":
        args.push("-c:a", "aac", "-b:a", audioBitrate, "-f", "adts");
        break;
      case "ogg":
        args.push("-c:a", "libvorbis", "-q:a", vorbisQualityFromBitrate(audioBitrate));
        break;
      case "m4a":
        args.push(
          "-c:a",
          "aac",
          "-b:a",
          audioBitrate,
          "-movflags",
          "+faststart",
          "-f",
          "ipod"
        );
        break;
    }

    args.push(outputPath);
    return args;
  }

  // Case 2: Target is a Video Format
  const args: string[] = ["-y"];

  // If source has no video stream (e.g. MP3 -> MP4), synthesize a sleek dark studio canvas stream
  if (cfg.inputIsAudioOnly) {
    const h = cfg.resolutionHeight && cfg.resolutionHeight > 0 ? cfg.resolutionHeight : 360;
    const w = Math.round(((h * 16) / 9) / 2) * 2;
    const synthFps = cfg.fps && cfg.fps > 0 ? cfg.fps : 30;
    args.push(
      "-f",
      "lavfi",
      "-i",
      `color=c=0x0a0a0a:s=${w}x${h}:r=${synthFps}`
    );
    if (trimStart > 0) {
      args.push("-ss", trimStart.toFixed(2));
    }
    if (trimEnd > trimStart) {
      args.push("-t", (trimEnd - trimStart).toFixed(2));
    }
    args.push("-i", inputPath, "-shortest");
  } else {
    if (trimStart > 0) {
      args.push("-ss", trimStart.toFixed(2));
    }
    if (trimEnd > trimStart) {
      args.push("-t", (trimEnd - trimStart).toFixed(2));
    }
    args.push("-i", inputPath);
  }

  // Build Video Filter chain (-vf)
  const vfParts: string[] = [];
  if (!cfg.inputIsAudioOnly) {
    if (
      cfg.crop &&
      cfg.crop.width > 2 &&
      cfg.crop.height > 2 &&
      cfg.crop.x >= 0 &&
      cfg.crop.y >= 0
    ) {
      const cw = Math.max(2, Math.round(cfg.crop.width / 2) * 2);
      const ch = Math.max(2, Math.round(cfg.crop.height / 2) * 2);
      const cx = Math.max(0, Math.round(cfg.crop.x));
      const cy = Math.max(0, Math.round(cfg.crop.y));
      vfParts.push(`crop=${cw}:${ch}:${cx}:${cy}`);
    } else {
      const aspectFilter = buildAspectCropFilter(cfg.aspectPreset);
      if (aspectFilter) {
        vfParts.push(aspectFilter);
      }
    }
    if (cfg.fps && cfg.fps > 0) {
      vfParts.push(`fps=${cfg.fps}`);
    }
    if (cfg.resolutionHeight && cfg.resolutionHeight > 0) {
      const evenH = Math.max(2, Math.round(cfg.resolutionHeight / 2) * 2);
      vfParts.push(`scale=-2:${evenH}:flags=lanczos`);
    } else {
      // Ensure even width & height for yuv420p compatibility
      vfParts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    }
  }

  if (vfParts.length > 0) {
    args.push("-vf", vfParts.join(","));
  }
  if (!cfg.stripAudio && afParts.length > 0) {
    args.push("-af", afParts.join(","));
  }

  const customVBitrate =
    cfg.videoBitrate && cfg.videoBitrate !== "auto" ? cfg.videoBitrate : null;

  switch (fmt) {
    case "mp4":
    case "mov":
    case "mkv": {
      args.push("-c:v", "libx264", "-preset", preset, "-pix_fmt", "yuv420p");
      if (customVBitrate) {
        args.push("-b:v", customVBitrate);
      } else {
        args.push("-crf", "23");
      }
      if (fmt === "mp4" || fmt === "mov") {
        args.push("-movflags", "+faststart");
      }
      if (cfg.stripAudio) {
        args.push("-an");
      } else {
        args.push("-c:a", "aac", "-b:a", audioBitrate);
      }
      break;
    }
    case "webm": {
      args.push(
        "-c:v",
        "libvpx",
        "-b:v",
        customVBitrate || "2M",
        "-crf",
        "28",
        "-auto-alt-ref",
        "0"
      );
      if (cfg.stripAudio) {
        args.push("-an");
      } else {
        args.push("-c:a", "libvorbis", "-q:a", vorbisQualityFromBitrate(audioBitrate));
      }
      break;
    }
    case "avi": {
      args.push("-c:v", "mpeg4");
      if (customVBitrate) {
        args.push("-b:v", customVBitrate);
      } else {
        args.push("-q:v", "4");
      }
      if (cfg.stripAudio) {
        args.push("-an");
      } else {
        args.push("-c:a", "libmp3lame", "-b:a", audioBitrate);
      }
      break;
    }
    case "mpeg": {
      // MPEG-2 Program Stream requires standard MPEG frame rates (24, 25, 30, 50, 60)
      const validMpegRates = [24, 25, 30, 50, 60];
      const mpegFps =
        cfg.fps && validMpegRates.includes(cfg.fps) ? cfg.fps : 30;
      args.push("-r", String(mpegFps), "-c:v", "mpeg2video", "-pix_fmt", "yuv420p");
      if (customVBitrate) {
        args.push("-b:v", customVBitrate);
      } else {
        args.push("-q:v", "4");
      }
      if (cfg.stripAudio) {
        args.push("-an");
      } else {
        args.push("-c:a", "mp2", "-b:a", "192k", "-ar", "48000", "-ac", "2");
      }
      args.push("-f", "mpeg");
      break;
    }
  }

  if (!cfg.stripAudio && fmt !== "mpeg") {
    if (cfg.sampleRate && cfg.sampleRate > 0) {
      args.push("-ar", String(cfg.sampleRate));
    }
    if (cfg.audioChannels === 1 || cfg.audioChannels === 2) {
      args.push("-ac", String(cfg.audioChannels));
    }
  }

  args.push(outputPath);
  return args;
}

/**
 * Builds FFmpeg CLI arguments for GIF Studio modes:
 * - Video -> GIF (trim + crop + 2-pass palettegen/paletteuse)
 * - GIF Optimizer / Resizer
 * - GIF -> MP4 / WEBM
 */
export function buildGifFfmpegArgs(
  inputPath: string,
  outputPath: string,
  cfg: GifConvertConfig
): string[] {
  const args: string[] = ["-y"];

  const start = cfg.startTime && cfg.startTime > 0 ? cfg.startTime : 0;
  const end = cfg.endTime && cfg.endTime > start ? cfg.endTime : 0;

  if (start > 0) {
    args.push("-ss", start.toFixed(2));
  }
  if (end > start) {
    args.push("-to", end.toFixed(2));
  }

  args.push("-i", inputPath);

  const transformParts: string[] = [];

  if (
    cfg.crop &&
    cfg.crop.width > 2 &&
    cfg.crop.height > 2 &&
    cfg.crop.x >= 0 &&
    cfg.crop.y >= 0
  ) {
    const cw = Math.round(cfg.crop.width);
    const ch = Math.round(cfg.crop.height);
    const cx = Math.round(cfg.crop.x);
    const cy = Math.round(cfg.crop.y);
    transformParts.push(`crop=${cw}:${ch}:${cx}:${cy}`);
  }

  const fps = Math.max(1, Math.min(50, Math.round(cfg.fps ?? 15)));
  transformParts.push(`fps=${fps}`);

  if (cfg.width && cfg.width > 0) {
    const targetW = Math.max(16, Math.round(cfg.width));
    transformParts.push(`scale=${targetW}:-1:flags=lanczos`);
  }

  // GIF -> Video modes
  if (cfg.mode === "gif-to-mp4") {
    transformParts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    args.push(
      "-vf",
      transformParts.join(","),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "20",
      "-movflags",
      "+faststart",
      "-an",
      outputPath
    );
    return args;
  }

  if (cfg.mode === "gif-to-webm") {
    transformParts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    args.push(
      "-vf",
      transformParts.join(","),
      "-c:v",
      "libvpx",
      "-crf",
      "24",
      "-b:v",
      "1.5M",
      "-auto-alt-ref",
      "0",
      "-an",
      outputPath
    );
    return args;
  }

  // GIF output modes (video-to-gif & gif-optimize)
  const useTwoPass = cfg.useTwoPassPalette !== false;
  const maxColors = Math.max(8, Math.min(256, Math.round(cfg.maxColors ?? 256)));
  const dither = cfg.dither ?? "bayer";
  const loopCount = cfg.loopCount ?? 0;
  const baseChain = transformParts.join(",");

  if (useTwoPass) {
    const ditherOpt =
      dither === "bayer"
        ? "dither=bayer:bayer_scale=5:diff_mode=rectangle"
        : dither === "none"
          ? "dither=none"
          : `dither=${dither}:diff_mode=rectangle`;
    const filterComplex = `[0:v]${baseChain},split[s0][s1];[s0]palettegen=max_colors=${maxColors}:stats_mode=diff[p];[s1][p]paletteuse=${ditherOpt}`;
    args.push("-lavfi", filterComplex);
  } else {
    args.push("-vf", baseChain);
  }

  args.push("-loop", String(loopCount), "-f", "gif", outputPath);
  return args;
}
