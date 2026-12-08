# Zero-Frames — Open-Source Media & Document Toolkit

**Zero-Frames** is a free, open-source media and document toolkit built with **Next.js 16**, **React 19**, **TypeScript**, and **Tailwind CSS v4**, affiliated with **[Nxt Apex](https://nxt-apex.vercel.app)**. Designed around a strict **Black, Cyan, and White** open-source interface, it unifies **10 local-first workflows**, **36 programmatic SEO landing pages**, an **embeddable iframe widget (`/embed`)**, a **Docker self-host stack**, a **pure static export mode (`npm run build:static`)**, and an **installable Offline PWA & Web Share Target**.

---

## Architecture: Do We Have a Backend?

**Yes — Zero-Frames uses a unified Hybrid Full-Stack Next.js Architecture** (Node.js API Route Handlers + Client-Side WASM/WebGPU). There is **no separate Python or Express server** to run; everything runs from one Next.js process (`npm run dev` / `npm start`):

| Module | Processing Engine | Where It Runs | Fallback / Notes |
| :--- | :--- | :--- | :--- |
| **Image Converter & Upscaler** | `sharp` + `heic-convert` + Canvas Super-Res + BMP/ICO codec | **Hybrid** (`POST /api/image/convert` + Browser Fallback) | Handles `TIFF`, `BMP`, `ICO`, `HEIC/HEIF`, target KB byte-budget search, Direct Folder Batch, and `2×/4×` edge-preserving upscaling. |
| **Audio & Video Converter** | WebCodecs GPU + Native `ffmpeg` / `@ffmpeg/ffmpeg` WASM | **Hybrid** (`WebCodecs` / `/api/media/convert` / WASM + OPFS) | WebCodecs GPU acceleration, OPFS multi-GB staging, Visual Trim & Crop, Social Aspect Reframer, Voice Denoiser + Loudnorm, Target MB budgets. |
| **GIF Studio & Cropper** | Native `ffmpeg` / `@ffmpeg/ffmpeg` WASM + `sharp` | **Hybrid** (`POST /api/media/convert`, `POST /api/gif/frames` + Browser Worker) | Uses 2-pass `palettegen`/`paletteuse` quantization in both Turbo Native and WASM modes. |
| **Complete PDF Editor** | `pdfjs-dist/legacy` (`pdf.js`) + `pdf-lib` | **100% Client-Side Browser** | Annotate, Sign, Redact, Merge, Split, Target MB Compress, **Interactive AcroForm Filler**, and **Side-by-Side Visual & Word Diff**. |
| **PDF to Image Converter** | `pdfjs-dist/legacy` (`pdf.js`) + Canvas + `JSZip` | **100% Client-Side Browser** | Dedicated page extractor exporting `PNG`, `JPG`, or `WEBP` at `72` / `150` / `300 DPI` with batch `.zip` support. |
| **AI Background Remover** | `@imgly/background-removal` (`ISNet`) + Guided Alpha Matting | **100% Client-Side WebGPU / WASM** | Single-shot touch-up brush + **Batch AI Cutout Queue** with **E-Commerce Framing (`1:1`, `4:5`, `16:9`, Auto-Center, Contact Shadow)**. |
| **Local OCR & Searchable PDF** | `tesseract.js` (`v7` WASM) + `pdf-lib` + `pdf.js` | **100% Client-Side Browser** | Extracts text from scanned PDFs & screenshots in 10 languages and builds **Searchable PDFs** with invisible copyable text overlays. |
| **SVG Optimizer & Icon Bundle** | Pure TypeScript SVG Minifier + Canvas + ICO Encoder | **100% Client-Side Browser** | Cleans SVG markup and bundles `favicon.ico` (16/32/48), Apple Touch, PWA PNGs, `site.webmanifest`, and `head-tags.html` in a `.zip`. |
| **Chained Pipelines & Validator** | In-browser Recipe Engine + Pre-Flight Rulebooks | **100% Client-Side Browser** | Chains Resize, KB Budget, Upscale, AI BG Remove, SVG Optimize, and PDF Steps, shares stateless URL tokens, and validates Visa/Gov/Tender specs. |
| **Launch Kit & Device Mockups** | Offscreen Canvas + Optional ISNet AI Cutout | **100% Client-Side Browser** | Exports 6 multi-platform Store/Ad assets simultaneously and frames `Ctrl+V` screenshots inside macOS/Browser/Phone mockups. |

> **Deployment Note:** Because `/api/image/convert` uses `sharp` and `heic-convert` (`runtime = "nodejs"`), deploy to a Node.js-capable host (Vercel, Railway, Render, Fly.io, Docker, or a VPS) rather than static-only hosting (`output: "export"`). On platforms without a system `ffmpeg` binary, Audio/Video and GIF tools remain fully functional via the built-in browser WASM worker.

---

## Core Studio Modules

### 1. Universal Image Converter & Optimizer (`Alt+1`)
- **Formats:** Cross-convert across `JPEG/JPG`, `PNG`, `WEBP`, `AVIF`, `BMP` (24/32-bit), `TIFF`, `ICO` (multi-resolution PNG/DIB), and `HEIC/HEIF` (input).
- **Capabilities:** Quality/compression slider (`5%–100%`), resize by pixels (`W × H`) or percentage (`%`) with aspect-ratio lock, EXIF/GPS metadata stripping with auto-orientation, interactive **Before/After split slider**, size-delta badges, and one-click `.zip` batch export.

### 2. Universal Audio & Video Converter (`Alt+2`)
- **Formats:** Full cross-conversion and audio extraction across `MP3`, `WAV`, `FLAC`, `AAC`, `OGG`, `M4A`, `MP4`, `MPEG`, `MOV`, `MKV`, `AVI`, and `WEBM`.
- **Capabilities:** Extract audio from video, synthesize canvas streams when converting audio → video, tune audio/video bitrate, sample rate (`16 kHz`–`48 kHz`), mono/stereo channels, resolution (`360p`–`2160p`), FPS, codec speed presets (`ultrafast`–`slow`), live progress tracking, and instant cancellation (`AbortSignal` / worker termination).

### 3. GIF Studio & Visual Cropper (`Alt+3`)
- **Video → GIF:** Start/end trim timeline, interactive `ReactCrop` handles with live pixel coordinates (`X`, `Y`, `W × H`), FPS selector, width scaling, and loop controls.
- **Images → GIF Frame Sequencer:** Multi-image upload with drag-and-drop reordering and per-frame delay (`ms`).
- **GIF → Video:** Convert bloated GIFs into compact `MP4` (H.264) or `WEBM` (VP8).
- **GIF Optimizer:** Re-quantize with **2-pass `palettegen` / `paletteuse`** (`32–256` colors, `Bayer`, `Floyd-Steinberg`, or `Sierra2` dithering).

### 4. Complete PDF Editor (`Alt+4`)
- **Viewer & Page Management:** HiDPI `pdf.js` renderer with draggable thumbnail sidebar to **Merge** multiple PDFs, **Split/Extract** page ranges (e.g., `1-3, 5` or individual PDFs in `.zip`), **Reorder**, **Rotate (`90°`)**, and **Delete** pages.
- **Annotations & Redaction:** Add/edit styled text overlays (with WinAnsi Unicode sanitization), freehand ink drawings, highlights, image stamps, **Digital Signatures** (Draw ink, Type script, or Upload), and **Redactions** (with optional selective page flattening/burn-in).
- **Convert & Compress:** Lossless or DPI-targeted PDF compression, **PDF → Images (`PNG`/`JPG`)**, and **Images → PDF** (`A4`, `US Letter`, or `Fit to Image`).

### 5. PDF to Image Converter (`Alt+5`)
- **Dedicated High-DPI Page Extractor:** Load one or multiple PDFs, preview all page thumbnails, filter by **All**, **Checked**, or **Page Range** (`1-3, 5`), choose **`PNG`**, **`JPG`**, or **`WEBP`** at **`72`**, **`150`**, or **`300 DPI`**, inspect full-size renders, and download pages individually or as a single `.zip`.

### 6. AI Background Remover & Refine Tool (`Alt+6`)
- **ISNet + Guided Alpha Matting:** Client-side `ISNet` (`FP32` Ultra / `FP16` Default / `INT8` Fast) segmentation paired with an `O(N)` **Guided Image Filter**, edge choke/expand, feathering, and foreground color decontamination for hair, fur, and complex edges.
- **Interactive Refine Canvas:** **Restore / Erase soft brush** (adjustable size & softness, `Ctrl+Z` / `Ctrl+Y` Undo/Redo), **Before/After split slider**, **Alpha Matte X-Ray view**, and **Transparent / Solid Color / Bokeh Blur / Custom Photo** backdrop compositing.

### 7. Local OCR & Searchable PDF (`Alt+7`)
- **Tesseract WASM Engine:** Recognizes text from scanned PDFs, receipts, and screenshots locally across 10 languages (`eng`, `spa`, `fra`, `deu`, `ita`, `por`, `hin`, `tam`, `chi_sim`, `jpn`).
- **Exports:** Copy to clipboard, download `.txt` / `.md`, or generate a true **Searchable PDF** with invisible copy-paste word overlays positioned at exact OCR bounding boxes.

### 8. SVG Optimizer & App Icon Bundle Generator (`Alt+8`)
- **SVG Optimizer:** Strips comments, editor metadata, empty groups, and rounds decimal coordinates with live `.bg-checkerboard` preview and byte-savings metrics.
- **App Icon & Favicon Bundle:** Generates a complete deployment `.zip` containing multi-resolution `favicon.ico` (`16/32/48px`), `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `icon-192x192.png`, `icon-512x512.png`, `maskable-icon-512x512.png`, `site.webmanifest`, and `head-tags.html`.

### 9. Chained Multi-Step Pipelines ("Recipes") (`Alt+9`)
- **Zero Re-Uploads:** Flow files sequentially across `Resize → Target Size Budget → 2× Upscale → AI Cutout → Images to PDF` in one automated batch run, save custom recipes to `localStorage`, and export `.zip` bundles.

---

## Installable Offline PWA & Share Target

Zero-Frames ships `public/manifest.webmanifest` and `public/sw.js` with offline app-shell caching, an automatic **"Install App"** prompt when eligible, and **Android/Mobile Web Share Target** support (`/?shared=1`) so files shared from other apps route straight into the matching toolkit module.

---

## Project Structure

```text
zero-frames/
├── app/
│   ├── api/
│   │   ├── gif/frames/route.ts         # Native FFmpeg image-sequence -> GIF endpoint
│   │   ├── image/convert/route.ts      # Sharp + HEIC + BMP/ICO conversion endpoint
│   │   └── media/convert/route.ts      # Native FFmpeg probe & A/V/GIF conversion endpoint
│   ├── globals.css                     # Black/Cyan/White theme & animations
│   ├── layout.tsx                      # Root layout, PWA manifest & Nxt Apex metadata
│   └── page.tsx                        # Unified Toolkit hosting all 9 modules
├── components/
│   ├── layout/                         # HeroSection, AboutSection, FooterSection, StudioShell
│   ├── modules/                        # 9 isolated tool modules + SignatureModal
│   ├── pwa/PwaRegister.tsx             # Service worker, install prompt & Share Target bridge
│   └── shared/                         # DropzoneCard, QueueItemCard, BeforeAfterSlider
├── lib/
│   ├── bg-remover/alphaMatting.ts      # Guided image filter, bbox auto-center, brush
│   ├── ffmpeg/                         # FFmpeg CLI builder, denoise/trim/crop, native & WASM runners
│   ├── image/                          # Sharp pipeline, target budget solver, 2x/4x upscaler, BMP/ICO
│   ├── media/webcodecsTranscoder.ts    # Hardware WebCodecs GPU probing & transcoding
│   ├── memory/objectUrlManager.ts      # Tracked ObjectURL registry for leak prevention
│   ├── pdf/                            # pdf-lib engine (AcroForm, Searchable PDF), pdf.js, Visual/Word Diff
│   ├── pipeline/pipelineEngine.ts      # Multi-step recipe orchestrator
│   ├── storage/                        # OPFS multi-GB staging & Folder-to-Folder batch API
│   ├── svg/svgOptimizer.ts             # SVG cleanup & minification utilities
│   ├── utils/formatters.ts             # Byte formatting, delta calculation, download helpers
│   └── zip/batchZip.ts                 # JSZip batch exporter with filename deduplication
├── public/
│   ├── icons/                          # PWA SVG & 192/512 PNG icons
│   ├── manifest.webmanifest            # Installable PWA + Web Share Target manifest
│   └── sw.js                           # App-shell offline cache & share_target POST handler
├── scripts/sync-vendor-assets.mjs      # Copies FFmpeg WASM core & pdf.js worker to public/vendor/
└── tests/                              # Node.js test runner suites
```

---

## Getting Started

```bash
# 1. Install dependencies
npm install

# 2. Start development server (automatically syncs WASM & worker assets to public/vendor/)
npm run dev

# 3. Run automated unit & API integration tests
npm test

# 4. Run TypeScript, ESLint, and Production Build checks
npm run typecheck
npm run lint
npm run build

# 5. Start production server
npm start
```

Open `http://localhost:3000` in your browser. Optional system binary: install `ffmpeg` / `ffprobe` on the host OS to enable **Turbo Native** hardware acceleration for Audio/Video and GIF processing.
