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
    <div className="min-h-screen bg-black text-white flex flex-col">
      <header className="border-b border-white/10 bg-black/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-xl bg-cyan-400 flex items-center justify-center">
              <Layers className="w-4 h-4 text-black stroke-[2.5]" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-white">
              Zero<span className="text-cyan-400">-Frames</span>
            </span>
          </Link>
          <div className="flex items-center gap-3 text-xs font-medium">
            <Link
              href="/"
              className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Main Workspace
            </Link>
            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl font-semibold bg-cyan-400 text-black hover:bg-cyan-300 inline-flex items-center gap-1"
            >
              <span>Nxt Apex</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-12 space-y-8">
        <div className="max-w-3xl space-y-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300">
            <Sparkles className="w-3.5 h-3.5" />
            36 Dedicated Workflows • Zero Server Paywalls
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            All Open-Source <span className="text-cyan-400">Zero-Frames</span> Workflows
          </h1>
          <p className="text-sm sm:text-base text-white/65">
            Direct landing workspaces for every format conversion, PDF compliance workflow, invoice extractor, upscaler, and social launch kit — built by Nxt Apex.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {TOOL_LANDING_CATALOG.map((entry) => (
            <Link
              key={entry.slug}
              href={`/tools/${entry.slug}`}
              className="bg-[#060606] border border-white/10 hover:border-cyan-400 rounded-2xl p-5 space-y-3 transition-all group flex flex-col justify-between"
            >
              <div className="space-y-2">
                <span className="inline-block text-[11px] font-mono px-2.5 py-0.5 rounded bg-black border border-white/15 text-cyan-300">
                  {entry.presetLabel}
                </span>
                <h2 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                  {entry.h1}
                </h2>
                <p className="text-xs text-white/60 leading-relaxed">
                  {entry.description}
                </p>
              </div>
              <div className="pt-2 flex items-center justify-between text-xs font-mono text-cyan-300">
                <span>/tools/{entry.slug}</span>
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}
