import { NextResponse } from "next/server";
import { validateServerUploadSize } from "./uploadBudget";

export function checkServerUploadBudget(
  request: Request,
  measuredBytes?: number
): NextResponse | null {
  const err = validateServerUploadSize(
    request.headers.get("content-length"),
    measuredBytes
  );
  if (!err) return null;
  return NextResponse.json({ error: err.error }, { status: err.status });
}
