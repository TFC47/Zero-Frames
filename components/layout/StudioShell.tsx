"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
  ArrowUp,
  Zap,
  ScanText,
  Shapes,
  Workflow,
  Rocket,
  Search,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";
import { detectBrowserCapabilities } from "@/lib/runtime/deviceProfile";
import {
  PWA_INSTALL_REQUEST_EVENT,
  PWA_STATUS_EVENT,
  PwaRegister,
  type PwaStatusSnapshot,
} from "@/components/pwa/PwaRegister";
import { useModalFocusTrap } from "@/lib/ui/useModalFocusTrap";
import { EmbedGeneratorModal } from "@/components/shared/EmbedGeneratorModal";
import { CommandPaletteModal } from "@/components/shared/CommandPaletteModal";
import { HeroSection } from "./HeroSection";
import { FaqSection } from "./FaqSection";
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
    badge: "Vector + Redact",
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
  dirtyTools?: Set<StudioToolId>;
  seoEntry?: SeoToolEntry;
  children: React.ReactNode;
}

const emptySubscribe = () => () => {};
const getFallbackNoticeSnapshot = () =>
  detectBrowserCapabilities().fallbackNotice;
const getServerFallbackNotice = () => null;

const DEFAULT_PWA_STATUS: PwaStatusSnapshot = {
  isOnline: true,
  swReady: false,
  canInstall: false,
};
const subscribePwaStatus = (callback: () => void) => {
  window.addEventListener(PWA_STATUS_EVENT, callback);
  return () => window.removeEventListener(PWA_STATUS_EVENT, callback);
};
const getPwaStatusSnapshot = (): PwaStatusSnapshot => {
  if (typeof window === "undefined") return DEFAULT_PWA_STATUS;
  return (
    (window as Window & { __zfPwaStatus?: PwaStatusSnapshot }).__zfPwaStatus ??
    DEFAULT_PWA_STATUS
  );
};
const getServerPwaStatus = () => DEFAULT_PWA_STATUS;

export function StudioShell({
  activeTool,
  onSelectTool,
  dirtyTools,
  seoEntry,
  children,
}: StudioShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showEmbedModal, setShowEmbedModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [dismissedCapNotice, setDismissedCapNotice] = useState(false);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const mobileCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  useModalFocusTrap(mobileMenuOpen, mobileDrawerRef, closeMobileMenu, mobileCloseBtnRef);
  const pwaStatus = useSyncExternalStore(
    subscribePwaStatus,
    getPwaStatusSnapshot,
    getServerPwaStatus
  );
  const browserFallbackNotice = useSyncExternalStore(
    emptySubscribe,
    getFallbackNoticeSnapshot,
    getServerFallbackNotice
  );
  const [scrollState, setScrollState] = useState({ pct: 0, elevated: false, showTopBtn: false });
  const currentMeta =
    STUDIO_TOOLS.find((t) => t.id === activeTool) ?? STUDIO_TOOLS[0];
  const ActiveToolIcon = TOOL_ICONS[currentMeta.id];

  useEffect(() => {
    const onScroll = () => {
      const top = window.scrollY || 0;
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      const pct =
        docHeight > 0 ? Math.min(100, Math.max(0, (top / docHeight) * 100)) : 0;
      setScrollState((prev) => {
        const elevated = top > 20;
        const showTopBtn = top > 480;
        if (
          Math.abs(prev.pct - pct) < 1 &&
          prev.elevated === elevated &&
          prev.showTopBtn === showTopBtn
        ) {
          return prev;
        }
        return { pct, elevated, showTopBtn };
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((v) => !v);
        setMobileMenuOpen(false);
        return;
      }
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setShowEmbedModal(false);
        setShowCommandPalette(false);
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
    <div className="min-h-screen bg-black text-white flex flex-col font-sans pb-24 md:pb-0 overflow-x-clip">
      {/* Sticky Full-Width Navbar */}
      <header
        className={`sticky top-0 z-40 transition-all duration-300 border-b ${
          scrollState.elevated
            ? "bg-black/85 backdrop-blur-2xl border-white/15 shadow-[0_10px_36px_rgba(0,0,0,0.75)]"
            : "bg-black/95 backdrop-blur-xl border-white/10"
        }`}
      >
        <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-cyan-400 flex items-center justify-center shadow-[0_0_20px_rgba(34,211,238,0.28)] shrink-0">
              <Layers className="w-5 h-5 text-black stroke-[2.5]" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0">
                Zero<span className="text-cyan-400">-Frames</span>
              </span>
              <span className="hidden sm:inline-flex whitespace-nowrap shrink-0 text-xs font-mono uppercase px-2 py-0.5 rounded-md bg-white/[0.05] text-cyan-300 border border-cyan-400/35">
                Open Source
              </span>
            </div>
          </div>

          {/* Desktop Navigation Links */}
          <nav
            className="hidden md:flex items-center gap-4 lg:gap-5 text-sm font-medium"
            aria-label="Primary Navigation"
          >
            <button
              type="button"
              onClick={() => setShowCommandPalette(true)}
              className="hidden lg:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#060606] border border-white/15 hover:border-cyan-400/50 text-xs text-white/65 hover:text-white transition-all"
            >
              <Search className="w-3.5 h-3.5 text-cyan-400" />
              <span>Quick Switch...</span>
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-black border border-white/15 text-cyan-300">
                ⌘K
              </kbd>
            </button>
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
              All Tools (36)
            </Link>
            <Link
              href="/privacy"
              className="text-white/75 hover:text-cyan-300 transition-colors inline-flex items-center gap-1"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
              <span>Privacy</span>
            </Link>
            <a
              href="#faq"
              className="text-white/75 hover:text-cyan-300 transition-colors"
            >
              FAQ
            </a>
            <button
              type="button"
              onClick={() => setShowEmbedModal(true)}
              className="text-white/75 hover:text-cyan-300 transition-colors inline-flex items-center gap-1"
            >
              <Code2 className="w-4 h-4 text-cyan-400" />
              <span>Embed</span>
            </button>
            <a
              href="https://github.com/TFC47/Zero-Frames"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-all inline-flex items-center gap-1.5"
            >
              <Github className="w-3.5 h-3.5" />
              <span>GitHub</span>
            </a>
          </nav>

          {/* Mobile Quick Actions */}
          <div className="md:hidden flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCommandPalette(true)}
              className="p-2 rounded-xl bg-white/5 border border-white/15 text-cyan-300 hover:border-cyan-400/50"
              aria-label="Quick Search Tools"
            >
              <Search className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="p-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400/50"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {/* Scroll Progress Hairline */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full bg-transparent overflow-hidden"
        >
          <div
            className="h-full bg-gradient-to-r from-cyan-400 to-white transition-[width] duration-150 ease-out"
            style={{ width: `${scrollState.pct}%` }}
          />
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/80 backdrop-blur-sm animate-zf-backdrop"
          />
          <aside
            ref={mobileDrawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation menu"
            className="fixed inset-y-0 left-0 w-[86vw] max-w-sm bg-black border-r border-white/15 flex flex-col p-4 pb-6 overflow-hidden animate-zf-drawer focus:outline-none"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-cyan-400 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 text-black stroke-[2.5]" />
                </div>
                <span className="text-lg font-extrabold text-white whitespace-nowrap">
                  Zero<span className="text-cyan-400">-Frames</span>
                </span>
              </div>
              <button
                ref={mobileCloseBtnRef}
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg bg-white/5 border border-white/15 text-white"
                aria-label="Close menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain py-3 space-y-1 pr-1">
              <p className="px-2 pb-1 text-xs font-mono uppercase tracking-wider text-white/60">
                All 10 Open-Source Tools
              </p>
              {STUDIO_TOOLS.map((tool, idx) => {
                const Icon = TOOL_ICONS[tool.id];
                const isActive = tool.id === activeTool;
                const isDirty = dirtyTools?.has(tool.id) ?? false;
                return (
                  <button
                    key={tool.id}
                    onClick={() => handleSelectAndScroll(tool.id)}
                    style={{ animationDelay: `${idx * 25}ms` }}
                    className={`animate-zf-card w-full text-left rounded-xl px-2.5 py-2 flex items-center gap-3 border transition-all ${
                      isActive
                        ? "bg-[#080d0f] border-cyan-400/60 text-white shadow-[0_0_16px_rgba(34,211,238,0.12)]"
                        : "border-transparent text-white/75 hover:bg-white/[0.04]"
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isActive
                          ? "bg-cyan-400 text-black"
                          : "bg-white/5 border border-white/10 text-cyan-300"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate flex items-center gap-1.5">
                          {tool.shortName}
                          {isDirty && (
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-zf-pulse-dot shrink-0" />
                          )}
                        </span>
                        <span className="text-[11px] font-mono text-cyan-300 shrink-0">
                          {tool.badge}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="shrink-0 pt-3 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2 px-1 pb-1 text-xs font-mono text-white/70">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      pwaStatus.isOnline ? "bg-cyan-400" : "bg-white/60"
                    }`}
                  />
                  {!pwaStatus.isOnline
                    ? "Offline Mode"
                    : pwaStatus.swReady
                      ? "Offline Ready (PWA)"
                      : "Local Engine Ready"}
                </span>
                {pwaStatus.canInstall && (
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(new Event(PWA_INSTALL_REQUEST_EVENT));
                    }}
                    className="px-2 py-0.5 rounded bg-cyan-400/15 border border-cyan-400/40 text-cyan-300 font-semibold hover:bg-cyan-400 hover:text-black transition-colors"
                  >
                    Install App
                  </button>
                )}
              </div>
              <Link
                href="/privacy"
                onClick={() => setMobileMenuOpen(false)}
                className="block w-full py-2 px-3 rounded-xl text-xs font-medium bg-white/5 border border-white/15 text-white text-center"
              >
                Privacy Policy &amp; File Limits
              </Link>
              <Link
                href="/faq"
                onClick={() => setMobileMenuOpen(false)}
                className="block w-full py-2 px-3 rounded-xl text-xs font-semibold bg-cyan-400 text-black text-center"
              >
                FAQ &amp; Browser Support
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Hero Section */}
      <HeroSection
        tools={STUDIO_TOOLS}
        activeTool={activeTool}
        toolIcons={TOOL_ICONS}
        dirtyTools={dirtyTools}
        seoEntry={seoEntry}
        onSelectToolAndScroll={handleSelectAndScroll}
        onOpenCommandPalette={() => setShowCommandPalette(true)}
      />

      {/* Full-Width Interactive Toolkit Workspace */}
      <main
        id="workspace"
        className="flex-1 max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-8 sm:py-10 space-y-6"
      >
        {/* Spacious 2-Row 5-Column Tool Switcher on Desktop/Tablet */}
        <div
          role="tablist"
          aria-label="Zero-Frames Tools"
          className="hidden md:grid md:grid-cols-5 gap-2 bg-[#060606] border border-white/10 rounded-2xl p-2.5 shadow-[0_8px_28px_rgba(0,0,0,0.45)]"
        >
          {STUDIO_TOOLS.map((t) => {
            const Icon = TOOL_ICONS[t.id];
            const active = t.id === activeTool;
            const isDirty = dirtyTools?.has(t.id) ?? false;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTool(t.id)}
                className={`zf-card-lift relative px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 border ${
                  active
                    ? "bg-cyan-400 text-black border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.28)]"
                    : "bg-black/60 border-white/[0.06] text-white/75 hover:text-white hover:border-cyan-400/45 hover:bg-[#080d0f]"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-black" : "text-cyan-400"}`} />
                  <span className="truncate">{t.shortName}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {isDirty && (
                    <span
                      title="Active work preserved in session"
                      className={`w-2 h-2 rounded-full ${
                        active ? "bg-black" : "bg-cyan-400 animate-zf-pulse-dot"
                      }`}
                    />
                  )}
                  <span
                    className={`hidden xl:inline-block text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      active
                        ? "bg-black/15 text-black"
                        : "bg-white/[0.04] text-white/65"
                    }`}
                  >
                    {t.shortcut.replace("Alt+", "⌥")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Tool Header Bar */}
        <div className="relative bg-[#060606] border border-white/10 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/50 to-transparent"
          />
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[#080d0f] border border-cyan-400/40 text-cyan-400 flex items-center justify-center shrink-0 shadow-[0_0_18px_rgba(34,211,238,0.14)]">
              <ActiveToolIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  {currentMeta.name}
                </h2>
                <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
                  {currentMeta.badge}
                </span>
                {dirtyTools?.has(activeTool) && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/5 border border-white/15 text-cyan-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-zf-pulse-dot" />
                    Session Retained
                  </span>
                )}
              </div>
              <p className="text-sm text-white/65 mt-0.5">{currentMeta.tagline}</p>
            </div>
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

        {/* Browser Runtime Fallback Notice */}
        {browserFallbackNotice && !dismissedCapNotice && (
          <div className="bg-[#081216] border border-cyan-400/35 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-white/85">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>{browserFallbackNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setDismissedCapNotice(true)}
              className="min-h-0 p-1 rounded-lg text-white/65 hover:text-white hover:bg-white/10"
              aria-label="Dismiss compatibility notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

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

      {/* Transparency, Privacy & Limits FAQ */}
      <FaqSection />

      {/* About Section */}
      <AboutSection />

      {/* Footer */}
      <FooterSection
        tools={STUDIO_TOOLS}
        onSelectToolAndScroll={handleSelectAndScroll}
      />

      {/* Fixed Mobile Bottom Quick-Switch Dock */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-black/95 backdrop-blur-xl border-t border-white/15 px-1.5 pt-1.5 pb-[calc(0.45rem+env(safe-area-inset-bottom))]"
      >
        <div className="relative">
          <div className="flex items-center gap-1 overflow-x-auto pr-5 [&::-webkit-scrollbar]:hidden">
            {STUDIO_TOOLS.map((tool) => {
              const Icon = TOOL_ICONS[tool.id];
              const isActive = tool.id === activeTool;
              const mobileLabel =
                tool.id === "image-converter"
                  ? "Images"
                  : tool.id === "media-converter"
                    ? "Media"
                    : tool.id === "gif-studio"
                      ? "GIFs"
                      : tool.id === "pdf-editor"
                        ? "PDF Edit"
                        : tool.id === "pdf-to-image"
                          ? "PDF Img"
                          : tool.id === "bg-remover"
                            ? "Cutout"
                            : tool.id === "ocr-tool"
                              ? "OCR"
                              : tool.id === "svg-icons"
                                ? "SVG"
                                : tool.id === "pipelines"
                                  ? "Flows"
                                  : "Mockups";
              const isDirty = dirtyTools?.has(tool.id) ?? false;
              return (
                <button
                  key={tool.id}
                  onClick={() => onSelectTool(tool.id)}
                  className={`relative min-h-0 min-w-[54px] shrink-0 flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition-all ${
                    isActive
                      ? "bg-cyan-400/15 text-cyan-300 border border-cyan-400/50 shadow-[0_0_14px_rgba(34,211,238,0.16)]"
                      : "text-white/60 border border-transparent hover:text-white"
                  }`}
                >
                  {isDirty && (
                    <span className="absolute top-1 right-1.5 w-1.5 h-1.5 rounded-full bg-cyan-400 animate-zf-pulse-dot" />
                  )}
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
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-black via-black/75 to-transparent"
          />
        </div>
      </nav>

      {/* Desktop Floating Scroll-to-Top Button */}
      {scrollState.showTopBtn && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          title="Back to Top"
          aria-label="Scroll back to top"
          className="hidden md:inline-flex fixed bottom-6 right-6 z-30 animate-zf-scale-in items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#060606]/90 backdrop-blur-xl border border-cyan-400/45 text-cyan-300 hover:bg-cyan-400 hover:text-black shadow-[0_10px_28px_rgba(0,0,0,0.75)] text-xs font-mono"
        >
          <ArrowUp className="w-3.5 h-3.5" />
          <span>Top</span>
        </button>
      )}

      <PwaRegister />

      {showCommandPalette && (
        <CommandPaletteModal
          tools={STUDIO_TOOLS}
          toolIcons={TOOL_ICONS}
          dirtyTools={dirtyTools}
          onSelectToolAndScroll={handleSelectAndScroll}
          onOpenEmbed={() => setShowEmbedModal(true)}
          onClose={() => setShowCommandPalette(false)}
        />
      )}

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
