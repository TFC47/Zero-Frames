/**
 * Chained Multi-Step Pipelines ("Recipes") Execution Engine (#16).
 * Sequences multiple browser-local transformations (Resize -> Target Budget -> Upscale
 * -> Optimize SVG -> Images to PDF -> PDF to Images -> BG Remove) with typed results.
 */

import {
  convertImageFileClient,
  type ClientTargetImageFormat,
} from "@/lib/image/convertImageClient";
import { solveTargetByteBudget } from "@/lib/image/targetSizeSolver";
import { upscaleImageFileClient, type UpscaleFactor } from "@/lib/image/upscalerClient";
import { optimizeSvgMarkup } from "@/lib/svg/svgOptimizer";
import { convertImagesToPdf } from "@/lib/pdf/pdfEngine";
import {
  disposePdfDocumentProxy,
  loadPdfDocumentProxy,
  normalizeImageFileForPdf,
  renderPdfPageToBlob,
} from "@/lib/pdf/pdfClientRenderer";
import { replaceExtension } from "@/lib/utils/formatters";

export type PipelineStep =
  | {
      id: string;
      type: "image-resize";
      widthPx: number;
    }
  | {
      id: string;
      type: "image-convert";
      format: ClientTargetImageFormat;
      quality: number;
    }
  | {
      id: string;
      type: "image-target-budget";
      format: ClientTargetImageFormat;
      maxKb: number;
    }
  | {
      id: string;
      type: "image-upscale";
      factor: UpscaleFactor;
    }
  | {
      id: string;
      type: "bg-remove";
    }
  | {
      id: string;
      type: "svg-optimize";
    }
  | {
      id: string;
      type: "pdf-to-images";
      format: "png" | "jpeg" | "webp";
      scale: number;
    }
  | {
      id: string;
      type: "images-to-pdf";
      pageSize: "a4" | "letter" | "fit";
    };

export interface PipelineRecipe {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  steps: PipelineStep[];
}

export interface PipelineOutputArtifact {
  filename: string;
  blob: Blob;
  summary: string;
}

export const BUILT_IN_RECIPES: PipelineRecipe[] = [
  {
    id: "web-hero-pack",
    name: "Web Hero Pack (1920px → WebP <250KB)",
    description:
      "Downscales oversized photography to 1920px max width and solves binary quality to fit under 250 KB in WebP.",
    builtIn: true,
    steps: [
      { id: "s1", type: "image-resize", widthPx: 1920 },
      { id: "s2", type: "image-target-budget", format: "webp", maxKb: 250 },
    ],
  },
  {
    id: "ecom-cutout-webp",
    name: "Product Cutout Pack (AI BG Remove → WebP 92%)",
    description:
      "Strips background cleanly via ISNet neural segmentation and exports web-ready transparent WebP assets.",
    builtIn: true,
    steps: [
      { id: "s1", type: "bg-remove" },
      { id: "s2", type: "image-convert", format: "webp", quality: 92 },
    ],
  },
  {
    id: "print-upscale",
    name: "Print Super-Res (2× Upscale → Lossless PNG)",
    description:
      "Doubles resolution with edge-preserving sharpening and saves crisp PNG masters.",
    builtIn: true,
    steps: [
      { id: "s1", type: "image-upscale", factor: 2 },
      { id: "s2", type: "image-convert", format: "png", quality: 100 },
    ],
  },
  {
    id: "scan-pdf-bundle",
    name: "Compact Scan Bundle (1600px JPEG → Single PDF)",
    description:
      "Normalizes photos to 1600px JPEGs and packs every uploaded photo into one consolidated A4 PDF document.",
    builtIn: true,
    steps: [
      { id: "s1", type: "image-resize", widthPx: 1600 },
      { id: "s2", type: "image-convert", format: "jpeg", quality: 82 },
      { id: "s3", type: "images-to-pdf", pageSize: "a4" },
    ],
  },
];

export function describePipelineStep(step: PipelineStep): string {
  switch (step.type) {
    case "image-resize":
      return `Resize Width → ${step.widthPx}px`;
    case "image-convert":
      return `Convert → ${step.format.toUpperCase()} (${step.quality}%)`;
    case "image-target-budget":
      return `Fit Under ${step.maxKb} KB (${step.format.toUpperCase()})`;
    case "image-upscale":
      return `Upscale ${step.factor}× Super-Res`;
    case "bg-remove":
      return "AI Remove Background";
    case "svg-optimize":
      return "Optimize & Minify SVG";
    case "pdf-to-images":
      return `PDF Pages → ${step.format.toUpperCase()} (${step.scale}×)`;
    case "images-to-pdf":
      return `Bundle Images → PDF (${step.pageSize.toUpperCase()})`;
  }
}

const IMAGE_FILE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
  "bmp",
  "tif",
  "tiff",
  "ico",
  "heic",
  "heif",
  "gif",
  "svg",
]);

/**
 * Validates that an input file's type/extension matches the pipeline step requirement,
 * failing early with a clear message before loading decoders or AI models.
 */
export function assertPipelineStepInput(
  file: { name: string; type?: string },
  step: PipelineStep
): void {
  const lowerName = file.name.toLowerCase();
  const ext = lowerName.includes(".") ? lowerName.split(".").pop() || "" : "";
  const mime = (file.type || "").toLowerCase();

  if (step.type === "pdf-to-images") {
    if (mime === "application/pdf" || ext === "pdf") return;
    throw new Error(
      `Step "${describePipelineStep(step)}" requires a .pdf file (received "${file.name}").`
    );
  }

  if (step.type === "svg-optimize") {
    if (mime.includes("svg") || ext === "svg") return;
    throw new Error(
      `Step "${describePipelineStep(step)}" requires a .svg file (received "${file.name}").`
    );
  }

  if (step.type !== "images-to-pdf") {
    const looksImage =
      mime.startsWith("image/") || IMAGE_FILE_EXTENSIONS.has(ext);
    if (!looksImage) {
      throw new Error(
        `Step "${describePipelineStep(step)}" requires an image file (received "${file.name}").`
      );
    }
  }
}

async function runSingleFileStep(
  file: File,
  step: PipelineStep
): Promise<File[]> {
  assertPipelineStepInput(file, step);
  if (step.type === "image-resize") {
    const ext = file.name.toLowerCase().endsWith(".png") ? "png" : "webp";
    const res = await convertImageFileClient(file, {
      targetFormat: ext,
      quality: 94,
      resizeMode: "pixels",
      width: step.widthPx,
      lockAspectRatio: true,
    });
    return [
      new File([res.blob], replaceExtension(file.name, res.extension), {
        type: res.blob.type,
      }),
    ];
  }

  if (step.type === "image-convert") {
    const res = await convertImageFileClient(file, {
      targetFormat: step.format,
      quality: step.quality,
      resizeMode: "none",
    });
    return [
      new File([res.blob], replaceExtension(file.name, res.extension), {
        type: res.blob.type,
      }),
    ];
  }

  if (step.type === "image-target-budget") {
    const solved = await solveTargetByteBudget({
      targetBytes: Math.max(10, step.maxKb) * 1024,
      encodeAt: async ({ quality, scale }) => {
        const res = await convertImageFileClient(file, {
          targetFormat: step.format,
          quality: Math.round(quality * 100),
          resizeMode: scale < 1 ? "percent" : "none",
          scalePercent: Math.round(scale * 100),
        });
        return { artifact: res, bytes: res.blob.size };
      },
    });
    return [
      new File(
        [solved.artifact.blob],
        replaceExtension(file.name, solved.artifact.extension),
        { type: solved.artifact.blob.type }
      ),
    ];
  }

  if (step.type === "image-upscale") {
    const res = await upscaleImageFileClient(file, {
      factor: step.factor,
      targetFormat: "png",
    });
    return [
      new File([res.blob], replaceExtension(file.name, res.extension), {
        type: res.blob.type,
      }),
    ];
  }

  if (step.type === "bg-remove") {
    const { removeBackground } = await import("@imgly/background-removal");
    const outBlob = await removeBackground(file, {
      model: "isnet_fp16",
      output: { format: "image/png", quality: 1 },
    });
    return [
      new File([outBlob], replaceExtension(file.name, "png", "_cutout"), {
        type: "image/png",
      }),
    ];
  }

  if (step.type === "svg-optimize") {
    const text = await file.text();
    const res = optimizeSvgMarkup(text);
    const blob = new Blob([res.optimizedSvg], { type: "image/svg+xml" });
    return [new File([blob], file.name, { type: "image/svg+xml" })];
  }

  if (step.type === "pdf-to-images") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const proxy = await loadPdfDocumentProxy(bytes);
    const outs: File[] = [];
    try {
      const mime =
        step.format === "jpeg"
          ? "image/jpeg"
          : step.format === "webp"
            ? "image/webp"
            : "image/png";
      const ext = step.format === "jpeg" ? "jpg" : step.format;
      for (let i = 0; i < proxy.numPages; i++) {
        const pageRes = await renderPdfPageToBlob(proxy, i, {
          scale: step.scale,
          mimeType: mime,
          quality: 0.92,
        });
        outs.push(
          new File(
            [pageRes.blob],
            `${file.name.replace(/\.pdf$/i, "")}_p${i + 1}.${ext}`,
            { type: pageRes.blob.type }
          )
        );
      }
      return outs;
    } finally {
      await disposePdfDocumentProxy(proxy);
    }
  }

  return [file];
}

/**
 * Executes every step of a PipelineRecipe across the input files sequentially.
 */
export async function executePipelineBatch(
  inputFiles: File[],
  recipe: PipelineRecipe,
  onProgress?: (pct: number, statusText: string) => void
): Promise<PipelineOutputArtifact[]> {
  let working: File[] = [...inputFiles];
  const totalSteps = Math.max(1, recipe.steps.length);

  for (let sIdx = 0; sIdx < recipe.steps.length; sIdx++) {
    const step = recipe.steps[sIdx];
    const stepLabel = describePipelineStep(step);
    onProgress?.(
      Math.round((sIdx / totalSteps) * 100),
      `Step ${sIdx + 1}/${totalSteps}: ${stepLabel}`
    );

    if (step.type === "images-to-pdf") {
      const normalized = [];
      for (const f of working) {
        normalized.push(await normalizeImageFileForPdf(f));
      }
      const pdfBytes = await convertImagesToPdf(normalized, {
        pageSize: step.pageSize,
        orientation: "portrait",
        marginPt: 20,
      });
      const pdfBlob = new Blob([new Uint8Array(pdfBytes)], {
        type: "application/pdf",
      });
      working = [
        new File([pdfBlob], "zero-frames-pipeline-bundle.pdf", {
          type: "application/pdf",
        }),
      ];
      continue;
    }

    const nextWorking: File[] = [];
    for (let fIdx = 0; fIdx < working.length; fIdx++) {
      onProgress?.(
        Math.min(
          98,
          Math.round(
            ((sIdx + (fIdx + 0.5) / Math.max(1, working.length)) / totalSteps) * 100
          )
        ),
        `Step ${sIdx + 1}/${totalSteps}: ${stepLabel} (${working[fIdx].name})`
      );
      const produced = await runSingleFileStep(working[fIdx], step);
      nextWorking.push(...produced);
    }
    working = nextWorking;
  }

  onProgress?.(100, `Pipeline complete (${working.length} output files)`);
  const trail = recipe.steps.map(describePipelineStep).join(" → ");
  return working.map((f) => ({
    filename: f.name,
    blob: f,
    summary: trail,
  }));
}
