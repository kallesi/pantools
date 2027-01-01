import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = mkdtempSync(tmpdir() + "/pantools-cut-") + "/";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=240x320:d=4:r=30",
    "-c:v",
    "libx264",
    dir + "Garden.mp4",
  ]);
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    serviceWorkers: "block",
  });
  page.on("pageerror", console.error);
  page.setDefaultTimeout(18000);
  await page.goto("http://127.0.0.1:3000/pantools/");
  await page.getByLabel("Choose file").setInputFiles(dir + "Garden.mp4");
  const lanes = page.locator(".lane");
  const tap = (name) => page.getByRole("button", { name, exact: true }).tap();
  for (const name of ["Audio", "Position", "Layer", "Trim"]) {
    await tap(name);
    const tab = page.locator('.cutTabs button[aria-pressed="true"]');
    assert.equal(await tab.textContent(), name);
    await page.waitForTimeout(250);
    assert.deepEqual(
      await tab.evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el, "::after").height,
      ]),
      ["rgba(0, 0, 0, 0)", "2px"],
      name + " should keep only the underline after touch",
    );
  }
  const ruler = page.locator(".scaleRuler");
  await ruler.tap();
  await tap("Split");
  assert.equal(await lanes.count(), 2);
  const right = lanes.nth(1);
  const bounds = () =>
    right
      .locator(".strip")
      .evaluate((e) => [parseFloat(e.style.left), parseFloat(e.style.width)]);
  assert.deepEqual(await bounds(), [50, 50]);
  await tap("Undo");
  assert.equal(await lanes.count(), 1);
  await tap("Redo");
  assert.deepEqual(await bounds(), [50, 50]);
  await tap("Duplicate clip");
  assert.equal(await lanes.count(), 3);
  await tap("Undo");
  await tap("Zoom in");
  assert.ok((await ruler.boundingBox()).width > 600);
  await tap("Zoom out");
  await tap("Snapping");
  assert.equal(
    await page.getByLabel("Snapping").getAttribute("aria-pressed"),
    "false",
  );
  await tap("Snapping");
  const b = await right.boundingBox();
  await page.mouse.move(b.x + b.width * 0.75, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.25 + 4, b.y + 20, { steps: 10 });
  await page.mouse.up();
  assert.equal((await bounds())[0], 0);
  await tap("Undo");
  assert.deepEqual(
    await bounds(),
    [50, 50],
    "one undo restores the entire drag",
  );
  await tap("Back");
  await page.getByText(/Resume project/).tap();
  await tap("Undo");
  assert.equal(await lanes.count(), 1);
  await tap("Redo");
  await page.waitForTimeout(500);
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: process.env.SCREENSHOT });
  await tap("Export MP4");
  const download = page.waitForEvent("download");
  await page.locator("a.primary").click();
  await (await download).saveAs(dir + "split.mp4");
  const duration = +execFileSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "csv=p=0",
    dir + "split.mp4",
  ]);
  assert.ok(Math.abs(duration - 4) < 0.1);
  console.log("Split, history, zoom, snap, resume and split export passed");
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
