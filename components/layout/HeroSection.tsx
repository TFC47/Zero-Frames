"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  Code2,
  Cpu,
  Github,
  Grid2x2,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";

export interface HeroSectionProps {
  tools: ToolNavMeta[];
  activeTool: StudioToolId;
  toolIcons: Record<StudioToolId, React.ComponentType<{ className?: string }>>;
  seoEntry?: SeoToolEntry;
  dirtyTools?: Set<StudioToolId>;
  onSelectToolAndScroll: (tool: StudioToolId) => void;
  onOpenCommandPalette?: () => void;
}

const QUICK_JUMP_WORKFLOWS: Array<{
  label: string;
  tag: string;
  tool: StudioToolId;
}> = [
  { label: "HEIC / RAW → JPG & WEBP", tag: "Local / Sharp", tool: "image-converter" },
  { label: "Video Compress & Audio Extract", tag: "WASM / WebCodecs", tool: "media-converter" },
  { label: "Merge, Sign & Redact PDF", tag: "In-Browser", tool: "pdf-editor" },
  { label: "AI Cutout + Alpha Matting", tag: "ISNet (~42MB)", tool: "bg-remover" },
];

export function HeroSection({
  tools,
  activeTool,
  toolIcons,
  seoEntry,
  dirtyTools,
  onSelectToolAndScroll,
  onOpenCommandPalette,
}: HeroSectionProps) {
  const scrollToWorkspace = () => {
    if (typeof document !== "undefined") {
      document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <section className="border-b border-white/10 bg-black relative overflow-hidden">
      {/* Subtle animated architectural dot-grid + radial cyan glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 zf-grid-bg opacity-80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 left-1/2 w-[840px] h-[380px] rounded-full bg-cyan-500/12 blur-[130px] animate-zf-orb"
      />

      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-10 sm:py-14 lg:py-16 relative space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Hero Narrative & Primary CTAs */}
          <div className="lg:col-span-7 space-y-5 animate-zf-fade-up">
            {/* Open-Source Trust Badges */}
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-white/[0.05] border border-white/15 text-white">
                <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                Open Source • Zero Paywalls
              </span>
              <Link
                href="/privacy"
                className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400 hover:text-black transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>In-Browser &amp; Zero-Retention Policy</span>
              </Link>
            </div>

            {/* Headline */}
            <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] xl:text-5xl font-extrabold tracking-tight text-white leading-[1.1]">
              {seoEntry ? (
                seoEntry.h1
              ) : (
                <>
                  All-in-One Open-Source{" "}
                  <span className="text-cyan-400">Media &amp; Document</span>{" "}
                  Toolkit
                </>
              )}
            </h1>

            {/* Subtitle */}
            <p className="text-sm sm:text-base text-white/75 max-w-2xl leading-relaxed">
              {seoEntry ? (
                seoEntry.description
              ) : (
                <>
                  PDF editing &amp; PII redaction, AI cutouts, OCR, SVG icons, chained
                  pipelines, and launch mockups execute strictly inside your browser memory.
                  Image, Audio/Video, and GIF converters support Local-Only mode or optional
                  stateless acceleration (≤ 3.8 MB) with zero stored files or watermarks.
                </>
              )}
            </p>

            {/* CTA Row */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={scrollToWorkspace}
                className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-black hover:bg-cyan-300 hover:-translate-y-0.5 transition-all shadow-[0_0_26px_rgba(34,211,238,0.28)] flex items-center gap-2"
              >
                <span>Open Workspace</span>
                <ArrowDown className="w-4 h-4" />
              </button>

              {onOpenCommandPalette && (
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium bg-[#080d0f] border border-cyan-400/35 text-cyan-300 hover:bg-cyan-400/10 hover:border-cyan-400 transition-all flex items-center gap-2"
                >
                  <Search className="w-4 h-4" />
                  <span>Quick Jump</span>
                  <kbd className="hidden sm:inline-block text-[11px] font-mono px-1.5 py-0.5 rounded bg-black border border-white/15 text-white/80">
                    ⌘K
                  </kbd>
                </button>
              )}

              <Link
                href="/tools"
                className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-white text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5"
              >
                <Grid2x2 className="w-4 h-4" />
                <span>All Workflows</span>
              </Link>

              <a
                href="https://github.com/TFC47/Zero-Frames"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-[#060606] border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors flex items-center gap-2"
              >
                <Github className="w-4 h-4" />
                <span>GitHub Source</span>
              </a>
            </div>
          </div>

          {/* Right Runtime Architecture & Quick-Launch Card */}
          <div className="lg:col-span-5 animate-zf-scale-in">
            <div className="relative bg-[#060606]/95 border border-white/15 rounded-2xl p-5 backdrop-blur-md space-y-4 shadow-[0_16px_48px_rgba(0,0,0,0.75)]">
              <div className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent" />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Cpu className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span className="text-xs font-mono uppercase tracking-wider text-white">
                    Execution &amp; Real Limits
                  </span>
                </div>
                <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-zf-pulse-dot" />
                  Zero File Storage
                </span>
              </div>

              {/* 3 Architectural Metrics */}
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { val: "7", label: "Strict Browser" },
                  { val: "≤500MB", label: "Local WASM Cap" },
                  { val: "≤3.8MB", label: "Optional Server" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-black border border-white/10 rounded-xl p-3 text-center"
                  >
                    <p className="text-base sm:text-lg font-extrabold text-cyan-300 font-mono">
                      {stat.val}
                    </p>
                    <p className="text-[11px] text-white/65 mt-0.5">{stat.label}</p>
                  </div>
                ))}
              </div>

              {/* 1-Click Popular Workflow Jump List */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-mono uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3 text-cyan-400" />
                  Jump Straight to an Engine
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {QUICK_JUMP_WORKFLOWS.map((wf) => (
                    <button
                      key={wf.label}
                      type="button"
                      onClick={() => onSelectToolAndScroll(wf.tool)}
                      className="min-h-0 w-full px-3 py-2 rounded-xl bg-black border border-white/10 hover:border-cyan-400/50 hover:bg-[#080d0f] flex items-center justify-between gap-2 text-left group transition-all"
                    >
                      <span className="text-xs font-medium text-white/85 group-hover:text-white truncate">
                        {wf.label}
                      </span>
                      <span className="shrink-0 inline-flex items-center gap-1.5 text-[11px] font-mono text-cyan-300">
                        <span>{wf.tag}</span>
                        <ArrowRight className="w-3 h-3 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-white/65 font-mono">
                <Link href="/privacy" className="inline-flex items-center gap-1.5 hover:text-cyan-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Full Privacy &amp; Limits</span>
                </Link>
                <span>Alt+1..0</span>
              </div>
            </div>
          </div>
        </div>

        {/* 10 Interactive Tool Launcher Cards (2x5 Balanced Grid) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {tools.map((tool, idx) => {
            const Icon = toolIcons[tool.id];
            const isActive = tool.id === activeTool;
            const isDirty = dirtyTools?.has(tool.id) ?? false;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectToolAndScroll(tool.id)}
                style={{ animationDelay: `${idx * 35}ms` }}
                className={`animate-zf-card zf-card-lift relative text-left rounded-2xl p-4 border flex flex-col justify-between gap-3 group overflow-hidden ${
                  isActive
                    ? "bg-[#080d0f] border-cyan-400 shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                    : "bg-[#060606] border-white/10 hover:border-cyan-400/55 hover:bg-[#080d0f] hover:shadow-[0_8px_24px_rgba(0,0,0,0.65)]"
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300 to-transparent"
                  />
                )}

                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all duration-200 group-hover:scale-105 ${
                      isActive
                        ? "bg-cyan-400 text-black shadow-[0_0_16px_rgba(34,211,238,0.3)]"
                        : "bg-black border border-white/15 text-cyan-300 group-hover:border-cyan-400/55"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {isDirty && (
                      <span
                        title="Active work preserved in session"
                        className="w-2 h-2 rounded-full bg-cyan-400 animate-zf-pulse-dot"
                      />
                    )}
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-black border border-white/15 text-cyan-300">
                      {tool.badge}
                    </span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                      {tool.shortName}
                    </p>
                    <ArrowRight className="w-3.5 h-3.5 text-cyan-300 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200" />
                  </div>
                  <p className="text-xs text-white/60 line-clamp-2 leading-snug">
                    {tool.tagline}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
