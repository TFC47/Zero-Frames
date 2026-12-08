/**
 * Stateless URL-Safe Shareable Recipe Codec (Feature #7).
 * Serializes custom Chained Pipeline Recipes into URL query tokens (`?tool=pipelines&recipe=...`)
 * so agencies, clients, and vendors share repeatable presets with zero database.
 */

import type { PipelineRecipe, PipelineStep } from "./pipelineEngine";

const VALID_STEP_TYPES = new Set<PipelineStep["type"]>([
  "image-resize",
  "image-convert",
  "image-target-budget",
  "image-upscale",
  "bg-remove",
  "svg-optimize",
  "pdf-to-images",
  "images-to-pdf",
]);

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(token: string): Uint8Array {
  const padded = token.replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const full = mod === 0 ? padded : padded + "=".repeat(4 - mod);
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a PipelineRecipe into a compact URL-safe token.
 */
export function encodeRecipeShareToken(recipe: PipelineRecipe): string {
  const payload = {
    v: 1,
    name: recipe.name.slice(0, 80),
    description: recipe.description.slice(0, 200),
    steps: recipe.steps,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return toBase64Url(bytes);
}

/**
 * Decodes and validates a shared recipe token, returning `null` if malformed.
 */
export function decodeRecipeShareToken(token: string): PipelineRecipe | null {
  try {
    if (!token || token.length > 8192) return null;
    const json = new TextDecoder().decode(fromBase64Url(token.trim()));
    const parsed = JSON.parse(json) as {
      v?: number;
      name?: unknown;
      description?: unknown;
      steps?: unknown;
    };
    if (
      parsed.v !== 1 ||
      typeof parsed.name !== "string" ||
      !Array.isArray(parsed.steps) ||
      parsed.steps.length === 0 ||
      parsed.steps.length > 16
    ) {
      return null;
    }

    const validSteps: PipelineStep[] = [];
    for (let i = 0; i < parsed.steps.length; i++) {
      const s = parsed.steps[i] as Partial<PipelineStep>;
      if (!s || typeof s.type !== "string" || !VALID_STEP_TYPES.has(s.type)) {
        return null;
      }
      validSteps.push({
        ...(s as PipelineStep),
        id: typeof s.id === "string" && s.id ? s.id : `shared_s_${i}`,
      });
    }

    return {
      id: `shared_${Date.now().toString(36)}`,
      name: parsed.name.trim() || "Shared Team Recipe",
      description:
        typeof parsed.description === "string"
          ? parsed.description
          : "Imported via Share Link",
      steps: validSteps,
    };
  } catch {
    return null;
  }
}
