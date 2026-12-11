"use client";

import React, { useRef, useState } from "react";
import { X, Code2, Copy, Check } from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";

export interface EmbedGeneratorModalProps {
  tools: ToolNavMeta[];
  defaultTool: StudioToolId;
  onClose: () => void;
}

export function EmbedGeneratorModal({
  tools,
  defaultTool,
  onClose,
}: EmbedGeneratorModalProps) {
  const [selectedTool, setSelectedTool] = useState<StudioToolId>(defaultTool);
  const [heightPx, setHeightPx] = useState<number>(760);
  const [copied, setCopied] = useState<boolean>(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useModalFocusTrap(true, dialogRef, onClose, closeBtnRef);

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://zero-frames.vercel.app";

  const embedUrl = `${origin}/embed?tool=${selectedTool}`;
  const snippet = `<iframe src="${embedUrl}" title="Zero-Frames — Open-Source Toolkit" width="100%" height="${heightPx}" style="border:1px solid rgba(34,211,238,0.3);border-radius:16px;background:#000;" allow="clipboard-write" loading="lazy"></iframe>\n<p style="font-size:12px;opacity:0.75;">Powered by <a href="${origin}" target="_blank" rel="noopener">Zero-Frames</a></p>`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(snippet).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-zf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Embed Zero-Frames Widget"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-zf-scale-in bg-[#060606] border border-cyan-400/45 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Code2 className="w-5 h-5 text-cyan-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                Embed Zero-Frames Widget on Any Website
              </h3>
              <p className="text-xs text-white/65">
                Drop-in iframe widget for your docs or site running inside browser memory
              </p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/5 border border-white/15 text-white/70 hover:text-white"
            aria-label="Close embed modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="text-white/65 block mb-1">Default Pre-Loaded Tool</label>
            <select
              value={selectedTool}
              onChange={(e) => setSelectedTool(e.target.value as StudioToolId)}
              className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-cyan-400"
            >
              {tools.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-white/65 block mb-1">Iframe Height (px)</label>
            <input
              type="number"
              min={480}
              max={1600}
              value={heightPx}
              onChange={(e) =>
                setHeightPx(Math.max(480, Math.min(1600, Number(e.target.value) || 760)))
              }
              className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 font-mono text-white focus:outline-none focus:border-cyan-400"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono text-cyan-300">HTML Embed Snippet</span>
            <button
              type="button"
              onClick={handleCopy}
              className="px-3 py-1 rounded-lg bg-cyan-400 text-black font-semibold hover:bg-cyan-300 inline-flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Copied Snippet" : "Copy HTML"}
            </button>
          </div>
          <pre className="bg-black border border-white/15 rounded-xl p-3.5 text-[11px] font-mono text-white/85 overflow-x-auto whitespace-pre-wrap break-all">
            {snippet}
          </pre>
        </div>
      </div>
    </div>
  );
}
