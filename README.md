# Zero-Frames — Open-Source Media & Document Toolkit

**Zero-Frames** is a free, open-source media and document toolkit built with **Next.js 16**, **React 19**, **TypeScript**, and **Tailwind CSS v4**, affiliated with **[Nxt Apex](https://nxt-apex.vercel.app)**. Designed around a strict **Black, Cyan, and White** open-source interface, it unifies six workflows in a spacious full-width workspace with batch queues, live progress, instant cancellation, and automatic memory cleanup.

---

## Architecture: Do We Have a Backend?

**Yes — Zero-Frames uses a unified Hybrid Full-Stack Next.js Architecture** (Node.js API Route Handlers + Client-Side WASM/WebGPU). There is **no separate Python or Express server** to run; everything runs from one Next.js process (`npm run dev` / `npm start`):

| Module | Processing Engine | Where It Runs | Fallback / Notes |
| :--- | :--- | :--- | :--- |
| **Image Converter** | `sharp` + `heic-convert` + custom BMP/ICO codec | **Node.js Backend** (`POST /api/image/convert`) | Handles `TIFF`, `BMP`, `ICO`, and `HEIC/HEIF` formats unsupported by browser `<canvas>`. |
| **Audio & Video Converter** | Native `ffmpeg` / `@ffmpeg/ffmpeg` WASM | **Hybrid** (`GET/POST /api/media/convert` + Browser Worker) | Probes host for native `ffmpeg` (`Turbo Native`). Automatically falls back to browser WASM if unavailable. |
| **GIF Studio & Cropper** | Native `ffmpeg` / `@ffmpeg/ffmpeg` WASM + `sharp` | **Hybrid** (`POST /api/media/convert`, `POST /api/gif/frames` + Browser Worker) | Uses 2-pass `palettegen`/`paletteuse` quantization in both Turbo Native and WASM modes. |
| **Complete PDF Editor** | `pdfjs-dist/legacy` (`pdf.js`) + `pdf-lib` | **100% Client-Side Browser** | Zero PDF files leave the browser; worker assets served locally from `/public/vendor/`. |
| **PDF to Image Converter** | `pdfjs-dist/legacy` (`pdf.js`) + Canvas + `JSZip` | **100% Client-Side Browser** | Dedicated page extractor exporting `PNG`, `JPG`, or `WEBP` at `72` / `150` / `300 DPI` with batch `.zip` support. |
| **AI Background Remover** | `@imgly/background-removal` (`ISNet`) + Guided Alpha Matting | **100% Client-Side WebGPU / WASM** | Neural segmentation + `O(N)` Guided Filter & touch-up brush run directly in-browser. |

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
│   ├── layout.tsx                      # Root layout & Nxt Apex metadata
│   └── page.tsx                        # Unified Toolkit hosting all 6 modules
├── components/
│   ├── layout/                         # HeroSection, AboutSection, FooterSection, StudioShell
│   ├── modules/                        # 6 isolated tool modules (including PdfToImageModule) + SignatureModal
│   └── shared/                         # DropzoneCard, QueueItemCard, BeforeAfterSlider
├── lib/
│   ├── bg-remover/alphaMatting.ts      # Guided image filter, feather, decontamination, brush
│   ├── ffmpeg/                         # FFmpeg CLI builder, native runner & WASM runner
│   ├── image/                          # Sharp pipeline, client fallback & pure TS BMP/ICO/TIFF codecs
│   ├── memory/objectUrlManager.ts      # Tracked ObjectURL registry for leak prevention
│   ├── pdf/                            # pdf-lib engine & pdf.js client renderer
│   ├── utils/formatters.ts             # Byte formatting, delta calculation, download helpers
│   └── zip/batchZip.ts                 # JSZip batch exporter with filename deduplication
├── scripts/sync-vendor-assets.mjs      # Copies FFmpeg WASM core & pdf.js worker to public/vendor/
└── tests/                              # Node.js test runner suites (18 automated tests)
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
