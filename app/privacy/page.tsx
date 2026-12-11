import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Cpu, Github, Layers, ShieldCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Privacy Policy, Execution Architecture & Real File Limits | Zero-Frames",
  description:
    "Clear per-tool breakdown of which Zero-Frames tools run strictly in-browser, how optional stateless server routes behave (<= 3.8 MB), model weight sizes, and realistic WASM limits.",
  alternates: { canonical: "/privacy" },
};

const ENGINE_PRIVACY_ROWS = [
  {
    tool: "Complete PDF Editor & PII Redact",
    execution: "100% In-Browser",
    limit: "150 MB / file",
    notes: "Runs locally via pdf-lib & pdf.js Worker. Zero network upload.",
  },
  {
    tool: "PDF to Image Converter",
    execution: "100% In-Browser",
    limit: "150 MB / file",
    notes: "Rendered onto local HTML5 Canvas at 72–300 DPI. Zero network upload.",
  },
  {
    tool: "AI Background Remover (ISNet)",
    execution: "100% In-Browser",
    limit: "35 MB / image",
    notes: "Downloads ONNX weights once (~42 MB INT8 / ~84 MB FP16 / ~168 MB FP32). Images stay local.",
  },
  {
    tool: "Local OCR & Invoice Extractor",
    execution: "100% In-Browser",
    limit: "150 MB / doc",
    notes: "Downloads ~4–15 MB traineddata once per language via Tesseract WASM. Docs stay local.",
  },
  {
    tool: "SVG Optimizer & App Icons",
    execution: "100% In-Browser",
    limit: "15–25 MB",
    notes: "Pure TypeScript XML minification and ICO/PNG generation inside browser memory.",
  },
  {
    tool: "Chained Pipelines & Pre-Flight",
    execution: "100% In-Browser",
    limit: "100 MB / file",
    notes: "Sequential in-memory execution. Never sends files anywhere.",
  },
  {
    tool: "Launch Kit & Device Mockups",
    execution: "100% In-Browser",
    limit: "35 MB / image",
    notes: "Pure local Canvas framing & ZIP packaging.",
  },
  {
    tool: "Image Converter & Optimizer",
    execution: "Local-Only Toggle or Stateless ≤ 3.8 MB",
    limit: "50 MB / image",
    notes: "Toggle 'Force 100% Local Browser Mode' for zero requests; files > 3.8 MB always run locally in Canvas.",
  },
  {
    tool: "Audio & Video Converter",
    execution: "Browser WASM / GPU or Stateless ≤ 3.8 MB",
    limit: "500 MB (WASM)",
    notes: "Switch to WASM or WebCodecs GPU mode for zero network transfer; server mode never stores temp files.",
  },
  {
    tool: "GIF Converter & Cropper",
    execution: "Browser WASM or Stateless ≤ 3.8 MB",
    limit: "250 MB (WASM)",
    notes: "Switch to WASM mode for 100% local synthesis; server path auto-deletes temp dir immediately on completion.",
  },
];

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-black text-white flex flex-col overflow-x-clip">
      <header className="border-b border-white/10 bg-black/90 backdrop-blur-xl sticky top-0 z-30">
        <div className="max-w-[1160px] mx-auto w-full px-3 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-2 sm:gap-4">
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
              href="/"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl bg-white/5 border border-white/15 text-white hover:border-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Workspace</span>
            </Link>
            <Link
              href="/faq"
              className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl font-semibold bg-cyan-400 text-black hover:bg-cyan-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>FAQ</span>
              <span className="hidden sm:inline">&amp; Browsers</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1160px] mx-auto w-full px-4 sm:px-6 lg:px-10 py-12 space-y-10">
        <div className="space-y-3 max-w-3xl">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider px-3 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/40 text-cyan-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            Honest Architecture Disclosure
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Privacy Policy &amp; Per-Tool Limits
          </h1>
          <p className="text-sm sm:text-base text-white/70 leading-relaxed">
            Zero-Frames runs with zero accounts, zero analytics cookies, and zero cloud file storage. Instead of making vague claims, this page documents exactly which engines stay 100% in-browser, when optional stateless server routes may be called, and realistic browser size ceilings.
          </p>
        </div>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#060606] border border-white/15 rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-bold text-cyan-300 font-mono">1. Zero Retention</h2>
            <p className="text-xs text-white/70 leading-relaxed">
              No database, object bucket, or user log stores any file you convert. Optional Node routes process uploads strictly inside an ephemeral temp directory deleted immediately in a <code className="text-cyan-300">finally</code> block.
            </p>
          </div>
          <div className="bg-[#060606] border border-white/15 rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-bold text-cyan-300 font-mono">2. Static Zero-Backend Option</h2>
            <p className="text-xs text-white/70 leading-relaxed">
              When built with <code className="text-cyan-300">npm run build:static</code> (or when toggling Local-Only / WASM modes), zero <code className="text-cyan-300">/api/*</code> file requests are ever sent.
            </p>
          </div>
          <div className="bg-[#060606] border border-white/15 rounded-2xl p-5 space-y-2">
            <h2 className="text-sm font-bold text-cyan-300 font-mono">3. Realistic Limits</h2>
            <p className="text-xs text-white/70 leading-relaxed">
              Serverless routes cap uploads at 3.8 MB to fit Vercel payload limits. In-browser WASM handles up to 500 MB on desktop Chrome/Firefox (smaller on mobile Safari memory budgets).
            </p>
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-cyan-400" />
            Tool-by-Tool Privacy &amp; Size Matrix
          </h2>
          <div className="overflow-x-auto bg-[#060606] border border-white/15 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-black text-white/70 font-mono uppercase border-b border-white/10">
                <tr>
                  <th className="px-4 py-3">Tool</th>
                  <th className="px-4 py-3">Where Files Run</th>
                  <th className="px-4 py-3">Max File Limit</th>
                  <th className="px-4 py-3">Technical Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {ENGINE_PRIVACY_ROWS.map((row) => (
                  <tr key={row.tool} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-semibold text-white">{row.tool}</td>
                    <td className="px-4 py-3 font-mono text-cyan-300">{row.execution}</td>
                    <td className="px-4 py-3 font-mono text-white/85">{row.limit}</td>
                    <td className="px-4 py-3 text-white/65">{row.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-white/65">
          <span>Questions or security review? Inspect every line of code publicly.</span>
          <a
            href="https://github.com/TFC47/Zero-Frames"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-white font-mono"
          >
            <Github className="w-4 h-4" />
            github.com/TFC47/Zero-Frames
          </a>
        </div>
      </main>
    </div>
  );
}
