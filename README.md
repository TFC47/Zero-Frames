# Zero-Frames — All-in-One Media & Document Studio

**Zero-Frames** is a high-performance, privacy-first media and document studio built with **Next.js 16**, **React 19**, **TypeScript**, and **Tailwind CSS v4**. It unifies five flagship creative & productivity pipelines inside one sleek dark-mode interface with batch processing, live progress telemetry, cancellation support, and automatic `ObjectURL` memory cleanup.

---

## Core Studio Modules

### 1. Universal Image Converter & Optimizer (`Alt+1`)
- **Formats:** Full cross-conversion across `JPEG/JPG`, `PNG`, `WEBP`, `AVIF`, `BMP` (24/32-bit), `TIFF`, `ICO` (multi-resolution), and `HEIC/HEIF` (input).
- **Capabilities:** Quality/compression slider, resize by pixels (`W × H`) or percentage (`%`) with aspect-ratio lock, EXIF/GPS metadata stripping with automatic orientation normalization, interactive **Before/After split slider**, and single-click `.zip` batch export.

### 2. Universal Audio & Video Converter (`Alt+2`)
- **Formats:** Full transcoding & audio extraction across `MP3`, `WAV`, `FLAC`, `AAC`, `OGG`, `M4A`, `MP4`, `MPEG`, `MOV`, `MKV`, `AVI`, and `WEBM`.
- **Capabilities:** Extract audio from video, customize audio/video bitrate, sample rate (`16 kHz`–`48 kHz`), mono/stereo channels, resolution (`360p`–`4K`), FPS, codec speed presets, real-time progress, and instant job cancellation.
- **Hybrid Engine:** Automatically uses local native `FFmpeg` when available for hardware speed, with seamless fallback to client-side `@ffmpeg/ffmpeg` WASM workers.

### 3. GIF Studio & Visual Cropper (`Alt+3`)
- **4 Dedicated Workflows:**
  1. **Video → GIF** (`MP4`/`MOV`/`WEBM`/`MPEG`/`MKV`/`AVI` → `GIF`) with start/end trim timeline & interactive `ReactCrop` handles with live pixel coordinates (`X`, `Y`, `W × H`).
  2. **Images → GIF Frame Sequencer** with drag-and-drop frame reordering and per-frame delay (`ms`).
  3. **GIF → Video** (`MP4` H.264 / `WEBM` VP8) for up to 85%+ file size reduction.
  4. **GIF Optimizer & Resizer** with FPS control, width scaling, loop count, and **2-pass `palettegen` / `paletteuse`** quantization (`Bayer`, `Floyd-Steinberg`, `Sierra2`).

### 4. Complete PDF Editor (`Alt+4`)
- **Viewer & Page Management:** Crisp `pdf.js` HiDPI multi-page viewer with draggable thumbnail sidebar to **Merge** multiple PDFs, **Split/Extract** page ranges (e.g. `1-3, 5` or individual PDFs in `.zip`), **Reorder**, **Rotate (`90°`)**, and **Delete** pages.
- **Annotations & Security:** Add/edit styled text overlays, freehand ink drawings, translucent highlights, image stamps, **Digital Signatures** (Draw ink, Type script, or Upload), and **Redactions** (including optional irreversible page flattening/burn-in).
- **Conversion & Compression:** Lossless or DPI-targeted PDF compression, **PDF → Images (`PNG`/`JPG`)**, and **Images → PDF** (`A4`, `US Letter`, or `Fit to Image`).

### 5. AI Background Remover & Refine Studio (`Alt+5`)
- **AI + Guided Alpha Matting:** Runs `ISNet` (`FP32` / `FP16` / `INT8`) neural segmentation in-browser via `@imgly/background-removal` (WebGPU/WASM), enhanced with an `O(N)` **Guided Image Filter** and foreground color decontamination for fine hair, fur, and complex silhouettes.
- **100% Perfection Touch-Up Canvas:** Interactive **Restore / Erase soft brush** (adjustable size & feather softness with `Ctrl+Z` / `Ctrl+Y` Undo/Redo), **Before/After split slider**, **Alpha Matte X-Ray view**, and **Transparent / Solid Color / Portrait Bokeh Blur / Custom Backdrop** compositing.

---

## Getting Started

```bash
# Install dependencies
npm install

# Start development server (auto-syncs local WASM/worker assets)
npm run dev

# Run automated unit & integration test suite
npm test

# Run TypeScript, ESLint, and Production Build checks
npm run typecheck
npm run lint
npm run build
```

Open `http://localhost:3000` in your browser.
