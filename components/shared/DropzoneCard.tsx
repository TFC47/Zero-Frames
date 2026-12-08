"use client";

import React, { useState } from "react";
import { useDropzone, type Accept, type FileRejection } from "react-dropzone";
import { UploadCloud, Plus, AlertCircle, X } from "lucide-react";
import { formatBytes, getFileExtension } from "@/lib/utils/formatters";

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
  accent?: "cyan" | "gold";
}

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
  accent = "cyan",
}: DropzoneCardProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const isGold = accent === "gold";

  const allowedExts = React.useMemo(() => {
    const exts = new Set<string>();
    if (accept) {
      Object.values(accept).forEach((list) => {
        list.forEach((ext) => exts.add(ext.trim().toLowerCase()));
      });
    }
    return exts;
  }, [accept]);

  const handleDrop = (accepted: File[], rejections: FileRejection[]) => {
    const recovered: File[] = [];
    const realRejections: FileRejection[] = [];

    for (const rej of rejections) {
      const ext = getFileExtension(rej.file.name);
      const extWithDot = ext ? `.${ext}` : "";
      const onlyTypeErr =
        rej.errors.length > 0 &&
        rej.errors.every((e) => e.code === "file-invalid-type");
      const sizeOk = rej.file.size <= maxSizeBytes;

      // Mobile OS pickers often report empty or generic MIME types for valid files
      if (onlyTypeErr && sizeOk && extWithDot && allowedExts.has(extWithDot)) {
        recovered.push(rej.file);
      } else {
        realRejections.push(rej);
      }
    }

    let finalAccepted = [...accepted, ...recovered];
    if (!multiple && finalAccepted.length > 1) {
      finalAccepted = [finalAccepted[0]];
    } else if (
      multiple &&
      maxFiles &&
      maxFiles >= 1 &&
      finalAccepted.length > maxFiles
    ) {
      finalAccepted = finalAccepted.slice(0, maxFiles);
    }

    if (realRejections.length > 0) {
      const first = realRejections[0];
      const reason = first.errors[0]?.message || "Unsupported file format";
      setErrorMsg(
        finalAccepted.length > 0
          ? `Skipped ${realRejections.length} file(s): ${first.file.name} (${reason})`
          : `${first.file.name}: ${reason}`
      );
    } else {
      setErrorMsg(null);
    }

    if (finalAccepted.length > 0) {
      onFilesAccepted(finalAccepted);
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
          className={`border border-dashed rounded-xl px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 transition-all cursor-pointer ${
            disabled
              ? "opacity-50 cursor-not-allowed border-white/10 bg-[#060606]"
              : isDragActive
                ? "border-cyan-400 bg-cyan-400/10"
                : "border-white/20 bg-[#060606] hover:border-cyan-400/60 hover:bg-white/[0.03]"
          }`}
        >
          <input {...getInputProps()} />
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-black border border-white/15 flex items-center justify-center">
              <Plus
                className={`w-4 h-4 ${
                  isDragActive ? "text-cyan-400" : "text-cyan-300"
                }`}
              />
            </div>
            <div>
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="text-xs text-white/50">
                {multiple
                  ? "Drop more files to append to queue"
                  : "Drop a file to replace current"}
              </p>
            </div>
          </div>
          {formatBadges.length > 0 && (
            <div className="hidden sm:flex items-center gap-1.5 flex-wrap justify-end max-w-xs">
              {formatBadges.slice(0, 5).map((fmt) => (
                <span
                  key={fmt}
                  className="text-xs font-mono uppercase px-1.5 py-0.5 rounded bg-black text-cyan-300 border border-cyan-400/25"
                >
                  {fmt}
                </span>
              ))}
              {formatBadges.length > 5 && (
                <span className="text-xs font-mono text-white/50">
                  +{formatBadges.length - 5}
                </span>
              )}
            </div>
          )}
        </div>
        {errorMsg && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-black border border-amber-400/50 text-amber-300 text-xs">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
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
        className={`group relative border-2 border-dashed rounded-2xl p-6 sm:p-10 lg:p-14 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
          disabled
            ? "opacity-50 cursor-not-allowed border-white/10 bg-[#060606]"
            : isDragActive
              ? "border-cyan-400 bg-cyan-400/10 scale-[1.005]"
              : "border-white/15 bg-[#060606] hover:border-cyan-400/60 hover:bg-[#090d0f]"
        }`}
      >
        <input {...getInputProps()} />
        <div
          className={`w-16 h-16 rounded-2xl mb-4 flex items-center justify-center border transition-transform duration-200 group-hover:scale-105 ${
            isDragActive
              ? "bg-cyan-400/15 border-cyan-400"
              : isGold
                ? "bg-black border-amber-400/40 group-hover:border-cyan-400"
                : "bg-black border-white/15 group-hover:border-cyan-400/60"
          }`}
        >
          <UploadCloud
            className={`w-8 h-8 transition-colors ${
              isDragActive
                ? "text-cyan-300"
                : isGold
                  ? "text-amber-300 group-hover:text-cyan-300"
                  : "text-cyan-400 group-hover:text-cyan-300"
            }`}
          />
        </div>

        <h3 className="text-lg sm:text-xl font-semibold text-white mb-1.5">
          {title}
        </h3>
        <p className="text-sm text-white/60 max-w-lg mb-4">{subtitle}</p>

        <div className="mb-5">
          <span
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-transform group-hover:scale-[1.03] ${
              isGold
                ? "bg-amber-400/15 border-amber-400/45 text-amber-300"
                : "bg-cyan-400/15 border-cyan-400/45 text-cyan-300"
            }`}
          >
            <UploadCloud className="w-4 h-4" />
            <span className="sm:hidden">Tap to Choose Files</span>
            <span className="hidden sm:inline">Click or Drop Files Here</span>
          </span>
        </div>

        {formatBadges.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 max-w-xl">
            {formatBadges.map((fmt) => (
              <span
                key={fmt}
                className={`text-xs font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                  isDragActive
                    ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-200"
                    : "bg-black border-white/15 text-white/75 group-hover:border-cyan-400/30 group-hover:text-cyan-200"
                }`}
              >
                {fmt}
              </span>
            ))}
          </div>
        )}

        <p className="mt-4 text-xs text-white/45 font-mono">
          {multiple ? "Batch upload enabled" : "Single file workspace"} • Up to{" "}
          {formatBytes(maxSizeBytes, 0)} per file
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-black border border-amber-400/50 text-amber-300 text-xs">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
            {errorMsg}
          </span>
          <button
            onClick={() => setErrorMsg(null)}
            className="p-1 rounded hover:bg-white/10 text-amber-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
