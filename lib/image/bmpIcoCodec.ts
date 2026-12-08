/**
 * Pure TypeScript Binary Codec for BMP (24/32-bit) and ICO (PNG-wrapped & DIB)
 * Enables 100% cross-conversion in Node & Browser without native BMP/ICO plugins.
 */

export interface RawRgbaImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/**
 * Encodes raw RGBA pixels (width * height * 4) into a standard 32-bit BGRA BMP
 * (or 24-bit BGR BMP when opaque) using top-to-bottom or bottom-up BITMAPINFOHEADER.
 */
export function encodeRgbaToBmp(
  rgba: Uint8Array,
  width: number,
  height: number,
  force24Bit = false
): Uint8Array {
  if (width <= 0 || height <= 0) {
    throw new Error("Invalid BMP dimensions");
  }

  let hasTransparency = false;
  if (!force24Bit) {
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] < 255) {
        hasTransparency = true;
        break;
      }
    }
  }

  const bpp = hasTransparency && !force24Bit ? 32 : 24;
  const bytesPerPixel = bpp / 8;
  const rowStride = Math.ceil((width * bytesPerPixel) / 4) * 4;
  const pixelDataSize = rowStride * height;
  const headerSize = 14;
  const dibSize = 40;
  const fileSize = headerSize + dibSize + pixelDataSize;

  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint32(10, headerSize + dibSize, true);

  // BITMAPINFOHEADER (40 bytes) - bottom-up positive height for maximum viewer compatibility
  view.setUint32(14, dibSize, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, bpp, true);
  view.setUint32(30, 0, true); // BI_RGB uncompressed
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true); // 72 DPI
  view.setInt32(42, 2835, true);
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  const pixelOffset = headerSize + dibSize;
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = pixelOffset + y * rowStride;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + x * bytesPerPixel;
      out[d] = rgba[s + 2]; // B
      out[d + 1] = rgba[s + 1]; // G
      out[d + 2] = rgba[s]; // R
      if (bytesPerPixel === 4) {
        out[d + 3] = rgba[s + 3]; // A
      }
    }
  }

  return out;
}

/**
 * Decodes uncompressed 24-bit or 32-bit BMP (or 8-bit paletted BMP) into raw RGBA pixels.
 */
export function decodeBmpToRgba(input: Uint8Array): RawRgbaImage {
  if (input.length < 54 || input[0] !== 0x42 || input[1] !== 0x4d) {
    throw new Error("Invalid BMP header signature");
  }
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const pixelOffset = view.getUint32(10, true);
  const dibSize = view.getUint32(14, true);
  const width = view.getInt32(18, true);
  const rawHeight = view.getInt32(22, true);
  const topDown = rawHeight < 0;
  const height = Math.abs(rawHeight);
  const bpp = view.getUint16(28, true);
  const compression = view.getUint32(30, true);

  if (width <= 0 || height <= 0) {
    throw new Error("BMP has invalid width or height");
  }
  // BI_RGB = 0, BI_BITFIELDS = 3
  if (compression !== 0 && compression !== 3) {
    throw new Error(`Unsupported compressed BMP type (${compression})`);
  }

  const rgba = new Uint8Array(width * height * 4);

  if (bpp === 24 || bpp === 32) {
    const bytesPerPixel = bpp / 8;
    const rowStride = Math.ceil((width * bytesPerPixel) / 4) * 4;
    for (let y = 0; y < height; y++) {
      const srcY = topDown ? y : height - 1 - y;
      const srcRow = pixelOffset + srcY * rowStride;
      const dstRow = y * width * 4;
      for (let x = 0; x < width; x++) {
        const s = srcRow + x * bytesPerPixel;
        const d = dstRow + x * 4;
        rgba[d] = input[s + 2] ?? 0; // R
        rgba[d + 1] = input[s + 1] ?? 0; // G
        rgba[d + 2] = input[s] ?? 0; // B
        rgba[d + 3] = bytesPerPixel === 4 ? (input[s + 3] ?? 255) : 255;
      }
    }
    // Some legacy 32-bit BMPs write all zeros to alpha channel; detect & restore 255
    if (bpp === 32) {
      let anyNonZeroAlpha = false;
      for (let i = 3; i < rgba.length; i += 4) {
        if (rgba[i] !== 0) {
          anyNonZeroAlpha = true;
          break;
        }
      }
      if (!anyNonZeroAlpha) {
        for (let i = 3; i < rgba.length; i += 4) {
          rgba[i] = 255;
        }
      }
    }
    return { data: rgba, width, height };
  }

  if (bpp === 8) {
    const paletteOffset = 14 + dibSize;
    const rowStride = Math.ceil(width / 4) * 4;
    for (let y = 0; y < height; y++) {
      const srcY = topDown ? y : height - 1 - y;
      const srcRow = pixelOffset + srcY * rowStride;
      const dstRow = y * width * 4;
      for (let x = 0; x < width; x++) {
        const idx = input[srcRow + x] ?? 0;
        const p = paletteOffset + idx * 4;
        const d = dstRow + x * 4;
        rgba[d] = input[p + 2] ?? 0;
        rgba[d + 1] = input[p + 1] ?? 0;
        rgba[d + 2] = input[p] ?? 0;
        rgba[d + 3] = 255;
      }
    }
    return { data: rgba, width, height };
  }

  throw new Error(`Unsupported BMP bit depth: ${bpp}-bit`);
}

/**
 * Wraps one or more PNG buffers into a standard Windows/Web .ICO container.
 */
export interface IcoFrameInput {
  pngData: Uint8Array;
  width: number;
  height: number;
}

export function encodePngFramesToIco(frames: IcoFrameInput[]): Uint8Array {
  if (frames.length === 0) {
    throw new Error("ICO requires at least one icon frame");
  }
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirTotal = headerSize + dirEntrySize * frames.length;
  const totalBytes =
    dirTotal + frames.reduce((acc, f) => acc + f.pngData.byteLength, 0);

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);
  const out = new Uint8Array(buffer);

  // ICONDIR
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type 1 = ICO
  view.setUint16(4, frames.length, true); // count

  let dataOffset = dirTotal;
  frames.forEach((frame, idx) => {
    const entryPos = headerSize + idx * dirEntrySize;
    out[entryPos] = frame.width >= 256 ? 0 : frame.width;
    out[entryPos + 1] = frame.height >= 256 ? 0 : frame.height;
    out[entryPos + 2] = 0; // color palette count
    out[entryPos + 3] = 0; // reserved
    view.setUint16(entryPos + 4, 1, true); // color planes
    view.setUint16(entryPos + 6, 32, true); // bits per pixel
    view.setUint32(entryPos + 8, frame.pngData.byteLength, true);
    view.setUint32(entryPos + 12, dataOffset, true);

    out.set(frame.pngData, dataOffset);
    dataOffset += frame.pngData.byteLength;
  });

  return out;
}

export type DecodedIcoPayload =
  | { kind: "png"; pngData: Uint8Array }
  | { kind: "rgba"; image: RawRgbaImage };

/**
 * Extracts the largest resolution icon frame from an .ICO file.
 * Supports both modern PNG-compressed ICO frames and classic 32/24-bit DIB ICO frames.
 */
export function decodeIcoLargestFrame(input: Uint8Array): DecodedIcoPayload {
  if (input.length < 22) {
    throw new Error("ICO file is too small");
  }
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const reserved = view.getUint16(0, true);
  const type = view.getUint16(2, true);
  const count = view.getUint16(4, true);

  if (reserved !== 0 || (type !== 1 && type !== 2) || count < 1) {
    throw new Error("Invalid ICO directory header");
  }

  let bestArea = -1;
  let bestOffset = 0;
  let bestSize = 0;

  for (let i = 0; i < count; i++) {
    const pos = 6 + i * 16;
    if (pos + 16 > input.length) break;
    const w = input[pos] === 0 ? 256 : input[pos];
    const h = input[pos + 1] === 0 ? 256 : input[pos + 1];
    const size = view.getUint32(pos + 8, true);
    const offset = view.getUint32(pos + 12, true);
    const area = w * h;
    if (area > bestArea && offset + size <= input.length) {
      bestArea = area;
      bestOffset = offset;
      bestSize = size;
    }
  }

  if (bestSize <= 0) {
    throw new Error("No valid icon frame found in ICO");
  }

  const slice = input.subarray(bestOffset, bestOffset + bestSize);

  // Check PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    slice.length > 8 &&
    slice[0] === 0x89 &&
    slice[1] === 0x50 &&
    slice[2] === 0x4e &&
    slice[3] === 0x47
  ) {
    return { kind: "png", pngData: slice };
  }

  // Otherwise parse DIB BITMAPINFOHEADER (height in ICO DIB is doubled for XOR + AND masks)
  const dibView = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
  const dibHeaderSize = dibView.getUint32(0, true);
  const width = dibView.getInt32(4, true);
  const combinedHeight = dibView.getInt32(8, true);
  const height = Math.abs(combinedHeight) / 2;
  const bpp = dibView.getUint16(14, true);

  if ((bpp !== 32 && bpp !== 24 && bpp !== 8) || width <= 0 || height <= 0) {
    throw new Error(`Unsupported DIB ICO bit depth: ${bpp}`);
  }

  if (bpp === 8) {
    const paletteOffset = dibHeaderSize;
    const paletteBytes = 256 * 4;
    const xorOffset = paletteOffset + paletteBytes;
    const xorRowStride = Math.ceil(width / 4) * 4;
    const andRowStride = Math.ceil(Math.ceil(width / 8) / 4) * 4;
    const andOffset = xorOffset + xorRowStride * height;
    const rgba = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      const srcY = height - 1 - y;
      const srcRow = xorOffset + srcY * xorRowStride;
      const andRow = andOffset + srcY * andRowStride;
      const dstRow = y * width * 4;
      for (let x = 0; x < width; x++) {
        const idx = slice[srcRow + x] ?? 0;
        const p = paletteOffset + idx * 4;
        const d = dstRow + x * 4;
        rgba[d] = slice[p + 2] ?? 0;
        rgba[d + 1] = slice[p + 1] ?? 0;
        rgba[d + 2] = slice[p] ?? 0;
        const maskByte = slice[andRow + (x >> 3)] ?? 0;
        const transparent = (maskByte & (0x80 >> (x & 7))) !== 0;
        rgba[d + 3] = transparent ? 0 : 255;
      }
    }
    return { kind: "rgba", image: { data: rgba, width, height } };
  }

  const bytesPerPixel = bpp / 8;
  const xorRowStride = Math.ceil((width * bytesPerPixel) / 4) * 4;
  const andRowStride = Math.ceil(Math.ceil(width / 8) / 4) * 4;
  const xorOffset = dibHeaderSize;
  const andOffset = xorOffset + xorRowStride * height;

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const srcRow = xorOffset + srcY * xorRowStride;
    const andRow = andOffset + srcY * andRowStride;
    const dstRow = y * width * 4;

    for (let x = 0; x < width; x++) {
      const s = srcRow + x * bytesPerPixel;
      const d = dstRow + x * 4;
      rgba[d] = slice[s + 2] ?? 0;
      rgba[d + 1] = slice[s + 1] ?? 0;
      rgba[d + 2] = slice[s] ?? 0;
      if (bytesPerPixel === 4) {
        rgba[d + 3] = slice[s + 3] ?? 255;
      } else {
        const maskByte = slice[andRow + (x >> 3)] ?? 0;
        const transparent = (maskByte & (0x80 >> (x & 7))) !== 0;
        rgba[d + 3] = transparent ? 0 : 255;
      }
    }
  }

  return { kind: "rgba", image: { data: rgba, width, height } };
}

export function isBmpBuffer(buf: Uint8Array): boolean {
  return buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d;
}

export function isIcoBuffer(buf: Uint8Array): boolean {
  return (
    buf.length >= 22 &&
    buf[0] === 0x00 &&
    buf[1] === 0x00 &&
    (buf[2] === 0x01 || buf[2] === 0x02) &&
    buf[3] === 0x00 &&
    (buf[4] > 0 || buf[5] > 0)
  );
}

export function isHeicBuffer(buf: Uint8Array, filename = ""): boolean {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".heic") || lower.endsWith(".heif")) return true;
  if (buf.length < 12) return false;
  const box = String.fromCharCode(buf[4], buf[5], buf[6], buf[7]);
  if (box !== "ftyp") return false;
  const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]).toLowerCase();
  return ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand);
}

export function isTiffBuffer(buf: Uint8Array): boolean {
  if (buf.length < 8) return false;
  const le = buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00;
  const be = buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a;
  return le || be;
}

/**
 * Encodes raw RGBA pixels into a Baseline Little-Endian uncompressed RGBA TIFF.
 * Enables 100% client-side TIFF export in browsers even when offline or over upload limits.
 */
export function encodeRgbaToTiff(
  rgba: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  if (width <= 0 || height <= 0) {
    throw new Error("Invalid TIFF dimensions");
  }
  const pixelByteLength = width * height * 4;
  if (rgba.byteLength < pixelByteLength) {
    throw new Error("RGBA buffer smaller than width * height * 4");
  }

  const ifdOffset = 8;
  const entryCount = 13;
  const ifdSize = 2 + entryCount * 12 + 4; // 162 bytes -> ends at 170
  const bitsPerSampleOffset = ifdOffset + ifdSize; // 170 (8 bytes)
  const xResOffset = bitsPerSampleOffset + 8; // 178 (8 bytes)
  const yResOffset = xResOffset + 8; // 186 (8 bytes)
  const pixelOffset = yResOffset + 10; // 196 (4-byte aligned)

  const out = new Uint8Array(pixelOffset + pixelByteLength);
  const view = new DataView(out.buffer);

  // TIFF Header (Little-Endian 'II', magic 42, IFD offset 8)
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, ifdOffset, true);

  // IFD Entry Count
  view.setUint16(ifdOffset, entryCount, true);

  let cursor = ifdOffset + 2;
  const writeTag = (tag: number, type: number, count: number, valueOrOffset: number) => {
    view.setUint16(cursor, tag, true);
    view.setUint16(cursor + 2, type, true);
    view.setUint32(cursor + 4, count, true);
    if (type === 3 && count === 1) {
      view.setUint16(cursor + 8, valueOrOffset, true);
      view.setUint16(cursor + 10, 0, true);
    } else {
      view.setUint32(cursor + 8, valueOrOffset, true);
    }
    cursor += 12;
  };

  // Strictly ascending TIFF 6.0 IFD tag order
  writeTag(256, 4, 1, width); // ImageWidth
  writeTag(257, 4, 1, height); // ImageLength
  writeTag(258, 3, 4, bitsPerSampleOffset); // BitsPerSample
  writeTag(259, 3, 1, 1); // Compression = Uncompressed
  writeTag(262, 3, 1, 2); // PhotometricInterpretation = RGB
  writeTag(273, 4, 1, pixelOffset); // StripOffsets
  writeTag(277, 3, 1, 4); // SamplesPerPixel = 4 (RGBA)
  writeTag(278, 4, 1, height); // RowsPerStrip
  writeTag(279, 4, 1, pixelByteLength); // StripByteCounts
  writeTag(282, 5, 1, xResOffset); // XResolution
  writeTag(283, 5, 1, yResOffset); // YResolution
  writeTag(296, 3, 1, 2); // ResolutionUnit = Inch
  writeTag(338, 3, 1, 2); // ExtraSamples = Unassociated Alpha

  // Next IFD Offset = 0
  view.setUint32(cursor, 0, true);

  // BitsPerSample [8, 8, 8, 8]
  view.setUint16(bitsPerSampleOffset, 8, true);
  view.setUint16(bitsPerSampleOffset + 2, 8, true);
  view.setUint16(bitsPerSampleOffset + 4, 8, true);
  view.setUint16(bitsPerSampleOffset + 6, 8, true);

  // XResolution & YResolution (72/1)
  view.setUint32(xResOffset, 72, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, 72, true);
  view.setUint32(yResOffset + 4, 1, true);

  out.set(rgba.subarray(0, pixelByteLength), pixelOffset);
  return out;
}

function decodePackBits(src: Uint8Array, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  let inPos = 0;
  let outPos = 0;

  while (inPos < src.length && outPos < expectedBytes) {
    const header = (src[inPos++] << 24) >> 24; // signed int8
    if (header >= 0) {
      const count = header + 1;
      for (let i = 0; i < count && inPos < src.length && outPos < expectedBytes; i++) {
        out[outPos++] = src[inPos++];
      }
    } else if (header !== -128) {
      const repeat = -header + 1;
      const val = src[inPos++] ?? 0;
      for (let i = 0; i < repeat && outPos < expectedBytes; i++) {
        out[outPos++] = val;
      }
    }
  }
  return out;
}

async function decodeDeflateStrip(src: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "function") {
    throw new Error("Deflate TIFF strip decompression is unavailable in this runtime");
  }
  const format = src.length >= 2 && src[0] === 0x78 ? "deflate" : "deflate-raw";
  const ds = new DecompressionStream(format);
  const copy = new Uint8Array(src.byteLength);
  copy.set(src);
  const stream = new Blob([copy]).stream().pipeThrough(ds);
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Pure-TS Baseline TIFF decoder (Little/Big Endian; Uncompressed, PackBits & Deflate;
 * Grayscale, Palette, RGB, and RGBA) for >4.5MB browser decoding without server calls (#3).
 */
export async function decodeTiffToRgba(
  buf: Uint8Array
): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  if (buf.length < 8) throw new Error("Invalid TIFF header");
  const isLE = buf[0] === 0x49 && buf[1] === 0x49;
  const isBE = buf[0] === 0x4d && buf[1] === 0x4d;
  if (!isLE && !isBE) throw new Error("Not a valid TIFF file");

  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.getUint16(2, isLE) !== 42) throw new Error("Unsupported BigTIFF or corrupt magic");
  const ifdOffset = view.getUint32(4, isLE);
  if (ifdOffset + 2 > buf.length) throw new Error("TIFF IFD out of bounds");

  const typeByteSizes: Record<number, number> = {
    1: 1,
    2: 1,
    3: 2,
    4: 4,
    5: 8,
    6: 1,
    7: 1,
    8: 2,
    9: 4,
    10: 8,
  };

  const readTagNumbers = (entryOffset: number): number[] => {
    const type = view.getUint16(entryOffset + 2, isLE);
    const count = view.getUint32(entryOffset + 4, isLE);
    const elemSize = typeByteSizes[type] ?? 1;
    const totalBytes = count * elemSize;
    const dataOffset =
      totalBytes <= 4 ? entryOffset + 8 : view.getUint32(entryOffset + 8, isLE);
    const vals: number[] = [];
    for (let i = 0; i < count; i++) {
      const p = dataOffset + i * elemSize;
      if (p + elemSize > buf.length) break;
      if (type === 3) vals.push(view.getUint16(p, isLE));
      else if (type === 4) vals.push(view.getUint32(p, isLE));
      else vals.push(buf[p]);
    }
    return vals;
  };

  const entryCount = view.getUint16(ifdOffset, isLE);
  const tags = new Map<number, number[]>();
  for (let i = 0; i < entryCount; i++) {
    const eOff = ifdOffset + 2 + i * 12;
    if (eOff + 12 > buf.length) break;
    const tag = view.getUint16(eOff, isLE);
    tags.set(tag, readTagNumbers(eOff));
  }

  const width = tags.get(256)?.[0] ?? 0;
  const height = tags.get(257)?.[0] ?? 0;
  if (width <= 0 || height <= 0) throw new Error("TIFF missing dimensions");

  const bitsPerSample = tags.get(258) ?? [8];
  const sampleBits = bitsPerSample[0] ?? 8;
  const compression = tags.get(259)?.[0] ?? 1;
  const photometric = tags.get(262)?.[0] ?? 2;
  const stripOffsets = tags.get(273) ?? [];
  const samplesPerPixel = tags.get(277)?.[0] ?? (photometric === 2 ? 3 : 1);
  const rowsPerStrip = tags.get(278)?.[0] ?? height;
  const stripByteCounts = tags.get(279) ?? [];
  const planarConfig = tags.get(284)?.[0] ?? 1;
  const predictor = tags.get(317)?.[0] ?? 1;
  const colorMap = tags.get(320) ?? [];

  if (photometric === 5) {
    throw new Error("CMYK TIFF images are not supported in pure-TS browser decoder");
  }
  if (sampleBits !== 8 && sampleBits !== 16) {
    throw new Error(
      `Unsupported ${sampleBits}-bit TIFF sample depth in browser decoder (only 8-bit and 16-bit are supported)`
    );
  }
  if (planarConfig !== 1) {
    throw new Error("Planar TIFF images are not supported in pure-TS decoder");
  }
  if (stripOffsets.length === 0) {
    throw new Error("TIFF contains no strip image data");
  }

  const bytesPerSample = sampleBits === 16 ? 2 : 1;
  const rgba = new Uint8Array(width * height * 4);
  let currentRow = 0;

  for (let s = 0; s < stripOffsets.length && currentRow < height; s++) {
    const rowsInThisStrip = Math.min(rowsPerStrip, height - currentRow);
    const expectedBytes = rowsInThisStrip * width * samplesPerPixel * bytesPerSample;
    const start = stripOffsets[s];
    const len =
      stripByteCounts[s] ??
      (compression === 1 ? expectedBytes : Math.max(0, buf.length - start));
    const rawStrip = buf.subarray(start, Math.min(buf.length, start + len));

    let stripPixels: Uint8Array;
    if (compression === 1) {
      stripPixels = rawStrip;
    } else if (compression === 32773) {
      stripPixels = decodePackBits(rawStrip, expectedBytes);
    } else if (compression === 8 || compression === 32946) {
      stripPixels = await decodeDeflateStrip(rawStrip);
    } else {
      throw new Error(`Unsupported TIFF compression code ${compression} in browser decoder`);
    }

    if (predictor === 2 && stripPixels.length >= expectedBytes) {
      const decodedPred = new Uint8Array(stripPixels);
      if (bytesPerSample === 1) {
        for (let r = 0; r < rowsInThisStrip; r++) {
          const rowOff = r * width * samplesPerPixel;
          for (let x = samplesPerPixel; x < width * samplesPerPixel; x++) {
            decodedPred[rowOff + x] =
              (decodedPred[rowOff + x] + decodedPred[rowOff + x - samplesPerPixel]) & 0xff;
          }
        }
      } else {
        const predView = new DataView(
          decodedPred.buffer,
          decodedPred.byteOffset,
          decodedPred.byteLength
        );
        for (let r = 0; r < rowsInThisStrip; r++) {
          const rowByteOff = r * width * samplesPerPixel * 2;
          for (let x = samplesPerPixel; x < width * samplesPerPixel; x++) {
            const curOff = rowByteOff + x * 2;
            const prevOff = rowByteOff + (x - samplesPerPixel) * 2;
            const sum =
              (predView.getUint16(curOff, isLE) +
                predView.getUint16(prevOff, isLE)) &
              0xffff;
            predView.setUint16(curOff, sum, isLE);
          }
        }
      }
      stripPixels = decodedPred;
    }

    const readChannel8 = (pixelSampleIdx: number, channel: number, fallback: number): number => {
      const byteOff = (pixelSampleIdx + channel) * bytesPerSample;
      if (byteOff + bytesPerSample > stripPixels.length) return fallback;
      if (bytesPerSample === 1) return stripPixels[byteOff];
      return isLE ? stripPixels[byteOff + 1] : stripPixels[byteOff];
    };

    for (let r = 0; r < rowsInThisStrip; r++) {
      const y = currentRow + r;
      for (let x = 0; x < width; x++) {
        const srcIdx = (r * width + x) * samplesPerPixel;
        const dstIdx = (y * width + x) * 4;
        if (photometric === 3 && colorMap.length >= 768) {
          const idx = readChannel8(srcIdx, 0, 0);
          const entries = colorMap.length / 3;
          rgba[dstIdx] = (colorMap[idx] ?? 0) >> 8;
          rgba[dstIdx + 1] = (colorMap[entries + idx] ?? 0) >> 8;
          rgba[dstIdx + 2] = (colorMap[entries * 2 + idx] ?? 0) >> 8;
          rgba[dstIdx + 3] = 255;
        } else if (samplesPerPixel === 1) {
          const val = readChannel8(srcIdx, 0, 0);
          const v = photometric === 0 ? 255 - val : val;
          rgba[dstIdx] = v;
          rgba[dstIdx + 1] = v;
          rgba[dstIdx + 2] = v;
          rgba[dstIdx + 3] = 255;
        } else {
          rgba[dstIdx] = readChannel8(srcIdx, 0, 0);
          rgba[dstIdx + 1] = readChannel8(srcIdx, 1, 0);
          rgba[dstIdx + 2] = readChannel8(srcIdx, 2, 0);
          rgba[dstIdx + 3] =
            samplesPerPixel >= 4 ? readChannel8(srcIdx, 3, 255) : 255;
        }
      }
    }
    currentRow += rowsInThisStrip;
  }

  return { width, height, rgba };
}
