export interface TrustFaqItem {
  q: string;
  a: string;
}

export const CORE_TRUST_FAQS: TrustFaqItem[] = [
  {
    q: "Are my files uploaded to a server?",
    a: "Seven tools run 100% inside your browser memory with zero network transfer: PDF Editor & PII Redact, PDF to Image, AI Background Remover, Local OCR & Invoice CSV, SVG & App Icons, Chained Pipelines, and Launch Kit. For Image, Audio/Video, and GIF conversions, you can turn on Force Local-Only Mode at any time; when Hybrid Acceleration is active, files over 3.8 MB run locally via WASM/WebCodecs, and smaller files (<= 3.8 MB) use our stateless in-memory route handler and are discarded immediately.",
  },
  {
    q: "What are the realistic file size limits?",
    a: "Browser WebAssembly (32-bit heap) works reliably up to 500 MB for Audio/Video, 250 MB for GIFs, 150 MB for PDF/OCR documents, 50 MB for multi-image batches, and 35 MB for AI neural cutouts. Optional server acceleration is capped at 3.8 MB per request on serverless hosts.",
  },
  {
    q: "Why do AI Background Removal and OCR download files on first run?",
    a: "Neural segmentation and OCR run locally using downloaded model weights rather than remote APIs. First-run downloads happen once and are cached in browser storage: ISNet INT8 (~42 MB, recommended for mobile), ISNet FP16 (~84 MB), ISNet FP32 (~168 MB), and Tesseract language data (~4–15 MB per language).",
  },
  {
    q: "Which browsers are supported, including iOS Safari?",
    a: "Desktop Chromium, Firefox, and macOS Safari run all tools cleanly. On browsers without SharedArrayBuffer, WebGPU, or WebCodecs (such as iOS Safari or non-isolated embeds), Zero-Frames automatically falls back to single-threaded WASM, CPU ONNX inference, and Canvas encoding.",
  },
  {
    q: "Is PDF editing and redaction truly lossless?",
    a: "Merging, splitting, rotating, annotating, signing, and filling AcroForms preserve original vector PDF streams. When burning irreversible PII redactions or running raster compression, only the targeted redacted pages or embedded JPEG streams are re-encoded.",
  },
  {
    q: "Can teams self-host Zero-Frames offline or inside a private VPC?",
    a: "Yes. The full repository builds with `docker compose up` for private internal hosting, or `npm run build:static` to export a 100% static client-only bundle with zero server endpoints.",
  },
];
