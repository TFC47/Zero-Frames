"use client";

import React from "react";
import Link from "next/link";
import { ArrowUp, Github, Layers } from "lucide-react";
import type { StudioToolId, ToolNavMeta } from "@/types/studio";
import { RevealOnScroll } from "@/components/shared/RevealOnScroll";

export interface FooterSectionProps {
  tools: ToolNavMeta[];
  onSelectToolAndScroll: (tool: StudioToolId) => void;
}

export function FooterSection({
  tools,
  onSelectToolAndScroll,
}: FooterSectionProps) {
  return (
    <footer className="relative border-t border-white/10 bg-black text-white overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent"
      />
      <RevealOnScroll className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-12 space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8">
          {/* Brand & Open-Source Statement */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-400 flex items-center justify-center shadow-[0_0_20px_rgba(34,211,238,0.25)]">
                <Layers className="w-5 h-5 text-black stroke-[2.5]" />
              </div>
              <div>
                <span className="text-lg font-extrabold tracking-tight text-white">
                  Zero<span className="text-cyan-400">-Frames</span>
                </span>
                <span className="ml-2 text-xs font-mono px-2 py-0.5 rounded bg-white/5 border border-white/15 text-cyan-300">
                  Open Source
                </span>
              </div>
            </div>

            <p className="text-xs text-white/65 leading-relaxed max-w-sm">
              Free open-source media and document utility running strictly in-browser for PDF, OCR, AI cutout, and pipeline tools, with optional stateless server acceleration for small media files.
            </p>
          </div>

          {/* All 10 Tools */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-white/60">
              Built-In Tools
            </h3>
            <ul className="space-y-2">
              {tools.map((tool) => (
                <li key={tool.id}>
                  <button
                    type="button"
                    onClick={() => onSelectToolAndScroll(tool.id)}
                    className="min-h-0 text-xs text-white/75 hover:text-cyan-300 transition-colors text-left"
                  >
                    {tool.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Direct SEO Tool Routes */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-white/60">
              Dedicated Tool Pages
            </h3>
            <ul className="space-y-2 text-xs">
              <li>
                <Link href="/image-converter" className="text-white/75 hover:text-cyan-300">
                  Image Converter
                </Link>
              </li>
              <li>
                <Link href="/media-converter" className="text-white/75 hover:text-cyan-300">
                  Audio &amp; Video Converter
                </Link>
              </li>
              <li>
                <Link href="/merge-pdf" className="text-white/75 hover:text-cyan-300">
                  Merge &amp; Edit PDF
                </Link>
              </li>
              <li>
                <Link href="/pdf-to-image" className="text-white/75 hover:text-cyan-300">
                  PDF to Image Converter
                </Link>
              </li>
              <li>
                <Link href="/remove-background" className="text-white/75 hover:text-cyan-300">
                  Remove Background (ISNet)
                </Link>
              </li>
              <li>
                <Link href="/ocr" className="text-white/75 hover:text-cyan-300">
                  OCR &amp; Invoice CSV
                </Link>
              </li>
              <li>
                <Link href="/tools" className="text-cyan-300 hover:text-white font-medium">
                  Browse All 36 Workflows →
                </Link>
              </li>
            </ul>
          </div>

          {/* Trust & Project Links */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-white/60">
              Trust &amp; Docs
            </h3>
            <ul className="space-y-2 text-xs">
              <li>
                <Link href="/privacy" className="text-white/75 hover:text-cyan-300">
                  Privacy Policy &amp; Limits
                </Link>
              </li>
              <li>
                <Link href="/faq" className="text-white/75 hover:text-cyan-300">
                  FAQ &amp; Browser Support
                </Link>
              </li>
              <li>
                <Link href="/embed" className="text-white/75 hover:text-cyan-300">
                  Embeddable Widget
                </Link>
              </li>
              <li>
                <a
                  href="https://github.com/TFC47/Zero-Frames"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white/75 hover:text-cyan-300 inline-flex items-center gap-1.5"
                >
                  <Github className="w-3.5 h-3.5" />
                  <span>GitHub Repository</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-white/65">
          <p>
            © {new Date().getFullYear()} Zero-Frames • Affiliated with{" "}
            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 hover:text-white underline decoration-cyan-400/35 underline-offset-4"
            >
              Nxt Apex
            </a>
          </p>
          <div className="flex items-center gap-4">
            <Link href="/privacy" className="hover:text-cyan-300">
              Privacy
            </Link>
            <Link href="/faq" className="hover:text-cyan-300">
              FAQ
            </Link>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="min-h-0 px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 text-white/80 hover:border-cyan-400/50 hover:text-cyan-300 inline-flex items-center gap-1 font-mono"
            >
              <ArrowUp className="w-3 h-3" />
              Top
            </button>
          </div>
        </div>
      </RevealOnScroll>
    </footer>
  );
}
