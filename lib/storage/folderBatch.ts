/**
 * File System Access API helpers for Folder-to-Folder batch processing.
 * Gracefully degrades when showDirectoryPicker is unavailable (Safari/Firefox/mobile).
 */

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
    startIn?: "desktop" | "documents" | "downloads" | "pictures" | "videos" | "music";
  }) => Promise<FileSystemDirectoryHandle>;
}

/** True if the browser supports native local folder picking & direct disk writes. */
export function isFolderBatchSupported(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
}

function normalizeExtensions(allowedExtensions?: string[]): Set<string> | null {
  if (!allowedExtensions || allowedExtensions.length === 0) return null;
  return new Set(
    allowedExtensions.map((ext) => ext.toLowerCase().replace(/^\./, ""))
  );
}

function matchesExtension(filename: string, allowed: Set<string> | null): boolean {
  if (!allowed) return true;
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return false;
  return allowed.has(filename.slice(idx + 1).toLowerCase());
}

/**
 * Prompts user to choose an input folder and recursively collects matching files.
 */
export async function pickInputFolderFiles(options?: {
  allowedExtensions?: string[];
  recursive?: boolean;
  maxFiles?: number;
}): Promise<{
  directoryName: string;
  files: File[];
} | null> {
  if (!isFolderBatchSupported()) {
    throw new Error(
      "Direct folder access requires Chromium-based desktop browsers (Chrome, Edge, Brave, Arc)."
    );
  }
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker!;
  const dirHandle = await picker({ id: "zf-input-folder", mode: "read" });
  const allowed = normalizeExtensions(options?.allowedExtensions);
  const recursive = options?.recursive ?? false;
  const maxFiles = options?.maxFiles ?? 500;
  const collected: File[] = [];

  async function walk(handle: FileSystemDirectoryHandle, prefix: string) {
    // @ts-expect-error values() exists in modern DOM FileSystemDirectoryHandle
    for await (const entry of handle.values() as AsyncIterable<FileSystemHandle>) {
      if (collected.length >= maxFiles) break;
      if (entry.kind === "file") {
        const fileHandle = entry as FileSystemFileHandle;
        if (matchesExtension(entry.name, allowed)) {
          const f = await fileHandle.getFile();
          const finalFile =
            prefix.length > 0
              ? new File([f], `${prefix}${f.name}`, {
                  type: f.type,
                  lastModified: f.lastModified,
                })
              : f;
          collected.push(finalFile);
        }
      } else if (entry.kind === "directory" && recursive) {
        await walk(entry as FileSystemDirectoryHandle, `${prefix}${entry.name}_`);
      }
    }
  }

  await walk(dirHandle, "");
  return {
    directoryName: dirHandle.name,
    files: collected,
  };
}

/**
 * Prompts user to select a target output folder with write permission.
 */
export async function pickOutputFolder(): Promise<FileSystemDirectoryHandle> {
  if (!isFolderBatchSupported()) {
    throw new Error(
      "Direct folder output requires Chromium-based desktop browsers (Chrome, Edge, Brave, Arc)."
    );
  }
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker!;
  return picker({ id: "zf-output-folder", mode: "readwrite" });
}

/**
 * Universal folder picker working across Chromium, Safari, and Firefox (Remedy #4).
 * Uses File System Access API when available, falling back to `<input webkitdirectory>`.
 */
export async function pickInputFolderFilesUniversal(options?: {
  allowedExtensions?: string[];
  recursive?: boolean;
  maxFiles?: number;
}): Promise<{
  directoryName: string;
  files: File[];
} | null> {
  if (isFolderBatchSupported()) {
    return pickInputFolderFiles(options);
  }
  if (typeof document === "undefined") {
    return null;
  }

  const allowed = normalizeExtensions(options?.allowedExtensions);
  const recursive = options?.recursive ?? false;
  const maxFiles = options?.maxFiles ?? 500;

  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
    input.style.display = "none";

    const cleanup = () => {
      input.remove();
    };

    input.addEventListener("change", () => {
      const list = input.files ? Array.from(input.files) : [];
      cleanup();
      if (list.length === 0) {
        resolve(null);
        return;
      }

      const firstRel =
        (list[0] as File & { webkitRelativePath?: string }).webkitRelativePath || "";
      const rootName = firstRel.includes("/") ? firstRel.split("/")[0] : "Selected Folder";
      const collected: File[] = [];

      for (const file of list) {
        if (collected.length >= maxFiles) break;
        const rel =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
          file.name;
        const parts = rel.split("/").slice(1);
        if (!recursive && parts.length > 1) continue;
        if (!matchesExtension(file.name, allowed)) continue;

        const outName = parts.length > 1 ? parts.join("_") : file.name;
        collected.push(
          outName !== file.name
            ? new File([file], outName, {
                type: file.type,
                lastModified: file.lastModified,
              })
            : file
        );
      }

      resolve({ directoryName: rootName, files: collected });
    });

    input.addEventListener("cancel", () => {
      cleanup();
      resolve(null);
    });

    document.body.appendChild(input);
    input.click();
  });
}

/**
 * Writes a Blob/Uint8Array directly into a chosen FileSystemDirectoryHandle.
 */
export async function writeBlobToFolder(
  directory: FileSystemDirectoryHandle,
  filename: string,
  data: Blob | Uint8Array
): Promise<void> {
  const cleanName = filename.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
  const fileHandle = await directory.getFileHandle(cleanName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    if (data instanceof Uint8Array) {
      const copy = new Uint8Array(data.byteLength);
      copy.set(data);
      await writable.write(new Blob([copy]));
    } else {
      await writable.write(data);
    }
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // Ignore abort errors
    }
    throw err;
  }
}
