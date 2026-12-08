"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Film,
  Image as ImageIcon,
  Sparkles,
  FileText,
  FileImage,
  Clapperboard,
  Menu,
  X,
  Layers,
  Code2,
  Github,
  ArrowUpRight,
  Zap,
  ScanText,
  Shapes,
  Workflow,
  Rocket,
} from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { EmbedGeneratorModal } from "@/components/shared/EmbedGeneratorModal";
import { HeroSection } from "./HeroSection";
import { AboutSection } from "./AboutSection";
import { FooterSection } from "./FooterSection";

export const STUDIO_TOOLS: ToolNavMeta[] = [
  {
    id: "image-converter",
    name: "Image Converter & Optimizer",
    shortName: "Image",
    tagline:
      "Cross-convert JPG, PNG, WEBP, AVIF, BMP, TIFF, ICO & HEIC with EXIF control",
    badge: "8 Formats",
    shortcut: "Alt+1",
  },
  {
    id: "media-converter",
    name: "Audio & Video Converter",
    shortName: "Audio / Video",
    tagline:
      "Full transcoding & audio extraction across 12 containers and codecs",
    badge: "FFmpeg",
    shortcut: "Alt+2",
  },
  {
    id: "gif-studio",
    name: "GIF Converter & Cropper",
    shortName: "GIF Tool",
    tagline:
      "Video ↔ GIF, Frame Sequencer, Visual Crop, Trim & 2-Pass Palette",
    badge: "2-Pass HD",
    shortcut: "Alt+3",
  },
  {
    id: "pdf-editor",
    name: "Complete PDF Editor",
    shortName: "PDF Editor",
    tagline:
      "Merge, Split, Reorder, Annotate, Sign, Redact, Compress & Images → PDF",
    badge: "Lossless",
    shortcut: "Alt+4",
  },
  {
    id: "pdf-to-image",
    name: "PDF to Image Converter",
    shortName: "PDF to Image",
    tagline:
      "Extract and export crisp PDF pages as PNG, JPG, or WEBP at up to 300 DPI",
    badge: "300 DPI",
    shortcut: "Alt+5",
  },
  {
    id: "bg-remover",
    name: "AI Background Remover",
    shortName: "BG Remover",
    tagline:
      "ISNet Neural Segmentation + Batch E-Commerce Framing & Touch-Up Brush",
    badge: "ISNet AI",
    shortcut: "Alt+6",
  },
  {
    id: "ocr-tool",
    name: "Local OCR & Searchable PDF",
    shortName: "Local OCR",
    tagline:
      "Extract text from scanned PDFs & screenshots in 10 languages via Tesseract WASM",
    badge: "OCR PDF",
    shortcut: "Alt+7",
  },
  {
    id: "svg-icons",
    name: "SVG Optimizer & App Icon Bundle",
    shortName: "SVG & Icons",
    tagline:
      "Minify SVGs and generate favicon.ico + PWA icons + Apple Touch icon ZIP bundles",
    badge: "Vector / ICO",
    shortcut: "Alt+8",
  },
  {
    id: "pipelines",
    name: "Chained Multi-Step Pipelines",
    shortName: "Pipelines",
    tagline:
      "Automate Resize → Budget → AI Cutout → PDF steps & Portal Pre-Flight Validation",
    badge: "Recipes",
    shortcut: "Alt+9",
  },
  {
    id: "launch-kit",
    name: "Launch Kit & Device Mockups",
    shortName: "Launch Kit",
    tagline:
      "1-Click 6-platform Amazon/Shopify/Reels/OG assets + SaaS macOS/Browser/Phone mockups",
    badge: "Marketing",
    shortcut: "Alt+0",
  },
];

const TOOL_ICONS: Record<
  StudioToolId,
  React.ComponentType<{ className?: string }>
> = {
  "image-converter": ImageIcon,
  "media-converter": Film,
  "gif-studio": Clapperboard,
  "pdf-editor": FileText,
  "pdf-to-image": FileImage,
  "bg-remover": Sparkles,
  "ocr-tool": ScanText,
  "svg-icons": Shapes,
  pipelines: Workflow,
  "launch-kit": Rocket,
};

export interface StudioShellProps {
  activeTool: StudioToolId;
  onSelectTool: (tool: StudioToolId) => void;
  seoEntry?: SeoToolEntry;
  children: React.ReactNode;
}

export function StudioShell({
  activeTool,
  onSelectTool,
  seoEntry,
  children,
}: StudioShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showEmbedModal, setShowEmbedModal] = useState(false);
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
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setShowEmbedModal(false);
      }
      if (!e.altKey) return;
      const idx = e.key === "0" ? 9 : Number(e.key) - 1;
      if (idx >= 0 && idx < STUDIO_TOOLS.length) {
        e.preventDefault();
        onSelectTool(STUDIO_TOOLS[idx].id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelectTool]);

  useEffect(() => {
    const onSharedFiles = (ev: Event) => {
      const files = (ev as CustomEvent<{ files?: File[] }>).detail?.files;
      if (!files || files.length === 0) return;
      const first = files[0];
      const lower = first.name.toLowerCase();
      if (first.type === "application/pdf" || lower.endsWith(".pdf")) {
        onSelectTool("pdf-editor");
      } else if (first.type === "image/svg+xml" || lower.endsWith(".svg")) {
        onSelectTool("svg-icons");
      } else if (
        first.type.startsWith("audio/") ||
        first.type.startsWith("video/")
      ) {
        onSelectTool("media-converter");
      } else {
        onSelectTool("image-converter");
      }
      document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" });
    };
    window.addEventListener("zf:shared-files", onSharedFiles);
    return () => window.removeEventListener("zf:shared-files", onSharedFiles);
  }, [onSelectTool]);

  const handleSelectAndScroll = (tool: StudioToolId) => {
    onSelectTool(tool);
    setMobileMenuOpen(false);
    if (typeof document !== "undefined") {
      document
        .getElementById("workspace")
        ?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col font-sans pb-24 md:pb-0">
      {/* Sticky Full-Width Navbar */}
      <header className="sticky top-0 z-40 bg-black/90 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-400 flex items-center justify-center shadow-[0_0_20px_rgba(34,211,238,0.28)] shrink-0">
              <Layers className="w-5 h-5 text-black stroke-[2.5]" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                Zero<span className="text-cyan-400">-Frames</span>
              </span>
              <span className="text-xs font-mono uppercase px-2 py-0.5 rounded-md bg-white/[0.05] text-cyan-300 border border-cyan-400/35">
                Open Source
              </span>
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <nav
            className="hidden md:flex items-center gap-5 text-sm font-medium"
            aria-label="Primary Navigation"
          >
            <a
              href="#workspace"
              className="text-white/75 hover:text-cyan-300 transition-colors"
            >
              Toolkit
            </a>
            <Link
              href="/tools"
              className="text-white/75 hover:text-cyan-300 transition-colors"
            >
              Workflows (36)
            </Link>
            <button
              type="button"
              onClick={() => setShowEmbedModal(true)}
              className="text-white/75 hover:text-cyan-300 transition-colors inline-flex items-center gap-1"
            >
              <Code2 className="w-4 h-4 text-cyan-400" />
              <span>Embed</span>
            </button>
            <a
              href="#about"
              className="text-white/75 hover:text-cyan-300 transition-colors"
            >
              About
            </a>
            <a
              href="https://github.com/TFC47/Zero-Frames"
              target="_blank"
              rel="noopener noreferrer"
              className="text-white/75 hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5"
            >
              <Github className="w-4 h-4" />
              <span>GitHub</span>
            </a>
            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors inline-flex items-center gap-1"
            >
              <span>Nxt Apex</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </nav>

          {/* Mobile Drawer Trigger */}
          <button
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400/50"
            aria-label="Toggle navigation"
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Menu className="w-5 h-5" />
            )}
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm animate-zf-backdrop"
          />
          <aside className="fixed inset-y-0 left-0 w-[86vw] max-w-sm bg-black border-r border-white/15 flex flex-col justify-between p-4 overflow-y-auto animate-zf-drawer">
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-cyan-400 flex items-center justify-center">
                    <Layers className="w-4 h-4 text-black stroke-[2.5]" />
                  </div>
                  <span className="text-lg font-extrabold text-white">
                    Zero<span className="text-cyan-400">-Frames</span>
                  </span>
                </div>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 rounded-lg bg-white/5 border border-white/15 text-white"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <p className="px-2 text-xs font-mono uppercase tracking-wider text-white/45">
                  All 6 Open-Source Tools
                </p>
                {STUDIO_TOOLS.map((tool) => {
                  const Icon = TOOL_ICONS[tool.id];
                  const isActive = tool.id === activeTool;
                  return (
                    <button
                      key={tool.id}
                      onClick={() => handleSelectAndScroll(tool.id)}
                      className={`w-full text-left rounded-xl p-2.5 flex items-center gap-3 border transition-colors ${
                        isActive
                          ? "bg-[#080d0f] border-cyan-400/60 text-white"
                          : "border-transparent text-white/75 hover:bg-white/[0.04]"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isActive
                            ? "bg-cyan-400 text-black"
                            : "bg-white/5 border border-white/10 text-cyan-300"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold truncate">
                            {tool.shortName}
                          </span>
                          <span className="text-xs font-mono text-cyan-300">
                            {tool.badge}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-2.5">
              <a
                href="#about"
                onClick={() => setMobileMenuOpen(false)}
                className="block w-full py-2.5 px-3 rounded-xl text-xs font-medium bg-white/5 border border-white/15 text-white text-center"
              >
                About Zero-Frames &amp; Nxt Apex
              </a>
              <a
                href="https://nxt-apex.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 px-3 rounded-xl text-xs font-semibold bg-cyan-400 text-black flex items-center justify-center gap-1.5"
              >
                <span>Visit Nxt Apex</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* Hero Section */}
      <HeroSection
        tools={STUDIO_TOOLS}
        activeTool={activeTool}
        toolIcons={TOOL_ICONS}
        seoEntry={seoEntry}
        onSelectToolAndScroll={handleSelectAndScroll}
      />

      {/* Full-Width Interactive Toolkit Workspace */}
      <main
        id="workspace"
        className="flex-1 max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-8 sm:py-10 space-y-6"
      >
        {/* Spacious Horizontal 10-Tool Switcher on Desktop/Tablet */}
        <div className="hidden md:grid md:grid-cols-5 xl:grid-cols-10 gap-1.5 bg-[#060606] border border-white/10 rounded-2xl p-2">
          {STUDIO_TOOLS.map((t) => {
            const Icon = TOOL_ICONS[t.id];
            const active = t.id === activeTool;
            return (
              <button
                key={t.id}
                onClick={() => onSelectTool(t.id)}
                className={`px-3 py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 border ${
                  active
                    ? "bg-cyan-400 text-black border-cyan-400 shadow-[0_0_18px_rgba(34,211,238,0.22)]"
                    : "bg-transparent border-transparent text-white/70 hover:text-white hover:bg-white/[0.04]"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.shortName}</span>
              </button>
            );
          })}
        </div>

        {/* Active Tool Header Bar */}
        <div className="bg-[#060606] border border-white/10 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                {currentMeta.name}
              </h2>
              <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
                {currentMeta.badge}
              </span>
            </div>
            <p className="text-sm text-white/65 mt-0.5">{currentMeta.tagline}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded-lg bg-black border border-white/15 text-white/75">
              <Code2 className="w-3.5 h-3.5 text-cyan-400" />
              Open Source
            </span>
            <span className="hidden lg:inline-flex items-center gap-1 text-xs font-mono px-2.5 py-1 rounded-lg bg-black border border-white/15 text-cyan-300">
              <Zap className="w-3.5 h-3.5" />
              {currentMeta.shortcut}
            </span>
          </div>
        </div>

        {/* Active Module Workspace */}
        <div>{children}</div>

        {/* Dedicated FAQ Section for SEO Landing Pages */}
        {seoEntry && seoEntry.faqs.length > 0 && (
          <section className="bg-[#060606] border border-white/10 rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">
              Frequently Asked Questions — {seoEntry.presetLabel}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {seoEntry.faqs.map((f) => (
                <div
                  key={f.q}
                  className="bg-black border border-white/10 rounded-xl p-4 space-y-1.5"
                >
                  <h3 className="text-xs font-semibold text-cyan-300">{f.q}</h3>
                  <p className="text-xs text-white/70 leading-relaxed">{f.a}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* About Section */}
      <AboutSection />

      {/* Nxt Apex Affiliated Footer */}
      <FooterSection
        tools={STUDIO_TOOLS}
        onSelectToolAndScroll={handleSelectAndScroll}
      />

      {/* Fixed Mobile Bottom Quick-Switch Dock */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-black/95 backdrop-blur-xl border-t border-white/15 px-2 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden">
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
                      : tool.id === "pdf-to-image"
                        ? "PDF→Img"
                        : tool.id === "bg-remover"
                          ? "AI BG"
                          : tool.id === "ocr-tool"
                            ? "OCR"
                            : tool.id === "svg-icons"
                              ? "SVG"
                              : tool.id === "pipelines"
                                ? "Flow"
                                : "Launch";
            return (
              <button
                key={tool.id}
                onClick={() => onSelectTool(tool.id)}
                className={`min-h-0 min-w-[60px] shrink-0 flex flex-col items-center justify-center py-1.5 px-1.5 rounded-xl transition-all ${
                  isActive
                    ? "bg-cyan-400/15 text-cyan-300 border border-cyan-400/45"
                    : "text-white/60 border border-transparent hover:text-white"
                }`}
              >
                <Icon
                  className={`w-4 h-4 mb-0.5 transition-transform duration-200 ${
                    isActive ? "scale-110" : ""
                  }`}
                />
                <span className="text-[11px] font-semibold leading-tight truncate max-w-full">
                  {mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <PwaRegister />

      {showEmbedModal && (
        <EmbedGeneratorModal
          tools={STUDIO_TOOLS}
          defaultTool={activeTool}
          onClose={() => setShowEmbedModal(false)}
        />
      )}
    </div>
  );
}
