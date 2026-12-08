import type { SeoToolEntry } from "@/lib/seo/toolLandingCatalog";

export const TOP_LEVEL_TOOL_ROUTES: SeoToolEntry[] = [
  {
    slug: "image-converter",
    toolId: "image-converter",
    h1: "Open-Source Image Converter, Resizer & Local Upscaler",
    title: "Image Converter & Upscaler (HEIC, WEBP, JPG, PNG, AVIF, TIFF) | Zero-Frames",
    description:
      "Convert HEIC, RAW/TIFF, BMP, ICO, JPG, PNG, and WEBP images in batch with Force Local-Only Mode, byte-budget target compression, and 2x/4x upscaling.",
    presetLabel: "Image Converter & Upscaler",
    highlights: [
      "Force 100% Local Browser Mode toggle (zero uploads)",
      "EXIF auto-orientation & metadata strip",
      "Binary search target-KB compression",
    ],
    faqs: [
      {
        q: "Does the Image Converter upload files to a server?",
        a: "Enable Force 100% Local Browser Mode to process all images directly inside your browser Canvas. When Hybrid mode is active, only files <= 3.8 MB use our stateless Sharp route handler and are immediately discarded.",
      },
      {
        q: "What is the maximum file size per image?",
        a: "Up to 50 MB per image in browser memory (larger than 3.8 MB always stays in browser Canvas).",
      },
    ],
  },
  {
    slug: "media-converter",
    toolId: "media-converter",
    h1: "Audio & Video Converter (MP4, MOV, MKV, WEBM, MP3, WAV, FLAC)",
    title: "Audio & Video Converter — Browser WASM & WebCodecs GPU | Zero-Frames",
    description:
      "Convert video and audio files up to 500 MB via in-browser FFmpeg WASM or WebCodecs hardware acceleration, with trim, denoise, and aspect presets.",
    presetLabel: "Audio & Video Converter",
    highlights: [
      "Up to 500 MB realistic FFmpeg WASM limit",
      "Lossless stream copy (-c copy) fast remuxing",
      "Browser WASM mode with zero server uploads",
    ],
    faqs: [
      {
        q: "Can I convert 500 MB videos without uploading?",
        a: "Yes. Any file above 3.8 MB automatically stays inside your browser using FFmpeg WASM or WebCodecs GPU, with OPFS staging for lower peak RAM usage.",
      },
    ],
  },
  {
    slug: "gif-studio",
    toolId: "gif-studio",
    h1: "GIF Maker, Cropper & 2-Pass Palette Optimizer",
    title: "Video to GIF, GIF Crop & Optimizer — Free & Open Source | Zero-Frames",
    description:
      "Convert MP4/WEBM videos to crisp 2-pass GIFs, sequence image frames, crop GIF dimensions visually, or convert GIFs back to MP4.",
    presetLabel: "GIF Converter & Cropper",
    highlights: [
      "2-Pass median-cut GIF palette synthesis",
      "Visual drag-handle cropping & timeline trim",
      "Up to 250 MB in-browser WASM processing",
    ],
    faqs: [
      {
        q: "How do I run GIF creation 100% locally?",
        a: "Select WASM mode in the GIF Synthesis Controls to keep all video and frame data inside your browser.",
      },
    ],
  },
  {
    slug: "merge-pdf",
    toolId: "pdf-editor",
    h1: "Merge, Split, Reorder, Sign & Redact PDFs Strictly In-Browser",
    title: "Merge PDF Online Free — No Upload, No Watermark | Zero-Frames",
    description:
      "Drag-to-reorder PDF pages, merge documents, fill AcroForms, sign, and burn irreversible PII redactions completely inside your browser memory.",
    presetLabel: "PDF Merger & Editor",
    highlights: [
      "100% client-side execution — PDFs never leave your device",
      "Drag-to-reorder pages, vector annotations & e-signatures",
      "Irreversible PII auto-redaction & selective page flattening",
    ],
    faqs: [
      {
        q: "Is PDF merging lossless?",
        a: "Yes. Merging, splitting, rotating, signing, and form filling preserve original vector PDF streams.",
      },
    ],
  },
  {
    slug: "pdf-editor",
    toolId: "pdf-editor",
    h1: "Complete In-Browser PDF Editor, Signer & PII Redactor",
    title: "Free Open-Source PDF Editor, Diff & PII Redactor | Zero-Frames",
    description:
      "Edit, merge, split, compare visual diffs, fill AcroForms, and redact PII inside PDFs up to 150 MB without uploading anything.",
    presetLabel: "Complete PDF Editor",
    highlights: [
      "Strictly client-side via pdf-lib and pdf.js Web Worker",
      "Email/SSN/Phone/Card regex auto-redaction scan",
      "Visual & text PDF diff comparison",
    ],
    faqs: [
      {
        q: "Are PDFs ever sent to a server?",
        a: "No. Every PDF tool runs 100% locally in your browser with zero server routes.",
      },
    ],
  },
  {
    slug: "pdf-to-image",
    toolId: "pdf-to-image",
    h1: "Convert PDF Pages to High-DPI PNG, JPG or WEBP Locally",
    title: "PDF to Image Converter (PNG, JPG, WEBP at 72–300 DPI) | Zero-Frames",
    description:
      "Render PDF pages to PNG, JPG, or WEBP images up to 300 DPI strictly inside your browser and export single images or batch ZIP archives.",
    presetLabel: "PDF to Image Converter",
    highlights: [
      "Runs 100% locally via pdf.js canvas rendering",
      "Selective page export or instant batch .zip download",
      "Supports documents up to 150 MB",
    ],
    faqs: [
      {
        q: "Does PDF to Image work offline?",
        a: "Yes — once the page and worker are cached, all rendering executes offline in your browser.",
      },
    ],
  },
  {
    slug: "remove-background",
    toolId: "bg-remover",
    h1: "AI Background Remover with Guided Alpha Matting & Manual Brush",
    title: "Remove Image Background Free in Browser (ISNet AI) | Zero-Frames",
    description:
      "Remove backgrounds strictly in-browser using ISNet neural segmentation, guided edge matting, manual erase/restore brush, and batch e-commerce presets.",
    presetLabel: "AI Background Remover",
    highlights: [
      "100% local WebGPU / WASM inference — photos never leave device",
      "Clear model weight sizes (~42 MB INT8, ~84 MB FP16, ~168 MB FP32)",
      "Interactive Before/After split slider & manual touch-up brush",
    ],
    faqs: [
      {
        q: "Why does the first run download a model?",
        a: "The AI runs on your own device, so weights download once (~42 MB to ~168 MB depending on precision) and stay cached in browser storage.",
      },
    ],
  },
  {
    slug: "ocr",
    toolId: "ocr-tool",
    h1: "Local Tesseract OCR, Invoice CSV Extractor & Searchable PDF",
    title: "Free In-Browser OCR & Invoice to Excel CSV Extractor | Zero-Frames",
    description:
      "Extract editable text from scanned PDFs and photos across 10 languages, parse invoices to Excel CSV/JSON, and build searchable PDFs locally.",
    presetLabel: "Local OCR & Searchable PDF",
    highlights: [
      "Strictly client-side via Tesseract WASM",
      "Batch receipts & invoices -> CSV/JSON parser",
      "Invisible copyable text layer embedded onto PDFs",
    ],
    faqs: [
      {
        q: "How large are OCR language downloads?",
        a: "Each selected language fetches ~4–15 MB of traineddata once and caches it locally in your browser.",
      },
    ],
  },
  {
    slug: "svg-optimizer",
    toolId: "svg-icons",
    h1: "SVG Optimizer & App Icon / Favicon Bundle Generator",
    title: "SVG Minifier & Favicon.ico / PWA Icon Generator | Zero-Frames",
    description:
      "Clean Illustrator/Figma SVG markup and generate multi-resolution favicon.ico, Apple Touch Icon, PWA maskable PNGs, and site.webmanifest in a ZIP.",
    presetLabel: "SVG Optimizer & App Icons",
    highlights: [
      "100% in-browser XML cleanup & coordinate rounding",
      "Generates favicon.ico (16/32/48) + 180/192/512 PNGs",
      "Preserves viewBox proportions automatically",
    ],
    faqs: [
      {
        q: "Does SVG optimization execute locally?",
        a: "Yes — both SVG cleanup and binary .ico encoding run strictly in browser TypeScript.",
      },
    ],
  },
  {
    slug: "pipelines",
    toolId: "pipelines",
    h1: "Chained Media Pipelines & Portal Pre-Flight Auto-Fixer",
    title: "Automated Multi-Step File Pipelines & Upload Pre-Flight | Zero-Frames",
    description:
      "Chain image resize, target KB compression, AI background removal, and PDF bundling in one click, or audit files against strict portal rules.",
    presetLabel: "Chained Pipelines & Pre-Flight",
    highlights: [
      "Runs 100% sequentially inside browser memory",
      "URL-shareable custom recipe tokens",
      "Auto-fixes files for Passport, Visa, Shopify & Portal specs",
    ],
    faqs: [
      {
        q: "Are pipeline files uploaded anywhere?",
        a: "No — every step passes in-memory File objects purely within your browser.",
      },
    ],
  },
  {
    slug: "launch-kit",
    toolId: "launch-kit",
    h1: "1-Click 6-Platform Product Launch Kit & Device Mockup Composer",
    title: "SaaS Mockup Generator & E-Commerce Launch Assets | Zero-Frames",
    description:
      "Generate Amazon 2000×2000, Shopify, Reels 9:16, LinkedIn 4:5, YouTube 16:9, OpenGraph 1200×630 cards, and macOS/Phone mockups locally.",
    presetLabel: "Launch Kit & Device Mockups",
    highlights: [
      "100% local HTML5 Canvas rendering",
      "Instant Ctrl+V screenshot paste support",
      "Batch ZIP export across 6 store & social sizes",
    ],
    faqs: [
      {
        q: "Does the Launch Kit add any watermarks?",
        a: "No — every PNG and ZIP bundle exports completely watermark-free.",
      },
    ],
  },
];

export function getTopLevelToolRoute(slug: string): SeoToolEntry | undefined {
  return TOP_LEVEL_TOOL_ROUTES.find((entry) => entry.slug === slug);
}
