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
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  "color=blue:s=320x240:d=1",
  "-c:v",
  "libx264",
  dir + "blue.mp4",
);
ffmpeg(
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=1200:duration=2",
  dir + "second.wav",
);
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const p = await b.newPage();
  p.setDefaultTimeout(45000);
  p.on("pageerror", console.log);
  p.on("console", (m) => console.log(m.text().slice(0, 200)));
  await p.addInitScript(() => {
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (destination, ...args) {
      if (
        this.context instanceof AudioContext &&
        destination === this.context.destination
      ) {
        if (!window.analyser) {
          window.analyser = this.context.createAnalyser();
          window.analyser.fftSize = 4096;
          window.analyser.smoothingTimeConstant = 0;
          connect.call(window.analyser, destination);
        }
        return connect.call(this, window.analyser, ...args);
      }
      return connect.call(this, destination, ...args);
    };
  });
  await p.goto("http://127.0.0.1:3000/pantools/");
  await p.waitForTimeout(800);

  await p.setViewportSize({ width: 390, height: 844 });

  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.context().setOffline(true);
  await p.reload();
  await p.getByRole("button", { name: "Converter", exact: true }).click();
  await p.getByLabel("Choose file").setInputFiles(dir + "input.mov");
  async function run(name) {
    console.log("Exporting", name);
    await p.getByRole("button", { name: /Convert to MP3|Export MP4/ }).click();
    await p.locator("a.primary,[role=alert]").first().waitFor();
    assert.equal(await p.locator("[role=alert]").count(), 0);
    const d = p.waitForEvent("download");
    await p.locator("a.primary").click();
    await (await d).saveAs(dir + name);
    await p.getByText(/Back to/).click();
  }
  await run("out.mp3");
  await p.getByText("Video editor", { exact: true }).first().click();
  await p.getByLabel("Add sound").setInputFiles(dir + "sound.wav");
  await p.locator(".lane").first().click();
  await p.getByLabel("Trim start").press("PageUp");
  await run("mix.mp4");
  await p.getByRole("button", { name: "Audio", exact: true }).click();
  await p.getByLabel("Original audio", { exact: true }).click();
  await p.getByRole("button", { name: "Layer", exact: true }).click();
  await p.getByLabel("Video", { exact: true }).click();
  await run("mute.mp4");
  await p.locator(".lane").nth(1).click();
  await p.getByLabel("Added sound", { exact: true }).click();
  await run("silent.mp4");
  // Export now preserves selection, including audio tracks.
  assert.equal(
    await p.locator(".lane").nth(1).getAttribute("aria-pressed"),
    "true",
  );
  await p.locator(".lane").first().click();
  await p.getByRole("button", { name: "Layer", exact: true }).click();
  await p.getByLabel("Video", { exact: true }).click();
  await p.getByRole("button", { name: "Audio", exact: true }).click();
  await p.getByLabel("Original audio", { exact: true }).click();
  await p.locator(".lane").nth(1).click();
  await p.getByLabel("Added sound", { exact: true }).click();
  await p.getByLabel("Add video").setInputFiles(dir + "blue.mp4");
  await p.locator(".lane").nth(2).waitFor();
  await run("sequence.mp4");
  await p.locator(".lane").nth(2).click();
  await p.getByRole("button", { name: "Position", exact: true }).click();
  await p.getByLabel("Start time").fill("0");
  await p.getByRole("button", { name: "Layer", exact: true }).click();
  await p.getByText("Inset", { exact: true }).click();
  await p.getByLabel("Add sound").setInputFiles(dir + "second.wav");
  await p.locator(".lane").nth(3).waitFor();
  await p.getByLabel("Play", { exact: true }).click();
  await p.waitForFunction(
    () => {
      const a = window.analyser;
      if (!a) return false;
      const levels = new Float32Array(a.frequencyBinCount);
      a.getFloatFrequencyData(levels);
      return [400, 800, 1200].every((freq) => {
        const index = Math.round((freq * a.fftSize) / a.context.sampleRate);
        return Math.max(...levels.slice(index - 2, index + 3)) > -60;
      });
    },
    undefined,
    { timeout: 10000 },
  );
  await p.getByLabel("Restart").click();
  await run("stack.mp4");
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
  assert.ok(Math.abs(streams("sequence.mp4")[0].duration - 3.9) < 0.06);
  function rgb(file, at, x, y) {
    return ffmpeg(
      "-ss",
      String(at),
      "-i",
      dir + file,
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
  assert.ok(rgb("sequence.mp4", 3.3, 100, 100)[2] > 200);
  assert.ok(rgb("stack.mp4", 0.5, 50, 50)[0] > 200);
  assert.ok(rgb("stack.mp4", 0.5, 250, 50)[2] > 200);
  assert.ok(rgb("stack.mp4", 1.5, 250, 50)[0] > 200);
  for (const hz of [400, 800, 1200]) assert.ok(amplitude("stack.mp4", hz) > 90);
  console.log(
    "Offline conversion, trim, mix, sequence, inset, stacked audio and track switches passed.",
  );
} finally {
  await b.close();
  rmSync(dir, { recursive: true });
}
