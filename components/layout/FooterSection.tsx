"use client";

import React from "react";
import Link from "next/link";
import { ArrowUp, ArrowUpRight, Code2, Github, Globe, Layers } from "lucide-react";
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

            <p className="text-xs text-white/60 leading-relaxed max-w-sm">
              Free, open-source media and document utility suite running locally in modern browsers via WebAssembly, WebGPU, Canvas, and Node.js.
            </p>

            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#080d0f] border border-cyan-400/40 text-xs font-medium text-cyan-300 hover:bg-cyan-400 hover:text-black transition-colors"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>An Open-Source Initiative by Nxt Apex</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* All 10 Tools */}
          <div className="lg:col-span-3 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-white/50">
              Built-In Tools
            </h3>
            <ul className="space-y-2">
              {tools.map((tool) => (
                <li key={tool.id}>
                  <button
                    onClick={() => onSelectToolAndScroll(tool.id)}
                    className="min-h-0 text-xs text-white/70 hover:text-cyan-300 transition-colors text-left"
                  >
                    {tool.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Navigation & Source */}
          <div className="lg:col-span-2 space-y-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-white/50">
              Project Links
            </h3>
            <ul className="space-y-2 text-xs">
              <li>
                <a
                  href="#workspace"
                  className="text-white/70 hover:text-cyan-300 transition-colors"
                >
                  Open Workspace
                </a>
              </li>
              <li>
                <Link
                  href="/tools"
                  className="text-cyan-300 hover:text-white transition-colors font-medium"
                >
                  All 36 SEO Workflows
                </Link>
              </li>
              <li>
                <Link
                  href="/embed"
                  className="text-white/70 hover:text-cyan-300 transition-colors"
                >
                  Embeddable Widget
                </Link>
              </li>
              <li>
                <a
                  href="#about"
                  className="text-white/70 hover:text-cyan-300 transition-colors"
                >
                  About &amp; Architecture
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/TFC47/Zero-Frames"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white/70 hover:text-cyan-300 transition-colors inline-flex items-center gap-1.5"
                >
                  <Github className="w-3.5 h-3.5" />
                  <span>GitHub Repository</span>
                </a>
              </li>
              <li>
                <a
                  href="https://nxt-apex.vercel.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white/70 hover:text-cyan-300 transition-colors inline-flex items-center gap-1"
                >
                  <span>Nxt Apex Website</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </li>
            </ul>
          </div>

          {/* Nxt Apex Startup Affiliation Card */}
          <div className="lg:col-span-3">
            <div className="bg-[#060606] border border-cyan-400/30 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-cyan-300">
                  Startup Affiliation
                </span>
                <Code2 className="w-4 h-4 text-cyan-400" />
              </div>
              <p className="text-sm font-bold text-white">Nxt Apex</p>
              <p className="text-xs text-white/60 leading-relaxed">
                Zero-Frames is directly built and maintained with Nxt Apex — building modern web software, AI systems, and open developer tools.
              </p>
              <a
                href="https://nxt-apex.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-white text-black hover:bg-cyan-300 transition-colors flex items-center justify-center gap-1.5"
              >
                <span>nxt-apex.vercel.app</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Bottom Copyright Bar */}
        <div className="pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-white/50">
          <p>
            © {new Date().getFullYear()} Zero-Frames • Open-Source Toolkit under{" "}
            <a
              href="https://nxt-apex.vercel.app"
              target="_blank"
              rel="noopener noreferrer"
              className="text-cyan-300 hover:text-white"
            >
              Nxt Apex
            </a>
          </p>
          <div className="flex items-center gap-4">
            <p className="font-mono text-white/45">
              Pure Black, Cyan &amp; White • Local WASM / WebGPU Pipeline
            </p>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
              className="min-h-0 px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 text-white/75 hover:border-cyan-400/50 hover:text-cyan-300 inline-flex items-center gap-1 font-mono"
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
