import sharp, { type PngOptions, type Sharp } from "sharp";
import {
  decodeBmpToRgba,
  decodeIcoLargestFrame,
  encodePngFramesToIco,
  encodeRgbaToBmp,
  isBmpBuffer,
  isHeicBuffer,
  isIcoBuffer,
} from "./bmpIcoCodec";

export type TargetImageFormat =
  | "jpeg"
  | "jpg"
  | "png"
  | "webp"
  | "avif"
  | "bmp"
  | "tiff"
  | "ico";

export type ResizeMode = "none" | "pixels" | "percent";

export interface ImageConvertOptions {
  targetFormat: TargetImageFormat;
  quality?: number; // 1 - 100
  resizeMode?: ResizeMode;
  width?: number;
  height?: number;
  scalePercent?: number; // 5 - 400
  lockAspectRatio?: boolean;
  stripExif?: boolean;
  sourceFilename?: string;
}

export interface ImageConvertResult {
  buffer: Uint8Array;
  mimeType: string;
  extension: string;
  width: number;
  height: number;
}

export const IMAGE_MIME_MAP: Record<TargetImageFormat, string> = {
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  tiff: "image/tiff",
  ico: "image/x-icon",
};

async function createSharpInput(
  inputBytes: Uint8Array,
  sourceFilename = ""
): Promise<Sharp> {
  // 1. BMP input
  if (isBmpBuffer(inputBytes)) {
    const decoded = decodeBmpToRgba(inputBytes);
    return sharp(Buffer.from(decoded.data), {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    });
  }

  // 2. ICO input
  if (isIcoBuffer(inputBytes)) {
    const decoded = decodeIcoLargestFrame(inputBytes);
    if (decoded.kind === "png") {
      return sharp(Buffer.from(decoded.pngData));
    }
    return sharp(Buffer.from(decoded.image.data), {
      raw: {
        width: decoded.image.width,
        height: decoded.image.height,
        channels: 4,
      },
    });
  }

  // 3. HEIC / HEIF input
  if (isHeicBuffer(inputBytes, sourceFilename)) {
    try {
      const probe = sharp(Buffer.from(inputBytes));
      await probe.metadata();
      return sharp(Buffer.from(inputBytes));
    } catch {
      const heicConvert = (await import("heic-convert")).default;
      const converted = await heicConvert({
        buffer: Buffer.from(inputBytes),
        format: "PNG",
      });
      const pngBytes =
        converted instanceof ArrayBuffer
          ? new Uint8Array(converted)
          : new Uint8Array(converted.buffer, converted.byteOffset, converted.byteLength);
      return sharp(Buffer.from(pngBytes));
    }
  }

  // 4. Standard formats (JPEG, PNG, WEBP, AVIF, TIFF, GIF, SVG)
  return sharp(Buffer.from(inputBytes), { animated: false });
}

export async function convertImageBuffer(
  inputBytes: Uint8Array,
  options: ImageConvertOptions
): Promise<ImageConvertResult> {
  const parsedQuality = Number.isFinite(options.quality) ? Number(options.quality) : 85;
  const quality = Math.max(1, Math.min(100, Math.round(parsedQuality)));
  const resizeMode = options.resizeMode ?? "none";
  const lockAspect = options.lockAspectRatio ?? true;
  const stripExif = options.stripExif ?? true;
  const fmt = options.targetFormat.toLowerCase() as TargetImageFormat;

  let pipeline = await createSharpInput(inputBytes, options.sourceFilename);

  // Auto-orient pixels according to EXIF orientation before resizing/stripping
  pipeline = pipeline.rotate();

  const meta = await pipeline.metadata();
  const rawW = meta.width || 1;
  const rawH = meta.height || 1;
  const orientation = meta.orientation ?? 1;
  // Sharp metadata() reports pre-rotation dimensions; orientations 5..8 swap width and height
  const origW = orientation >= 5 && orientation <= 8 ? rawH : rawW;
  const origH = orientation >= 5 && orientation <= 8 ? rawW : rawH;

  // Apply Resize
  if (resizeMode === "percent") {
    const pct = Math.max(1, Math.min(500, options.scalePercent ?? 100));
    if (pct !== 100) {
      const targetW = Math.max(1, Math.round((origW * pct) / 100));
      const targetH = Math.max(1, Math.round((origH * pct) / 100));
      pipeline = pipeline.resize(targetW, targetH, { fit: "fill" });
    }
  } else if (resizeMode === "pixels") {
    const reqW = options.width && options.width > 0 ? Math.round(options.width) : undefined;
    const reqH = options.height && options.height > 0 ? Math.round(options.height) : undefined;
    if (reqW || reqH) {
      pipeline = pipeline.resize({
        width: reqW,
        height: reqH,
        fit: lockAspect ? "inside" : "fill",
        withoutEnlargement: false,
      });
    }
  }

  // Preserve metadata only when stripExif === false
  if (!stripExif) {
    pipeline = pipeline.keepMetadata();
  }

  // Encode into target format
  if (fmt === "jpeg" || fmt === "jpg") {
    const { data, info } = await pipeline
      .flatten({ background: "#ffffff" })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: new Uint8Array(data),
      mimeType: IMAGE_MIME_MAP[fmt],
      extension: fmt,
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "png") {
    const pngOpts: PngOptions =
      quality < 95
        ? { compressionLevel: 9, palette: true, quality, effort: 7 }
        : { compressionLevel: 9 };
    const { data, info } = await pipeline
      .png(pngOpts)
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: new Uint8Array(data),
      mimeType: "image/png",
      extension: "png",
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "webp") {
    const { data, info } = await pipeline
      .webp({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: new Uint8Array(data),
      mimeType: "image/webp",
      extension: "webp",
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "avif") {
    const { data, info } = await pipeline
      .avif({ quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: new Uint8Array(data),
      mimeType: "image/avif",
      extension: "avif",
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "tiff") {
    const { data, info } = await pipeline
      .tiff({
        compression: "deflate",
        quality,
      })
      .toBuffer({ resolveWithObject: true });
    return {
      buffer: new Uint8Array(data),
      mimeType: "image/tiff",
      extension: "tiff",
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "bmp") {
    const { data, info } = await pipeline
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const bmpBytes = encodeRgbaToBmp(
      new Uint8Array(data),
      info.width,
      info.height
    );
    return {
      buffer: bmpBytes,
      mimeType: "image/bmp",
      extension: "bmp",
      width: info.width,
      height: info.height,
    };
  }

  if (fmt === "ico") {
    // Cap ICO frame dimensions to max 256x256 while preserving sharp multi-size clarity
    const resizedBuf = await pipeline.toBuffer();
    const resizedMeta = await sharp(resizedBuf).metadata();
    const curW = resizedMeta.width || 256;
    const curH = resizedMeta.height || 256;
    const maxIconSide = Math.min(256, Math.max(curW, curH));

    const mainPng = await sharp(resizedBuf)
      .resize(maxIconSide, maxIconSide, {
        fit: "contain",
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png({ compressionLevel: 9, palette: quality < 90, quality })
      .toBuffer({ resolveWithObject: true });

    const frames = [
      {
        pngData: new Uint8Array(mainPng.data),
        width: mainPng.info.width,
        height: mainPng.info.height,
      },
    ];

    // Include standard 32x32 favicon entry when main frame > 32px for universal OS/favicon support
    if (maxIconSide > 32) {
      const smallPng = await sharp(resizedBuf)
        .resize(32, 32, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png({ compressionLevel: 9 })
        .toBuffer({ resolveWithObject: true });
      frames.unshift({
        pngData: new Uint8Array(smallPng.data),
        width: 32,
        height: 32,
      });
    }

    const icoBytes = encodePngFramesToIco(frames);
    return {
      buffer: icoBytes,
      mimeType: "image/x-icon",
      extension: "ico",
      width: mainPng.info.width,
      height: mainPng.info.height,
    };
  }

  throw new Error(`Unsupported target image format: ${fmt}`);
}
