export function formatBytes(bytes: number | undefined | null, decimals = 2): string {
  if (bytes === undefined || bytes === null || Number.isNaN(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const sign = bytes < 0 ? "-" : "";
  const abs = Math.abs(bytes);
  const k = 1024;
  const dm = Math.max(0, decimals);
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(abs) / Math.log(k)));
  const val = abs / Math.pow(k, i);
  return `${sign}${val.toFixed(i === 0 ? 0 : dm)} ${sizes[i]}`;
}

export interface SizeDeltaInfo {
  label: string;
  percent: number;
  savedBytes: number;
  tone: "positive" | "negative" | "neutral";
}

export function computeSizeDelta(beforeBytes: number, afterBytes: number): SizeDeltaInfo {
  if (!beforeBytes || beforeBytes <= 0) {
    return { label: "0%", percent: 0, savedBytes: 0, tone: "neutral" };
  }
  const diff = afterBytes - beforeBytes;
  const pct = (diff / beforeBytes) * 100;
  if (Math.abs(pct) < 0.2) {
    return { label: "0%", percent: 0, savedBytes: 0, tone: "neutral" };
  }
  if (pct < 0) {
    return {
      label: `${pct.toFixed(1)}%`,
      percent: pct,
      savedBytes: beforeBytes - afterBytes,
      tone: "positive",
    };
  }
  return {
    label: `+${pct.toFixed(1)}%`,
    percent: pct,
    savedBytes: beforeBytes - afterBytes,
    tone: "negative",
  };
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx === -1 || idx === filename.length - 1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

export function getBaseFilename(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx <= 0) return filename;
  return filename.slice(0, idx);
}

export function replaceExtension(filename: string, newExt: string, suffix = ""): string {
  const cleanExt = newExt.replace(/^\./, "").toLowerCase();
  const base = getBaseFilename(filename);
  return `${base}${suffix}.${cleanExt}`;
}

export function uid(prefix = "zf"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return tenths > 0
    ? `${mins}:${secs.toString().padStart(2, "0")}.${tenths}`
    : `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function triggerDownload(urlOrBlob: string | Blob, filename: string): void {
  if (typeof document === "undefined") return;
  let tempUrl: string | null = null;
  const href =
    typeof urlOrBlob === "string"
      ? urlOrBlob
      : ((tempUrl = URL.createObjectURL(urlOrBlob)), tempUrl);

  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  if (tempUrl) {
    setTimeout(() => URL.revokeObjectURL(tempUrl!), 60000);
  }
}
