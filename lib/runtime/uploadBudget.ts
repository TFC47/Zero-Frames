/** Vercel Serverless Functions reject request bodies above 4.5 MB (413). */
export const VERCEL_SERVERLESS_LIMIT_BYTES = 4.5 * 1024 * 1024;
/** Leave headroom below 4.5 MB for multipart/form-data boundaries & fields. */
export const VERCEL_SAFE_UPLOAD_BYTES = 4 * 1024 * 1024;

const FORCE_LOCAL_STORAGE_KEY = "zf:force-local-only";
export const FORCE_LOCAL_EVENT = "zf:local-only-change";

export function getForceLocalOnlySession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(FORCE_LOCAL_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function subscribeForceLocalOnly(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(FORCE_LOCAL_EVENT, callback);
  return () => window.removeEventListener(FORCE_LOCAL_EVENT, callback);
}

export const getForceLocalOnlyServerSnapshot = (): boolean => false;

export function setForceLocalOnlySession(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.sessionStorage.setItem(FORCE_LOCAL_STORAGE_KEY, "1");
    } else {
      window.sessionStorage.removeItem(FORCE_LOCAL_STORAGE_KEY);
    }
    window.dispatchEvent(
      new CustomEvent(FORCE_LOCAL_EVENT, { detail: { enabled } })
    );
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function formatVercelLimitError(bytes: number): string {
  const mb = (bytes / (1024 * 1024)).toFixed(2);
  return `Payload (${mb} MB) exceeds Vercel's 4.5 MB serverless body limit. Enable 100% Local Browser / WASM mode or reduce file size below 4.0 MB.`;
}

export function canUseServerUpload(
  payloadBytes: number,
  forceLocalOnly?: boolean
): boolean {
  if (forceLocalOnly) return false;
  return payloadBytes > 0 && payloadBytes <= VERCEL_SAFE_UPLOAD_BYTES;
}

export function validateServerUploadSize(
  contentLengthHeader: string | null | undefined,
  measuredBytes?: number
): { status: 400 | 413; error: string } | null {
  const contentLength = Number(contentLengthHeader || 0);
  if (
    Number.isFinite(contentLength) &&
    contentLength > VERCEL_SERVERLESS_LIMIT_BYTES
  ) {
    return {
      status: 413,
      error: formatVercelLimitError(contentLength),
    };
  }
  if (measuredBytes !== undefined) {
    if (measuredBytes <= 0) {
      return {
        status: 400,
        error: "Uploaded file is empty (0 bytes).",
      };
    }
    if (measuredBytes > VERCEL_SAFE_UPLOAD_BYTES) {
      return {
        status: 413,
        error: formatVercelLimitError(measuredBytes),
      };
    }
  }
  return null;
}
