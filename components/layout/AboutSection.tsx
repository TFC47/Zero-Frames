"use client";

import React from "react";
import Link from "next/link";
import { Code2, Cpu, Github, Globe, Layers, ShieldCheck, Terminal } from "lucide-react";
import { RevealOnScroll } from "@/components/shared/RevealOnScroll";

const PILLARS = [
  {
    title: "7 Strictly Client-Side Engines",
    desc: "PDF Editor & PII Redact, PDF-to-Image, AI Cutout, OCR, SVG & Icons, Pipelines, and Launch Kit never transmit files over the network.",
    icon: ShieldCheck,
  },
  {
    title: "Transparent Media Hybrid Path",
    desc: "Image, Audio/Video, and GIF converters support Force Local-Only Mode (WASM/Canvas up to 500 MB) alongside optional stateless ≤ 3.8 MB server acceleration.",
    icon: Cpu,
  },
  {
    title: "Zero Subscriptions or Paywalls",
    desc: "MIT-style open tooling with batch ZIP exports, folder streaming, and zero artificial watermarks or daily file caps.",
    icon: Code2,
  },
  {
    title: "Offline PWA & Static Export",
    desc: "Installable Progressive Web App with cached worker assets and a single-command static build (`npm run build:static`) for zero-backend hosting.",
    icon: Layers,
  },
];

export function AboutSection() {
  return (
    <section
      id="about"
      className="relative border-t border-white/10 bg-[#040404] py-14 sm:py-16 overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent"
      />
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10">
        <RevealOnScroll>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* Left Narrative */}
            <div className="lg:col-span-5 space-y-5">
              <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
                <Globe className="w-3.5 h-3.5" />
                Architecture &amp; Open Source
              </span>

              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                Transparent Utilities Without Hidden Retention
              </h2>

              <p className="text-sm text-white/75 leading-relaxed">
                Most online file converters hide file size ceilings behind paywalls or upload every document to opaque cloud queues. <strong className="text-white">Zero-Frames</strong> runs document, OCR, AI cutout, and pipeline workflows inside browser memory and clearly labels optional stateless endpoints.
              </p>

              <p className="text-sm text-white/70 leading-relaxed">
                Maintained as a free community project in affiliation with{" "}
                <a
                  href="https://nxt-apex.vercel.app"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-cyan-300 font-semibold hover:text-white underline underline-offset-4 decoration-cyan-400/40"
                >
                  Nxt Apex
                </a>
                .
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href="/privacy"
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Privacy Policy</span>
                </Link>
                <a
                  href="https://github.com/TFC47/Zero-Frames"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl text-sm font-medium bg-black border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors flex items-center gap-2"
                >
                  <Github className="w-4 h-4" />
                  <span>Inspect Source on GitHub</span>
                </a>
              </div>
            </div>

            {/* Right Feature Pillars */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {PILLARS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    style={{ transitionDelay: `${idx * 60}ms` }}
                    className="zf-card-lift group bg-black border border-white/10 hover:border-cyan-400/50 rounded-2xl p-5 space-y-3 hover:shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#080d0f] border border-cyan-400/35 group-hover:border-cyan-400 group-hover:shadow-[0_0_16px_rgba(34,211,238,0.22)] flex items-center justify-center text-cyan-400 transition-all">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-bold text-white group-hover:text-cyan-300 transition-colors">
                      {item.title}
                    </h3>
                    <p className="text-xs text-white/65 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </RevealOnScroll>

        {/* Self-Hosted Docker Developer Banner */}
        <RevealOnScroll delayMs={120}>
          <div className="zf-card-lift relative mt-10 bg-[#080d0f] border border-cyan-400/35 hover:border-cyan-400/60 rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <span className="text-xs font-mono uppercase tracking-wider text-cyan-300 inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                Self-Hosted Docker &amp; Air-Gapped Export
              </span>
              <h3 className="text-xl font-bold text-white">
                Deploy Inside Your Own Private Network or Static Host
              </h3>
              <p className="text-xs sm:text-sm text-white/70 leading-relaxed">
                Run both Node hardware codecs and local WASM fallbacks privately using{" "}
                <code className="text-cyan-300 font-mono">docker compose up</code>, or run{" "}
                <code className="text-cyan-300 font-mono">npm run build:static</code> to export a client-only bundle with zero server endpoints.
              </p>
            </div>
            <Link
              href="/faq"
              className="shrink-0 px-5 py-3 rounded-xl text-xs sm:text-sm font-semibold bg-white text-black hover:bg-cyan-300 hover:-translate-y-0.5 transition-all inline-flex items-center justify-center gap-2"
            >
              <span>Browser Support &amp; FAQ</span>
            </Link>
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
