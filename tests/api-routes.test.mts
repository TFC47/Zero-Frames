import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { POST as postImageConvert } from "@/app/api/image/convert/route";
import {
  GET as getMediaCapabilities,
  POST as postMediaConvert,
} from "@/app/api/media/convert/route";
import { POST as postGifFrames } from "@/app/api/gif/frames/route";
import {
  canUseServerUpload,
  VERCEL_SAFE_UPLOAD_BYTES,
  VERCEL_SERVERLESS_LIMIT_BYTES,
} from "@/lib/runtime/uploadBudget";

test("Next.js Route Handlers (/api/image/convert, /api/media/convert, /api/gif/frames) process FormData end-to-end", async () => {
  // 1. Capabilities endpoint
  const capRes = await getMediaCapabilities();
  assert.equal(capRes.status, 200);
  const capJson = await capRes.json();
  assert.equal(typeof capJson.nativeAvailable, "boolean");

  // 2. POST /api/image/convert
  const samplePng = await sharp({
    create: { width: 200, height: 100, channels: 4, background: "#10b981" },
  })
    .png()
    .toBuffer();

  const imgForm = new FormData();
  imgForm.append(
    "file",
    new File([new Uint8Array(samplePng)], "hero.png", { type: "image/png" })
  );
  imgForm.append("targetFormat", "webp");
  imgForm.append("quality", "80");
  imgForm.append("resizeMode", "percent");
  imgForm.append("scalePercent", "50");

  const imgRes = await postImageConvert(
    new Request("http://localhost:3000/api/image/convert", {
      method: "POST",
      body: imgForm,
    })
  );
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get("Content-Type"), "image/webp");
  assert.equal(imgRes.headers.get("X-Image-Width"), "100");
  assert.equal(imgRes.headers.get("X-Image-Height"), "50");
  const webpBuf = await imgRes.arrayBuffer();
  assert.ok(webpBuf.byteLength > 20);

  // Validation error when file is missing
  const badRes = await postImageConvert(
    new Request("http://localhost:3000/api/image/convert", {
      method: "POST",
      body: new FormData(),
    })
  );
  assert.equal(badRes.status, 400);

  // 3. POST /api/gif/frames
  const frameB = await sharp({
    create: { width: 200, height: 100, channels: 4, background: "#3b82f6" },
  })
    .png()
    .toBuffer();

  const gifForm = new FormData();
  gifForm.append(
    "frames",
    new File([new Uint8Array(samplePng)], "f1.png", { type: "image/png" })
  );
  gifForm.append(
    "frames",
    new File([new Uint8Array(frameB)], "f2.png", { type: "image/png" })
  );
  gifForm.append("delays", JSON.stringify([100, 150]));
  gifForm.append("width", "120");

  const gifRes = await postGifFrames(
    new Request("http://localhost:3000/api/gif/frames", {
      method: "POST",
      body: gifForm,
    })
  );
  assert.equal(gifRes.status, 200);
  assert.equal(gifRes.headers.get("Content-Type"), "image/gif");
  const gifBytes = new Uint8Array(await gifRes.arrayBuffer());
  assert.equal(String.fromCharCode(...gifBytes.subarray(0, 6)), "GIF89a");

  // 4. POST /api/media/convert (GIF -> MP4 via media route)
  const mediaForm = new FormData();
  mediaForm.append("kind", "gif");
  mediaForm.append("mode", "gif-to-mp4");
  mediaForm.append(
    "file",
    new File([gifBytes], "anim.gif", { type: "image/gif" })
  );
  mediaForm.append("fps", "12");

  const mp4Res = await postMediaConvert(
    new Request("http://localhost:3000/api/media/convert", {
      method: "POST",
      body: mediaForm,
    })
  );
  assert.equal(mp4Res.status, 200);
  assert.equal(mp4Res.headers.get("Content-Type"), "video/mp4");
  assert.ok((await mp4Res.arrayBuffer()).byteLength > 200);

  // 5. POST /api/media/convert with malformed crop JSON returns 400 cleanly
  const badCropForm = new FormData();
  badCropForm.append("file", new File([gifBytes], "anim.gif", { type: "image/gif" }));
  badCropForm.append("targetFormat", "mp4");
  badCropForm.append("crop", "{bad-json");
  const badCropRes = await postMediaConvert(
    new Request("http://localhost:3000/api/media/convert", {
      method: "POST",
      body: badCropForm,
    })
  );
  assert.equal(badCropRes.status, 400);
});

test("All 3 API routes reject 0-byte (400) & >4.5MB Vercel payloads (413), and Force Local disables uploads", async () => {
  assert.equal(canUseServerUpload(1024, true), false);
  assert.equal(canUseServerUpload(VERCEL_SAFE_UPLOAD_BYTES, true), false);
  assert.equal(canUseServerUpload(0, false), false);
  assert.equal(canUseServerUpload(VERCEL_SAFE_UPLOAD_BYTES, false), true);
  assert.equal(canUseServerUpload(VERCEL_SAFE_UPLOAD_BYTES + 1, false), false);

  // 1. 0-byte upload rejection across all 3 API routes
  const zeroImgFd = new FormData();
  zeroImgFd.append("file", new File([], "empty.png", { type: "image/png" }));
  zeroImgFd.append("targetFormat", "webp");
  const zeroImgRes = await postImageConvert(
    new Request("http://localhost:3000/api/image/convert", {
      method: "POST",
      body: zeroImgFd,
    })
  );
  assert.equal(zeroImgRes.status, 400);

  const zeroMediaFd = new FormData();
  zeroMediaFd.append("file", new File([], "empty.mp4", { type: "video/mp4" }));
  zeroMediaFd.append("targetFormat", "mp3");
  const zeroMediaRes = await postMediaConvert(
    new Request("http://localhost:3000/api/media/convert", {
      method: "POST",
      body: zeroMediaFd,
    })
  );
  assert.equal(zeroMediaRes.status, 400);

  const zeroGifFd = new FormData();
  zeroGifFd.append("frames", new File([], "empty.png", { type: "image/png" }));
  const zeroGifRes = await postGifFrames(
    new Request("http://localhost:3000/api/gif/frames", {
      method: "POST",
      body: zeroGifFd,
    })
  );
  assert.equal(zeroGifRes.status, 400);

  // 2. Over Vercel 4.5 MB precheck & measured payload rejection (HTTP 413) across all 3 API routes
  const overHeaderValue = String(Math.ceil(VERCEL_SERVERLESS_LIMIT_BYTES + 1024));
  for (const [label, handler] of [
    ["image", postImageConvert],
    ["media", postMediaConvert],
    ["gif", postGifFrames],
  ] as const) {
    const preRes = await handler(
      new Request(`http://localhost:3000/api/${label}`, {
        method: "POST",
        headers: { "Content-Length": overHeaderValue },
        body: new FormData(),
      })
    );
    assert.equal(preRes.status, 413, `Expected 413 precheck for ${label}`);
  }

  const bigBytes = new Uint8Array(VERCEL_SAFE_UPLOAD_BYTES + 64 * 1024);
  const bigImgFd = new FormData();
  bigImgFd.append("file", new File([bigBytes], "huge.png", { type: "image/png" }));
  bigImgFd.append("targetFormat", "webp");
  const bigImgRes = await postImageConvert(
    new Request("http://localhost:3000/api/image/convert", {
      method: "POST",
      body: bigImgFd,
    })
  );
  assert.equal(bigImgRes.status, 413);

  const bigMediaFd = new FormData();
  bigMediaFd.append("file", new File([bigBytes], "huge.mp4", { type: "video/mp4" }));
  bigMediaFd.append("targetFormat", "mp3");
  const bigMediaRes = await postMediaConvert(
    new Request("http://localhost:3000/api/media/convert", {
      method: "POST",
      body: bigMediaFd,
    })
  );
  assert.equal(bigMediaRes.status, 413);

  const bigGifFd = new FormData();
  bigGifFd.append("frames", new File([bigBytes], "huge-frame.png", { type: "image/png" }));
  const bigGifRes = await postGifFrames(
    new Request("http://localhost:3000/api/gif/frames", {
      method: "POST",
      body: bigGifFd,
    })
  );
  assert.equal(bigGifRes.status, 413);
});

test("vercel.json, next.config.ts, and public/sw.js enforce safe SW revalidation & non-immutable vendor assets", async () => {
  const root = process.cwd();
  const vercelJson = JSON.parse(
    await fs.readFile(path.join(root, "vercel.json"), "utf8")
  ) as {
    headers: Array<{
      source: string;
      headers: Array<{ key: string; value: string }>;
    }>;
  };
  const nextConfigSrc = await fs.readFile(path.join(root, "next.config.ts"), "utf8");
  const swSrc = await fs.readFile(path.join(root, "public/sw.js"), "utf8");

  const swRule = vercelJson.headers.find((h) => h.source === "/sw.js");
  assert.ok(swRule, "vercel.json must configure headers for /sw.js");
  const swCache = swRule.headers.find((h) => h.key.toLowerCase() === "cache-control");
  assert.ok(swCache && /max-age=0.*must-revalidate/.test(swCache.value));

  const vendorRule = vercelJson.headers.find((h) => h.source.startsWith("/vendor/"));
  assert.ok(vendorRule, "vercel.json must configure headers for /vendor/*");
  const vendorCache = vendorRule.headers.find(
    (h) => h.key.toLowerCase() === "cache-control"
  );
  assert.ok(vendorCache && !vendorCache.value.includes("immutable"));

  assert.match(nextConfigSrc, /source:\s*"\/sw\.js"/);
  assert.match(nextConfigSrc, /must-revalidate/);
  assert.doesNotMatch(nextConfigSrc, /immutable/);

  assert.match(swSrc, /url\.pathname\s*===\s*"\/sw\.js"/);
  assert.match(swSrc, /k\s*!==\s*CACHE_NAME\s*&&\s*k\s*!==\s*SHARE_CACHE\s*&&\s*k\s*!==\s*MODELS_CACHE/);
});
