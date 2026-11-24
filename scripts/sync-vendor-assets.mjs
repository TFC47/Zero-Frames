import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const vendorDir = path.join(root, "public", "vendor");
const ffmpegOutDir = path.join(vendorDir, "ffmpeg");

fs.mkdirSync(ffmpegOutDir, { recursive: true });

const copyIfPresent = (srcRel, destPath) => {
  const src = path.join(root, srcRel);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, destPath);
    console.log(`[sync-vendor] Copied ${srcRel} -> ${path.relative(root, destPath)}`);
    return true;
  }
  return false;
};

if (
  !copyIfPresent(
    "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js",
    path.join(ffmpegOutDir, "ffmpeg-core.js")
  )
) {
  copyIfPresent(
    "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js",
    path.join(ffmpegOutDir, "ffmpeg-core.js")
  );
}

if (
  !copyIfPresent(
    "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm",
    path.join(ffmpegOutDir, "ffmpeg-core.wasm")
  )
) {
  copyIfPresent(
    "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm",
    path.join(ffmpegOutDir, "ffmpeg-core.wasm")
  );
}

if (
  !copyIfPresent(
    "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
    path.join(vendorDir, "pdf.worker.min.mjs")
  )
) {
  copyIfPresent(
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    path.join(vendorDir, "pdf.worker.min.mjs")
  );
}
