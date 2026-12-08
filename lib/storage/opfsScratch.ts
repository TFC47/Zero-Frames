/**
 * Origin Private File System (OPFS) scratch storage helpers for handling
 * multi-GB local media files without holding entire duplicated buffers in RAM.
 */

export interface OpfsStagedFile {
  id: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  cleanup: () => Promise<void>;
  readFile: () => Promise<File>;
}

const SCRATCH_DIR_NAME = "zero-frames-opfs-scratch";

/** Returns true if the Origin Private File System API is available in this browser. */
export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "storage" in navigator &&
    typeof navigator.storage?.getDirectory === "function"
  );
}

/** Queries storage quota and usage via StorageManager API if supported. */
export async function getStorageEstimate(): Promise<{
  usageBytes: number;
  quotaBytes: number;
  availableBytes: number;
} | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.estimate !== "function"
  ) {
    return null;
  }
  try {
    const est = await navigator.storage.estimate();
    const usageBytes = est.usage ?? 0;
    const quotaBytes = est.quota ?? 0;
    return {
      usageBytes,
      quotaBytes,
      availableBytes: Math.max(0, quotaBytes - usageBytes),
    };
  } catch {
    return null;
  }
}

async function getScratchDirectory(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(SCRATCH_DIR_NAME, { create: true });
}

/**
 * Streams a browser `File` into OPFS chunk-by-chunk (4 MiB slices) so multi-GB
 * media can be backed by local origin storage and read back lazily.
 */
export async function stageFileInOpfs(
  file: File,
  onProgress?: (percent: number) => void
): Promise<OpfsStagedFile> {
  const entryId = `zf_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

  if (!isOpfsSupported()) {
    onProgress?.(100);
    return {
      id: entryId,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      cleanup: async () => {},
      readFile: async () => file,
    };
  }

  const dir = await getScratchDirectory();
  const safeName = `${entryId}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const handle = await dir.getFileHandle(safeName, { create: true });
  const writable = await handle.createWritable();

  const CHUNK_BYTES = 4 * 1024 * 1024;
  const total = Math.max(1, file.size);
  let offset = 0;

  try {
    while (offset < file.size) {
      const end = Math.min(file.size, offset + CHUNK_BYTES);
      const slice = file.slice(offset, end);
      await writable.write(slice);
      offset = end;
      onProgress?.(Math.min(100, Math.round((offset / total) * 100)));
    }
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // Ignore abort errors
    }
    try {
      await dir.removeEntry(safeName);
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }

  onProgress?.(100);

  return {
    id: entryId,
    name: file.name,
    size: file.size,
    type: file.type,
    lastModified: file.lastModified,
    readFile: async () => {
      const stored = await handle.getFile();
      if (stored.type === file.type && stored.name === file.name) {
        return stored;
      }
      return new File([stored], file.name, {
        type: file.type || stored.type,
        lastModified: file.lastModified,
      });
    },
    cleanup: async () => {
      try {
        await dir.removeEntry(safeName);
      } catch {
        // Already removed or unavailable
      }
    },
  };
}

/**
 * Splits a large Blob/File into sequential chunks using slice without copying everything at once.
 */
export async function* streamFileChunks(
  file: Blob,
  chunkSizeBytes = 8 * 1024 * 1024
): AsyncGenerator<{ chunk: Uint8Array; offset: number; total: number }> {
  let offset = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + chunkSizeBytes);
    const buf = await file.slice(offset, end).arrayBuffer();
    yield { chunk: new Uint8Array(buf), offset, total: file.size };
    offset = end;
  }
}

/** Removes any leftover scratch files from previous sessions. */
export async function clearAllOpfsScratch(): Promise<number> {
  if (!isOpfsSupported()) return 0;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(SCRATCH_DIR_NAME, { recursive: true });
    return 1;
  } catch {
    return 0;
  }
}
