import { NextResponse } from "next/server";
import {
  AUDIO_FORMATS,
  VIDEO_FORMATS,
  type CodecPreset,
  type GifConvertConfig,
  type GifDitherMode,
  type MediaFormat,
  type VideoAspectPreset,
} from "@/lib/ffmpeg/commandBuilder";
import {
  checkNativeFfmpegAvailable,
  convertGifBufferServer,
  convertMediaBufferServer,
} from "@/lib/ffmpeg/serverFfmpeg";
import { checkServerUploadBudget } from "@/lib/runtime/serverUploadGuard";

export const runtime = "nodejs";

const ALL_MEDIA_FORMATS = new Set<string>([...AUDIO_FORMATS, ...VIDEO_FORMATS]);

export async function GET() {
  const nativeAvailable = await checkNativeFfmpegAvailable();
  return NextResponse.json({ nativeAvailable });
}

export async function POST(request: Request) {
  try {
    const precheck = checkServerUploadBudget(request);
    if (precheck) return precheck;

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing media file in formData" },
        { status: 400 }
      );
    }
    const sizeCheck = checkServerUploadBudget(request, file.size);
    if (sizeCheck) return sizeCheck;

    const kind = String(formData.get("kind") || "media");
    const inputBytes = new Uint8Array(await file.arrayBuffer());

    if (kind === "gif") {
      const mode = String(
        formData.get("mode") || "video-to-gif"
      ) as GifConvertConfig["mode"];
      const cropRaw = formData.get("crop");
      let crop: { x: number; y: number; width: number; height: number } | undefined;
      if (cropRaw) {
        try {
          crop = JSON.parse(String(cropRaw));
        } catch {
          return NextResponse.json({ error: "Invalid crop JSON parameter" }, { status: 400 });
        }
      }

      const result = await convertGifBufferServer(
        inputBytes,
        file.name,
        {
          mode,
          startTime: formData.get("startTime")
            ? Number(formData.get("startTime"))
            : undefined,
          endTime: formData.get("endTime")
            ? Number(formData.get("endTime"))
            : undefined,
          fps: formData.get("fps") ? Number(formData.get("fps")) : 15,
          width: formData.get("width") ? Number(formData.get("width")) : undefined,
          loopCount: formData.get("loopCount")
            ? Number(formData.get("loopCount"))
            : 0,
          useTwoPassPalette: formData.get("useTwoPassPalette") !== "false",
          maxColors: formData.get("maxColors")
            ? Number(formData.get("maxColors"))
            : 256,
          dither: (formData.get("dither") as GifDitherMode) || "bayer",
          crop,
        },
        request.signal
      );

      const body = new Uint8Array(result.buffer);
      return new NextResponse(body, {
        status: 200,
        headers: {
          "Content-Type": result.mimeType,
          "Content-Length": String(body.byteLength),
          "X-Output-Extension": result.extension,
          "Cache-Control": "no-store",
        },
      });
    }

    const targetFormat = String(formData.get("targetFormat") || "mp4").toLowerCase();
    if (!ALL_MEDIA_FORMATS.has(targetFormat)) {
      return NextResponse.json(
        { error: `Unsupported target format: ${targetFormat}` },
        { status: 400 }
      );
    }

    const mediaCropRaw = formData.get("crop");
    let mediaCrop: { x: number; y: number; width: number; height: number } | undefined;
    if (mediaCropRaw) {
      try {
        mediaCrop = JSON.parse(String(mediaCropRaw));
      } catch {
        return NextResponse.json({ error: "Invalid crop JSON parameter" }, { status: 400 });
      }
    }

    const result = await convertMediaBufferServer(
      inputBytes,
      file.name,
      {
        targetFormat: targetFormat as MediaFormat,
        audioBitrate: String(formData.get("audioBitrate") || "192k"),
        sampleRate: formData.get("sampleRate")
          ? Number(formData.get("sampleRate"))
          : 0,
        audioChannels: (Number(formData.get("audioChannels") || 0) as 0 | 1 | 2),
        videoBitrate: String(formData.get("videoBitrate") || "auto"),
        resolutionHeight: formData.get("resolutionHeight")
          ? Number(formData.get("resolutionHeight"))
          : 0,
        fps: formData.get("fps") ? Number(formData.get("fps")) : 0,
        preset: (formData.get("preset") as CodecPreset) || "veryfast",
        stripAudio: formData.get("stripAudio") === "true",
        startTime: formData.get("startTime")
          ? Number(formData.get("startTime"))
          : undefined,
        endTime: formData.get("endTime")
          ? Number(formData.get("endTime"))
          : undefined,
        clipDurationSec: formData.get("clipDurationSec")
          ? Number(formData.get("clipDurationSec"))
          : undefined,
        aspectPreset: formData.get("aspectPreset")
          ? (String(formData.get("aspectPreset")) as VideoAspectPreset)
          : undefined,
        crop: mediaCrop,
        voiceDenoise: formData.get("voiceDenoise") === "true",
        audioFadeInSec: formData.get("audioFadeInSec")
          ? Number(formData.get("audioFadeInSec"))
          : undefined,
        audioFadeOutSec: formData.get("audioFadeOutSec")
          ? Number(formData.get("audioFadeOutSec"))
          : undefined,
        streamCopy: formData.get("streamCopy") === "true",
      },
      request.signal
    );

    const body = new Uint8Array(result.buffer);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Length": String(body.byteLength),
        "X-Output-Extension": result.extension,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Media conversion failed";
    const status = message.includes("cancelled") ? 499 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
