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
  Crown,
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
  },
  {
    id: "media-converter",
    name: "Audio & Video Converter",
    shortName: "A/V Converter",
    tagline: "Full transcoding & audio extraction across 12 studio containers & codecs",
    badge: "FFmpeg",
    shortcut: "Alt+2",
  },
  {
    id: "gif-studio",
    name: "GIF Studio & Cropper",
    shortName: "GIF Studio",
    tagline: "Video ↔ GIF, Frame Sequencer, Visual Crop, Trim & 2-Pass Palette",
    badge: "2-Pass HD",
    isGoldBadge: true,
    shortcut: "Alt+3",
  },
  {
    id: "pdf-editor",
    name: "Complete PDF Editor",
    shortName: "PDF Studio",
    tagline: "Merge, Split, Reorder, Annotate, Sign, Redact, Compress & Rasterize",
    badge: "Lossless",
    shortcut: "Alt+4",
  },
  {
    id: "bg-remover",
    name: "AI Background Remover",
    shortName: "BG Remover AI",
    tagline: "ISNet Segmentation + Guided Alpha Matting + Interactive Brush Refine",
    badge: "AI Pro",
    isGoldBadge: true,
    shortcut: "Alt+5",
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
    document.body.style.overflow = mobileMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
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

  const renderSidebarContent = (isDrawer: boolean) => (
    <>
      <div className="space-y-6">
        {/* Brand Header */}
        <div
          className={`${
            isDrawer ? "flex justify-between" : "hidden lg:flex"
          } items-center gap-3 px-2 pt-1`}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-400 flex items-center justify-center shadow-[0_0_24px_rgba(34,211,238,0.3)] shrink-0">
              <Layers className="w-5 h-5 text-black stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold tracking-tight text-white">
                  Zero<span className="text-cyan-400">-Frames</span>
                </span>
                {/* Special Gold Prestige Badge */}
                <span className="inline-flex items-center gap-1 text-xs font-mono uppercase px-1.5 py-0.5 rounded bg-amber-400/10 text-amber-300 border border-amber-400/40">
                  <Crown className="w-3 h-3 text-amber-400" />
                  Studio
                </span>
              </div>
              <p className="text-xs text-white/45">
                All-in-One Media & PDF Suite
              </p>
            </div>
          </div>

          {isDrawer && (
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="p-2 rounded-lg bg-white/5 border border-white/15 text-white hover:border-cyan-400/50"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Tool Navigation List */}
        <nav className="space-y-1.5" aria-label="Studio Modules">
          <p className="px-2.5 text-xs font-mono uppercase tracking-widest text-white/40 mb-2">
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
                    ? "bg-[#080d0f] border-cyan-400/50 shadow-[0_0_20px_rgba(34,211,238,0.08)]"
                    : "border-transparent hover:bg-white/[0.04] hover:border-white/10"
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-all ${
                    isActive
                      ? "bg-cyan-400 text-black shadow-[0_0_16px_rgba(34,211,238,0.35)]"
                      : "bg-white/[0.04] border border-white/10 text-white/65 group-hover:text-cyan-300 group-hover:border-cyan-400/30"
                  }`}
                >
                  <Icon className="w-4 h-4 stroke-[2.2]" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-sm font-medium truncate ${
                        isActive ? "text-white" : "text-white/75 group-hover:text-white"
                      }`}
                    >
                      {tool.shortName}
                    </span>
                    <span
                      className={`text-xs font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                        tool.isGoldBadge
                          ? "bg-amber-400/10 text-amber-300 border-amber-400/35"
                          : isActive
                            ? "bg-cyan-400/15 text-cyan-300 border-cyan-400/40"
                            : "text-white/50 bg-white/[0.03] border-white/10"
                      }`}
                    >
                      {tool.badge}
                    </span>
                  </div>
                  <p className="text-xs text-white/45 truncate mt-0.5">
                    {tool.name}
                  </p>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Studio Telemetry Footer */}
      <div className="mt-6 pt-4 border-t border-white/10 space-y-2.5">
        <div className="rounded-xl bg-[#060606] border border-white/10 p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-cyan-300">
            <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
            <span>Private Local Pipeline</span>
          </div>
          <p className="text-xs text-white/55 leading-relaxed">
            Zero external cloud storage. Files process directly in WASM/WebGPU & local memory with auto URL cleanup.
          </p>
          <div className="flex items-center justify-between pt-1 text-xs font-mono text-white/45">
            <span className="flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-amber-400" /> Shortcuts
            </span>
            <span className="text-white/70">Alt + 1..5</span>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-black text-white flex flex-col lg:flex-row font-sans">
      {/* Mobile Top Bar */}
      <div className="lg:hidden sticky top-0 z-40 bg-black/95 backdrop-blur-md border-b border-white/10 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-400 flex items-center justify-center shadow-[0_0_20px_rgba(34,211,238,0.3)]">
            <Layers className="w-4 h-4 text-black stroke-[2.5]" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">
            Zero<span className="text-cyan-400">-Frames</span>
          </span>
          <span className="text-xs font-mono uppercase px-1.5 py-0.5 rounded bg-amber-400/10 text-amber-300 border border-amber-400/35">
            PRO
          </span>
        </div>
        <button
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 rounded-lg bg-white/5 border border-white/15 text-white hover:border-cyan-400/50"
          aria-label="Toggle navigation"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Animated Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm animate-zf-backdrop"
          />
          <aside className="fixed inset-y-0 left-0 w-[86vw] max-w-sm bg-black border-r border-white/15 flex flex-col justify-between p-4 overflow-y-auto animate-zf-drawer">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Desktop Fixed-Pixel Sidebar Navigation */}
      <aside className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen lg:w-[264px] xl:w-[292px] shrink-0 bg-black border-r border-white/10 flex-col justify-between p-4 overflow-y-auto">
        {renderSidebarContent(false)}
      </aside>

      {/* Main Studio Workspace */}
      <div className="flex-1 min-w-0 flex flex-col bg-black">
        {/* Workspace Header */}
        <header className="border-b border-white/10 bg-black/85 backdrop-blur-sm px-4 sm:px-6 py-4 sm:py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight text-white">
                {currentMeta.name.split("&")[0]}
                {currentMeta.name.includes("&") && (
                  <span className="text-cyan-400">
                    &{currentMeta.name.split("&").slice(1).join("&")}
                  </span>
                )}
              </h1>
              {currentMeta.isGoldBadge ? (
                <span className="hidden sm:inline-block text-xs font-mono px-2 py-0.5 rounded-md bg-amber-400/10 border border-amber-400/40 text-amber-300">
                  {currentMeta.badge}
                </span>
              ) : (
                <span className="hidden sm:inline-block text-xs font-mono px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/10 text-cyan-300">
                  {currentMeta.shortcut}
                </span>
              )}
            </div>
            <p className="text-sm text-white/65 mt-0.5">{currentMeta.tagline}</p>
          </div>

          {/* Quick Pill Bar on Desktop */}
          <div className="hidden xl:flex items-center gap-1 bg-[#060606] border border-white/10 rounded-xl p-1">
            {STUDIO_TOOLS.map((t) => {
              const active = t.id === activeTool;
              return (
                <button
                  key={t.id}
                  onClick={() => onSelectTool(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    active
                      ? "bg-cyan-400 text-black font-semibold shadow-sm"
                      : "text-white/60 hover:text-white hover:bg-white/[0.04]"
                  }`}
                >
                  {t.shortName}
                </button>
              );
            })}
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-3 sm:p-5 lg:p-6 xl:p-8 pb-28 lg:pb-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Thumb-Friendly Mobile Bottom Navigation Dock */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-black/95 backdrop-blur-xl border-t border-white/15 px-1.5 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))]"
      >
        <div className="grid grid-cols-5 gap-1">
          {STUDIO_TOOLS.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            const isActive = tool.id === activeTool;
            const mobileLabel =
              tool.id === "image-converter"
                ? "Image"
                : tool.id === "media-converter"
                  ? "A/V"
                  : tool.id === "gif-studio"
                    ? "GIF"
                    : tool.id === "pdf-editor"
                      ? "PDF"
                      : "AI BG";
            return (
              <button
                key={tool.id}
                onClick={() => {
                  onSelectTool(tool.id);
                  setMobileMenuOpen(false);
                }}
                className={`min-h-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition-all ${
                  isActive
                    ? tool.isGoldBadge
                      ? "bg-amber-400/15 text-amber-300 border border-amber-400/40"
                      : "bg-cyan-400/15 text-cyan-300 border border-cyan-400/40"
                    : "text-white/60 border border-transparent hover:text-white"
                }`}
              >
                <Icon
                  className={`w-4 h-4 mb-0.5 transition-transform duration-200 ${
                    isActive ? "scale-110" : ""
                  }`}
                />
                <span className="text-[12px] font-semibold leading-tight truncate max-w-full">
                  {mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
