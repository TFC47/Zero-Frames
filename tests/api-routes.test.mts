import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { POST as postImageConvert } from "@/app/api/image/convert/route";
import {
  GET as getMediaCapabilities,
  POST as postMediaConvert,
} from "@/app/api/media/convert/route";
import { POST as postGifFrames } from "@/app/api/gif/frames/route";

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
