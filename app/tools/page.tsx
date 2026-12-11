import Link from "next/link";
import type { Metadata } from "next";
import { ArrowUpRight, ArrowLeft, Layers, Sparkles } from "lucide-react";
import { TOOL_LANDING_CATALOG } from "@/lib/seo/toolLandingCatalog";

export const metadata: Metadata = {
  title: "All 36 Open-Source Media, PDF, OCR & Launch Workflows | Zero-Frames",
  description:
    "Explore all 36 local-first workflows in Zero-Frames by Nxt Apex: HEIC to JPG, PDF compression, AcroForm filling, PII auto-redaction, invoice OCR to CSV, 4x upscaling, and launch kits.",
};

export default function ToolsDirectoryPage() {
  return (
    <div className="min-h-screen bg-black text-white flex flex-col overflow-x-clip">
      <header className="border-b border-white/10 bg-black/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto w-full px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 group shrink-0">
            <div className="w-8 h-8 rounded-xl bg-cyan-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-black stroke-[2.5]" />
            </div>
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
              Zero<span className="text-cyan-400">-Frames</span>
            </span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3 text-xs font-medium min-w-0">
            <Link
              href="/"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Workspace</span>
            </Link>
            <Link
              href="/privacy"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl font-semibold bg-cyan-400 text-black hover:bg-cyan-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>Privacy</span>
              <span className="hidden sm:inline">&amp; Limits</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="relative flex-1 max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-10 sm:py-12 space-y-8 overflow-x-clip">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-80 zf-grid-bg opacity-65"
        />
        <div className="relative max-w-3xl space-y-3 animate-zf-fade-up">
          <span className="inline-flex flex-wrap items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300 max-w-full">
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            36 Workflows • Zero Paywalls
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            All Open-Source <span className="text-cyan-400">Zero-Frames</span> Workflows
          </h1>
          <p className="text-sm sm:text-base text-white/65">
            Direct landing workspaces for every format conversion, PDF compliance workflow, invoice extractor, upscaler, and social launch kit.
          </p>
        </div>

        <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {TOOL_LANDING_CATALOG.map((entry, idx) => (
            <Link
              key={entry.slug}
              href={`/tools/${entry.slug}`}
              style={{ animationDelay: `${Math.min(idx, 12) * 30}ms` }}
              className="animate-zf-card zf-card-lift bg-[#060606] border border-white/10 hover:border-cyan-400/70 hover:bg-[#080d0f] rounded-2xl p-5 space-y-3 group flex flex-col justify-between hover:shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
            >
              <div className="space-y-2">
                <span className="inline-block text-[11px] font-mono px-2.5 py-0.5 rounded bg-black border border-white/15 group-hover:border-cyan-400/40 text-cyan-300 transition-colors">
                  {entry.presetLabel}
                </span>
                <h2 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                  {entry.h1}
                </h2>
                <p className="text-xs text-white/60 leading-relaxed">
                  {entry.description}
                </p>
              </div>
              <div className="pt-2 flex items-center justify-between gap-2 text-xs font-mono text-cyan-300 min-w-0">
                <span className="truncate min-w-0">/tools/{entry.slug}</span>
                <ArrowUpRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
