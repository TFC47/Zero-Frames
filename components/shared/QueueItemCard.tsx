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
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewSrc}
          alt={item.file.name}
          className="w-12 h-12 rounded-lg object-cover bg-checkerboard border border-neutral-800 shrink-0"
        />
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
      <div className="w-12 h-12 rounded-lg bg-neutral-950 border border-neutral-800 flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5 text-neutral-400" />
      </div>
    );
  };

  return (
    <div className="bg-neutral-900/80 border border-neutral-800 hover:border-neutral-700/80 rounded-xl p-3.5 transition-colors">
      <div className="flex items-center gap-3.5">
        {renderThumb()}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-medium text-neutral-100 truncate max-w-[240px] sm:max-w-md">
              {item.outputFilename && item.status === "completed"
                ? item.outputFilename
                : item.file.name}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase px-2 py-0.5 rounded-md bg-neutral-950 border border-neutral-800 text-neutral-300">
              <span>{item.sourceFormat || "RAW"}</span>
              <ArrowRight className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-400 font-semibold">{item.targetFormat}</span>
            </span>
          </div>

          <div className="mt-1 flex items-center gap-2.5 flex-wrap text-xs text-neutral-400 font-mono">
            <span>{formatBytes(item.inputSize)}</span>
            {item.outputSize !== undefined && (
              <>
                <span className="text-neutral-600">→</span>
                <span className="text-neutral-200 font-medium">
                  {formatBytes(item.outputSize)}
                </span>
                {delta && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      delta.tone === "positive"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : delta.tone === "negative"
                          ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                          : "bg-neutral-800 text-neutral-400"
                    }`}
                  >
                    {delta.label}
                  </span>
                )}
              </>
            )}
            {item.statusText && (
              <span className="text-neutral-500 font-sans">• {item.statusText}</span>
            )}
            {extraMetaNode}
          </div>

          {item.status === "error" && item.errorMessage && (
            <p className="mt-1 text-xs text-red-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{item.errorMessage}</span>
            </p>
          )}
        </div>

        {/* Status + Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {item.status === "processing" && (
            <>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-blue-400 mr-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {Math.round(item.progress)}%
              </span>
              {onCancel && (
                <button
                  onClick={() => onCancel(item.id)}
                  title="Cancel conversion"
                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-red-500/10 text-red-300 border border-red-500/30 hover:bg-red-500/20 transition-colors flex items-center gap-1"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Cancel</span>
                </button>
              )}
            </>
          )}

          {item.status === "completed" && (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400 mr-1 hidden sm:block" />
              {onInspect && item.outputUrl && (
                <button
                  onClick={() => onInspect(item)}
                  title="Compare Before / After"
                  className="p-2 rounded-lg bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700 transition-colors"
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
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-500 transition-colors flex items-center gap-1.5"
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
              className="p-2 rounded-lg bg-neutral-800 text-neutral-300 hover:text-white hover:bg-neutral-700 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          {item.status !== "processing" && (
            <button
              onClick={() => onRemove(item.id)}
              title="Remove from queue"
              className="p-2 rounded-lg text-neutral-500 hover:text-red-400 hover:bg-neutral-800 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      {item.status === "processing" && (
        <div className="mt-3 h-1.5 w-full bg-neutral-950 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-200 rounded-full"
            style={{ width: `${Math.max(4, Math.min(100, item.progress))}%` }}
          />
        </div>
      )}
    </div>
  );
}
