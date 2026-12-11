"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  FilePlus2,
  Scissors,
  RotateCw,
  RotateCcw,
  Trash2,
  Type,
  PenTool,
  Highlighter,
  Image as ImageIcon,
  FileSignature,
  EyeOff,
  MousePointer,
  Download,
  Minimize2,
  Images,
  FileText,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ZoomIn,
  ZoomOut,
  Loader2,
  Undo2,
  GripVertical,
  ClipboardList,
  GitCompare,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";
import {
  buildEditedPdf,
  buildRasterizedPdf,
  compressPdfEmbeddedImagesOnly,
  convertImagesToPdf,
  extractPdfFormFields,
  fillPdfFormFields,
  parsePageRanges,
  replacePagesWithRasterizedBitmaps,
  splitPdfIntoSinglePages,
  type EditablePdfPage,
  type PdfAnnotation,
  type PdfFontFamily,
  type PdfFormFieldDescriptor,
  type PdfPageSizePreset,
  type RasterizedPageInput,
} from "@/lib/pdf/pdfEngine";
import {
  disposePdfDocumentProxy,
  extractPdfPageText,
  loadPdfDocumentProxy,
  normalizeImageFileForPdf,
  renderPdfPageToBlob,
} from "@/lib/pdf/pdfClientRenderer";
import {
  computePixelDiffMap,
  computeWordDiff,
  type PdfWordDiffResult,
} from "@/lib/pdf/pdfDiff";
import {
  PII_CATEGORY_LABELS,
  scanPdfTextItemsForPii,
  type PdfPiiRedactionBox,
  type PdfTextItemLike,
  type PiiCategory,
} from "@/lib/pdf/piiDetector";
import { SignatureModal, type SignatureResult } from "./pdf/SignatureModal";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  computeSizeDelta,
  formatBytes,
  triggerDownload,
  uid,
} from "@/lib/utils/formatters";
import { createBatchZip } from "@/lib/zip/batchZip";

type EditorTool =
  | "select"
  | "text"
  | "draw"
  | "highlight"
  | "redact";

interface LoadedSourceDoc {
  id: string;
  name: string;
  bytes: Uint8Array;
  proxy: PDFDocumentProxy;
}

interface ImageToPdfCard {
  id: string;
  file: File;
  previewUrl: string;
}

export function PdfEditorModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  const [workspaceMode, setWorkspaceMode] = useState<
    "editor" | "images-to-pdf" | "forms" | "diff" | "pii-redact"
  >("editor");

  // Loaded PDF sources & virtual editable page array
  const sourceDocsRef = useRef<Map<string, LoadedSourceDoc>>(new Map());
  const [pages, setPages] = useState<EditablePdfPage[]>([]);
  const [selectedPageIdx, setSelectedPageIdx] = useState<number>(0);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [mainPageUrl, setMainPageUrl] = useState<string | null>(null);
  const [mainPageAspect, setMainPageAspect] = useState<number>(8.5 / 11);
  const [zoom, setZoom] = useState<number>(100);
  const [dragPageIdx, setDragPageIdx] = useState<number | null>(null);

  // Active annotation tool & style settings
  const [tool, setTool] = useState<EditorTool>("select");
  const [selectedAnnId, setSelectedAnnId] = useState<string | null>(null);
  const [textColor, setTextColor] = useState<string>("#0a0a0a");
  const [fontSize, setFontSize] = useState<number>(16);
  const [fontFamily, setFontFamily] = useState<PdfFontFamily>("helvetica");
  const [fontBold, setFontBold] = useState<boolean>(false);
  const [drawColor, setDrawColor] = useState<string>("#06b6d4");
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [highlightColor, setHighlightColor] = useState<string>("#22d3ee");
  const [showSignatureModal, setShowSignatureModal] = useState<boolean>(false);

  // Interactive pointer state on page overlay
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const [draftBox, setDraftBox] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);
  const [draftStroke, setDraftStroke] = useState<{ nx: number; ny: number }[]>(
    []
  );
  const [draggingAnn, setDraggingAnn] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Export / Split / Compress / PDF->Images controls
  const [rangeInput, setRangeInput] = useState<string>("1");
  const [flattenRedactions, setFlattenRedactions] = useState<boolean>(false);
  const [compressLevel, setCompressLevel] = useState<
    "lossless" | "vector-safe" | "medium" | "extreme" | "budget"
  >("vector-safe");
  const [targetPdfBudgetMb, setTargetPdfBudgetMb] = useState<number>(2);

  // Automated PII Auto-Redactor state (#6)
  const [piiCategories, setPiiCategories] = useState<Set<PiiCategory>>(
    () => new Set<PiiCategory>(["email", "phone", "card", "ssn", "pan", "aadhaar"])
  );
  const [piiHits, setPiiHits] = useState<
    { pageIdx: number; box: PdfPiiRedactionBox; selected: boolean }[]
  >([]);

  // AcroForm Filler state (#13)
  const [formFileName, setFormFileName] = useState<string>("");
  const [formPdfBytes, setFormPdfBytes] = useState<Uint8Array | null>(null);
  const [formFields, setFormFields] = useState<PdfFormFieldDescriptor[]>([]);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [flattenForm, setFlattenForm] = useState<boolean>(false);

  // Side-by-Side PDF Visual & Word Diff state (#14)
  const [diffFileA, setDiffFileA] = useState<{ name: string; bytes: Uint8Array } | null>(
    null
  );
  const [diffFileB, setDiffFileB] = useState<{ name: string; bytes: Uint8Array } | null>(
    null
  );
  const [diffPageCount, setDiffPageCount] = useState<number>(0);
  const [diffPageIndex, setDiffPageIndex] = useState<number>(0);
  const [diffLeftUrl, setDiffLeftUrl] = useState<string | null>(null);
  const [diffRightUrl, setDiffRightUrl] = useState<string | null>(null);
  const [diffOverlayUrl, setDiffOverlayUrl] = useState<string | null>(null);
  const [diffChangedPercent, setDiffChangedPercent] = useState<number | null>(null);
  const [diffWordResult, setDiffWordResult] = useState<PdfWordDiffResult | null>(null);
  const [pdfToImgFormat, setPdfToImgFormat] = useState<"png" | "jpeg">("png");
  const [pdfToImgScale, setPdfToImgScale] = useState<number>(2);
  const [totalInputBytes, setTotalInputBytes] = useState<number>(0);
  const [hasSourceDocs, setHasSourceDocs] = useState<boolean>(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Images -> PDF state
  const [imgCards, setImgCards] = useState<ImageToPdfCard[]>([]);
  const [imgPageSize, setImgPageSize] = useState<PdfPageSizePreset>("a4");
  const [imgOrientation, setImgOrientation] = useState<
    "portrait" | "landscape"
  >("portrait");
  const [imgMarginPt, setImgMarginPt] = useState<number>(24);

  const currentPage = pages[selectedPageIdx] ?? null;

  // Destroy pdf.js workers when the component unmounts
  useEffect(() => {
    const docsMap = sourceDocsRef.current;
    return () => {
      docsMap.forEach((doc) => {
        disposePdfDocumentProxy(doc.proxy).catch(() => undefined);
      });
      docsMap.clear();
    };
  }, []);

  // Load & append one or more PDF files
  const handlePdfFilesAccepted = useCallback(
    async (accepted: File[]) => {
      if (accepted.length === 0) return;
      setBusyLabel("Loading & indexing PDF pages...");
      setStatusBanner(null);

      try {
        const newlyAddedPages: EditablePdfPage[] = [];
        const newThumbs: Record<string, string> = {};

        for (const file of accepted) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const docId = uid("pdfdoc");
          const proxy = await loadPdfDocumentProxy(bytes, file.name);
          sourceDocsRef.current.set(docId, {
            id: docId,
            name: file.name,
            bytes,
            proxy,
          });

          for (let p = 0; p < proxy.numPages; p++) {
            const pageId = uid("pg");
            newlyAddedPages.push({
              id: pageId,
              sourceDocId: docId,
              sourceDocName: file.name,
              sourcePageIndex: p,
              addedRotation: 0,
              annotations: [],
            });
            const thumb = await renderPdfPageToBlob(proxy, p, {
              scale: 0.28,
              mimeType: "image/jpeg",
              quality: 0.75,
            });
            newThumbs[pageId] = createUrl(thumb.blob);
          }
        }

        setThumbUrls((prev) => ({ ...prev, ...newThumbs }));
        const nextBytes = Array.from(sourceDocsRef.current.values()).reduce(
          (acc, d) => acc + d.bytes.byteLength,
          0
        );
        setTotalInputBytes(nextBytes);
        setHasSourceDocs(sourceDocsRef.current.size > 0);
        setPages((prev) => {
          const combined = [...prev, ...newlyAddedPages];
          setRangeInput(`1-${combined.length}`);
          return combined;
        });
      } catch (err) {
        setStatusBanner({
          tone: "error",
          text: err instanceof Error ? err.message : "Failed to parse PDF file",
        });
      } finally {
        setBusyLabel(null);
      }
    },
    [createUrl]
  );

  // Re-render active page high-DPI canvas when selected page or its rotation changes
  useEffect(() => {
    let cancelled = false;
    if (!currentPage) {
      setMainPageUrl(null);
      return;
    }
    const src = sourceDocsRef.current.get(currentPage.sourceDocId);
    if (!src) return;

    renderPdfPageToBlob(src.proxy, currentPage.sourcePageIndex, {
      scale: 1.75,
      addedRotationDeg: currentPage.addedRotation,
      mimeType: "image/png",
    })
      .then((rendered) => {
        if (cancelled) return;
        const url = createUrl(rendered.blob);
        setMainPageAspect(rendered.widthPx / Math.max(1, rendered.heightPx));
        setMainPageUrl((prev) => {
          if (prev) revokeUrl(prev);
          return url;
        });
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [
    createUrl,
    currentPage,
    currentPage?.addedRotation,
    currentPage?.id,
    currentPage?.sourceDocId,
    currentPage?.sourcePageIndex,
    revokeUrl,
  ]);

  const rotatePage = async (idx: number, deltaDeg: number) => {
    const target = pages[idx];
    if (!target) return;
    const nextRot = (((target.addedRotation + deltaDeg) % 360) + 360) % 360;

    setPages((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, addedRotation: nextRot } : p))
    );

    const src = sourceDocsRef.current.get(target.sourceDocId);
    if (src) {
      const thumb = await renderPdfPageToBlob(src.proxy, target.sourcePageIndex, {
        scale: 0.28,
        addedRotationDeg: nextRot,
        mimeType: "image/jpeg",
        quality: 0.75,
      });
      const url = createUrl(thumb.blob);
      setThumbUrls((prev) => {
        if (prev[target.id]) revokeUrl(prev[target.id]);
        return { ...prev, [target.id]: url };
      });
    }
  };

  const movePage = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= pages.length || fromIdx === toIdx) return;
    setPages((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
    setSelectedPageIdx(toIdx);
  };

  const deletePage = (idx: number) => {
    if (pages.length <= 1) {
      setStatusBanner({
        tone: "error",
        text: "A document must keep at least 1 page. Use Close PDF to clear.",
      });
      return;
    }
    const target = pages[idx];
    if (target && thumbUrls[target.id]) {
      revokeUrl(thumbUrls[target.id]);
    }
    const nextCount = pages.length - 1;
    setPages((prev) => prev.filter((_, i) => i !== idx));
    setSelectedPageIdx((cur) => Math.max(0, Math.min(nextCount - 1, cur)));
    setRangeInput(`1-${Math.max(1, nextCount)}`);
  };

  const addAnnotationToCurrentPage = useCallback(
    (ann: PdfAnnotation) => {
      setPages((prev) =>
        prev.map((p, i) =>
          i === selectedPageIdx
            ? { ...p, annotations: [...p.annotations, ann] }
            : p
        )
      );
      setSelectedAnnId(ann.id);
    },
    [selectedPageIdx]
  );

  const updateCurrentAnnotation = useCallback(
    (id: string, updater: (ann: PdfAnnotation) => PdfAnnotation) => {
      setPages((prev) =>
        prev.map((p, i) =>
          i === selectedPageIdx
            ? {
                ...p,
                annotations: p.annotations.map((a) =>
                  a.id === id ? updater(a) : a
                ),
              }
            : p
        )
      );
    },
    [selectedPageIdx]
  );

  const removeAnnotation = (id: string) => {
    setPages((prev) =>
      prev.map((p, i) =>
        i === selectedPageIdx
          ? { ...p, annotations: p.annotations.filter((a) => a.id !== id) }
          : p
      )
    );
    if (selectedAnnId === id) setSelectedAnnId(null);
  };

  const undoLastAnnotation = () => {
    if (!currentPage || currentPage.annotations.length === 0) return;
    setPages((prev) =>
      prev.map((p, i) =>
        i === selectedPageIdx
          ? { ...p, annotations: p.annotations.slice(0, -1) }
          : p
      )
    );
  };

  const handleInsertImageOverlay = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !currentPage) return;
    try {
      const norm = await normalizeImageFileForPdf(file);
      const previewUrl = createUrl(
        new Blob([new Uint8Array(norm.bytes)], { type: norm.mimeType })
      );
      const nw = 0.28;
      const nh = Math.min(
        0.5,
        (nw * mainPageAspect) / (norm.width / Math.max(1, norm.height))
      );
      addAnnotationToCurrentPage({
        id: uid("ann_img"),
        kind: "image",
        nx: 0.36,
        ny: 0.35,
        nw,
        nh,
        imageBytes: norm.bytes,
        mimeType: norm.mimeType,
        previewUrl,
      });
      setTool("select");
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to insert image",
      });
    }
  };

  const handleConfirmSignature = (sig: SignatureResult) => {
    setShowSignatureModal(false);
    if (!currentPage) return;
    const previewUrl = createUrl(
      new Blob([new Uint8Array(sig.bytes)], { type: sig.mimeType })
    );
    const nw = 0.26;
    const nh = Math.min(
      0.22,
      (nw * mainPageAspect) / Math.max(0.5, sig.aspectRatio)
    );
    addAnnotationToCurrentPage({
      id: uid("ann_sig"),
      kind: "signature",
      nx: 0.6,
      ny: 0.78,
      nw,
      nh,
      imageBytes: sig.bytes,
      mimeType: sig.mimeType,
      previewUrl,
    });
    setTool("select");
  };

  const getNormCoords = (clientX: number, clientY: number) => {
    const el = pageContainerRef.current;
    if (!el) return { nx: 0, ny: 0 };
    const rect = el.getBoundingClientRect();
    return {
      nx: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      ny: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const startDragAnnotation = (
    e: React.PointerEvent<HTMLDivElement>,
    ann: Exclude<PdfAnnotation, { kind: "draw" }>
  ) => {
    e.stopPropagation();
    setSelectedAnnId(ann.id);
    const { nx, ny } = getNormCoords(e.clientX, e.clientY);
    setDraggingAnn({
      id: ann.id,
      offsetX: nx - ann.nx,
      offsetY: ny - ann.ny,
    });
  };

  const handleOverlayPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!currentPage) return;
    const { nx, ny } = getNormCoords(e.clientX, e.clientY);

    if (tool === "text") {
      addAnnotationToCurrentPage({
        id: uid("ann_txt"),
        kind: "text",
        nx,
        ny,
        text: "Click above to edit text",
        fontSize,
        fontFamily,
        bold: fontBold,
        color: textColor,
      });
      setTool("select");
      return;
    }

    if (tool === "highlight" || tool === "redact") {
      setDraftBox({ startX: nx, startY: ny, curX: nx, curY: ny });
      return;
    }

    if (tool === "draw") {
      setDraftStroke([{ nx, ny }]);
      return;
    }

    if (e.target === e.currentTarget) {
      setSelectedAnnId(null);
    }
  };

  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { nx, ny } = getNormCoords(e.clientX, e.clientY);

    if (draggingAnn) {
      updateCurrentAnnotation(draggingAnn.id, (ann) => {
        if (ann.kind === "draw") return ann;
        const maxNx = "nw" in ann ? Math.max(0, 1 - ann.nw) : 0.94;
        const maxNy = "nh" in ann ? Math.max(0, 1 - ann.nh) : 0.95;
        return {
          ...ann,
          nx: Math.max(0, Math.min(maxNx, nx - draggingAnn.offsetX)),
          ny: Math.max(0, Math.min(maxNy, ny - draggingAnn.offsetY)),
        };
      });
      return;
    }

    if (draftBox) {
      setDraftBox((prev) => (prev ? { ...prev, curX: nx, curY: ny } : null));
      return;
    }

    if (draftStroke.length > 0) {
      setDraftStroke((prev) => [...prev, { nx, ny }]);
    }
  };

  const handleOverlayPointerUp = useCallback(() => {
    if (draggingAnn) {
      setDraggingAnn(null);
      return;
    }

    if (draftBox && (tool === "highlight" || tool === "redact")) {
      const nx = Math.min(draftBox.startX, draftBox.curX);
      const ny = Math.min(draftBox.startY, draftBox.curY);
      const nw = Math.abs(draftBox.curX - draftBox.startX);
      const nh = Math.abs(draftBox.curY - draftBox.startY);
      setDraftBox(null);
      if (nw > 0.01 && nh > 0.008) {
        addAnnotationToCurrentPage({
          id: uid(`ann_${tool}`),
          kind: tool,
          nx,
          ny,
          nw,
          nh,
          color: tool === "redact" ? "#000000" : highlightColor,
        });
      }
      return;
    }

    if (draftStroke.length > 1 && tool === "draw") {
      addAnnotationToCurrentPage({
        id: uid("ann_draw"),
        kind: "draw",
        points: draftStroke,
        color: drawColor,
        strokeWidth,
      });
    }
    if (draftStroke.length > 0) {
      setDraftStroke([]);
    }
  }, [
    addAnnotationToCurrentPage,
    draftBox,
    draftStroke,
    draggingAnn,
    drawColor,
    highlightColor,
    strokeWidth,
    tool,
  ]);

  // Ensure pointer release outside the PDF page border cleanly finalizes drags/strokes
  useEffect(() => {
    if (!draggingAnn && !draftBox && draftStroke.length === 0) return;
    window.addEventListener("pointerup", handleOverlayPointerUp);
    window.addEventListener("pointercancel", handleOverlayPointerUp);
    return () => {
      window.removeEventListener("pointerup", handleOverlayPointerUp);
      window.removeEventListener("pointercancel", handleOverlayPointerUp);
    };
  }, [draftBox, draftStroke.length, draggingAnn, handleOverlayPointerUp]);

  const getSourceBytesMap = () => {
    const map = new Map<string, Uint8Array>();
    sourceDocsRef.current.forEach((v, k) => map.set(k, v.bytes));
    return map;
  };

  // Export Edited PDF (selectively flattening ONLY redacted pages when enabled)
  const handleExportPdf = async () => {
    if (pages.length === 0) return;
    setBusyLabel("Building edited PDF...");
    setStatusBanner(null);

    try {
      let outBytes = await buildEditedPdf(getSourceBytesMap(), pages, {
        useObjectStreams: true,
      });

      const redactedIndices = pages
        .map((p, idx) =>
          p.annotations.some((a) => a.kind === "redact") ? idx : -1
        )
        .filter((idx) => idx >= 0);

      if (flattenRedactions && redactedIndices.length > 0) {
        setBusyLabel("Burning in redacted pages while keeping others vector...");
        const tempProxy = await loadPdfDocumentProxy(outBytes);
        try {
          const replacements = new Map<number, RasterizedPageInput>();
          for (const pageIndex of redactedIndices) {
            const r = await renderPdfPageToBlob(tempProxy, pageIndex, {
              scale: 2.0,
              mimeType: "image/jpeg",
              quality: 0.9,
            });
            replacements.set(pageIndex, {
              jpegBytes: new Uint8Array(await r.blob.arrayBuffer()),
              widthPt: r.widthPt,
              heightPt: r.heightPt,
            });
          }
          outBytes = await replacePagesWithRasterizedBitmaps(
            outBytes,
            replacements
          );
        } finally {
          await disposePdfDocumentProxy(tempProxy);
        }
      }

      const blob = new Blob([new Uint8Array(outBytes)], {
        type: "application/pdf",
      });
      triggerDownload(blob, "zeroframes_edited.pdf");
      setStatusBanner({
        tone: "success",
        text: `Exported ${pages.length}-page PDF (${formatBytes(blob.size)})`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "PDF export failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handleExtractRange = async () => {
    if (pages.length === 0) return;
    try {
      setBusyLabel("Extracting page range...");
      const indices = parsePageRanges(rangeInput, pages.length);
      const selected = indices.map((i) => pages[i]);
      const outBytes = await buildEditedPdf(getSourceBytesMap(), selected);
      const blob = new Blob([new Uint8Array(outBytes)], {
        type: "application/pdf",
      });
      triggerDownload(
        blob,
        `zeroframes_extracted_${rangeInput.replace(/\s+/g, "")}.pdf`
      );
      setStatusBanner({
        tone: "success",
        text: `Extracted ${selected.length} page(s) (${formatBytes(blob.size)})`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Range extraction failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handleSplitAllZip = async () => {
    if (pages.length === 0) return;
    try {
      setBusyLabel("Splitting pages into individual PDFs...");
      const splitFiles = await splitPdfIntoSinglePages(getSourceBytesMap(), pages);
      const zip = await createBatchZip(
        splitFiles.map((f) => ({ filename: f.filename, data: f.bytes }))
      );
      triggerDownload(zip, "zeroframes_split_pages.zip");
      setStatusBanner({
        tone: "success",
        text: `Exported ${splitFiles.length} split PDFs as .zip (${formatBytes(zip.size)})`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Split failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  // Track active dirty state for smart idle module lifecycle (Remedy #6)
  useEffect(() => {
    const dirty =
      pages.length > 0 ||
      imgCards.length > 0 ||
      formPdfBytes !== null ||
      diffFileA !== null ||
      diffFileB !== null;
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "pdf-editor", dirty } })
    );
  }, [diffFileA, diffFileB, formPdfBytes, imgCards.length, pages.length]);

  const handleCompressPdf = async () => {
    if (pages.length === 0) return;
    setBusyLabel("Compressing PDF...");
    try {
      const reencodeEmbeddedJpeg = async (
        jpegBytes: Uint8Array,
        w: number,
        h: number
      ): Promise<{ bytes: Uint8Array; width: number; height: number } | null> => {
        try {
          const copy = new Uint8Array(jpegBytes.byteLength);
          copy.set(jpegBytes);
          const bmp = await createImageBitmap(new Blob([copy], { type: "image/jpeg" }));
          const scale = Math.max(w, h) > 1400 ? 1400 / Math.max(w, h) : 1;
          const dw = Math.max(1, Math.round((bmp.width || w || 1) * scale));
          const dh = Math.max(1, Math.round((bmp.height || h || 1) * scale));
          const c = document.createElement("canvas");
          c.width = dw;
          c.height = dh;
          c.getContext("2d")!.drawImage(bmp, 0, 0, dw, dh);
          bmp.close();
          const nextBlob = await new Promise<Blob | null>((res) =>
            c.toBlob((b) => res(b), "image/jpeg", 0.65)
          );
          if (!nextBlob) return null;
          return {
            bytes: new Uint8Array(await nextBlob.arrayBuffer()),
            width: dw,
            height: dh,
          };
        } catch {
          return null;
        }
      };

      let compressedBytes: Uint8Array;
      if (compressLevel === "lossless") {
        compressedBytes = await buildEditedPdf(getSourceBytesMap(), pages, {
          stripMetadata: true,
          useObjectStreams: true,
        });
      } else if (compressLevel === "vector-safe") {
        const baseBytes = await buildEditedPdf(getSourceBytesMap(), pages, {
          stripMetadata: true,
          useObjectStreams: true,
        });
        const vecRes = await compressPdfEmbeddedImagesOnly(
          baseBytes,
          reencodeEmbeddedJpeg
        );
        compressedBytes = vecRes.bytes;
      } else if (compressLevel === "budget") {
        const baseBytes = await buildEditedPdf(getSourceBytesMap(), pages, {
          stripMetadata: true,
          useObjectStreams: true,
        });
        const targetBytes = Math.max(50 * 1024, Math.round(targetPdfBudgetMb * 1024 * 1024));
        const vectorFirst = await compressPdfEmbeddedImagesOnly(
          baseBytes,
          reencodeEmbeddedJpeg
        );
        if (vectorFirst.bytes.byteLength <= targetBytes) {
          compressedBytes = vectorFirst.bytes;
        } else {
          const proxy = await loadPdfDocumentProxy(baseBytes);
          try {
            const presets = [
              { scale: 1.4, quality: 0.78 },
              { scale: 1.2, quality: 0.62 },
              { scale: 1.0, quality: 0.48 },
              { scale: 0.85, quality: 0.36 },
              { scale: 0.72, quality: 0.25 },
            ];
            let chosen = vectorFirst.bytes;
            for (const step of presets) {
              const rasterPages = [];
              for (let i = 0; i < proxy.numPages; i++) {
                const r = await renderPdfPageToBlob(proxy, i, {
                  scale: step.scale,
                  mimeType: "image/jpeg",
                  quality: step.quality,
                });
                rasterPages.push({
                  jpegBytes: new Uint8Array(await r.blob.arrayBuffer()),
                  widthPt: r.widthPt,
                  heightPt: r.heightPt,
                });
              }
              const candidate = await buildRasterizedPdf(rasterPages);
              chosen = candidate;
              if (candidate.byteLength <= targetBytes) break;
            }
            compressedBytes = chosen;
          } finally {
            await disposePdfDocumentProxy(proxy);
          }
        }
      } else {
        const baseBytes = await buildEditedPdf(getSourceBytesMap(), pages);
        const proxy = await loadPdfDocumentProxy(baseBytes);
        try {
          const scale = compressLevel === "medium" ? 1.35 : 0.95;
          const quality = compressLevel === "medium" ? 0.72 : 0.5;
          const rasterPages = [];
          for (let i = 0; i < proxy.numPages; i++) {
            const r = await renderPdfPageToBlob(proxy, i, {
              scale,
              mimeType: "image/jpeg",
              quality,
            });
            rasterPages.push({
              jpegBytes: new Uint8Array(await r.blob.arrayBuffer()),
              widthPt: r.widthPt,
              heightPt: r.heightPt,
            });
          }
          compressedBytes = await buildRasterizedPdf(rasterPages);
        } finally {
          await disposePdfDocumentProxy(proxy);
        }
      }

      const blob = new Blob([new Uint8Array(compressedBytes)], {
        type: "application/pdf",
      });
      const delta = computeSizeDelta(totalInputBytes, blob.size);
      triggerDownload(blob, "zeroframes_compressed.pdf");
      setStatusBanner({
        tone: "success",
        text: `Compressed PDF (${compressLevel}): ${formatBytes(totalInputBytes)} → ${formatBytes(blob.size)} (${delta.label})`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Compression failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  // Feature #6: Scan loaded PDF pages for PII & stage redactions
  const handleScanPdfForPii = async () => {
    if (pages.length === 0) return;
    setBusyLabel("Scanning PDF pages for sensitive PII...");
    setStatusBanner(null);
    try {
      const found: { pageIdx: number; box: PdfPiiRedactionBox; selected: boolean }[] =
        [];
      for (let idx = 0; idx < pages.length; idx++) {
        const p = pages[idx];
        const srcDoc = sourceDocsRef.current.get(p.sourceDocId);
        if (!srcDoc) continue;
        const pageProxy = await srcDoc.proxy.getPage(p.sourcePageIndex + 1);
        const totalRotation =
          (((pageProxy.rotate || 0) + (p.addedRotation || 0)) % 360 + 360) % 360;
        const viewport = pageProxy.getViewport({
          scale: 1,
          rotation: totalRotation,
        });
        const textContent = await pageProxy.getTextContent();
        const textItems: PdfTextItemLike[] = [];
        for (const item of textContent.items) {
          if (typeof (item as { str?: unknown }).str === "string") {
            const ti = item as {
              str: string;
              transform: number[];
              width: number;
              height: number;
            };
            textItems.push(ti);
          }
        }
        const boxes = scanPdfTextItemsForPii(
          textItems,
          viewport.width,
          viewport.height,
          piiCategories,
          viewport.transform
        );
        for (const box of boxes) {
          found.push({ pageIdx: idx, box, selected: true });
        }
      }
      setPiiHits(found);
      setStatusBanner({
        tone: "success",
        text:
          found.length > 0
            ? `Detected ${found.length} PII match(es) across ${pages.length} page(s).`
            : "Zero PII text tokens detected across loaded pages.",
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "PII scan failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handleApplyAndBurnPiiRedactions = async () => {
    const activeHits = piiHits.filter((h) => h.selected);
    if (activeHits.length === 0) return;
    setBusyLabel("Applying & burning PII redactions irreversibly...");
    try {
      const updatedPages = pages.map((page, pageIdx) => {
        const hitsForPage = activeHits.filter((h) => h.pageIdx === pageIdx);
        if (hitsForPage.length === 0) return page;
        const nextAnns: PdfAnnotation[] = [
          ...page.annotations,
          ...hitsForPage.map((h) => ({
            id: uid("pii"),
            kind: "redact" as const,
            nx: h.box.nx,
            ny: h.box.ny,
            nw: h.box.nw,
            nh: h.box.nh,
            color: "#000000",
          })),
        ];
        return { ...page, annotations: nextAnns };
      });
      setPages(updatedPages);

      const editedBytes = await buildEditedPdf(getSourceBytesMap(), updatedPages);
      const redactedPageIndices = new Set(activeHits.map((h) => h.pageIdx));
      const proxy = await loadPdfDocumentProxy(editedBytes);
      const replacements = new Map<number, RasterizedPageInput>();
      try {
        for (const idx of redactedPageIndices) {
          const rendered = await renderPdfPageToBlob(proxy, idx, {
            scale: 2,
            mimeType: "image/jpeg",
            quality: 0.92,
          });
          replacements.set(idx, {
            jpegBytes: new Uint8Array(await rendered.blob.arrayBuffer()),
            widthPt: rendered.widthPt,
            heightPt: rendered.heightPt,
          });
        }
      } finally {
        await disposePdfDocumentProxy(proxy);
      }

      const finalBytes = await replacePagesWithRasterizedBitmaps(
        editedBytes,
        replacements
      );
      triggerDownload(
        new Blob([new Uint8Array(finalBytes)], { type: "application/pdf" }),
        "zeroframes_pii_redacted.pdf"
      );
      setStatusBanner({
        tone: "success",
        text: `Applied & flattened ${activeHits.length} PII redaction(s) on ${redactedPageIndices.size} page(s).`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to burn PII redactions",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  // #13 Interactive AcroForm helpers
  const inspectPdfForForms = useCallback(async (bytes: Uint8Array, name: string) => {
    setBusyLabel("Scanning AcroForm fields...");
    setStatusBanner(null);
    try {
      const fields = await extractPdfFormFields(bytes);
      const initialVals: Record<string, string | boolean> = {};
      for (const f of fields) {
        initialVals[f.name] = f.value;
      }
      setFormFileName(name);
      setFormPdfBytes(bytes);
      setFormFields(fields);
      setFormValues(initialVals);
      setStatusBanner({
        tone: "success",
        text:
          fields.length > 0
            ? `Found ${fields.length} fillable form field(s) in ${name}`
            : `No interactive AcroForm fields detected in ${name}`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed to inspect PDF form",
      });
    } finally {
      setBusyLabel(null);
    }
  }, []);

  const handleSaveFilledForm = async () => {
    if (!formPdfBytes) return;
    setBusyLabel("Saving filled PDF form...");
    try {
      const outBytes = await fillPdfFormFields(formPdfBytes, formValues, flattenForm);
      const blob = new Blob([new Uint8Array(outBytes)], { type: "application/pdf" });
      triggerDownload(
        blob,
        formFileName
          ? formFileName.replace(/\.pdf$/i, "_filled.pdf")
          : "zeroframes_filled_form.pdf"
      );
      setStatusBanner({
        tone: "success",
        text: flattenForm
          ? "Saved & flattened read-only PDF form."
          : "Saved editable filled PDF form.",
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not save form values",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  // #14 Side-by-Side PDF Visual & Word Diff runner
  const runPdfDiffComparison = useCallback(
    async (
      docA: { name: string; bytes: Uint8Array },
      docB: { name: string; bytes: Uint8Array },
      pageIdx: number
    ) => {
      setBusyLabel(`Comparing Page ${pageIdx + 1}...`);
      setStatusBanner(null);
      const proxyA = await loadPdfDocumentProxy(docA.bytes);
      const proxyB = await loadPdfDocumentProxy(docB.bytes);
      try {
        const totalMax = Math.max(proxyA.numPages, proxyB.numPages);
        setDiffPageCount(totalMax);
        const safeIdxA = Math.min(pageIdx, Math.max(0, proxyA.numPages - 1));
        const safeIdxB = Math.min(pageIdx, Math.max(0, proxyB.numPages - 1));

        const [renderA, renderB, textA, textB] = await Promise.all([
          renderPdfPageToBlob(proxyA, safeIdxA, { scale: 1.25, mimeType: "image/png" }),
          renderPdfPageToBlob(proxyB, safeIdxB, { scale: 1.25, mimeType: "image/png" }),
          extractPdfPageText(proxyA, safeIdxA),
          extractPdfPageText(proxyB, safeIdxB),
        ]);

        const urlA = createUrl(renderA.blob);
        const urlB = createUrl(renderB.blob);

        // Compute pixel difference map on normalized dimensions
        const [bmpA, bmpB] = await Promise.all([
          createImageBitmap(renderA.blob),
          createImageBitmap(renderB.blob),
        ]);
        const w = Math.max(bmpA.width, bmpB.width);
        const h = Math.max(bmpA.height, bmpB.height);
        const cA = document.createElement("canvas");
        const cB = document.createElement("canvas");
        const diffCanvas = document.createElement("canvas");
        let overlayBlob: Blob;
        try {
          cA.width = w;
          cA.height = h;
          cB.width = w;
          cB.height = h;
          const ctxA = cA.getContext("2d")!;
          const ctxB = cB.getContext("2d")!;
          ctxA.fillStyle = "#ffffff";
          ctxA.fillRect(0, 0, w, h);
          ctxA.drawImage(bmpA, 0, 0);
          ctxB.fillStyle = "#ffffff";
          ctxB.fillRect(0, 0, w, h);
          ctxB.drawImage(bmpB, 0, 0);
          bmpA.close();
          bmpB.close();

          const pixDiff = computePixelDiffMap(
            ctxA.getImageData(0, 0, w, h).data,
            ctxB.getImageData(0, 0, w, h).data,
            w,
            h
          );
          diffCanvas.width = w;
          diffCanvas.height = h;
          diffCanvas
            .getContext("2d")!
            .putImageData(
              new ImageData(new Uint8ClampedArray(pixDiff.diffRgba), w, h),
              0,
              0
            );
          overlayBlob = await new Promise<Blob>((resolve, reject) => {
            diffCanvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("Diff overlay failed"))),
              "image/png"
            );
          });
          setDiffChangedPercent(pixDiff.changedPercent);
        } finally {
          bmpA.close();
          bmpB.close();
          cA.width = 0;
          cA.height = 0;
          cB.width = 0;
          cB.height = 0;
          diffCanvas.width = 0;
          diffCanvas.height = 0;
        }
        const overlayUrl = createUrl(overlayBlob);
        const wordRes = computeWordDiff(textA, textB);

        setDiffLeftUrl((prev) => {
          if (prev) revokeUrl(prev);
          return urlA;
        });
        setDiffRightUrl((prev) => {
          if (prev) revokeUrl(prev);
          return urlB;
        });
        setDiffOverlayUrl((prev) => {
          if (prev) revokeUrl(prev);
          return overlayUrl;
        });
        setDiffWordResult(wordRes);
      } catch (err) {
        setStatusBanner({
          tone: "error",
          text: err instanceof Error ? err.message : "PDF diff failed",
        });
      } finally {
        await disposePdfDocumentProxy(proxyA);
        await disposePdfDocumentProxy(proxyB);
        setBusyLabel(null);
      }
    },
    [createUrl, revokeUrl]
  );

  const handleExportPdfToImages = async () => {
    if (pages.length === 0) return;
    setBusyLabel(
      `Rendering ${pages.length} page(s) to ${pdfToImgFormat.toUpperCase()}...`
    );
    try {
      const editedBytes = await buildEditedPdf(getSourceBytesMap(), pages);
      const proxy = await loadPdfDocumentProxy(editedBytes);
      let renderedCount = 0;
      const mime = pdfToImgFormat === "png" ? "image/png" : "image/jpeg";
      const ext = pdfToImgFormat === "png" ? "png" : "jpg";

      try {
        renderedCount = proxy.numPages;
        if (proxy.numPages === 1) {
          const single = await renderPdfPageToBlob(proxy, 0, {
            scale: pdfToImgScale,
            mimeType: mime,
            quality: 0.92,
          });
          triggerDownload(single.blob, `page_001.${ext}`);
        } else {
          const entries = [];
          for (let i = 0; i < proxy.numPages; i++) {
            const r = await renderPdfPageToBlob(proxy, i, {
              scale: pdfToImgScale,
              mimeType: mime,
              quality: 0.92,
            });
            entries.push({
              filename: `page_${String(i + 1).padStart(3, "0")}.${ext}`,
              data: r.blob,
            });
          }
          const zip = await createBatchZip(entries);
          triggerDownload(zip, `zeroframes_pdf_images_${ext}.zip`);
        }
      } finally {
        await disposePdfDocumentProxy(proxy);
      }

      setStatusBanner({
        tone: "success",
        text: `Exported ${renderedCount} high-DPI ${ext.toUpperCase()} image(s).`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "PDF to Image export failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const handleBuildImagesToPdf = async () => {
    if (imgCards.length === 0) return;
    setBusyLabel("Assembling multi-page PDF from images...");
    try {
      const inputs = [];
      for (const card of imgCards) {
        const norm = await normalizeImageFileForPdf(card.file);
        inputs.push({ bytes: norm.bytes, mimeType: norm.mimeType });
      }
      const pdfBytes = await convertImagesToPdf(inputs, {
        pageSize: imgPageSize,
        orientation: imgOrientation,
        marginPt: imgMarginPt,
      });
      const blob = new Blob([new Uint8Array(pdfBytes)], {
        type: "application/pdf",
      });
      triggerDownload(blob, "zeroframes_images_to_pdf.pdf");
      setStatusBanner({
        tone: "success",
        text: `Created ${imgCards.length}-page PDF (${formatBytes(blob.size)})`,
      });
    } catch (err) {
      setStatusBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Images to PDF failed",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const selectedAnnotation =
    currentPage?.annotations.find((a) => a.id === selectedAnnId) ?? null;

  return (
    <div className="space-y-5">
      {/* Top Mode Toggle + Busy / Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#060606] border border-white/10 rounded-2xl p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setWorkspaceMode("editor")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              workspaceMode === "editor"
                ? "bg-cyan-400 text-black shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                : "text-white/60 hover:text-white"
            }`}
          >
            <FileText className="w-4 h-4" />
            PDF Editor & Pages
          </button>
          <button
            onClick={() => setWorkspaceMode("images-to-pdf")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              workspaceMode === "images-to-pdf"
                ? "bg-cyan-400 text-black shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                : "text-white/60 hover:text-white"
            }`}
          >
            <Images className="w-4 h-4" />
            Images → PDF
          </button>
          <button
            onClick={() => {
              setWorkspaceMode("forms");
              if (!formPdfBytes && sourceDocsRef.current.size > 0) {
                const firstDoc = Array.from(sourceDocsRef.current.values())[0];
                if (firstDoc) void inspectPdfForForms(firstDoc.bytes, firstDoc.name);
              }
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              workspaceMode === "forms"
                ? "bg-cyan-400 text-black shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                : "text-white/60 hover:text-white"
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            Form Filler
          </button>
          <button
            onClick={() => setWorkspaceMode("diff")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              workspaceMode === "diff"
                ? "bg-cyan-400 text-black shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                : "text-white/60 hover:text-white"
            }`}
          >
            <GitCompare className="w-4 h-4" />
            Compare / Diff
          </button>
          <button
            onClick={() => setWorkspaceMode("pii-redact")}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              workspaceMode === "pii-redact"
                ? "bg-cyan-400 text-black shadow-[0_0_18px_rgba(34,211,238,0.25)]"
                : "text-white/60 hover:text-white"
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            PII Auto-Redactor
          </button>
        </div>

        {busyLabel && (
          <span className="px-3 py-1.5 rounded-lg bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 text-xs font-mono flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            {busyLabel}
          </span>
        )}

        {!busyLabel && statusBanner && (
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-mono border ${
              statusBanner.tone === "success"
                ? "bg-cyan-400/15 border-cyan-400/40 text-cyan-300"
                : "bg-[#081216] border-cyan-400/45 text-white"
            }`}
          >
            {statusBanner.text}
          </span>
        )}
      </div>

      {/* MODE 3: Interactive AcroForm Filler (#13) */}
      {workspaceMode === "forms" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-cyan-400" />
              Interactive Form Filler
            </h2>
            <p className="text-xs text-white/55">
              Detects AcroForm inputs, checkboxes, dropdowns, and radio groups natively in browser memory via <code className="text-cyan-300">pdf-lib</code>.
            </p>

            <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-white/25 hover:border-cyan-400 text-xs text-white flex items-center justify-center gap-2 cursor-pointer transition-colors">
              <FilePlus2 className="w-4 h-4 text-cyan-400" />
              <span>{formFileName ? `Change Form (${formFileName})` : "Upload Fillable PDF"}</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const bytes = new Uint8Array(await file.arrayBuffer());
                  await inspectPdfForForms(bytes, file.name);
                  e.target.value = "";
                }}
              />
            </label>

            {hasSourceDocs && (
              <button
                type="button"
                onClick={() => {
                  const firstDoc = Array.from(sourceDocsRef.current.values())[0];
                  if (firstDoc) void inspectPdfForForms(firstDoc.bytes, firstDoc.name);
                }}
                className="w-full py-2 px-3 rounded-xl text-xs font-medium bg-white/5 border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors"
              >
                Load Active Editor PDF
              </button>
            )}

            <label className="flex items-center justify-between text-xs text-white/80 cursor-pointer pt-2 border-t border-white/10">
              <span>Flatten Fields (Lock for Print/Share)</span>
              <input
                type="checkbox"
                checked={flattenForm}
                onChange={(e) => setFlattenForm(e.target.checked)}
                className="w-4 h-4 accent-cyan-400 rounded"
              />
            </label>

            <button
              type="button"
              onClick={handleSaveFilledForm}
              disabled={!formPdfBytes || formFields.length === 0 || Boolean(busyLabel)}
              className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Save Filled PDF
            </button>
          </div>

          <div className="lg:col-span-8 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            {formFields.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-cyan-400/70 mx-auto" />
                <p className="text-sm font-medium text-white">
                  {formPdfBytes
                    ? "No AcroForm fields found inside this PDF"
                    : "Upload a fillable PDF form to inspect and edit its fields"}
                </p>
                <p className="text-xs text-white/50">
                  Flat scanned PDFs without form dictionaries can still be filled using the Text & Signature tools in the PDF Editor tab or parsed via Local OCR.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300 font-mono">
                    {formFields.length} Detected Form Fields
                  </h3>
                  <span className="text-xs text-white/45">{formFileName}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {formFields.map((field) => {
                    const currentVal = formValues[field.name];
                    return (
                      <div
                        key={field.name}
                        className="bg-black border border-white/15 rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-medium text-white truncate">
                            {field.name}
                          </label>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/5 border border-white/15 text-cyan-300">
                            {field.kind}
                          </span>
                        </div>

                        {field.kind === "checkbox" ? (
                          <label className="flex items-center gap-2 text-xs text-white/80 cursor-pointer pt-1">
                            <input
                              type="checkbox"
                              disabled={field.readOnly}
                              checked={Boolean(currentVal)}
                              onChange={(e) =>
                                setFormValues((prev) => ({
                                  ...prev,
                                  [field.name]: e.target.checked,
                                }))
                              }
                              className="w-4 h-4 accent-cyan-400"
                            />
                            <span>{Boolean(currentVal) ? "Checked" : "Unchecked"}</span>
                          </label>
                        ) : field.kind === "dropdown" ||
                          field.kind === "radio" ||
                          field.kind === "optionlist" ? (
                          <select
                            disabled={field.readOnly}
                            value={String(currentVal ?? "")}
                            onChange={(e) =>
                              setFormValues((prev) => ({
                                ...prev,
                                [field.name]: e.target.value,
                              }))
                            }
                            className="w-full bg-[#060606] border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                          >
                            <option value="">-- Select --</option>
                            {(field.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : field.multiline ? (
                          <textarea
                            rows={2}
                            disabled={field.readOnly}
                            value={String(currentVal ?? "")}
                            onChange={(e) =>
                              setFormValues((prev) => ({
                                ...prev,
                                [field.name]: e.target.value,
                              }))
                            }
                            className="w-full bg-[#060606] border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                          />
                        ) : (
                          <input
                            type="text"
                            disabled={field.readOnly}
                            value={String(currentVal ?? "")}
                            onChange={(e) =>
                              setFormValues((prev) => ({
                                ...prev,
                                [field.name]: e.target.value,
                              }))
                            }
                            className="w-full bg-[#060606] border border-white/20 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : workspaceMode === "diff" ? (
        /* MODE 4: Side-by-Side PDF Visual & Word Diff (#14) */
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase text-white/60">
                  Document A (Original / Baseline)
                </span>
                {diffFileA && (
                  <span className="text-xs font-mono text-cyan-300 truncate max-w-[180px]">
                    {diffFileA.name}
                  </span>
                )}
              </div>
              <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-white/25 hover:border-cyan-400 text-xs text-white flex items-center justify-center gap-2 cursor-pointer">
                <FilePlus2 className="w-4 h-4 text-cyan-400" />
                <span>{diffFileA ? "Replace PDF A" : "Select Baseline PDF A"}</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    const nextA = { name: file.name, bytes };
                    setDiffFileA(nextA);
                    setDiffPageIndex(0);
                    if (diffFileB) void runPdfDiffComparison(nextA, diffFileB, 0);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>

            <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase text-white/60">
                  Document B (Revised / Updated)
                </span>
                {diffFileB && (
                  <span className="text-xs font-mono text-cyan-300 truncate max-w-[180px]">
                    {diffFileB.name}
                  </span>
                )}
              </div>
              <label className="w-full py-2.5 px-3 rounded-xl border border-dashed border-white/25 hover:border-cyan-400 text-xs text-white flex items-center justify-center gap-2 cursor-pointer">
                <FilePlus2 className="w-4 h-4 text-cyan-400" />
                <span>{diffFileB ? "Replace PDF B" : "Select Revised PDF B"}</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    const nextB = { name: file.name, bytes };
                    setDiffFileB(nextB);
                    setDiffPageIndex(0);
                    if (diffFileA) void runPdfDiffComparison(diffFileA, nextB, 0);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          {diffFileA && diffFileB && (
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 flex-wrap text-xs">
                  <span className="font-semibold text-white">
                    Page {diffPageIndex + 1} of {Math.max(1, diffPageCount)}
                  </span>
                  {diffChangedPercent !== null && (
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-400/15 border border-cyan-400/40 font-mono text-cyan-300">
                      Visual Pixel Delta: {diffChangedPercent}%
                    </span>
                  )}
                  {diffWordResult && (
                    <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 font-mono text-white">
                      Word Match: {diffWordResult.similarityPercent}% (+
                      {diffWordResult.addedCount} / -{diffWordResult.removedCount})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={diffPageIndex <= 0 || Boolean(busyLabel)}
                    onClick={() => {
                      const next = Math.max(0, diffPageIndex - 1);
                      setDiffPageIndex(next);
                      void runPdfDiffComparison(diffFileA, diffFileB, next);
                    }}
                    className="p-1.5 rounded-lg border border-white/15 text-white/75 hover:border-cyan-400 disabled:opacity-35"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={diffPageIndex >= diffPageCount - 1 || Boolean(busyLabel)}
                    onClick={() => {
                      const next = Math.min(diffPageCount - 1, diffPageIndex + 1);
                      setDiffPageIndex(next);
                      void runPdfDiffComparison(diffFileA, diffFileB, next);
                    }}
                    className="p-1.5 rounded-lg border border-white/15 text-white/75 hover:border-cyan-400 disabled:opacity-35"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Visual Side-by-Side + Cyan Pixel Diff Map */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {diffLeftUrl && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-mono text-white/55">
                      PDF A (Baseline)
                    </span>
                    <div className="bg-black border border-white/15 rounded-xl p-2 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={diffLeftUrl}
                        alt="PDF A page"
                        className="max-h-[420px] w-auto object-contain rounded"
                      />
                    </div>
                  </div>
                )}
                {diffRightUrl && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-mono text-white/55">
                      PDF B (Revised)
                    </span>
                    <div className="bg-black border border-white/15 rounded-xl p-2 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={diffRightUrl}
                        alt="PDF B page"
                        className="max-h-[420px] w-auto object-contain rounded"
                      />
                    </div>
                  </div>
                )}
                {diffOverlayUrl && (
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-mono text-cyan-300">
                      Cyan Pixel Diff Map
                    </span>
                    <div className="bg-black border border-cyan-400/40 rounded-xl p-2 flex justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={diffOverlayUrl}
                        alt="Pixel diff map"
                        className="max-h-[420px] w-auto object-contain rounded"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Word-by-Word Text Diff */}
              {diffWordResult && (
                <div className="bg-black border border-white/15 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                      Extracted Text & Word-by-Word Diff
                    </span>
                    <span className="text-white/50 font-mono">
                      Cyan highlight = Added • Strikethrough = Removed
                    </span>
                  </div>
                  <div className="max-h-60 overflow-y-auto text-xs leading-relaxed font-mono text-white/80 space-x-1">
                    {diffWordResult.tokens.length === 0 ? (
                      <span className="text-white/45">
                        No selectable text detected on this page (scan/bitmap — rely on Cyan Pixel Diff Map above or run Local OCR).
                      </span>
                    ) : (
                      diffWordResult.tokens.map((tok, i) =>
                        tok.type === "equal" ? (
                          <span key={i}>{tok.text} </span>
                        ) : tok.type === "added" ? (
                          <span
                            key={i}
                            className="bg-cyan-400/25 border border-cyan-400/50 text-cyan-200 px-1 rounded"
                          >
                            {tok.text}{" "}
                          </span>
                        ) : (
                          <span
                            key={i}
                            className="bg-white/10 border border-white/25 text-white/55 line-through px-1 rounded"
                          >
                            {tok.text}{" "}
                          </span>
                        )
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      ) : workspaceMode === "pii-redact" ? (
        /* MODE 5: Automated PII & Compliance Redactor (Feature #6) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-cyan-400" />
              Automated PII Detection
            </h2>
            <p className="text-xs text-white/55">
              Scans PDF text coordinates locally for emails, phone numbers, Luhn-checked cards, SSNs, PAN, Aadhaar, and IBANs, then burns irreversible black boxes onto redacted pages.
            </p>

            <div className="space-y-2 pt-1 border-t border-white/10">
              {(Object.keys(PII_CATEGORY_LABELS) as PiiCategory[]).map((cat) => (
                <label
                  key={cat}
                  className="flex items-center justify-between text-xs text-white/80 cursor-pointer"
                >
                  <span>{PII_CATEGORY_LABELS[cat]}</span>
                  <input
                    type="checkbox"
                    checked={piiCategories.has(cat)}
                    onChange={(e) => {
                      setPiiCategories((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(cat);
                        else next.delete(cat);
                        return next;
                      });
                    }}
                    className="w-4 h-4 accent-cyan-400 rounded"
                  />
                </label>
              ))}
            </div>

            {pages.length === 0 && (
              <p className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 rounded-xl p-3">
                Load a PDF first in the &ldquo;PDF Editor &amp; Pages&rdquo; tab (or upload one there), then click Scan.
              </p>
            )}

            <button
              type="button"
              disabled={pages.length === 0 || Boolean(busyLabel)}
              onClick={handleScanPdfForPii}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 disabled:opacity-35"
            >
              Scan {pages.length} Page(s) for PII
            </button>

            <button
              type="button"
              disabled={piiHits.filter((h) => h.selected).length === 0 || Boolean(busyLabel)}
              onClick={handleApplyAndBurnPiiRedactions}
              className="w-full py-3 px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Burn-In {piiHits.filter((h) => h.selected).length} Redaction(s) &amp; Export PDF
            </button>
          </div>

          <div className="lg:col-span-8 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Detected Sensitive Tokens ({piiHits.length})
            </h3>
            {piiHits.length === 0 ? (
              <div className="py-12 text-center text-xs text-white/50">
                Click &ldquo;Scan Page(s) for PII&rdquo; to inspect emails, IDs, cards, and phone numbers locally.
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {piiHits.map((hit, idx) => (
                  <label
                    key={`${hit.pageIdx}-${hit.box.id}-${idx}`}
                    className="flex items-center justify-between gap-3 bg-black border border-white/15 rounded-xl px-3.5 py-2.5 text-xs cursor-pointer hover:border-cyan-400/40"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={hit.selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setPiiHits((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx ? { ...row, selected: checked } : row
                            )
                          );
                        }}
                        className="w-4 h-4 accent-cyan-400 rounded shrink-0"
                      />
                      <span className="px-2 py-0.5 rounded bg-cyan-400/15 border border-cyan-400/35 text-cyan-300 font-mono text-[10px] uppercase shrink-0">
                        {hit.box.category}
                      </span>
                      <span className="font-mono text-white truncate">
                        {hit.box.matchedText}
                      </span>
                    </div>
                    <span className="text-white/50 font-mono shrink-0">
                      Page {hit.pageIdx + 1}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : workspaceMode === "images-to-pdf" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
              Document Layout
            </h2>

            <div className="space-y-2">
              <label className="text-xs text-white/65 block">Page Size</label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: "a4", label: "A4" },
                    { id: "letter", label: "US Letter" },
                    { id: "fit", label: "Fit Image" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setImgPageSize(s.id)}
                    className={`py-2 rounded-lg text-xs font-mono border ${
                      imgPageSize === s.id
                        ? "bg-cyan-400 text-black border-cyan-400 font-semibold"
                        : "bg-black border-white/15 text-white/65 hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {imgPageSize !== "fit" && (
              <div className="space-y-2">
                <label className="text-xs text-white/65 block">
                  Orientation
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(["portrait", "landscape"] as const).map((o) => (
                    <button
                      key={o}
                      onClick={() => setImgOrientation(o)}
                      className={`py-2 rounded-lg text-xs font-mono capitalize border ${
                        imgOrientation === o
                          ? "bg-cyan-400/15 border-cyan-400/50 text-cyan-300"
                          : "bg-black border-white/15 text-white/60 hover:text-white"
                      }`}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-white/65">Page Margin</span>
                <span className="font-mono text-cyan-300">{imgMarginPt} pt</span>
              </div>
              <input
                type="range"
                min={0}
                max={72}
                step={8}
                value={imgMarginPt}
                onChange={(e) => setImgMarginPt(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
            </div>

            <button
              onClick={handleBuildImagesToPdf}
              disabled={imgCards.length === 0 || Boolean(busyLabel)}
              className="w-full py-3 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 shadow-[0_0_24px_rgba(34,211,238,0.25)] disabled:opacity-35 flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Export {imgCards.length || ""} Image
              {imgCards.length === 1 ? "" : "s"} as PDF
            </button>
          </div>

          <div className="lg:col-span-8 space-y-4">
            <DropzoneCard
              onFilesAccepted={(files) => {
                const next = files.map((f) => ({
                  id: uid("imgpdf"),
                  file: f,
                  previewUrl: createUrl(f),
                }));
                setImgCards((prev) => [...prev, ...next]);
              }}
              accept={{
                "image/png": [".png"],
                "image/jpeg": [".jpg", ".jpeg"],
                "image/webp": [".webp"],
              }}
              multiple
              compact={imgCards.length > 0}
              accent="cyan"
              title="Drop images to compile into a multi-page PDF"
              subtitle="Supports PNG, JPEG, and WebP with custom A4/Letter/Fit sizing"
              formatBadges={["PNG", "JPG", "WEBP"]}
            />

            {imgCards.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {imgCards.map((card, i) => (
                  <div
                    key={card.id}
                    className="bg-[#060606] border border-white/15 rounded-xl p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-white/65">
                      <span>Page {i + 1}</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            if (i === 0) return;
                            setImgCards((prev) => {
                              const c = [...prev];
                              [c[i - 1], c[i]] = [c[i], c[i - 1]];
                              return c;
                            });
                          }}
                          disabled={i === 0}
                          className="p-0.5 hover:text-cyan-300 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            if (i === imgCards.length - 1) return;
                            setImgCards((prev) => {
                              const c = [...prev];
                              [c[i + 1], c[i]] = [c[i], c[i + 1]];
                              return c;
                            });
                          }}
                          disabled={i === imgCards.length - 1}
                          className="p-0.5 hover:text-cyan-300 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            revokeUrl(card.previewUrl);
                            setImgCards((prev) =>
                              prev.filter((x) => x.id !== card.id)
                            );
                          }}
                          className="p-0.5 text-white/45 hover:text-white"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.previewUrl}
                      alt={card.file.name}
                      className="w-full h-32 object-contain bg-black rounded-lg border border-white/10"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : pages.length === 0 ? (
        <DropzoneCard
          onFilesAccepted={handlePdfFilesAccepted}
          accept={{ "application/pdf": [".pdf"] }}
          multiple
          maxSizeBytes={150 * 1024 * 1024}
          limitNote="Up to 150 MB per PDF · 100% local in-browser processing"
          accent="cyan"
          title="Drop one or multiple PDFs to edit, merge, sign, or split"
          subtitle="Drop multiple PDFs together to merge them instantly into a single interactive page timeline"
          formatBadges={[
            "PDF VIEWER",
            "MERGE",
            "SPLIT",
            "ANNOTATE",
            "SIGN",
            "REDACT",
            "COMPRESS",
          ]}
        />
      ) : (
        /* Active PDF Editor Workspace */
        <div className="space-y-4">
          {/* Top Annotation & Page Action Toolbar */}
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: "select", label: "Select / Move", icon: MousePointer },
                  { id: "text", label: "Add Text", icon: Type },
                  { id: "draw", label: "Draw Ink", icon: PenTool },
                  { id: "highlight", label: "Highlight", icon: Highlighter },
                  { id: "redact", label: "Redact", icon: EyeOff },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tool === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTool(t.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                      active
                        ? "bg-cyan-400 text-black font-semibold"
                        : "text-white/75 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}

              {/* Insert Image Button */}
              <label className="px-3 py-1.5 rounded-lg text-xs font-medium text-white/75 hover:bg-white/[0.06] hover:text-white flex items-center gap-1.5 cursor-pointer">
                <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                Insert Image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleInsertImageOverlay}
                  className="hidden"
                />
              </label>

              {/* Digital Signature Stamp */}
              <button
                onClick={() => setShowSignatureModal(true)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 flex items-center gap-1.5 transition-colors"
              >
                <FileSignature className="w-3.5 h-3.5 text-black" />
                Sign
              </button>

              <button
                onClick={undoLastAnnotation}
                disabled={!currentPage || currentPage.annotations.length === 0}
                title="Undo last overlay on current page"
                className="p-1.5 rounded-lg text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-30"
              >
                <Undo2 className="w-4 h-4" />
              </button>
            </div>

            {/* Right Toolbar: Merge PDF + Zoom + Clear */}
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400/15 text-cyan-300 border border-cyan-400/40 hover:bg-cyan-400/25 flex items-center gap-1.5 cursor-pointer">
                <FilePlus2 className="w-3.5 h-3.5" />
                Merge PDF
                <input
                  type="file"
                  accept="application/pdf"
                  multiple
                  onChange={(e) => {
                    const list = e.target.files
                      ? Array.from(e.target.files)
                      : [];
                    e.target.value = "";
                    handlePdfFilesAccepted(list);
                  }}
                  className="hidden"
                />
              </label>

              <div className="flex items-center bg-black border border-white/15 rounded-lg px-1">
                <button
                  onClick={() => setZoom((z) => Math.max(60, z - 15))}
                  className="p-1.5 text-white/60 hover:text-cyan-300"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono px-1.5 text-white">
                  {zoom}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(180, z + 15))}
                  className="p-1.5 text-white/60 hover:text-cyan-300"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                onClick={() => {
                  sourceDocsRef.current.forEach((doc) => {
                    disposePdfDocumentProxy(doc.proxy).catch(() => undefined);
                  });
                  sourceDocsRef.current.clear();
                  revokeAll();
                  setTotalInputBytes(0);
                  setHasSourceDocs(false);
                  setPages([]);
                  setThumbUrls({});
                  setMainPageUrl(null);
                  setSelectedPageIdx(0);
                  setSelectedAnnId(null);
                  setDraftBox(null);
                  setDraftStroke([]);
                  setPiiHits([]);
                  setStatusBanner(null);
                  setBusyLabel(null);
                  setDiffLeftUrl(null);
                  setDiffRightUrl(null);
                  setDiffOverlayUrl(null);
                  setDiffChangedPercent(null);
                  setDiffWordResult(null);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs text-white/55 hover:text-white hover:bg-white/10"
              >
                Close PDF
              </button>
            </div>
          </div>

          {/* Contextual Tool Property Strip */}
          {(tool === "text" ||
            tool === "draw" ||
            tool === "highlight" ||
            selectedAnnotation) && (
            <div className="bg-[#060606] border border-white/15 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              {(tool === "text" || selectedAnnotation?.kind === "text") && (
                <div className="flex flex-wrap items-center gap-3">
                  {selectedAnnotation?.kind === "text" && (
                    <input
                      type="text"
                      value={selectedAnnotation.text}
                      onChange={(e) =>
                        updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                          a.kind === "text" ? { ...a, text: e.target.value } : a
                        )
                      }
                      className="bg-black border border-cyan-400/50 rounded-lg px-2.5 py-1 text-xs text-white w-full sm:w-64 focus:outline-none"
                    />
                  )}
                  <select
                    value={
                      selectedAnnotation?.kind === "text"
                        ? selectedAnnotation.fontFamily
                        : fontFamily
                    }
                    onChange={(e) => {
                      const fam = e.target.value as PdfFontFamily;
                      setFontFamily(fam);
                      if (selectedAnnotation?.kind === "text") {
                        updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                          a.kind === "text" ? { ...a, fontFamily: fam } : a
                        );
                      }
                    }}
                    className="bg-black border border-white/15 rounded-lg px-2 py-1 text-xs text-white"
                  >
                    <option value="helvetica">Helvetica (Sans)</option>
                    <option value="times">Times Roman (Serif)</option>
                    <option value="courier">Courier (Mono)</option>
                  </select>

                  <input
                    type="number"
                    min={8}
                    max={72}
                    value={
                      selectedAnnotation?.kind === "text"
                        ? selectedAnnotation.fontSize
                        : fontSize
                    }
                    onChange={(e) => {
                      const sz = Math.max(8, Number(e.target.value));
                      setFontSize(sz);
                      if (selectedAnnotation?.kind === "text") {
                        updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                          a.kind === "text" ? { ...a, fontSize: sz } : a
                        );
                      }
                    }}
                    className="w-16 bg-black border border-white/15 rounded-lg px-2 py-1 font-mono text-white"
                  />

                  <button
                    onClick={() => {
                      const next =
                        selectedAnnotation?.kind === "text"
                          ? !selectedAnnotation.bold
                          : !fontBold;
                      setFontBold(next);
                      if (selectedAnnotation?.kind === "text") {
                        updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                          a.kind === "text" ? { ...a, bold: next } : a
                        );
                      }
                    }}
                    className={`px-2.5 py-1 rounded font-bold border ${
                      (
                        selectedAnnotation?.kind === "text"
                          ? selectedAnnotation.bold
                          : fontBold
                      )
                        ? "bg-cyan-400 text-black border-cyan-400"
                        : "bg-black border-white/15 text-white/65"
                    }`}
                  >
                    B
                  </button>

                  <input
                    type="color"
                    value={
                      selectedAnnotation?.kind === "text"
                        ? selectedAnnotation.color
                        : textColor
                    }
                    onChange={(e) => {
                      setTextColor(e.target.value);
                      if (selectedAnnotation?.kind === "text") {
                        updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                          a.kind === "text"
                            ? { ...a, color: e.target.value }
                            : a
                        );
                      }
                    }}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent"
                  />
                </div>
              )}

              {tool === "draw" && (
                <div className="flex items-center gap-3">
                  <span className="text-white/65">Pen Color</span>
                  <input
                    type="color"
                    value={drawColor}
                    onChange={(e) => setDrawColor(e.target.value)}
                    className="w-7 h-7 rounded cursor-pointer bg-transparent"
                  />
                  <span className="text-white/65">Thickness</span>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value))}
                    className="w-28 accent-cyan-400"
                  />
                </div>
              )}

              {tool === "highlight" && (
                <div className="flex items-center gap-2">
                  <span className="text-white/65">Highlighter Swatch:</span>
                  {["#22d3ee", "#67e8f9", "#a5f3fc", "#e2e8f0"].map((sw) => (
                    <button
                      key={sw}
                      onClick={() => setHighlightColor(sw)}
                      className={`w-6 h-6 rounded-full border-2 ${
                        highlightColor === sw
                          ? "border-cyan-400 scale-110"
                          : "border-white/25"
                      }`}
                      style={{ backgroundColor: sw }}
                    />
                  ))}
                </div>
              )}

              {(selectedAnnotation?.kind === "image" ||
                selectedAnnotation?.kind === "signature") && (
                <div className="flex items-center gap-3">
                  <span className="text-white/65">Overlay Size:</span>
                  <input
                    type="range"
                    min={8}
                    max={85}
                    value={Math.round(selectedAnnotation.nw * 100)}
                    onChange={(e) => {
                      const nextW = Number(e.target.value) / 100;
                      const ratio =
                        selectedAnnotation.nh /
                        Math.max(0.02, selectedAnnotation.nw);
                      updateCurrentAnnotation(selectedAnnotation.id, (a) =>
                        a.kind === "image" || a.kind === "signature"
                          ? { ...a, nw: nextW, nh: Math.min(0.95, nextW * ratio) }
                          : a
                      );
                    }}
                    className="w-36 accent-cyan-400"
                  />
                </div>
              )}

              {selectedAnnotation && (
                <button
                  onClick={() => removeAnnotation(selectedAnnotation.id)}
                  className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/20 text-white hover:border-cyan-400 hover:text-cyan-300 flex items-center gap-1 ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Selected Overlay
                </button>
              )}
            </div>
          )}

          {/* 3-Column Editor Layout (Horizontal page strip on mobile/laptop, 3-col on xl) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Thumbnail Sidebar */}
            <div className="lg:col-span-12 xl:col-span-3 bg-[#060606] border border-white/10 rounded-2xl p-3 xl:max-h-[72vh] xl:overflow-y-auto space-y-2.5">
              <div className="flex items-center justify-between px-1 pb-1 border-b border-white/10 text-xs font-mono text-white/55">
                <span>PAGES ({pages.length})</span>
                <span className="hidden xl:inline">Drag to reorder</span>
                <span className="xl:hidden">Scroll or drag</span>
              </div>

              <div className="flex flex-row xl:flex-col gap-2.5 overflow-x-auto xl:overflow-x-visible pb-1 xl:pb-0">
              {pages.map((p, idx) => {
                const isSelected = idx === selectedPageIdx;
                return (
                  <div
                    key={p.id}
                    draggable
                    onDragStart={() => setDragPageIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragPageIdx !== null && dragPageIdx !== idx) {
                        movePage(dragPageIdx, idx);
                      }
                      setDragPageIdx(null);
                    }}
                    onClick={() => setSelectedPageIdx(idx)}
                    className={`w-48 shrink-0 xl:w-full rounded-xl p-2 border transition-all cursor-pointer ${
                      isSelected
                        ? "bg-[#091114] border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.12)]"
                        : "bg-black border-white/10 hover:border-white/30"
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-mono text-white/60 mb-1.5 gap-1">
                      <span className="flex items-center gap-1 text-white font-semibold shrink-0">
                        <GripVertical className="w-3.5 h-3.5 text-white/35 hidden xl:inline" />
                        P{idx + 1}
                      </span>
                      <div
                        className="flex items-center gap-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          onClick={() => movePage(idx, idx - 1)}
                          disabled={idx === 0}
                          title="Move page earlier"
                          aria-label="Move page earlier"
                          className="p-1 rounded hover:bg-white/10 hover:text-cyan-300 disabled:opacity-25"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => movePage(idx, idx + 1)}
                          disabled={idx === pages.length - 1}
                          title="Move page later"
                          aria-label="Move page later"
                          className="p-1 rounded hover:bg-white/10 hover:text-cyan-300 disabled:opacity-25"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => rotatePage(idx, -90)}
                          title="Rotate 90° CCW"
                          aria-label="Rotate counterclockwise"
                          className="p-1 rounded hover:bg-white/10 hover:text-cyan-300"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => rotatePage(idx, 90)}
                          title="Rotate 90° CW"
                          aria-label="Rotate clockwise"
                          className="p-1 rounded hover:bg-white/10 hover:text-cyan-300"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deletePage(idx)}
                          title="Delete page"
                          aria-label="Delete page"
                          className="p-1 rounded hover:bg-white/10 text-white/45 hover:text-white"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {thumbUrls[p.id] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={thumbUrls[p.id]}
                        alt={`Page ${idx + 1}`}
                        className="w-full h-24 xl:h-36 object-contain bg-black rounded border border-white/10"
                      />
                    )}

                    <div className="mt-1.5 flex items-center justify-between text-xs text-white/45 truncate">
                      <span className="truncate">{p.sourceDocName}</span>
                      {p.annotations.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-cyan-400/15 text-cyan-300 border border-cyan-400/35 font-mono">
                          {p.annotations.length} edit
                          {p.annotations.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
              </div>
            </div>

            {/* Center Interactive WYSIWYG Page Canvas */}
            <div className="lg:col-span-8 xl:col-span-6 bg-black border border-white/15 rounded-2xl p-2.5 sm:p-4 max-h-[65vh] lg:max-h-[72vh] overflow-auto block">
              {mainPageUrl && currentPage ? (
                <div
                  ref={pageContainerRef}
                  onPointerDown={handleOverlayPointerDown}
                  onPointerMove={handleOverlayPointerMove}
                  onPointerUp={handleOverlayPointerUp}
                  style={{ width: `${zoom}%`, maxWidth: "820px" }}
                  className={`relative mx-auto select-none shadow-2xl border border-white/25 bg-white ${
                    tool !== "select" || draggingAnn ? "touch-none" : ""
                  } ${
                    tool === "text"
                      ? "cursor-text"
                      : tool === "select"
                        ? "cursor-default"
                        : "cursor-crosshair"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mainPageUrl}
                    alt="Active PDF Page"
                    draggable={false}
                    className="w-full h-auto block pointer-events-none"
                  />

                  {/* SVG Layer for Freehand Ink Drawings */}
                  <svg
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  >
                    {currentPage.annotations
                      .filter((a) => a.kind === "draw")
                      .map((ann) => (
                        <polyline
                          key={ann.id}
                          fill="none"
                          stroke={ann.color}
                          strokeWidth={ann.strokeWidth * 2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={ann.points
                            .map((pt) => `${pt.nx * 1000},${pt.ny * 1000}`)
                            .join(" ")}
                        />
                      ))}
                    {draftStroke.length > 1 && (
                      <polyline
                        fill="none"
                        stroke={drawColor}
                        strokeWidth={strokeWidth * 2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={draftStroke
                          .map((pt) => `${pt.nx * 1000},${pt.ny * 1000}`)
                          .join(" ")}
                      />
                    )}
                  </svg>

                  {/* Interactive Overlays */}
                  {currentPage.annotations.map((ann) => {
                    if (ann.kind === "draw") return null;
                    const isSel = ann.id === selectedAnnId;

                    if (ann.kind === "highlight" || ann.kind === "redact") {
                      return (
                        <div
                          key={ann.id}
                          onPointerDown={(e) => startDragAnnotation(e, ann)}
                          style={{
                            left: `${ann.nx * 100}%`,
                            top: `${ann.ny * 100}%`,
                            width: `${ann.nw * 100}%`,
                            height: `${ann.nh * 100}%`,
                            backgroundColor:
                              ann.kind === "redact" ? "#000000" : ann.color,
                            opacity: ann.kind === "redact" ? 1 : 0.36,
                          }}
                          className={`absolute cursor-move touch-none ${
                            isSel ? "ring-2 ring-cyan-400" : ""
                          } ${
                            ann.kind === "redact"
                              ? "border border-cyan-400/80"
                              : ""
                          }`}
                        />
                      );
                    }

                    if (ann.kind === "text") {
                      return (
                        <div
                          key={ann.id}
                          onPointerDown={(e) => startDragAnnotation(e, ann)}
                          style={{
                            left: `${ann.nx * 100}%`,
                            top: `${ann.ny * 100}%`,
                            color: ann.color,
                            fontSize: `${Math.max(10, ann.fontSize * (zoom / 100))}px`,
                            fontWeight: ann.bold ? 700 : 400,
                            fontFamily:
                              ann.fontFamily === "times"
                                ? "Georgia, serif"
                                : ann.fontFamily === "courier"
                                  ? "monospace"
                                  : "sans-serif",
                          }}
                          className={`absolute cursor-move touch-none whitespace-pre px-1 rounded ${
                            isSel
                              ? "ring-2 ring-cyan-500 bg-cyan-400/15"
                              : "hover:ring-1 hover:ring-cyan-400"
                          }`}
                        >
                          {ann.text}
                        </div>
                      );
                    }

                    if (ann.kind === "image" || ann.kind === "signature") {
                      return (
                        <div
                          key={ann.id}
                          onPointerDown={(e) => startDragAnnotation(e, ann)}
                          style={{
                            left: `${ann.nx * 100}%`,
                            top: `${ann.ny * 100}%`,
                            width: `${ann.nw * 100}%`,
                            height: `${ann.nh * 100}%`,
                          }}
                          className={`absolute cursor-move touch-none ${
                            isSel
                              ? "ring-2 ring-cyan-500"
                              : "hover:ring-1 hover:ring-cyan-400"
                          }`}
                        >
                          {ann.previewUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={ann.previewUrl}
                              alt={ann.kind}
                              draggable={false}
                              className="w-full h-full object-contain pointer-events-none"
                            />
                          )}
                        </div>
                      );
                    }
                    return null;
                  })}

                  {/* Live Draft Box for Highlight / Redact */}
                  {draftBox && (
                    <div
                      style={{
                        left: `${Math.min(draftBox.startX, draftBox.curX) * 100}%`,
                        top: `${Math.min(draftBox.startY, draftBox.curY) * 100}%`,
                        width: `${Math.abs(draftBox.curX - draftBox.startX) * 100}%`,
                        height: `${Math.abs(draftBox.curY - draftBox.startY) * 100}%`,
                        backgroundColor:
                          tool === "redact" ? "#000000" : highlightColor,
                        opacity: tool === "redact" ? 0.92 : 0.38,
                      }}
                      className="absolute border border-dashed border-cyan-400 pointer-events-none"
                    />
                  )}
                </div>
              ) : (
                <div className="py-24 flex items-center gap-2 text-white/55">
                  <Loader2 className="w-5 h-5 animate-spin text-cyan-400" />
                  <span>Rendering crisp PDF page...</span>
                </div>
              )}
            </div>

            {/* Right Export, Split, Compress & Convert Panel */}
            <div className="lg:col-span-4 xl:col-span-3 space-y-4">
              {/* 1. Save Edited / Merged PDF */}
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
                  Export Edited PDF
                </h3>

                <label className="flex items-start gap-2 text-xs text-white/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={flattenRedactions}
                    onChange={(e) => setFlattenRedactions(e.target.checked)}
                    className="mt-0.5 accent-cyan-400 rounded"
                  />
                  <span>
                    Flatten & burn-in redacted pages (destroys selectable text beneath blackout boxes)
                  </span>
                </label>

                <button
                  onClick={handleExportPdf}
                  disabled={Boolean(busyLabel)}
                  className="w-full py-2.5 px-3 rounded-xl font-semibold text-xs bg-cyan-400 text-black hover:bg-cyan-300 shadow-[0_0_20px_rgba(34,211,238,0.22)] transition-all flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download Edited PDF
                </button>
              </div>

              {/* 2. Split / Extract Page Ranges */}
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                  Split & Extract Pages
                </h3>
                <input
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  placeholder="e.g. 1-3, 5"
                  className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={handleExtractRange}
                    disabled={Boolean(busyLabel)}
                    className="py-2 px-2 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors"
                  >
                    Extract Range
                  </button>
                  <button
                    onClick={handleSplitAllZip}
                    disabled={Boolean(busyLabel)}
                    className="py-2 px-2 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 transition-colors"
                  >
                    Split All (.zip)
                  </button>
                </div>
              </div>

              {/* 3. Compress PDF */}
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Minimize2 className="w-3.5 h-3.5 text-cyan-400" />
                  Compress PDF
                </h3>
                <select
                  value={compressLevel}
                  onChange={(e) =>
                    setCompressLevel(
                      e.target.value as
                        | "lossless"
                        | "vector-safe"
                        | "medium"
                        | "extreme"
                        | "budget"
                    )
                  }
                  className="w-full bg-black border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                >
                  <option value="vector-safe">Vector-Safe Image Recompress (Selectable Text)</option>
                  <option value="lossless">Lossless Stream &amp; Metadata Strip</option>
                  <option value="medium">Medium Compression (135 DPI)</option>
                  <option value="extreme">Extreme Shrink (96 DPI)</option>
                  <option value="budget">Fit Under Target Size (MB)</option>
                </select>
                {compressLevel === "budget" && (
                  <div className="flex items-center justify-between gap-2 bg-black border border-cyan-400/30 rounded-lg px-2.5 py-1.5 text-xs">
                    <span className="text-white/65">Max MB</span>
                    <input
                      type="number"
                      min={0.1}
                      max={100}
                      step={0.5}
                      value={targetPdfBudgetMb}
                      onChange={(e) =>
                        setTargetPdfBudgetMb(
                          Math.max(0.1, Number(e.target.value) || 2)
                        )
                      }
                      className="w-20 bg-[#060606] border border-white/20 rounded px-2 py-0.5 font-mono text-cyan-300 text-right"
                    />
                  </div>
                )}
                <button
                  onClick={handleCompressPdf}
                  disabled={Boolean(busyLabel)}
                  className="w-full py-2 rounded-lg text-xs font-semibold bg-cyan-400/15 border border-cyan-400/45 text-cyan-300 hover:bg-cyan-400 hover:text-black transition-colors"
                >
                  Compress & Download
                </button>
              </div>

              {/* 4. PDF -> Images (PNG / JPG) */}
              <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-1.5">
                  <Images className="w-3.5 h-3.5 text-cyan-400" />
                  PDF → Images
                </h3>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={pdfToImgFormat}
                    onChange={(e) =>
                      setPdfToImgFormat(e.target.value as "png" | "jpeg")
                    }
                    className="bg-black border border-white/15 rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                  >
                    <option value="png">PNG</option>
                    <option value="jpeg">JPG</option>
                  </select>
                  <select
                    value={pdfToImgScale}
                    onChange={(e) => setPdfToImgScale(Number(e.target.value))}
                    className="bg-black border border-white/15 rounded-lg px-2 py-1.5 text-xs font-mono text-white"
                  >
                    <option value={1}>1x (72 DPI)</option>
                    <option value={2}>2x (144 DPI)</option>
                    <option value={3}>3x (216 DPI)</option>
                  </select>
                </div>
                <button
                  onClick={handleExportPdfToImages}
                  disabled={Boolean(busyLabel)}
                  className="w-full py-2 rounded-lg text-xs font-semibold bg-white/5 border border-white/20 text-white hover:border-cyan-400 hover:text-cyan-300 transition-colors"
                >
                  Export Pages as {pdfToImgFormat.toUpperCase()}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showSignatureModal && (
        <SignatureModal
          onClose={() => setShowSignatureModal(false)}
          onConfirm={handleConfirmSignature}
        />
      )}
    </div>
  );
}
