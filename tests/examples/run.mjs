import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, firefox, webkit } from "playwright";
import { fileURLToPath } from "node:url";
import { createDemoServer } from "../../examples/serve.mjs";

const browserName = process.argv.find((arg) => arg.startsWith("--browser="))?.split("=")[1] ?? "chromium";
const browserType = { chromium, firefox, webkit }[browserName];
if (!browserType) throw new Error(`Unknown browser ${browserName}`);
const output = new URL(`../../build/examples/${browserName}/`, import.meta.url);
await mkdir(output, { recursive: true });
const server = createDemoServer();
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  for (const path of ["/.git/config", "/package.json", "/examples/%2e%2e/package.json", "/node_modules/typescript/package.json"]) {
    assert.equal((await fetch(origin + path)).status, 404, path);
  }
  const asset = await fetch(origin + "/examples/fixtures/mounting-plate.step", { method: "HEAD" });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get("content-type"), "application/step");
  assert.equal((await fetch(origin + "/", { method: "POST" })).status, 405);

  browser = await browserType.launch({
    headless: true,
    ...(browserName === "firefox" ? { firefoxUserPrefs: {
      "webgl.force-enabled": true,
      "webgl.disabled": false,
      "webgl.enable-webgl2": true,
      "webgl.angle.force-warp": true,
      "gfx.webrender.software": true,
    } } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on("pageerror", (error) => { errors.push(error.message); console.error(error.message); });
  async function ready() {
    await page.waitForFunction(() => ["ready", "error"].includes(document.documentElement.dataset.state), undefined, { timeout: 90000 });
    assert.equal(await page.locator("html").getAttribute("data-state"), "ready", await page.locator("#error").textContent());
    assert.ok(Number((await page.locator("#triangles").textContent()).replaceAll(",", "")) > 0);
  }
  async function pixels() {
    const png = await page.locator("#canvas").screenshot();
    await page.screenshot({ path: fileURLToPath(new URL("latest.png", output)), fullPage: true });
    const counts = await page.evaluate(async (base64) => {
      const blob = await (await fetch("data:image/png;base64," + base64)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let colored = 0;
      let minX = canvas.width, minY = canvas.height, maxX = 0, maxY = 0;
      for (let i = 0; i < data.length; i += 4) {
        const x = (i / 4) % canvas.width, y = Math.floor(i / 4 / canvas.width);
        if (y < 72 || y >= canvas.height - 40) continue;
        const [r, g, b] = data.subarray(i, i + 3);
        if (g > r + 20 && g > b + 6 && r < 225) {
          colored++;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
        }
      }
      bitmap.close();
      return { fraction: colored / (canvas.width * canvas.height), minX, minY, maxX, maxY, width: canvas.width, height: canvas.height };
    }, png.toString("base64"));
    assert.ok(counts.fraction > 0.012, `Blank or tiny model: ${JSON.stringify(counts)}`);
    assert.ok(counts.minX > 4 && counts.maxX < counts.width - 4 && counts.minY > 50 && counts.maxY < counts.height - 32,
      `Model is clipped or overlaps controls: ${JSON.stringify(counts)}`);
    return png;
  }
  await page.goto(origin + "/");
  await ready();
  await pixels();
  await page.screenshot({ path: fileURLToPath(new URL("desktop.png", output)), fullPage: true });
  if (process.argv.includes("--update-screenshot")) {
    const imageDirectory = new URL("../../docs/images/", import.meta.url);
    await mkdir(imageDirectory, { recursive: true });
    await page.screenshot({ path: fileURLToPath(new URL("model-viewer.png", imageDirectory)), fullPage: true });
  }
  await page.locator("#top").click();
  const canvasBox = await page.locator("#canvas").boundingBox();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
  assert.match(await page.locator("#selection").textContent(), /^Face \d+$/);
  await page.locator("#iso").click();
  const before = await page.locator("#canvas").screenshot();
  await page.locator("#rotate").check();
  await page.waitForTimeout(400);
  const after = await page.locator("#canvas").screenshot();
  assert.notDeepEqual(after, before, "auto rotation did not change the canvas");
  await page.locator("#rotate").uncheck();
  await page.locator('input[name="display"][value="wireframe"]').check();
  assert.notDeepEqual(await page.locator("#canvas").screenshot(), after, "wireframe did not change rendering");
  await page.locator('input[name="display"][value="solid"]').check();
  await page.locator('[aria-label="Blue"]').click();
  assert.equal(await page.locator('[aria-label="Blue"]').getAttribute("aria-pressed"), "true");
  await page.locator('[aria-label="Teal"]').click();
  await page.locator("#edges").uncheck();
  await page.locator("#grid").uncheck();
  await page.locator("#edges").check();
  await page.locator("#grid").check();
  const downloadEvent = page.waitForEvent("download");
  await page.locator("#download").click();
  const download = await downloadEvent;
  const stl = await readFile(await download.path());
  assert.equal(stl.length, 84 + stl.readUInt32LE(80) * 50);
  assert.equal(stl.readUInt32LE(80), Number((await page.locator("#triangles").textContent()).replaceAll(",", "")));

  for (const example of ["preview", "shared", "workflow"]) {
    await page.locator("#example").selectOption(example);
    await ready();
    await pixels();
    await page.screenshot({ path: fileURLToPath(new URL(`${example}.png`, output)), fullPage: true });
  }
  await page.locator('input[name="execution"][value="full"]').check();
  await ready();
  assert.equal(await page.locator("#runtime").textContent(), "Standalone Worker");
  await page.locator("#format").selectOption("step");
  const stepEvent = page.waitForEvent("download");
  await page.locator("#download").click();
  const step = await stepEvent;
  assert.match(await readFile(await step.path(), "utf8"), /^ISO-10303-21;/);

  const results = await page.evaluate(async () => {
    const { runMesh } = await import("/examples/profiles/mesh.mjs");
    const { runPreview } = await import("/examples/profiles/preview.mjs");
    const { runWorkflow } = await import("/examples/profiles/workflow.mjs");
    const mesh = await runMesh({ radius: 8 });
    const profiles = await runWorkflow({ radius: 7 });
    const full = await runWorkflow({ radius: 7, mode: "full" });
    const restored = await runPreview({ data: profiles.step });
    let invalidRejected = false;
    try { await runMesh({ radius: NaN }); } catch (error) { invalidRejected = error instanceof RangeError; }
    return {
      meshVolume: mesh.volume, meshStats: mesh.stats, profiles: profiles.profiles,
      profileVolume: profiles.volume, fullVolume: full.volume,
      bounds: profiles.bounds, fullBounds: full.bounds, restoredBounds: restored.bounds,
      previewStats: restored.stats, invalidRejected,
    };
  });
  assert.ok(Math.abs(results.meshVolume - (85600 - 32 * Math.PI * 8 ** 2)) < 0.001);
  assert.ok(Math.abs(results.profileVolume - (48000 - 8 * Math.PI * (4 * 25 + 49))) < 0.001);
  assert.ok(Math.abs(results.profileVolume - results.fullVolume) < 0.00001);
  assert.deepEqual(results.bounds, results.fullBounds);
  assert.deepEqual(results.bounds, results.restoredBounds);
  assert.deepEqual(results.profiles, ["exchange", "mesh"]);
  for (const stats of [results.meshStats, results.previewStats]) {
    assert.equal(stats.liveShapeHandles, 0);
    assert.equal(stats.liveBufferBytes, 0);
  }
  assert.equal(results.invalidRejected, true);

  await page.locator("#file").setInputFiles({ name: "broken.step", mimeType: "application/step", buffer: Buffer.from("invalid STEP") });
  await page.waitForFunction(() => document.documentElement.dataset.state === "error");
  assert.equal(await page.locator("#error").isVisible(), true);
  await page.locator("#example").selectOption("mesh");
  await ready();
  await page.locator("#rebuild").click();
  await page.locator("#cancel").click();
  assert.equal(await page.locator("html").getAttribute("data-state"), "canceled");
  await page.locator("#rebuild").click();
  await ready();

  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 740 }]) {
    await page.setViewportSize(viewport);
    // Windows headless WebKit can lose compositing after a drawing-buffer resize.
    // Load at the target size so this check measures the mobile page's rendering.
    if (browserName === "webkit" && process.platform === "win32") {
      await page.reload();
      await ready();
    }
    await page.locator("#iso").click();
    await pixels();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, `Horizontal overflow at ${viewport.width}px`);
    await page.screenshot({ path: fileURLToPath(new URL(`mobile-${viewport.width}.png`, output)), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ browser: browserName, examples: ["preview", "mesh", "shared", "workflow/profiles", "workflow/full"], exports: ["STEP", "STL"], cleanup: true, roundTrip: true, desktopAndMobile: true, interactionAndRecovery: true }));
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
