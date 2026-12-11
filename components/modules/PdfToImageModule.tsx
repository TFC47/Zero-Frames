"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  Archive,
  CheckSquare,
  Download,
  Eye,
  FileImage,
  Loader2,
  Play,
  Sliders,
  Square,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import { useObjectUrls } from "@/lib/memory/objectUrlManager";
import {
  disposePdfDocumentProxy,
  loadPdfDocumentProxy,
  renderPdfPageToBlob,
} from "@/lib/pdf/pdfClientRenderer";
import { parsePageRanges } from "@/lib/pdf/pdfEngine";
import { formatBytes, getBaseFilename, triggerDownload, uid } from "@/lib/utils/formatters";
import { resolveEncodedImageExtension } from "@/lib/image/convertImageClient";
import { createBatchZip } from "@/lib/zip/batchZip";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";

type OutputImageFormat = "png" | "jpeg" | "webp";
type SelectionMode = "all" | "selected" | "range";

interface LoadedPdfDoc {
  id: string;
  name: string;
  baseName: string;
  proxy: PDFDocumentProxy;
}

interface PdfRenderPageCard {
  id: string;
  docId: string;
  docName: string;
  baseName: string;
  pageIndex: number;
  pageNumber: number;
  selected: boolean;
  thumbUrl: string;
  status: "idle" | "rendering" | "done" | "error";
  outputUrl?: string;
  outputBlob?: Blob;
  outputFilename?: string;
  outputFormat?: OutputImageFormat;
  outputDpi?: number;
  outputSize?: number;
  widthPx?: number;
  heightPx?: number;
  errorMsg?: string;
}

const DPI_PRESETS: { dpi: 72 | 150 | 300; label: string; desc: string; scale: number }[] = [
  { dpi: 72, label: "72 DPI", desc: "Web & Fast", scale: 1 },
  { dpi: 150, label: "150 DPI", desc: "Balanced Crisp", scale: 2.08 },
  { dpi: 300, label: "300 DPI", desc: "Print High-Res", scale: 4.16 },
];

export function PdfToImageModule() {
  const { createUrl, revokeUrl, revokeAll } = useObjectUrls();

  const docsRef = useRef<Map<string, LoadedPdfDoc>>(new Map());
  const cancelRef = useRef<boolean>(false);

  const [pages, setPages] = useState<PdfRenderPageCard[]>([]);
  const [targetFormat, setTargetFormat] = useState<OutputImageFormat>("png");
  const [dpi, setDpi] = useState<72 | 150 | 300>(150);
  const [quality, setQuality] = useState<number>(92);
  const [selectionMode, setSelectionMode] = useState<SelectionMode>("all");
  const [rangeInput, setRangeInput] = useState<string>("1");

  const [isLoadingPdfs, setIsLoadingPdfs] = useState<boolean>(false);
  const [isConverting, setIsConverting] = useState<boolean>(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [isZipping, setIsZipping] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [previewPageId, setPreviewPageId] = useState<string | null>(null);
  const previewDialogRef = useRef<HTMLDivElement | null>(null);
  const previewCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const closePreviewModal = useCallback(() => setPreviewPageId(null), []);
  useModalFocusTrap(
    Boolean(previewPageId),
    previewDialogRef,
    closePreviewModal,
    previewCloseBtnRef
  );

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", {
        detail: { tool: "pdf-to-image", dirty: pages.length > 0 },
      })
    );
  }, [pages.length]);

  // Destroy any active pdf.js worker proxies on unmount
  useEffect(() => {
    const docsMap = docsRef.current;
    return () => {
      docsMap.forEach((doc) => {
        disposePdfDocumentProxy(doc.proxy).catch(() => undefined);
      });
      docsMap.clear();
    };
  }, []);

  const currentScale =
    DPI_PRESETS.find((preset) => preset.dpi === dpi)?.scale ?? 2.08;

  const getMimeAndExt = (fmt: OutputImageFormat) => {
    if (fmt === "jpeg") return { mimeType: "image/jpeg" as const, ext: "jpg" };
    if (fmt === "webp") return { mimeType: "image/webp" as const, ext: "webp" };
    return { mimeType: "image/png" as const, ext: "png" };
  };

  const handlePdfFilesAccepted = useCallback(
    async (accepted: File[]) => {
      if (accepted.length === 0) return;
      setIsLoadingPdfs(true);
      setErrorBanner(null);

      try {
        const addedCards: PdfRenderPageCard[] = [];

        for (const file of accepted) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const proxy = await loadPdfDocumentProxy(bytes, file.name);
          const docId = uid("pdf2img");
          const baseName = getBaseFilename(file.name) || "document";

          docsRef.current.set(docId, {
            id: docId,
            name: file.name,
            baseName,
            proxy,
          });

          for (let i = 0; i < proxy.numPages; i++) {
            const thumb = await renderPdfPageToBlob(proxy, i, {
              scale: 0.36,
              mimeType: "image/jpeg",
              quality: 0.78,
            });
            addedCards.push({
              id: uid("p2icard"),
              docId,
              docName: file.name,
              baseName,
              pageIndex: i,
              pageNumber: i + 1,
              selected: true,
              thumbUrl: createUrl(thumb.blob),
              status: "idle",
            });
          }
        }

        setPages((prev) => {
          const next = [...prev, ...addedCards];
          setRangeInput(`1-${next.length}`);
          return next;
        });
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Could not read PDF file"
        );
      } finally {
        setIsLoadingPdfs(false);
      }
    },
    [createUrl]
  );

  const toggleSelectPage = (id: string) => {
    setPages((prev) =>
      prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p))
    );
  };

  const setAllSelected = (selected: boolean) => {
    setPages((prev) => prev.map((p) => ({ ...p, selected })));
  };

  const renderSingleCard = async (
    card: PdfRenderPageCard,
    fmt: OutputImageFormat,
    targetDpi: number,
    scale: number,
    qual: number
  ) => {
    const doc = docsRef.current.get(card.docId);
    if (!doc) {
      throw new Error("Source PDF document is no longer loaded");
    }
    const { mimeType, ext } = getMimeAndExt(fmt);
    const rendered = await renderPdfPageToBlob(doc.proxy, card.pageIndex, {
      scale,
      mimeType,
      quality: qual / 100,
    });

    const resolved = resolveEncodedImageExtension(ext, rendered.blob.type);
    const actualFmt: OutputImageFormat =
      resolved.extension === "png"
        ? "png"
        : resolved.extension === "jpg"
          ? "jpeg"
          : fmt;
    const filename = `${card.baseName}_p${String(card.pageNumber).padStart(3, "0")}.${resolved.extension}`;
    const outUrl = createUrl(rendered.blob);

    return {
      blob: rendered.blob,
      outUrl,
      filename,
      widthPx: rendered.widthPx,
      heightPx: rendered.heightPx,
      fmt: actualFmt,
      targetDpi,
    };
  };

  const handleConvertPages = async () => {
    if (pages.length === 0) return;
    setErrorBanner(null);

    let targetIndices: number[] = [];
    try {
      if (selectionMode === "all") {
        targetIndices = pages.map((_, idx) => idx);
      } else if (selectionMode === "selected") {
        targetIndices = pages
          .map((p, idx) => (p.selected ? idx : -1))
          .filter((idx) => idx >= 0);
      } else {
        targetIndices = parsePageRanges(rangeInput, pages.length);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Invalid page range specified"
      );
      return;
    }

    if (targetIndices.length === 0) {
      setErrorBanner("Select at least one page to convert.");
      return;
    }

    cancelRef.current = false;
    setIsConverting(true);
    setProgressPct(5);

    const snapshot = [...pages];
    let completedCount = 0;

    for (const idx of targetIndices) {
      if (cancelRef.current) break;
      const card = snapshot[idx];
      if (!card) continue;

      setPages((prev) =>
        prev.map((p) =>
          p.id === card.id ? { ...p, status: "rendering", errorMsg: undefined } : p
        )
      );

      try {
        const res = await renderSingleCard(
          card,
          targetFormat,
          dpi,
          currentScale,
          quality
        );
        if (cancelRef.current) {
          revokeUrl(res.outUrl);
          break;
        }
        setPages((prev) =>
          prev.map((p) => {
            if (p.id !== card.id) return p;
            if (p.outputUrl) revokeUrl(p.outputUrl);
            return {
              ...p,
              status: "done",
              outputUrl: res.outUrl,
              outputBlob: res.blob,
              outputFilename: res.filename,
              outputFormat: res.fmt,
              outputDpi: res.targetDpi,
              outputSize: res.blob.size,
              widthPx: res.widthPx,
              heightPx: res.heightPx,
            };
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Render failed";
        setPages((prev) =>
          prev.map((p) =>
            p.id === card.id ? { ...p, status: "error", errorMsg: msg } : p
          )
        );
      }

      completedCount += 1;
      setProgressPct(Math.round((completedCount / targetIndices.length) * 100));
    }

    setIsConverting(false);
  };

  const handleDownloadSinglePage = async (card: PdfRenderPageCard) => {
    if (
      card.outputBlob &&
      card.outputFilename &&
      card.outputFormat === targetFormat &&
      card.outputDpi === dpi
    ) {
      triggerDownload(card.outputBlob, card.outputFilename);
      return;
    }

    setPages((prev) =>
      prev.map((p) =>
        p.id === card.id ? { ...p, status: "rendering", errorMsg: undefined } : p
      )
    );

    try {
      const res = await renderSingleCard(
        card,
        targetFormat,
        dpi,
        currentScale,
        quality
      );
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== card.id) return p;
          if (p.outputUrl) revokeUrl(p.outputUrl);
          return {
            ...p,
            status: "done",
            outputUrl: res.outUrl,
            outputBlob: res.blob,
            outputFilename: res.filename,
            outputFormat: res.fmt,
            outputDpi: res.targetDpi,
            outputSize: res.blob.size,
            widthPx: res.widthPx,
            heightPx: res.heightPx,
          };
        })
      );
      triggerDownload(res.blob, res.filename);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to render PDF page"
      );
    }
  };

  const donePages = pages.filter((p) => p.status === "done" && p.outputBlob);
  const selectedCount = pages.filter((p) => p.selected).length;

  const handleDownloadZip = async () => {
    if (donePages.length === 0) return;
    setIsZipping(true);
    try {
      const zipBlob = await createBatchZip(
        donePages.map((p) => ({
          filename: p.outputFilename || `page_${p.pageNumber}.png`,
          data: p.outputBlob!,
        }))
      );
      const { ext } = getMimeAndExt(targetFormat);
      triggerDownload(zipBlob, `zeroframes_pdf_images_${ext}.zip`);
    } finally {
      setIsZipping(false);
    }
  };

  const handleClearAll = () => {
    cancelRef.current = true;
    docsRef.current.forEach((doc) => {
      disposePdfDocumentProxy(doc.proxy).catch(() => undefined);
    });
    docsRef.current.clear();
    revokeAll();
    setPages([]);
    setPreviewPageId(null);
    setErrorBanner(null);
    setProgressPct(0);
    setIsConverting(false);
  };

  const previewPage = pages.find((p) => p.id === previewPageId) ?? null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Control Panel */}
        <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400" />
              Export Settings
            </h2>
            <span className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 px-2 py-0.5 rounded">
              Local Render
            </span>
          </div>

          {/* Image Format Selector */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-white/70 block">
              Output Image Format
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "png", label: "PNG", desc: "Lossless" },
                  { id: "jpeg", label: "JPG", desc: "Compact" },
                  { id: "webp", label: "WEBP", desc: "Modern Web" },
                ] as const
              ).map((fmt) => {
                const active = targetFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    onClick={() => setTargetFormat(fmt.id)}
                    className={`py-2 px-2 rounded-xl border text-center transition-all ${
                      active
                        ? "bg-cyan-400 text-black border-cyan-400 font-semibold shadow-[0_0_16px_rgba(34,211,238,0.22)]"
                        : "bg-black border-white/15 text-white/75 hover:text-white hover:border-cyan-400/40"
                    }`}
                  >
                    <span className="block text-xs font-mono font-bold">
                      {fmt.label}
                    </span>
                    <span
                      className={`block text-xs ${
                        active ? "text-black/75" : "text-white/45"
                      }`}
                    >
                      {fmt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Resolution / DPI */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-white/70 block">
              Output Resolution (DPI)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {DPI_PRESETS.map((preset) => {
                const active = dpi === preset.dpi;
                return (
                  <button
                    key={preset.dpi}
                    onClick={() => setDpi(preset.dpi)}
                    className={`py-2 px-2 rounded-xl border text-center transition-all ${
                      active
                        ? "bg-cyan-400/15 border-cyan-400 text-cyan-300 font-semibold"
                        : "bg-black border-white/15 text-white/70 hover:text-white"
                    }`}
                  >
                    <span className="block text-xs font-mono">{preset.label}</span>
                    <span className="block text-xs text-white/45">
                      {preset.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compression Quality Slider */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white/70 font-medium">Image Quality</span>
              <span className="font-mono text-cyan-300 font-semibold">
                {targetFormat === "png" ? "Lossless" : `${quality}%`}
              </span>
            </div>
            <input
              type="range"
              min={40}
              max={100}
              value={quality}
              disabled={targetFormat === "png"}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-cyan-400 disabled:opacity-40 cursor-pointer"
            />
          </div>

          {/* Page Selection Scope */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <label className="text-xs font-medium text-white/70 block">
              Pages to Export
            </label>
            <div className="grid grid-cols-3 gap-1.5 bg-black border border-white/15 rounded-xl p-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "selected", label: `Checked (${selectedCount})` },
                  { id: "range", label: "Range" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSelectionMode(m.id)}
                  className={`py-1.5 px-2 rounded-lg text-xs font-medium transition-colors ${
                    selectionMode === m.id
                      ? "bg-cyan-400 text-black font-semibold"
                      : "text-white/65 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {selectionMode === "range" && (
              <input
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                placeholder="e.g. 1-3, 5"
                className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
              />
            )}
          </div>

          {/* Primary Convert CTA */}
          <div className="space-y-2.5 pt-1">
            {isConverting ? (
              <div className="space-y-2">
                <button
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-white/10 border border-white/25 text-white hover:border-cyan-400 hover:text-cyan-300 transition-all flex items-center justify-center gap-2"
                >
                  <XCircle className="w-4 h-4" />
                  Cancel Rendering ({progressPct}%)
                </button>
                <div className="h-2 w-full bg-black border border-white/15 rounded-full overflow-hidden">
                  <div
                    className="h-full zf-progress-shimmer transition-all duration-200 rounded-full"
                    style={{ width: `${Math.max(5, progressPct)}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                onClick={handleConvertPages}
                disabled={pages.length === 0 || isLoadingPdfs}
                className="w-full py-3 px-4 rounded-xl font-semibold text-sm bg-cyan-400 text-black hover:bg-cyan-300 transition-all shadow-[0_0_24px_rgba(34,211,238,0.22)] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  Convert{" "}
                  {pages.length > 0
                    ? `${
                        selectionMode === "selected"
                          ? selectedCount
                          : pages.length
                      } Page${pages.length === 1 ? "" : "s"}`
                    : "PDF"}{" "}
                  to {targetFormat === "jpeg" ? "JPG" : targetFormat.toUpperCase()}
                </span>
              </button>
            )}

            {donePages.length > 1 && (
              <button
                onClick={handleDownloadZip}
                disabled={isZipping}
                className="w-full py-2.5 px-4 rounded-xl font-semibold text-sm bg-white text-black hover:bg-cyan-300 transition-all flex items-center justify-center gap-2"
              >
                {isZipping ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Archive className="w-4 h-4" />
                )}
                <span>Download {donePages.length} Images (.zip)</span>
              </button>
            )}
          </div>

          {errorBanner && (
            <div className="bg-[#081216] border border-cyan-400/45 rounded-xl p-3 text-xs text-white flex items-center justify-between gap-2">
              <span>{errorBanner}</span>
              <button
                onClick={() => setErrorBanner(null)}
                className="text-white/70 hover:text-white shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Right Dropzone & Visual Page Cards */}
        <div className="lg:col-span-8 space-y-4">
          <DropzoneCard
            onFilesAccepted={handlePdfFilesAccepted}
            accept={{ "application/pdf": [".pdf"] }}
            multiple
            compact={pages.length > 0}
            maxSizeBytes={150 * 1024 * 1024}
            limitNote="Up to 150 MB per PDF · Rendered 100% locally in browser memory"
            title={
              pages.length > 0
                ? "Drop more PDFs to append pages"
                : "Drop PDF documents to extract crisp images"
            }
            subtitle="Render individual pages or entire multi-page PDFs into PNG, JPG, or WEBP at up to 300 DPI — processed privately in your browser"
            formatBadges={["PDF", "PNG", "JPG", "WEBP", "300 DPI", ".ZIP"]}
          />

          {isLoadingPdfs && (
            <div className="bg-[#060606] border border-cyan-400/40 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs font-mono text-cyan-300">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Indexing PDF pages locally...</span>
            </div>
          )}

          {pages.length > 0 && (
            <>
              <div className="bg-[#060606] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-semibold text-white">
                    {pages.length} Page{pages.length === 1 ? "" : "s"} Loaded
                  </span>
                  <span className="text-white/55 font-mono">
                    {donePages.length} converted
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setAllSelected(true)}
                    className="px-2.5 py-1.5 rounded-lg text-xs bg-white/5 border border-white/15 text-white/80 hover:border-cyan-400/50 hover:text-white"
                  >
                    Select All
                  </button>
                  <button
                    onClick={() => setAllSelected(false)}
                    className="px-2.5 py-1.5 rounded-lg text-xs bg-white/5 border border-white/15 text-white/80 hover:border-cyan-400/50 hover:text-white"
                  >
                    Clear Selection
                  </button>
                  <button
                    onClick={handleClearAll}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/5 border border-white/15 text-white/75 hover:text-white hover:border-white/35 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              {/* Page Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {pages.map((card) => (
                  <div
                    key={card.id}
                    className={`animate-zf-card rounded-2xl border p-3 space-y-3 transition-all ${
                      card.status === "done"
                        ? "bg-[#080d0f] border-cyan-400/50"
                        : card.selected
                          ? "bg-[#060606] border-white/20"
                          : "bg-black border-white/10 opacity-75"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => toggleSelectPage(card.id)}
                        className="flex items-center gap-2 text-xs font-mono text-white hover:text-cyan-300"
                      >
                        {card.selected ? (
                          <CheckSquare className="w-4 h-4 text-cyan-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-white/40 shrink-0" />
                        )}
                        <span className="font-bold">Page {card.pageNumber}</span>
                      </button>

                      <span className="text-xs font-mono text-white/45 truncate max-w-[140px]">
                        {card.docName}
                      </span>
                    </div>

                    <div
                      onClick={() => toggleSelectPage(card.id)}
                      className="relative rounded-xl overflow-hidden bg-black border border-white/10 cursor-pointer group"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={card.outputUrl || card.thumbUrl}
                        alt={`${card.docName} page ${card.pageNumber}`}
                        className="w-full h-48 object-contain bg-black"
                      />
                      {card.status === "rendering" && (
                        <div className="absolute inset-0 bg-black/75 flex items-center justify-center">
                          <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                        </div>
                      )}
                      {card.status === "done" && card.widthPx && card.heightPx && (
                        <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/90 border border-cyan-400/40 text-xs font-mono text-cyan-300">
                          {card.widthPx}×{card.heightPx} •{" "}
                          {formatBytes(card.outputSize)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {card.outputUrl ? (
                        <button
                          onClick={() => setPreviewPageId(card.id)}
                          className="p-2 rounded-lg bg-white/5 border border-white/15 text-white/80 hover:text-cyan-300 hover:border-cyan-400/50"
                          title="Inspect rendered image"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      ) : (
                        <span className="text-xs text-white/45 flex items-center gap-1">
                          <FileImage className="w-3.5 h-3.5 text-cyan-400/70" />
                          Ready
                        </span>
                      )}

                      <button
                        onClick={() => handleDownloadSinglePage(card)}
                        disabled={card.status === "rendering"}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5 disabled:opacity-45"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {card.outputBlob
                            ? `Save ${(card.outputFormat === "jpeg" ? "JPG" : card.outputFormat || targetFormat).toUpperCase()}`
                            : `Export ${targetFormat === "jpeg" ? "JPG" : targetFormat.toUpperCase()}`}
                        </span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Rendered Page Zoom Preview Modal */}
      {previewPage && (previewPage.outputUrl || previewPage.thumbUrl) && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm animate-zf-backdrop flex items-center justify-center p-4"
          onClick={closePreviewModal}
        >
          <div
            ref={previewDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={`${previewPage.docName} — Page ${previewPage.pageNumber} Preview`}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#060606] border border-white/15 rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-y-auto p-5 space-y-4 shadow-2xl animate-zf-scale-in focus:outline-none"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white truncate">
                  {previewPage.docName} — Page {previewPage.pageNumber}
                </h3>
                {previewPage.widthPx && previewPage.heightPx && (
                  <p className="text-xs font-mono text-cyan-300">
                    {previewPage.widthPx} × {previewPage.heightPx}px •{" "}
                    {formatBytes(previewPage.outputSize)}
                  </p>
                )}
              </div>
              <button
                ref={previewCloseBtnRef}
                type="button"
                aria-label="Close page preview"
                onClick={closePreviewModal}
                className="p-1.5 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-black border border-white/10 rounded-xl p-3 flex justify-center max-h-[68vh] overflow-auto">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewPage.outputUrl || previewPage.thumbUrl}
                alt={`Rendered page ${previewPage.pageNumber}`}
                className="max-w-full h-auto rounded-lg"
              />
            </div>

            {previewPage.outputBlob && (
              <div className="flex justify-end">
                <button
                  onClick={() =>
                    triggerDownload(
                      previewPage.outputBlob!,
                      previewPage.outputFilename || `page_${previewPage.pageNumber}.png`
                    )
                  }
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Download {previewPage.outputFilename}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
