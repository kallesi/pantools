import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/pantools-") + "/";
function ffmpeg(...args) {
  return execFileSync("ffmpeg", ["-loglevel", "error", ...args]);
}
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  "color=red:s=320x240:d=3",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=400:duration=3",
  "-c:v",
  "libx264",
  "-c:a",
  "aac",
  dir + "input.mov",
);
ffmpeg("-f", "lavfi", "-i", "sine=frequency=800:duration=2", dir + "sound.wav");
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const p = await b.newPage();
  p.setDefaultTimeout(45000);
  p.on("pageerror", console.log);
  p.on("console", (m) => console.log(m.text().slice(0, 200)));
  await p.goto("http://localhost:3000/pantools/");
  await p.waitForTimeout(800);

  await p.setViewportSize({ width: 390, height: 844 });

  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.getByRole("button", { name: "Converter", exact: true }).click();
  await p.getByLabel("Choose file").setInputFiles(dir + "input.mov");
  async function run(name) {
    await p.getByText(/Convert to MP3|Export MP4/).click();
    await p.locator("a.primary,[role=alert]").first().waitFor();
    assert.equal(await p.locator("[role=alert]").count(), 0);
    const d = p.waitForEvent("download");
    await p.locator("a.primary").click();
    await (await d).saveAs(dir + name);
    await p.getByText(/Back to/).click();
  }
  await run("out.mp3");
  await p.getByText("Video editor", { exact: true }).first().click();
  await p.locator(".add input").setInputFiles(dir + "sound.wav");
  await p.getByLabel("Trim start").press("PageUp");
  await run("mix.mp4");
  await p.getByLabel("Original audio", { exact: true }).click();
  await p.getByLabel("Video", { exact: true }).click();
  await run("mute.mp4");
  await p.getByLabel("Added sound", { exact: true }).click();
  await run("silent.mp4");
  function streams(file) {
    return JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_streams", "-of", "json", dir + file],
        { encoding: "utf8" },
      ),
    ).streams;
  }
  assert.equal(streams("out.mp3")[0].bit_rate, "192000");
  assert.equal(streams("out.mp3")[0].codec_name, "mp3");
  assert.deepEqual(
    streams("mix.mp4").map((s) => s.codec_name),
    ["h264", "aac"],
  );
  assert.ok(Math.abs(streams("mix.mp4")[0].duration - 2.9) < 0.06);
  assert.deepEqual(
    streams("silent.mp4").map((s) => s.codec_name),
    ["h264"],
  );
  const pixel = ffmpeg(
    "-i",
    dir + "mute.mp4",
    "-frames:v",
    "1",
    "-vf",
    "scale=1:1",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  assert.ok(pixel.length === 3 && pixel.every((x) => x < 5));
  function amplitude(file, freq) {
    const data = ffmpeg(
      "-i",
      dir + file,
      "-t",
      "1",
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "f32le",
      "-",
    );
    let re = 0,
      im = 0;
    for (let i = 0; i < data.length / 4; i++) {
      const phase = (2 * Math.PI * freq * i) / 8000;
      re += data.readFloatLE(i * 4) * Math.cos(phase);
      im += data.readFloatLE(i * 4) * Math.sin(phase);
    }
    return Math.hypot(re, im);
  }
  assert.ok(amplitude("mix.mp4", 400) > 100 && amplitude("mix.mp4", 800) > 100);
  assert.ok(amplitude("mute.mp4", 400) < 5 && amplitude("mute.mp4", 800) > 100);
  console.log("Offline conversion, trim, mix and track switches passed.");
} finally {
  await b.close();
  rmSync(dir, { recursive: true });
}
