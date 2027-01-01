import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import assert from "node:assert/strict";

let revision = 1;
const server = createServer(async (req, res) => {
  const file =
    new URL(req.url, "http://localhost").pathname.slice("/pantools/".length) ||
    "index.html";
  const types = {
    ".css": "text/css",
    ".js": "application/javascript",
    ".html": "text/html",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
  };
  try {
    const data = await readFile("dist/" + file);
    res.writeHead(200, {
      "content-type": types[extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(
      file === "sw.js" ? data.toString() + "\n// revision " + revision : data,
    );
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const p = await b.newPage({ viewport: { width: 335, height: 750 } });
  p.setDefaultTimeout(20000);
  p.on("pageerror", console.error);
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.goto("http://127.0.0.1:" + server.address().port + "/pantools/");
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.reload();
  await click("Settings");
  await p.getByRole("switch").click();
  await p.getByLabel("New project size").selectOption("1080p");
  await p.getByLabel("MP3 quality").selectOption("320 kbps");
  await click("Update app");
  await p.getByText("Pantools is up to date.").waitFor();
  await p.screenshot({ path: "/tmp/pan-settings.png" });
  await p.context().setOffline(true);
  await click("Update app");
  await p.getByText(/Connect to the internet/).waitFor();
  await p.context().setOffline(false);
  await click("Close settings");
  await click("Converter");
  await p
    .getByLabel("Choose file")
    .setInputFiles({
      name: "local.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.from("placeholder"),
    });
  revision++;
  await click("Settings");
  await click("Update app");
  await p.getByText(/Reloading clears/).waitFor();
  await click("Later");
  await p.getByText("local.mp4", { exact: false }).waitFor();
  await click("Settings");
  await Promise.all([p.waitForEvent("load"), click("Apply update and reload")]);
  await click("Settings");
  assert.equal(
    await p.getByRole("switch").getAttribute("aria-checked"),
    "true",
  );
  assert.equal(await p.getByLabel("New project size").inputValue(), "1080p");
  assert.equal(await p.getByLabel("MP3 quality").inputValue(), "320 kbps");
  await click("Update app");
  await p.getByText("Pantools is up to date.").waitFor();
  console.log(
    "Settings, offline, current, defer, activation and reload passed.",
  );
} finally {
  await b.close();
  server.close();
}
