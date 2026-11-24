import JSZip from "jszip";
import { getBaseFilename, getFileExtension } from "@/lib/utils/formatters";

export interface ZipEntryInput {
  filename: string;
  data: Blob | Uint8Array | ArrayBuffer;
}

export async function createBatchZip(entries: ZipEntryInput[]): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const entry of entries) {
    let finalName = entry.filename || "output.bin";
    const lower = finalName.toLowerCase();
    const count = usedNames.get(lower) ?? 0;
    if (count > 0) {
      const base = getBaseFilename(finalName);
      const ext = getFileExtension(finalName);
      finalName = ext ? `${base} (${count}).${ext}` : `${base} (${count})`;
    }
    usedNames.set(lower, count + 1);
    zip.file(finalName, entry.data);
  }

  return zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}
