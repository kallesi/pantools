import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const dir = mkdtempSync(tmpdir() + "/pantools-touch-") + "/";
const ffmpeg = (...args) =>
  execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
for (const color of ["red", "blue"])
  ffmpeg(
    "-f",
    "lavfi",
    "-i",
    "color=" + color + ":s=320x240:d=2",
    "-c:v",
    "libx264",
    dir + color + ".mp4",
  );
ffmpeg("-f", "lavfi", "-i", "sine=frequency=600:duration=1", dir + "tone.wav");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(35000);
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 200)));
  if (process.env.FALLBACK)
    await p.addInitScript(() => {
      delete window.VideoEncoder;
    });
  const c = await p.context().newCDPSession(p);
  const touch = (type, ...points) =>
    c.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  async function drag(x, y, dx, dy) {
    await touch("touchStart", [x, y]);
    for (let i = 1; i <= 5; i++)
      await touch("touchMove", [x + (i * dx) / 5, y + (i * dy) / 5]);
    await touch("touchEnd");
    await p.waitForTimeout(200);
  }
  await p.goto("http://127.0.0.1:3000/pantools/");
  await p
    .getByLabel("Choose file")
    .setInputFiles([dir + "red.mp4", dir + "blue.mp4"]);
  const lane = p.locator(".lane").nth(1);
  await lane.tap();
  const b = await lane.boundingBox();
  await drag(b.x + 0.1 * b.width, b.y + 20, b.width * 0.2, 0);
  assert.equal(
    await lane.locator(".strip").evaluate((el) => el.style.left),
    "50%",
    "empty lane must not move clip",
  );
  await drag(b.x + 0.75 * b.width, b.y + 20, -0.525 * b.width, 0);
  const left = await lane.locator(".strip").evaluate((el) => el.style.left);
  assert.equal(left, "0%");
  const canvas = await p.locator(".canvas").boundingBox();
  const x = canvas.x + canvas.width / 2,
    y = canvas.y + canvas.height / 2;
  await touch("touchStart", [x - 80, y], [x + 80, y]);
  await touch("touchMove", [x - 40, y], [x + 40, y]);
  await touch("touchEnd");
  await p.waitForTimeout(200);
  const scale = p.getByLabel("Video scale");
  assert.ok(Math.abs(+(await scale.inputValue()) - 50) <= 1);
  const layer = p.locator(".picture").last();
  const before = await layer.boundingBox();
  await drag(x, y, 2, 2);
  assert.deepEqual(await layer.boundingBox(), before, "tap jitter");
  // Rotate a two-finger contact without changing the distance in pixels.
  await touch("touchStart", [x - 35, y], [x + 35, y]);
  await touch("touchMove", [x, y - 35], [x, y + 35]);
  await touch("touchEnd");
  assert.ok(
    Math.abs(+(await scale.inputValue()) - 50) <= 1,
    "aspect independent pinch",
  );
  await p.touchscreen.tap(canvas.x + 15, y);
  assert.equal(
    await p.locator(".lane").first().getAttribute("aria-pressed"),
    "true",
  );
  await drag(x, y, -canvas.width * 0.2, -canvas.height * 0.2);
  const picture = p.locator(".picture").last();
  const pos = await picture.boundingBox();
  assert.ok(Math.abs(pos.x - canvas.x - canvas.width * 0.05) < 3);
  await drag(
    pos.x + pos.width - 6,
    pos.y + pos.height - 6,
    canvas.width * 0.1,
    canvas.height * 0.1,
  );
  assert.ok(Math.abs(+(await scale.inputValue()) - 60) <= 2);
  await p.getByLabel("Add sound").setInputFiles(dir + "tone.wav");
  const sound = p.locator(".lane").last();
  await p.locator(".lane").nth(2).waitFor();
  const a = await sound.boundingBox();
  await drag(a.x + a.width * 0.25, a.y + 20, a.width * 0.25, 0);
  await drag(a.x + a.width * 0.75 - 4, a.y + 20, -a.width * 0.1, 0);
  const bounds = await sound
    .locator(".strip")
    .evaluate((el) => [el.style.left, el.style.width]);
  console.log("Moved and trimmed audio", bounds);
  assert.ok(
    Math.abs(parseFloat(bounds[0]) - 25) < 1 &&
      Math.abs(parseFloat(bounds[1]) - 40) < 1,
  );
  await p.getByLabel("Export MP4").tap();
  const download = p.waitForEvent("download");
  await p.locator("a.primary").click();
  await (await download).saveAs(dir + "result.mp4");
  function pixel(x, y) {
    return ffmpeg(
      "-i",
      dir + "result.mp4",
      "-frames:v",
      "1",
      "-vf",
      "crop=4:4:" + x + ":" + y + ",scale=1:1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    );
  }
  assert.ok(pixel(25, 25)[2] > 200);
  assert.ok(pixel(195, 145)[2] > 200);
  assert.ok(pixel(245, 180)[0] > 200);
  const samples = ffmpeg(
    "-i",
    dir + "result.mp4",
    // The fallback muxer may end the sound stream at the last audible sample.
    "-af",
    "apad=whole_dur=2",
    "-ar",
    "8000",
    "-ac",
    "1",
    "-f",
    "f32le",
    "-",
  );
  function peak(time) {
    let v = 0;
    for (let i = 0; i < 400; i++)
      v = Math.max(
        v,
        Math.abs(samples.readFloatLE((Math.round(time * 8000) + i) * 4)),
      );
    return v;
  }
  assert.ok(peak(0.2) < 0.01 && peak(0.8) > 0.025 && peak(1.6) < 0.01);
  console.log(
    "Touch drag, pinch, corner resize, timeline and export checks passed",
  );
} finally {
  await browser.close();
  rmSync(dir, { recursive: true });
}
