import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = mkdtempSync(tmpdir() + "/pt-reels-") + "/";
const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=640x360:r=30:d=1,drawbox=x=320:y=0:w=320:h=360:color=blue:t=fill",
    "-c:v",
    "libx264",
    root + "clip.mp4",
  );
  const p = await browser.newPage({
    viewport: { width: 335, height: 750 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(45000);
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 120)));
  if (process.env.FALLBACK)
    await p.addInitScript(() => {
      delete window.VideoEncoder;
    });
  await p.goto("http://127.0.0.1:3000/pantools/");
  await p.getByLabel("Choose file").setInputFiles(root + "clip.mp4");
  const tap = (name) => p.getByRole("button", { name, exact: true }).tap();
  await p.locator(".scaleRuler").tap();
  await tap("Toggle beat marker");
  await tap("Restart");
  await tap("Jump to marker 0.50");
  await tap("Toggle beat marker");
  assert.equal(await p.locator(".beatMarker").count(), 0);
  await tap("Undo");
  assert.equal(await p.locator(".beatMarker").count(), 1);
  await tap("Canvas");
  for (const [name, ratio] of [
    ["Square", 1],
    ["Wide", 16 / 9],
    ["Feed", 0.8],
    ["Reels", 9 / 16],
  ]) {
    await p.locator(".formatRow button").filter({ hasText: name }).tap();
    const b = await p.locator(".canvas").boundingBox();
    assert.ok(Math.abs(b.width / b.height - ratio) < 0.005);
  }
  await tap("Fill");
  await p.getByLabel("Crop focus").press("End");
  await tap("Safe area");
  await tap("24");
  if (process.env.SCREENSHOT)
    await p.screenshot({ path: process.env.SCREENSHOT });
  await tap("Done");
  assert.equal(await p.locator(".safeZone").count(), 1);
  assert.equal(
    await p.locator("video").evaluate((el) => el.style.objectPosition),
    "100% 100%",
  );
  await tap("Export MP4");
  const download = p.waitForEvent("download");
  await p.locator("a.primary").click();
  await (await download).saveAs(root + "out.mp4");
  const info = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-of",
      "json",
      root + "out.mp4",
    ]),
  ).streams[0];
  console.log(info.width, info.height, info.r_frame_rate, info.nb_frames);
  assert.deepEqual(
    [info.width, info.height, info.r_frame_rate],
    [720, 1280, "24/1"],
  );
  const rgb = ff(
    "-i",
    root + "out.mp4",
    "-frames:v",
    "1",
    "-vf",
    "scale=16:16",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  for (let i = 0; i < rgb.length; i += 3)
    assert.ok(rgb[i] < 30 && rgb[i + 2] > 225, "only blue should be visible");
  console.log(
    "Markers, ratios, subject framing, frame rate and clean export passed",
  );
} finally {
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
