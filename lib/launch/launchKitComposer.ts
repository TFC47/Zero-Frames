/**
 * 1-Click Multi-Platform E-Commerce Launch Kit & SaaS Device Mockup Composer (Features #5 & #8).
 */

export interface LaunchTargetSpec {
  id: string;
  label: string;
  platform: string;
  width: number;
  height: number;
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
  defaultBgHex: string;
  paddingFrac: number;
}

export const LAUNCH_KIT_TARGETS: LaunchTargetSpec[] = [
  {
    id: "amazon-main",
    label: "Amazon Main (2000×2000)",
    platform: "Amazon 1:1 Pure White",
    width: 2000,
    height: 2000,
    mime: "image/jpeg",
    ext: "jpg",
    defaultBgHex: "#ffffff",
    paddingFrac: 0.1,
  },
  {
    id: "shopify-square",
    label: "Shopify Square (2048×2048)",
    platform: "Shopify WebP",
    width: 2048,
    height: 2048,
    mime: "image/webp",
    ext: "webp",
    defaultBgHex: "#060606",
    paddingFrac: 0.1,
  },
  {
    id: "reels-tiktok",
    label: "Reels / TikTok (1080×1920)",
    platform: "Vertical 9:16",
    width: 1080,
    height: 1920,
    mime: "image/jpeg",
    ext: "jpg",
    defaultBgHex: "#080d0f",
    paddingFrac: 0.14,
  },
  {
    id: "linkedin-portrait",
    label: "LinkedIn / IG (1080×1350)",
    platform: "Portrait 4:5",
    width: 1080,
    height: 1350,
    mime: "image/jpeg",
    ext: "jpg",
    defaultBgHex: "#081216",
    paddingFrac: 0.12,
  },
  {
    id: "youtube-thumb",
    label: "YouTube Cover (1280×720)",
    platform: "Widescreen 16:9",
    width: 1280,
    height: 720,
    mime: "image/jpeg",
    ext: "jpg",
    defaultBgHex: "#000000",
    paddingFrac: 0.1,
  },
  {
    id: "og-card",
    label: "OpenGraph / X (1200×630)",
    platform: "Social Share Card",
    width: 1200,
    height: 630,
    mime: "image/png",
    ext: "png",
    defaultBgHex: "#000000",
    paddingFrac: 0.1,
  },
];

export type MockupFrameStyle = "macos" | "browser" | "phone" | "floating";

export interface MockupComposeOptions {
  frameStyle: MockupFrameStyle;
  titleText: string;
  urlText: string;
  backdropMode: "midnight-cyan" | "pure-black" | "crisp-white";
  paddingPx: number;
  cornerRadiusPx: number;
  aspect: "auto" | "16:9" | "4:3" | "1:1";
}

/**
 * Renders a single launch-kit asset onto an offscreen canvas with framing & optional caption badge.
 */
export async function renderLaunchKitAsset(
  sourceImg: HTMLImageElement,
  spec: LaunchTargetSpec,
  options?: { overrideBgHex?: string; headlineBadge?: string }
): Promise<{ blob: Blob; filenameSuffix: string }> {
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const bg = options?.overrideBgHex || spec.defaultBgHex;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, spec.width, spec.height);

  // Subtle radial accent glow on dark backgrounds
  if (bg === "#000000" || bg === "#060606" || bg === "#080d0f" || bg === "#081216") {
    const grad = ctx.createRadialGradient(
      spec.width / 2,
      spec.height * 0.42,
      spec.width * 0.05,
      spec.width / 2,
      spec.height * 0.42,
      spec.width * 0.65
    );
    grad.addColorStop(0, "rgba(34, 211, 238, 0.16)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, spec.width, spec.height);
  }

  const hasBadge = Boolean(options?.headlineBadge?.trim());
  const topReserve = hasBadge ? Math.round(spec.height * 0.1) : 0;
  const safeW = spec.width * (1 - spec.paddingFrac * 2);
  const safeH = (spec.height - topReserve) * (1 - spec.paddingFrac * 2);
  const scale = Math.min(
    safeW / Math.max(1, sourceImg.naturalWidth),
    safeH / Math.max(1, sourceImg.naturalHeight)
  );
  const dw = sourceImg.naturalWidth * scale;
  const dh = sourceImg.naturalHeight * scale;
  const dx = (spec.width - dw) / 2;
  const dy = topReserve + (spec.height - topReserve - dh) / 2;

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = Math.round(spec.width * 0.025);
  ctx.shadowOffsetY = Math.round(spec.width * 0.012);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceImg, dx, dy, dw, dh);
  ctx.restore();

  if (hasBadge) {
    const label = options!.headlineBadge!.trim().slice(0, 36);
    const fontSize = Math.max(24, Math.round(spec.width * 0.032));
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(label);
    const pillW = Math.min(spec.width * 0.86, metrics.width + fontSize * 1.8);
    const pillH = Math.round(fontSize * 1.9);
    const pillX = (spec.width - pillW) / 2;
    const pillY = Math.round(spec.height * 0.045);

    ctx.fillStyle = "#22d3ee";
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.fillStyle = "#000000";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, spec.width / 2, pillY + pillH / 2 + 1, pillW - 20);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error(`Failed to render ${spec.id}`))),
      spec.mime,
      0.92
    );
  });
  return { blob, filenameSuffix: `_${spec.id}.${spec.ext}` };
}

/**
 * Renders a crisp 2x device mockup composition of a user screenshot or product shot (#8).
 */
export function renderDeviceMockupCanvas(
  sourceImg: HTMLImageElement,
  opts: MockupComposeOptions
): HTMLCanvasElement {
  const imgW = Math.max(320, sourceImg.naturalWidth || 1280);
  const imgH = Math.max(200, sourceImg.naturalHeight || 720);
  const chromeH =
    opts.frameStyle === "macos"
      ? 48
      : opts.frameStyle === "browser"
        ? 64
        : opts.frameStyle === "phone"
          ? 28
          : 0;
  const bezel = opts.frameStyle === "phone" ? 20 : 0;

  const cardW = imgW + bezel * 2;
  const cardH = imgH + chromeH + bezel * 2;
  const pad = Math.max(24, opts.paddingPx);

  let outW = cardW + pad * 2;
  let outH = cardH + pad * 2;

  if (opts.aspect !== "auto") {
    const [rw, rh] = opts.aspect.split(":").map(Number);
    const targetRatio = rw / rh;
    if (outW / outH > targetRatio) {
      outH = Math.round(outW / targetRatio);
    } else {
      outW = Math.round(outH * targetRatio);
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  // Backdrop
  if (opts.backdropMode === "pure-black") {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, outW, outH);
  } else if (opts.backdropMode === "crisp-white") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);
  } else {
    const grad = ctx.createLinearGradient(0, 0, outW, outH);
    grad.addColorStop(0, "#000000");
    grad.addColorStop(0.55, "#081216");
    grad.addColorStop(1, "#091114");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);

    const glow = ctx.createRadialGradient(
      outW * 0.5,
      outH * 0.35,
      20,
      outW * 0.5,
      outH * 0.35,
      outW * 0.65
    );
    glow.addColorStop(0, "rgba(34, 211, 238, 0.22)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, outW, outH);
  }

  const drawX = Math.round((outW - cardW) / 2);
  const drawY = Math.round((outH - cardH) / 2);
  const rad = Math.max(0, opts.cornerRadiusPx);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = opts.frameStyle === "phone" ? "#0a0a0a" : "#060606";
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, cardW, cardH, rad);
  ctx.fill();
  ctx.restore();

  // Clip inner frame contents cleanly
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, cardW, cardH, rad);
  ctx.clip();

  if (opts.frameStyle === "macos" || opts.frameStyle === "browser") {
    ctx.fillStyle = "#0b0f12";
    ctx.fillRect(drawX, drawY, cardW, chromeH);

    // Minimal geometric window controls in White/Cyan palette
    const dotY = drawY + chromeH / 2;
    [0.25, 0.55, 0.95].forEach((opacity, idx) => {
      ctx.fillStyle = idx === 2 ? "#22d3ee" : `rgba(255, 255, 255, ${opacity})`;
      ctx.beginPath();
      ctx.arc(drawX + 24 + idx * 20, dotY, 6, 0, Math.PI * 2);
      ctx.fill();
    });

    if (opts.frameStyle === "browser") {
      const barW = Math.min(cardW * 0.52, 460);
      const barX = drawX + (cardW - barW) / 2;
      const barY = drawY + 14;
      ctx.fillStyle = "#000000";
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, chromeH - 28, 10);
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
      ctx.stroke();

      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
      ctx.font = "500 15px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        opts.urlText || "https://zero-frames.app",
        drawX + cardW / 2,
        dotY,
        barW - 24
      );
    } else if (opts.titleText) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
      ctx.font = "600 15px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(opts.titleText, drawX + cardW / 2, dotY, cardW * 0.6);
    }
  } else if (opts.frameStyle === "phone") {
    ctx.fillStyle = "#050505";
    ctx.fillRect(drawX, drawY, cardW, cardH);
    // Dynamic island pill
    const pillW = Math.min(110, cardW * 0.25);
    ctx.fillStyle = "#161616";
    ctx.beginPath();
    ctx.roundRect(drawX + (cardW - pillW) / 2, drawY + 10, pillW, 12, 6);
    ctx.fill();
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceImg, drawX + bezel, drawY + chromeH + bezel, imgW, imgH);
  ctx.restore();

  // Crisp subtle outer stroke
  ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(drawX, drawY, cardW, cardH, rad);
  ctx.stroke();

  return canvas;
}
