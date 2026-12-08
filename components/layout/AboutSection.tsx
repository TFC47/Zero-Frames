"use client";

import React from "react";
import { ArrowUpRight, Code2, Cpu, Github, Globe, ShieldCheck, Zap } from "lucide-react";

const PILLARS = [
  {
    title: "100% Open Source & Free",
    desc: "Zero subscriptions, zero watermarks, zero daily file limits. Inspect, fork, and deploy the entire Next.js + WASM stack freely.",
    icon: Code2,
  },
  {
    title: "Privacy-First Local Execution",
    desc: "PDF editing, PDF-to-Image rendering, AI background matting, and WASM transcoding run directly inside your device memory.",
    icon: ShieldCheck,
  },
  {
    title: "Hybrid Hardware + WASM Speed",
    desc: "Automatically uses Sharp and native FFmpeg on capable servers while seamlessly falling back to browser Canvas, heic2any, and FFmpeg WASM.",
    icon: Cpu,
  },
  {
    title: "Built & Affiliated with Nxt Apex",
    desc: "Developed by Nxt Apex to bring resilient, accessible developer and creator tooling to the open web without lock-in.",
    icon: Zap,
  },
];

export function AboutSection() {
  return (
    <section
      id="about"
      className="border-t border-white/10 bg-[#040404] py-14 sm:py-16"
    >
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* Left Narrative */}
          <div className="lg:col-span-5 space-y-5">
            <span className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
              <Globe className="w-3.5 h-3.5" />
              About Zero-Frames &amp; Nxt Apex
            </span>

            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              Open Media Infrastructure, Engineered by{" "}
              <span className="text-cyan-400">Nxt Apex</span>
            </h2>

            <p className="text-sm text-white/70 leading-relaxed">
              Every day, teams and creators upload sensitive PDFs, receipts, portraits, and videos to ad-heavy converter websites that throttle speed or lock exports behind paywalls. <strong className="text-white">Zero-Frames</strong> replaces bloated online converters with ten fast utilities unified in one open-source web application.
            </p>

            <p className="text-sm text-white/65 leading-relaxed">
              Zero-Frames is officially affiliated with{" "}
              <a
                href="https://nxt-apex.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="text-cyan-300 font-semibold hover:text-white underline underline-offset-4 decoration-cyan-400/40"
              >
                Nxt Apex (nxt-apex.vercel.app)
              </a>
              — our technology startup focused on modern web engineering, intelligent automation workflows, and high-performance digital products.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href="https://nxt-apex.vercel.app"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-cyan-400 text-black hover:bg-cyan-300 transition-colors flex items-center gap-1.5"
              >
                <span>Explore Nxt Apex</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
              <a
                href="https://github.com/TFC47/Zero-Frames"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-xl text-sm font-medium bg-black border border-white/15 text-white hover:border-cyan-400/50 hover:text-cyan-300 transition-colors flex items-center gap-2"
              >
                <Github className="w-4 h-4" />
                <span>View Source on GitHub</span>
              </a>
            </div>
          </div>

          {/* Right Feature Pillars */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {PILLARS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="bg-black border border-white/10 hover:border-cyan-400/45 rounded-2xl p-5 space-y-3 transition-colors"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#080d0f] border border-cyan-400/35 flex items-center justify-center text-cyan-400">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-white">{item.title}</h3>
                  <p className="text-xs text-white/60 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Custom & Enterprise Pipeline Partner Card (Feature #10) */}
        <div className="mt-10 bg-[#080d0f] border border-cyan-400/35 rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <span className="text-xs font-mono uppercase tracking-wider text-cyan-300">
              Enterprise &amp; Self-Hosted Docker
            </span>
            <h3 className="text-xl font-bold text-white">
              Need Custom AI, Media, or Document Pipelines Integrated Into Your Product?
            </h3>
            <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
              Run Zero-Frames privately inside your own VPC with the included Docker setup (
              <code className="text-cyan-300 font-mono">docker compose up</code>) or partner directly with{" "}
              <strong className="text-white">Nxt Apex</strong> to build custom white-label document automation, OCR, and media workflows.
            </p>
          </div>
          <a
            href="https://nxt-apex.vercel.app"
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 px-5 py-3 rounded-xl text-xs sm:text-sm font-semibold bg-white text-black hover:bg-cyan-300 transition-colors inline-flex items-center justify-center gap-2"
          >
            <span>Partner with Nxt Apex</span>
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </div>
      </div>
    </section>
  );
}
