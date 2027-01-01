import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = mkdtempSync(tmpdir() + "/pt-caption-") + "/";
const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const ai = !!process.env.WHISPER;
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=white:s=320x240:d=5",
    ...(ai
      ? [
          "-f",
          "lavfi",
          "-i",
          "flite=text='Welcome to the video editor. Today we are testing automatic captions.':voice=slt",
          "-c:a",
          "aac",
        ]
      : []),
    "-c:v",
    "libx264",
    root + "interview.mp4",
  );
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
  });
  p.setDefaultTimeout(25000);
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 160)));
  if (process.env.FALLBACK)
    await p.addInitScript(() => {
      delete window.VideoEncoder;
    });
  await p.goto("http://127.0.0.1:3000/pantools/");
  await p.getByLabel("Choose file").setInputFiles(root + "interview.mp4");
  const tap = (name) => p.getByRole("button", { name, exact: true }).tap();
  await tap("Captions");
  await p.getByLabel("Spoken language").selectOption("zh");
  const text = p.getByLabel("Caption 1 text");
  if (ai) {
    await p.getByLabel("Spoken language").selectOption("en");
    await tap("Generate captions");
    await text.waitFor({ timeout: 150000 });
    console.log("Whisper", await text.inputValue());
    assert.match(await text.inputValue(), /welcome|editor|caption/i);
  } else await tap("Add line");
  await text.fill("你好 Hello");
  await p.getByLabel("Caption 1 start seconds").fill("0.50");
  await text.focus();
  await p.getByLabel("Caption 1 end seconds").fill("1.50");
  await text.focus();
  await p.waitForTimeout(300);
  assert.ok(
    await p.locator(".captionPreview").evaluate((c) =>
      c
        .getContext("2d")
        .getImageData(0, 0, c.width, c.height)
        .data.some((x) => x > 0),
    ),
  );
  const dl = p.waitForEvent("download");
  await tap("SRT");
  await (await dl).saveAs(root + "c.srt");
  assert.match(
    readFileSync(root + "c.srt", "utf8"),
    /00:00:00,500 --> 00:00:01,500\n你好 Hello/,
  );
  await tap("Done");
  assert.equal(await p.locator(".properties").count(), 1);
  await tap("Export MP4");
  const download = p.waitForEvent("download");
  await p.locator("a.primary").click();
  await (await download).saveAs(root + "out.mp4");
  const min = (t) =>
    Math.min(
      ...ff(
        "-ss",
        String(t),
        "-i",
        root + "out.mp4",
        "-frames:v",
        "1",
        "-vf",
        "crop=200:60:60:170",
        "-pix_fmt",
        "gray",
        "-f",
        "rawvideo",
        "-",
      ),
    );
  assert.ok(min(0.2) > 220 && min(1) < 130 && min(1.9) > 220);
  console.log("Bilingual preview, SRT and MP4 timing passed");
} finally {
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
