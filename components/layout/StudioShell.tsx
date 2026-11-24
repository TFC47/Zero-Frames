"use client";

import React, { useEffect, useState } from "react";
import {
  Film,
  Image as ImageIcon,
  Sparkles,
  FileText,
  Clapperboard,
  ShieldCheck,
  Zap,
  Menu,
  X,
  Layers,
} from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";

export const STUDIO_TOOLS: ToolNavMeta[] = [
  {
    id: "image-converter",
    name: "Image Converter & Optimizer",
    shortName: "Image Studio",
    tagline: "Cross-convert JPG, PNG, WEBP, AVIF, BMP, TIFF, ICO & HEIC with EXIF control",
    badge: "8 Formats",
    shortcut: "Alt+1",
    accentFrom: "from-emerald-400",
    accentTo: "to-teal-400",
  },
  {
    id: "media-converter",
    name: "Audio & Video Converter",
    shortName: "A/V Converter",
    tagline: "Full transcoding & audio extraction across 12 studio containers & codecs",
    badge: "FFmpeg",
    shortcut: "Alt+2",
    accentFrom: "from-blue-400",
    accentTo: "to-cyan-400",
  },
  {
    id: "gif-studio",
    name: "GIF Studio & Cropper",
    shortName: "GIF Studio",
    tagline: "Video ↔ GIF, Frame Sequencer, Visual Crop, Trim & 2-Pass Palette",
    badge: "2-Pass HD",
    shortcut: "Alt+3",
    accentFrom: "from-violet-400",
    accentTo: "to-fuchsia-400",
  },
  {
    id: "pdf-editor",
    name: "Complete PDF Editor",
    shortName: "PDF Studio",
    tagline: "Merge, Split, Reorder, Annotate, Sign, Redact, Compress & Rasterize",
    badge: "Lossless",
    shortcut: "Alt+4",
    accentFrom: "from-amber-400",
    accentTo: "to-orange-400",
  },
  {
    id: "bg-remover",
    name: "AI Background Remover",
    shortName: "BG Remover AI",
    tagline: "ISNet Segmentation + Guided Alpha Matting + Interactive Brush Refine",
    badge: "AI Matting",
    shortcut: "Alt+5",
    accentFrom: "from-rose-400",
    accentTo: "to-pink-400",
  },
];

const TOOL_ICONS: Record<StudioToolId, React.ComponentType<{ className?: string }>> = {
  "image-converter": ImageIcon,
  "media-converter": Film,
  "gif-studio": Clapperboard,
  "pdf-editor": FileText,
  "bg-remover": Sparkles,
};

export interface StudioShellProps {
  activeTool: StudioToolId;
  onSelectTool: (tool: StudioToolId) => void;
  children: React.ReactNode;
}

export function StudioShell({
  activeTool,
  onSelectTool,
  children,
}: StudioShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const currentMeta =
    STUDIO_TOOLS.find((t) => t.id === activeTool) ?? STUDIO_TOOLS[0];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < STUDIO_TOOLS.length) {
        e.preventDefault();
        onSelectTool(STUDIO_TOOLS[idx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelectTool]);

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-50 flex flex-col lg:flex-row font-sans">
      {/* Mobile Top Bar */}
      <div className="lg:hidden sticky top-0 z-40 bg-neutral-950/90 backdrop-blur-md border-b border-neutral-800 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Layers className="w-4 h-4 text-neutral-950 stroke-[2.5]" />
          </div>
          <span className="text-lg font-bold tracking-tight bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
            Zero-Frames
          </span>
        </div>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg bg-neutral-900 border border-neutral-800 text-neutral-300"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Sidebar Navigation */}
      <aside
        className={`${
          mobileMenuOpen ? "fixed inset-x-0 top-[57px] bottom-0 z-30 flex" : "hidden"
        } lg:flex lg:sticky lg:top-0 lg:h-screen w-full lg:w-72 shrink-0 bg-neutral-950 border-r border-neutral-800/90 flex-col justify-between p-4 overflow-y-auto`}
      >
        <div className="space-y-6">
          {/* Brand Header */}
          <div className="hidden lg:flex items-center gap-3 px-2 pt-1">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-emerald-500/20">
              <Layers className="w-5 h-5 text-neutral-950 stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold tracking-tight bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
                  Zero-Frames
                </span>
                <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Studio
                </span>
              </div>
              <p className="text-[11px] text-neutral-500">
                All-in-One Media & PDF Suite
              </p>
            </div>
          </div>

          {/* Tool Navigation List */}
          <nav className="space-y-1.5" aria-label="Studio Modules">
            <p className="px-2.5 text-[10px] font-mono uppercase tracking-widest text-neutral-500 mb-2">
              Core Workspaces
            </p>
            {STUDIO_TOOLS.map((tool) => {
              const Icon = TOOL_ICONS[tool.id];
              const isActive = tool.id === activeTool;
              return (
                <button
                  key={tool.id}
                  onClick={() => {
                    onSelectTool(tool.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left rounded-xl p-2.5 transition-all flex items-center gap-3 group border ${
                    isActive
                      ? "bg-neutral-900 border-neutral-700/90 shadow-lg shadow-black/40"
                      : "border-transparent hover:bg-neutral-900/60 hover:border-neutral-800/70"
                  }`}
                >
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-all ${
                      isActive
                        ? `bg-gradient-to-br ${tool.accentFrom} ${tool.accentTo} text-neutral-950 shadow-md`
                        : "bg-neutral-900 border border-neutral-800 text-neutral-400 group-hover:text-neutral-200"
                    }`}
                  >
                    <Icon className="w-4 h-4 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-sm font-medium truncate ${
                          isActive ? "text-white" : "text-neutral-300 group-hover:text-white"
                        }`}
                      >
                        {tool.shortName}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          isActive
                            ? "bg-neutral-800 text-emerald-300 border border-neutral-700"
                            : "text-neutral-500 bg-neutral-900/80"
                        }`}
                      >
                        {tool.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-neutral-500 truncate mt-0.5">
                      {tool.name}
                    </p>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Studio Telemetry Footer */}
        <div className="mt-6 pt-4 border-t border-neutral-900 space-y-2.5">
          <div className="rounded-xl bg-neutral-900/70 border border-neutral-800/80 p-3 space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Private Local Pipeline</span>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              Zero external cloud storage. Files process directly in WASM/WebGPU & local memory with auto URL cleanup.
            </p>
            <div className="flex items-center justify-between pt-1 text-[10px] font-mono text-neutral-500">
              <span className="flex items-center gap-1">
                <Zap className="w-3 h-3 text-blue-400" /> Shortcuts
              </span>
              <span>Alt + 1..5</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Studio Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Workspace Header */}
        <header className="border-b border-neutral-800/80 bg-neutral-950/70 backdrop-blur-sm px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1
                className={`text-2xl font-bold tracking-tight bg-gradient-to-r ${currentMeta.accentFrom} ${currentMeta.accentTo} bg-clip-text text-transparent`}
              >
                {currentMeta.name}
              </h1>
              <span className="hidden sm:inline-block text-[11px] font-mono px-2 py-0.5 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-400">
                {currentMeta.shortcut}
              </span>
            </div>
            <p className="text-sm text-neutral-400 mt-0.5">{currentMeta.tagline}</p>
          </div>

          {/* Quick Pill Bar on Desktop */}
          <div className="hidden xl:flex items-center gap-1.5 bg-neutral-900/80 border border-neutral-800 rounded-xl p-1">
            {STUDIO_TOOLS.map((t) => {
              const active = t.id === activeTool;
              return (
                <button
                  key={t.id}
                  onClick={() => onSelectTool(t.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    active
                      ? "bg-neutral-800 text-white shadow-sm border border-neutral-700"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {t.shortName}
                </button>
              );
            })}
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
