"use client";

import React from "react";
import Link from "next/link";
import { ChevronDown, HelpCircle, ShieldCheck } from "lucide-react";
import { RevealOnScroll } from "@/components/shared/RevealOnScroll";
import { CORE_TRUST_FAQS } from "@/lib/seo/trustFaqs";

export function FaqSection() {
  return (
    <section
      id="faq"
      className="relative border-t border-white/10 bg-black py-14 sm:py-16 overflow-hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent"
      />
      <div className="max-w-[1440px] mx-auto w-full px-4 sm:px-6 lg:px-10 space-y-8">
        <RevealOnScroll>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/35 text-cyan-300">
                <HelpCircle className="w-3.5 h-3.5" />
                Transparency &amp; Limits FAQ
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                How Zero-Frames Handles Privacy, Limits &amp; Models
              </h2>
            </div>

            <Link
              href="/privacy"
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#060606] border border-white/15 hover:border-cyan-400/50 text-cyan-300 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Read Full Privacy Architecture</span>
            </Link>
          </div>
        </RevealOnScroll>

        <RevealOnScroll delayMs={80}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {CORE_TRUST_FAQS.map((item) => (
              <details
                key={item.q}
                className="group bg-[#060606] border border-white/10 open:border-cyan-400/50 rounded-2xl p-5 transition-colors"
              >
                <summary className="list-none cursor-pointer flex items-start justify-between gap-3 text-sm font-bold text-white group-open:text-cyan-300">
                  <span>{item.q}</span>
                  <ChevronDown className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5 transition-transform duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-xs sm:text-sm text-white/65 leading-relaxed">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </RevealOnScroll>
      </div>
    </section>
  );
}
