import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, HelpCircle, Layers, ShieldCheck } from "lucide-react";
import { CORE_TRUST_FAQS } from "@/lib/seo/trustFaqs";

export const metadata: Metadata = {
  title: "FAQ: File Limits, Browser Support & Privacy Architecture | Zero-Frames",
  description:
    "Answers to common questions about Zero-Frames: server vs browser execution, realistic WASM file size caps, AI model download sizes, iOS Safari fallback, and self-hosting.",
  alternates: { canonical: "/faq" },
};

export default function FaqPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: CORE_TRUST_FAQS.map((faq) => ({
      "@type": "Question",
      name: faq.q,
      acceptedAnswer: { "@type": "Answer", text: faq.a },
    })),
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col overflow-x-clip">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <header className="border-b border-white/10 bg-black/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-[1040px] mx-auto w-full px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <Link href="/" className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-cyan-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-black stroke-[2.5]" />
            </div>
            <span className="text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
              Zero<span className="text-cyan-400">-Frames</span>
            </span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3 text-xs font-medium min-w-0">
            <Link
              href="/privacy"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>Privacy</span>
              <span className="hidden sm:inline">&amp; Limits</span>
            </Link>
            <Link
              href="/"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl font-semibold bg-cyan-400 text-black hover:bg-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Workspace</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1040px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-12 space-y-8">
        <div className="space-y-3 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300">
            <HelpCircle className="w-3.5 h-3.5" />
            Documentation &amp; Limits
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Frequently Asked Questions
          </h1>
          <p className="text-sm sm:text-base text-white/70">
            Transparent engineering answers covering uploads, memory ceilings, first-run neural weights, and browser compatibility.
          </p>
        </div>

        <div className="space-y-4">
          {CORE_TRUST_FAQS.map((item) => (
            <section
              key={item.q}
              className="bg-[#060606] border border-white/15 rounded-2xl p-6 space-y-2.5"
            >
              <h2 className="text-base sm:text-lg font-bold text-cyan-300">{item.q}</h2>
              <p className="text-sm text-white/75 leading-relaxed">{item.a}</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
