# AGENTS.md — Zero-Frames Engineering & Architecture Guide

This document defines the architecture, design tokens, invariants, and verification workflow for coding agents working in **Zero-Frames**.

---

## 1. Tech Stack & Runtime Architecture

- **Framework:** Next.js `16.1.6` (App Router, Turbopack), React `19.2.3`, TypeScript `5`, Tailwind CSS `v4`.
- **Hybrid Processing Model (Unified Full-Stack Next.js App):**
  - **Node.js API Routes (`app/api/*`, `export const runtime = "nodejs"`):**
    - `app/api/image/convert/route.ts` -> calls `lib/image/convertImageServer.ts` (`sharp`, `heic-convert`, `lib/image/bmpIcoCodec.ts`).
    - `app/api/media/convert/route.ts` -> `GET` checks native `ffmpeg` availability; `POST` executes `lib/ffmpeg/serverFfmpeg.ts` with `AbortSignal` process killing.
    - `app/api/gif/frames/route.ts` -> builds multi-frame animated GIFs from mixed-size image uploads via `assembleFramesToGifServer`.
  - **Client-Side Browser Engines:**
    - **FFmpeg WASM Fallback:** `lib/ffmpeg/wasmFfmpeg.ts` (`@ffmpeg/ffmpeg` + `/vendor/ffmpeg/ffmpeg-core.*`).
    - **Complete PDF Editor:** `lib/pdf/pdfEngine.ts` (`pdf-lib`) + `lib/pdf/pdfClientRenderer.ts` (`pdfjs-dist` using `/vendor/pdf.worker.min.mjs`).
    - **AI Background Remover:** `@imgly/background-removal` (WebGPU with automatic CPU WASM fallback) + `lib/bg-remover/alphaMatting.ts` (`O(N)` Guided Image Filter, edge shift, feathering, decontamination, soft brush).
- **COOP / COEP Headers (`next.config.ts`):**
  - Uses `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Opener-Policy: same-origin` so `SharedArrayBuffer` works for `@ffmpeg/ffmpeg` while ONNX/WASM assets still load cleanly. Do not tighten COEP to `require-corp` unless all cross-origin assets send CORP headers.
  - `serverExternalPackages: ["sharp", "heic-convert"]` must remain in `next.config.ts`.

---

## 2. Strict UI/UX Color Palette & Visual Rules

All UI components in `app/` and `components/` **MUST** adhere strictly to the studio's four-role palette:

1. **Black (Backgrounds & Surfaces):** `#000000` (`bg-black`), `#060606` (`bg-[#060606]`), `#080d0f` / `#091114` (active card surfaces), and `.bg-checkerboard` (`#050505` / `#141414`) for transparency previews.
2. **Cyan (Primary Interactive Accent):** `cyan-400` / `cyan-300` / `cyan-500` for primary CTAs (`bg-cyan-400 text-black`), active tabs/nav states, format pills, progress bars, focus borders, dropzone hover states, and `ReactCrop` handles.
3. **White (Typography, Hairlines & Secondary Surfaces):** `text-white`, `text-white/45..80`, `border-white/10..25`, `bg-white/5..10`.
4. **Gold (Special Areas Only):** `amber-400` / `amber-300` is reserved **exclusively** for high-value prestige/pro areas:
   - Studio PRO crown badge (`StudioShell.tsx`)
   - `2-Pass HD` / `AI Pro` nav badges & `Turbo Native` toggle
   - `ISNet FP32 (Ultra)` model option
   - `Sign` / Digital Signature actions (`PdfEditorModule.tsx`, `SignatureModal.tsx`)
   - Master batch `Export All (.zip)` / `Split All (.zip)` & completion highlights
   - **Never** reintroduce `emerald`, `violet`, `fuchsia`, `purple`, `rose`, `pink`, `teal`, `orange`, `blue`, `indigo`, `green`, or `red` Tailwind classes into UI components.

---

## 3. Critical Engineering Invariants

1. **Memory & ObjectURL Lifecycle:**
   - Every `URL.createObjectURL(...)` in React components must use `useObjectUrls()` (`lib/memory/objectUrlManager.ts`) or be explicitly revoked on replacement/unmount/cancel.
   - When canceling a batch (`handleClearAll`), set the batch cancellation ref (`batchCancelledRef`) and abort all active `AbortController`s.
2. **PDF Engine & Worker Safety:**
   - Always pass `pdfBytes.slice()` to `pdfjs.getDocument({ data: ... })` so transferring the buffer to the `pdf.js` Web Worker never detaches the caller's `Uint8Array`.
   - Always sanitize user-provided text through `sanitizeWinAnsiText()` in `lib/pdf/pdfEngine.ts` before calling `PDFPage.drawText()` with `StandardFonts`.
   - When burning in redactions (`flattenRedactions`), use `replacePagesWithRasterizedBitmaps()` so non-redacted pages remain lossless vector PDFs.
3. **Background Remover Offscreen Composition:**
   - Never rely solely on the mounted `<canvas>` ref for downloads or split-slider snapshots (it is unmounted when `viewMode === "split"`). Always render via `composeFinalCutoutCanvas()`.
   - Keep `Ctrl+Z` / `Ctrl+Y` listeners scoped to `isActive && hasMask` and ignore events originating from `INPUT`, `TEXTAREA`, or `SELECT`.
4. **Vendor Asset Syncing:**
   - `scripts/sync-vendor-assets.mjs` copies `@ffmpeg/core` and `pdfjs-dist` worker files into `public/vendor/` (gitignored). Always run `npm run dev` or `npm run build` (not bare `next dev`/`next build`) so `public/vendor/` stays synced.
5. **React Compiler / ESLint Rules:**
   - `eslint-config-next` enforces `react-hooks/refs` and `react-hooks/set-state-in-effect`. Do not read/write `ref.current` during render or call `setState` synchronously inside `useEffect`.

---

## 4. Verification & Git Workflow

Before committing or pushing any changes, run all four checks and confirm 100% pass:

```bash
npm test       # Node --test runner across tests/*.test.mts (with @/ alias hook)
npm run typecheck
npm run lint
npm run build  # Syncs vendor assets and verifies Turbopack production build
```

- Keep commits atomic and descriptive on feature branches or fast-forward cleanly into `main`. Never commit `node_modules/`, `.next/`, or `public/vendor/`.
