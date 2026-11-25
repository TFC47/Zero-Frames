"use client";

import type { PDFDocumentProxy } from "pdfjs-dist";

let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;

export async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("pdfjs-dist").then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
      return mod;
    });
  }
  return pdfjsPromise;
}

export async function loadPdfDocumentProxy(
  pdfBytes: Uint8Array
): Promise<PDFDocumentProxy> {
  const pdfjs = await getPdfJs();
  // IMPORTANT: pass a .slice() copy so pdf.js worker transfer never detaches caller's ArrayBuffer
  const loadingTask = pdfjs.getDocument({ data: pdfBytes.slice() });
  return loadingTask.promise;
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
    mimeType?: "image/png" | "image/jpeg";
    quality?: number;
  } = {}
): Promise<RenderedPageBitmap> {
  const page = await doc.getPage(zeroBasedPageIndex + 1);
  const baseRotation = page.rotate || 0;
  const totalRotation =
    (((baseRotation + (options.addedRotationDeg || 0)) % 360) + 360) % 360;

  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
  const scale = options.scale ?? 1.5;
  const viewport = page.getViewport({ scale, rotation: totalRotation });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  const mimeType = options.mimeType ?? "image/png";
  const quality = options.quality ?? 0.9;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Canvas export failed"))),
      mimeType,
      quality
    );
  });

  return {
    blob,
    widthPx: canvas.width,
    heightPx: canvas.height,
    widthPt: baseViewport.width,
    heightPt: baseViewport.height,
  };
}

/**
 * Converts any browser image File (PNG/JPG/WEBP/BMP) into PNG or JPEG bytes
 * suitable for pdf-lib embedding.
 */
export async function normalizeImageFileForPdf(
  file: File
): Promise<{ bytes: Uint8Array; mimeType: "image/png" | "image/jpeg"; width: number; height: number }> {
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

    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable");
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG conversion failed"))),
        "image/png"
      );
    });
    return {
      bytes: new Uint8Array(await pngBlob.arrayBuffer()),
      mimeType: "image/png",
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
