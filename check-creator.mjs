import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const root = mkdtempSync(tmpdir() + "/pt-create-") + "/";
const ff = (...args) => execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
try {
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=320x240:d=4:r=30,drawbox=x=160:y=0:w=160:h=240:color=blue:t=fill",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=400:duration=4",
    "-c:a",
    "aac",
    "-c:v",
    "libx264",
    root + "clip.mp4",
  );
  ff(
    "-f",
    "lavfi",
    "-i",
    "color=lime:s=320x240",
    "-frames:v",
    "1",
    root + "photo.png",
  );
  const p = await browser.newPage({
    viewport: { width: 375, height: 812 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(22000);
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text().slice(0, 160)));
  if (process.env.FALLBACK)
    await p.addInitScript(() => {
      delete window.VideoEncoder;
    });
  await p.goto("http://127.0.0.1:3000/pantools/");
  await p.getByLabel("Choose file").setInputFiles(root + "clip.mp4");
  const tap = (name) => p.getByRole("button", { name, exact: true }).tap();
  const capture = async (name) => {
    if (process.env.SHOTS)
      await p.screenshot({ path: "/tmp/pt-" + name + ".png" });
  };
  await tap("Tools");
  await capture("tools");
  assert.equal(await p.getByText("Save project").count(), 0);
  await tap("Voiceover");
  await tap("Start recording");
  await p.waitForTimeout(800);
  await tap("Stop and add");
  await p.locator(".lane").nth(1).waitFor();
  await tap("Undo");
  await tap("Tools");
  await tap("Detach audio");
  await p.locator(".lane").nth(1).waitFor();
  await tap("Undo");
  await tap("Tools");
  await tap("Speed");
  await tap("2×");
  await tap("All tools");
  await tap("Adjust");
  await tap("Mirror");
  await tap("All tools");
  await tap("Fades");
  await p.getByLabel("Audio in").press("End");
  await tap("All tools");
  await tap("Captions");
  await tap("Add line");
  const text = p.getByLabel("Caption 1 text");
  await text.fill("你好 Hello");
  await p.getByLabel("Caption 1 end seconds").fill("1");
  await text.focus();
  await p.waitForTimeout(250);
  await capture("manual");
  const download = p.waitForEvent("download");
  await tap("SRT");
  await (await download).saveAs(root + "sub.srt");
  assert.match(
    readFileSync(root + "sub.srt", "utf8"),
    /00:00:00,000 --> 00:00:01,000\n你好 Hello/,
  );
  await tap("Done");
  await p.getByLabel("Add video").setInputFiles(root + "photo.png");
  await p.locator(".lane").nth(1).waitFor();
  await tap("Tools");
  await tap("Transition");
  await tap("0.5s");
  await capture("mix");
  await tap("Export MP4");
  await p.locator("a.primary,[role=alert]").first().waitFor();
  if (await p.locator("[role=alert]").count())
    throw Error(await p.locator("[role=alert]").first().innerText());
  const dl = p.waitForEvent("download");
  await p.locator("a.primary").click();
  await (await dl).saveAs(root + "out.mp4");
  const pixel = (time, x, y) =>
    Array.from(
      ff(
        "-ss",
        String(time),
        "-i",
        root + "out.mp4",
        "-frames:v",
        "1",
        "-vf",
        "crop=4:4:" + x + ":" + y + ",scale=1:1",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ),
    );
  const info = JSON.parse(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-of",
      "json",
      root + "out.mp4",
    ]),
  ).streams;
  const first = pixel(0.5, 40, 40),
    blend = pixel(1.75, 40, 40),
    last = pixel(4, 40, 40);
  console.log(
    info.map((s) => s.duration),
    first,
    blend,
    last,
  );
  assert.ok(Math.abs(+info[0].duration - 4.5) < 0.1);
  assert.ok(first[2] > 210 && blend[1] > 75 && blend[2] > 75 && last[1] > 220);
  assert.ok(pixel(0.5, 120, 190)[2] < 140 && pixel(1.2, 120, 190)[2] > 200);
  const pcm = ff(
    "-i",
    root + "out.mp4",
    "-map",
    "0:a",
    "-ar",
    "8000",
    "-ac",
    "1",
    "-f",
    "f32le",
    "-",
  );
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  const peak = (t) => Math.max(...samples.slice(t * 8000, t * 8000 + 500));
  assert.ok(peak(1.1) > 0.04 && peak(0.1) < peak(1.1) * 0.35);
  await p.reload();
  await p.getByLabel("Choose file").waitFor({ state: "attached" });
  assert.equal(await p.getByText("Resume project").count(), 0);
  assert.equal(await p.locator(".lane").count(), 0);
  console.log(
    "Voice, detach, speed, mirror, manual captions, fade, photos and crossfade passed",
  );
} finally {
  await browser.close();
  rmSync(root, { recursive: true, force: true });
}
