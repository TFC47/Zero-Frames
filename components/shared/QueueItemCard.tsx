"use client";

import React from "react";
import {
  Download,
  Trash2,
  XCircle,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Eye,
  FileAudio,
  FileVideo,
  FileImage,
  FileText,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import type { QueueItem } from "@/types/studio";
import { computeSizeDelta, formatBytes, triggerDownload } from "@/lib/utils/formatters";

export interface QueueItemCardProps<TMeta = Record<string, unknown>> {
  item: QueueItem<TMeta>;
  kind?: "image" | "video" | "audio" | "pdf" | "gif";
  onRemove: (id: string) => void;
  onCancel?: (id: string) => void;
  onRetry?: (id: string) => void;
  onInspect?: (item: QueueItem<TMeta>) => void;
  extraMetaNode?: React.ReactNode;
}

export function QueueItemCard<TMeta = Record<string, unknown>>({
  item,
  kind = "image",
  onRemove,
  onCancel,
  onRetry,
  onInspect,
  extraMetaNode,
}: QueueItemCardProps<TMeta>) {
  const delta =
    item.outputSize !== undefined
      ? computeSizeDelta(item.inputSize, item.outputSize)
      : null;

  const renderThumb = () => {
    const previewSrc =
      kind === "image" || kind === "gif" ? item.outputUrl || item.inputUrl : undefined;
    if (previewSrc) {
      return (
        <div className="w-12 h-12 rounded-xl overflow-hidden bg-checkerboard border border-white/15 shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewSrc}
            alt={item.file.name}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </div>
      );
    }
    const Icon =
      kind === "audio"
        ? FileAudio
        : kind === "video"
          ? FileVideo
          : kind === "pdf"
            ? FileText
            : FileImage;
    return (
      <div className="w-12 h-12 rounded-xl bg-black border border-white/15 group-hover:border-cyan-400/45 flex items-center justify-center shrink-0 transition-colors">
        <Icon className="w-5 h-5 text-cyan-400" />
      </div>
    );
  };

  return (
    <div className="animate-zf-card zf-card-lift group bg-[#060606] border border-white/10 hover:border-cyan-400/40 hover:bg-[#080d0f] rounded-xl p-3.5 hover:shadow-[0_10px_28px_rgba(0,0,0,0.65)]">
      <div className="flex items-center gap-3.5 flex-wrap sm:flex-nowrap">
        {renderThumb()}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-white truncate max-w-[60vw] sm:max-w-md">
              {item.outputFilename && item.status === "completed"
                ? item.outputFilename
                : item.file.name}
            </p>
            <span className="inline-flex items-center gap-1 text-xs font-mono uppercase px-2 py-0.5 rounded-md bg-black border border-white/15 text-white/80">
              <span>{item.sourceFormat || "RAW"}</span>
              <ArrowRight className="w-3 h-3 text-cyan-400" />
              <span className="text-cyan-300 font-semibold">{item.targetFormat}</span>
            </span>
          </div>

          <div className="mt-1 flex items-center gap-2.5 flex-wrap text-xs text-white/55 font-mono">
            <span>{formatBytes(item.inputSize)}</span>
            {item.outputSize !== undefined && (
              <>
                <span className="text-white/30">→</span>
                <span className="text-white font-medium">
                  {formatBytes(item.outputSize)}
                </span>
                {delta && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-xs font-semibold ${
                      delta.tone === "positive"
                        ? "bg-cyan-400/15 text-cyan-300 border border-cyan-400/35"
                        : delta.tone === "negative"
                          ? "bg-white/10 text-white/80 border border-white/20"
                          : "bg-white/10 text-white/70"
                    }`}
                  >
                    {delta.label}
                  </span>
                )}
              </>
            )}
            {item.statusText && (
              <span className="text-white/65 font-sans">• {item.statusText}</span>
            )}
            {extraMetaNode}
          </div>

          {item.status === "error" && item.errorMessage && (
            <p className="mt-1 text-xs text-white/90 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-cyan-400 mt-0.5" />
              <span className="break-words leading-snug">{item.errorMessage}</span>
            </p>
          )}
        </div>

        {/* Status + Actions */}
        <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-end">
          {item.status === "processing" && (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-cyan-300 mr-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                {Math.round(item.progress)}%
              </span>
              {onCancel && (
                <button
                  onClick={() => onCancel(item.id)}
                  title="Cancel conversion"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/5 text-white border border-white/20 hover:border-cyan-400 hover:text-cyan-300 transition-colors flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Cancel</span>
                </button>
              )}
            </>
          )}

          {item.status === "completed" && (
            <>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-400/10 border border-cyan-400/35 text-cyan-300 mr-1">
                <CheckCircle2 className="w-3 h-3" />
                Ready
              </span>
              {onInspect && item.outputUrl && (
                <button
                  onClick={() => onInspect(item)}
                  title="Preview / Inspect"
                  className="p-2 rounded-lg bg-white/5 border border-white/15 text-white/80 hover:text-cyan-300 hover:border-cyan-400/50 transition-colors"
                >
                  <Eye className="w-4 h-4" />
                </button>
              )}
              {(item.outputBlob || item.outputUrl) && (
                <button
                  onClick={() =>
                    triggerDownload(
                      item.outputBlob || item.outputUrl!,
                      item.outputFilename || `converted.${item.targetFormat.toLowerCase()}`
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5 shadow-[0_0_14px_rgba(34,211,238,0.2)]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
              )}
            </>
          )}

          {(item.status === "error" || item.status === "cancelled") && onRetry && (
            <button
              onClick={() => onRetry(item.id)}
              title="Retry"
              className="p-2 rounded-lg bg-white/5 border border-white/15 text-white/80 hover:text-cyan-300 hover:border-cyan-400/50 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          {item.status !== "processing" && (
            <button
              onClick={() => onRemove(item.id)}
              title="Remove from queue"
              aria-label={`Remove ${item.file.name}`}
              className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      {item.status === "processing" && (
        <div className="mt-3 h-2 w-full bg-black border border-white/10 rounded-full overflow-hidden">
          <div
            className="h-full zf-progress-shimmer transition-all duration-300 rounded-full shadow-[0_0_12px_rgba(34,211,238,0.45)]"
            style={{ width: `${Math.max(4, Math.min(100, item.progress))}%` }}
          />
        </div>
      )}
    </div>
  );
}
