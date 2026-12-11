import { NextResponse } from "next/server";
import {
  convertImageBuffer,
  type ResizeMode,
  type TargetImageFormat,
} from "@/lib/image/convertImageServer";
import { checkServerUploadBudget } from "@/lib/runtime/serverUploadGuard";

export const runtime = "nodejs";

const VALID_FORMATS = new Set<TargetImageFormat>([
  "jpeg",
  "jpg",
  "png",
  "webp",
  "avif",
  "bmp",
  "tiff",
  "ico",
]);

export async function POST(request: Request) {
  try {
    const precheck = checkServerUploadBudget(request);
    if (precheck) return precheck;

    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing image file in formData" },
        { status: 400 }
      );
    }
    const sizeCheck = checkServerUploadBudget(request, file.size);
    if (sizeCheck) return sizeCheck;

    const rawFormat = String(formData.get("targetFormat") || "webp").toLowerCase();
    if (!VALID_FORMATS.has(rawFormat as TargetImageFormat)) {
      return NextResponse.json(
        { error: `Unsupported output format: ${rawFormat}` },
        { status: 400 }
      );
    }

    const quality = Number(formData.get("quality") ?? 85);
    const resizeMode = String(formData.get("resizeMode") || "none") as ResizeMode;
    const widthRaw = formData.get("width");
    const heightRaw = formData.get("height");
    const scaleRaw = formData.get("scalePercent");
    const lockAspectRatio = formData.get("lockAspectRatio") !== "false";
    const stripExif = formData.get("stripExif") !== "false";

    const arrayBuffer = await file.arrayBuffer();
    const result = await convertImageBuffer(new Uint8Array(arrayBuffer), {
      targetFormat: rawFormat as TargetImageFormat,
      quality: Number.isFinite(quality) ? quality : 85,
      resizeMode,
      width: widthRaw ? Number(widthRaw) : undefined,
      height: heightRaw ? Number(heightRaw) : undefined,
      scalePercent: scaleRaw ? Number(scaleRaw) : undefined,
      lockAspectRatio,
      stripExif,
      sourceFilename: file.name,
    });

    const body = new Uint8Array(result.buffer);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Length": String(body.byteLength),
        "X-Image-Width": String(result.width),
        "X-Image-Height": String(result.height),
        "X-Output-Extension": result.extension,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Image conversion failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
