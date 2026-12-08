import type { StudioToolId } from "@/types/studio";

export interface SeoToolEntry {
  slug: string;
  toolId: StudioToolId;
  h1: string;
  title: string;
  description: string;
  presetLabel: string;
  highlights: string[];
  faqs: { q: string; a: string }[];
}

export const TOOL_LANDING_CATALOG: SeoToolEntry[] = [
  {
    slug: "heic-to-jpg",
    toolId: "image-converter",
    h1: "Convert Apple HEIC / HEIF Photos to JPG Locally",
    title: "HEIC to JPG Converter — Free, Private & Open Source | Zero-Frames",
    description: "Convert iPhone HEIC and HEIF photos to universal JPG or WEBP locally in your browser or Node Sharp engine with EXIF GPS stripping.",
    presetLabel: "Image Converter · JPG + Strip EXIF",
    highlights: ["Handles 48MP iPhone photos >4.5MB locally", "Auto-rotates orientation and strips GPS tags", "Batch .zip & direct folder export"],
    faqs: [
      { q: "Are my iPhone HEIC photos uploaded to a cloud server?", a: "For files above 3.8 MB or offline PWA sessions, conversion happens 100% inside your browser via heic2any + Canvas." },
      { q: "Does it strip location metadata?", a: "Yes — Strip EXIF & GPS Metadata is enabled by default." },
    ],
  },
  {
    slug: "compress-image-under-200kb",
    toolId: "image-converter",
    h1: "Compress Photos Under 200 KB Without Guessing Quality",
    title: "Compress Image Under 200 KB Exact Budget Solver | Zero-Frames",
    description: "Binary-search image quality & dimensions to fit strict 50 KB, 100 KB, 200 KB, or 250 KB upload limits in JPG or WEBP.",
    presetLabel: "Image Converter · Target Size Budget",
    highlights: ["Exact KB byte-budget binary solver", "Zero watermark or daily file cap", "Real-time Before/After split slider"],
    faqs: [
      { q: "How does Fit Under KB work?", a: "Zero-Frames runs a bounded binary search over encoder quality and scale until the output fits cleanly under your KB cap." },
      { q: "Does it support batch compression?", a: "Yes, drop up to dozens of photos and download them in one .zip archive." },
    ],
  },
  {
    slug: "upscale-image-4x-local",
    toolId: "image-converter",
    h1: "Upscale Images 2× & 4× Locally With Tiled Super-Resolution",
    title: "Free 2× & 4× Local Image Upscaler (No Sign-Up) | Zero-Frames",
    description: "Upscale logos, product shots, and screenshots 2× or 4× using progressive resampling and 256px tiled edge-preserving detail recovery.",
    presetLabel: "Image Converter · Local Upscaler",
    highlights: ["Fast Lanczos + 256px Tiled Detail-Recovery engines", "Adjustable sharpening and bilateral denoise", "Instant Before/After zoom check"],
    faqs: [
      { q: "Why tiled processing?", a: "Processing in overlapping 256x256 tiles bounds memory so even large photos upscale without crashing mobile browsers." },
    ],
  },
  {
    slug: "avif-to-png-webp",
    toolId: "image-converter",
    h1: "Convert AVIF Images to PNG, JPG, or WEBP Instantly",
    title: "AVIF to PNG & WEBP Converter — Free Open-Source Tool | Zero-Frames",
    description: "Decode modern HDR/alpha AVIF files to lossless PNG or universal JPG/WEBP in batch mode.",
    presetLabel: "Image Converter · AVIF / PNG",
    highlights: ["Preserves alpha transparency in PNG & WEBP", "Batch queue + .zip download", "Works offline as an installable PWA"],
    faqs: [
      { q: "Does PNG keep AVIF transparency?", a: "Yes, RGBA transparency channels are preserved losslessly." },
    ],
  },
  {
    slug: "tiff-to-png-jpg-local",
    toolId: "image-converter",
    h1: "Convert Multi-MB TIFF Files to PNG, JPG, or WEBP Locally",
    title: "TIFF to PNG & JPG Converter (Supports >10MB Files) | Zero-Frames",
    description: "Convert print TIFF files using Sharp or our pure-TypeScript browser TIFF decoder (Uncompressed, PackBits, Deflate).",
    presetLabel: "Image Converter · Print TIFF",
    highlights: ["Decodes huge TIFFs locally without hitting upload limits", "Export crisp PNG, WEBP, or JPG", "100% open source by Nxt Apex"],
    faqs: [
      { q: "What TIFF compressions work offline?", a: "Uncompressed, PackBits, and Deflate TIFF strips decode directly in browser memory." },
    ],
  },
  {
    slug: "bmp-to-png-ico",
    toolId: "image-converter",
    h1: "Convert 24/32-Bit BMP Bitmaps & Multi-Size ICO Files",
    title: "BMP & ICO Converter — Pure TypeScript Browser Codec | Zero-Frames",
    description: "Convert Windows BMP bitmaps and multi-resolution ICO icons locally with zero external dependencies.",
    presetLabel: "Image Converter · BMP / ICO",
    highlights: ["Custom 24/32-bit BMP encoder & decoder", "Exports standard 16–256px PNG-wrapped ICO", "Instant local execution"],
    faqs: [
      { q: "Does it work without internet?", a: "Yes, once cached by the PWA Service Worker it runs completely offline." },
    ],
  },
  {
    slug: "mp4-to-mp3-audio-extractor",
    toolId: "media-converter",
    h1: "Extract MP3, WAV, or FLAC Audio From MP4 & MOV Videos",
    title: "Video to MP3 Audio Extractor — Native & Browser WASM | Zero-Frames",
    description: "Extract crystal-clear MP3, WAV, FLAC, AAC, or OGG audio tracks from MP4, MKV, MOV, and WEBM video files locally.",
    presetLabel: "Audio/Video · Extract MP3",
    highlights: ["Multi-threaded FFmpeg WASM + Native server speed", "Optional Voice & Podcast Denoiser + Loudnorm", "Trim start/end timestamps & fade in/out"],
    faqs: [
      { q: "Are multi-GB videos supported?", a: "Yes, videos 150MB+ automatically stage to OPFS local disk storage instead of hogging RAM." },
    ],
  },
  {
    slug: "compress-video-under-25mb",
    toolId: "media-converter",
    h1: "Compress Video Under 8 MB Discord or 25 MB Email Limit",
    title: "Compress Video Under 8 MB / 25 MB Exact Bitrate Budget | Zero-Frames",
    description: "Automatically compute exact video and audio bitrates to fit any clip cleanly under 8 MB Discord or 25 MB email limits.",
    presetLabel: "Audio/Video · Target MB Budget",
    highlights: ["Hardware WebCodecs GPU + Multi-thread WASM", "1-click 8MB, 25MB, 50MB presets", "Includes visual trim & 9:16 social reframer"],
    faqs: [
      { q: "Does it work on Discord & WhatsApp size caps?", a: "Yes, pick 8MB or 25MB and Zero-Frames calculates the safe bitrate budget automatically." },
    ],
  },
  {
    slug: "podcast-voice-denoiser",
    toolId: "media-converter",
    h1: "Remove Background Noise & Normalize Podcast Audio Locally",
    title: "Voice & Podcast Denoiser + EBU R128 Loudnorm | Zero-Frames",
    description: "Clean room hum and background noise from voice memos and podcast tracks using highpass, FFT denoise, and broadcast loudness normalization.",
    presetLabel: "Audio/Video · Voice Denoiser",
    highlights: ["80Hz rumble cut + afftdn FFT noise reduction", "-16 LUFS broadcast loudness normalization", "Add smooth audio fade-in & fade-out"],
    faqs: [
      { q: "Are my private voice recordings uploaded?", a: "Files over 3.8MB or WASM/static mode stay 100% on your device." },
    ],
  },
  {
    slug: "trim-crop-video-reels",
    toolId: "media-converter",
    h1: "Trim, Visual-Crop & Reframe Videos to 9:16 Reels or 1:1",
    title: "Video Trimmer, Cropper & Social Aspect Reframer | Zero-Frames",
    description: "Trim timestamps visually, draw pixel crop boxes, or center-reframe videos for 9:16 Reels/TikTok, 4:5 LinkedIn, and 1:1 square feeds.",
    presetLabel: "Audio/Video · Visual Trim & 9:16",
    highlights: ["Hardware WebCodecs GPU acceleration", "Instant -c copy lossless stream trim option", "Works across MP4, MOV, MKV, WEBM"],
    faqs: [
      { q: "What is Lossless Stream Copy?", a: "When trimming without re-scaling or filters, -c copy remuxes packets in seconds with zero quality loss." },
    ],
  },
  {
    slug: "webm-mkv-mov-to-mp4",
    toolId: "media-converter",
    h1: "Convert WEBM, MKV, MOV & AVI Videos to Universal MP4",
    title: "MKV / MOV / WEBM to MP4 Converter — GPU & WASM | Zero-Frames",
    description: "Remux or transcode MKV, MOV, AVI, MPEG, and WEBM videos into fast-start H.264 MP4 compatible with phones, browsers, and editors.",
    presetLabel: "Audio/Video · MP4 H.264",
    highlights: ["Lossless stream copy across MP4/MOV/MKV", "WebCodecs GPU + multi-threaded FFmpeg WASM", "Zero file limits or watermarks"],
    faqs: [
      { q: "Does MP4 include +faststart?", a: "Yes, moov atom faststart is enabled for instant web streaming." },
    ],
  },
  {
    slug: "video-to-gif-2pass-cropper",
    toolId: "gif-studio",
    h1: "Convert Video Clips to Crisp 2-Pass Palette GIFs",
    title: "Video to HD GIF Converter with Visual Cropper | Zero-Frames",
    description: "Trim screen recordings or MP4 clips, visually crop regions, and synthesize sharp 2-pass palettegen GIFs without banding.",
    presetLabel: "GIF Tool · 2-Pass Palette",
    highlights: ["Interactive touch/desktop pixel cropper", "Bayer, Floyd-Steinberg & Sierra2 dithering", "Loop count, FPS, and max-color controls"],
    faqs: [
      { q: "Why 2-pass palettegen?", a: "Standard GIF encoders use a fixed 256-color table causing muddy colors; 2-pass optimizes colors specifically for your clip." },
    ],
  },
  {
    slug: "gif-to-mp4-optimizer",
    toolId: "gif-studio",
    h1: "Shrink Bloated GIFs or Convert GIF to Compact MP4 / WEBM",
    title: "GIF Compressor & GIF to MP4 Converter | Zero-Frames",
    description: "Turn 20 MB animated GIFs into 1 MB crisp MP4/WEBM videos or re-quantize GIFs to fewer colors cleanly.",
    presetLabel: "GIF Tool · Optimize & GIF→MP4",
    highlights: ["Cut animated file weight up to 90%", "Supports reverse GIF → MP4 & WEBM", "Private browser WASM execution"],
    faqs: [
      { q: "How much smaller is GIF to MP4?", a: "H.264 MP4 loops typically shrink bloated GIFs by 75% to 92% while preserving sharper gradients." },
    ],
  },
  {
    slug: "images-to-animated-gif",
    toolId: "gif-studio",
    h1: "Combine PNG / JPG Frames Into an Animated GIF Sequence",
    title: "Images to Animated GIF Maker (Custom Per-Frame Delay) | Zero-Frames",
    description: "Upload mixed-dimension screenshots or photos, drag to reorder frames, set millisecond delays, and export an animated GIF.",
    presetLabel: "GIF Tool · Frame Sequencer",
    highlights: ["Auto-normalizes mixed image sizes cleanly", "Drag-and-drop sequence ordering", "Global or per-frame millisecond timing"],
    faqs: [
      { q: "Do all input images need the same dimensions?", a: "No, Zero-Frames centers and scales mixed-dimension frames automatically." },
    ],
  },
  {
    slug: "merge-split-reorder-pdf",
    toolId: "pdf-editor",
    h1: "Merge, Split, Rotate & Reorder PDF Pages Privately in Browser",
    title: "Merge & Split PDF Online (100% Client-Side, Private) | Zero-Frames",
    description: "Combine multiple PDFs, drag page thumbnails to reorder, rotate 90°, delete pages, and extract exact page ranges without uploading files.",
    presetLabel: "PDF Editor · Merge / Split",
    highlights: ["Zero server uploads — runs via pdf-lib & pdf.js", "Extract page ranges like 1-3, 5 or split all to .zip", "Lossless vector page preservation"],
    faqs: [
      { q: "Do my confidential PDFs touch any server?", a: "Never. Both rendering (pdf.js) and assembly (pdf-lib) run strictly inside browser memory." },
    ],
  },
  {
    slug: "compress-pdf-keep-text-selectable",
    toolId: "pdf-editor",
    h1: "Compress PDF Without Losing Selectable Vector Text",
    title: "Vector-Safe PDF Compressor & MB Target Shrinker | Zero-Frames",
    description: "Shrink bloated PDFs by recompressing only embedded JPEG image streams while keeping vector text crisp and searchable.",
    presetLabel: "PDF Editor · Vector-Safe Compress",
    highlights: ["Preserves sharp vector typography & hyperlinks", "Optional strict Target MB budget mode", "Strips tracking metadata"],
    faqs: [
      { q: "What makes Vector-Safe different?", a: "Instead of rasterizing text into blurry bitmaps, it targets only heavy embedded raster image streams inside the PDF." },
    ],
  },
  {
    slug: "fill-pdf-forms-acroform",
    toolId: "pdf-editor",
    h1: "Fill & Flatten Interactive AcroForm PDF Forms Locally",
    title: "Free PDF Form Filler & Flattener (Supports Unicode Fonts) | Zero-Frames",
    description: "Detect fillable text fields, checkboxes, dropdowns, and radio buttons inside AcroForm PDFs, edit values, and save flattened read-only copies.",
    presetLabel: "PDF Editor · AcroForm Filler",
    highlights: ["Auto-detects all AcroForm input types", "Supports Tamil, Hindi, Arabic & Unicode TTF embedding", "1-click form flattening for print & portals"],
    faqs: [
      { q: "Why flatten a PDF form?", a: "Flattening locks editable fields permanently into page content so values display identically on every portal and viewer." },
    ],
  },
  {
    slug: "compare-pdf-visual-word-diff",
    toolId: "pdf-editor",
    h1: "Compare Two PDFs Side-by-Side (Visual Pixel & Word Diff)",
    title: "PDF Compare Tool — Highlight Visual & Text Changes | Zero-Frames",
    description: "Compare contract revisions or design drafts side by side with a glowing Cyan pixel-delta map and word-by-word LCS text diff.",
    presetLabel: "PDF Editor · Compare / Diff",
    highlights: ["Pinpoints single-pixel layout shifts", "Word-by-word added/removed contract diff", "100% private client-side inspection"],
    faqs: [
      { q: "Does it work on scanned image PDFs?", a: "Yes — the Cyan Pixel Diff Map catches subtle visual edits even when there is no selectable text layer." },
    ],
  },
  {
    slug: "auto-redact-pii-compliance-pdf",
    toolId: "pdf-editor",
    h1: "Auto-Detect & Burn-In Redact Emails, PAN, Aadhaar, SSN & Cards in PDF",
    title: "Automated PII PDF Redactor — Irreversible Burn-In | Zero-Frames",
    description: "Scan contracts and KYC PDFs locally for emails, phone numbers, Luhn-checked cards, SSNs, PAN, Aadhaar, and IBANs and burn in permanent redactions.",
    presetLabel: "PDF Editor · PII Auto-Redactor",
    highlights: ["True burn-in rasterization on redacted pages only", "Selectable category toggles (Card, SSN, PAN, Email)", "Zero sensitive data leaves your device"],
    faqs: [
      { q: "Is redacted text truly removed from the file?", a: "Yes, redacted pages are replaced via rasterized bitmaps so underlying text objects cannot be copied or recovered." },
    ],
  },
  {
    slug: "sign-annotate-pdf-free",
    toolId: "pdf-editor",
    h1: "Sign, Draw, Highlight & Add Unicode Text Overlays to PDFs",
    title: "Free Open-Source PDF Signer & Annotator | Zero-Frames",
    description: "Draw, type, or upload handwritten signatures, add highlights, ink sketches, stamps, and multilingual Unicode annotations to PDFs.",
    presetLabel: "PDF Editor · Annotate & Sign",
    highlights: ["Draw/Type/Upload signature pad", "Unicode fontkit support for non-Latin scripts", "Zero account or subscription required"],
    faqs: [
      { q: "Can I annotate PDFs with non-English scripts?", a: "Yes, bundled SIL-OFL Noto Sans fonts load automatically when non-WinAnsi glyphs are entered." },
    ],
  },
  {
    slug: "images-to-pdf-a4-builder",
    toolId: "pdf-editor",
    h1: "Convert Batch JPG, PNG & WEBP Photos Into an A4 or Letter PDF",
    title: "Images to PDF Converter (A4, US Letter, Fit) | Zero-Frames",
    description: "Combine scans, receipts, and ID photos into a clean multi-page A4, US Letter, or exact-fit PDF with custom margins.",
    presetLabel: "PDF Editor · Images → PDF",
    highlights: ["Supports drag reordering before PDF build", "Portrait/landscape & margin pt sliders", "Instant client-side pdf-lib assembly"],
    faqs: [
      { q: "Which page size should I choose?", a: "Use A4 for standard documents/applications, or Fit Image when preserving original scan aspect ratios." },
    ],
  },
  {
    slug: "pdf-to-png-jpg-300dpi",
    toolId: "pdf-to-image",
    h1: "Export PDF Pages to Crisp PNG, JPG, or WEBP at 300 DPI",
    title: "PDF to Image Converter (72 / 150 / 300 DPI + ZIP) | Zero-Frames",
    description: "Render specific page ranges or entire multi-page PDFs as high-resolution 300 DPI PNG, JPG, or WEBP images locally.",
    presetLabel: "PDF to Image · 300 DPI Export",
    highlights: ["Visual thumbnail grid with page range filter", "72, 150, and 300 DPI crisp scale presets", "1-click batch .zip export"],
    faqs: [
      { q: "Can I extract only pages 2-5?", a: "Yes, enter a range like 2-5 or check individual thumbnails to export just those pages." },
    ],
  },
  {
    slug: "remove-background-ai-hair-fur",
    toolId: "bg-remover",
    h1: "Remove Image Backgrounds With AI + Touch-Up Brush (Free HD)",
    title: "AI Background Remover With Restore/Erase Brush | Zero-Frames",
    description: "Strip backgrounds locally with ISNet ONNX neural segmentation, O(N) Guided Alpha Matting for hair/fur, and an interactive touch-up brush.",
    presetLabel: "BG Remover · ISNet + Brush",
    highlights: ["Zero paywalled HD downloads", "Interactive Soft Restore/Erase brush + Undo/Redo", "Solid, Bokeh Blur, or Custom Photo backdrops"],
    faqs: [
      { q: "Are HD transparent PNG exports free?", a: "100% free and full-resolution with zero signup or watermarks." },
    ],
  },
  {
    slug: "shopify-amazon-white-background-batch",
    toolId: "bg-remover",
    h1: "Batch Product Background Remover (1:1 White + Contact Shadow)",
    title: "E-Commerce Batch Cutout Tool for Amazon & Shopify | Zero-Frames",
    description: "Auto-remove backgrounds on up to 50 product photos, auto-center bounding boxes onto 1:1 pure white canvases with soft contact shadows.",
    presetLabel: "BG Remover · E-Commerce Queue",
    highlights: ["1-click E-Commerce White 1:1 + Shadow preset", "Auto-centers uneven product shots uniformly", "4:5, 1:1 & 16:9 aspect framing + .zip export"],
    faqs: [
      { q: "Does it center products automatically?", a: "Yes — Auto-Center computes the exact alpha subject bounding box and pads evenly." },
    ],
  },
  {
    slug: "ocr-scanned-pdf-to-text",
    toolId: "ocr-tool",
    h1: "Extract Text From Scanned PDFs & Make Searchable PDFs Locally",
    title: "Free Local PDF OCR & Searchable PDF Builder | Zero-Frames",
    description: "Run private Tesseract WASM optical character recognition across scanned PDFs and screenshots in 10 languages and export .txt, .md, or Searchable PDF.",
    presetLabel: "Local OCR · Tesseract WASM",
    highlights: ["Creates real copy-paste Searchable PDFs", "10 languages (English, Tamil, Hindi, Spanish, CJK)", "Zero cloud document retention"],
    faqs: [
      { q: "What is a Searchable PDF?", a: "It keeps your scanned page image intact while overlaying invisible selectable text aligned to every recognized word." },
    ],
  },
  {
    slug: "invoice-receipt-pdf-to-csv-excel",
    toolId: "ocr-tool",
    h1: "Batch Extract Invoices & Receipts Into Clean Excel CSV / JSON",
    title: "PDF Invoice & Receipt to Excel CSV Extractor (Local) | Zero-Frames",
    description: "Drop dozens of PDF or photo invoices to extract Vendor, Invoice #, Date, Subtotal, Tax/GST, Tax ID, and Total into an Excel CSV locally.",
    presetLabel: "Local OCR · Batch Invoices → CSV",
    highlights: ["Extracts structured billing columns automatically", "Hybrid fast PDF text + OCR fallback for scans", "Outputs UTF-8 BOM Excel CSV & JSON"],
    faqs: [
      { q: "Does this send financial bills to external APIs?", a: "Never — extraction happens purely in browser memory for full accounting privacy." },
    ],
  },
  {
    slug: "svg-optimizer-cleaner",
    toolId: "svg-icons",
    h1: "Optimize, Clean & Minify SVG Icons Locally",
    title: "SVG Optimizer & Illustrator/Inkscape Cleaner | Zero-Frames",
    description: "Strip bloated XML comments, editor metadata, empty groups, and excessive decimals from SVG icons with live checkerboard preview.",
    presetLabel: "SVG & Icons · SVG Minifier",
    highlights: ["Removes Figma/Illustrator/Inkscape bloat", "Configurable coordinate decimal precision", "Instant byte-savings telemetry & copy button"],
    faqs: [
      { q: "Can it keep viewBox while removing fixed width/height?", a: "Yes, enable Remove Fixed Width/Height for fluid CSS SVG sizing." },
    ],
  },
  {
    slug: "favicon-pwa-app-icon-generator",
    toolId: "svg-icons",
    h1: "Generate Multi-Res favicon.ico + PWA & Apple Touch Icon ZIP",
    title: "Free App Icon & Favicon Bundle Generator | Zero-Frames",
    description: "Convert a single SVG or PNG mark into favicon.ico (16/32/48), apple-touch-icon.png (180px), PWA 192/512/maskable PNGs, manifest, and HTML tags.",
    presetLabel: "SVG & Icons · App Icon Bundle",
    highlights: ["9 production assets bundled in one .zip", "Custom rounded corner radius & backdrop fill", "Ready-to-paste HTML <head> link tags"],
    faqs: [
      { q: "What resolutions are inside favicon.ico?", a: "16x16, 32x32, and 48x48 PNG-wrapped frames compliant with modern browsers." },
    ],
  },
  {
    slug: "automated-media-pipeline-recipes",
    toolId: "pipelines",
    h1: "Chain Resize, Target KB, AI Cutout & PDF Steps Into 1 Recipe",
    title: "Automated Multi-Step Media Pipeline Builder | Zero-Frames",
    description: "Build repeatable media workflows (e.g., Resize 1920px -> WebP <250KB or AI BG Remove -> PDF), save locally, and share via URL.",
    presetLabel: "Pipelines · Chained Recipes",
    highlights: ["Built-in Web Hero, Product Pack & Scan Bundle", "Stateless shareable ?recipe= team URLs", "Custom step sequencing with localStorage save"],
    faqs: [
      { q: "How do team share links work without an account?", a: "The recipe steps are encoded directly inside a URL-safe token query parameter." },
    ],
  },
  {
    slug: "visa-exam-portal-photo-validator",
    toolId: "pipelines",
    h1: "Pre-Flight Validate & Auto-Fix Photos and PDFs for Portal Specs",
    title: "Visa, Exam & Tender File Validator + Auto-Fixer | Zero-Frames",
    description: "Audit candidate photos (600x600 JPG <=240KB, Gov <=200KB) and Tender PDFs (<=2MB Flattened) with Pass/Fail diagnostics and 1-click Auto-Fix.",
    presetLabel: "Pipelines · Portal Pre-Flight",
    highlights: ["Checks dimensions, format, byte cap & AcroForm lock", "Repairs all failing files automatically", "Downloads verified compliant .zip"],
    faqs: [
      { q: "What does Auto-Fix repair on PDFs?", a: "It flattens interactive form fields and shrinks oversized scans to fit under the portal MB cap." },
    ],
  },
  {
    slug: "multi-platform-ad-ecommerce-launch-kit",
    toolId: "launch-kit",
    h1: "Generate Amazon, Shopify, Reels, LinkedIn & OG Sizes From 1 Image",
    title: "1-Click Multi-Platform E-Commerce & Ad Launch Kit | Zero-Frames",
    description: "Drop one product shot and export 6 ready-to-publish canvases (2000x2000 Amazon, 2048px Shopify, 9:16 Reels, 4:5 LinkedIn, 16:9 YouTube, OG Card).",
    presetLabel: "Launch Kit · 6× Platform Export",
    highlights: ["Optional AI background removal before framing", "Custom top promo pill & brand backdrop override", "Instant 6-asset .zip bundle"],
    faqs: [
      { q: "Can I remove the background before generating all 6?", a: "Yes — enable AI Remove Background Before Framing to center the isolated product cleanly." },
    ],
  },
  {
    slug: "saas-screenshot-device-mockup-maker",
    toolId: "launch-kit",
    h1: "Frame SaaS Screenshots in macOS, Browser & Phone Mockups",
    title: "Free SaaS Screenshot & Device Mockup Composer | Zero-Frames",
    description: "Press Ctrl+V to paste a screenshot and wrap it in sleek macOS, Browser URL, or Phone frames on dark Cyan-glow backdrops for Product Hunt & social feeds.",
    presetLabel: "Launch Kit · Device Mockups",
    highlights: ["Supports instant Ctrl+V clipboard paste", "macOS, Browser Bar, Phone & Floating Shadow styles", "Custom padding, radius & 16:9 / 1:1 export"],
    faqs: [
      { q: "Are mockups free of watermarks?", a: "Yes — clean high-resolution PNG exports with zero watermarks." },
    ],
  },
  {
    slug: "universal-folder-batch-converter",
    toolId: "image-converter",
    h1: "Convert Entire Local Folders Directly Across Chrome, Safari & Firefox",
    title: "Folder-to-Folder Local Batch Media & Image Converter | Zero-Frames",
    description: "Pick an entire local folder of photos or media across Chromium, Safari, and Firefox and batch-convert locally to disk or .zip.",
    presetLabel: "Image Converter · Folder Batch",
    highlights: ["Uses File System Access API + webkitdirectory fallback", "Adaptive CPU/Battery-safe batch concurrency", "Supports TIFF, HEIC, WEBP, JPG, PNG"],
    faqs: [
      { q: "Does folder selection work in Safari and Firefox?", a: "Yes — when native showDirectoryPicker isn't present, Zero-Frames falls back to standard webkitdirectory picking + .zip export." },
    ],
  },
  {
    slug: "pdf-watermark-stamp-redact",
    toolId: "pdf-editor",
    h1: "Add Image Stamps & Permanent Black Redactions to PDFs",
    title: "PDF Redaction & Image Stamp Editor — Client-Side | Zero-Frames",
    description: "Place PNG/JPG logos cleanly onto PDF pages and draw or auto-detect black redactions with selective page burn-in.",
    presetLabel: "PDF Editor · Stamp & Redact",
    highlights: ["Non-redacted pages remain crisp lossless vectors", "Selective burn-in rasterization for security", "Supports rotated PDF pages cleanly"],
    faqs: [
      { q: "Are un-redacted pages converted to images?", a: "No, Zero-Frames selectively rasterizes ONLY pages containing burned-in redactions." },
    ],
  },
  {
    slug: "webp-to-png-jpg-lossless",
    toolId: "image-converter",
    h1: "Convert WEBP Images Back to Universal JPG or PNG Instantly",
    title: "WEBP to PNG & JPG Batch Converter — Private & Fast | Zero-Frames",
    description: "Convert modern WEBP downloads back to universal PNG or JPG files cleanly with custom resize & target KB limits.",
    presetLabel: "Image Converter · WEBP → PNG/JPG",
    highlights: ["Clean white matte fill on transparent WEBP → JPG", "Batch queue up to dozens of files", "Works 100% offline"],
    faqs: [
      { q: "What happens to transparent WEBP pixels in JPG?", a: "Transparent pixels automatically composite onto a crisp #FFFFFF canvas so black fringes never appear." },
    ],
  },
  {
    slug: "audio-trim-fade-mp3-wav",
    toolId: "media-converter",
    h1: "Trim MP3 / WAV Audio Clips & Add Smooth Fade-In / Fade-Out",
    title: "Free Audio Trimmer, Fader & Sample Rate Converter | Zero-Frames",
    description: "Cut intro/outro timestamps, apply smooth audio fades, switch mono/stereo channels, and convert across MP3, WAV, FLAC, AAC, OGG, and M4A.",
    presetLabel: "Audio/Video · Trim & Audio Fades",
    highlights: ["16kHz–48kHz broadcast sample rate conversion", "Mono/Stereo channel mixing", "Native + WASM local processing"],
    faqs: [
      { q: "Can I batch convert MP3s for podcasts?", a: "Yes, enable Voice & Podcast Denoiser + Loudnorm alongside Fade-In/Out and batch export to .zip." },
    ],
  },
];

export function getSeoToolBySlug(slug: string): SeoToolEntry | undefined {
  return TOOL_LANDING_CATALOG.find((e) => e.slug === slug);
}
