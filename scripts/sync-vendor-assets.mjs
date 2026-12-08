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
    "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js",
    path.join(ffmpegOutDir, "ffmpeg-core.js")
  )
) {
  copyIfPresent(
    "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js",
    path.join(ffmpegOutDir, "ffmpeg-core.js")
  );
}

if (
  !copyIfPresent(
    "node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm",
    path.join(ffmpegOutDir, "ffmpeg-core.wasm")
  )
) {
  copyIfPresent(
    "node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm",
    path.join(ffmpegOutDir, "ffmpeg-core.wasm")
  );
}

// Build a self-contained zero-import ESM worker for @ffmpeg/ffmpeg so production builds never hit 404s on ./const.js or ./errors.js
const ffmpegEsmDir = path.join(root, "node_modules", "@ffmpeg", "ffmpeg", "dist", "esm");
const constPath = path.join(ffmpegEsmDir, "const.js");
const errorsPath = path.join(ffmpegEsmDir, "errors.js");
const workerPath = path.join(ffmpegEsmDir, "worker.js");
if (fs.existsSync(constPath) && fs.existsSync(errorsPath) && fs.existsSync(workerPath)) {
  const constSrc = fs.readFileSync(constPath, "utf8").replace(/^export\s+/gm, "");
  const errorsSrc = fs.readFileSync(errorsPath, "utf8").replace(/^export\s+/gm, "");
  const workerSrc = fs
    .readFileSync(workerPath, "utf8")
    .replace(/^import\s+[^;]+;\s*\r?\n?/gm, "");
  const bundledWorker = `// Bundled zero-import ESM worker for @ffmpeg/ffmpeg\n${constSrc}\n${errorsSrc}\n${workerSrc}\n`;
  const workerDest = path.join(ffmpegOutDir, "ffmpeg-worker.mjs");
  fs.writeFileSync(workerDest, bundledWorker, "utf8");
  console.log(`[sync-vendor] Bundled @ffmpeg/ffmpeg worker -> ${path.relative(root, workerDest)}`);
}

if (
  !copyIfPresent(
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    path.join(vendorDir, "pdf.worker.min.mjs")
  )
) {
  copyIfPresent(
    "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
    path.join(vendorDir, "pdf.worker.min.mjs")
  );
}

// Sync multi-threaded @ffmpeg/core-mt runtime assets (Remedy #7)
const ffmpegMtOutDir = path.join(vendorDir, "ffmpeg-mt");
fs.mkdirSync(ffmpegMtOutDir, { recursive: true });
for (const fname of [
  "ffmpeg-core.js",
  "ffmpeg-core.wasm",
  "ffmpeg-core.worker.js",
]) {
  if (
    !copyIfPresent(
      `node_modules/@ffmpeg/core-mt/dist/esm/${fname}`,
      path.join(ffmpegMtOutDir, fname)
    )
  ) {
    copyIfPresent(
      `node_modules/@ffmpeg/core-mt/dist/umd/${fname}`,
      path.join(ffmpegMtOutDir, fname)
    );
  }
}
