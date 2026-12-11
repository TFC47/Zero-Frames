/**
 * Validates raw PDF byte headers and normalizes pdf.js load failures (empty files,
 * non-PDF files renamed to .pdf, and password-protected / encrypted PDFs) into
 * clean user-facing Errors.
 */

export function validatePdfBytes(pdfBytes: Uint8Array, label?: string): void {
  const name = label ? `"${label}"` : "PDF file";
  if (!pdfBytes || pdfBytes.byteLength === 0) {
    throw new Error(`${name} is empty (0 bytes).`);
  }

  const headLen = Math.min(pdfBytes.byteLength, 1024);
  let headerAscii = "";
  for (let i = 0; i < headLen; i++) {
    headerAscii += String.fromCharCode(pdfBytes[i]);
  }
  if (!headerAscii.includes("%PDF-")) {
    throw new Error(
      `${name} is not a valid PDF document (missing %PDF- signature).`
    );
  }
}

export function formatPdfLoadError(err: unknown, label?: string): Error {
  const name = label ? `"${label}"` : "PDF file";
  const errName =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: unknown }).name || "")
      : "";
  const rawMsg = err instanceof Error ? err.message : String(err || "");

  if (
    errName === "PasswordException" ||
    /password|encrypted|no password given|incorrect password/i.test(rawMsg)
  ) {
    return new Error(
      `${name} is password-protected or encrypted. Decrypt or unlock the PDF before opening it here.`
    );
  }

  if (
    errName === "InvalidPDFException" ||
    /invalid pdf|missing pdf|formaterror|xref|startxref/i.test(rawMsg)
  ) {
    return new Error(
      `${name} appears corrupted or is not a valid PDF file.`
    );
  }

  return err instanceof Error ? err : new Error(rawMsg || `Could not open ${name}.`);
}
