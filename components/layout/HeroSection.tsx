"use client";

import React from "react";
import { ArrowDown, ArrowUpRight, Code2, Github, ShieldCheck } from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";

export interface HeroSectionProps {
  tools: ToolNavMeta[];
  activeTool: StudioToolId;
  toolIcons: Record<StudioToolId, React.ComponentType<{ className?: string }>>;
  seoEntry?: SeoToolEntry;
  onSelectToolAndScroll: (tool: StudioToolId) => void;
}

export function HeroSection({
  tools,
  activeTool,
  toolIcons,
  seoEntry,
  onSelectToolAndScroll,
}: HeroSectionProps) {
  const scrollToWorkspace = () => {
    if (typeof document !== "undefined") {
      document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <section className="border-b border-white/10 bg-black relative overflow-hidden">
      {/* Subtle radial cyan glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[780px] h-[360px] rounded-full bg-cyan-500/10 blur-[120px]"
      />

      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-10 sm:py-14 lg:py-16 relative space-y-8">
        <div className="max-w-4xl space-y-5 animate-zf-fade-up">
          {/* Open-Source + Nxt Apex Affiliation Badge */}
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-white/[0.05] border border-white/15 text-white">
              <Code2 className="w-3.5 h-3.5 text-cyan-400" />
              100% Open Source • Zero Paywalls
            </span>
            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 hover:bg-cyan-400 hover:text-black transition-colors"
            >
              <span>Affiliated with Nxt Apex</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Headline */}
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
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
          <p className="text-sm sm:text-base text-white/70 max-w-2xl leading-relaxed">
            {seoEntry ? (
              seoEntry.description
            ) : (
              <>
                Convert &amp; upscale images, transcode &amp; trim audio/video
                with WebCodecs GPU, edit/diff/redact PDFs, run invoice &amp; text
                OCR, bundle SVG/app icons, build multi-platform launch mockups,
                and chain pipelines — engineered as a free community utility by{" "}
                <a
                  href="https://nxt-apex.vercel.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan-300 underline decoration-cyan-400/40 underline-offset-4 hover:text-white"
                >
                  Nxt Apex
                </a>
                .
              </>
            )}
          </p>

          {/* CTA Row */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              onClick={scrollToWorkspace}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-all shadow-[0_0_24px_rgba(34,211,238,0.22)] flex items-center gap-2"
            >
              <span>Open Workspace</span>
              <ArrowDown className="w-4 h-4" />
            </button>

            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-white text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5"
            >
              <span>Visit Nxt Apex</span>
              <ArrowUpRight className="w-4 h-4" />
            </a>

            <a
              href="https://github.com/TFC47/Zero-Frames"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl text-sm font-medium bg-[#060606] border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors flex items-center gap-2"
            >
              <Github className="w-4 h-4" />
              <span>GitHub Source</span>
            </a>

            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-white/55 pl-1">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              Local WASM &amp; WebGPU • Private by Default
            </span>
          </div>
        </div>

        {/* 10 Interactive Tool Launcher Cards (2x5 Balanced Grid) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {tools.map((tool) => {
            const Icon = toolIcons[tool.id];
            const isActive = tool.id === activeTool;
            return (
              <button
                key={tool.id}
                onClick={() => onSelectToolAndScroll(tool.id)}
                className={`text-left rounded-2xl p-4 border transition-all flex flex-col justify-between gap-3 group ${
                  isActive
                    ? "bg-[#080d0f] border-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.12)]"
                    : "bg-[#060606] border-white/10 hover:border-cyan-400/50 hover:bg-[#080d0f]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? "bg-cyan-400 text-black"
                        : "bg-black border border-white/15 text-cyan-300 group-hover:border-cyan-400/50"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-black border border-white/15 text-cyan-300">
                    {tool.badge}
                  </span>
                </div>

                <div>
                  <p className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    {tool.shortName}
                  </p>
                  <p className="text-xs text-white/50 line-clamp-2 mt-0.5 leading-snug">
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
