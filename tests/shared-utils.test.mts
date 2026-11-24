import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {
  formatBytes,
  computeSizeDelta,
  getFileExtension,
  replaceExtension,
  formatDuration,
} from "@/lib/utils/formatters";
import { ObjectUrlRegistry } from "@/lib/memory/objectUrlManager";
import { createBatchZip } from "@/lib/zip/batchZip";

test("formatBytes formats byte sizes accurately", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1024), "1.00 KB");
  assert.equal(formatBytes(1048576 * 2.5), "2.50 MB");
});

test("computeSizeDelta reports savings and increases properly", () => {
  const smaller = computeSizeDelta(1000, 400);
  assert.equal(smaller.tone, "positive");
  assert.equal(smaller.label, "-60.0%");
  assert.equal(smaller.savedBytes, 600);

  const larger = computeSizeDelta(1000, 1250);
  assert.equal(larger.tone, "negative");
  assert.equal(larger.label, "+25.0%");

  const neutral = computeSizeDelta(1000, 1001);
  assert.equal(neutral.tone, "neutral");
});

test("filename helpers extract and replace extensions cleanly", () => {
  assert.equal(getFileExtension("clip.final.MP4"), "mp4");
  assert.equal(replaceExtension("vacation.HEIC", "webp"), "vacation.webp");
  assert.equal(replaceExtension("track.mp4", ".mp3", "_audio"), "track_audio.mp3");
  assert.equal(formatDuration(65.4), "1:05.4");
});

test("ObjectUrlRegistry tracks and revokes all created Blob URLs", () => {
  const reg = new ObjectUrlRegistry();
  const b1 = new Blob(["hello"], { type: "text/plain" });
  const b2 = new Blob(["world"], { type: "text/plain" });
  const u1 = reg.create(b1);
  reg.create(b2);
  assert.equal(reg.size, 2);
  assert.ok(u1.startsWith("blob:"));
  reg.revoke(u1);
  assert.equal(reg.size, 1);
  reg.revokeAll();
  assert.equal(reg.size, 0);
});

test("createBatchZip bundles multiple files and deduplicates names", async () => {
  const zipBlob = await createBatchZip([
    { filename: "photo.webp", data: new Uint8Array([1, 2, 3]) },
    { filename: "photo.webp", data: new Uint8Array([4, 5, 6]) },
    { filename: "banner.png", data: new Uint8Array([7, 8, 9]) },
  ]);
  assert.ok(zipBlob.size > 0);
  const loaded = await JSZip.loadAsync(await zipBlob.arrayBuffer());
  const names = Object.keys(loaded.files).sort();
  assert.deepEqual(names, ["banner.png", "photo (1).webp", "photo.webp"]);
});
