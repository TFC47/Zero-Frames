"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";
import { formatPdfLoadError, validatePdfBytes } from "./pdfValidation";

const MAX_MOBILE_SAFE_CANVAS_PIXELS = 12_500_000;

let pdfjsPromise: Promise<typeof import("pdfjs-dist/legacy/build/pdf.mjs")> | null =
  null;

function installMobilePdfPolyfills() {
  const promiseCtor = Promise as typeof Promise & {
    withResolvers?: <T>() => {
      promise: Promise<T>;
      resolve: (value: T | PromiseLike<T>) => void;
      reject: (reason?: unknown) => void;
    };
  };

  if (typeof promiseCtor.withResolvers !== "function") {
    Object.defineProperty(Promise, "withResolvers", {
      configurable: true,
      writable: true,
      value: function withResolvers<T>() {
        let resolve!: (value: T | PromiseLike<T>) => void;
        let reject!: (reason?: unknown) => void;
        const promise = new Promise<T>((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      },
    });
  }

  const defineInsertHelpers = (proto: object) => {
    const target = proto as Record<string, unknown>;
    if (typeof target.getOrInsert !== "function") {
      Object.defineProperty(proto, "getOrInsert", {
        configurable: true,
        writable: true,
        value: function getOrInsert(
          this: Map<unknown, unknown> | WeakMap<object, unknown>,
          key: unknown,
          defaultValue: unknown
        ) {
          if (this.has(key as never)) {
            return this.get(key as never);
          }
          this.set(key as never, defaultValue);
          return defaultValue;
        },
      });
    }
    if (typeof target.getOrInsertComputed !== "function") {
      Object.defineProperty(proto, "getOrInsertComputed", {
        configurable: true,
        writable: true,
        value: function getOrInsertComputed(
          this: Map<unknown, unknown> | WeakMap<object, unknown>,
          key: unknown,
          callbackfn: (key: unknown) => unknown
        ) {
          if (this.has(key as never)) {
            return this.get(key as never);
          }
          const value = callbackfn(key);
          this.set(key as never, value);
          return value;
        },
      });
    }
  };

  if (typeof Map !== "undefined") defineInsertHelpers(Map.prototype);
  if (typeof WeakMap !== "undefined") defineInsertHelpers(WeakMap.prototype);
}

export async function getPdfJs() {
  if (!pdfjsPromise) {
    installMobilePdfPolyfills();
    pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

export async function loadPdfDocumentProxy(
  pdfBytes: Uint8Array,
  label?: string
): Promise<PDFDocumentProxy> {
  validatePdfBytes(pdfBytes, label);
  const pdfjs = await getPdfJs();
  // IMPORTANT: pass a .slice() copy so pdf.js worker transfer never detaches caller's ArrayBuffer
  const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
  try {
    return await loadingTask.promise;
  } catch (err) {
    await loadingTask.destroy().catch(() => undefined);
    throw formatPdfLoadError(err, label);
  }
}

export async function disposePdfDocumentProxy(
  proxy: PDFDocumentProxy
): Promise<void> {
  try {
    await proxy.cleanup();
  } catch {
    // Ignore cleanup errors during teardown
  }
  try {
    await proxy.loadingTask?.destroy();
  } catch {
    // Ignore worker destroy errors during teardown
  }
}

export interface RenderedPageBitmap {
  blob: Blob;
  widthPx: number;
  heightPx: number;
  widthPt: number;
  heightPt: number;
}

export async function renderPdfPageToBlob(
  doc: PDFDocumentProxy,
  zeroBasedPageIndex: number,
  options: {
    scale?: number;
    addedRotationDeg?: number;
    mimeType?: "image/png" | "image/jpeg" | "image/webp";
    quality?: number;
  } = {}
): Promise<RenderedPageBitmap> {
  const page = await doc.getPage(zeroBasedPageIndex + 1);
  const baseRotation = page.rotate || 0;
  const totalRotation =
    (((baseRotation + (options.addedRotationDeg || 0)) % 360) + 360) % 360;

  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
  const requestedScale = options.scale ?? 1.5;
  const maxSafeScale = Math.sqrt(
    MAX_MOBILE_SAFE_CANVAS_PIXELS /
      Math.max(1, baseViewport.width * baseViewport.height)
  );
  const scale = Math.max(0.2, Math.min(requestedScale, maxSafeScale));
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const widthPx = canvas.width;
  const heightPx = canvas.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const mimeType = options.mimeType ?? "image/png";
  const quality = options.quality ?? 0.9;

  try {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, widthPx, heightPx);

    await page.render({
      canvasContext: ctx,
      canvas,
      viewport,
    }).promise;

    let blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), mimeType, quality);
    });

    if (mimeType === "image/webp" && (!blob || blob.type !== "image/webp")) {
      blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), "image/png");
      });
    }

    if (!blob) {
      throw new Error("Canvas export failed");
    }

    return {
      blob,
      widthPx,
      heightPx,
      widthPt: baseViewport.width,
      heightPt: baseViewport.height,
    };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Converts any browser image File (PNG/JPG/WEBP/BMP) into PNG or JPEG bytes
 * suitable for pdf-lib embedding.
 */
export async function normalizeImageFileForPdf(
  file: File
): Promise<{ bytes: Uint8Array; mimeType: "image/png" | "image/jpeg"; width: number; height: number }> {
  if (file.size === 0) {
    throw new Error(`${file.name} is empty (0 bytes)`);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Unable to decode ${file.name}`));
      el.src = url;
    });

    // If already clean JPEG or PNG, preserve original bytes when possible
    if (file.type === "image/jpeg" || file.type === "image/png") {
      return {
        bytes: new Uint8Array(await file.arrayBuffer()),
        mimeType: file.type,
        width: img.naturalWidth,
        height: img.naturalHeight,
      };
    }

    const area = Math.max(1, img.naturalWidth * img.naturalHeight);
    const downscale =
      area > MAX_MOBILE_SAFE_CANVAS_PIXELS
        ? Math.sqrt(MAX_MOBILE_SAFE_CANVAS_PIXELS / area)
        : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * downscale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * downscale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    try {
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context unavailable");
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("PNG conversion failed"))),
          "image/png"
        );
      });
      return {
        bytes: new Uint8Array(await pngBlob.arrayBuffer()),
        mimeType: "image/png",
        width: targetW,
        height: targetH,
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Extracts readable plain text from a single 0-based page of an open PDFDocumentProxy (#14).
 */
export async function extractPdfPageText(
  doc: PDFDocumentProxy,
  zeroBasedPageIndex: number
): Promise<string> {
  const page = await doc.getPage(zeroBasedPageIndex + 1);
  const content = await page.getTextContent();
  const chunks: string[] = [];
  for (const item of content.items) {
    if (typeof (item as { str?: unknown }).str === "string") {
      const s = (item as { str: string; hasEOL?: boolean }).str;
      chunks.push(s);
      if ((item as { hasEOL?: boolean }).hasEOL) {
        chunks.push("\n");
      }
    }
  }
  return chunks.join(" ").replace(/\s+\n/g, "\n").trim();
}
