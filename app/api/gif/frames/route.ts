import { NextResponse } from "next/server";
import type { GifDitherMode } from "@/lib/ffmpeg/commandBuilder";
import { assembleFramesToGifServer } from "@/lib/ffmpeg/serverFfmpeg";
import { checkServerUploadBudget } from "@/lib/runtime/serverUploadGuard";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const precheck = checkServerUploadBudget(request);
    if (precheck) return precheck;

    const formData = await request.formData();
    const files = formData.getAll("frames").filter((f): f is File => f instanceof File);
    if (files.length === 0) {
      return NextResponse.json(
        { error: "At least one frame image is required" },
        { status: 400 }
      );
    }
    const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
    const sizeCheck = checkServerUploadBudget(request, totalBytes);
    if (sizeCheck) return sizeCheck;

    const delaysRaw = formData.get("delays");
    let delays: number[] = [];
    if (delaysRaw) {
      try {
        const parsed = JSON.parse(String(delaysRaw));
        if (Array.isArray(parsed)) delays = parsed;
      } catch {
        return NextResponse.json(
          { error: "Invalid delays JSON parameter" },
          { status: 400 }
        );
      }
    }

    const sequence = await Promise.all(
      files.map(async (file, idx) => ({
        bytes: new Uint8Array(await file.arrayBuffer()),
        delayMs: Number(delays[idx]) || 120,
      }))
    );

    const result = await assembleFramesToGifServer(
      sequence,
      {
        width: formData.get("width") ? Number(formData.get("width")) : undefined,
        loopCount: formData.get("loopCount")
          ? Number(formData.get("loopCount"))
          : 0,
        useTwoPassPalette: formData.get("useTwoPassPalette") !== "false",
        maxColors: formData.get("maxColors")
          ? Number(formData.get("maxColors"))
          : 256,
        dither: (formData.get("dither") as GifDitherMode) || "bayer",
      },
      request.signal
    );

    const body = new Uint8Array(result.buffer);
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "image/gif",
        "Content-Length": String(body.byteLength),
        "X-Output-Extension": "gif",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Frame sequence assembly failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
