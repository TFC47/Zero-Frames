"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Deterministic ObjectURL tracker to guarantee zero Blob memory leaks
 * across batch queues, previews, and re-runs.
 */
export class ObjectUrlRegistry {
  private urls = new Set<string>();

  create(blob: Blob | MediaSource): string {
    const url = URL.createObjectURL(blob);
    this.urls.add(url);
    return url;
  }

  track(url: string): string {
    if (url.startsWith("blob:")) {
      this.urls.add(url);
    }
    return url;
  }

  revoke(url?: string | null): void {
    if (!url) return;
    if (this.urls.has(url)) {
      this.urls.delete(url);
    }
    if (url.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore already-revoked URLs
      }
    }
  }

  revokeAll(): void {
    for (const url of this.urls) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore errors
      }
    }
    this.urls.clear();
  }

  get size(): number {
    return this.urls.size;
  }
}

export function useObjectUrls() {
  const registryRef = useRef<ObjectUrlRegistry | null>(null);

  const getRegistry = useCallback(() => {
    if (!registryRef.current) {
      registryRef.current = new ObjectUrlRegistry();
    }
    return registryRef.current;
  }, []);

  const createUrl = useCallback(
    (blob: Blob | MediaSource) => getRegistry().create(blob),
    [getRegistry]
  );

  const trackUrl = useCallback(
    (url: string) => getRegistry().track(url),
    [getRegistry]
  );

  const revokeUrl = useCallback((url?: string | null) => {
    registryRef.current?.revoke(url);
  }, []);

  const revokeAll = useCallback(() => {
    registryRef.current?.revokeAll();
  }, []);

  useEffect(() => {
    const onSweep = () => {
      registryRef.current?.revokeAll();
    };
    window.addEventListener("zf:free-idle-memory", onSweep);
    return () => {
      window.removeEventListener("zf:free-idle-memory", onSweep);
      registryRef.current?.revokeAll();
    };
  }, []);

  return { createUrl, trackUrl, revokeUrl, revokeAll };
}

export function dispatchIdleMemorySweep(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("zf:free-idle-memory"));
  }
}
