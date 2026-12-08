/**
 * Portal Pre-Flight Compliance Validator & 1-Click Auto-Fixer (Feature #9).
 * Audits image/PDF files against strict portal rules (gov/exam, visa, enterprise tender)
 * and repairs dimensions, formats, byte caps, and unflattened PDF forms locally.
 */

import {
  convertImageFileClient,
  decodeImageFileClient,
  type ClientTargetImageFormat,
} from "@/lib/image/convertImageClient";
import { solveTargetByteBudget } from "@/lib/image/targetSizeSolver";
import { extractPdfFormFields, fillPdfFormFields } from "@/lib/pdf/pdfEngine";
import { disposePdfDocumentProxy, loadPdfDocumentProxy, renderPdfPageToBlob } from "@/lib/pdf/pdfClientRenderer";
import { buildRasterizedPdf } from "@/lib/pdf/pdfEngine";
import { formatBytes, getFileExtension, replaceExtension } from "@/lib/utils/formatters";

export interface PortalRulebook {
  id: string;
  name: string;
  kind: "image" | "pdf";
  targetImageFormat?: "jpeg" | "png" | "webp";
  maxKb: number;
  exactWidth?: number;
  exactHeight?: number;
  maxWidth?: number;
  maxHeight?: number;
  requireFlattenedPdf?: boolean;
}

export interface PreflightCheckItem {
  label: string;
  passed: boolean;
  detail: string;
}

export interface PreflightAuditReport {
  filename: string;
  passed: boolean;
  checks: PreflightCheckItem[];
  file: File;
}

export const PORTAL_RULEBOOKS: PortalRulebook[] = [
  {
    id: "gov-exam-photo",
    name: "Gov / Exam Upload Photo (JPG <= 200 KB, Max 800px)",
    kind: "image",
    targetImageFormat: "jpeg",
    maxKb: 200,
    maxWidth: 800,
    maxHeight: 800,
  },
  {
    id: "visa-passport-square",
    name: "Visa / Passport Square (600x600 JPG <= 240 KB)",
    kind: "image",
    targetImageFormat: "jpeg",
    maxKb: 240,
    exactWidth: 600,
    exactHeight: 600,
  },
  {
    id: "enterprise-tender-pdf",
    name: "Enterprise Tender PDF (Flattened <= 2 MB)",
    kind: "pdf",
    maxKb: 2048,
    requireFlattenedPdf: true,
  },
];

/**
 * Audits a single File against a PortalRulebook with human-readable check reasons.
 */
export async function auditFileAgainstRulebook(
  file: File,
  rulebook: PortalRulebook
): Promise<PreflightAuditReport> {
  const checks: PreflightCheckItem[] = [];
  const ext = getFileExtension(file.name);
  const sizeKb = file.size / 1024;
  checks.push({
    label: `File Size <= ${rulebook.maxKb} KB`,
    passed: sizeKb <= rulebook.maxKb,
    detail: `Current: ${formatBytes(file.size)}`,
  });

  if (rulebook.kind === "image") {
    const reqFmt = rulebook.targetImageFormat ?? "jpeg";
    const normExt = ext === "jpeg" ? "jpg" : ext;
    const expectedExt = reqFmt === "jpeg" ? "jpg" : reqFmt;
    checks.push({
      label: `Format is ${reqFmt.toUpperCase()}`,
      passed: normExt === expectedExt,
      detail: `Current: .${ext || "unknown"}`,
    });

    try {
      const decoded = await decodeImageFileClient(file);
      if (rulebook.exactWidth && rulebook.exactHeight) {
        checks.push({
          label: `Exact ${rulebook.exactWidth}x${rulebook.exactHeight}px`,
          passed:
            decoded.width === rulebook.exactWidth &&
            decoded.height === rulebook.exactHeight,
          detail: `Current: ${decoded.width}x${decoded.height}px`,
        });
      } else if (rulebook.maxWidth && rulebook.maxHeight) {
        checks.push({
          label: `Within ${rulebook.maxWidth}x${rulebook.maxHeight}px`,
          passed:
            decoded.width <= rulebook.maxWidth &&
            decoded.height <= rulebook.maxHeight,
          detail: `Current: ${decoded.width}x${decoded.height}px`,
        });
      }
    } catch {
      checks.push({
        label: "Image Readable",
        passed: false,
        detail: "Could not decode image dimensions",
      });
    }
  } else {
    const isPdf = ext === "pdf" || file.type === "application/pdf";
    checks.push({
      label: "Valid PDF Container",
      passed: isPdf,
      detail: `Current: .${ext || "unknown"}`,
    });
    if (isPdf && rulebook.requireFlattenedPdf) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const fields = await extractPdfFormFields(bytes);
        checks.push({
          label: "AcroForm Fields Flattened",
          passed: fields.length === 0,
          detail:
            fields.length === 0
              ? "All forms flattened"
              : `${fields.length} interactive field(s) still editable`,
        });
      } catch {
        checks.push({
          label: "PDF Structure Valid",
          passed: false,
          detail: "Could not parse PDF structure",
        });
      }
    }
  }

  return {
    filename: file.name,
    passed: checks.every((c) => c.passed),
    checks,
    file,
  };
}

/**
 * Repairs an image or PDF so it passes every check in `rulebook` automatically.
 */
export async function autoFixFileForRulebook(
  file: File,
  rulebook: PortalRulebook
): Promise<File> {
  const targetBytes = Math.max(4096, rulebook.maxKb * 1024);

  if (rulebook.kind === "image") {
    const fmt: ClientTargetImageFormat = rulebook.targetImageFormat ?? "jpeg";
    const solved = await solveTargetByteBudget({
      targetBytes,
      allowDownscale: !rulebook.exactWidth && !rulebook.exactHeight,
      encodeAt: async ({ quality, scale }) => {
        const width =
          rulebook.exactWidth ??
          (rulebook.maxWidth ? Math.round(rulebook.maxWidth * scale) : undefined);
        const height =
          rulebook.exactHeight ??
          (rulebook.maxHeight ? Math.round(rulebook.maxHeight * scale) : undefined);

        const res = await convertImageFileClient(file, {
          targetFormat: fmt,
          quality: Math.round(quality * 100),
          resizeMode: width || height ? "pixels" : scale < 1 ? "percent" : "none",
          width,
          height,
          scalePercent: Math.round(scale * 100),
          lockAspectRatio: !(rulebook.exactWidth && rulebook.exactHeight),
        });
        return { artifact: res, bytes: res.blob.size };
      },
    });

    const outName = replaceExtension(file.name, solved.artifact.extension, "_compliant");
    return new File([solved.artifact.blob], outName, {
      type: solved.artifact.blob.type,
    });
  }

  // PDF repair: flatten forms first, then shrink raster streams if over byte budget
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (rulebook.requireFlattenedPdf) {
    const fields = await extractPdfFormFields(bytes);
    if (fields.length > 0) {
      bytes = new Uint8Array(await fillPdfFormFields(bytes, {}, true));
    }
  }

  if (bytes.byteLength > targetBytes) {
    const proxy = await loadPdfDocumentProxy(bytes);
    try {
      for (const step of [
        { scale: 1.25, quality: 0.68 },
        { scale: 1.0, quality: 0.48 },
        { scale: 0.85, quality: 0.34 },
      ]) {
        const pages = [];
        for (let i = 0; i < proxy.numPages; i++) {
          const r = await renderPdfPageToBlob(proxy, i, {
            scale: step.scale,
            mimeType: "image/jpeg",
            quality: step.quality,
          });
          pages.push({
            jpegBytes: new Uint8Array(await r.blob.arrayBuffer()),
            widthPt: r.widthPt,
            heightPt: r.heightPt,
          });
        }
        bytes = new Uint8Array(await buildRasterizedPdf(pages));
        if (bytes.byteLength <= targetBytes) break;
      }
    } finally {
      await disposePdfDocumentProxy(proxy);
    }
  }

  return new File(
    [bytes],
    replaceExtension(file.name, "pdf", "_compliant"),
    { type: "application/pdf" }
  );
}
