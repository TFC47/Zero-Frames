/**
 * Helpers for dual-mode deployment: full-stack Node.js server routes vs
 * 100% static CDN export (NEXT_PUBLIC_STATIC_ONLY=1).
 */

export function isStaticOnlyMode(): boolean {
  return process.env.NEXT_PUBLIC_STATIC_ONLY === "1";
}
