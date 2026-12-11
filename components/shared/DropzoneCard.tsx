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
  limitNote?: string;
  title?: string;
  subtitle?: string;
  formatBadges?: string[];
  compact?: boolean;
  disabled?: boolean;
  accent?: "cyan";
}

export function DropzoneCard({
  onFilesAccepted,
  accept,
  multiple = true,
  maxFiles,
  maxSizeBytes = 250 * 1024 * 1024, // 250MB realistic browser memory ceiling
  limitNote,
  title = "Drop files here or click to browse",
  subtitle = "Supports batch drag-and-drop with instant local validation",
  formatBadges = [],
  compact = false,
  disabled = false,
}: DropzoneCardProps) {
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
      const sizeOk = rej.file.size > 0 && rej.file.size <= maxSizeBytes;

      // Mobile OS pickers often report empty or generic MIME types for valid files
      if (onlyTypeErr && sizeOk && extWithDot && allowedExts.has(extWithDot)) {
        recovered.push(rej.file);
      } else {
        realRejections.push(rej);
      }
    }

    const combined = [...accepted, ...recovered];
    const nonEmptyAccepted = combined.filter((file) => {
      if (file.size === 0) {
        realRejections.push({
          file,
          errors: [{ code: "file-too-small", message: "File is empty (0 bytes)" }],
        });
        return false;
      }
      return true;
    });

    let finalAccepted = nonEmptyAccepted;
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
      const reason =
        first.file.size === 0
          ? "File is empty (0 bytes) and cannot be processed"
          : first.errors[0]?.message || "Unsupported file format";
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
    minSize: 1,
    maxSize: maxSizeBytes,
    disabled,
  });

  if (compact) {
    return (
      <div className="space-y-2">
        <div
          {...getRootProps({ role: "button", "aria-label": title })}
          className={`group border border-dashed rounded-xl px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 transition-all duration-200 cursor-pointer ${
            disabled
              ? "opacity-50 cursor-not-allowed border-white/10 bg-[#060606]"
              : isDragActive
                ? "border-cyan-400 bg-cyan-400/12 scale-[1.005] shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                : "border-white/20 bg-[#060606] hover:border-cyan-400/65 hover:bg-[#080d0f]"
          }`}
        >
          <input {...getInputProps()} />
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-black border border-white/15 group-hover:border-cyan-400/50 flex items-center justify-center transition-all group-hover:scale-105">
              <Plus
                className={`w-4 h-4 transition-transform duration-200 ${
                  isDragActive ? "text-cyan-400 rotate-90" : "text-cyan-300 group-hover:rotate-90"
                }`}
              />
            </div>
            <div>
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="text-xs text-white/65">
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
                <span className="text-xs font-mono text-white/60">
                  +{formatBadges.length - 5}
                </span>
              )}
            </div>
          )}
        </div>
        {errorMsg && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#081216] border border-cyan-400/45 text-white text-xs">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss file error"
              className="text-white/70 hover:text-white"
            >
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
        {...getRootProps({ role: "button", "aria-label": title })}
        className={`group relative overflow-hidden border-2 border-dashed rounded-2xl p-6 sm:p-10 lg:p-14 flex flex-col items-center justify-center text-center transition-all duration-300 cursor-pointer ${
          disabled
            ? "opacity-50 cursor-not-allowed border-white/10 bg-[#060606]"
            : isDragActive
              ? "border-cyan-400 bg-[#081216] scale-[1.01] shadow-[0_0_36px_rgba(34,211,238,0.2)]"
              : "border-white/15 bg-[#060606] hover:border-cyan-400/65 hover:bg-[#080d0f] hover:shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
        }`}
      >
        <input {...getInputProps()} />

        {/* Subtle dot grid & animated architectural corner brackets */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 zf-grid-bg transition-opacity duration-300 ${
            isDragActive ? "opacity-90" : "opacity-25 group-hover:opacity-60"
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 rounded-tl-md transition-all duration-300 ${
            isDragActive
              ? "border-cyan-300 w-5 h-5"
              : "border-white/20 group-hover:border-cyan-400/80 group-hover:top-2.5 group-hover:left-2.5"
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 rounded-tr-md transition-all duration-300 ${
            isDragActive
              ? "border-cyan-300 w-5 h-5"
              : "border-white/20 group-hover:border-cyan-400/80 group-hover:top-2.5 group-hover:right-2.5"
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 rounded-bl-md transition-all duration-300 ${
            isDragActive
              ? "border-cyan-300 w-5 h-5"
              : "border-white/20 group-hover:border-cyan-400/80 group-hover:bottom-2.5 group-hover:left-2.5"
          }`}
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 rounded-br-md transition-all duration-300 ${
            isDragActive
              ? "border-cyan-300 w-5 h-5"
              : "border-white/20 group-hover:border-cyan-400/80 group-hover:bottom-2.5 group-hover:right-2.5"
          }`}
        />

        <div
          className={`relative w-16 h-16 rounded-2xl mb-4 flex items-center justify-center border transition-all duration-300 group-hover:scale-105 ${
            isDragActive
              ? "bg-cyan-400/20 border-cyan-400 shadow-[0_0_24px_rgba(34,211,238,0.28)]"
              : "bg-black border-white/15 group-hover:border-cyan-400/65 group-hover:shadow-[0_0_20px_rgba(34,211,238,0.14)]"
          }`}
        >
          <UploadCloud
            className={`w-8 h-8 transition-colors animate-zf-float ${
              isDragActive
                ? "text-cyan-300"
                : "text-cyan-400 group-hover:text-cyan-300"
            }`}
          />
        </div>

        <h3 className="relative text-lg sm:text-xl font-semibold text-white mb-1.5">
          {isDragActive ? "Release to Drop Into Local Queue" : title}
        </h3>
        <p className="relative text-sm text-white/60 max-w-lg mb-4">{subtitle}</p>

        <div className="relative mb-5">
          <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold border transition-all duration-200 group-hover:scale-[1.04] bg-cyan-400/15 border-cyan-400/45 text-cyan-300 group-hover:bg-cyan-400 group-hover:text-black">
            <UploadCloud className="w-4 h-4" />
            <span>Drop or Select Files</span>
          </span>
        </div>

        {formatBadges.length > 0 && (
          <div className="relative flex flex-wrap items-center justify-center gap-1.5 max-w-xl">
            {formatBadges.map((fmt) => (
              <span
                key={fmt}
                className={`text-xs font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border transition-colors ${
                  isDragActive
                    ? "border-cyan-400/60 bg-cyan-400/15 text-cyan-200"
                    : "bg-black border-white/15 text-white/80 group-hover:border-cyan-400/35 group-hover:text-cyan-200"
                }`}
              >
                {fmt}
              </span>
            ))}
          </div>
        )}

        <p className="relative mt-4 text-xs text-white/60 font-mono">
          {limitNote ||
            `${multiple ? "Batch upload enabled" : "Single file workspace"} • Realistic limit: ${formatBytes(maxSizeBytes, 0)} per file`}
        </p>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-[#081216] border border-cyan-400/45 text-white text-xs">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-cyan-400" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss file error"
            className="p-1 rounded hover:bg-white/10 text-white/75 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
