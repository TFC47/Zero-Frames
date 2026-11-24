"use client";

import React, { useState } from "react";
import { useDropzone, type Accept, type FileRejection } from "react-dropzone";
import { UploadCloud, Plus, AlertCircle, X } from "lucide-react";
import { formatBytes } from "@/lib/utils/formatters";

export interface DropzoneCardProps {
  onFilesAccepted: (files: File[]) => void;
  accept?: Accept;
  multiple?: boolean;
  maxFiles?: number;
  maxSizeBytes?: number;
  title?: string;
  subtitle?: string;
  formatBadges?: string[];
  compact?: boolean;
  disabled?: boolean;
  accent?: "emerald" | "blue" | "purple" | "amber" | "rose";
}

const ACCENT_STYLES: Record<
  NonNullable<DropzoneCardProps["accent"]>,
  { activeBorder: string; activeBg: string; iconActive: string; badge: string }
> = {
  emerald: {
    activeBorder: "border-emerald-500",
    activeBg: "bg-emerald-500/10",
    iconActive: "text-emerald-400",
    badge: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  },
  blue: {
    activeBorder: "border-blue-500",
    activeBg: "bg-blue-500/10",
    iconActive: "text-blue-400",
    badge: "border-blue-500/30 bg-blue-500/10 text-blue-300",
  },
  purple: {
    activeBorder: "border-purple-500",
    activeBg: "bg-purple-500/10",
    iconActive: "text-purple-400",
    badge: "border-purple-500/30 bg-purple-500/10 text-purple-300",
  },
  amber: {
    activeBorder: "border-amber-500",
    activeBg: "bg-amber-500/10",
    iconActive: "text-amber-400",
    badge: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  },
  rose: {
    activeBorder: "border-rose-500",
    activeBg: "bg-rose-500/10",
    iconActive: "text-rose-400",
    badge: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  },
};

export function DropzoneCard({
  onFilesAccepted,
  accept,
  multiple = true,
  maxFiles,
  maxSizeBytes = 2 * 1024 * 1024 * 1024, // 2GB default safety cap
  title = "Drop files here or click to browse",
  subtitle = "Supports batch drag-and-drop with instant local validation",
  formatBadges = [],
  compact = false,
  disabled = false,
  accent = "emerald",
}: DropzoneCardProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const styles = ACCENT_STYLES[accent];

  const handleDrop = (accepted: File[], rejections: FileRejection[]) => {
    if (rejections.length > 0) {
      const first = rejections[0];
      const reason = first.errors[0]?.message || "Unsupported file format";
      setErrorMsg(`${first.file.name}: ${reason}`);
    } else {
      setErrorMsg(null);
    }
    if (accepted.length > 0) {
      onFilesAccepted(accepted);
    }
  };

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: handleDrop,
    accept,
    multiple,
    maxFiles,
    maxSize: maxSizeBytes,
    disabled,
  });

  if (compact) {
    return (
      <div className="space-y-2">
        <div
          {...getRootProps()}
          className={`border border-dashed rounded-xl px-4 py-3 flex items-center justify-between transition-all cursor-pointer ${
            disabled
              ? "opacity-50 cursor-not-allowed border-neutral-800 bg-neutral-900/40"
              : isDragActive
                ? `${styles.activeBorder} ${styles.activeBg}`
                : "border-neutral-700/80 bg-neutral-900/50 hover:border-neutral-500 hover:bg-neutral-800/50"
          }`}
        >
          <input {...getInputProps()} />
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-neutral-800 border border-neutral-700 flex items-center justify-center">
              <Plus className={`w-4 h-4 ${isDragActive ? styles.iconActive : "text-neutral-300"}`} />
            </div>
            <div>
              <p className="text-sm font-medium text-neutral-200">{title}</p>
              <p className="text-xs text-neutral-500">
                {multiple ? "Drop more files to append to queue" : "Drop a file to replace current"}
              </p>
            </div>
          </div>
          {formatBadges.length > 0 && (
            <div className="hidden sm:flex items-center gap-1.5 flex-wrap justify-end max-w-xs">
              {formatBadges.slice(0, 5).map((fmt) => (
                <span
                  key={fmt}
                  className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-400 border border-neutral-700/60"
                >
                  {fmt}
                </span>
              ))}
              {formatBadges.length > 5 && (
                <span className="text-[10px] font-mono text-neutral-500">
                  +{formatBadges.length - 5}
                </span>
              )}
            </div>
          )}
        </div>
        {errorMsg && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              {errorMsg}
            </span>
            <button onClick={() => setErrorMsg(null)} className="hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className={`group relative border-2 border-dashed rounded-2xl p-10 sm:p-14 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
          disabled
            ? "opacity-50 cursor-not-allowed border-neutral-800 bg-neutral-900/40"
            : isDragActive
              ? `${styles.activeBorder} ${styles.activeBg} scale-[1.005]`
              : "border-neutral-800 bg-neutral-900/40 hover:border-neutral-600 hover:bg-neutral-900/80"
        }`}
      >
        <input {...getInputProps()} />
        <div
          className={`w-16 h-16 rounded-2xl mb-4 flex items-center justify-center border transition-transform duration-200 group-hover:scale-105 ${
            isDragActive
              ? `${styles.activeBg} ${styles.activeBorder}`
              : "bg-neutral-900 border-neutral-800"
          }`}
        >
          <UploadCloud
            className={`w-8 h-8 transition-colors ${
              isDragActive ? styles.iconActive : "text-neutral-400 group-hover:text-emerald-400"
            }`}
          />
        </div>

        <h3 className="text-lg sm:text-xl font-semibold text-neutral-100 mb-1.5">{title}</h3>
        <p className="text-sm text-neutral-400 max-w-lg mb-5">{subtitle}</p>

        {formatBadges.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-xl">
            {formatBadges.map((fmt) => (
              <span
                key={fmt}
                className={`text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                  isDragActive
                    ? styles.badge
                    : "bg-neutral-950/80 border-neutral-800 text-neutral-400"
                }`}
              >
                {fmt}
              </span>
            ))}
          </div>
        )}

        <p className="mt-4 text-[11px] text-neutral-500 font-mono">
          {multiple ? "Batch upload enabled" : "Single file workspace"} • Up to{" "}
          {formatBytes(maxSizeBytes, 0)} per file
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            {errorMsg}
          </span>
          <button
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded hover:bg-red-500/20 text-red-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
