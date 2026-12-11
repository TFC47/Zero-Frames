"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ScanText,
  Upload,
  Copy,
  Check,
  FileText,
  Download,
  Loader2,
  Trash2,
  Receipt,
  FileSpreadsheet,
  XCircle,
} from "lucide-react";
import { DropzoneCard } from "@/components/shared/DropzoneCard";
import {
  disposePdfDocumentProxy,
  extractPdfPageText,
  loadPdfDocumentProxy,
  renderPdfPageToBlob,
} from "@/lib/pdf/pdfClientRenderer";
import {
  buildSearchablePdfFromOcr,
  type OcrSearchablePageInput,
} from "@/lib/pdf/pdfEngine";
import {
  extractStructuredInvoice,
  invoicesToCsv,
  type ExtractedInvoiceRecord,
} from "@/lib/ocr/invoiceExtractor";
import { decodeImageFileClient } from "@/lib/image/convertImageClient";
import { formatBytes, replaceExtension, triggerDownload } from "@/lib/utils/formatters";

const OCR_LANGUAGES = [
  { code: "eng", label: "English (eng)" },
  { code: "spa", label: "Spanish (spa)" },
  { code: "fra", label: "French (fra)" },
  { code: "deu", label: "German (deu)" },
  { code: "ita", label: "Italian (ita)" },
  { code: "por", label: "Portuguese (por)" },
  { code: "hin", label: "Hindi (hin)" },
  { code: "tam", label: "Tamil (tam)" },
  { code: "chi_sim", label: "Chinese Simplified (chi_sim)" },
  { code: "jpn", label: "Japanese (jpn)" },
];

interface OcrPageOutput extends OcrSearchablePageInput {
  pageIndex: number;
  text: string;
  confidence: number;
}

export function OcrModule() {
  const [ocrMode, setOcrMode] = useState<"text" | "invoices">("text");
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [language, setLanguage] = useState<string>("eng");
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [stageText, setStageText] = useState<string>("");
  const [progressPct, setProgressPct] = useState<number>(0);
  const [extractedText, setExtractedText] = useState<string>("");
  const [avgConfidence, setAvgConfidence] = useState<number | null>(null);
  const [ocrPages, setOcrPages] = useState<OcrPageOutput[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Batch Invoice / Receipt -> CSV / JSON (#4)
  const [invoiceRecords, setInvoiceRecords] = useState<ExtractedInvoiceRecord[]>([]);
  const activeWorkerRef = useRef<{ terminate: () => Promise<unknown> } | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const cancelRequestedRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      cancelRequestedRef.current = true;
      activeRunIdRef.current += 1;
      if (activeWorkerRef.current) {
        activeWorkerRef.current.terminate().catch(() => undefined);
        activeWorkerRef.current = null;
      }
    };
  }, []);

  const handleCancelOcr = async () => {
    cancelRequestedRef.current = true;
    activeRunIdRef.current += 1;
    const worker = activeWorkerRef.current;
    activeWorkerRef.current = null;
    if (worker) {
      await worker.terminate().catch(() => undefined);
    }
    if (!unmountedRef.current) {
      setIsRunning(false);
      setProgressPct(0);
      setStageText("");
      setErrorMsg("OCR processing cancelled.");
    }
  };

  const formatOcrError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || "Local OCR recognition failed.");
    if (/failed to fetch|network|load|timeout|offline|abort/i.test(raw)) {
      return `Unable to download OCR engine/language model (${raw}). Check connectivity once to cache Tesseract traineddata offline.`;
    }
    return raw;
  };

  useEffect(() => {
    const dirty = Boolean(sourceFile || ocrPages.length > 0 || invoiceRecords.length > 0);
    window.dispatchEvent(
      new CustomEvent("zf:tool-dirty", { detail: { tool: "ocr-tool", dirty } })
    );
  }, [invoiceRecords.length, ocrPages.length, sourceFile]);

  const runBatchInvoiceExtract = async (files: File[]) => {
    if (files.length === 0) return;
    const nonEmpty = files.filter((f) => f.size > 0);
    if (nonEmpty.length === 0) {
      setErrorMsg("Selected file(s) are empty (0 bytes) and cannot be parsed.");
      return;
    }

    const runId = ++activeRunIdRef.current;
    cancelRequestedRef.current = false;
    const isCancelled = () =>
      cancelRequestedRef.current ||
      unmountedRef.current ||
      activeRunIdRef.current !== runId;

    setIsRunning(true);
    setErrorMsg(null);
    setProgressPct(5);
    setStageText(`Parsing ${nonEmpty.length} invoice(s) / receipt(s)...`);

    const results: ExtractedInvoiceRecord[] = [];
    let worker: Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>> | null =
      null;

    const getOcrWorker = async () => {
      if (isCancelled()) throw new Error("OCR cancelled");
      if (!worker) {
        const { createWorker } = await import("tesseract.js");
        const created = await createWorker(language, undefined, {
          logger: (m) => {
            if (isCancelled()) return;
            if (typeof m.progress === "number" && m.status) {
              if (m.status.includes("loading") || m.status.includes("initializing")) {
                setStageText(
                  `Loading OCR model (${language}): ${Math.round(m.progress * 100)}%...`
                );
              }
            }
          },
        });
        if (isCancelled()) {
          await (created as { terminate: () => Promise<unknown> })
            .terminate()
            .catch(() => undefined);
          throw new Error("OCR cancelled");
        }
        worker = created;
        activeWorkerRef.current = worker as { terminate: () => Promise<unknown> };
      }
      return worker;
    };

    try {
      for (let i = 0; i < nonEmpty.length; i++) {
        if (isCancelled()) break;
        const f = nonEmpty[i];
        setStageText(`Reading ${f.name} (${i + 1}/${nonEmpty.length})...`);
        setProgressPct(Math.round(((i + 0.4) / nonEmpty.length) * 95));

        let combinedText = "";
        const isPdf =
          f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");

        if (isPdf) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const proxy = await loadPdfDocumentProxy(bytes, f.name);
          try {
            const pageTexts: string[] = [];
            for (let p = 0; p < Math.min(proxy.numPages, 5); p++) {
              if (isCancelled()) break;
              const directText = await extractPdfPageText(proxy, p);
              if (directText.length >= 25) {
                pageTexts.push(directText);
              } else {
                const rendered = await renderPdfPageToBlob(proxy, p, {
                  scale: 2,
                  mimeType: "image/png",
                });
                const w = await getOcrWorker();
                const ocrRes = await w.recognize(rendered.blob);
                pageTexts.push(ocrRes.data.text);
              }
            }
            combinedText = pageTexts.join("\n");
          } finally {
            await disposePdfDocumentProxy(proxy);
          }
        } else {
          const decoded = await decodeImageFileClient(f);
          let pngBlob: Blob;
          try {
            pngBlob = await new Promise<Blob>((resolve, reject) => {
              decoded.canvas.toBlob(
                (b) => (b ? resolve(b) : reject(new Error("Image decode failed"))),
                "image/png"
              );
            });
          } finally {
            decoded.canvas.width = 0;
            decoded.canvas.height = 0;
          }
          const w = await getOcrWorker();
          const ocrRes = await w.recognize(pngBlob);
          combinedText = ocrRes.data.text;
        }

        if (!isCancelled()) {
          results.push(extractStructuredInvoice(combinedText, f.name));
        }
      }

      if (!isCancelled()) {
        setInvoiceRecords((prev) => [...prev, ...results]);
        setProgressPct(100);
        setStageText(`Extracted ${results.length} structured invoice record(s).`);
      }
    } catch (err) {
      if (!isCancelled()) {
        setErrorMsg(formatOcrError(err));
      }
    } finally {
      if (worker) {
        await (worker as { terminate: () => Promise<unknown> }).terminate().catch(() => undefined);
        if (activeWorkerRef.current === (worker as { terminate: () => Promise<unknown> })) {
          activeWorkerRef.current = null;
        }
      }
      if (!unmountedRef.current && activeRunIdRef.current === runId) {
        setIsRunning(false);
      }
    }
  };

  const runOcrPipeline = async (file: File, lang: string) => {
    if (file.size === 0) {
      setErrorMsg(`${file.name}: File is empty (0 bytes) and cannot be processed.`);
      return;
    }

    const runId = ++activeRunIdRef.current;
    cancelRequestedRef.current = false;
    const isCancelled = () =>
      cancelRequestedRef.current ||
      unmountedRef.current ||
      activeRunIdRef.current !== runId;

    setIsRunning(true);
    setErrorMsg(null);
    setProgressPct(4);
    setStageText("Loading Tesseract WASM worker...");
    setOcrPages([]);
    setExtractedText("");
    setAvgConfidence(null);

    let worker: Awaited<
      ReturnType<(typeof import("tesseract.js"))["createWorker"]>
    > | null = null;

    try {
      const { createWorker } = await import("tesseract.js");
      const created = await createWorker(lang, undefined, {
        logger: (m) => {
          if (isCancelled() || typeof m.progress !== "number") return;
          if (m.status === "loading tesseract core" || m.status === "initializing tesseract") {
            const p = Math.max(4, Math.min(14, Math.round(4 + m.progress * 10)));
            setProgressPct(p);
            setStageText(`Downloading OCR WASM core (${Math.round(m.progress * 100)}%)...`);
          } else if (m.status === "loading language traineddata" || m.status === "initializing api") {
            const p = Math.max(14, Math.min(24, Math.round(14 + m.progress * 10)));
            setProgressPct(p);
            setStageText(`Downloading '${lang}' language weights (${Math.round(m.progress * 100)}%)...`);
          } else if (m.status === "recognizing text") {
            setStageText(`Recognizing characters (${Math.round(m.progress * 100)}%)...`);
          }
        },
      });
      if (isCancelled()) {
        await (created as { terminate: () => Promise<unknown> })
          .terminate()
          .catch(() => undefined);
        return;
      }
      worker = created;
      activeWorkerRef.current = worker as { terminate: () => Promise<unknown> };
      const pageInputs: {
        blob: Blob;
        mimeType: "image/png" | "image/jpeg";
        widthPx: number;
        heightPx: number;
      }[] = [];

      const isPdf =
        file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf");

      if (isPdf) {
        setStageText("Rasterizing PDF pages at 144 DPI for OCR...");
        const bytes = new Uint8Array(await file.arrayBuffer());
        const proxy = await loadPdfDocumentProxy(bytes, file.name);
        try {
          for (let i = 0; i < proxy.numPages; i++) {
            if (isCancelled()) break;
            setProgressPct(Math.min(25, Math.round(((i + 1) / proxy.numPages) * 20)));
            const rendered = await renderPdfPageToBlob(proxy, i, {
              scale: 2,
              mimeType: "image/png",
            });
            pageInputs.push({
              blob: rendered.blob,
              mimeType: "image/png",
              widthPx: rendered.widthPx,
              heightPx: rendered.heightPx,
            });
          }
        } finally {
          await disposePdfDocumentProxy(proxy);
        }
      } else {
        const decoded = await decodeImageFileClient(file);
        let pngBlob: Blob;
        try {
          pngBlob = await new Promise<Blob>((resolve, reject) => {
            decoded.canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("Image encode failed"))),
              "image/png"
            );
          });
        } finally {
          decoded.canvas.width = 0;
          decoded.canvas.height = 0;
        }
        pageInputs.push({
          blob: pngBlob,
          mimeType: "image/png",
          widthPx: decoded.width,
          heightPx: decoded.height,
        });
      }

      const outputs: OcrPageOutput[] = [];
      let totalConf = 0;

      for (let idx = 0; idx < pageInputs.length; idx++) {
        if (isCancelled()) break;
        const page = pageInputs[idx];
        setStageText(
          `Running OCR on page ${idx + 1} of ${pageInputs.length}...`
        );
        setProgressPct(
          25 + Math.round(((idx + 0.5) / Math.max(1, pageInputs.length)) * 70)
        );

        const res = await worker.recognize(page.blob, undefined, { blocks: true });
        if (isCancelled()) break;
        const words: OcrPageOutput["words"] = [];
        for (const block of res.data.blocks ?? []) {
          for (const para of block.paragraphs ?? []) {
            for (const line of para.lines ?? []) {
              for (const w of line.words ?? []) {
                if (w.text?.trim()) {
                  words.push({ text: w.text, bbox: w.bbox });
                }
              }
            }
          }
        }

        const pageBytes = new Uint8Array(await page.blob.arrayBuffer());
        outputs.push({
          pageIndex: idx + 1,
          imageBytes: pageBytes,
          mimeType: page.mimeType,
          widthPx: page.widthPx,
          heightPx: page.heightPx,
          words,
          text: res.data.text.trim(),
          confidence: res.data.confidence,
        });
        totalConf += res.data.confidence;
      }

      if (!isCancelled()) {
        const combinedText = outputs
          .map((p) =>
            outputs.length > 1 ? `--- Page ${p.pageIndex} ---\n${p.text}` : p.text
          )
          .join("\n\n");

        setOcrPages(outputs);
        setExtractedText(combinedText);
        setAvgConfidence(
          outputs.length > 0 ? Math.round(totalConf / outputs.length) : 0
        );
        setProgressPct(100);
        setStageText(`Completed OCR across ${outputs.length} page(s).`);
      }
    } catch (err) {
      if (!isCancelled()) {
        setErrorMsg(formatOcrError(err));
      }
    } finally {
      if (worker) {
        await (worker as { terminate: () => Promise<unknown> })
          .terminate()
          .catch(() => undefined);
        if (activeWorkerRef.current === (worker as { terminate: () => Promise<unknown> })) {
          activeWorkerRef.current = null;
        }
      }
      if (!unmountedRef.current && activeRunIdRef.current === runId) {
        setIsRunning(false);
      }
    }
  };

  const handleFilesAccepted = (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setSourceFile(file);
    void runOcrPipeline(file, language);
  };

  const handleCopy = async () => {
    if (!extractedText) return;
    await navigator.clipboard.writeText(extractedText).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleExportTxt = (asMarkdown: boolean) => {
    if (!sourceFile || !extractedText) return;
    const content = asMarkdown
      ? `# OCR Extract — ${sourceFile.name}\n\n${extractedText}\n`
      : extractedText;
    const blob = new Blob([content], {
      type: asMarkdown ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8",
    });
    triggerDownload(
      blob,
      replaceExtension(sourceFile.name, asMarkdown ? "md" : "txt", "_ocr")
    );
  };

  const handleExportSearchablePdf = async () => {
    if (!sourceFile || ocrPages.length === 0) return;
    setIsRunning(true);
    setStageText("Building Searchable PDF text layer...");
    try {
      const pdfBytes = await buildSearchablePdfFromOcr(ocrPages);
      const blob = new Blob([new Uint8Array(pdfBytes)], {
        type: "application/pdf",
      });
      triggerDownload(blob, replaceExtension(sourceFile.name, "pdf", "_searchable"));
      setStageText("Searchable PDF downloaded.");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to build searchable PDF"
      );
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Switcher: Standard OCR vs Batch Invoice/Receipt -> CSV/JSON (#4) */}
      <div className="bg-[#060606] border border-white/10 rounded-2xl p-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setOcrMode("text")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            ocrMode === "text"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <ScanText className="w-4 h-4" />
          Text & Searchable PDF
        </button>
        <button
          type="button"
          onClick={() => setOcrMode("invoices")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
            ocrMode === "invoices"
              ? "bg-cyan-400 text-black"
              : "text-white/65 hover:text-white"
          }`}
        >
          <Receipt className="w-4 h-4" />
          Batch Invoices & Receipts → CSV / JSON
        </button>
      </div>

      {errorMsg && (
        <div className="bg-[#081216] border border-cyan-400/45 rounded-xl p-3 text-xs text-white">
          {errorMsg}
        </div>
      )}

      {ocrMode === "invoices" ? (
        <div className="space-y-4">
          <DropzoneCard
            onFilesAccepted={(files) => void runBatchInvoiceExtract(files)}
            multiple
            compact={invoiceRecords.length > 0}
            maxSizeBytes={150 * 1024 * 1024}
            limitNote="Up to 150 MB · First OCR run downloads ~4–15 MB language weights into browser cache"
            accent="cyan"
            accept={{
              "application/pdf": [".pdf"],
              "image/png": [".png"],
              "image/jpeg": [".jpg", ".jpeg"],
              "image/webp": [".webp"],
              "image/bmp": [".bmp"],
              "image/tiff": [".tif", ".tiff"],
              "image/heic": [".heic", ".heif"],
            }}
            title="Drop batch invoices, receipts, or statements (PDF or photos)"
            subtitle="Extracts Vendor, Invoice #, Dates, Currency, Subtotal, Tax/GST, Tax ID, and Total locally into CSV or JSON"
            formatBadges={["PDF", "PNG", "JPG", "WEBP", "TIFF", "HEIC"]}
          />

          {isRunning && (
            <div className="bg-[#060606] border border-cyan-400/40 rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-white flex items-center gap-2 min-w-0">
                  <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                  <span className="truncate">{stageText}</span>
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-cyan-300">{progressPct}%</span>
                  <button
                    type="button"
                    onClick={() => void handleCancelOcr()}
                    className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/20 text-white/85 hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {invoiceRecords.length > 0 && (
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  {invoiceRecords.length} Extracted Document(s)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const csv = invoicesToCsv(invoiceRecords);
                      triggerDownload(
                        new Blob([csv], { type: "text/csv;charset=utf-8" }),
                        "zero-frames-invoices.csv"
                      );
                    }}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Export Excel CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const json = JSON.stringify(invoiceRecords, null, 2);
                      triggerDownload(
                        new Blob([json], { type: "application/json" }),
                        "zero-frames-invoices.json"
                      );
                    }}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInvoiceRecords([]);
                      setErrorMsg(null);
                      setProgressPct(0);
                      setStageText("");
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs bg-white/5 border border-white/15 text-white/75 hover:text-white inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-white/10 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-black text-white/60 font-mono uppercase">
                    <tr>
                      <th className="px-3 py-2">File</th>
                      <th className="px-3 py-2">Vendor</th>
                      <th className="px-3 py-2">Invoice #</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Subtotal</th>
                      <th className="px-3 py-2">Tax</th>
                      <th className="px-3 py-2">Total</th>
                      <th className="px-3 py-2">Tax ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10 bg-[#060606]">
                    {invoiceRecords.map((rec, idx) => (
                      <tr key={`${rec.filename}-${idx}`} className="text-white/85">
                        <td className="px-3 py-2 font-mono max-w-[140px] truncate">
                          {rec.filename}
                        </td>
                        <td className="px-3 py-2">{rec.vendor || "—"}</td>
                        <td className="px-3 py-2 font-mono text-cyan-300">
                          {rec.invoiceNumber || "—"}
                        </td>
                        <td className="px-3 py-2 font-mono">{rec.date || "—"}</td>
                        <td className="px-3 py-2 font-mono">{rec.subtotal || "—"}</td>
                        <td className="px-3 py-2 font-mono">{rec.tax || "—"}</td>
                        <td className="px-3 py-2 font-mono font-semibold text-white">
                          {rec.currency} {rec.total || "—"}
                        </td>
                        <td className="px-3 py-2 font-mono text-white/65">
                          {rec.taxId || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-4 bg-[#060606] border border-white/10 rounded-2xl p-5 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white flex items-center gap-2">
            <ScanText className="w-4 h-4 text-cyan-400" />
            Local OCR Settings
          </h2>
          <span className="text-xs font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/35 px-2 py-0.5 rounded">
            Tesseract WASM
          </span>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-white/65 block">
            Recognition Language
          </label>
          <select
            value={language}
            disabled={isRunning}
            onChange={(e) => setLanguage(e.target.value)}
            className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
          >
            {OCR_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-white/60 leading-snug">
            First recognition fetches ~4–15 MB language traineddata once into browser storage. Documents never leave your device.
          </p>
        </div>

        {sourceFile && (
          <div className="bg-black border border-white/15 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-white truncate">
                {sourceFile.name}
              </span>
              <span className="font-mono text-white/55 shrink-0">
                {formatBytes(sourceFile.size)}
              </span>
            </div>
            {avgConfidence !== null && (
              <p className="font-mono text-cyan-300">
                Mean OCR Confidence: {avgConfidence}% • {ocrPages.length} page(s)
              </p>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void runOcrPipeline(sourceFile, language)}
                className="flex-1 py-2 rounded-lg font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-40"
              >
                Re-Run OCR
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  setSourceFile(null);
                  setExtractedText("");
                  setOcrPages([]);
                  setAvgConfidence(null);
                  setErrorMsg(null);
                  setProgressPct(0);
                  setStageText("");
                }}
                className="p-2 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="space-y-2 pt-2 border-t border-white/10">
          <button
            type="button"
            disabled={!extractedText || isRunning}
            onClick={() => handleExportTxt(false)}
            className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
          >
            <FileText className="w-4 h-4 text-cyan-400" />
            Download Plain Text (.txt)
          </button>

          <button
            type="button"
            disabled={!extractedText || isRunning}
            onClick={() => handleExportTxt(true)}
            className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4 text-cyan-400" />
            Download Markdown (.md)
          </button>

          <button
            type="button"
            disabled={ocrPages.length === 0 || isRunning}
            onClick={handleExportSearchablePdf}
            className="w-full py-3 px-4 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 disabled:opacity-35 flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export Searchable PDF (Text Layer)
          </button>
        </div>
      </div>

      <div className="lg:col-span-8 space-y-4">
        <DropzoneCard
          onFilesAccepted={handleFilesAccepted}
          multiple={false}
          compact={Boolean(sourceFile)}
          maxSizeBytes={150 * 1024 * 1024}
          limitNote="Up to 150 MB per document · Runs 100% inside browser Tesseract WASM"
          accent="cyan"
          accept={{
            "application/pdf": [".pdf"],
            "image/png": [".png"],
            "image/jpeg": [".jpg", ".jpeg"],
            "image/webp": [".webp"],
            "image/bmp": [".bmp"],
            "image/tiff": [".tif", ".tiff"],
            "image/heic": [".heic", ".heif"],
          }}
          title={
            sourceFile
              ? "Drop another scanned PDF or screenshot"
              : "Drop a scanned PDF, receipt, or screenshot for OCR"
          }
          subtitle="Extracts editable text locally in WASM and embeds invisible copyable text onto a Searchable PDF"
          formatBadges={["PDF", "PNG", "JPG", "WEBP", "TIFF", "HEIC"]}
        />

        {isRunning && (
          <div className="bg-[#060606] border border-cyan-400/40 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-white flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                <span className="truncate">{stageText || "Processing OCR..."}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-cyan-300">{progressPct}%</span>
                <button
                  type="button"
                  onClick={() => void handleCancelOcr()}
                  className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/20 text-white/85 hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {extractedText ? (
          <div className="bg-[#060606] border border-white/10 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-white flex items-center gap-2">
                <Upload className="w-3.5 h-3.5 text-cyan-400" />
                Extracted Text Output
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-black hover:bg-cyan-300 transition-colors inline-flex items-center gap-1.5"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy All Text
                  </>
                )}
              </button>
            </div>
            <textarea
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              rows={16}
              className="w-full bg-black border border-white/15 rounded-xl p-3.5 text-xs sm:text-sm font-mono text-white/90 focus:outline-none focus:border-cyan-400 leading-relaxed"
            />
          </div>
        ) : (
          !isRunning && (
            <div className="bg-[#060606] border border-white/10 rounded-2xl p-8 text-center text-xs text-white/50">
              Upload an image or scanned PDF above to extract text locally via Tesseract WASM.
            </div>
          )
        )}
      </div>
    </div>
      )}
    </div>
  );
}
