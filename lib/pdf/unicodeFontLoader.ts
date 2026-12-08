/**
 * On-demand Unicode TrueType Font Loader & @pdf-lib/fontkit integrator (Remedy #8).
 * Loads compact SIL-OFL Noto Sans fonts from `/fonts/` (or `public/fonts/` in Node)
 * strictly when non-WinAnsi characters (Tamil, Hindi, Arabic, Greek, CJK symbols) appear.
 */

import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument, PDFFont } from "pdf-lib";

const fontBytesCache = new Map<string, Uint8Array | null>();

const COMMON_WINANSI_PUNCT = new Set([
  "\u2018",
  "\u2019",
  "\u2032",
  "\u201C",
  "\u201D",
  "\u2033",
  "\u2013",
  "\u2014",
  "\u2026",
  "\u2192",
  "\u2190",
  "\u00A0",
]);

/** Returns true if `text` contains glyphs outside StandardFonts WinAnsi range. */
export function containsNonWinAnsi(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code > 0xff && !COMMON_WINANSI_PUNCT.has(ch)) {
      return true;
    }
  }
  return false;
}

/** Maps non-Latin script ranges to the smallest bundled Noto Sans TrueType file. */
export function selectUnicodeFontFilename(text: string): string {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0b80 && code <= 0x0bff) return "NotoSansTamil-Regular.ttf";
    if (code >= 0x0900 && code <= 0x097f) return "NotoSansDevanagari-Regular.ttf";
    if (code >= 0x0600 && code <= 0x06ff) return "NotoSansArabic-Regular.ttf";
  }
  return "NotoSans-Regular.ttf";
}

export async function loadUnicodeFontBytes(
  filename: string
): Promise<Uint8Array | null> {
  if (fontBytesCache.has(filename)) {
    return fontBytesCache.get(filename) ?? null;
  }

  let loaded: Uint8Array | null = null;
  if (typeof window !== "undefined") {
    try {
      const res = await fetch(`/fonts/${filename}`, { cache: "force-cache" });
      if (res.ok) {
        loaded = new Uint8Array(await res.arrayBuffer());
      }
    } catch {
      loaded = null;
    }
  } else {
    try {
      const { readFile } = await import("node:fs/promises");
      const path = await import("node:path");
      const fullPath = path.join(process.cwd(), "public", "fonts", filename);
      loaded = new Uint8Array(await readFile(fullPath));
    } catch {
      loaded = null;
    }
  }

  fontBytesCache.set(filename, loaded);
  return loaded;
}

/**
 * Registers `@pdf-lib/fontkit` on `doc` and embeds the matching Unicode TTF font.
 */
export async function embedUnicodeFontInDoc(
  doc: PDFDocument,
  sampleText: string
): Promise<PDFFont | null> {
  const filename = selectUnicodeFontFilename(sampleText);
  const bytes = await loadUnicodeFontBytes(filename);
  if (!bytes) return null;

  try {
    if (
      typeof (globalThis as { regeneratorRuntime?: unknown }).regeneratorRuntime ===
      "undefined"
    ) {
      // @ts-expect-error regenerator-runtime ships plain JS needed by @pdf-lib/fontkit Indic GSUB shaper
      await import("regenerator-runtime/runtime.js");
    }
    doc.registerFontkit(fontkit);
    return await doc.embedFont(bytes, { subset: true });
  } catch {
    return null;
  }
}
